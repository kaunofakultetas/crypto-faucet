// -----------------------------------------------------------
//  [*] BitcoinScript — Transactions
//
//  The two transactions the page is about, each drawn whole —
//  a box with its inputs on the left and its outputs on the
//  right, the way a block explorer shows one.
//
//  Transaction A has one output: the coin B spends, with its
//  amount and the lock it is under. A's own inputs are only
//  lines coming in from the left — its money came from
//  somewhere, and where does not matter here. A line joins A's
//  output to B's one input and carries the node's verdict in
//  one word. B's outputs are the coins it would make, each to
//  a key pair, with what is left for the miner under them.
//
//  B's coins are dashed outlines until a node accepts B; then
//  they fill, A's coin becomes the empty ring a spent coin
//  leaves and its padlock opens. When the node turns B down
//  the padlock shudders and nothing else changes.
//
//  Split into (root component last):
//
//    STATUS       — the verdict's word and colour, B's frame
//    SMALL        — a small round button's look
//    InlineAmount — an amount that is changed by pressing it
//    Side         — one side of a transaction box
//    IncomingLines — A's inputs: lines from the left
//    TransactionA — the box on the left
//    Link         — A's output to B's input, with the verdict
//    Payment      — one output of B
//    TransactionB — the box on the right
//    Transactions — the two boxes and the link (default export)
// -----------------------------------------------------------

import { useId, useState } from 'react';
import { Box, IconButton, Tooltip } from '@mui/material';
import LockIcon from '@mui/icons-material/Lock';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';

import { COLORS, LIMITS } from '../constants';
import { MOTION } from '../motion';
import { formatAmount, lockName } from '../narration';
import { Coin, KeyBadge } from './Pieces';


// What the link says and how it is drawn, and transaction B's
// frame, by what the node has made of B so far — an outline,
// since the card's own shadow would hide a ring
const STATUS = {
  blocked: { text: 'dar nebaigta', colour: COLORS.MUTED, line: 'dashed', frame: '' },
  unchecked: { text: 'nepatikrinta', colour: COLORS.MUTED, line: 'dashed', frame: '' },
  checking: { text: 'tikrinama', colour: COLORS.MUTED, line: 'dashed', frame: '' },
  valid: { text: 'atrakinta', colour: COLORS.VALID, line: 'solid', frame: 'outline-[3px] outline-emerald-600' },
  invalid: { text: 'atmesta', colour: COLORS.INVALID, line: 'dashed', frame: 'outline-[3px] outline-red-600' },
};

// The look of a small round button in a box
const SMALL = 'flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]';

// Where A's three input lines start on the left and end at
// the box, in percent of the box's height
const LINES = [[18, 36], [50, 50], [82, 64]];







// -----------------------------------------------------------
// InlineAmount
// -----------------------------------------------------------
//
// An amount in the chain's unit that reads as plain text and
// is changed by pressing it: the press turns it into a field,
// and Enter, Escape or a press elsewhere turns it back. An
// amount that cannot be read is shown in red, as typed.
//
// Used by:
//   - TransactionA, Payment (below)
// -----------------------------------------------------------

function InlineAmount({ name, text, amount, unit, onChange }) {

  // Whether the amount is being typed
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <input
        autoFocus
        aria-label={name}
        value={text}
        inputMode="decimal"
        maxLength={20}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => setEditing(false)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur();
        }}
        className="w-24 rounded border-2 border-[var(--color-primary)] bg-white px-1 text-sm font-bold text-slate-900 focus:outline-none"
      />
    );
  }

  const shown = amount.value === null ? `${text.trim() || '?'} ${unit}` : formatAmount(amount.value, unit);

  return (
    <Tooltip title="Keisti sumą" arrow>
      <button
        type="button"
        aria-label={`${name}: ${shown}`}
        onClick={() => setEditing(true)}
        className={`cursor-pointer whitespace-nowrap rounded px-1 text-sm font-bold hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] ${amount.value === null ? 'text-red-700' : 'text-slate-900'}`}
      >
        {shown}
      </button>
    </Tooltip>
  );
}







// -----------------------------------------------------------
// Side
// -----------------------------------------------------------
//
// One side of a transaction box — its inputs or its outputs —
// with a small label in the corner. The content sits in the
// middle of the side, so the link between the two boxes meets
// A's output and B's input at the same height.
//
// Used by:
//   - IncomingLines, TransactionA, TransactionB (below)
// -----------------------------------------------------------

function Side({ label, className = '', children }) {
  return (
    <div className={`relative flex min-w-0 flex-col justify-center px-3 py-7 ${className}`}>
      <span className="absolute left-3 top-1.5 text-xs text-slate-500">{label}</span>
      {children}
    </div>
  );
}







