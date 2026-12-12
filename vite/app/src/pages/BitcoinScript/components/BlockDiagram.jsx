// -----------------------------------------------------------
//  [*] BitcoinScript — BlockDiagram
//
//  The block a script's transaction lies in, drawn as the
//  hashes that tie the transaction's bytes to the block's
//  header. On top, the header's 80 bytes as a strip of its six
//  fields. Under it the transaction tree: the header's Merkle
//  root, the hashes under it, and the four transactions' ids.
//  Under the tree's first leaf, the coinbase that leaf stands
//  for, with the output that commits to the witness, and under
//  the coinbase the witness tree the commitment is made from —
//  its leaves the transactions' witness ids. Beside them the
//  way, told step by step with its real hashes. At the bottom
//  two wires leave for the transaction drawn under the
//  diagram: its txid and its wtxid are leaves of the trees.
//
//  One way is lit, from the transaction up to the header's
//  root: through the transaction tree for bytes a txid covers,
//  and for the witness through the witness tree, the
//  commitment, the coinbase and the transaction tree's first
//  leaf. Along it the siblings — all a proof of the way
//  needs — are dashed. Violet marks what belongs to the
//  witness. A block from before SegWit has no witness tree,
//  and says so where the tree would be.
//
//  Split into (root component last):
//
//    HEADER        — the six fields of a block header
//    DIAGRAM_WIDTH — the narrowest the diagram is drawn
//    FOCUS         — where across it each way runs
//    CANVAS        — the dotted ground the diagram lies on
//    headerValue   — one header field's value, readably
//    treeWires     — the wires inside one tree
//    wiresOf       — every wire of the diagram
//    stepsOf       — the way, step by step
//    Legend        — what the lines and colours mean
//    BlockHeader   — the header as a strip of fields
//    TreeNode      — one hash of a tree
//    Tree          — one tree, its root on top
//    CoinbaseCard  — the coinbase and its commitment
//    NoWitnessTree — what stands for the tree before SegWit
//    WaySteps      — the way, step by step
//    BlockDiagram  — the whole diagram (default export)
// -----------------------------------------------------------

import { useCallback } from 'react';

import { formatAmount, shortHex } from '../narration';
import Wired from './Wired';


// The six fields of a block header, 80 bytes in all, in the
// order they are written, and how wide each is drawn — the
// hashes wider, but not eight times wider
const HEADER = [
  { key: 'version', name: 'Versija', bytes: 4, grow: 2 },
  { key: 'previous', name: 'Ankstesnio bloko maiša', bytes: 32, grow: 5 },
  { key: 'root', name: 'Merkle šaknis', bytes: 32, grow: 5 },
  { key: 'time', name: 'Laikas', bytes: 4, grow: 3 },
  { key: 'bits', name: 'Sunkumas', bytes: 4, grow: 2 },
  { key: 'nonce', name: 'Nonce', bytes: 4, grow: 2 },
];

// The narrowest the diagram is drawn, in px — on a narrower
// screen it scrolls across
const DIAGRAM_WIDTH = 900;

// Where across the diagram each way runs, as a share of its
// width: the transaction tree's way down the middle right, to
// the page's leaf; the witness way on the left, through the
// coinbase and the witness tree
const FOCUS = { txid: 0.6, witness: 0.3 };

// The ground the diagram lies on: a faint grid of dots, as on
// drawing paper, which sets the diagram apart from the text
const CANVAS = {
  backgroundImage: 'radial-gradient(#dbe2ea 1px, transparent 1px)',
  backgroundSize: '18px 18px',
};







// -----------------------------------------------------------
// headerValue
// -----------------------------------------------------------
//
// One field of the header as a person reads it: the version
// and the difficulty as the hexadecimal numbers they are
// usually written as, the time as a date and minute (UTC),
// the nonce as a plain number and the two hashes shortened.
//
// Used by:
//   - BlockHeader (below)
// -----------------------------------------------------------

function headerValue(key, header) {
  if (key === 'version' || key === 'bits') return `0x${header[key].toString(16).padStart(8, '0')}`;
  if (key === 'time') return new Date(header.time * 1000).toISOString().slice(0, 16).replace('T', ' ');
  if (key === 'nonce') return String(header.nonce);
  return shortHex(header[key], 8, 6);
}







// -----------------------------------------------------------
// treeWires
// -----------------------------------------------------------
//
// The wires inside one tree: from every hash to the one it
// goes into, a level up. Those on the way up from the leaf at
// `path` are lit; with no path, none is.
//
// Used by:
//   - wiresOf (below)
// -----------------------------------------------------------

