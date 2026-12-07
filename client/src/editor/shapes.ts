// Umzeichnen: Hilfsfunktionen für Wände, Linien, Formen, Freihand und Abdeckungen
import type { Item, ShapeItem, ShapeType } from '../types';

export const isShape = (it: Item): it is ShapeItem => it.kind === 'shape';

export const SHAPE_LABELS: Record<ShapeType, string> = {
  wall: 'Wand', line: 'Linie', rect: 'Rechteck', ellipse: 'Kreis / Ellipse', free: 'Freihand', cover: 'Abdeckung (weiß)', coverfree: 'Abdeckung (freihand)', coverround: 'Abdeckung (rund)', dim: 'Bemaßung',
};

/**
 * Kreisbogen durch drei Punkte (Anfang a, Bogenpunkt m, Ende b) als Linienzug – ohne den Anfangspunkt.
 * Liegen die Punkte (fast) auf einer Linie, kommt nur b zurück.
 */
export function arcThrough(ax: number, ay: number, mx: number, my: number, bx: number, by: number): number[] {
  const d = 2 * (ax * (my - by) + mx * (by - ay) + bx * (ay - my));
  if (Math.abs(d) < 1e-6) return [bx, by];
  const a2 = ax * ax + ay * ay, m2 = mx * mx + my * my, b2 = bx * bx + by * by;
  const cx = (a2 * (my - by) + m2 * (by - ay) + b2 * (ay - my)) / d;
  const cy = (a2 * (bx - mx) + m2 * (ax - bx) + b2 * (mx - ax)) / d;
  const r = Math.hypot(ax - cx, ay - cy);
  const t0 = Math.atan2(ay - cy, ax - cx), tm = Math.atan2(my - cy, mx - cx), t1 = Math.atan2(by - cy, bx - cx);
  const norm = (t: number) => ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  // Richtung so wählen, dass der Bogenpunkt dazwischen liegt
  let span = norm(t1 - t0);
  if (norm(tm - t0) > span) span -= 2 * Math.PI;
  const n = Math.max(6, Math.ceil(Math.abs(span) / ((6 * Math.PI) / 180)));
  const out: number[] = [];
  for (let i = 1; i <= n; i++) { const t = t0 + (span * i) / n; out.push(cx + r * Math.cos(t), cy + r * Math.sin(t)); }
  out[out.length - 2] = bx; out[out.length - 1] = by;
  return out;
}

export type LenUnit = 'm' | 'cm' | 'mm';
export const UNIT_FACTOR: Record<LenUnit, number> = { m: 1, cm: 100, mm: 1000 };
/** Meter als Text in der gewählten Einheit (m: 2 Nachkommastellen, cm: 1, mm: 0) */
export function fmtUnit(m: number, unit: LenUnit = 'm') {
  const v = m * UNIT_FACTOR[unit];
  const dec = unit === 'm' ? 2 : unit === 'cm' ? 1 : 0;
  return `${v.toLocaleString('de-DE', { minimumFractionDigits: unit === 'cm' ? 0 : dec, maximumFractionDigits: dec })} ${unit}`;
}
/** Länge (pt) als Text: mit Maßstab in der gewählten Einheit, sonst mm auf dem Papier */
export function fmtLenPt(pt: number, scale: number, unit: LenUnit = 'm') {
  if (scale) return fmtUnit(pt * (25.4 / 72 / 1000) * scale, unit);
  return `${Math.round((pt * 25.4) / 72)} mm`;
}

/**
 * Bemaßung: Schrägstriche an den Punkten und Maßzahl je Abschnitt (bei mehreren Abschnitten zusätzlich die Summe).
 * Alles in Shape-Koordinaten. rot = Drehung der Schrift in Grad (immer lesbar).
 */