// -----------------------------------------------------------
// IncomingLines
// -----------------------------------------------------------
//
// A's inputs: three lines that come in from the left, faint
// where they start, and end at the box. On a wide screen they
// start outside the box. Decoration only — a screen reader is
// told in one sentence where A's money came from.
//
// Used by:
//   - TransactionA (below)
// -----------------------------------------------------------

function IncomingLines() {
  const fade = useId();

  return (
    <Side label="įvestys" className="w-20 shrink-0 sm:w-28">
      <span className="sr-only">Monetos iš ankstesnių transakcijų</span>
      <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-y-0 left-0 right-2 h-full w-[calc(100%-0.5rem)] overflow-visible lg:-left-14 lg:w-[calc(100%+3rem)]">
        <defs>
          <linearGradient id={fade} x1="0" x2="100" y1="0" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#94a3b8" stopOpacity="0" />
            <stop offset="0.7" stopColor="#94a3b8" stopOpacity="1" />
          </linearGradient>
        </defs>
        {LINES.map(([from, to]) => (
          <path key={from} d={`M0 ${from} C 50 ${from}, 55 ${to}, 100 ${to}`} fill="none" stroke={`url(#${fade})`} strokeWidth="2" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {LINES.map(([from, to]) => (
        <span key={from} aria-hidden="true" className="absolute right-1.5 h-2 w-2 -translate-y-1/2 rounded-full bg-slate-400" style={{ top: `${to}%` }} />
      ))}
    </Side>
  );
}







// -----------------------------------------------------------
// TransactionA
// -----------------------------------------------------------
//
// The box of the transaction that makes the coin: the lines of
// its inputs, and its one output — the coin, its amount,
// changed by pressing it, its padlock, which follows the
// verdict, and in words what the coin is locked to.
//
// Used by:
//   - Transactions (below)
// -----------------------------------------------------------

function TransactionA({ state, model, verdict, change }) {
  const { output } = model.a;
  const opened = verdict === 'valid';
  const held = verdict === 'invalid';
  const Padlock = opened ? LockOpenIcon : LockIcon;

  return (
    <section aria-label="Transakcija A" className="flex min-w-0 flex-col gap-1">
      <h2 className="h-6 text-sm font-bold text-slate-900">Transakcija A</h2>
      <div className="card-surface flex flex-1 divide-x divide-slate-200">
        <IncomingLines />
        <Side label="išvestis" className="flex-1">
          <div className="flex items-center gap-1.5">
            <Coin size={28} state={opened ? 'spent' : 'unspent'} chain={model.chain} />
            <InlineAmount name="Transakcijos A išvesties suma" text={state.output.amount} amount={output.amount} unit={model.chain.unit} onChange={(text) => change({ type: 'output/amount', text })} />
            <Box
              component="span"
              key={verdict}
              aria-hidden="true"
              className="flex"
              sx={{ color: opened ? COLORS.VALID : held ? COLORS.INVALID : COLORS.MUTED, ...(held ? MOTION.shake() : opened ? MOTION.pop() : {}) }}
            >
              <Padlock sx={{ fontSize: 18 }} />
            </Box>
          </div>
          <p className="mt-1 truncate text-xs text-slate-600">{lockName(output.lock, model.lexicon)}</p>
        </Side>
      </div>
    </section>
  );
}







// -----------------------------------------------------------
// Link
// -----------------------------------------------------------
//
// The line from A's output to B's input, with what the node
// has made of B written on it in one word. Between the two
// boxes it lies flat at the height of the coins; on a narrow
// screen, where B stands under A, it points down.
//
// Used by:
//   - Transactions (below)
// -----------------------------------------------------------

function Link({ verdict }) {
  const { text, colour, line } = STATUS[verdict];
  const stroke = { borderColor: colour, borderStyle: line };

  return (
    <div data-verdict={verdict} className="flex flex-col lg:gap-1" style={{ color: colour }}>
      <span aria-hidden="true" className="hidden h-6 lg:block" />
      <div className="flex flex-1 items-center justify-center gap-1">
        <span aria-hidden="true" className="hidden h-0 flex-1 border-t-2 lg:block" style={stroke} />
        <ArrowDownwardIcon aria-hidden="true" fontSize="small" className="lg:!hidden" />
        <span className="rounded-full border-2 bg-white px-3 py-0.5 text-sm font-bold" style={{ borderColor: colour }}>{text}</span>
        <span aria-hidden="true" className="hidden h-0 flex-1 border-t-2 lg:block" style={stroke} />
        <ArrowForwardIcon aria-hidden="true" fontSize="small" className="-ml-2.5 !hidden lg:!block" />
      </div>
    </div>
  );
}







// -----------------------------------------------------------
// Payment
// -----------------------------------------------------------
//
// One output of B: the coin it would make, its amount and the
// key pair it goes to — each changed in place — and a cross
// while B has another output.
//
// Used by:
//   - TransactionB (below)
// -----------------------------------------------------------

function Payment({ payment, text, keys, chain, accepted, removable, change }) {
  return (
    <li className="flex items-center gap-1 rounded-full border-2 border-slate-200 bg-white py-0.5 pl-1 pr-1.5">
      <Coin size={28} state={accepted ? 'unspent' : 'future'} fresh={accepted} chain={chain} />
      <InlineAmount
        name={`Transakcijos B išvesties #${payment.index} suma`}
        text={text}
        amount={payment.amount}
        unit={chain.unit}
        onChange={(typed) => change({ type: 'payment/amount', index: payment.index, text: typed })}
      />
      {payment.key && <KeyBadge name={payment.key.name} colour={payment.key.colour} size={20} />}
      <select
        aria-label={`Transakcijos B išvesties #${payment.index} gavėjas`}
        value={payment.to}
        onChange={(event) => change({ type: 'payment/to', index: payment.index, id: Number(event.target.value) })}
        className="max-w-28 cursor-pointer truncate rounded bg-transparent text-sm font-bold focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
        style={{ color: payment.key?.colour }}
      >
        {keys.map((pair) => <option key={pair.id} value={pair.id}>{pair.name || '(be pavadinimo)'}</option>)}
      </select>
      {removable && (
        <Tooltip title="Pašalinti išvestį" arrow>
          <button type="button" aria-label={`Pašalinti transakcijos B išvestį #${payment.index}`} onClick={() => change({ type: 'payment/remove', index: payment.index })} className={SMALL}>
            <CloseIcon sx={{ fontSize: 16 }} />
          </button>
        </Tooltip>
      )}
    </li>
  );
}







// -----------------------------------------------------------
// TransactionB
// -----------------------------------------------------------
//
// The box of the transaction that spends: its one input — A's
// coin — and its outputs, a plus for one more, and what is
// left for the miner or what B is short of, unless an amount
// cannot be read. Framed green or red once the node has
// judged B.
//
// Used by:
//   - Transactions (below)
// -----------------------------------------------------------

function TransactionB({ state, model, verdict, change }) {
  const { spends, payments, fee } = model.b;
  const { chain } = model;
  const accepted = verdict === 'valid';
  const counted = fee !== null && payments.every((payment) => payment.amount.value !== null);

  return (
    <section aria-label="Transakcija B" className="flex min-w-0 flex-col gap-1">
      <h2 className="h-6 text-sm font-bold text-slate-900">Transakcija B</h2>
      <div className={`card-surface flex flex-1 divide-x divide-slate-200 ${STATUS[verdict].frame}`}>
        <Side label="įvestis" className="w-28 shrink-0 sm:w-44">
          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-500">
            <Coin size={24} state={accepted ? 'spent' : 'unspent'} chain={chain} />
            {spends.amount.value === null ? `— ${chain.unit}` : formatAmount(spends.amount.value, chain.unit)}
          </div>
          <p className="mt-1 text-xs text-slate-600">iš transakcijos A</p>
        </Side>

        <Side label="išvestys" className="flex-1">
          <ul aria-label="Transakcijos B išvestys" className="flex flex-col items-start gap-1.5">
            {payments.map((payment) => (
              <Payment
                key={payment.id}
                payment={payment}
                text={state.payments[payment.index].amount}
                keys={model.keys}
                chain={chain}
                accepted={accepted}
                removable={payments.length > 1}
                change={change}
              />
            ))}
          </ul>
          <div className="mt-1 flex min-h-7 flex-wrap items-center gap-x-3">
            {payments.length < LIMITS.PAYMENTS && (
              <Tooltip title="Pridėti išvestį" arrow>
                <IconButton size="small" aria-label="Pridėti transakcijos B išvestį" onClick={() => change({ type: 'payment/add' })}><AddIcon fontSize="small" /></IconButton>
              </Tooltip>
            )}
            {counted && (
              <p className={`text-xs ${fee < 0 ? 'font-bold text-red-700' : 'text-slate-600'}`}>
                {fee < 0 ? `trūksta ${formatAmount(-fee, chain.unit)}` : `kasėjui ${formatAmount(fee, chain.unit)}`}
              </p>
            )}
          </div>
        </Side>
      </div>
    </section>
  );
}







// -----------------------------------------------------------
// Transactions (default export)
// -----------------------------------------------------------
//
// A, the link and B in one row on a wide screen — room kept on
// the left for A's input lines — and one under the other on a
// narrow one.
//
// Used by:
//   - Page.jsx — the top of the page
// -----------------------------------------------------------

export default function Transactions({ state, model, verdict, change }) {
  return (
    <div className="grid gap-2 lg:grid-cols-[minmax(0,5fr)_9rem_minmax(0,7fr)] lg:pl-14">
      <TransactionA state={state} model={model} verdict={verdict} change={change} />
      <Link verdict={verdict} />
      <TransactionB state={state} model={model} verdict={verdict} change={change} />
    </div>
  );
}
