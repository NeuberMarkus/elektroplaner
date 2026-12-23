// Eigene Farben je Symbol: Linienfarbe (außen) und Füllfarbe (innen).
// Die meisten Symbole bestehen nur aus Strichen – welche Fläche „innen“ ist, wird hier aus der Zeichnung ermittelt.
import { STROKE, primsBox, type SymbolDef, type SymbolPrim } from './symbols';
import { splitPathD } from './symbolEdit';

/** Flächen kleiner als das (Quadrat-Einheiten) sind nur Zwickel zwischen Strichen */
const MIN_AREA = 3;

/** Umrisse der gesetzten Bildpunkte als Pfad (Löcher laufen andersherum) */
function trace(on: Uint8Array, w: number, h: number, toX: (px: number) => number, toY: (py: number) => number): string {
  // Kanten so, dass die Fläche immer rechts liegt; Schlüssel = Startpunkt
  const next = new Map<number, number[]>();
  const W = w + 1;
  const edge = (x1: number, y1: number, x2: number, y2: number) => {
    const k = y1 * W + x1, v = y2 * W + x2, l = next.get(k);
    if (l) l.push(v); else next.set(k, [v]);
  };
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && on[y * w + x] === 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!on[y * w + x]) continue;
    if (!at(x, y - 1)) edge(x, y, x + 1, y);
    if (!at(x + 1, y)) edge(x + 1, y, x + 1, y + 1);
    if (!at(x, y + 1)) edge(x + 1, y + 1, x, y + 1);
    if (!at(x - 1, y)) edge(x, y + 1, x, y);
  }
  let d = '';
  for (const start of next.keys()) {
    while (next.get(start)?.length) {
      const pts: [number, number][] = [];
      let k = start;
      do { pts.push([k % W, Math.floor(k / W)]); k = next.get(k)!.pop()!; } while (k !== start && next.get(k)?.length);
      const s = simplify(pts);
      if (s.length > 2) d += `${d ? ' ' : ''}M ${s.map(([x, y]) => `${toX(x).toFixed(2)} ${toY(y).toFixed(2)}`).join(' L ')} Z`;
    }
  }
  return d;
}
/** Treppenstufen der Bildpunkte glätten (Douglas-Peucker, Toleranz etwa ein Bildpunkt) */
function simplify(pts: [number, number][]): [number, number][] {
  const keep = new Uint8Array(pts.length);
  const mid = Math.floor(pts.length / 2);
  keep[0] = keep[mid] = 1;
  const run = (a: number, b: number) => {
    const stack: [number, number][] = [[a, b]];
    while (stack.length) {
      const [i, j] = stack.pop()!;
      const [x1, y1] = pts[i], [x2, y2] = pts[j % pts.length], len = Math.hypot(x2 - x1, y2 - y1) || 1;
      let best = 1, at = -1;
      for (let n = i + 1; n < j; n++) {
        const dist = Math.abs((x2 - x1) * (pts[n][1] - y1) - (y2 - y1) * (pts[n][0] - x1)) / len;
        if (dist > best) { best = dist; at = n; }
      }
      if (at > 0) { keep[at] = 1; stack.push([i, at], [at, j]); }
    }
  };
  run(0, mid); run(mid, pts.length);
  return pts.filter((_, i) => keep[i]);
}