export function dimGeometry(p: number[], scale: number, fs: number, unit: LenUnit = 'm') {
  const n = p.length / 2;
  const t = fs * 0.6;
  const ticks: number[][] = [];
  const labels: { x: number; y: number; rot: number; text: string; bold?: boolean }[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const j = i < n - 1 ? i : i - 1; // Richtung des Abschnitts an diesem Punkt
    const a = Math.atan2(p[2 * j + 3] - p[2 * j + 1], p[2 * j + 2] - p[2 * j]) + Math.PI / 4;
    const x = p[2 * i], y = p[2 * i + 1];
    ticks.push([x - Math.cos(a) * t, y - Math.sin(a) * t, x + Math.cos(a) * t, y + Math.sin(a) * t]);
  }
  for (let i = 0; i + 1 < n; i++) {
    const x1 = p[2 * i], y1 = p[2 * i + 1], x2 = p[2 * i + 2], y2 = p[2 * i + 3];
    const len = Math.hypot(x2 - x1, y2 - y1);
    total += len;
    let rot = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
    if (rot > 90) rot -= 180; else if (rot <= -90) rot += 180;
    labels.push({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, rot, text: fmtLenPt(len, scale, unit) });
  }
  if (n > 2) {
    const x = p[2 * n - 2], y = p[2 * n - 1];
    labels.push({ x, y: y + fs * 2, rot: 0, text: `gesamt ${fmtLenPt(total, scale, unit)}`, bold: true });
  }
  return { ticks, labels, total };
}

/** Wand-Arten nach üblicher Farbgebung im Umbauplan */
export const WALL_PRESETS = [
  { key: 'neu', label: 'Neu', color: '#d32f2f' },
  { key: 'abbruch', label: 'Abbruch', color: '#f2b705' },
  { key: 'bestand', label: 'Bestand', color: '#555555' },
];
export const WALL_THICK_CM = [11.5, 17.5, 24, 30, 36.5];

/** Shapes, deren Form durch zwei gegenüberliegende Ecken bestimmt ist */
export const isCover = (s: ShapeType) => s === 'cover' || s === 'coverfree' || s === 'coverround';
export const isBoxShape = (s: ShapeType) => s === 'rect' || s === 'ellipse' || s === 'cover' || s === 'coverround';
/** rund (Ellipse in einem Rechteck) */
export const isRoundBox = (s: ShapeType) => s === 'ellipse' || s === 'coverround';

export function absShapePoints(s: ShapeItem): number[] {
  return s.points.map((v, i) => v + (i % 2 ? s.y : s.x));
}

/**
 * Form um ihre Mitte drehen (deg im Uhrzeigersinn).
 * Rechteck/Ellipse (immer achsparallel gespeichert) werden dabei zu einem geschlossenen Linienzug
 * mit gleicher Farbe, Strichstärke und Füllung – danach lassen sich die Ecken wie gewohnt ziehen.
 * Abdeckungen werden zur freien Abdeckung (weiße Fläche).
 */
export function rotateShape(s: ShapeItem, deg: number, pivot?: { x: number; y: number }): ShapeItem {
  if (!(((deg % 360) + 360) % 360)) return s;
  let pts = absShapePoints(s);
  let shape = s.shape, closed = s.closed;
  if (isBoxShape(s.shape)) {
    const [x1, y1, x2, y2] = pts;
    if (isRoundBox(s.shape)) {
      const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, rx = Math.abs(x2 - x1) / 2, ry = Math.abs(y2 - y1) / 2;
      pts = [];
      for (let i = 0; i < 72; i++) { const a = (i / 72) * 2 * Math.PI; pts.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a)); }
    } else pts = [x1, y1, x2, y1, x2, y2, x1, y2];
    shape = isCover(s.shape) ? 'coverfree' : 'line';
    closed = true;
  }
  // Mitte = Mitte der Ausdehnung
  let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
  for (let i = 0; i < pts.length; i += 2) { ax = Math.min(ax, pts[i]); bx = Math.max(bx, pts[i]); ay = Math.min(ay, pts[i + 1]); by = Math.max(by, pts[i + 1]); }
  const cx = pivot ? pivot.x : (ax + bx) / 2, cy = pivot ? pivot.y : (ay + by) / 2;
  const r = (deg * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
  const abs: number[] = [];
  for (let i = 0; i < pts.length; i += 2) {
    const dx = pts[i] - cx, dy = pts[i + 1] - cy;
    abs.push(cx + dx * co - dy * si, cy + dx * si + dy * co);
  }
  // Ursprung = oben links (wichtig, wenn um einen fremden Punkt gedreht wird)
  const g = makeShapeGeometry(abs);
  return { ...s, shape, closed, x: g.x, y: g.y, points: g.points.map((v) => Math.round(v * 1000) / 1000) };
}

