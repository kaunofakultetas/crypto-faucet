############################################################
#  [*] Etherscan Explorer
#
#  The data source behind the transaction-flow graph
#  (/graph/<network>): pulls an address' full history from
#  each network's Etherscan-style API, caches it in the local
#  SQLite database and serves aggregated "flows" (grouped
#  from->to transfers with sums and counts).
#
#  Deliberately independent of the faucet and of web3: it
#  talks plain HTTPS to the explorer APIs (the config's
#  'explorer' section names the endpoint, chain_id rides
#  along as the API's chainid parameter) and never touches
#  the chain itself. A network without an 'explorer' section
#  has no graph: get_networks reports has_explorer=false, the
#  SPA hides it, and a direct request for it is a 400.
#
#  Refreshes are INCREMENTAL — each one resumes from the block
#  that address' own last refresh reached (Graph_Scrapes)
#  instead of re-pulling the whole history — and an Etherscan
#  outage degrades to serving the SQLite cache instead of
#  blanking the graph.
#  Degrading is not hiding: the failure sentence of an
#  address' latest failed refresh (failure_reasons — a
#  refused API key, a rate limit, a server that did not
#  answer, in Etherscan's own words where it gave some) rides
#  along with every answer about that address as
#  refresh_error until a refresh succeeds, so the graph can
#  say why it may be missing transactions. A database that
#  cannot be read or written is answered with a sentence
#  saying so, not with a bare 500.
#
#  CONTRACTS and PUBLIC HUBS are never scraped: the moment one
#  class wallet touches a token contract or a community faucet,
#  that address' GLOBAL history would otherwise flood the cache
#  with thousands of unrelated strangers. Contracts are spotted
#  by calldata, hubs by counterparty count — both are flagged
#  in the Graph_Addresses table and served from cache only.
#
#  Used by:
#    - evm_routes.py — the graph endpoints
#      (get-stored-transactions, transaction-days,
#      set-address-name)
############################################################


import os
import re
import time
import json
import logging
import threading
from collections import Counter
from datetime import datetime, timezone, timedelta
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

import requests

from ..database.db import get_db_connection
from ..env_secrets import remember_secret, install_log_redaction
from ..failure_reasons import failure_sentence


# One outbound Etherscan call may not hang a worker: a hung
# explorer fails the refresh, and the cached graph is served
ETHERSCAN_TIMEOUT_S = 20

# A graph address is a 20-byte hex EVM address — anything else
# is refused before any network or database work
ADDRESS_PATTERN = re.compile(r'^0x[0-9a-fA-F]{40}$')

# The longest label a node can carry (the dialog caps at the
# same length) — a URL's worth of text is not a label
MAX_NAME_LENGTH = 64

# Pages of 1000 one refresh will fetch before stopping — the
# next refresh resumes where this one stopped, so a long
# history arrives in chunks instead of one unbounded pull.
# Ten, because Etherscan serves at most 10000 rows of one
# query (page × offset): it refuses an eleventh page of 1000,
# and every long first fetch would end on that refusal and
# report a failed refresh
MAX_PAGES_PER_REFRESH = 10


# How many blocks an incremental refresh re-fetches BELOW the
# block the last refresh reached — a small overlap so a
# testnet reorg near the tip can't leave a stale row behind
# (the upsert makes re-fetching harmless).
REORG_OVERLAP_BLOCKS = 10


# An address whose history involves MORE distinct counterparties
# than this is a PUBLIC HUB (a community faucet, a donation
# collector, a token contract everyone on the testnet touches),
# not a class wallet — storing its history would flood the cache
# with thousands of strangers' transfers. Class wallets have a
# handful of counterparties; the real hubs found in the wild had
# 1900+.
HUB_COUNTERPARTY_THRESHOLD = 200

# The names of UTC itself — answered with Python's own UTC,
# never through the tz database: the compose file mounts the
# host's /etc/localtime, which in the image links to Etc/UTC, so
# the mount lands ON that file and ZoneInfo('UTC') (and every
# alias linked to it) reads the host's zone
UTC_NAMES = frozenset({'UTC', 'Etc/UTC', 'Etc/UCT', 'Etc/Universal', 'Etc/Zulu', 'UCT', 'Universal', 'Zulu'})








