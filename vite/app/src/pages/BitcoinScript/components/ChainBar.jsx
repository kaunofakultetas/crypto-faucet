// -----------------------------------------------------------
//  [*] BitcoinScript — ChainBar
//
//  The chain of blocks, above the two transactions, with the
//  two heights the node's answer on time hangs on: how high
//  the chain stands now, and which of its blocks holds
//  transaction A. Both slide along the chain — dragged, or a
//  block at a time with the arrow keys — and a press on
//  either turns it into a field for an exact number.
//
//  The chain is coloured by what the node would make of B if
//  the chain stood at that height (model.js, B's place in
//  time): striped before A's block, where the coin does not
//  exist yet; amber where B's time locks still hold it back;
//  green from where they let it in — or red there, when B
//  would be turned down anyway. Sliding the chain's height
//  across a colour is sliding the verdict across it: the line
//  between the transactions follows. The blocks past the
//  chain's height are not mined yet and are drawn faint. B's
//  lock time stands over the chain as a flag, and the age its
//  input asks of the coin as a span from A's block with a
//  flag at its end: where one of them ends, the colour
//  changes.
//
//  The stretch of the chain on show fits the heights that
//  matter, on a round scale. It stays put while a height is
//  dragged, so the scale never slides under the pointer, and
//  is fitted again when a height falls outside it, when B's
//  lock times change, and when a drag ends at either end —
//  which is how the chain is scrolled. A drag snaps to the
//  heights where something changes, and counts as one change
//  to take back.
//
//  Split into (root component last):
//
//    ZONES        — the stretches of the chain, by the node's answer
//    TOP … LANE   — the scale's limits, the drag, the layout
//    niceStep     — a round step for the scale
//    pointsOf     — the heights that must be in view
//    viewOf       — the stretch shown, around them
//    zonesOf      — the coloured stretches of a view
//    HeightField  — a height typed
//    ChainBar     — the chain and its two heights (default export)
// -----------------------------------------------------------

import { useEffect, useRef, useState } from 'react';
import { Tooltip } from '@mui/material';
import ViewInArIcon from '@mui/icons-material/ViewInAr';

import { LOCKTIME_THRESHOLD } from '../engine/node';
import { readWhole } from '../model';
import { ageText, sequenceMeaning, timeText } from '../narration';


// The stretches of the chain by what the node would say with
// the chain at that height: their name in the legend, their
// fill, and the colour of the chain's height standing in them
const ZONES = {
  absent: { name: 'monetos dar nėra', fill: 'repeating-linear-gradient(135deg, #cbd5e1 0 4px, #e2e8f0 4px 8px)', ink: '#64748b' },
  early: { name: 'dar per anksti', fill: '#f59e0b', ink: '#b45309' },
  accepted: { name: 'B priimama', fill: '#10b981', ink: '#047857' },
  refused: { name: 'B atmetama', fill: '#ef4444', ink: '#b91c1c' },
  unknown: { name: 'neaišku', fill: '#cbd5e1', ink: '#64748b' },
};

// The highest height there is — from there on a lock time is
// a date
const TOP = LOCKTIME_THRESHOLD - 1;

// The fewest blocks the chain shows
const SPAN = 20;

// How near, in pixels, a dragged height snaps to a height
// where something changes
const SNAP = 8;

// How far, in pixels, a pointer has to move before a press
// on a handle becomes a drag
const GRIP = 4;

// How far apart, in percent of the chain, two flags stand
// before the second one's word goes a line higher
const CROWDED = 22;

// The most blocks for which every block is drawn
const COUNTED = 64;

// The layout over and under the chain, in pixels: a line of
// the flags' words, how far the chain's middle stands below
// the last such line, how far under that the chain's height
// hangs, and how tall that handle is
const LANE = { words: 18, half: 12, under: 10, pill: 22 };







// -----------------------------------------------------------
// niceStep
// -----------------------------------------------------------
//
// The smallest round step — 1, 2 or 5 times a power of ten —
// that is at least the step asked for.
//
// Used by:
//   - viewOf (below)
// -----------------------------------------------------------

function niceStep(wanted) {
  const power = 10 ** Math.floor(Math.log10(Math.max(wanted, 1)));
  return [1, 2, 5, 10].map((times) => times * power).find((step) => step >= wanted);
}







// -----------------------------------------------------------
// pointsOf
// -----------------------------------------------------------
//
// The heights the chain must show: its own height, A's block,
// B's lock time and the height at which the coin is as old as
// B's input asks — those that there are — each kept within
// the heights there are.
//
// Used by:
//   - ChainBar (below)
// -----------------------------------------------------------

