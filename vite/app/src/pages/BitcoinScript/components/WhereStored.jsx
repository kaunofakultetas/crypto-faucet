// -----------------------------------------------------------
//  [*] BitcoinScript — WhereStored
//
//  The dialog the (i) beside a script's name opens: where that
//  script lies on the network and where it runs. It opens with
//  the answer in one line — the way down from the block to the
//  field, as a path of steps — and a sentence. Then the block
//  itself (BlockDiagram.jsx): its header, its transaction
//  tree, the coinbase with its witness commitment and the
//  witness tree, with the way from this script up to the
//  header lit.
//  Wires drop from the diagram into the transaction that holds
//  the script, drawn as its bytes — every field in the colour
//  of what it is about, the way byte viewers colour a raw
//  transaction — and as the same fields in boxes, a field and
//  its bytes lighting together under the pointer. The field
//  that holds the script is marked and shows the script inside
//  it as tiles. A script a lock keeps only a trace of — its
//  hash, or the Taproot key it is hidden in — shows that trace
//  in transaction A. Last comes where it runs: nowhere on the
//  chain, but in the memory of every node, drawn apart in the
//  dark, in the order the node runs the scripts.
//
//  The bytes of both transactions are the page's own, and so
//  is every hash worked out from them; the block around them
//  is made up as storage.js describes.
//
//  Split into (root component last):
//
//    FIELDS         — the names of a transaction's fields
//    FAMILIES       — the colour of each kind of field
//    LEAF           — what is said of a Taproot script
//    TEXTS          — what is said of each row
//    RUN_AT         — where every script runs
//    VERDICTS       — what the node made of the transaction
//    COUNTS         — the fields that hold a count
//    NUMBERS        — the fields that hold a plain number
//    littleEndian   — the number little-endian bytes hold
//    countOf        — the number a compact size holds
//    noteOf         — a field's value, readably
//    nameOf         — a field's name
//    familyOf       — the kind of a field
//    scriptOf       — the words of a row's own script
//    pieceAt        — where in its field the row's piece is
//    crumbsOf       — the way down from the block to the row
//    Tiles          — a script or a stack, as small tiles
//    Crumbs         — the way down, as a path of steps
//    HereMark       — the mark on the field that holds the row
//    HexStrip       — the transaction's bytes, in colour
//    FamilyLegend   — what the colours of the fields mean
//    FieldBox       — one field of a transaction
//    FieldGroup     — an input, an output or a witness
//    Contents       — what the lit field holds
//    TransactionMap — the transaction, as bytes and as fields
//    TraceCard      — what transaction A keeps of the script
//    RunPanel       — the node's memory and the run in it
//    WhereStored    — the dialog (default export)
// -----------------------------------------------------------

import { useId, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, IconButton, useMediaQuery, useTheme } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import MemoryIcon from '@mui/icons-material/Memory';

import { byteLength, reverseBytes } from '../engine/bytes';
import { PHASES, formatAmount, itemLabel, labelOf, shortHex } from '../narration';
import { blockOf, orderOf, placeOf, wayOf } from '../storage';
import BlockDiagram from './BlockDiagram';
import Tile from './Tile';


// The name each field of a transaction goes by, as layoutOf
// in engine/transaction.js names them
const FIELDS = {
  version: 'Versija',
  marker: 'SegWit žymė',
  inputCount: 'Įvesčių sk.',
  txid: 'Ankstesnė transakcija',
  vout: 'Išvesties nr.',
  scriptLength: 'Skripto ilgis',
  scriptSig: 'Atrakinimo skriptas',
  sequence: 'nSequence',
  outputCount: 'Išvesčių sk.',
  value: 'Suma',
  scriptPubKey: 'Užrakto skriptas',
  itemCount: 'Elementų sk.',
  itemLength: 'Ilgis',
  item: 'Elementas',
  lockTime: 'nLockTime',
};