/** Hauptrichtung einer Zeichnung in Grad (längstes Stück; Rechteck/Kreis = 0) – zum Einrasten auf waagerecht/senkrecht */
export function shapeMainAngle(s: ShapeItem): number {
  if (isBoxShape(s.shape)) return 0;
  const p = s.points, n = p.length / 2;
  let best = -1, ang = 0;
  for (let i = 0; i < n; i++) {
    const j = i + 1 < n ? i + 1 : s.closed ? 0 : -1;
    if (j < 0) break;
    const dx = p[2 * j] - p[2 * i], dy = p[2 * j + 1] - p[2 * i + 1], l = dx * dx + dy * dy;
    if (l > best) { best = l; ang = (Math.atan2(dy, dx) * 180) / Math.PI; }
  }
  return ang;
}

/** Strecke a–b schneidet/berührt das Rechteck (mit Toleranz tol)? */
function segTouchesBox(ax: number, ay: number, bx: number, by: number, x1: number, y1: number, x2: number, y2: number) {
  // Liang-Barsky
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  const p = [-dx, dx, -dy, dy], q = [ax - x1, x2 - ax, ay - y1, y2 - ay];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return false; continue; }
    const r = q[i] / p[i];
    if (p[i] < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
    else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return true;
}
export function pointInPoly(px: number, py: number, p: number[]) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Berührt der Auswahlrahmen die Form? Es reicht ein kleines Stück der Linie;
 * bei gefüllten Flächen/Abdeckungen auch ein Rahmen ganz innerhalb der Fläche.
 */
/** Umriss einer Form als Punktliste im Plan (Rechteck/Ellipse ausgeschrieben) */
function shapeOutline(s: ShapeItem): { p: number[]; closed: boolean } {
  let p = absShapePoints(s);
  let closed = s.closed;
  if (isBoxShape(s.shape)) {
    const [a, b, c, d] = p;
    if (isRoundBox(s.shape)) {
      const cx = (a + c) / 2, cy = (b + d) / 2, rx = Math.abs(c - a) / 2, ry = Math.abs(d - b) / 2;
      p = [];
      for (let i = 0; i < 48; i++) { const t = (i / 48) * 2 * Math.PI; p.push(cx + rx * Math.cos(t), cy + ry * Math.sin(t)); }
    } else p = [a, b, c, b, c, d, a, d];
    closed = true;
  }
  return { p, closed: !!closed };
}

