############################################################
#  [*] EVM Faucet
#
#  A faucet for EVM chains (Sepolia and friends), talking to
#  each network through a Web3 HTTP provider (Infura or any
#  custom RPC URL from the network config).
#
#  How a payout works, end to end:
#
#    1. The student signs a fixed Lithuanian message (with a
#       nonce) in MetaMask; the signature proves they control
#       the address they're asking to fund.
#    2. The faucet checks the address doesn't already hold a
#       full chunk, that the cooldown has passed, and that the
#       faucet wallet itself still has coins.
#    3. A plain value transfer is handed to web3's sign-and-
#       send middleware, which fills the pending nonce and
#       chain id, signs with the faucet key (shared with the
#       UTXO faucet) and broadcasts.
#
#  Built for classroom load: the polled faucet balance is
#  cached for a few seconds, payouts are serialized per
#  network (nonces are per chain — different chains never
#  contend), and every chain is warmed up at startup with a
#  console report — including a chain-id check that catches a
#  wrong RPC URL before the frontend and the faucet drift
#  onto different chains (rerun before the first payout if
#  the RPC was unreachable at startup — see _verify_chain_id).
#
#  The transaction-graph scraper that used to live here is
#  explorer.py's EtherscanExplorer — a separate feature, a
#  separate class.
#
#  Used by:
#    - evm_routes.py — the Flask endpoints under /api/evm/*
#    - erc20_faucet.py — borrows the connections, signature
#      check and per-network send locks
############################################################


import os
import time
import logging
import threading

from web3 import Web3
from eth_account import Account
from eth_account.messages import encode_defunct

from ..cooldown import CooldownTable
from ..icons import icon_url
from ..env_secrets import resolve_placeholders, install_log_redaction
from ..failure_reasons import failure_sentence

# web3 v7 renamed this middleware — accept either name so an
# image upgrade doesn't break payouts
try:
    from web3.middleware import construct_sign_and_send_raw_middleware
except ImportError:
    from web3.middleware import SignAndSendRawMiddlewareBuilder
    construct_sign_and_send_raw_middleware = SignAndSendRawMiddlewareBuilder.build


# How long a polled faucet balance is served from cache. The page
# polls every few seconds per open browser tab; payouts drop the
# cached entry, so a claim shows up immediately regardless.
BALANCE_CACHE_TTL = 10

# How long one call to a network's RPC may take — a dead
# endpoint fails the request instead of hanging the Flask
# worker, and a failure sentence can say how long it waited
RPC_TIMEOUT_S = 10

# The gas limit every payout carries — generous, unused gas is
# refunded — and what the node reserves up front with the value
GAS_LIMIT = 210000

# What a payout offers over the quoted gas price — see
# payout_gas_price. The base fee can rise 12.5% a block, so
# double still covers it five blocks on
GAS_PRICE_HEADROOM = 2

# Seconds one address must wait between payouts on one network
COOLDOWN_SECONDS = 60

# The network the picker preselects. A key of _CONFIG/coins.py's
# EVM map — when the operator drops that network, get_networks
# falls back to the lowest picker id instead.
DEFAULT_NETWORK = 'sepolia'








############################################################
# EVMFaucet
############################################################
#
# One instance serves every configured network. Methods in
# groups:
#
#   setup   — __init__, _warm_up_networks, _verify_chain_id
#   locks   — send_lock_for
#   queries — _faucet_balance, payout_gas_price
#   faucet  — is_supported_network, verify_signature,
#             request_eth, get_faucet_balance, get_networks
#
# The transaction-graph scraper that used to live here is
# explorer.py's EtherscanExplorer now.
#
# Used by:
#   - evm_routes.py — one shared instance for all handlers
#   - erc20_faucet.py — the ERC-20 faucet is composed with
#     this instance
############################################################