/** von Strichen umschlossene Fläche als Pfad ('' = nichts Nennenswertes umschlossen); bereits ausgefüllte Teile zählen nicht dazu */
function enclosed(prims: SymbolPrim[]): string {
  const paths = prims.filter((p): p is { d: string; fill?: string } => 'd' in p);
  if (!paths.length) return '';
  const b = primsBox(paths), m = STROKE + 1;
  const bw = b.x2 - b.x1 + 2 * m, bh = b.y2 - b.y1 + 2 * m;
  const k = Math.min(8, 640 / Math.max(bw, bh)); // Bildpunkte je Symboleinheit
  const w = Math.ceil(bw * k), h = Math.ceil(bh * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.setTransform(k, 0, 0, k, (m - b.x1) * k, (m - b.y1) * k);
  g.lineWidth = STROKE; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const p of paths) g.stroke(new Path2D(p.d));
  const lines = g.getImageData(0, 0, w, h).data;
  for (const p of paths) if (p.fill === 'color') g.fill(new Path2D(p.d));
  const px = g.getImageData(0, 0, w, h).data;
  let solidPx = 0, innerPx = 0;
  // 0 = frei, 1 = Strich, 2 = außen, ab 3 = umschlossene Flächen
  const map = new Uint16Array(w * h);
  for (let i = 0; i < map.length; i++) { map[i] = px[i * 4 + 3] > 100 ? 1 : 0; if (map[i] && lines[i * 4 + 3] <= 100) solidPx++; }
  const flood = (start: number, id: number) => {
    const st = [start]; let n = 0;
    map[start] = id;
    while (st.length) {
      const i = st.pop()!, x = i % w; n++;
      if (x > 0 && !map[i - 1]) { map[i - 1] = id; st.push(i - 1); }
      if (x < w - 1 && !map[i + 1]) { map[i + 1] = id; st.push(i + 1); }
      if (i >= w && !map[i - w]) { map[i - w] = id; st.push(i - w); }
      if (i < w * (h - 1) && !map[i + w]) { map[i + w] = id; st.push(i + w); }
    }
    return n;
  };
  flood(0, 2);
  const inner = new Uint8Array(w * h);
  let id = 3, any = false;
  for (let i = 0; i < map.length; i++) {
    if (map[i]) continue;
    const n = flood(i, id);
    if (n >= MIN_AREA * k * k) { any = true; innerPx += n; for (let j = i; j < map.length; j++) if (map[j] === id) inner[j] = 1; }
    if (id < 65000) id++;
  }
  // besteht das Symbol vor allem aus einer ausgefüllten Form (z. B. Mastleuchte), ist die das „Innen“
  if (!any || solidPx > 3 * innerPx) return '';
  // bis unter die Strichmitte ausdehnen, damit zwischen Fläche und Strich nichts durchscheint (nie nach außen)
  const r = Math.max(1, Math.round((STROKE / 2) * 0.8 * k));
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0, last = -1e9; x < w + r; x++) {
    if (x < w && inner[y * w + x]) last = x;
    const t = x - r; // Fenster t-r … t+r
    if (t >= 0 && last >= t - r) tmp[y * w + t] = 1;
  }
  for (let x = 0; x < w; x++) for (let y = 0, last = -1e9; y < h + r; y++) {
    if (y < h && tmp[y * w + x]) last = y;
    const t = y - r;
    if (t >= 0 && last >= t - r && map[t * w + x] !== 2) out[t * w + x] = 1;
  }
  return trace(out, w, h, (x) => x / k + b.x1 - m, (y) => y / k + b.y1 - m);
}

/** offene Formen (z. B. die Schale einer Steckdose): Bögen und Züge werden für die Füllung gerade geschlossen */
function openShapes(prims: SymbolPrim[]): string {
  // Stücke, die aneinander anschließen, gehören zusammen – im Zeichen-Fenster ist ein Bogen in einzelne Striche zerlegt
  const chains: string[][] = [];
  let end = '';
  for (const p of prims) {
    if (!('d' in p) || p.fill) continue;
    for (const s of splitPathD(p.d).flat()) {
      const t = s.split(' ');
      if (`${t[1]} ${t[2]}` === end) chains[chains.length - 1].push(s); else chains.push([s]);
      end = t.slice(-2).join(' ');
    }
  }
  return chains.filter((c) => c.length > 2 || c.some((s) => / [ACQ] /.test(s)))
    .map((c) => `${c[0]} ${c.slice(1).map((s) => s.replace(/^M \S+ \S+ /, '')).join(' ')} Z`).join(' ');
}

interface Inside { area: string; /** ausgefüllte Teile (Gruppenfarbe) bekommen die Innenfarbe, weil es sonst keine Fläche gibt */ solid: boolean }
const cache = new WeakMap<SymbolPrim[], Inside>();
function insideOf(prims: SymbolPrim[]): Inside {
  let c = cache.get(prims);
  if (!c) {
    const light = prims.some((p) => 'd' in p && p.fill && p.fill !== 'color');
    const solid = prims.some((p) => 'd' in p && p.fill === 'color');
    let area = '';
    try { area = enclosed(prims); } catch { /* ungültiger Pfad */ }
    if (!area && !light && !solid) area = openShapes(prims);
    c = { area, solid: solid && !area && !light };
    cache.set(prims, c);
  }
  return c;
}
/** Hat das Symbol eine Fläche, die sich einfärben lässt? */
export const canFill = (prims: SymbolPrim[]) => { const i = insideOf(prims); return !!i.area || i.solid || prims.some((p) => 'd' in p && !!p.fill); };

/** Zeichnung, wie sie gemalt wird: mit eigener Füllfarbe liegt die Innenfläche als erstes darunter */
const drawCache = new WeakMap<SymbolDef, SymbolPrim[]>();
export function drawPrims(sym: SymbolDef): SymbolPrim[] {
  if (!sym.fill) return sym.prims;
  let out = drawCache.get(sym);
  if (!out) {
    const { area, solid } = insideOf(sym.prims);
    // helle Flächen → Innenfarbe; ausgefüllte Teile (Pfeilspitzen, Punkte …) bleiben in der Linienfarbe
    const body = sym.prims.map((p) => ('d' in p && p.fill ? { ...p, fill: p.fill === 'color' && !solid ? 'line' : 'color' } : p));
    out = area ? [{ d: area, fill: 'color', area: true }, ...body] : body;
    drawCache.set(sym, out);
  }
  return out;
}
