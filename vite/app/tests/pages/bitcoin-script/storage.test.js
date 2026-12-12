// -----------------------------------------------------------
//  [*] Tests — Bitcoin script playground: where a script lies
//
//  The dialog behind the (i) of every script row shows where
//  that script lies on the network and where it runs; what it
//  shows is worked out in storage.js, from a transaction's
//  fields (engine/transaction.js) and a block's Merkle tree
//  (engine/block.js). These tests are about that working out.
//
//    - the fields of a transaction: in every scene, both
//      transactions field by field are their bytes, byte for
//      byte, in the order the bytes go
//    - the Merkle tree: the root of a real Bitcoin block, and
//      a level with an odd number of hashes
//    - the block a transaction lies in: its height, the
//      transaction's place in it, its root; the witness tree
//      over the wtxids and the coinbase that commits to it
//      (BIP141), the coinbase's height (BIP34) and new coins,
//      on either chain, and no witness tree before SegWit
//    - where each row lies: the field, the piece of the field,
//      the trace A keeps, and what is not there now; which
//      tree takes it to the header
//    - the order the node runs the scripts in, read from its
//      check or, when it did not get to them, foretold
// -----------------------------------------------------------

import { describe, it, expect } from 'vitest';
import { reverseBytes } from '@/pages/BitcoinScript/engine/bytes';
import { merkleLevels } from '@/pages/BitcoinScript/engine/block';
import { hash160, hash256, sha256Hex } from '@/pages/BitcoinScript/engine/hashes';
import { numberHex, pushOf } from '@/pages/BitcoinScript/engine/script';
import { EXAMPLES } from '@/pages/BitcoinScript/examples';
import { buildModel, reduce } from '@/pages/BitcoinScript/model';
import { blockOf, orderOf, placeOf, wayOf } from '@/pages/BitcoinScript/storage';


// A scene's model, by the scene's id, after some actions
const modelOf = (id, ...actions) => buildModel(actions.reduce(reduce, EXAMPLES.find((example) => example.id === id).state));

// The bytes of a transaction, put together from its fields
const bytesOf = (layout) => layout.flatMap((field) => field.parts ?? [field]).map((field) => field.hex).join('');

// The ids of the four transactions of Bitcoin block 100000, as
// explorers show them, and the Merkle root in its header
const BLOCK_100000 = [
  '8c14f0db3df150123e6f3dbbf30f8b955a8249b62ac1d1ff16284aefa3d06d87',
  'fff2525b8931402dd09222c50775608f75787bd2b87e56995a7bdd30f79702c4',
  '6359f0868171b1d194cbee1af2f16ea598ae8fad666d9b012c8ed2b79a236ec4',
  'e9a66845e05d5abc0ad04ec80f774a7e585c6e8db975962d069a522137b80c1d',
];
const ROOT_100000 = 'f3e94742aca4b5ef85488dc37c06c3282295ffec960994b2c0d5ac2a25a95766';

// Thirty-two zero bytes
const ZERO = '00'.repeat(32);

// The parts of a transaction's fields, flat, and its bytes
// without the witness — what its txid is the hash of
const partsOf = (layout) => layout.flatMap((field) => field.parts ?? [field]);
const strippedOf = (layout) => bytesOf(layout.filter((field) => field.field !== 'marker' && field.field !== 'witness'));

// Every row shown, for the order the node would run them in
const EVERY_ROW = { unlock: true, witness: true, lock: true, redeem: true, program: true, witnessScript: true, leafA: true, leafB: true, leaves: true };







// -----------------------------------------------------------
// The fields of a transaction
// -----------------------------------------------------------