function treeWires(prefix, levels, path) {
  return levels.slice(0, -1).flatMap((level, depth) => level.map((_, at) => ({
    from: `${prefix}-${depth}-${at}`,
    to: `${prefix}-${depth + 1}-${at >> 1}`,
    tone: path !== null && at === path >> depth ? 'lit' : 'plain',
  })));
}







// -----------------------------------------------------------
// wiresOf
// -----------------------------------------------------------
//
// Every wire of the diagram: the two trees inside; the
// transaction tree's root into the header; the witness tree's
// root into the commitment and the coinbase into its leaf; and
// the transaction into its two leaves, each wire labelled
// with the id it makes. On the witness way the wire to the
// txid is dashed — that id leaves the witness out — and
// where a transaction has no witness, its wtxid is its txid
// and the label says so.
//
// Used by:
//   - BlockDiagram (below)
// -----------------------------------------------------------

function wiresOf(block, witness) {
  const { index, levels, witnessLevels } = block;
  const plainId = block.segwit && block.wtxids[index] === block.ids[index];

  return [
    ...treeWires('t', levels, witness ? 0 : index),
    { from: `t-${levels.length - 1}-0`, to: 'header-root', tone: 'lit' },
    { from: 'port', to: `t-0-${index}`, align: 'to', tone: witness ? 'faint' : 'lit', dashed: witness, label: witness ? 'txid: be witness' : 'txid' },
    ...(block.segwit ? [
      ...treeWires('w', witnessLevels, witness ? index : null),
      { from: `w-${witnessLevels.length - 1}-0`, to: 'commitment', tone: witness ? 'lit' : 'plain' },
      { from: 'coinbase', to: 't-0-0', tone: witness ? 'lit' : 'plain' },
      { from: 'port', to: `w-0-${index}`, align: 'to', tone: witness ? 'lit' : 'faint', label: plainId ? 'wtxid = txid' : 'wtxid: su witness' },
    ] : []),
  ];
}







// -----------------------------------------------------------
// stepsOf
// -----------------------------------------------------------
//
// The way from the transaction to the header, one hash at a
// time, each step a sentence and the hash it comes to: for
// bytes a txid covers, the txid and the root; for the
// witness, the wtxid, the witness root, the commitment, the
// coinbase's txid and the root. Both end where the chain
// begins — the header's own hash goes into the next block.
//
// Used by:
//   - WaySteps (below)
// -----------------------------------------------------------

function stepsOf(block, tx, witness) {
  const root = block.levels.at(-1)[0];
  const letter = tx.toUpperCase();
  const chained = { text: 'Antraštės maiša tampa kito bloko „ankstesnio bloko maiša“: taip blokai susijungia į grandinę, ir pakeisti seną baitą reikštų perskaičiuoti visus vėlesnius blokus.', hash: null };

  if (!witness) {
    return [
      { text: `Iš transakcijos ${letter} baitų be witness skaičiuojamas jos txid.`, hash: block.ids[block.index] },
      { text: 'Su dviem kaimyninėmis maišomis txid veda į Merkle šaknį.', hash: root },
      { text: `Merkle šaknis įrašyta bloko ${block.height} antraštėje.`, hash: null },
      chained,
    ];
  }

  return [
    { text: 'Iš visų transakcijos B baitų, kartu su witness, skaičiuojamas wtxid.', hash: block.wtxids[block.index] },
    { text: 'Su dviem kaimyninėmis maišomis wtxid veda į witness šaknį.', hash: block.witnessLevels.at(-1)[0] },
    { text: 'Witness šaknis kartu su rezervuota reikšme maišoma dar kartą: tai įsipareigojimas, įrašytas coinbase išvestyje.', hash: block.coinbase.commitment },
    { text: 'Coinbase transakcijos txid yra pirmasis transakcijų medžio lapas.', hash: block.ids[0] },
    { text: 'Su dviem kaimyninėmis maišomis jis veda į Merkle šaknį antraštėje.', hash: root },
    chained,
  ];
}







// -----------------------------------------------------------
// Legend
// -----------------------------------------------------------
//
// What the diagram's marks mean, in one line: the lit way,
// the dashed hashes a proof needs, violet for the witness and
// grey for the values made up.
//
// Used by:
//   - BlockDiagram (below)
// -----------------------------------------------------------