// The kinds of field a transaction is made of, each with its
// name and its colours — a light box, stronger bytes — as
// byte viewers colour a raw transaction: the fields of the
// whole, which coin is spent, what unlocks it, amounts, the
// locks of the new coins, and the witness. Light enough that
// the key pairs' colours on the tiles still stand out
const FAMILIES = {
  meta: { name: 'Bendri laukai', box: 'border-slate-200 bg-slate-50', ink: 'text-slate-800', bytes: 'bg-slate-200 text-slate-800' },
  spend: { name: 'Kuri moneta', box: 'border-sky-200 bg-sky-50', ink: 'text-sky-900', bytes: 'bg-sky-100 text-sky-900' },
  unlock: { name: 'Atrakinimas', box: 'border-amber-200 bg-amber-50', ink: 'text-amber-900', bytes: 'bg-amber-100 text-amber-900' },
  amount: { name: 'Suma', box: 'border-emerald-200 bg-emerald-50', ink: 'text-emerald-900', bytes: 'bg-emerald-100 text-emerald-900' },
  lock: { name: 'Užraktas', box: 'border-indigo-200 bg-indigo-50', ink: 'text-indigo-900', bytes: 'bg-indigo-100 text-indigo-900' },
  witness: { name: 'Witness', box: 'border-violet-200 bg-violet-50', ink: 'text-violet-900', bytes: 'bg-violet-100 text-violet-900' },
};

// What the dialog says of either Taproot script — the two lie
// and run alike
const LEAF = {
  stored: 'Atskleistas tapscript įrašomas kaip priešpaskutinis transakcijos B witness elementas; po jo eina control block, įrodymas, kad šis skriptas paslėptas Taproot rakte.',
  trace: 'Transakcijos A užrakto skripte yra tik Taproot raktas (output key): visi skriptai paslėpti jame, ir iš jo nesimato net to, kiek jų yra.',
  missing: 'Šiuo metu witness šio skripto neatskleidžia: jis lieka paslėptas, niekur neįrašytas, ir mazgas jo nevykdys.',
  unpacked: 'Šie baitai yra tapscript:',
  run: 'Mazgas iš skripto ir control block atkuria raktą, patikrina, ar jis sutampa su transakcijos A raktu, ir įvykdo skriptą, steke turėdamas likusius witness elementus.',
};

// What the dialog says of each row: where it is stored, what
// transaction A keeps of it, what is missing when it is not
// there now, what the bytes of the lit piece turn out to be,
// and how the node runs it. A script behind a witness key
// hash comes from two places, by whether the lock wraps it in
// a script hash
const TEXTS = {
  lock: {
    stored: 'Užrakto skriptas (scriptPubKey) įrašytas transakcijos A išvestyje, iškart po sumos ir skripto ilgio. Kai transakcija A patenka į bloką, šie baitai lieka grandinėje visam laikui.',
    run: 'Kol monetos niekas neišleidžia, užrakto skriptas nevykdomas: jis tik guli bloke. Jį vykdo kiekvienas mazgas, gavęs transakciją B, po atrakinimo skripto ir tame pačiame steke.',
  },
  unlock: {
    stored: 'Atrakinimo skriptas (scriptSig) įrašytas transakcijos B įvestyje: po nuorodos į išleidžiamą monetą (transakcijos A id ir išvesties numerio) ir prieš nSequence.',
    missing: 'Šiuo metu atrakinimo skriptas tuščias: laukas transakcijoje lieka, bet jo ilgis yra 0 baitų.',
    run: 'Mazgas jį vykdo pirmą: tai, ką jis padeda į steką, toliau naudoja užrakto skriptas.',
  },
  witness: {
    stored: 'Witness įrašytas transakcijos B gale, po visų išvesčių ir prieš pat nLockTime, o prieš įvestis dar įrašoma SegWit žymė. Į transakcijos id (txid) witness neįeina. Jį dengia wtxid ir witness medis, kurio šaknis įrašyta coinbase transakcijoje.',
    missing: 'Šiuo metu witness tuščias, todėl transakcija B rašoma senuoju formatu: be SegWit žymės ir be witness dalies.',
    run: 'Witness pats nevykdomas, tai tik duomenų sąrašas. Mazgas jį padeda į steką ir vykdo skriptą, kurio reikalauja užraktas: rakto maišai scriptCode, skripto maišai witness script, Taproot raktui atskleistą tapscript.',
  },
  redeem: {
    stored: 'Išpirkimo skriptas (redeem script) įrašytas kaip paskutinis duomenų gabalas transakcijos B atrakinimo skripte. Tai tiesiog baitai, kuriuos atrakinimo skriptas padeda į steką.',
    trace: 'Transakcijos A užrakto skripte yra tik jo HASH160 maiša, o pats skriptas atskleidžiamas tik išleidžiant monetą.',
    missing: 'Šiuo metu atrakinimo skriptas išpirkimo skripto neneša, todėl mazgas neturės ko įvykdyti.',
    unpacked: 'Šie baitai yra išpirkimo skriptas:',
    run: 'Mazgas pirma įvykdo atrakinimo ir užrakto skriptus, o šie patikrina, ar baitų maiša sutampa. Tada jis tuos pačius baitus išpakuoja kaip skriptą ir įvykdo su likusiu steku.',
  },
  witnessScript: {
    stored: 'Witness script įrašytas kaip paskutinis transakcijos B witness elementas.',
    trace: 'Transakcijos A užrakto skripte yra tik jo SHA-256 maiša, o pats skriptas atskleidžiamas tik išleidžiant monetą.',
    missing: 'Šiuo metu witness neneša witness script, todėl mazgas neturės ko įvykdyti.',
    unpacked: 'Šie baitai yra witness script:',
    run: 'Mazgas patikrina, ar šių baitų SHA-256 maiša sutampa su užrakto skripte esančia, ir įvykdo juos kaip skriptą, steke turėdamas likusius witness elementus.',
  },
  program: {
    stored: 'scriptCode neįrašytas niekur. Transakcijos A užrakto skripte yra tik 20 baitų rakto maiša, o mazgas pats iš jos sudaro įprastą P2PKH skriptą.',
    wrapped: 'scriptCode neįrašytas niekur. 20 baitų rakto maiša slypi išpirkimo skripte, kurį atneša transakcijos B atrakinimo skriptas, o mazgas pats iš jos sudaro įprastą P2PKH skriptą.',
    missing: 'Šiuo metu atrakinimo skriptas išpirkimo skripto neneša, todėl mazgas neturės iš ko sudaryti scriptCode.',
    unpacked: 'Iš 20 baitų rakto maišos mazgas pats sudaro:',
    run: 'Mazgas šį skriptą vykdo, steke turėdamas witness elementus: parašą ir viešąjį raktą.',
  },
  leafA: LEAF,
  leafB: LEAF,
};

