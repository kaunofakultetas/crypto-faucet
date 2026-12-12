// -----------------------------------------------------------
//  [*] BitcoinScript — where a script lies
//
//  Every row of the script line is, on the network, a run of
//  bytes in one field of one of the two transactions — or, for
//  the one script the node builds itself, nowhere at all. This
//  file works out from the model where: which transaction
//  holds the row, in which field, and as which piece of that
//  field; whether it is there now at all; what transaction A
//  holds of a script B brings — its hash, or the Taproot key
//  that hides it; the block the holding transaction lies in;
//  and the order in which the node runs the scripts.
//
//  A block here is built the way a real one is. It holds four
//  transactions: a coinbase first, the page's transaction
//  third, and two others whose ids are hashes of fixed
//  sentences. Over their ids (txid) runs the Merkle tree whose
//  root the header carries. Over their witness ids (wtxid)
//  runs a second tree, the witness tree, and its root is
//  committed to in an output of the coinbase (BIP141) — so the
//  witness, which no txid covers, still reaches the header:
//  through the coinbase, the first leaf of the first tree. A
//  block from before its chain took SegWit up has no witness
//  tree and no commitment. Everything is hashed for real; only
//  the two other transactions and the header's fields other
//  than the root are made up. Transaction A lies in the block
//  the chain bar says; B is in no block yet — its block is the
//  next one, the one a node checks it for.
//
//  Split into:
//
//    ORDER           — the rows in the order a node runs them
//    PLACE_IN_BLOCK  — where in a block the transaction stands
//    ZERO_HASH       — thirty-two zero bytes
//    COMMITMENT_HEAD — the start of a witness commitment
//    SUBSIDY         — a block's new coins before any halving
//    RULES           — what differs between the two chains
//    BITS            — the difficulty a header states
//    HEADER_VERSION  — the version a header states
//    placeOf         — where one row lies
//    wayOf           — which tree takes a row to the header
//    coinbaseOf      — the coinbase of a block
//    blockOf         — the block a transaction lies in
//    orderOf         — the rows the node runs, in order
// -----------------------------------------------------------

import { SATOSHIS } from './constants';
import { reverseBytes, textToHex } from './engine/bytes';
import { merkleLevels } from './engine/block';
import { hash160, hash256, sha256Hex } from './engine/hashes';
import { FINAL_SEQUENCE } from './engine/node';
import { numberHex, pushOf } from './engine/script';
import { layoutOf, transactionId, witnessId } from './engine/transaction';


// The rows that are scripts, in the order a node gets to
// them — what is said of the order when the node did not run
// the scripts this time
const ORDER = ['unlock', 'lock', 'redeem', 'program', 'witnessScript', 'leafA', 'leafB'];

// Where in a block the page's transaction stands: after the
// coinbase and one more. The lists blockOf builds put it
// third to match
const PLACE_IN_BLOCK = 2;

// Thirty-two zero bytes: the transaction a coinbase input
// points to, the wtxid a coinbase counts as in the witness
// tree, and the reserved value its witness carries
const ZERO_HASH = '00'.repeat(32);

// The start of the coinbase output that commits to the
// witness tree (BIP141): OP_RETURN, a push of 36 bytes, and
// the four bytes that mark the push as a witness commitment
const COMMITMENT_HEAD = '6a24aa21a9ed';

// A block's new coins before the first halving, in satoshis
// — fifty coins on both chains
const SUBSIDY = 50 * SATOSHIS;

// What a block is built by on each chain: how many blocks
// pass between two halvings of the new coins, the first block
// SegWit held for, a block whose header time is known — from
// which the times of the others are told — the time between
// two blocks on average, in seconds, and the time of the
// first block, the earliest a header can say
const RULES = {
  btc: { halving: 210_000, segwit: 481_824, known: { height: 840_000, time: 1_713_571_767 }, seconds: 600, first: 1_231_006_505 },
  ltc: { halving: 840_000, segwit: 1_201_536, known: { height: 0, time: 1_317_972_665 }, seconds: 150, first: 1_317_972_665 },
};

// The difficulty a header states, in its compact form — one
// from around the heights the scenes stand at
const BITS = 0x1703_4219;

// The version a header states: the plain one of BIP9
const HEADER_VERSION = 0x2000_0000;







