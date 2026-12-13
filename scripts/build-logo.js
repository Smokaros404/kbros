// Development tool: draws the 2D "KBROS" wordmark (header) and the K favicon
// in the style of the original Kbros logo.
//
//   npm run build:wordmark
//
// Reads  assets-src/LuckiestGuy-Regular.ttf (Apache-2.0, see assets-src/)
// Writes public/img/wordmark.svg, public/favicon.svg
//
// The outputs are committed, so this only needs to run when the lettering
// changes. It needs the dev dependencies (opentype.js, clipper-lib).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import ClipperLib from 'clipper-lib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const font = opentype.parse(
  fs.readFileSync(path.join(root, 'assets-src/LuckiestGuy-Regular.ttf')).buffer
);

// Clipper works on integers: 1 unit = 1/SCALE of an em.
const SCALE = 10000;

// Letter layout, in em. The K is bigger and sits lower, the other letters
// bounce a little, like the hand-drawn logo.
const LETTERS = [
  { ch: 'K', size: 1.38, rot: -5, dy: -0.2, gap: 0 },
  { ch: 'B', size: 1.0, rot: 4, dy: 0.06, gap: -0.09 },
  { ch: 'R', size: 1.0, rot: -3, dy: 0.0, gap: -0.04 },
  { ch: 'O', size: 1.0, rot: 3, dy: 0.04, gap: -0.04 },
  { ch: 'S', size: 1.0, rot: -6, dy: -0.02, gap: -0.04 }
];

const INNER_OUTLINE = 0.07; // black outline around each letter (em)
const OUTER_OUTLINE = 0.17; // white sticker edge around the whole word (em)

/* ---------- glyph outlines -> polygons ---------- */

function flatten(commands) {
  const polys = [];
  let cur = null;
  let x = 0, y = 0;
  const push = (px, py) => cur.push([px, py]);
  for (const c of commands) {
    if (c.type === 'M') {
      if (cur && cur.length > 2) polys.push(cur);
      cur = [];
      x = c.x; y = c.y; push(x, y);
    } else if (c.type === 'L') {
      x = c.x; y = c.y; push(x, y);
    } else if (c.type === 'Q') {
      const n = 10;
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t;
        push(u * u * x + 2 * u * t * c.x1 + t * t * c.x, u * u * y + 2 * u * t * c.y1 + t * t * c.y);
      }
      x = c.x; y = c.y;
    } else if (c.type === 'C') {
      const n = 14;
      for (let i = 1; i <= n; i++) {
        const t = i / n, u = 1 - t;
        push(
          u * u * u * x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
          u * u * u * y + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y
        );
      }
      x = c.x; y = c.y;
    } else if (c.type === 'Z') {
      if (cur && cur.length > 2) polys.push(cur);
      cur = null;
    }
  }
  if (cur && cur.length > 2) polys.push(cur);
  return polys;
}

function toClipper(polys) {
  return polys.map((p) => p.map(([px, py]) => ({ X: Math.round(px * SCALE), Y: Math.round(py * SCALE) })));
}