// Where every script runs — said in the node's panel under
// whichever row
const RUN_AT = 'Skriptus vykdo ne grandinė ir ne blokas, o kiekvienas mazgas savo atmintyje: kai transakcija B ateina į tinklą ir dar kartą, kai ateina blokas su ja. Vykdymo rezultatas niekur neįrašomas; mazgas tik nusprendžia, priimti transakciją ar ne.';

// What the node made of transaction B, as the end of the run:
// accepted, turned down, or not checked because something on
// the page cannot be read
const VERDICTS = {
  valid: { text: 'Transakcija B priimta', tone: 'bg-emerald-400/15 text-emerald-300 ring-emerald-400/40' },
  invalid: { text: 'Transakcija B atmesta', tone: 'bg-red-400/15 text-red-300 ring-red-400/40' },
  none: { text: 'Patikra neįvyko', tone: 'bg-slate-400/15 text-slate-300 ring-slate-400/40' },
};

// The fields that hold a count, written as a compact size
const COUNTS = ['inputCount', 'outputCount', 'itemCount', 'scriptLength', 'itemLength'];

// The fields that hold a plain little-endian number
const NUMBERS = ['version', 'vout', 'sequence', 'lockTime'];







// -----------------------------------------------------------
// littleEndian
// -----------------------------------------------------------
//
// The number little-endian bytes hold. Eight bytes are an
// amount, which never comes near the 2^53 a number holds
// exactly.
//
// Used by:
//   - countOf, noteOf (below)
// -----------------------------------------------------------

function littleEndian(hex) {
  return hex === '' ? 0 : parseInt(reverseBytes(hex), 16);
}







// -----------------------------------------------------------
// countOf
// -----------------------------------------------------------
//
// The number a compact size holds: the first byte itself when
// it is under 0xfd, otherwise the bytes after it.
//
// Used by:
//   - noteOf (below)
// -----------------------------------------------------------

function countOf(hex) {
  const first = parseInt(hex.slice(0, 2), 16);
  return first < 0xfd ? first : littleEndian(hex.slice(2));
}







// -----------------------------------------------------------
// noteOf
// -----------------------------------------------------------
//
// A field's value the way a person reads it: counts and plain
// numbers in decimal, an amount in coins, the id of the
// transaction an input spends as it is usually shown (the
// bytes turned round) — which in B is A's id, and says so —
// and any other bytes shortened.
//
// Used by:
//   - FieldBox (below)
// -----------------------------------------------------------