// -----------------------------------------------------------
// placeOf
// -----------------------------------------------------------
//
// Where one row lies: the transaction shown in full — `a` or
// `b` — the field of it that holds the row — scriptPubKey,
// scriptSig or the witness — and, when the row is one piece
// of that field rather than all of it, that piece's bytes.
// `found` says whether the row is there now: an empty
// unlocking script, an empty witness, a redeem script nobody
// put into the unlocking script, a Taproot script nobody
// revealed, are not. `stored` is false for the script the
// node builds itself from a witness key hash — then the field
// and the piece are where that key hash lies. `trace` is the
// piece of transaction A's lock that stands for a script B
// brings — the hash a redeem script or a witness script must
// match, the Taproot key the scripts are hidden in — or none.
//
// Used by:
//   - components/WhereStored.jsx — what the dialog lights
// -----------------------------------------------------------

export function placeOf(name, model) {
  const { a, b, lexicon } = model;
  const lockPiece = (what) => a.output.script.items.find((item) => item.hex && lexicon.values.get(item.hex)?.what === what)?.hex ?? null;
  const pushed = (hex) => hex !== null && b.unlock.items.some((item) => item.hex === hex);
  const carried = (hex) => hex !== null && b.witness.stack.includes(hex);
  const whole = (tx, field, found) => ({ tx, field, item: null, found, stored: true, trace: null });
  const piece = (field, hex, found, trace) => ({ tx: 'b', field, item: hex, found, stored: true, trace });

  switch (name) {
    case 'lock':
      return whole('a', 'scriptPubKey', true);
    case 'unlock':
      return whole('b', 'scriptSig', b.unlock.hex !== '');
    case 'witness':
      return whole('b', 'witness', b.witness.stack.length > 0);
    case 'redeem':
      return piece('scriptSig', b.redeem.hex, pushed(b.redeem.hex), lockPiece('scriptHash'));
    case 'witnessScript':
      return piece('witness', b.witnessScript.hex, carried(b.witnessScript.hex), lockPiece('witnessHash'));
    case 'leafA':
    case 'leafB': {
      const { hex } = b.leaves[name === 'leafA' ? 0 : 1];
      return piece('witness', hex, carried(hex), lockPiece('tapkey'));
    }

    // Behind a script hash the key hash is in the redeem
    // script, which B's unlocking script brings
    case 'program':
      return b.program?.wrapped
        ? { tx: 'b', field: 'scriptSig', item: b.redeem.hex, found: pushed(b.redeem.hex), stored: false, trace: null }
        : { tx: 'a', field: 'scriptPubKey', item: b.program?.program ?? null, found: true, stored: false, trace: null };

    default:
      return whole('b', 'scriptSig', false);
  }
}







// -----------------------------------------------------------
// wayOf
// -----------------------------------------------------------
//
// Which of a block's two trees takes a row's bytes to the
// header: the witness tree for whatever lies in the witness —
// no txid covers it — and the transaction tree for everything
// else, which the txid covers.
//
// Used by:
//   - components/WhereStored.jsx — the way the dialog lights,
//     handed on to the diagram
// -----------------------------------------------------------

export const wayOf = (place) => (place.field === 'witness' ? 'witness' : 'txid');







// -----------------------------------------------------------
// coinbaseOf
// -----------------------------------------------------------
//
// The coinbase of the block at a height, made the way a miner
// makes one: an input that spends nothing and starts with the
// height (BIP34), and an output that pays the block's new
// coins — halved as the chain's rules say, fees left out — to
// a made-up miner. Given the root of a witness tree, it also
// commits to that tree, as BIP141 asks of every block with a
// witness in it: a second output holds the double SHA-256 of
// the root and a reserved value, and the input's witness
// holds the reserved value. Returned are its txid, its wtxid,
// its fields, the new coins, the commitment and the reserved
// value, the last two nothing without a witness tree. Because
// the commitment is inside it, its txid changes with every
// witness in the block.
//
// Used by:
//   - blockOf (below)
// -----------------------------------------------------------