describe('the fields of a transaction', () => {

  it.each(EXAMPLES)('lays out both transactions of "$label" byte for byte as they are written', ({ id }) => {
    const model = modelOf(id);

    expect(bytesOf(model.a.layout)).toBe(model.a.hex);
    expect(bytesOf(model.b.layout)).toBe(model.b.hex);
  });


  it('names the fields in the order the bytes go, the witness after the outputs and before the lock time', () => {
    const model = modelOf('p2wsh');
    const input = model.b.layout.find((field) => field.field === 'input');

    expect(model.b.layout.map((field) => field.field).filter((field) => field !== 'output')).toEqual(['version', 'marker', 'inputCount', 'input', 'outputCount', 'witness', 'lockTime']);
    expect(model.b.layout.filter((field) => field.field === 'output')).toHaveLength(model.b.payments.length);
    expect(input.parts.map((part) => part.field)).toEqual(['txid', 'vout', 'scriptLength', 'scriptSig', 'sequence']);
    expect(input.parts[0].hex).toBe(reverseBytes(model.a.id));
    expect(model.b.layout.find((field) => field.field === 'witness').parts.filter((part) => part.field === 'item').map((part) => part.hex)).toEqual(model.b.witness.stack);
  });


  it('leaves out the SegWit marker and the witness when the input carries none', () => {
    const fields = modelOf('p2pkh').b.layout.map((field) => field.field);

    expect(fields).not.toContain('marker');
    expect(fields).not.toContain('witness');
  });
});







// -----------------------------------------------------------
// The Merkle tree
// -----------------------------------------------------------

describe('the Merkle tree of a block', () => {

  // Two hashes of a tree joined into the one above them
  const join = (left, right) => reverseBytes(hash256(reverseBytes(left) + reverseBytes(right)));

  it('comes to the root in the header of Bitcoin block 100000 from its four transactions', () => {
    const levels = merkleLevels(BLOCK_100000);

    expect(levels.map((level) => level.length)).toEqual([4, 2, 1]);
    expect(levels[0]).toEqual(BLOCK_100000);
    expect(levels.at(-1)).toEqual([ROOT_100000]);
  });


  it('pairs the last hash of a level with itself when the level is odd', () => {
    const [first, second, third] = BLOCK_100000;

    expect(merkleLevels([first, second, third])).toEqual([[first, second, third], [join(first, second), join(third, third)], [join(join(first, second), join(third, third))]]);
  });


  it('takes the one transaction of a block for its root', () => {
    expect(merkleLevels([BLOCK_100000[0]])).toEqual([[BLOCK_100000[0]]]);
  });
});







// -----------------------------------------------------------
// The block a transaction lies in
// -----------------------------------------------------------