class EVMFaucet:






    ############################################################
    # __init__
    ############################################################
    #
    # Wires one faucet for every configured network: a Web3
    # instance per network from the config's faucet.rpc_url —
    # each carrying the sign-and-send middleware, so a payout
    # is one w3.eth.send_transaction call — the shared faucet
    # key normalized to 0x + 64 hex characters, and the
    # in-memory cooldown table. network_configs is main.py's
    # EVM_NETWORK_CONFIGS — sectioned into top-level identity
    # plus 'faucet', 'metamask' and 'explorer' parts.
    #
    # Used by:
    #   - evm_routes.py — at import time, the single instance
    ############################################################

    def __init__(self, network_configs):
        self.APP_DEBUG = os.getenv('APP_DEBUG', 'false').lower() == "true"

        self.NETWORK_CONFIGS = network_configs

        # Same private key as every other family, so one funded
        # identity covers every chain the site offers. Normalized the
        # same way in EVERY family, both directions: zfill pads a short
        # key on the LEFT (stripped leading zeros), [:64] truncates
        # an over-long one. The stack prefers RUNNING off an
        # imperfect key over refusing to serve — identical
        # truncation keeps every faucet on ONE identity. Anything
        # that still fails (non-hex junk) is logged and leaves the
        # account as None: payouts answer a configuration error,
        # the faucet serves regardless.
        self.FAUCET_PRIVATE_KEY = os.getenv('FAUCET_PRIVATE_KEY')
        if self.FAUCET_PRIVATE_KEY:
            self.FAUCET_PRIVATE_KEY = "0x" + self.FAUCET_PRIVATE_KEY.replace("0x", "").zfill(64)[:64]

        try:
            self.FAUCET_ACCOUNT = Account.from_key(self.FAUCET_PRIVATE_KEY) if self.FAUCET_PRIVATE_KEY else None
        except Exception:
            logging.exception("Invalid FAUCET_PRIVATE_KEY for the EVM faucet")
            self.FAUCET_ACCOUNT = None
        self.FAUCET_ADDRESS = self.FAUCET_ACCOUNT.address if self.FAUCET_ACCOUNT else None

        # One Web3 instance per network, created up front from the
        # config's faucet.rpc_url. <NAME> placeholders in the URL are
        # environment variable references, resolved here and only
        # here — the config file itself never holds the Infura key,
        # an unset one fails the boot, and the resolved value is
        # scrubbed from every log line (env_secrets.py). The
        # sign-and-send middleware turns every
        # eth_sendTransaction from the faucet address into: fill the
        # PENDING nonce and chain id, sign locally, broadcast raw —
        # no payout path builds or signs transactions by hand.
        install_log_redaction()
        self.w3_instances = {}
        for network in self.NETWORK_CONFIGS:
            rpc_url_template = self.NETWORK_CONFIGS[network]['faucet']['rpc_url']
            rpc_url = resolve_placeholders(rpc_url_template, f"EVM network '{network}' rpc_url")

            request_kwargs = {
                'timeout': RPC_TIMEOUT_S
            }
            w3 = Web3(Web3.HTTPProvider(rpc_url, request_kwargs=request_kwargs))
            if self.FAUCET_ACCOUNT:
                w3.middleware_onion.add(construct_sign_and_send_raw_middleware(self.FAUCET_ACCOUNT))
            self.w3_instances[network] = w3

        # Per-(network, address) cooldown between payouts — the slot
        # is claimed atomically before the payout work and released
        # on failure (see app/cooldown.py for the in-memory
        # trade-offs).
        self.cooldowns = CooldownTable(COOLDOWN_SECONDS)

        # network -> the lock serializing that chain's payouts, native
        # AND ERC-20 (same wallet, same per-chain nonce sequence — see
        # send_lock_for). Per network on purpose: a Sepolia payout has
        # no business blocking a Hoodi one.
        self._send_locks = {}

        # network -> (unix time, balance in whole ETH) for the polled
        # faucet balance — see _faucet_balance. Pre-filled by the
        # warmup below.
        self._balance_cache = {}

        # Networks whose RPC has passed the chain-id check — see
        # _verify_chain_id. Filled by the warmup; a network whose
        # RPC was down at startup earns its entry on its first
        # payout instead.
        self._verified_networks = set()

        # network -> (unix time, exception) of the last chain-id probe
        # that could not reach the RPC — see _verify_chain_id
        self._chain_probe_failures = {}

        # network -> the chain id its RPC answered when that was NOT
        # the config's, for the refusal to name — see
        # wrong_chain_sentence
        self._wrong_chain_ids = {}

        self._warm_up_networks()






    ############################################################
    # _warm_up_networks
    ############################################################
    #
    # The startup warmup, one thread per network so the
    # slowest RPC bounds the wall time: run the chain-id check
    # (see _verify_chain_id — a mismatch screams instead of
    # counting as ready), then pre-fetch the faucet balance
    # into the cache, so the first page load answers instantly.
    # Success and failure both go to the console; a failed
    # network does NOT kill the app — the other networks and
    # faucets keep serving, and a network that was unreachable
    # here gets its chain-id check on its first payout instead.
    #
    # Used by:
    #   - __init__ (above)
    ############################################################

    def _warm_up_networks(self):

        def warm(network, w3):
            try:
                if not self._verify_chain_id(network):
                    return

                chain_id = self.NETWORK_CONFIGS[network].get('chain_id')
                if self.FAUCET_ADDRESS:
                    balance_eth = float(w3.from_wei(w3.eth.get_balance(self.FAUCET_ADDRESS), 'ether'))
                    self._balance_cache[network] = (int(time.time()), balance_eth)
                    print(f"[EVM] {network} ready — chain id {chain_id}, faucet balance {balance_eth:.4f}")
                else:
                    print(f"[EVM] {network} connected (chain id {chain_id}) — but NO FAUCET KEY is configured, payouts will fail")
            except Exception:
                logging.exception(f"[EVM] {network} FAILED to warm up")

        threads = [
            threading.Thread(target=warm, args=(network, w3), name=f'evm-warmup-{network}')
            for network, w3 in self.w3_instances.items()
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()






    ############################################################
    # _verify_chain_id
    ############################################################
    #
    # THE config-sanity gate: the chain id the RPC answers must
    # match the config's — a mismatch means the frontend (which
    # trusts the config) and the faucet (which pays over the
    # RPC) would operate on DIFFERENT chains. Checked once per
    # network and cached, so the RPC round-trip happens only on
    # the first call that gets an answer; a mismatch is NOT
    # cached — a fixed RPC URL heals on the next check — but the
    # chain id the RPC answered is noted for the refusal to
    # name (wrong_chain_sentence). The
    # payout paths rerun it so a network whose RPC was down
    # during the warmup can't skip the check for the life of
    # the process. A transport failure propagates as-is: the
    # caller decides.
    #
    # Used by:
    #   - _warm_up_networks (above)
    #   - request_eth (below) — refuses the payout on mismatch
    #   - erc_faucet/erc20_faucet.py — request_tokens, the same
    #     refusal before a token payout
    ############################################################

    def _verify_chain_id(self, network):
        if network in self._verified_networks:
            return True

        # An unreachable RPC is remembered for BALANCE_CACHE_TTL —
        # every claim during an outage would otherwise repeat the
        # probe and its timeout, one parked thread per claim
        failed = self._chain_probe_failures.get(network)
        if failed and int(time.time()) - failed[0] < BALANCE_CACHE_TTL:
            raise failed[1]

        try:
            actual_chain_id = int(self.w3_instances[network].eth.chain_id)
        except Exception as error:
            self._chain_probe_failures[network] = (int(time.time()), error)
            raise
        expected_chain_id = self.NETWORK_CONFIGS[network].get('chain_id')
        if actual_chain_id != expected_chain_id:
            logging.error(
                f"[EVM] {network} CHAIN ID MISMATCH — config says {expected_chain_id}, "
                f"the RPC answers {actual_chain_id}; check faucet.rpc_url"
            )
            self._wrong_chain_ids[network] = actual_chain_id
            return False

        self._verified_networks.add(network)
        return True






    ############################################################
    # wrong_chain_sentence
    ############################################################
    #
    # The refusal when a network's RPC answers another chain
    # than the config names: both chain ids, so the operator
    # sees at once which side is wrong.
    #
    # Used by:
    #   - request_eth (below)
    #   - erc_faucet/erc20_faucet.py — request_tokens
    ############################################################

    def wrong_chain_sentence(self, network):
        expected = self.NETWORK_CONFIGS[network].get('chain_id')
        actual = self._wrong_chain_ids.get(network)
        return (f"Tinklo konfigūracijos klaida: RPC serveris priklauso kitam tinklui "
                f"(jo grandinės ID {actual}, o turi būti {expected}). Praneškite dėstytojui.")






    ############################################################
    # is_supported_network
    ############################################################
    #
    # Used by:
    #   - request_eth / get_faucet_balance (below)
    ############################################################

    def is_supported_network(self, network):
        return network in self.NETWORK_CONFIGS






    ############################################################
    # verify_signature
    ############################################################
    #
    # Recovers the signer from an EIP-191 personal_sign
    # signature and checks it matches the address asking for
    # coins — proves the requester controls (or once
    # controlled) that wallet, nothing more: the message is
    # bound to no chain, token or moment, so a captured claim
    # stays valid. Accepted — it can only ever pay the
    # signer's own address with testnet coin, and a fresh
    # keypair is cheaper than a replay anyway. Any decoding
    # hiccup counts as "not verified".
    #
    # Used by:
    #   - request_eth (below)
    #   - erc_faucet/erc20_faucet.py — request_tokens
    ############################################################

    def verify_signature(self, network, address, message, signature):
        w3 = self.w3_instances[network]
        try:
            message_hash = encode_defunct(text=message)
            signer = w3.eth.account.recover_message(message_hash, signature=signature)
            return signer.lower() == (address or '').lower()
        except Exception:
            return False






    ############################################################
    # send_lock_for
    ############################################################
    #
    # The lock serializing one network's payouts. Shared BY
    # DESIGN with the ERC-20 faucet: native and token payouts
    # spend from the same wallet, so on any one chain they
    # must take turns reading the pending nonce. setdefault is
    # atomic under the GIL, so no extra locking here.
    #
    # Used by:
    #   - request_eth (below)
    #   - erc20_faucet.py — request_tokens
    ############################################################

    def send_lock_for(self, network):
        return self._send_locks.setdefault(network, threading.Lock())






    ############################################################
    # _faucet_balance
    ############################################################
    #
    # The faucet's balance on one chain in whole ETH, cached
    # for BALANCE_CACHE_TTL seconds — the frontend polls it
    # every few seconds per open browser tab, and a classroom
    # of open tabs would otherwise burn an Infura call per
    # poll. request_eth drops the entry after a payout, so the
    # next poll shows the new number immediately.
    #
    # Used by:
    #   - get_faucet_balance (below)
    #   - _warm_up_networks (above) — pre-fills it
    ############################################################

    def _faucet_balance(self, network):
        cached = self._balance_cache.get(network)
        if cached and int(time.time()) - cached[0] < BALANCE_CACHE_TTL:
            if isinstance(cached[1], Exception):
                raise cached[1]
            return cached[1]

        w3 = self.w3_instances[network]
        try:
            balance_eth = float(w3.from_wei(w3.eth.get_balance(self.FAUCET_ADDRESS), 'ether'))
        except Exception as error:
            # A FAILED read is remembered for the same TTL: during an
            # outage every poll from every tab would otherwise repeat
            # the full round-trip (and its timeout) instead of
            # answering from the remembered failure
            self._balance_cache[network] = (int(time.time()), error)
            raise
        self._balance_cache[network] = (int(time.time()), balance_eth)
        return balance_eth






    ############################################################
    # payout_gas_price
    ############################################################
    #
    # The gas price a payout offers: the RPC's quote times
    # GAS_PRICE_HEADROOM. The quote is the base fee of that
    # moment — offered bare, a payout is stranded as soon as
    # the fee rises, and the chain's later payouts queue behind
    # it.
    #
    # Used by:
    #   - request_eth (below)
    #   - erc_faucet/erc20_faucet.py — request_tokens
    ############################################################

    def payout_gas_price(self, network):
        return self.w3_instances[network].eth.gas_price * GAS_PRICE_HEADROOM






    ############################################################
    # request_eth
    ############################################################
    #
    # The actual payout: validate everything, then broadcast
    # one chunk-sized value transfer. Sends are serialized and
    # the nonce counts pending transactions, so a whole class
    # claiming at once can't collide on the same nonce. Returns
    # a (payload, http_status) tuple; user-facing errors are
    # Lithuanian, and a failure on the chain's side names its
    # cause — the RPC server's or the node's (failure_sentence).
    #
    # Used by:
    #   - evm_routes.py — GET /api/evm/<network>/request
    ############################################################

    def request_eth(self, network, to_address, signature, nonce):
        if not self.is_supported_network(network):
            return {"error": f"Nepalaikomas tinklas: {network}"}, 400

        if not self.FAUCET_ADDRESS:
            return {"error": "Čiaupo adresas nesukonfigūruotas"}, 500

        w3 = self.w3_instances[network]
        amount_to_send = self.NETWORK_CONFIGS[network]['faucet']['chunk_size']
        amount_to_send_wei = Web3.to_wei(float(amount_to_send), 'ether')


        # STEP 1: input validation — all parameters present and the
        # address parses. Local checks come BEFORE any round-trip:
        # a typo must not cost an RPC call (or, with the RPC down,
        # a 10 s wait) to be told it is a typo.
        # =========================================================
        if not all([to_address, signature, nonce]):
            return {"error": "Trūksta reikalingų parametrų"}, 400

        try:
            to_address = w3.to_checksum_address(to_address)
        except Exception:
            return {"error": "Neteisingas adresas"}, 400

        if not w3.is_address(to_address):
            return {"error": "Neteisingas adresas"}, 400

        # A network whose RPC was down at startup skipped the
        # warmup's chain-id check — settle it now (one cached
        # round-trip) rather than pay out over a misconfigured RPC.
        try:
            if not self._verify_chain_id(network):
                return {"error": self.wrong_chain_sentence(network)}, 500
        except Exception as error:
            return {"error": failure_sentence('Tinklas nepasiekiamas', error, 'rpc', RPC_TIMEOUT_S,
                                              then='Bandykite vėliau.')}, 503


        # STEP 2: signature check. This is the exact message the
        # frontend asks MetaMask to sign — any mismatch (different
        # nonce, different wording) fails recovery.
        # ========================================================
        # The exact bytes the wallet signed — the wording (its missing
        # commas included) is the contract with the frontend hook that
        # builds the same string; never reword it on one side alone.
        message = f"Pasirašykite žinutę kad patvirtintumėte jog naudojate šią piniginę. Nonce: {nonce}"
        if not self.verify_signature(network, to_address, message, signature):
            return {"error": "Parašas neatitinka nurodyto adreso. Prijunkite tą pačią piniginę ir bandykite dar kartą."}, 403


        # STEP 3: eligibility — no top-up if the wallet already holds
        # a full chunk, the per-address cooldown slot must be free,
        # and the faucet itself must still have coins.
        # ===========================================================
        try:
            user_balance = w3.eth.get_balance(to_address)
        except Exception as error:
            return {"error": failure_sentence('Nepavyko gauti jūsų piniginės balanso', error, 'rpc', RPC_TIMEOUT_S)}, 500

        if user_balance >= amount_to_send_wei:
            return {"error": f"Jūsų piniginėje jau yra pakankamai {self.NETWORK_CONFIGS[network]['faucet']['short_name']}."}, 400

        # The cooldown slot is check-and-CLAIMED atomically, per
        # (network, address) — claiming on one chain doesn't lock the
        # same wallet out of the others, and two parallel requests
        # from the same address can't both pass the check and get
        # paid twice. Every failure path below releases the slot.
        cooldown_key = (network, to_address.lower())
        remaining = self.cooldowns.claim(cooldown_key)
        if remaining:
            return {"error": f"Kriptovaliuta jums jau išsiųsta. Daugiau galėsite pasiimti už {remaining} sek."}, 429

        try:
            faucet_balance = w3.eth.get_balance(self.FAUCET_ADDRESS)
            gas_price = self.payout_gas_price(network)
        except Exception as error:
            self.cooldowns.release(cooldown_key)
            return {"error": failure_sentence('Nepavyko gauti čiaupo balanso', error, 'rpc', RPC_TIMEOUT_S)}, 500

        # The node reserves value + gas_limit × gasPrice up front: a
        # wallet inside that band would pass a bare balance check
        # and bounce at broadcast as a retryable 500 forever, never
        # reaching the answer that sends the student to the lecturer
        if faucet_balance < amount_to_send_wei + GAS_LIMIT * gas_price:
            self.cooldowns.release(cooldown_key)
            return {"error": "Čiaupas nebeturi kriptovaliutos. Praneškite dėstytojui."}, 503


        # STEP 4: broadcast — under the network's send lock, so two
        # concurrent claims can't get filled with the same pending
        # nonce. The sign-and-send middleware (attached in __init__)
        # fills the nonce and chain id, signs and broadcasts.
        # gasPrice is passed explicitly to force a LEGACY transaction
        # — several of the configured testnets have spotty EIP-1559
        # support. It carries headroom over the quote (see
        # payout_gas_price) but is never bumped: a payout the fee
        # still outruns waits, and the chain's payouts queue behind
        # it meanwhile. Accepted over a fee-bump daemon. The generous
        # gas limit costs nothing, unused gas is refunded.
        # ===========================================================
        try:
            # The price was quoted in STEP 3, outside the lock — a slow
            # provider must not hold the whole chain's payouts. Lock
            # only for nonce + broadcast.
            with self.send_lock_for(network):
                tx_hash = w3.eth.send_transaction({
                    'from': self.FAUCET_ADDRESS,
                    'to': to_address,
                    'value': int(amount_to_send_wei),
                    'gas': GAS_LIMIT,
                    'gasPrice': gas_price,
                })
        except Exception as error:
            logging.exception(f"Failed to broadcast {network} payout")
            self.cooldowns.release(cooldown_key)
            return {"error": failure_sentence('Nepavyko išsiųsti transakcijos', error, 'rpc', RPC_TIMEOUT_S)}, 500

        # Success — the cooldown slot claimed above stays, and the
        # cached balance is dropped so the page shows the payout on
        # its next poll.
        self._balance_cache.pop(network, None)

        # The hash in its 0x form — the one MetaMask shows and the
        # page links to the block explorer. web3 7's .hex() drops
        # the prefix.
        return {
            "message": "ETH sent successfully",
            "transaction_hash": Web3.to_hex(tx_hash),
            "amount": float(w3.from_wei(amount_to_send_wei, 'ether'))
        }, 200






    ############################################################
    # get_faucet_balance
    ############################################################
    #
    # The faucet wallet's balance, address and chunk size — the
    # UI shows it, and it's the operator's way to notice the
    # faucet needs a top-up. Served from the balance cache. The
    # old per-poll is_connected() probe is gone — it cost an
    # extra RPC call on every poll, and a dead endpoint fails
    # the balance call itself anyway.
    #
    # Used by:
    #   - evm_routes.py — GET /api/evm/<network>/faucet-balance
    ############################################################

    def get_faucet_balance(self, network):
        if not self.is_supported_network(network):
            return {"error": f"Nepalaikomas tinklas: {network}"}, 400

        if not self.FAUCET_ADDRESS:
            logging.error("FAUCET_ADDRESS is None or empty")
            return {"error": "Čiaupo adresas nesukonfigūruotas"}, 500

        try:
            balance_eth = self._faucet_balance(network)
        except Exception as error:
            logging.exception(f"Failed to get faucet balance for network {network}")
            return {"error": failure_sentence('Nepavyko gauti čiaupo balanso', error, 'rpc', RPC_TIMEOUT_S)}, 500

        return {
            "balance": balance_eth,
            "address": self.FAUCET_ADDRESS.lower(),
            "chunk_size": float(self.NETWORK_CONFIGS[network]['faucet']['chunk_size'])
        }, 200






    ############################################################
    # get_networks
    ############################################################
    #
    # Everything the frontend needs to render the network
    # picker and feed MetaMask's wallet_addEthereumChain, plus
    # which network to preselect. Deliberately COMPOSED, not a
    # raw config dump: the backend-only sections (faucet RPC
    # template, explorer API) stay out of the public payload.
    # icon is the /api/icons/... URL when an icon file exists
    # in the mounted config dir, else None (see app/icons.py).
    # The preselected network is DEFAULT_NETWORK, or — when
    # that key is not configured — the lowest picker id, which
    # is the first entry the picker lists.
    #
    # Every entry also names faucet_address, the checksummed
    # address the faucet pays from: one key, so the same on
    # every network, and known from the key alone — no RPC call
    # is made for it. The transaction graph roots itself there,
    # so the graph keeps working while a network's RPC is down
    # (the balance read, which needs that RPC, would fail).
    # None when the faucet key is missing or unusable.
    #
    # Used by:
    #   - evm_routes.py — GET /api/evm/networks
    #   - faucet_catalog/catalog_routes.py — the evm part of
    #     GET /api/faucet/catalog
    ############################################################

    def get_networks(self):
        networks = {}
        for key, config in self.NETWORK_CONFIGS.items():
            faucet = config.get('faucet', {})
            metamask = config.get('metamask', {})
            networks[key] = {
                'id': config.get('id', 0),
                'chain_id': config.get('chain_id'),
                # The UI's names (faucet section) and the name
                # MetaMask stores (metamask section) travel
                # separately — editing one never changes the other
                'short_name': faucet.get('short_name', ''),
                'full_name': faucet.get('full_name', key),
                'icon': icon_url('evm', key),
                'chain_name': metamask.get('chain_name', faucet.get('full_name', key)),
                'native_currency': metamask.get('native_currency'),
                'rpc_urls': metamask.get('rpc_urls', []),
                'block_explorer_urls': metamask.get('block_explorer_urls', []),
                # Whether /graph exists for this chain — an explorer
                # section with an API URL; the page hides the graph
                # button without it instead of showing an empty graph
                'has_explorer': bool(config.get('explorer', {}).get('etherscan_api_url')),
                # The graph's root — read off the account, never
                # off the chain (see the banner)
                'faucet_address': self.FAUCET_ADDRESS,
            }

        default_key = DEFAULT_NETWORK if DEFAULT_NETWORK in networks else min(
            networks, key=lambda key: networks[key]['id'], default=None)

        return {
            "networks": networks,
            "default_network": default_key
        }