function noteOf(part, tx, unit) {
  const { field, hex } = part;

  if (COUNTS.includes(field)) return String(countOf(hex));
  if (NUMBERS.includes(field)) return String(littleEndian(hex));
  if (field === 'value') return formatAmount(littleEndian(hex), unit);
  if (field === 'txid') return tx === 'b' ? '= transakcijos A id' : shortHex(reverseBytes(hex), 6, 4);
  if (hex === '') return 'tuščia';
  return shortHex(hex, 6, 4);
}







// -----------------------------------------------------------
// nameOf
// -----------------------------------------------------------
//
// The name a field goes by — a witness item by its place in
// the witness, counted from one.
//
// Used by:
//   - HexStrip, FieldBox (below)
// -----------------------------------------------------------

function nameOf(part) {
  return part.field === 'item' ? `${FIELDS.item} ${part.index + 1}` : FIELDS[part.field];
}







// -----------------------------------------------------------
// familyOf
// -----------------------------------------------------------
//
// The kind of a field (FAMILIES), by the field and the group
// it stands in: a script's length is of the script it
// measures, everything in the witness is of the witness.
//
// Used by:
//   - HexStrip, FamilyLegend, FieldBox (below)
// -----------------------------------------------------------

function familyOf(part, group) {
  if (group?.field === 'witness') return 'witness';
  if (part.field === 'scriptSig' || (part.field === 'scriptLength' && group?.field === 'input')) return 'unlock';
  if (part.field === 'scriptPubKey' || part.field === 'scriptLength') return 'lock';
  if (part.field === 'value') return 'amount';
  if (['txid', 'vout', 'sequence'].includes(part.field)) return 'spend';
  return 'meta';
}







// -----------------------------------------------------------
// scriptOf
// -----------------------------------------------------------
//
// The words of the script a row is, when the lit piece of a
// field turns out to be one: the redeem script, the witness
// script, a Taproot script, or the script a node builds from
// a witness key hash. Nothing for the other rows — their
// field is the script.
//
// Used by:
//   - Contents (below)
// -----------------------------------------------------------

function scriptOf(name, b) {
  const scripts = { redeem: b.redeem, witnessScript: b.witnessScript, leafA: b.leaves[0], leafB: b.leaves[1], program: b.implied };
  return scripts[name]?.items ?? null;
}







// -----------------------------------------------------------
// pieceAt
// -----------------------------------------------------------
//
// Where in its field the row's piece stands, counted from
// nought: among the words of the unlocking or the locking
// script, or among the witness items — the last that matches,
// since a script brought in a witness comes after the data it
// is given. Minus one when the row is the whole field or its
// piece is not there now.
//
// Used by:
//   - Contents, TransactionMap, WhereStored (below)
// -----------------------------------------------------------

function pieceAt(place, model) {
  if (place.item === null || !place.found) return -1;
  if (place.field === 'scriptSig') return model.b.unlock.items.findIndex((item) => item.hex === place.item);
  if (place.field === 'scriptPubKey') return model.a.output.script.items.findIndex((item) => item.hex === place.item);
  return model.b.witness.stack.lastIndexOf(place.item);
}







// -----------------------------------------------------------
// crumbsOf
// -----------------------------------------------------------
//
// The way down from the block to the row, one step a name:
// the block, the transaction, the input or the output, the
// field, and the piece of the field when the row is one.
//
// Used by:
//   - WhereStored (below)
// -----------------------------------------------------------

function crumbsOf(place, block, piece) {
  const fields = { scriptSig: ['Įvestis 0', FIELDS.scriptSig], scriptPubKey: ['Išvestis 0', FIELDS.scriptPubKey], witness: ['Witness (įvesties 0)'] };
  return [`Blokas ${block.height}`, `Transakcija ${place.tx.toUpperCase()}`, ...fields[place.field], ...(piece >= 0 ? [`${FIELDS.item} ${piece + 1}`] : [])];
}







// -----------------------------------------------------------
// Tiles
// -----------------------------------------------------------
//
// A script or a stack as a row of small tiles, the one the
// dialog is about ringed. An empty one says it is empty.
//
// Used by:
//   - Contents, TraceCard (below)
// -----------------------------------------------------------

function Tiles({ labels, current = -1, name }) {
  if (labels.length === 0) return <p className="text-xs text-slate-500">Tuščia, 0 baitų.</p>;

  return (
    <ul aria-label={name} className="flex flex-wrap items-center gap-x-1.5 gap-y-2.5 py-1">
      {labels.map((label, index) => (
        <li key={index} className="flex max-w-full">
          <Tile label={label} size="sm" step={index === current ? 'current' : 'todo'} />
        </li>
      ))}
    </ul>
  );
}