function union(paths) {
  const c = new ClipperLib.Clipper();
  c.AddPaths(paths, ClipperLib.PolyType.ptSubject, true);
  const out = new ClipperLib.Paths();
  c.Execute(ClipperLib.ClipType.ctUnion, out, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return out;
}

function offset(paths, delta) {
  const co = new ClipperLib.ClipperOffset(2, 0.002 * SCALE);
  co.AddPaths(paths, ClipperLib.JoinType.jtRound, ClipperLib.EndType.etClosedPolygon);
  const out = new ClipperLib.Paths();
  co.Execute(out, delta * SCALE);
  return union(out);
}

// Paths -> [{ outer: [[x,y]...], holes: [[[x,y]...]] }] using a PolyTree.
function toShapes(paths) {
  const c = new ClipperLib.Clipper();
  c.AddPaths(ClipperLib.Clipper.CleanPolygons(paths, 0.0004 * SCALE), ClipperLib.PolyType.ptSubject, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(ClipperLib.ClipType.ctUnion, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  const shapes = [];
  const pts = (contour) => contour.map((p) => [round(p.X / SCALE), round(p.Y / SCALE)]);
  const walk = (node) => {
    for (const child of node.Childs()) {
      if (!child.IsHole()) {
        shapes.push({ outer: pts(child.Contour()), holes: child.Childs().map((h) => pts(h.Contour())) });
        for (const h of child.Childs()) walk(h); // islands inside holes
      }
    }
  };
  walk(tree);
  return shapes;
}

const round = (n) => Math.round(n * 1000) / 1000;

/* ---------- lay out the letters ---------- */

const upem = font.unitsPerEm;
let penX = 0;
const letters = LETTERS.map((spec) => {
  const glyph = font.charToGlyph(spec.ch);
  // getPath uses a y-down coordinate system; flip so y points up.
  const cmds = glyph.getPath(0, 0, 1).commands.map((c) => {
    const f = { ...c };
    for (const k of ['y', 'y1', 'y2']) if (k in f) f[k] = -f[k];
    return f;
  });
  const bb = glyph.getBoundingBox();
  const w = ((bb.x2 - bb.x1) / upem) * spec.size;
  const h = ((bb.y2 - bb.y1) / upem) * spec.size;
  const cx = ((bb.x1 + bb.x2) / 2 / upem);
  const cy = ((bb.y1 + bb.y2) / 2 / upem);

  penX += spec.gap;
  const ox = penX + w / 2;
  const oy = spec.dy + h / 2;
  penX += w;

  const a = (spec.rot * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  const polys = flatten(cmds).map((poly) => poly.map(([px, py]) => {
    const lx = (px - cx) * spec.size;
    const ly = (py - cy) * spec.size;
    return [ox + lx * cos - ly * sin, oy + lx * sin + ly * cos];
  }));
  return { ch: spec.ch, paths: union(toClipper(polys)) };
});

// Centre the whole word on the origin.
const all = letters.flatMap((l) => l.paths.flat());
const minX = Math.min(...all.map((p) => p.X)), maxX = Math.max(...all.map((p) => p.X));
const minY = Math.min(...all.map((p) => p.Y)), maxY = Math.max(...all.map((p) => p.Y));
const mx = Math.round((minX + maxX) / 2), my = Math.round((minY + maxY) / 2);
for (const l of letters) for (const p of l.paths) for (const pt of p) { pt.X -= mx; pt.Y -= my; }

const output = {
  font: 'Luckiest Guy (Apache-2.0)',
  letters: letters.map((l) => ({
    ch: l.ch,
    shapes: toShapes(l.paths),
    outline: toShapes(offset(l.paths, INNER_OUTLINE))
  })),
  sticker: toShapes(offset(letters.flatMap((l) => l.paths), OUTER_OUTLINE)),
  bounds: {
    width: round((maxX - minX) / SCALE + OUTER_OUTLINE * 2),
    height: round((maxY - minY) / SCALE + OUTER_OUTLINE * 2)
  }
};


/* ---------- 2D SVG wordmark and favicon ---------- */

const svgPath = (shapes) => shapes.map((s) =>
  [s.outer, ...s.holes].map((ring) =>
    'M' + ring.map(([x, y]) => `${x} ${round(-y)}`).join('L') + 'Z'
  ).join('')
).join('');

const W = output.bounds.width, H = output.bounds.height;
const pad = 0.02;
const vb = `${round(-W / 2 - pad)} ${round(-H / 2 - pad)} ${round(W + pad * 2)} ${round(H + pad * 2)}`;

const gradients = `
  <linearGradient id="gk" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffd23a"/><stop offset=".55" stop-color="#ff7a1a"/><stop offset="1" stop-color="#e3261b"/>
  </linearGradient>
  <linearGradient id="gb" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff6cc"/><stop offset=".45" stop-color="#ffd23a"/><stop offset="1" stop-color="#ff9a1f"/>
  </linearGradient>`;

const wordmark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="Kbros">
<defs>${gradients}
</defs>
<path fill="#fff8ec" d="${svgPath(output.sticker)}"/>
${output.letters.map((l, i) => `<path fill="#111" d="${svgPath(l.outline)}"/>
<path fill="url(#${i === 0 ? 'gk' : 'gb'})" d="${svgPath(l.shapes)}"/>`).reverse().join('\n')}
</svg>
`;
fs.writeFileSync(path.join(root, 'public/img/wordmark.svg'), wordmark);

// Favicon: the K alone, upright, on a dark rounded square.
{
  const glyph = font.charToGlyph('K');
  const cmds = glyph.getPath(0, 0, 1).commands.map((c) => {
    const f = { ...c };
    for (const k of ['y', 'y1', 'y2']) if (k in f) f[k] = -f[k];
    return f;
  });
  const bb = glyph.getBoundingBox();
  const cx = (bb.x1 + bb.x2) / 2 / upem, cy = (bb.y1 + bb.y2) / 2 / upem;
  const size = 0.62 / ((bb.y2 - bb.y1) / upem); // K is 62% of the icon height
  const polys = flatten(cmds).map((poly) => poly.map(([px, py]) => [(px - cx) * size, (py - cy) * size]));
  const k = union(toClipper(polys));
  const kShapes = toShapes(k);
  const kOutline = toShapes(offset(k, 0.045));
  const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.5 -0.5 1 1">
<defs>${gradients}
</defs>
<rect x="-0.5" y="-0.5" width="1" height="1" rx="0.22" fill="#0b0b0b"/>
<path fill="#fff8ec" d="${svgPath(toShapes(offset(k, 0.075)))}"/>
<path fill="#111" d="${svgPath(kOutline)}"/>
<path fill="url(#gk)" d="${svgPath(kShapes)}"/>
</svg>
`;
  fs.writeFileSync(path.join(root, 'public/favicon.svg'), icon);
}

const count = (shapes) => shapes.reduce((n, s) => n + s.outer.length + s.holes.reduce((m, h) => m + h.length, 0), 0);
console.log('letters:', output.letters.map((l) => `${l.ch}(${count(l.shapes)}+${count(l.outline)})`).join(' '));
console.log('sticker points:', count(output.sticker), 'bounds:', output.bounds);
