// -----------------------------------------------------------
//  [*] BitcoinScript — a block's tree of transactions
//
//  A block does not hold its transactions in its header: the
//  header is only eighty bytes, and one of its fields is the
//  root of a Merkle tree over the ids of every transaction in
//  the block. The ids are hashed in pairs, the pairs' hashes
//  in pairs again, up to a single hash — and a level with an
//  odd count pairs its last hash with itself. Change one byte
//  of one transaction and its id changes, and with it every
//  hash on the way up to the root, and the header, and the
//  block's own hash: that is what ties a transaction to its
//  block for good.
//
//  The hashes are paired in the order the bytes have inside a
//  block, which is the reverse of the way ids are shown; this
//  file takes and gives them the way they are shown.
//
//  Split into:
//
//    merkleLevels — the tree, level by level
// -----------------------------------------------------------

import { reverseBytes } from './bytes';
import { hash256 } from './hashes';







// -----------------------------------------------------------
// merkleLevels
// -----------------------------------------------------------
//
// The Merkle tree over some transaction ids, as its levels:
// the ids themselves first, then each level of hashes above
// them, and last the root alone. Every hash is the double
// SHA-256 of the two below it, in the order a block keeps
// them; a level with an odd count hashes its last one with
// itself. Hashes are given the way ids are shown.
//
// Used by:
//   - storage.js — the tree of the block a transaction lies in
// -----------------------------------------------------------

export function merkleLevels(ids) {
  const levels = [ids.map(reverseBytes)];
  while (levels.at(-1).length > 1) {
    const below = levels.at(-1);
    const above = [];
    for (let at = 0; at < below.length; at += 2) above.push(hash256(below[at] + (below[at + 1] ?? below[at])));
    levels.push(above);
  }
  return levels.map((level) => level.map(reverseBytes));
}