// -----------------------------------------------------------
// Crumbs
// -----------------------------------------------------------
//
// The way down from the block to the row as a path of steps,
// the last — the row's own place — filled in the page's
// colour, or only outlined when the row is not there now.
//
// Used by:
//   - WhereStored (below)
// -----------------------------------------------------------

function Crumbs({ crumbs, found }) {
  return (
    <ol aria-label="Kelias iki skripto" className="flex flex-wrap items-center gap-y-1.5">
      {crumbs.map((crumb, at) => {
        const last = at === crumbs.length - 1;
        const look = !last ? 'bg-slate-100 text-slate-700' : found ? 'bg-[var(--color-primary)] text-white' : 'border border-dashed border-[var(--color-primary)] text-[var(--color-primary)]';
        return (
          <li key={crumb} className="flex items-center">
            {at > 0 && <ChevronRightIcon aria-hidden="true" sx={{ fontSize: 18 }} className="text-slate-400" />}
            <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${look}`}>{crumb}</span>
          </li>
        );
      })}
    </ol>
  );
}







// -----------------------------------------------------------
// HereMark
// -----------------------------------------------------------
//
// The small mark on the field — or the witness — that holds
// the row.
//
// Used by:
//   - FieldBox, FieldGroup (below)
// -----------------------------------------------------------

function HereMark() {
  return <span className="rounded-full bg-[var(--color-primary)] px-1.5 text-[10px] font-semibold leading-4 text-white">čia</span>;
}







// -----------------------------------------------------------
// HexStrip
// -----------------------------------------------------------
//
// The transaction's bytes as they travel and lie in a block,
// every field's bytes in its kind's colour and the bytes that
// hold the row in the page's colour. A field under the
// pointer — here or in its box — is outlined in both places.
//
// Used by:
//   - TransactionMap (below)
// -----------------------------------------------------------

function HexStrip({ fields, pointed, onPoint }) {
  return (
    <p role="group" aria-label="Transakcijos baitai" className="break-all rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-mono text-[11.5px] leading-6 text-slate-700">
      {fields.filter(({ part }) => part.hex !== '').map(({ key, part, group, lit }) => (
        <span
          key={key}
          title={`${nameOf(part)}, ${byteLength(part.hex)} B`}
          data-pointed={pointed === key || undefined}
          onPointerEnter={() => onPoint(key)}
          onPointerLeave={() => onPoint(null)}
          className={`mr-[2px] rounded-[3px] px-[2px] [box-decoration-break:clone] ${lit ? 'bg-[var(--color-primary)] text-white' : FAMILIES[familyOf(part, group)].bytes} ${pointed === key ? 'outline outline-2 outline-slate-700' : ''}`}
        >
          {part.hex}
        </span>
      ))}
    </p>
  );
}







// -----------------------------------------------------------
// FamilyLegend
// -----------------------------------------------------------
//
// What the colours of the fields mean — only the kinds this
// transaction has.
//
// Used by:
//   - TransactionMap (below)
// -----------------------------------------------------------

function FamilyLegend({ fields }) {
  const kinds = Object.keys(FAMILIES).filter((kind) => fields.some(({ part, group }) => familyOf(part, group) === kind));

  return (
    <ul aria-label="Laukų spalvos" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
      {kinds.map((kind) => (
        <li key={kind} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`h-3 w-3 rounded-sm ${FAMILIES[kind].bytes}`} />
          {FAMILIES[kind].name}
        </li>
      ))}
    </ul>
  );
}







// -----------------------------------------------------------
// FieldBox
// -----------------------------------------------------------
//
// One field of a transaction in its kind's colours: its name,
// its size and its value. The lit field is ringed in the
// page's colour, carries the "čia" mark, takes a line of its
// own and shows what it holds under the value. Under the
// pointer it is outlined, and so are its bytes.
//
// Used by:
//   - TransactionMap (below)
// -----------------------------------------------------------

function FieldBox({ entry, tx, unit, lit, pointed, onPoint, children }) {
  const { key, part, group } = entry;
  const family = FAMILIES[familyOf(part, group)];
  const frame = lit ? 'basis-full border-transparent bg-white shadow-sm ring-2 ring-[var(--color-primary)]' : `border ${family.box}`;

  return (
    <li
      aria-current={lit ? 'location' : undefined}
      data-pointed={pointed || undefined}
      onPointerEnter={() => onPoint(key)}
      onPointerLeave={() => onPoint(null)}
      className={`flex min-w-0 flex-col rounded-md px-2 py-1 ${frame} ${pointed && !lit ? 'outline outline-2 outline-slate-700' : ''}`}
    >
      <span className="flex items-baseline gap-1.5 text-[11px] text-slate-500">
        <span className={`font-semibold ${lit ? 'text-[var(--color-primary)]' : family.ink}`}>{nameOf(part)}</span>
        {byteLength(part.hex)} B
        {lit && <HereMark />}
      </span>
      <span className="truncate font-mono text-[11px] text-slate-700">{noteOf(part, tx, unit)}</span>
      {lit && children}
    </li>
  );
}







// -----------------------------------------------------------
// FieldGroup
// -----------------------------------------------------------
//
// The fields of one input, one output or one input's witness,
// together under the group's name on a line of their own. A
// whole witness lit is ringed like a lit field and shows its
// items as tiles under its fields.
//
// Used by:
//   - TransactionMap (below)
// -----------------------------------------------------------

function FieldGroup({ title, lit, contents, children }) {
  return (
    <li
      aria-current={lit ? 'location' : undefined}
      className={`flex basis-full flex-col gap-1.5 rounded-lg p-2 ${lit ? 'bg-white shadow-sm ring-2 ring-[var(--color-primary)]' : 'border border-dashed border-slate-300'}`}
    >
      <span className={`flex items-baseline gap-1.5 px-0.5 text-xs font-semibold ${lit ? 'text-[var(--color-primary)]' : 'text-slate-600'}`}>
        {title}
        {lit && <HereMark />}
      </span>
      <ol className="flex flex-wrap gap-1.5">{children}</ol>
      {lit && contents}
    </li>
  );
}







// -----------------------------------------------------------
// Contents
// -----------------------------------------------------------
//
// What the lit field holds, as tiles: the words of the
// unlocking or the locking script, with the piece the dialog
// is about ringed, or the items of the witness. When that
// piece is a script itself — or, for a witness key hash, the
// seed of one — its own words follow under a line that says
// so; a witness item that is a script shows only those. A
// piece that is not there now has no words to show.
//
// Used by:
//   - TransactionMap (below)
// -----------------------------------------------------------

function Contents({ name, model, place, field }) {
  const { a, b, lexicon } = model;
  const words = field === 'scriptSig' ? b.unlock.items : field === 'scriptPubKey' ? a.output.script.items : null;
  const own = place.item === null || !place.found ? null : scriptOf(name, b);

  return (
    <div className="mt-1 flex flex-col gap-1">
      {words !== null && <Tiles name="Lauko turinys" labels={words.map((item) => itemLabel(item, lexicon))} current={pieceAt(place, model)} />}
      {field === 'witness' && <Tiles name="Witness elementai" labels={b.witness.stack.map((hex) => labelOf(hex, lexicon))} />}
      {own !== null && TEXTS[name].unpacked && (
        <>
          <span className="text-xs text-slate-600">{TEXTS[name].unpacked}</span>
          <Tiles name="Išpakuotas skriptas" labels={own.map((item) => itemLabel(item, lexicon))} />
        </>
      )}
    </div>
  );
}







// -----------------------------------------------------------
// TransactionMap
// -----------------------------------------------------------
//
// One of the two transactions, twice: as its bytes in one
// strip, and as the same fields in boxes, in the order its
// bytes go — the very list its bytes are written from, so the
// picture cannot tell a different story than the bytes. The
// field that holds the row is lit in both; a witness item is
// lit by being the bytes the row is, a whole witness by being
// the row. When the row's piece is not in the witness now,
// the witness as a whole is lit instead. A field under the
// pointer is outlined in both places.
//
// Used by:
//   - WhereStored (below)
// -----------------------------------------------------------

function TransactionMap({ name, model, tx, place }) {

  // The field under the pointer, by its key, or nothing
  const [pointed, setPointed] = useState(null);

  const transaction = model[tx];
  const here = place.tx === tx;
  const piece = here ? pieceAt(place, model) : -1;
  const wholeWitness = here && place.field === 'witness' && piece === -1;

  const litOf = (part, group) => {
    if (!here || group === null) return false;
    if (group.field === 'witness') return place.field === 'witness' && (wholeWitness || (part.field === 'item' && part.index === piece));
    return group.index === 0 && part.field === place.field;
  };
  const fields = transaction.layout.flatMap((entry, at) => (entry.parts
    ? entry.parts.map((part, index) => ({ key: `${at}.${index}`, part, group: entry, lit: litOf(part, entry) }))
    : [{ key: `${at}`, part: entry, group: null, lit: false }]));

  const contents = (field) => <Contents name={name} model={model} place={place} field={field} />;
  const box = (entry) => (
    <FieldBox key={entry.key} entry={entry} tx={tx} unit={model.chain.unit} lit={entry.lit && !wholeWitness} pointed={pointed === entry.key} onPoint={setPointed}>
      {contents(entry.part.field === 'item' ? 'item' : entry.part.field)}
    </FieldBox>
  );
  const title = (group) => (group.field === 'input' ? `Įvestis ${group.index}` : group.field === 'output' ? `Išvestis ${group.index}` : `Witness (įvesties ${group.index})`);

  return (
    <section aria-label={`Transakcija ${tx.toUpperCase()}`} className="flex flex-col gap-2.5 rounded-xl border-2 border-slate-300 bg-slate-50 p-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
        <h4 className="text-sm font-semibold text-slate-900">Transakcija {tx.toUpperCase()}</h4>
        <span className="font-mono text-xs text-slate-600">txid {shortHex(transaction.id, 10, 8)}</span>
        {transaction.witnessId && transaction.witnessId !== transaction.id && <span className="font-mono text-xs text-violet-800">wtxid {shortHex(transaction.witnessId, 10, 8)}</span>}
        <span className="text-xs text-slate-500">{byteLength(transaction.hex)} baitų</span>
      </div>

      <HexStrip fields={fields} pointed={pointed} onPoint={setPointed} />
      <FamilyLegend fields={fields} />

      <ol className="flex flex-wrap items-stretch gap-1.5">
        {transaction.layout.map((entry, at) => (entry.parts
          ? (
            <FieldGroup key={at} title={title(entry)} lit={here && entry.field === 'witness' && wholeWitness} contents={contents('witness')}>
              {fields.filter((field) => field.group === entry).map(box)}
            </FieldGroup>
          )
          : box(fields.find((field) => field.key === `${at}`))))}
      </ol>
    </section>
  );
}







// -----------------------------------------------------------
// TraceCard
// -----------------------------------------------------------
//
// What transaction A keeps of a script transaction B brings:
// the words of A's lock, with the hash or the Taproot key
// that stands for the script ringed, and a sentence on why
// only that.
//
// Used by:
//   - WhereStored (below)
// -----------------------------------------------------------

function TraceCard({ name, model, trace }) {
  const { items } = model.a.output.script;

  return (
    <section aria-label="Pėdsakas transakcijoje A" className="flex flex-col gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white p-3">
      <h4 className="text-sm font-semibold text-slate-900">Transakcijoje A lieka tik pėdsakas</h4>
      <p className="text-xs text-slate-600">{TEXTS[name].trace}</p>
      <Tiles name="Transakcijos A užrakto skriptas" labels={items.map((item) => itemLabel(item, model.lexicon))} current={items.findIndex((item) => item.hex === trace)} />
    </section>
  );
}







// -----------------------------------------------------------
// RunPanel
// -----------------------------------------------------------
//
// Where the scripts run, drawn apart from the chain's bytes:
// the dark panel of a node's memory, with the scripts in the
// order the node runs them — the row the dialog is about lit —
// and what the node made of transaction B at the end. When
// the node did not get to the scripts this time the order is
// the one it would keep, and a line says so; a row it did not
// run says that too — all but the witness, which is no script
// and is spoken of above the panel.
//
// Used by:
//   - WhereStored (below)
// -----------------------------------------------------------

function RunPanel({ name, order, verification }) {
  const verdict = verification === null ? VERDICTS.none : verification.valid ? VERDICTS.valid : VERDICTS.invalid;

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-slate-900 p-4 text-slate-100">
      <div className="flex items-center gap-2">
        <MemoryIcon aria-hidden="true" sx={{ fontSize: 20 }} className="text-slate-400" />
        <span className="text-sm font-semibold">Mazgo atmintis</span>
      </div>
      <p className="max-w-[72ch] text-xs leading-relaxed text-slate-300">{RUN_AT}</p>
      {!order.ran && <p className="text-xs text-slate-400">Šįkart mazgas iki skriptų nepriėjo. Jis būtų juos vykdęs šia tvarka:</p>}
      <div className="flex flex-wrap items-center gap-2">
        <ol aria-label="Vykdymo tvarka" className="flex flex-wrap items-center gap-1.5">
          {order.rows.map((row, at) => (
            <li key={row} className="flex items-center gap-1.5">
              {at > 0 && <ArrowForwardIcon aria-hidden="true" sx={{ fontSize: 16 }} className="text-slate-500" />}
              <span aria-current={row === name ? 'step' : undefined} className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${row === name ? 'bg-white text-[var(--color-primary)]' : 'bg-slate-700 text-slate-100'}`}>
                {PHASES[row].name}
              </span>
            </li>
          ))}
        </ol>
        <ArrowForwardIcon aria-hidden="true" sx={{ fontSize: 16 }} className="text-slate-500" />
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${verdict.tone}`}>{verdict.text}</span>
      </div>
      {name !== 'witness' && !order.rows.includes(name) && <p className="text-xs text-slate-400">Šįkart šis skriptas nevykdomas.</p>}
    </div>
  );
}







// -----------------------------------------------------------
// WhereStored (default export)
// -----------------------------------------------------------
//
// The dialog for one row. Its title is the row's name. First
// where the row is stored — the way down as a path of steps,
// a sentence, a warning when the row is not there now, the
// block with its two trees and, right under it, the
// transaction with the row lit, then A's trace of it when
// there is one — and then where it runs. The transaction
// drawn is the one that holds the row: A for the lock and for
// a bare witness key hash, B for everything else; its block
// is A's or the next one. On a narrow screen the dialog fills
// it. It is opened by being rendered and closes by `onClose`.
//
// Used by:
//   - components/ScriptLine.jsx — the (i) beside a row's name
// -----------------------------------------------------------

export default function WhereStored({ name, model, shown, onClose }) {
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('sm'));
  const titleId = useId();

  const place = placeOf(name, model);
  const block = blockOf(model, place.tx);
  const order = orderOf(model, shown);
  const text = TEXTS[name];
  const stored = name === 'program' && place.tx === 'b' ? text.wrapped : text.stored;

  return (
    <Dialog open onClose={onClose} maxWidth="lg" fullWidth fullScreen={narrow} aria-labelledby={titleId}>
      <DialogTitle id={titleId} sx={{ pr: 7, pb: 1.5 }}>
        <span className="block text-xl font-semibold text-slate-900">{PHASES[name].name}</span>
        <span className="sr-only">:</span>{' '}
        <span className="block text-sm font-normal text-slate-600">kur saugomas ir kur vykdomas</span>
        <IconButton aria-label="Uždaryti" onClick={onClose} sx={{ position: 'absolute', right: 10, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>

      <DialogContent dividers>
        <div className="flex flex-col gap-6">
          <section aria-label="Kur saugomas" className="flex flex-col gap-3">
            <h3 className="text-base font-semibold text-slate-900">Kur saugomas</h3>
            <Crumbs crumbs={crumbsOf(place, block, pieceAt(place, model))} found={place.found} />
            <p className="max-w-[80ch] text-sm leading-relaxed text-slate-700">{stored}</p>
            {!place.found && text.missing && <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{text.missing}</p>}

            <div className="mt-1 flex flex-col">
              <BlockDiagram block={block} tx={place.tx} way={wayOf(place)} unit={model.chain.unit} />
              <TransactionMap name={name} model={model} tx={place.tx} place={place} />
            </div>
            {place.tx === 'b' && place.trace !== null && <TraceCard name={name} model={model} trace={place.trace} />}
            <p className="max-w-[80ch] text-xs leading-relaxed text-slate-500">
              Pavyzdinės čia yra kitos dvi bloko transakcijos, kasėjo adresas ir pilkos antraštės reikšmės, o coinbase sudaryta taip, kaip ją sudarytų kasėjas. Visos maišos suskaičiuotos iš tikrų baitų.
            </p>
          </section>

          <section aria-label="Kur vykdomas" className="flex flex-col gap-3">
            <h3 className="text-base font-semibold text-slate-900">Kur vykdomas</h3>
            <p className="max-w-[80ch] text-sm leading-relaxed text-slate-700">{text.run}</p>
            <RunPanel name={name} order={order} verification={model.verification} />
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