############################################################
# _zone_of
############################################################
#
# The tzinfo a day list is bucketed in: an IANA zone name
# ("Europe/Vilnius") resolves through zoneinfo, a numeric
# offset in seconds (the old form, clamped to the real-world
# ±14 h) becomes a fixed-offset zone, UTC itself (UTC_NAMES)
# and anything else is Python's own UTC.
#
# Used by:
#   - EtherscanExplorer.get_transaction_days
############################################################

def _zone_of(tz):
    if isinstance(tz, str) and not re.fullmatch(r'-?\d+', tz.strip()):
        if tz.strip() in UTC_NAMES:
            return timezone.utc
        try:
            return ZoneInfo(tz.strip())
        except Exception:
            return timezone.utc

    try:
        offset = int(tz or 0)
    except (TypeError, ValueError):
        return timezone.utc
    if abs(offset) > 14 * 3600:
        offset = 0
    return timezone(timedelta(seconds=offset))








############################################################
# _api_server
############################################################
#
# Which server a failed refresh's sentence names for an
# explorer API URL: Etherscan when the host carries its name,
# otherwise a block explorer's API — zkSync's and Linea's
# answer in Etherscan's shape but are not Etherscan, and a
# sentence naming Etherscan there would send the lecturer to
# the wrong status page. The keys are failure_reasons'
# SERVERS.
#
# Used by:
#   - EtherscanExplorer._remember_refresh
############################################################

def _api_server(url):
    host = (urlparse(url or '').hostname or '').lower()
    return 'etherscan' if 'etherscan' in host else 'explorer'








############################################################
# EtherscanExplorer
############################################################
#
# One instance serves every configured network. Methods in
# groups:
#
#   setup — __init__, is_supported_network
#   fetch — fetch_all_transactions_from_etherscan,
#           _claim_refresh_slot, _refresh_address,
#           _remember_refresh
#   store — store_transactions
#   serve — get_stored_transactions (_graph_answer),
#           get_transaction_days, set_address_name
#
# Used by:
#   - evm_routes.py — one shared instance for the graph
#     handlers
############################################################