function Legend() {
  return (
    <ul aria-label="Diagramos ženklai" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
      <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-[3px] w-5 rounded-full bg-[var(--color-primary)]" />kelias iki antraštės</li>
      <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-4 rounded border border-dashed border-slate-500 bg-white" />maišos įrodymui</li>
      <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-3 rounded-full border border-violet-300 bg-violet-100" />witness duomenys</li>
      <li className="flex items-center gap-1.5"><span aria-hidden="true" className="font-mono text-slate-400">0x…</span>pavyzdinė reikšmė</li>
    </ul>
  );
}







// -----------------------------------------------------------
// BlockHeader
// -----------------------------------------------------------
//
// The block's header: its height and which block it is — the
// one that holds A, or the next one, which B would go into —
// and its six fields side by side, the way the 80 bytes follow
// one another. The Merkle root is lit: it is the one field
// that ties the header to the transactions, and the only one
// worked out here; the others are made up and grey.
//
// Used by:
//   - BlockDiagram (below)
// -----------------------------------------------------------

function BlockHeader({ block, tx }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-xs text-slate-600">
          <span className="text-sm font-semibold text-slate-900">Bloko {block.height} antraštė. </span>
          {tx === 'a' ? 'Šiame bloke yra transakcija A.' : 'Tai kitas blokas: į jį transakcija B patektų, jei mazgai ją priimtų.'}
        </p>
        <Legend />
      </div>
      <ol aria-label="Bloko antraštė" className="grid overflow-hidden rounded-lg border border-slate-300 bg-white" style={{ gridTemplateColumns: HEADER.map((field) => `${field.grow}fr`).join(' ') }}>
        {HEADER.map((field, index) => {
          const root = field.key === 'root';
          return (
            <li
              key={field.key}
              data-wire={root ? 'header-root' : undefined}
              className={`flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5 ${index > 0 ? 'border-l border-slate-200' : ''}`}
              style={root ? { boxShadow: 'inset 0 0 0 2px var(--color-primary)', backgroundColor: 'rgb(120 0 63 / 0.04)' } : undefined}
            >
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className={`truncate text-xs font-semibold ${root ? 'text-[var(--color-primary)]' : 'text-slate-800'}`}>{field.name}</span>
                <span className="shrink-0 text-[11px] text-slate-500">{field.bytes} B</span>
              </span>
              <span className={`truncate font-mono text-[11px] ${root ? 'font-semibold text-slate-900' : 'text-slate-400'}`} title={root ? undefined : 'Pavyzdinė reikšmė'}>
                {headerValue(field.key, block.header)}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}







// -----------------------------------------------------------
// TreeNode
// -----------------------------------------------------------
//
// One hash of a tree, centred in its share of the row: its
// name, the hash shortened, and a note under them when the
// hash is special. On the lit way it is framed in the page's
// colour; a sibling of the way, which a proof needs, is
// dashed; in the witness tree the names are violet.
//
// Used by:
//   - Tree (below)
// -----------------------------------------------------------

function TreeNode({ wire, title, hash, lit, proof, witness, note }) {
  const frame = lit ? 'border-2 border-[var(--color-primary)] shadow-sm' : proof ? 'border border-dashed border-slate-500' : witness ? 'border border-violet-200' : 'border border-slate-200';
  const ink = lit ? 'text-[var(--color-primary)]' : witness ? 'text-violet-800' : 'text-slate-700';

  return (
    <li className="flex min-w-0 justify-center px-1">
      <div data-wire={wire} data-path={lit || undefined} className={`flex min-w-0 max-w-[11rem] flex-col items-center rounded-lg bg-white px-2.5 py-1 text-center ${frame}`}>
        <span className={`max-w-full truncate text-[11px] font-semibold ${ink}`}>{title}</span>
        <span className="max-w-full truncate font-mono text-[11px] text-slate-600">{shortHex(hash, 6, 4)}</span>
        {note && <span className="text-[10px] leading-tight text-slate-500">{note}</span>}
      </div>
    </li>
  );
}







// -----------------------------------------------------------
// Tree
// -----------------------------------------------------------
//
// One of the block's two trees, its root on top and its
// leaves at the bottom, each hash marked for the wires by the
// tree's prefix, its level and its place. `path` is the leaf
// the lit way starts at, or nothing; `titleOf` and `noteOf`
// name a hash and say what is special about it. A caption
// beside the root says what the leaves are — to its left,
// where no wire runs, the root kept in the middle by an
// empty column as wide on its right.
//
// Used by:
//   - BlockDiagram (below)
// -----------------------------------------------------------

function Tree({ prefix, levels, path, label, caption, titleOf, noteOf, witness = false }) {
  const top = levels.length - 1;

  const node = (level, at) => {
    const onWay = path === null ? -1 : path >> level;
    return (
      <TreeNode
        key={at}
        wire={`${prefix}-${level}-${at}`}
        title={titleOf(level, at)}
        hash={levels[level][at]}
        lit={at === onWay}
        proof={path !== null && level < top && at === (onWay ^ 1)}
        witness={witness}
        note={noteOf(level, at)}
      />
    );
  };

  return (
    <div role="group" aria-label={label} className="flex flex-col gap-7">
      <div className="grid items-start" style={{ gridTemplateColumns: '1fr auto 1fr' }}>
        <p className="pr-4 text-[11px] leading-snug text-slate-600">{caption}</p>
        <ol>{node(top, 0)}</ol>
      </div>
      {levels.slice(0, -1).map((_, step) => {
        const level = top - 1 - step;
        return (
          <ol key={level} className="grid" style={{ gridTemplateColumns: `repeat(${levels[level].length}, minmax(0, 1fr))` }}>
            {levels[level].map((__, at) => node(level, at))}
          </ol>
        );
      })}
    </div>
  );
}







// -----------------------------------------------------------
// CoinbaseCard
// -----------------------------------------------------------
//
// The coinbase the transaction tree's first leaf stands for:
// what it is, the reserved value its witness carries, and its
// two outputs — the new coins to the miner and the commitment
// to the witness tree, which the tree's root wires into.
// Framed in the page's colour when the witness way runs
// through it. A block from before SegWit has a coinbase with
// the new coins only.
//
// Used by:
//   - BlockDiagram (below)
// -----------------------------------------------------------

function CoinbaseCard({ coinbase, lit, unit }) {
  return (
    <section
      aria-label="Coinbase transakcija"
      data-wire="coinbase"
      className={`flex flex-col gap-2 rounded-xl bg-white p-3 ${lit ? 'border-2 border-[var(--color-primary)] shadow-sm' : 'border border-slate-300'}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h5 className={`text-sm font-semibold ${lit ? 'text-[var(--color-primary)]' : 'text-slate-900'}`}>Coinbase transakcija</h5>
        <span className="font-mono text-[11px] text-slate-500">txid {shortHex(coinbase.id, 6, 4)}</span>
      </div>
      <p className="text-xs text-slate-600">
        Pirmoji bloko transakcija: ja kasėjas gauna naujas monetas.
        {coinbase.commitment !== null && ' Jos witness neša 32 baitų rezervuotą reikšmę, o įsipareigojimas yra dviguba SHA-256 maiša iš witness šaknies ir tos reikšmės.'}
      </p>
      <div className="flex flex-wrap items-stretch gap-2">
        <div className="flex flex-col rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1">
          <span className="text-[11px] font-semibold text-emerald-900">Išvestis 0</span>
          <span className="text-[11px] text-emerald-900">{formatAmount(coinbase.reward, unit)} kasėjui</span>
        </div>
        {coinbase.commitment !== null && (
          <div className="flex min-w-0 flex-1 flex-col rounded-md border border-violet-200 bg-violet-50 px-2 py-1">
            <span className="text-[11px] font-semibold text-violet-900">Išvestis 1: witness įsipareigojimas</span>
            <span className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-violet-900">
              OP_RETURN aa21a9ed
              <span data-wire="commitment" className={`rounded bg-white px-1.5 ${lit ? 'font-semibold text-[var(--color-primary)] ring-2 ring-[var(--color-primary)]' : 'ring-1 ring-violet-300'}`}>
                {shortHex(coinbase.commitment, 6, 4)}
              </span>
            </span>
          </div>
        )}
      </div>
    </section>
  );
}







// -----------------------------------------------------------
// NoWitnessTree
// -----------------------------------------------------------
//
// What stands where the witness tree would be in a block from
// before its chain took SegWit up: a sentence saying there is
// none yet, and from which block there is.
//
// Used by:
//   - BlockDiagram (below)
// -----------------------------------------------------------

function NoWitnessTree({ from }) {
  return (
    <p role="group" aria-label="Witness medis" className="rounded-xl border border-dashed border-violet-300 bg-violet-50/60 p-3 text-xs text-violet-900">
      Šis blokas senesnis už SegWit, todėl witness medžio ir įsipareigojimo coinbase transakcijoje jame dar nėra. Jie atsirado nuo bloko {from.toLocaleString('lt-LT')}.
    </p>
  );
}







// -----------------------------------------------------------
// WaySteps
// -----------------------------------------------------------
//
// The way from the transaction to the header told in numbered
// steps, a thread between the numbers, each step with the real
// hash it comes to.
//
// Used by:
//   - BlockDiagram (below)
// -----------------------------------------------------------

function WaySteps({ block, tx, witness }) {
  const steps = stepsOf(block, tx, witness);

  return (
    <section aria-label="Kelias iki antraštės" className="ml-auto flex w-[68%] flex-col gap-2.5">
      <h5 className="text-sm font-semibold text-slate-900">Kelias iki antraštės</h5>
      <ol className="relative flex flex-col gap-3">
        <span aria-hidden="true" className="absolute bottom-2 left-[9px] top-2 w-0.5 rounded-full" style={{ backgroundColor: 'rgb(120 0 63 / 0.25)' }} />
        {steps.map((step, at) => (
          <li key={at} className="relative flex gap-2.5">
            <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)] text-[11px] font-semibold text-white">{at + 1}</span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-xs leading-snug text-slate-700">{step.text}</span>
              {step.hash && <span className="font-mono text-[11px] text-slate-500">{shortHex(step.hash, 8, 6)}</span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}







// -----------------------------------------------------------
// BlockDiagram (default export)
// -----------------------------------------------------------
//
// The whole diagram on its dotted ground: the header, the
// transaction tree, and under it the coinbase and the witness
// tree on the left and the way in steps on the right, the
// wires over all of them. Its bottom edge is where the wires
// to the transaction leave, so the transaction is to be drawn
// right under it. On a screen narrower than DIAGRAM_WIDTH it
// scrolls across, opened at the lit way.
//
// Used by:
//   - components/WhereStored.jsx — the block of the dialog
// -----------------------------------------------------------

export default function BlockDiagram({ block, tx, way, unit }) {
  const witness = way === 'witness' && block.segwit;
  const name = `Transakcija ${tx.toUpperCase()}`;
  const leafName = (at) => (at === 0 ? 'Coinbase' : at === block.index ? name : 'Kita transakcija');

  // Opened at the lit way once the diagram is in the page —
  // which, inside the dialog's portal, is only after the first
  // render, so this is a ref rather than an effect
  const across = useCallback((node) => {
    if (node) node.scrollLeft = node.scrollWidth * FOCUS[witness ? 'witness' : 'txid'] - node.clientWidth / 2;
  }, [witness]);

  return (
    <div ref={across} className="overflow-x-auto rounded-t-xl">
      <Wired wires={wiresOf(block, witness)} className="flex flex-col gap-8 rounded-t-xl px-4 pt-4" style={{ ...CANVAS, minWidth: DIAGRAM_WIDTH }}>
        <BlockHeader block={block} tx={tx} />

        <Tree
          prefix="t"
          levels={block.levels}
          path={witness ? 0 : block.index}
          label="Transakcijų medis"
          caption={<><span className="font-semibold text-slate-800">Transakcijų medis. </span>Lapai yra transakcijų id (txid), šaknis įrašyta antraštėje.</>}
          titleOf={(level, at) => (level === block.levels.length - 1 ? 'Merkle šaknis' : level === 0 ? leafName(at) : 'Maiša')}
          noteOf={() => null}
        />

        <div className="grid grid-cols-2 gap-x-8">
          <div className="flex flex-col gap-8">
            <CoinbaseCard coinbase={block.coinbase} lit={witness} unit={unit} />
            {block.segwit
              ? (
                <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3">
                  <Tree
                    prefix="w"
                    levels={block.witnessLevels}
                    path={witness ? block.index : null}
                    label="Witness medis"
                    witness
                    caption={<><span className="font-semibold text-violet-900">Witness medis. </span>Lapai yra wtxid, maišos kartu su witness; coinbase lapas visada nuliai.</>}
                    titleOf={(level, at) => (level === block.witnessLevels.length - 1 ? 'Witness šaknis' : level === 0 ? leafName(at) : 'Maiša')}
                    noteOf={(level, at) => (level === 0 && at === block.index && block.wtxids[at] === block.ids[at] ? 'be witness lygus txid' : null)}
                  />
                </div>
              )
              : <NoWitnessTree from={block.segwitFrom} />}
          </div>
          <WaySteps block={block} tx={tx} witness={witness} />
        </div>

        <div data-wire="port" className="h-px" />
      </Wired>
    </div>
  );
}