describe('the block a transaction lies in', () => {

  it('puts A in the block the chain bar says and B in the one after the chain', () => {
    const model = modelOf('timelock');
    const [a, b] = [blockOf(model, 'a'), blockOf(model, 'b')];

    expect(a.height).toBe(model.mined.value);
    expect(b.height).toBe(model.height.value + 1);
    expect(a.ids[a.index]).toBe(model.a.id);
    expect(b.ids[b.index]).toBe(model.b.id);
  });


  it('roots its tree in the transaction and three made-up others, which differ from block to block', () => {
    const model = modelOf('p2pkh');
    const block = blockOf(model, 'b');
    const later = blockOf(modelOf('p2pkh', { type: 'height', text: String(model.height.value + 1) }), 'b');

    expect(block.levels).toEqual(merkleLevels(block.ids));
    expect(new Set(block.ids).size).toBe(4);
    expect(later.ids[later.index]).toBe(block.ids[block.index]);
    expect(later.ids.filter((_, at) => at !== later.index)).not.toContain(block.ids[0]);
    expect(later.levels.at(-1)).not.toEqual(block.levels.at(-1));
    expect(block.header.root).toBe(block.levels.at(-1)[0]);
  });


  it("builds the witness tree over the wtxids: the coinbase's zero, then each transaction's, its txid where it has no witness", () => {
    const model = modelOf('p2wsh');
    const [a, b] = [blockOf(model, 'a'), blockOf(model, 'b')];

    expect(b.wtxids[0]).toBe(ZERO);
    expect(b.wtxids[b.index]).toBe(model.b.witnessId);
    expect(b.wtxids[b.index]).not.toBe(model.b.id);
    expect(a.wtxids[a.index]).toBe(model.a.id);
    expect(blockOf(modelOf('p2pkh'), 'b').wtxids[2]).toBe(modelOf('p2pkh').b.id);
    expect(b.witnessLevels).toEqual(merkleLevels(b.wtxids));
  });


  it('commits to the witness tree in the coinbase, whose txid is the first leaf of the transaction tree', () => {
    const block = blockOf(modelOf('p2wsh'), 'b');
    const { coinbase } = block;
    const parts = partsOf(coinbase.layout);

    expect(coinbase.commitment).toBe(hash256(reverseBytes(block.witnessLevels.at(-1)[0]) + ZERO));
    expect(parts.filter((part) => part.field === 'scriptPubKey').map((part) => part.hex)).toContain(`6a24aa21a9ed${coinbase.commitment}`);
    expect(parts.filter((part) => part.field === 'item').map((part) => part.hex)).toEqual([coinbase.reserved]);
    expect(coinbase.reserved).toBe(ZERO);
    expect(coinbase.id).toBe(reverseBytes(hash256(strippedOf(coinbase.layout))));
    expect(block.ids[0]).toBe(coinbase.id);
  });


  it('starts the coinbase with its height and pays the new coins of the height, halved by the chain\'s own rules', () => {
    const scriptOf = (block) => partsOf(block.coinbase.layout).find((part) => part.field === 'scriptSig').hex;
    const bitcoin = blockOf(modelOf('p2pkh'), 'b');
    const litecoin = blockOf(modelOf('swap-ltc'), 'b');

    expect(scriptOf(bitcoin).startsWith(pushOf(numberHex(bitcoin.height)))).toBe(true);
    expect(bitcoin.coinbase.reward).toBe(312_500_000);
    expect(blockOf(modelOf('genesis'), 'b').coinbase.reward).toBe(2_500_000_000);
    expect(litecoin.height).toBe(3_200_001);
    expect(litecoin.coinbase.reward).toBe(625_000_000);
  });


  it('has no witness tree and no commitment in a block from before its chain took SegWit up', () => {
    const before = blockOf(modelOf('genesis'), 'b');
    const parts = partsOf(before.coinbase.layout);

    expect(before.height).toBeLessThan(before.segwitFrom);
    expect(before).toMatchObject({ segwit: false, wtxids: null, witnessLevels: null });
    expect(before.coinbase.commitment).toBeNull();
    expect(parts.filter((part) => part.field === 'scriptPubKey')).toHaveLength(1);
    expect(parts.some((part) => part.field === 'item')).toBe(false);
    expect(blockOf(modelOf('p2pkh', { type: 'height', text: String(before.segwitFrom - 1) }), 'b').segwit).toBe(true);
  });


  it('tells the header time from the height, ten minutes a block on from a block whose time is known', () => {
    const at = (height) => blockOf(modelOf('p2pkh', { type: 'height', text: String(height - 1) }), 'b').header.time;

    expect(at(840_000)).toBe(1_713_571_767);
    expect(at(840_006) - at(840_000)).toBe(3_600);
  });
});







// -----------------------------------------------------------
// Where each row lies
// -----------------------------------------------------------