class EtherscanExplorer:






    ############################################################
    # __init__
    ############################################################
    #
    # network_configs is main.py's EVM_NETWORK_CONFIGS — this
    # class only reads each entry's chain_id and 'explorer'
    # section. trusted_addresses (the faucet's own address) are
    # exempt from the public-hub detection: the faucet IS a
    # high-degree hub by design, yet it's the graph's root and
    # must always be scrapable.
    #
    # Used by:
    #   - evm_routes.py — at import time, the single instance
    ############################################################

    def __init__(self, network_configs, trusted_addresses=None):
        self.NETWORK_CONFIGS = network_configs
        self.ETHERSCAN_API_KEY = os.getenv('ETHERSCAN_API_KEY', '')
        # The key rides in the query string, so a failed request's
        # exception text carries it — scrubbed from the log
        remember_secret(self.ETHERSCAN_API_KEY)
        install_log_redaction()
        self.TRUSTED_ADDRESSES = {a.lower() for a in (trusted_addresses or []) if a}

        # (network, address) -> unix time of the last Etherscan
        # refresh. get_stored_transactions serves straight from SQLite
        # while the cache is younger than this window — the graph
        # frontend sweeps every address every few seconds, which would
        # otherwise hammer Etherscan into its rate limit.
        self.ETHERSCAN_REFRESH_INTERVAL = 60
        self.last_etherscan_fetch = {}
        # (network, address) -> the failure sentence of that
        # address' latest refresh, for as long as it is the
        # latest — a successful refresh removes the entry.
        # Answers carry it as refresh_error, so a refused key or
        # a rate limit shows on the graph, not only in the log.
        self.refresh_errors = {}
        # Guards both maps above: the slot is claimed BEFORE the
        # fetch, so concurrent requests for one address fetch
        # once, and a refresh's outcome is read whole
        self._refresh_lock = threading.Lock()






    ############################################################
    # is_supported_network
    ############################################################
    #
    # A network the GRAPH can serve: configured AND carrying an
    # explorer section with the API to scrape. A configured
    # network without one (arbitrumSepolia) is a faucet, not a
    # graph — the page hides the feature (has_explorer=false)
    # and a direct request is an honest 400 instead of a fetch
    # that fails deep inside and logs a traceback per sweep.
    #
    # Used by:
    #   - fetch_all_transactions_from_etherscan (below)
    #   - _graph_answer / get_transaction_days (below)
    ############################################################

    def is_supported_network(self, network):
        config = self.NETWORK_CONFIGS.get(network)
        return bool(config and config.get('explorer', {}).get('etherscan_api_url'))






    ############################################################
    # fetch_all_transactions_from_etherscan
    ############################################################
    #
    # Pulls an address' transactions from the Etherscan API
    # starting at start_block, 1000 records per page, until a
    # short page signals the end. Returns the rows together with
    # the failure that cut the paging short, or None when the
    # history arrived whole. Etherscan refuses with HTTP 200 —
    # status 0, NOTOK, its reason in the result field (rate
    # limits and bad API keys are the usual suspects): the raw
    # answer is logged and the reason raised in Etherscan's own
    # words under the prefix failure_reasons reads it by. An
    # answer that is no JSON object or carries no transaction
    # list is raised as an unexpected answer. Either raises —
    # unless earlier pages already arrived: those are returned,
    # and the failure only ends this refresh. At most
    # MAX_PAGES_PER_REFRESH pages per call; the incremental
    # resume fetches the rest next time.
    #
    # Used by:
    #   - _refresh_address (below)
    ############################################################

    def fetch_all_transactions_from_etherscan(self, address, network, start_block=0):
        if not self.is_supported_network(network):
            raise ValueError(f"Unsupported network: {network}")

        url = self.NETWORK_CONFIGS[network].get('explorer', {}).get('etherscan_api_url')
        if not url:
            raise ValueError(f"No explorer API configured for network: {network}")
        all_transactions = []
        page = 1

        while page <= MAX_PAGES_PER_REFRESH:
            params = {
                'module': 'account',
                'action': 'txlist',
                'address': address,
                'startblock': start_block,
                'endblock': 99999999,
                'page': page,
                'offset': 1000,
                'sort': 'asc',
                'chainid': self.NETWORK_CONFIGS[network]['chain_id'],
                'apikey': self.ETHERSCAN_API_KEY
            }
            try:
                response = requests.get(url, params=params, timeout=ETHERSCAN_TIMEOUT_S)
                response.raise_for_status()
                try:
                    result = response.json()
                except ValueError:
                    raise ValueError("Unexpected Etherscan answer: not JSON") from None
                if not isinstance(result, dict):
                    raise ValueError("Unexpected Etherscan answer: not a JSON object")

                if result.get('status') == '1':
                    transactions = result['result']
                    if not isinstance(transactions, list):
                        raise ValueError("Unexpected Etherscan answer: no transaction list")
                elif result.get('message') == 'No transactions found':
                    transactions = []
                else:
                    logging.error(f"Unexpected Etherscan answer for {address} on {network}: {json.dumps(result)[:500]}")
                    reason = result.get('result')
                    if not isinstance(reason, str) or not reason.strip():
                        reason = str(result.get('message') or 'Unknown error')
                    raise RuntimeError(f"Etherscan API error: {reason}")
            except Exception as error:
                # A failure mid-sequence (a rate limit on the class'
                # shared free key is routine) keeps the pages already
                # fetched: they are stored, the resume point moves, and
                # the next refresh continues from there instead of
                # replaying the same doomed fetch
                if all_transactions:
                    logging.warning(f"Etherscan page {page} for {address} on {network} failed — keeping the {len(all_transactions)} rows fetched so far")
                    return all_transactions, error
                raise

            all_transactions.extend(transactions)

            # A page shorter than the limit means we've seen everything.
            if len(transactions) < 1000:
                break

            page += 1

        return all_transactions, None






    ############################################################
    # store_transactions
    ############################################################
    #
    # Caches Etherscan transactions in the local SQLite
    # database with ONE upsert per row (ON CONFLICT of the
    # (network, hash) unique key refreshes the row in place),
    # batched through executemany — idempotent, so re-fetching
    # overlapping history never duplicates or drifts. Both
    # endpoints of every transfer are also seeded into the
    # addresses table, where the user can name them later.
    #
    # Used by:
    #   - _refresh_address (above)
    ############################################################

    def store_transactions(self, transactions, network):
        if not transactions:
            return

        tx_rows = []
        address_rows = set()

        # Only a wallet can ORIGINATE a transaction — a sender is
        # never a contract, whatever calldata it receives; nor is one
        # of the graph's own trusted roots
        senders = {tx['from'].lower() for tx in transactions}

        for tx in transactions:
            # A reverted transaction moved nothing — Etherscan lists
            # it with the value the sender ATTEMPTED; the graph shows
            # flows that happened
            if str(tx.get('isError', '0')) == '1' or str(tx.get('txreceipt_status', '1')) == '0':
                continue

            # Contract deployments have no 'to' — the recipient is
            # the freshly created contract address. A recipient that
            # receives CALLDATA is a contract too (token transfers,
            # approvals, …) — without this, a token contract like
            # LINK gets seeded as a "user", the graph sweeps it like
            # a wallet, and its GLOBAL history drags every stranger
            # on the testnet into our cache.
            recipient = tx.get('to', '')
            if recipient == '' or recipient == None:
                is_contract = 1
                recipient = tx.get('contractAddress', '')
            else:
                calldata = tx.get('input') or '0x'
                is_contract = 1 if calldata not in ('', '0x') else 0
                if recipient.lower() in senders or recipient.lower() in self.TRUSTED_ADDRESSES:
                    is_contract = 0

            tx_rows.append((
                network.lower(), tx['from'].lower(), recipient.lower(),
                float(tx['value']) / 10**18, tx['hash'],
                int(tx['blockNumber']), int(tx['timeStamp']),
            ))
            address_rows.add((tx['from'].lower(), "", 0))
            address_rows.add((recipient.lower(), "", is_contract))

        with get_db_connection() as conn:
            conn.executemany('''
                INSERT INTO Graph_Transactions (network, from_address, to_address, value, hash, block_number, timestamp)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(network, hash) DO UPDATE SET
                    from_address = excluded.from_address,
                    to_address = excluded.to_address,
                    value = excluded.value,
                    block_number = excluded.block_number,
                    timestamp = excluded.timestamp
            ''', tx_rows)

            # Escalation-only upsert: an address once recognized as a
            # contract STAYS a contract, even if it was first seen as
            # a plain recipient — never the other way around…
            conn.executemany('''
                INSERT INTO Graph_Addresses (address, name, is_contract)
                VALUES (?, ?, ?)
                ON CONFLICT(address) DO UPDATE SET
                    is_contract = MAX(COALESCE(Graph_Addresses.is_contract, 0), excluded.is_contract)
            ''', sorted(address_rows))

            # …except that a proven WALLET (it sent a transaction) is
            # never a contract, whatever an earlier batch guessed
            conn.executemany('''
                INSERT INTO Graph_Addresses (address, name, is_contract)
                VALUES (?, '', 0)
                ON CONFLICT(address) DO UPDATE SET is_contract = 0
            ''', [(sender,) for sender in sorted(senders)])






    ############################################################
    # _claim_refresh_slot
    ############################################################
    #
    # Take this address' refresh slot for the next interval —
    # atomically, BEFORE the fetch, so concurrent requests (a
    # lecture hall opening the graph in the same minute) fetch
    # once, and a failed refresh spends its interval like a
    # successful one instead of being retried by every sweep of
    # every tab. True when the caller should refresh now.
    #
    # Used by:
    #   - _graph_answer (below)
    ############################################################

    def _claim_refresh_slot(self, fetch_key):
        now = int(time.time())
        with self._refresh_lock:
            if now - self.last_etherscan_fetch.get(fetch_key, 0) < self.ETHERSCAN_REFRESH_INTERVAL:
                return False
            self.last_etherscan_fetch[fetch_key] = now
            return True






    ############################################################
    # _refresh_address
    ############################################################
    #
    # One INCREMENTAL Etherscan -> SQLite refresh: resume from
    # the block this address' own last refresh reached (minus
    # the small reorg overlap) instead of re-pulling the entire
    # history — the common live refresh fetches zero or a
    # handful of rows instead of thousands. An address never
    # refreshed starts from block 0 and gets its full past.
    #
    # Only the address' OWN refresh moves its mark in
    # Graph_Scrapes. Rows stored while refreshing a neighbour
    # (the faucet's payout to a student) don't: the history
    # before them was never fetched for this address.
    #
    # A fetched history that turns out to belong to a PUBLIC
    # HUB (more distinct counterparties than
    # HUB_COUNTERPARTY_THRESHOLD) is thrown away instead of
    # stored, and the address is flagged is_hub so it is never
    # scraped again — one class wallet donating to a community
    # faucet must not drag 2000 strangers into the graph.
    #
    # A refresh that fails outright raises; one whose paging was
    # cut short keeps the pages that did arrive and returns the
    # failure that ended it, None when the history arrived
    # whole — either way the caller remembers the outcome.
    #
    # Used by:
    #   - _graph_answer (below)
    ############################################################

    def _refresh_address(self, network, address):
        with get_db_connection() as conn:
            row = conn.execute('''
                SELECT last_block FROM Graph_Scrapes
                WHERE network = ? AND address = ?
            ''', [network.lower(), address.lower()]).fetchone()

        last_block = row[0] if row else None
        start_block = 0 if last_block is None else max(0, last_block - REORG_OVERLAP_BLOCKS)

        transactions, cut_short = self.fetch_all_transactions_from_etherscan(address, network, start_block)

        if address.lower() not in self.TRUSTED_ADDRESSES:
            counterparties = set()
            for tx in transactions:
                counterparties.add(tx['from'].lower())
                counterparties.add((tx.get('to') or '').lower())

            # The degree is counted against the CACHE, not the batch:
            # an address first indexed while small and refreshed a few
            # rows at a time must still trip the threshold as it grows
            with get_db_connection() as conn:
                for row in conn.execute('''
                    SELECT from_address, to_address FROM Graph_Transactions
                    WHERE network = ? AND (from_address = ? OR to_address = ?)
                ''', [network.lower(), address.lower(), address.lower()]):
                    counterparties.add(row[0])
                    counterparties.add(row[1])

            counterparties.discard(address.lower())
            counterparties.discard('')

            if len(counterparties) > HUB_COUNTERPARTY_THRESHOLD:
                logging.warning(
                    f"{address} on {network} looks like a public hub "
                    f"({len(counterparties)} counterparties) — flagged as is_hub, history not stored"
                )
                with get_db_connection() as conn:
                    conn.execute('''
                        INSERT INTO Graph_Addresses (address, name, is_contract, is_hub)
                        VALUES (?, '', 0, 1)
                        ON CONFLICT(address) DO UPDATE SET is_hub = 1
                    ''', [address.lower()])
                return cut_short

        self.store_transactions(transactions, network)

        # The mark moves only after the rows are stored — a failed
        # store fetches them again next time
        reached = max((int(tx['blockNumber']) for tx in transactions), default=last_block or 0)
        with get_db_connection() as conn:
            conn.execute('''
                INSERT INTO Graph_Scrapes (network, address, last_block)
                VALUES (?, ?, ?)
                ON CONFLICT(network, address) DO UPDATE SET
                    last_block = MAX(Graph_Scrapes.last_block, excluded.last_block)
            ''', [network.lower(), address.lower(), reached])
        return cut_short






    ############################################################
    # _remember_refresh
    ############################################################
    #
    # Records how an address' refresh ended: the failure
    # sentence of the failure that ended it — the whole fetch's
    # or the one that cut its paging short — told in the name of
    # the server the network's explorer API is (Etherscan's or
    # another block explorer's), or nothing once a refresh
    # succeeded. The API key the failure's text may carry is
    # scrubbed by failure_sentence.
    #
    # Used by:
    #   - _graph_answer (below)
    ############################################################

    def _remember_refresh(self, network, fetch_key, failure):
        sentence = None
        if failure is not None:
            api_url = self.NETWORK_CONFIGS[network]['explorer']['etherscan_api_url']
            sentence = failure_sentence('Nepavyko atnaujinti transakcijų sąrašo', failure,
                                        _api_server(api_url), ETHERSCAN_TIMEOUT_S)

        with self._refresh_lock:
            if sentence:
                self.refresh_errors[fetch_key] = sentence
            else:
                self.refresh_errors.pop(fetch_key, None)






    ############################################################
    # get_stored_transactions
    ############################################################
    #
    # The transaction graph's data (_graph_answer below) — or,
    # when reading the cache fails, the sentence saying why
    # instead of a bare 500: a locked, unreadable or missing
    # database is told in SQLite's own words. A failed
    # Etherscan refresh is no such failure; the cache is served
    # with refresh_error instead.
    #
    # Used by:
    #   - evm_routes.py —
    #     GET /api/evm/<network>/get-stored-transactions
    ############################################################

    def get_stored_transactions(self, network, address, from_ts, to_ts):
        try:
            return self._graph_answer(network, address, from_ts, to_ts)
        except Exception as error:
            logging.exception(f"Serving the graph of {address} on {network} failed")
            return {"error": failure_sentence('Nepavyko perskaityti išsaugotų transakcijų', error, 'database')}, 500






    ############################################################
    # _graph_answer
    ############################################################
    #
    # Data for the frontend's transaction graph: refresh the
    # cache from Etherscan (at most once a minute per address —
    # the graph sweeps aggressively), then aggregate the
    # transfers inside the [from_ts, to_ts) unix window into
    # "flows" — one row per (from, to) pair with the summed
    # value and count, plus the display names and last-seen
    # timestamps of both endpoints. The window comes from the
    # page's date slider; its boundaries are computed in the
    # student's BROWSER, so "today" means their local midnight,
    # not the server's.
    #
    # The answer also carries refresh_error: the failure
    # sentence of this address' latest refresh while that
    # refresh failed, null otherwise — whether or not this
    # request refreshed. A contract or public hub, never
    # scraped, has none to report.
    #
    # Used by:
    #   - get_stored_transactions (above)
    ############################################################

    def _graph_answer(self, network, address, from_ts, to_ts):
        if not address:
            return {"error": "Trūksta adreso"}, 400
        if not ADDRESS_PATTERN.match(address):
            return {"error": "Neteisingas adresas"}, 400
        if not self.is_supported_network(network):
            return {"error": f"Nepalaikomas tinklas: {network}"}, 400
        if from_ts is None or to_ts is None or from_ts >= to_ts:
            return {"error": "Reikalingas teisingas laiko intervalas (from < to)"}, 400


        # STEP 1: refresh from Etherscan — but only when it can
        # matter. A LIVE window (touching the last hour) refreshes as
        # before, throttled to once per ETHERSCAN_REFRESH_INTERVAL
        # per address. A HISTORICAL window serves straight from
        # SQLite: the full-history scrape captured old days long ago
        # and they cannot change — unless this address was NEVER
        # scraped itself (rows from a neighbour's scrape don't
        # count), in which case one fetch fills in its past.
        # A known CONTRACT or PUBLIC HUB is never scraped at
        # all: a global contract's history (a token like LINK)
        # or a community faucet's is the whole testnet's
        # traffic, not this graph's neighborhood — its cached
        # faucet-related rows are served, nothing more. However
        # the refresh ends, its outcome is remembered for the
        # answers that follow (_remember_refresh).
        # ===========================================================
        fetch_key = (network, address.lower())
        is_live_window = to_ts > int(time.time()) - 3600

        with get_db_connection() as conn:
            row = conn.execute(
                'SELECT is_contract, is_hub FROM Graph_Addresses WHERE address = ?', [address.lower()]
            ).fetchone()
            never_scrape = bool(row and (row[0] or row[1]))

            needs_first_fetch = False
            if not is_live_window:
                scraped = conn.execute('''
                    SELECT 1 FROM Graph_Scrapes
                    WHERE network = ? AND address = ?
                ''', [network.lower(), address.lower()]).fetchone()
                needs_first_fetch = scraped is None

        should_refresh = (is_live_window or needs_first_fetch) and not never_scrape
        if should_refresh and self._claim_refresh_slot(fetch_key):
            try:
                failure = self._refresh_address(network, address)
            except Exception as error:
                # Etherscan being down must not blank the graph — log
                # it and serve whatever SQLite already has; the slot
                # stays spent, the next interval retries.
                logging.exception(f"Etherscan refresh failed for {address} on {network}; serving cached data")
                failure = error
            self._remember_refresh(network, fetch_key, failure)


        # STEP 2: aggregate the window. GetLatestUpdate: when each
        # address was last seen on either side of a transaction —
        # scoped to THIS network, so the cost never grows with the
        # other networks' history. GetFlows: the aggregated
        # transfers, already packed as JSON objects so the final
        # SELECT can return the whole result as a single JSON array.
        # The range predicate rides on the (network, timestamp)
        # index — no date column needed, the timestamp already IS
        # the date.
        # ==========================================================
        with get_db_connection() as conn:
            sqlQueryResult = conn.execute('''
                WITH GetLatestUpdate AS (
                    SELECT
                        address,
                        MAX(timestamp) as timestamp
                    FROM
                    (
                        SELECT
                            from_address AS address,
                            MAX(timestamp) as timestamp
                        FROM
                            Graph_Transactions
                        WHERE network = ? AND timestamp >= ? AND timestamp < ?
                        GROUP BY from_address

                        UNION ALL
                        SELECT
                            to_address AS address,
                            MAX(timestamp)
                        FROM
                            Graph_Transactions
                        WHERE network = ? AND timestamp >= ? AND timestamp < ?
                        GROUP BY to_address
                    )
                    GROUP BY address
                ),

                GetFlows AS (
                    SELECT
                        json_object(
                            'from_address',         Graph_Transactions.from_address,
                            'from_name',            addr_from.name,
                            'from_timestamp',       latest_update_from.timestamp,

                            'to_address',           Graph_Transactions.to_address,
                            'to_name',              addr_to.name,
                            'to_timestamp',         latest_update_to.timestamp,
                            'from_addr_contract',   addr_from.is_contract,
                            'to_addr_contract',     addr_to.is_contract,
                            'from_addr_hub',        addr_from.is_hub,
                            'to_addr_hub',          addr_to.is_hub,

                            'value',                SUM(Graph_Transactions.value),
                            'count',                COUNT(*)
                        ) as JSON
                    FROM
                        Graph_Transactions

                    LEFT JOIN Graph_Addresses AS addr_from
                        ON addr_from.address = Graph_Transactions.from_address
                    LEFT JOIN Graph_Addresses AS addr_to
                        ON addr_to.address = Graph_Transactions.to_address

                    LEFT JOIN GetLatestUpdate AS latest_update_from
                        ON latest_update_from.address = Graph_Transactions.from_address
                    LEFT JOIN GetLatestUpdate AS latest_update_to
                        ON latest_update_to.address = Graph_Transactions.to_address

                    WHERE
                        network = ? AND
                        (from_address = ? OR to_address = ?) AND
                        Graph_Transactions.timestamp >= ? AND
                        Graph_Transactions.timestamp < ?
                    GROUP BY Graph_Transactions.from_address, Graph_Transactions.to_address
                )

                SELECT
                    json_group_array(
                        JSON(
                            JSON
                        )
                    )
                FROM
                    GetFlows
            ''', [network.lower(), from_ts, to_ts, network.lower(), from_ts, to_ts,
                  network.lower(), address.lower(), address.lower(), from_ts, to_ts])

            result = sqlQueryResult.fetchone()
            transactions_json = result[0] if result else '[]'

        # Read under the lock a refresh in another request writes
        # its outcome under
        with self._refresh_lock:
            refresh_error = None if never_scrape else self.refresh_errors.get(fetch_key)

        return {"transactions": json.loads(transactions_json), "refresh_error": refresh_error}, 200






    ############################################################
    # get_transaction_days
    ############################################################
    #
    # Every day (as 'YYYY-MM-DD') on which the given ROOT
    # address itself transacted, with that day's transaction
    # count — the page's date slider lists exactly these. Days
    # where only unrelated addresses moved are deliberately
    # absent: the graph grows breadth-first from the root, so
    # such a day would render one lonely faucet node. `tz` is
    # the BROWSER'S IANA zone name (Intl's timeZone), and every
    # row is bucketed in that zone with its OWN date's offset —
    # DST-correct, so the list always matches the page's
    # rangeOfDay(), which turns a picked day back into a window
    # the same way. A bare numeric offset (seconds from UTC,
    # clamped to ±14 h) is still accepted as the old form; an
    # unknown zone falls back to UTC. A database that cannot be
    # read is answered with the sentence saying why.
    #
    # Used by:
    #   - evm_routes.py —
    #     GET /api/evm/<network>/transaction-days
    ############################################################

    def get_transaction_days(self, network, tz, address):
        if not self.is_supported_network(network):
            return {"error": f"Nepalaikomas tinklas: {network}"}, 400
        if not address:
            return {"error": "Trūksta adreso"}, 400
        if not ADDRESS_PATTERN.match(address):
            return {"error": "Neteisingas adresas"}, 400

        zone = _zone_of(tz)
        try:
            with get_db_connection() as conn:
                rows = conn.execute('''
                    SELECT timestamp
                    FROM Graph_Transactions
                    WHERE network = ?
                      AND (from_address = ? OR to_address = ?)
                ''', [network.lower(), address.lower(), address.lower()]).fetchall()
        except Exception as error:
            logging.exception(f"Reading the transaction days of {address} on {network} failed")
            return {"error": failure_sentence('Nepavyko gauti dienų sąrašo', error, 'database')}, 500

        counts = Counter(
            datetime.fromtimestamp(row[0], timezone.utc).astimezone(zone).strftime('%Y-%m-%d')
            for row in rows
        )
        return {"days": [{"day": day, "count": counts[day]} for day in sorted(counts)]}, 200






    ############################################################
    # set_address_name
    ############################################################
    #
    # Lets the user label an address shown in the transaction
    # graph. An upsert, not an UPDATE: naming an address the
    # cache hasn't seen yet must create the row, not silently
    # do nothing — the label then survives until the address
    # shows up in a transaction. The one user-written INSERT in
    # the app: the address must be a real one, and the label is
    # cut to MAX_NAME_LENGTH (the dialog already stops there). A
    # write the database refuses is answered with the sentence
    # saying why, which the dialog shows under the field.
    #
    # Used by:
    #   - evm_routes.py — GET /api/evm/set-address-name
    ############################################################

    def set_address_name(self, address, name):
        if not address:
            return {"error": "Trūksta adreso"}, 400
        if not ADDRESS_PATTERN.match(address):
            return {"error": "Neteisingas adresas"}, 400

        label = (name or '').strip()[:MAX_NAME_LENGTH]
        try:
            with get_db_connection() as conn:
                conn.execute('''
                    INSERT INTO Graph_Addresses (address, name, is_contract)
                    VALUES (?, ?, 0)
                    ON CONFLICT(address) DO UPDATE SET name = excluded.name
                ''', [address.lower(), label])
        except Exception as error:
            logging.exception(f"Saving the name of {address} failed")
            return {"error": failure_sentence('Nepavyko išsaugoti pavadinimo', error, 'database')}, 500

        return {"status": "OK"}, 200