function coinbaseOf(height, witnessRoot, rules) {
  const commitment = witnessRoot === null ? null : hash256(reverseBytes(witnessRoot) + ZERO_HASH);
  const halvings = Math.floor(height / rules.halving);
  const reward = halvings >= 64 ? 0 : Math.floor(SUBSIDY / 2 ** halvings);
  const miner = `0014${hash160(textToHex(`VU KNF Bitcoin script playground: miner of block ${height}`))}`;

  const transaction = {
    version: 2,
    inputs: [{
      txid: ZERO_HASH,
      vout: 0xffff_ffff,
      script: pushOf(numberHex(height)) + pushOf(textToHex('VU KNF')),
      sequence: FINAL_SEQUENCE,
      witness: commitment === null ? [] : [ZERO_HASH],
    }],
    outputs: [
      { value: reward, script: miner },
      ...(commitment === null ? [] : [{ value: 0, script: `${COMMITMENT_HEAD}${commitment}` }]),
    ],
    lockTime: 0,
  };

  return {
    id: transactionId(transaction),
    witnessId: witnessId(transaction),
    layout: layoutOf(transaction, { witnesses: true }),
    reward,
    commitment,
    reserved: commitment === null ? null : ZERO_HASH,
  };
}







// -----------------------------------------------------------
// blockOf
// -----------------------------------------------------------
//
// The block a transaction lies in — A in the block the chain
// bar puts it in, B in the one after the chain's height. It
// comes as its height; whether its chain had SegWit by then,
// and from which block it did; its four transactions' txids
// and the Merkle tree over them, level by level, the root
// last; their wtxids and the witness tree over those — the
// coinbase's wtxid zero, as BIP141 has it, and a transaction
// without a witness counting its txid — or nothing for a
// block from before SegWit; the coinbase, which commits to
// the witness tree; and the header's six values. The page's
// transaction is at `index`. The two other transactions are
// made up (see the file header), as are the header's values
// but the root; they differ from block to block, and the
// header's time is told from the height.
//
// Used by:
//   - components/WhereStored.jsx — the block of the dialog
// -----------------------------------------------------------

export function blockOf(model, tx) {
  const rules = RULES[model.chain.key] ?? RULES.btc;
  const height = tx === 'a' ? (model.mined.value ?? 0) : (model.height.value ?? 0) + 1;
  const made = (what) => sha256Hex(textToHex(`VU KNF Bitcoin script playground: block ${height}, ${what}`));
  const own = model[tx];
  const segwit = height >= rules.segwit;

  const wtxids = segwit ? [ZERO_HASH, made('witness of transaction 1'), own.witnessId ?? own.id, made('witness of transaction 3')] : null;
  const witnessLevels = segwit ? merkleLevels(wtxids) : null;
  const coinbase = coinbaseOf(height, segwit ? witnessLevels.at(-1)[0] : null, rules);
  const ids = [coinbase.id, made('transaction 1'), own.id, made('transaction 3')];
  const levels = merkleLevels(ids);

  return {
    height,
    segwit,
    segwitFrom: rules.segwit,
    index: PLACE_IN_BLOCK,
    ids,
    levels,
    wtxids,
    witnessLevels,
    coinbase,
    header: {
      version: HEADER_VERSION,
      previous: `${'0'.repeat(20)}${made('previous block').slice(20)}`,
      root: levels.at(-1)[0],
      time: Math.max(rules.first, rules.known.time + (height - rules.known.height) * rules.seconds),
      bits: BITS,
      nonce: parseInt(made('nonce').slice(0, 8), 16),
    },
  };
}







// -----------------------------------------------------------
// orderOf
// -----------------------------------------------------------
//
// The rows the node ran this time, in the order it ran them,
// read from its check — a Taproot script under the row the
// witness revealed. A check that stopped before the scripts
// ran none; then the rows on the page are given in the order
// the node would get to them — of the two Taproot scripts,
// only the one the witness reveals — and `ran` says so. A
// check that stopped inside a script ran only those up to it.
//
// Used by:
//   - components/WhereStored.jsx — where the row stands in
//     the run
// -----------------------------------------------------------

export function orderOf(model, shown) {
  const leaf = model.b.shown === 1 ? 'leafB' : 'leafA';
  const run = (model.verification?.timeline ?? [])
    .filter((entry) => entry.stage === 'script' && entry.phase)
    .map((entry) => (entry.phase === 'leaf' ? leaf : entry.phase));

  if (run.length > 0) return { rows: [...new Set(run)], ran: true };
  return { rows: ORDER.filter((row) => shown[row] && (!row.startsWith('leaf') || row === leaf)), ran: false };
}