function pointsOf(height, mined, time) {
  const aged = time?.wait ? mined + time.wait - 1 : null;
  return [height, mined, time?.lockTime ?? null, aged].filter((point) => point !== null).map((point) => Math.min(Math.max(point, 0), TOP));
}







// -----------------------------------------------------------
// viewOf
// -----------------------------------------------------------
//
// The stretch of the chain to show around some heights: at
// least a few blocks, with room on both sides, from one round
// step of the scale to another — the step itself is where
// the scale's numbers stand.
//
// Used by:
//   - ChainBar (below)
// -----------------------------------------------------------

function viewOf(points) {
  let low = Math.min(...points);
  let high = Math.max(...points);
  if (high - low < SPAN) {
    const more = (SPAN - (high - low)) / 2;
    low -= more;
    high += more;
  }

  const span = high - low;
  const step = niceStep(span / 5);
  const room = span * 0.12;
  return {
    lo: Math.max(0, Math.floor((low - room) / step) * step),
    hi: Math.min(TOP, Math.ceil((high + room) / step) * step),
    step,
  };
}







// -----------------------------------------------------------
// zonesOf
// -----------------------------------------------------------
//
// The coloured stretches of the chain in a view, from the
// first block to the last: before A's block the coin is not
// there; until B's time comes it is too early; from then on
// B is let in or turned down — or that cannot be told while
// something cannot be read. When no height ever lets B in,
// every block from A's on turns it down.
//
// Used by:
//   - ChainBar (below)
// -----------------------------------------------------------

function zonesOf(view, mined, time) {
  const later = time === null || (time.from !== null && time.accepted === null) ? 'unknown'
    : time.from === null || !time.accepted ? 'refused' : 'accepted';
  const from = time?.from ?? mined;

  return [['absent', view.lo, mined - 1], ['early', mined, from - 1], [later, from, view.hi]]
    .map(([zone, first, last]) => ({ zone, first: Math.max(first, view.lo), last: Math.min(last, view.hi) }))
    .filter(({ first, last }) => first <= last);
}







// -----------------------------------------------------------
// HeightField
// -----------------------------------------------------------
//
// A height typed where its handle stood. Enter, or a press
// elsewhere, keeps a whole number and goes back to the
// handle; Escape goes back without it, and so does a number
// that cannot be a height. Until then a number that cannot be
// one is shown in red. The caller is told the height kept, if
// any, and whether a key ended the typing.
//
// Used by:
//   - ChainBar (below)
// -----------------------------------------------------------

function HeightField({ label, value, onDone }) {

  // What is typed so far
  const [text, setText] = useState(String(value));

  // The key that ended the typing, if one did
  const ended = useRef(null);

  const read = readWhole(text, TOP);

  return (
    <input
      autoFocus
      aria-label={label}
      aria-invalid={read.problem !== null}
      value={text}
      inputMode="numeric"
      maxLength={9}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => onDone(ended.current === 'Escape' || read.problem ? null : read.value, ended.current !== null)}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        ended.current = event.key;
        event.currentTarget.blur();
      }}
      className={`w-24 rounded-full border-2 bg-white px-2 py-0.5 text-center text-sm font-bold tabular-nums shadow-md focus:outline-none ${read.problem ? 'border-red-600 text-red-700' : 'border-[var(--color-primary)] text-slate-900'}`}
    />
  );
}







// -----------------------------------------------------------
// ChainBar (default export)
// -----------------------------------------------------------
//
// The chain in a slim card: one line with its name, what
// time says at its height and a legend of the colours; the
// flags over the chain — a line for their words only when B
// has a time lock; the chain with A's block on it; and the
// chain's height hanging under it, among the numbers of the
// scale. A's block and the coin's age in words are told
// when the pointer rests on A.
//
// A press on the chain — not on a handle — moves the chain's
// height there and goes on dragging it. A press on a handle
// that does not move it opens the field for its number;
// Enter does too, from the keyboard. The arrow keys move a
// handle one block, Page Up and Page Down a stretch, Home and
// End to the ends of the view. A handle says how it is used
// while the pointer rests on it, and stops saying it once it
// moves.
//
// Nothing is shown while either height cannot be read — the
// page itself never makes one that cannot.
//
// Used by:
//   - Page.jsx — above the transactions
// -----------------------------------------------------------