// ---- Auswahl mit Linie oder Lasso
const ptSegDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
/** Abstand zweier Strecken (0 = sie schneiden sich) */
function segSegDist(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number) {
  const d1 = cross(cx, cy, dx, dy, ax, ay), d2 = cross(cx, cy, dx, dy, bx, by);
  const d3 = cross(ax, ay, bx, by, cx, cy), d4 = cross(ax, ay, bx, by, dx, dy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(ptSegDist(ax, ay, cx, cy, dx, dy), ptSegDist(bx, by, cx, cy, dx, dy), ptSegDist(cx, cy, ax, ay, bx, by), ptSegDist(dx, dy, ax, ay, bx, by));
}
/**
 * Berührt ein Linienzug p den Auswahl-Pfad? Linie: die gezogene Linie kreuzt/berührt ihn.
 * Lasso: ein Punkt liegt in der Schlinge oder die Schlinge kreuzt ihn.
 * filled: geschlossene Fläche zählt auch, wenn der Pfad ganz darin liegt.
 */
export function polyTouchesPath(p: number[], closed: boolean, filled: boolean, path: number[], lasso: boolean, tol = 0) {
  const n = p.length / 2, m = path.length / 2;
  if (!n || m < 2) return false;
  const edges: number[][] = [];
  for (let j = 0; j + 1 < m; j++) edges.push([path[2 * j], path[2 * j + 1], path[2 * j + 2], path[2 * j + 3]]);
  if (lasso && m > 2) edges.push([path[2 * m - 2], path[2 * m - 1], path[0], path[1]]);
  const nearPath = (ax: number, ay: number, bx: number, by: number) => edges.some((e) => segSegDist(ax, ay, bx, by, e[0], e[1], e[2], e[3]) <= tol);
  if (lasso && m > 2) for (let i = 0; i < n; i++) if (pointInPoly(p[2 * i], p[2 * i + 1], path)) return true;
  if (n === 1) return nearPath(p[0], p[1], p[0], p[1]);
  for (let i = 0; i + 1 < n; i++) if (nearPath(p[2 * i], p[2 * i + 1], p[2 * i + 2], p[2 * i + 3])) return true;
  if (closed && n > 2) {
    if (nearPath(p[2 * n - 2], p[2 * n - 1], p[0], p[1])) return true;
    if (filled && pointInPoly(path[0], path[1], p)) return true;
  }
  return false;
}
/** Berührt die Auswahl-Linie bzw. das Lasso die Form? */
export function shapeTouchesPath(s: ShapeItem, path: number[], lasso: boolean) {
  const { p, closed } = shapeOutline(s);
  return polyTouchesPath(p, closed, !!s.fill || isCover(s.shape), path, lasso, Math.max(1, (s.width || 1) / 2));
}

export function shapeTouchesBox(s: ShapeItem, box: { x: number; y: number; width: number; height: number }) {
  const tol = Math.max(1, (s.width || 1) / 2);
  const x1 = box.x - tol, y1 = box.y - tol, x2 = box.x + box.width + tol, y2 = box.y + box.height + tol;
  const { p, closed } = shapeOutline(s);
  const n = p.length / 2;
  if (n === 1) return p[0] >= x1 && p[0] <= x2 && p[1] >= y1 && p[1] <= y2;
  for (let i = 0; i + 1 < n; i++) if (segTouchesBox(p[2 * i], p[2 * i + 1], p[2 * i + 2], p[2 * i + 3], x1, y1, x2, y2)) return true;
  if (closed && n > 2) {
    if (segTouchesBox(p[2 * n - 2], p[2 * n - 1], p[0], p[1], x1, y1, x2, y2)) return true;
    // Rahmen liegt ganz in einer gefüllten Fläche
    if ((s.fill || isCover(s.shape)) && pointInPoly(box.x + box.width / 2, box.y + box.height / 2, p)) return true;
  }
  return false;
}

/** Gesamtlänge eines Linienzugs (in pt) */
export function polylineLength(p: number[], closed = false) {
  let l = 0;
  const n = p.length / 2;
  for (let i = 0; i + 1 < n; i++) l += Math.hypot(p[2 * i + 2] - p[2 * i], p[2 * i + 3] - p[2 * i + 1]);
  if (closed && n > 2) l += Math.hypot(p[0] - p[2 * n - 2], p[1] - p[2 * n - 1]);
  return l;
}

/** Punkt (px,py) auf Strecke a–b projizieren */
export function projectOnSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  const x = ax + t * dx, y = ay + t * dy;
  return { x, y, d: Math.hypot(px - x, py - y) };
}

/** Freihand-Linie vereinfachen (Ramer-Douglas-Peucker) */
export function simplify(p: number[], tol: number): number[] {
  const n = p.length / 2;
  if (n <= 2) return p;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let best = -1, bd = tol;
    for (let i = a + 1; i < b; i++) {
      const d = projectOnSegment(p[2 * i], p[2 * i + 1], p[2 * a], p[2 * a + 1], p[2 * b], p[2 * b + 1]).d;
      if (d > bd) { bd = d; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[2 * i], p[2 * i + 1]);
  return out;
}

/** Absolute Punkte → Shape mit Ursprung oben links */
export function makeShapeGeometry(abs: number[]) {
  let minX = Infinity, minY = Infinity;
  for (let i = 0; i < abs.length; i += 2) { minX = Math.min(minX, abs[i]); minY = Math.min(minY, abs[i + 1]); }
  return { x: minX, y: minY, points: abs.map((v, i) => v - (i % 2 ? minY : minX)) };
}
