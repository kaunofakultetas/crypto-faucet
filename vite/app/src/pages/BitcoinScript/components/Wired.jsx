// -----------------------------------------------------------
//  [*] BitcoinScript — Wired
//
//  A box that draws wires between the things inside it. A
//  thing a wire may start or end at carries a data-wire
//  attribute with its name; a wire names its two ends. Where
//  the ends are is measured in the browser — when the box is
//  drawn, whenever it changes size, and once the page's fonts
//  are in — so the things are laid out by ordinary CSS and
//  the wires follow them at any width.
//
//  A wire leaves the edge of its start that faces its end —
//  the top or the bottom — and comes into the facing edge of
//  the end in a smooth S, with an arrowhead there: in the
//  block diagram the wires point the way one hash goes into
//  the next. Lit wires are drawn in the page's colour and over
//  the others; a dashed wire is a link this row does not take.
//  A wire may carry a short label just after its start. The
//  wires lie over the things — they only ever cross an edge's
//  padding — and never take a pointer.
//
//  Split into (root component last):
//
//    TONES    — the colour and width of each kind of wire
//    LABEL_AT — how far along a wire its label sits, in px
//    rectOf   — where a named thing lies inside the box
//    pathOf   — the curve of one wire, and its label's place
//    Wired    — the box and its wires (default export)
// -----------------------------------------------------------

import { useId, useLayoutEffect, useRef, useState } from 'react';


// How each kind of wire is drawn: the way from the row to the
// header, the links of the tree around it, and links that are
// there but out of the way
const TONES = {
  lit: { stroke: 'var(--color-primary)', width: 2.5 },
  plain: { stroke: '#94a3b8', width: 1.25 },
  faint: { stroke: '#cbd5e1', width: 1.25 },
};

// How far from its start a wire's label is put, in px
const LABEL_AT = 16;







// -----------------------------------------------------------
// rectOf
// -----------------------------------------------------------
//
// Where the thing of a name lies inside the box, its edges in
// px from the box's top left corner — or nothing, when no
// such thing is in the box or it takes up no room (it is
// hidden, or there is no layout, as in tests).
//
// Used by:
//   - Wired (below)
// -----------------------------------------------------------

function rectOf(box, origin, name) {
  const rect = box.querySelector(`[data-wire="${name}"]`)?.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) return null;

  return { left: rect.left - origin.left, right: rect.right - origin.left, top: rect.top - origin.top, bottom: rect.bottom - origin.top };
}







// -----------------------------------------------------------
// pathOf
// -----------------------------------------------------------
//
// The curve of one wire: from the middle of its start's edge
// that faces the end to the middle of the end's facing edge,
// leaving and arriving upright. A wire that is to run
// straight into a wide end — `align` set to "to" — leaves its
// start right above or below the end's middle instead, as far
// as the start reaches. Also the spot its label goes to: a
// little way along from the start.
//
// Used by:
//   - Wired (below)
// -----------------------------------------------------------

function pathOf(wire, from, to) {
  const down = to.top >= from.bottom - 1;
  const x2 = (to.left + to.right) / 2;
  const x1 = wire.align === 'to' ? Math.min(Math.max(x2, from.left), from.right) : (from.left + from.right) / 2;
  const y1 = down ? from.bottom : from.top;
  const y2 = down ? to.top : to.bottom;
  const bend = (y2 - y1) / 2;

  return {
    d: `M ${x1} ${y1} C ${x1} ${y1 + bend} ${x2} ${y2 - bend} ${x2} ${y2}`,
    spot: { x: x1, y: y1 + Math.sign(y2 - y1) * LABEL_AT },
  };
}







// -----------------------------------------------------------
// Wired (default export)
// -----------------------------------------------------------
//
// The box: its children as they are, and over them the wires
// — each with a start (`from`), an end (`to`), a `tone` from
// TONES, and optionally `dashed`, `align` and a `label`. A
// wire whose ends are not both in sight is left out. The
// measuring keeps its last drawing when nothing moved, so a
// redraw of the page around it costs one look.
//
// Used by:
//   - components/BlockDiagram.jsx — the block, its two trees
//     and the coinbase between them
// -----------------------------------------------------------

export default function Wired({ wires, className = '', style, children }) {

  // The box, and the drawing measured in it last: its size and
  // every wire's curve
  const box = useRef(null);
  const [drawing, setDrawing] = useState({ width: 0, height: 0, paths: [] });
  const marker = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  useLayoutEffect(() => {
    const node = box.current;
    let gone = false;

    const measure = () => {
      if (gone) return;
      const origin = node.getBoundingClientRect();
      const paths = wires.flatMap((wire, index) => {
        const [from, to] = [rectOf(node, origin, wire.from), rectOf(node, origin, wire.to)];
        return from && to ? [{ ...wire, index, ...pathOf(wire, from, to) }] : [];
      });

      const next = { width: origin.width, height: origin.height, paths };
      setDrawing((last) => (JSON.stringify(last) === JSON.stringify(next) ? last : next));
    };

    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(node);
    document.fonts?.ready.then(measure);

    return () => {
      gone = true;
      observer?.disconnect();
    };
  }, [wires]);


  // The lit wires last, so they lie over the others
  const ordered = [...drawing.paths].sort((one, other) => Number(one.tone === 'lit') - Number(other.tone === 'lit'));

  return (
    <div ref={box} className={`relative ${className}`} style={style}>
      {children}
      <svg aria-hidden="true" className="pointer-events-none absolute left-0 top-0 z-20 overflow-visible" width={drawing.width} height={drawing.height}>
        <defs>
          {Object.entries(TONES).map(([tone, { stroke }]) => (
            <marker key={tone} id={`${marker}-${tone}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse">
              <path d="M 0 0.5 L 7.5 4 L 0 7.5 z" fill={stroke} />
            </marker>
          ))}
        </defs>
        {ordered.map((path) => (
          <path
            key={path.index}
            d={path.d}
            fill="none"
            stroke={TONES[path.tone].stroke}
            strokeWidth={TONES[path.tone].width}
            strokeDasharray={path.dashed ? '5 4' : undefined}
            strokeLinecap="round"
            markerEnd={`url(#${marker}-${path.tone})`}
          />
        ))}
      </svg>
      {drawing.paths.filter((path) => path.label).map((path) => (
        <span
          key={path.index}
          aria-hidden="true"
          className={`pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded px-1.5 py-px text-[11px] leading-4 ${path.tone === 'lit' ? 'bg-[var(--color-primary)] font-semibold text-white' : 'border border-slate-200 bg-white text-slate-600'}`}
          style={{ left: path.spot.x, top: path.spot.y }}
        >
          {path.label}
        </span>
      ))}
    </div>
  );
}