export default function ChainBar({ model, change }) {
  const height = model.height.value;
  const mined = model.mined.value;
  const { time } = model;

  const bar = useRef(null);
  const handles = useRef({});

  // The height being dragged: which one, where the pointer
  // went down, whether it has moved yet, the number of the
  // gesture — one change to take back — and the height it
  // was last set to
  const drag = useRef(null);
  const gestures = useRef(0);

  // Whether the last press on a handle ended a drag rather
  // than asked for the field
  const slid = useRef(false);

  // The handle to give the keyboard back to once typing ends
  const refocus = useRef(null);

  // Whether a height is being dragged, which height is being
  // typed, and which handle says how it is used
  const [dragging, setDragging] = useState(false);
  const [typing, setTyping] = useState(null);
  const [hint, setHint] = useState(null);

  // The stretch on show, with B's lock times it was fitted to
  const points = height === null || mined === null ? [] : pointsOf(height, mined, time);
  const basis = `${time?.lockTime ?? ''}:${time?.wait ?? ''}`;
  const [kept, setKept] = useState(() => (points.length > 0 ? { ...viewOf(points), basis } : null));
  const fits = kept !== null && kept.basis === basis && points.every((point) => point >= kept.lo && point <= kept.hi);
  if (points.length > 0 && !fits && !dragging) setKept({ ...viewOf(points), basis });

  useEffect(() => {
    if (typing !== null || refocus.current === null) return;
    handles.current[refocus.current]?.focus();
    refocus.current = null;
  }, [typing]);

  if (height === null || mined === null || kept === null) return null;
  const view = kept;


  // Where a height stands on the chain, in percent: the left
  // edge of its block, and its middle
  const blocks = view.hi - view.lo + 1;
  const edge = (at) => ((at - view.lo) / blocks) * 100;
  const middle = (at) => ((at - view.lo + 0.5) / blocks) * 100;
  const inView = (at) => at !== null && at >= view.lo && at <= view.hi;

  const zones = zonesOf(view, mined, time);
  const zoneAt = (at) => zones.find(({ first, last }) => at >= first && at <= last)?.zone ?? 'absent';
  const tipZone = ZONES[zoneAt(height)];
  const lockTime = time?.lockTime ?? null;
  const aged = time?.wait ? mined + time.wait - 1 : null;


  // The height a pointer stands over, snapped to a height
  // where something changes when it is near one: for the
  // chain's height, A's block and where a lock time ends; for
  // A's block, the chain's height and the block from which
  // the coin is old enough by now
  const heightAt = (clientX, which) => {
    const rect = bar.current.getBoundingClientRect();
    const share = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
    const at = Math.min(view.hi, Math.max(view.lo, view.lo + Math.floor(share * blocks)));

    const targets = which === 'height' ? [mined, lockTime, aged, time?.from ?? null] : [height, time?.wait ? height - time.wait + 1 : null];
    const near = targets.filter(inView).sort((one, other) => Math.abs(one - at) - Math.abs(other - at))[0];
    return near !== undefined && Math.abs(near - at) * (rect.width / blocks) <= SNAP ? near : at;
  };

  const set = (which, at, gesture) => change({ type: which, text: String(at), gesture });


  // Dragging: a press on a handle, or on the chain itself —
  // which takes the chain's height there at once
  const grab = (which) => (event) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    slid.current = false;
    drag.current = { which, x: event.clientX, moved: false, gesture: ++gestures.current, at: which === 'height' ? height : mined };
  };

  const grabChain = (event) => {
    if (event.button !== 0) return;
    event.preventDefault(); // or the press takes the keyboard from the handle given it below
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const gesture = ++gestures.current;
    const at = heightAt(event.clientX, 'height');
    drag.current = { which: 'height', x: event.clientX, moved: true, gesture, at };
    setDragging(true);
    setHint(null);
    if (at !== height) set('height', at, gesture);
    handles.current.height?.focus();
  };

  const slide = (event) => {
    const held = drag.current;
    if (!held) return;
    if (!held.moved) {
      if (Math.abs(event.clientX - held.x) < GRIP) return;
      held.moved = true;
      setDragging(true);
      setHint(null);
    }
    const at = heightAt(event.clientX, held.which);
    if (at === held.at) return;
    held.at = at;
    set(held.which, at, held.gesture);
  };

  const release = () => {
    const held = drag.current;
    drag.current = null;
    if (!held?.moved) return;
    slid.current = true;
    setDragging(false);

    // A drag that ended at either end scrolls the chain on
    if (held.at === view.lo || held.at === view.hi) {
      const moved = held.which === 'height' ? pointsOf(held.at, mined, time) : pointsOf(height, held.at, time);
      setKept({ ...viewOf(moved), basis });
    }
  };

  const dragProps = { onPointerMove: slide, onPointerUp: release, onPointerCancel: release };


  // The keyboard, on a handle
  const keys = (which, at) => (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      setTyping(which);
      return;
    }

    const stretch = Math.max(5, view.step / 5);
    const to = {
      ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1,
      PageDown: at - stretch, PageUp: at + stretch, Home: view.lo, End: view.hi,
    }[event.key];
    if (to === undefined) return;

    event.preventDefault();
    setHint(null);
    const next = Math.min(Math.max(to, 0), TOP);
    if (next !== at) set(which, next);
  };

  const typed = (which) => (at, byKey) => {
    if (at !== null && at !== (which === 'height' ? height : mined)) set(which, at, ++gestures.current);
    if (byKey) refocus.current = which;
    setTyping(null);
  };

  const press = (which) => () => {
    if (slid.current) {
      slid.current = false;
      return;
    }
    setHint(null);
    setTyping(which);
  };


  // What a handle is, to the pointer, the keyboard and a
  // screen reader, and how it says how it is used
  const handleProps = (which, at, label, text) => ({
    ref: (node) => { handles.current[which] = node; },
    role: 'slider',
    tabIndex: 0,
    'aria-label': label,
    'aria-valuemin': 0,
    'aria-valuemax': TOP,
    'aria-valuenow': at,
    'aria-valuetext': text,
    onPointerDown: grab(which),
    onClick: press(which),
    onKeyDown: keys(which, at),
    ...dragProps,
  });

  const hintProps = (which, title, placement) => ({
    title,
    placement,
    arrow: true,
    open: hint === which && !dragging,
    onOpen: (event) => (event.type === 'mouseover' ? setHint(which) : undefined),
    onClose: () => setHint(null),
    disableFocusListener: true,
    disableTouchListener: true,
  });

  // A handle's place, kept far enough from the ends for the
  // handle to fit
  const placed = (at, room) => ({ left: `clamp(${room}, ${middle(at)}%, calc(100% - ${room}))` });


  // The flags over the chain — B's lock time, and the end of
  // the coin's age — the second a line higher when they
  // crowd. The line for their words is there whenever B has
  // a time lock, so the chain does not jump while one drifts
  // out of view
  const flags = [
    inView(lockTime) && { key: 'lockTime', at: lockTime, word: `nLockTime ${lockTime}`, about: `Transakcijos B nLockTime — ${lockTime}: ji gali patekti tik į blokus po ${lockTime}.` },
    inView(aged) && { key: 'aged', at: aged, word: `nSequence ${time.wait}`, about: `Įvesties nSequence — ${time.wait}: ${sequenceMeaning(time.wait)}, skaičiuojant nuo transakcijos A bloko.` },
  ].filter(Boolean);
  const raised = flags.length === 2 && Math.abs(middle(flags[0].at) - middle(flags[1].at)) < CROWDED;
  const lines = lockTime === null && aged === null ? 0 : raised ? 2 : 1;
  const centre = lines * LANE.words + LANE.half;
  const under = centre + LANE.under;

  const ticks = [];
  for (let at = Math.ceil(view.lo / view.step) * view.step; at <= view.hi; at += view.step) ticks.push(at);

  const shown = [...new Set(zones.map(({ zone }) => zone))];

  return (
    <section aria-label={`${model.chain.name} grandinė`} className="card-surface flex select-none flex-col gap-1.5 px-4 py-2.5 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-sm font-bold text-slate-900">{model.chain.name} grandinė</h2>
        <p className="text-sm font-semibold" style={{ color: tipZone.ink }}>{timeText(time, height, mined)}</p>
        <ul aria-label="Grandinės spalvos" className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
          {shown.map((zone) => (
            <li key={zone} className="flex items-center gap-1">
              <span aria-hidden="true" className="inline-block h-2 w-3.5 rounded-sm" style={{ background: ZONES[zone].fill }} />
              {ZONES[zone].name}
            </li>
          ))}
        </ul>
      </div>

      <div className="relative" style={{ height: under + LANE.pill }}>

        {/* The flags, standing down to the chain */}
        {flags.map((flag, index) => {
          const top = raised && index === 0 ? 0 : (lines - 1) * LANE.words;
          const right = middle(flag.at) > 70;
          return (
            <div key={flag.key} className="pointer-events-none absolute w-0" style={{ left: `${middle(flag.at)}%`, top, height: centre + 6 - top }}>
              <span aria-hidden="true" className="absolute inset-y-0 left-0 w-px -translate-x-1/2 bg-slate-700" />
              <Tooltip title={flag.about} arrow placement="top">
                <span className={`pointer-events-auto absolute top-0 cursor-default whitespace-nowrap rounded bg-slate-700 px-1.5 py-px text-[11px] font-bold leading-[14px] text-white ${right ? 'right-0 rounded-br-none' : 'left-0 rounded-bl-none'}`}>
                  {flag.word}
                </span>
              </Tooltip>
            </div>
          );
        })}

        {/* The coin's age, a span from A's block */}
        {aged !== null && aged > mined && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute h-1.5 rounded-t-sm border-x-2 border-t-2 border-dashed border-slate-500"
            style={{ left: `${middle(Math.max(mined, view.lo))}%`, width: `${middle(Math.min(aged, view.hi)) - middle(Math.max(mined, view.lo))}%`, top: centre - 13 }}
          />
        )}

        {/* The chain */}
        <div
          ref={bar}
          data-testid="chain"
          onPointerDown={grabChain}
          {...dragProps}
          className="absolute inset-x-0 h-6 cursor-pointer touch-none"
          style={{ top: centre - 12 }}
        >
          <div className="absolute inset-x-0 top-1.5 h-3 overflow-hidden rounded bg-slate-200 shadow-inner">
            {zones.map(({ zone, first, last }) => (
              <span key={zone} className="absolute inset-y-0" style={{ left: `${edge(first)}%`, width: `${edge(last + 1) - edge(first)}%`, background: ZONES[zone].fill }} />
            ))}
            {blocks <= COUNTED && Array.from({ length: blocks - 1 }, (_, index) => (
              <span key={index} className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white" style={{ left: `${edge(view.lo + index + 1)}%` }} />
            ))}
            <span className="absolute inset-y-0 right-0 bg-white/70" style={{ left: `${Math.min(edge(height + 1), 100)}%` }} />
          </div>
        </div>

        {/* The scale, beside the chain's height */}
        {ticks.map((at, index) => {
          const first = index === 0;
          const last = index === ticks.length - 1;
          return (
            <span
              key={at}
              aria-hidden="true"
              className={`pointer-events-none absolute whitespace-nowrap text-[10px] tabular-nums leading-4 text-slate-400 ${first ? '' : last ? '-translate-x-full' : `-translate-x-1/2 ${index % 2 === 1 ? 'hidden sm:inline' : ''}`}`}
              style={{ left: `${first ? 0 : last ? 100 : middle(at)}%`, top: under + 3 }}
            >
              {at}
            </span>
          );
        })}

        {/* The chain's height: a line down from the chain */}
        <span aria-hidden="true" className="pointer-events-none absolute w-0.5 -translate-x-1/2 rounded-full" style={{ left: `${middle(height)}%`, top: centre - 9, height: under - centre + 11, background: tipZone.ink }} />

        {/* A's block, on the chain */}
        {typing === 'mined' ? (
          <div className="absolute z-10 -translate-x-1/2 -translate-y-1/2" style={{ ...placed(mined, '3rem'), top: centre }}>
            <HeightField label="Transakcijos A blokas" value={mined} onDone={typed('mined')} />
          </div>
        ) : (
          <Tooltip {...hintProps('mined', `Transakcijos A blokas ${mined} — ${ageText(height - mined + 1)}. Tempk, arba spausk ir įrašyk.`, 'top')}>
            <div
              {...handleProps('mined', mined, 'Transakcijos A blokas', `${mined}: ${ageText(height - mined + 1)}`)}
              className="absolute z-10 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-full border-2 border-white bg-slate-800 text-xs font-extrabold text-white shadow-md outline-offset-2 hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] active:cursor-grabbing"
              style={{ ...placed(mined, '0.75rem'), top: centre }}
            >
              A
            </div>
          </Tooltip>
        )}

        {/* The chain's height, under the chain */}
        {typing === 'height' ? (
          <div className="absolute z-10 -translate-x-1/2" style={{ ...placed(height, '3rem'), top: under }}>
            <HeightField label="Grandinės aukštis" value={height} onDone={typed('height')} />
          </div>
        ) : (
          <Tooltip {...hintProps('height', 'Grandinės aukštis — tempk, arba spausk ir įrašyk', 'bottom')}>
            <div
              {...handleProps('height', height, 'Grandinės aukštis', String(height))}
              data-zone={zoneAt(height)}
              className="absolute z-10 flex -translate-x-1/2 cursor-grab touch-none items-center gap-1 rounded-full border-2 bg-white py-px pl-1 pr-2 text-xs font-bold leading-4 tabular-nums text-slate-900 shadow outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] active:cursor-grabbing"
              style={{ ...placed(height, '2.75rem'), top: under, borderColor: tipZone.ink }}
            >
              <ViewInArIcon aria-hidden="true" sx={{ fontSize: 14, color: tipZone.ink }} />
              {height}
            </div>
          </Tooltip>
        )}
      </div>
    </section>
  );
}