describe('where each row lies', () => {

  it("finds the lock in A's output and the unlocking script in B's input, each the whole field", () => {
    const model = modelOf('p2pkh');

    expect(placeOf('lock', model)).toEqual({ tx: 'a', field: 'scriptPubKey', item: null, found: true, stored: true, trace: null });
    expect(placeOf('unlock', model)).toEqual({ tx: 'b', field: 'scriptSig', item: null, found: true, stored: true, trace: null });
  });


  it("finds the redeem script pushed last in B's unlocking script, with only its hash in A", () => {
    const model = modelOf('p2sh');
    const place = placeOf('redeem', model);

    expect(place).toMatchObject({ tx: 'b', field: 'scriptSig', item: model.b.redeem.hex, found: true, trace: hash160(model.b.redeem.hex) });
    expect(model.b.unlock.items.at(-1).hex).toBe(place.item);
    expect(model.a.output.script.items.map((item) => item.hex)).toContain(place.trace);
  });


  it("finds the witness script as B's last witness item, with only its SHA-256 in A", () => {
    const model = modelOf('p2wsh');
    const place = placeOf('witnessScript', model);

    expect(place).toMatchObject({ tx: 'b', field: 'witness', item: model.b.witness.stack.at(-1), found: true, trace: sha256Hex(model.b.witness.stack.at(-1)) });
    expect(model.a.output.script.items.map((item) => item.hex)).toContain(place.trace);
  });


  it('finds the revealed Taproot script just before the control block, the other one nowhere, and both behind the key in A', () => {
    const model = modelOf('p2tr-script');
    const [shown, hidden] = [placeOf('leafB', model), placeOf('leafA', model)];

    expect(shown).toMatchObject({ tx: 'b', field: 'witness', item: model.b.leaves[1].hex, found: true });
    expect(model.b.witness.stack.at(-2)).toBe(shown.item);
    expect(hidden.found).toBe(false);
    expect(hidden.trace).toBe(shown.trace);
    expect(model.a.output.script.items.map((item) => item.hex)).toContain(shown.trace);
  });


  it('stores the script behind a witness key hash nowhere, and points at the key hash it is built from', () => {
    const bare = modelOf('p2wpkh');
    const wrapped = modelOf('p2sh-p2wpkh');

    expect(placeOf('program', bare)).toMatchObject({ tx: 'a', field: 'scriptPubKey', item: bare.b.program.program, found: true, stored: false });
    expect(bare.a.output.script.items.map((item) => item.hex)).toContain(bare.b.program.program);
    expect(placeOf('program', wrapped)).toMatchObject({ tx: 'b', field: 'scriptSig', item: wrapped.b.redeem.hex, found: true, stored: false });
  });


  it('takes what lies in the witness to the header through the witness tree, and all else through the transaction tree', () => {
    const model = modelOf('p2sh-p2wsh');

    expect(['witness', 'witnessScript'].map((row) => wayOf(placeOf(row, model)))).toEqual(['witness', 'witness']);
    expect(['lock', 'unlock', 'redeem', 'program'].map((row) => wayOf(placeOf(row, model)))).toEqual(['txid', 'txid', 'txid', 'txid']);
  });


  it('says which rows are not there now', () => {
    expect(placeOf('unlock', modelOf('p2wpkh')).found).toBe(false);
    expect(placeOf('witness', modelOf('p2pkh')).found).toBe(false);
    expect(placeOf('witness', modelOf('p2wpkh')).found).toBe(true);
    expect(placeOf('redeem', modelOf('p2sh', { type: 'unlock', text: '' })).found).toBe(false);
  });
});







// -----------------------------------------------------------
// The order the node runs the scripts in
// -----------------------------------------------------------

describe('the order the node runs the scripts in', () => {

  it.each([
    ['p2pkh', ['unlock', 'lock']],
    ['p2sh', ['unlock', 'lock', 'redeem']],
    ['p2wpkh', ['lock', 'program']],
    ['p2sh-p2wsh', ['unlock', 'lock', 'redeem', 'witnessScript']],
    ['p2tr-script', ['lock', 'leafB']],
    ['p2tr-counted', ['lock', 'leafA']],
  ])('reads the run of "%s" from the check', (id, rows) => {
    expect(orderOf(modelOf(id), EVERY_ROW)).toEqual({ rows, ran: true });
  });


  it('foretells the run from the rows on the page when the check stopped before the scripts — of the Taproot scripts only the revealed one', () => {
    const model = modelOf('p2tr-script', { type: 'lock-time', text: 'vėliau' });

    expect(model.verification).toBeNull();
    expect(orderOf(model, { unlock: false, witness: true, lock: true, leafA: true, leafB: true })).toEqual({ rows: ['lock', 'leafB'], ran: false });
  });
});
