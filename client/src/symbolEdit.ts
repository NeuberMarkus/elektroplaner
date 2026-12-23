// Symbol-Editor: Zeichnung eines Symbols in einzelne Striche zerlegen und wieder zusammensetzen
import type { SymbolPrim } from './symbols';

const f3 = (v: number) => String(Math.round(v * 1000) / 1000);

/** Ein Pfad (SVG-„d“) → Teilpfade, jeder als Liste absoluter Einzelstücke („M x y L …“, „M x y A …“) */
export function splitPathD(d: string): string[][] {
  const tok = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
  const subs: string[][] = [];
  let seg: string[] = [];
  let i = 0, cmd = '', cx = 0, cy = 0, sx = 0, sy = 0;
  const num = () => Number(tok[i++]);
  const hasNum = () => i < tok.length && !/^[a-zA-Z]$/.test(tok[i]);
  const flush = () => { if (seg.length) subs.push(seg); seg = []; };
  while (i < tok.length) {
    if (/^[a-zA-Z]$/.test(tok[i])) cmd = tok[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C === 'Z') {
      if (Math.hypot(cx - sx, cy - sy) > 1e-9) seg.push(`M ${f3(cx)} ${f3(cy)} L ${f3(sx)} ${f3(sy)}`);
      cx = sx; cy = sy;
      flush();
      if (!hasNum()) continue;
    }
    if (!hasNum()) { i++; continue; }
    if (C === 'M') {
      flush();
      const x = num() + (rel ? cx : 0), y = num() + (rel ? cy : 0);
      cx = sx = x; cy = sy = y;
      cmd = rel ? 'l' : 'L'; // weitere Zahlenpaare = Linien
    } else if (C === 'L' || C === 'T') {
      const x = num() + (rel ? cx : 0), y = num() + (rel ? cy : 0);
      seg.push(`M ${f3(cx)} ${f3(cy)} L ${f3(x)} ${f3(y)}`); cx = x; cy = y;
    } else if (C === 'H') {
      const x = num() + (rel ? cx : 0);
      seg.push(`M ${f3(cx)} ${f3(cy)} L ${f3(x)} ${f3(cy)}`); cx = x;
    } else if (C === 'V') {
      const y = num() + (rel ? cy : 0);
      seg.push(`M ${f3(cx)} ${f3(cy)} L ${f3(cx)} ${f3(y)}`); cy = y;
    } else if (C === 'A') {
      const rx = num(), ry = num(), rot = num(), laf = num(), sf = num();
      const x = num() + (rel ? cx : 0), y = num() + (rel ? cy : 0);
      seg.push(`M ${f3(cx)} ${f3(cy)} A ${f3(rx)} ${f3(ry)} ${f3(rot)} ${laf} ${sf} ${f3(x)} ${f3(y)}`); cx = x; cy = y;
    } else if (C === 'C' || C === 'S') {
      const pts: number[] = [];
      const n = C === 'C' ? 3 : 2;
      for (let k = 0; k < n; k++) { pts.push(num() + (rel ? cx : 0), num() + (rel ? cy : 0)); }
      if (C === 'S') pts.unshift(cx, cy);
      seg.push(`M ${f3(cx)} ${f3(cy)} C ${pts.map(f3).join(' ')}`); cx = pts[4]; cy = pts[5];
    } else if (C === 'Q') {
      const pts = [num() + (rel ? cx : 0), num() + (rel ? cy : 0), num() + (rel ? cx : 0), num() + (rel ? cy : 0)];
      seg.push(`M ${f3(cx)} ${f3(cy)} Q ${pts.map(f3).join(' ')}`); cx = pts[2]; cy = pts[3];
    } else i++;
  }
  flush();
  return subs;
}

/**
 * Zeichnung → einzeln anwählbare Teile:
 * gefüllte Formen und Kreise (nur Bögen) bleiben ganz, Linienzüge werden in einzelne Striche zerlegt.
 */
export function primsToPieces(prims: SymbolPrim[]): SymbolPrim[] {
  const out: SymbolPrim[] = [];
  for (const p of prims) {
    if (!('d' in p) || p.fill) { out.push(p); continue; }
    for (const sub of splitPathD(p.d)) {
      if (sub.length > 1 && sub.every((s) => / A /.test(s))) {
        // Kreis/Bogenzug als ein Teil: Startpunkt + alle Bögen
        out.push({ d: sub[0] + ' ' + sub.slice(1).map((s) => s.replace(/^M \S+ \S+ /, '')).join(' ') });
      } else for (const s of sub) out.push({ d: s });
    }
  }
  return out;
}

/** Teile → kompakte Zeichnung: aufeinanderfolgende ungefüllte Striche zu einem Pfad zusammenfassen */
export function piecesToPrims(pieces: SymbolPrim[]): SymbolPrim[] {
  const out: SymbolPrim[] = [];
  for (const p of pieces) {
    const last = out[out.length - 1];
    if ('d' in p && !p.fill && last && 'd' in last && !last.fill) out[out.length - 1] = { d: `${last.d} ${p.d}` };
    else out.push('d' in p ? { ...p } : p);
  }
  return out;
}

/** gleich gezeichnet? (zum Erkennen „wie geliefert“) */
export const samePrims = (a: SymbolPrim[], b: SymbolPrim[]) =>
  JSON.stringify(piecesToPrims(primsToPieces(a))) === JSON.stringify(piecesToPrims(primsToPieces(b)));

/** Pfad verschieben (absolute Koordinaten werden verschoben, relative bleiben) */
export function translatePathD(d: string, dx: number, dy: number): string {
  const tok = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
  const out: string[] = [];
  let cmd = '', k = 0, first = true;
  // Anzahl Zahlen je Befehl und welche davon x bzw. y sind
  const spec: Record<string, { n: number; x: number[]; y: number[] }> = {
    M: { n: 2, x: [0], y: [1] }, L: { n: 2, x: [0], y: [1] }, T: { n: 2, x: [0], y: [1] },
    H: { n: 1, x: [0], y: [] }, V: { n: 1, x: [], y: [0] },
    A: { n: 7, x: [5], y: [6] }, C: { n: 6, x: [0, 2, 4], y: [1, 3, 5] }, S: { n: 4, x: [0, 2], y: [1, 3] }, Q: { n: 4, x: [0, 2], y: [1, 3] },
  };
  for (const t of tok) {
    if (/^[a-zA-Z]$/.test(t)) { cmd = t; k = 0; out.push(t); continue; }
    let v = Number(t);
    const C = cmd.toUpperCase(), sp = spec[C];
    // relatives „m“ ganz am Anfang wirkt absolut
    const abs = cmd === C || (cmd === 'm' && first && k < 2);
    if (sp && abs) {
      const idx = k % sp.n;
      if (sp.x.includes(idx)) v += dx; else if (sp.y.includes(idx)) v += dy;
    }
    k++;
    if (C === 'M' && k >= 2) first = false;
    out.push(f3(v));
  }
  return out.join(' ');
}

/** ein Teil der Zeichnung verschieben */
export function translatePrim(p: SymbolPrim, dx: number, dy: number): SymbolPrim {
  if ('d' in p) return { ...p, d: translatePathD(p.d, dx, dy) };
  return { ...p, x: p.x + dx, y: p.y + dy } as SymbolPrim;
}

/** Punkt um (0/0) drehen – deg im Uhrzeigersinn (Bildschirm: y nach unten); Vierteldrehungen exakt */
function rotPt(x: number, y: number, deg: number): [number, number] {
  switch (((deg % 360) + 360) % 360) {
    case 0: return [x, y];
    case 90: return [-y, x];
    case 180: return [-x, -y];
    case 270: return [y, -x];
  }
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return [x * c - y * s, x * s + y * c];
}

/** Pfad um (0/0) drehen: alles wird in absolute Befehle (M, L, A, C, Q, Z) umgerechnet */
export function rotatePathD(d: string, deg: number): string {
  const tok = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
  const out: string[] = [];
  let i = 0, cmd = '', cx = 0, cy = 0, sx = 0, sy = 0;
  // letzter Kontrollpunkt (für S/T-Spiegelung)
  let lc: [number, number] | null = null, lq: [number, number] | null = null;
  const num = () => Number(tok[i++]);
  const hasNum = () => i < tok.length && !/^[a-zA-Z]$/.test(tok[i]);
  const P = (x: number, y: number) => rotPt(x, y, deg).map(f3).join(' ');
  while (i < tok.length) {
    if (/^[a-zA-Z]$/.test(tok[i])) cmd = tok[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    if (C === 'Z') { out.push('Z'); cx = sx; cy = sy; lc = lq = null; if (!hasNum()) continue; }
    if (!hasNum()) { i++; continue; }
    const ox = rel ? cx : 0, oy = rel ? cy : 0;
    if (C === 'M') {
      cx = sx = num() + ox; cy = sy = num() + oy;
      out.push(`M ${P(cx, cy)}`); lc = lq = null;
      cmd = rel ? 'l' : 'L';
    } else if (C === 'L' || C === 'H' || C === 'V') {
      if (C !== 'V') cx = num() + (rel ? cx : 0);
      if (C !== 'H') cy = num() + (rel ? cy : 0);
      out.push(`L ${P(cx, cy)}`); lc = lq = null;
    } else if (C === 'A') {
      const rx = num(), ry = num(), rot = num(), laf = num(), sf = num();
      cx = num() + ox; cy = num() + oy;
      // Kreisbogen: Achsdrehung bleibt (bei rx = ry egal; sonst verrechnet sich die Größenberechnung)
      const nrot = Math.abs(rx - ry) < 1e-9 ? rot : (((rot + deg) % 360) + 360) % 360;
      out.push(`A ${f3(rx)} ${f3(ry)} ${f3(nrot)} ${laf} ${sf} ${P(cx, cy)}`); lc = lq = null;
    } else if (C === 'C' || C === 'S') {
      let x1: number, y1: number;
      if (C === 'C') { x1 = num() + ox; y1 = num() + oy; } else { x1 = lc ? 2 * cx - lc[0] : cx; y1 = lc ? 2 * cy - lc[1] : cy; }
      const x2 = num() + ox, y2 = num() + oy;
      cx = num() + ox; cy = num() + oy;
      out.push(`C ${P(x1, y1)} ${P(x2, y2)} ${P(cx, cy)}`); lc = [x2, y2]; lq = null;
    } else if (C === 'Q' || C === 'T') {
      let x1: number, y1: number;
      if (C === 'Q') { x1 = num() + ox; y1 = num() + oy; } else { x1 = lq ? 2 * cx - lq[0] : cx; y1 = lq ? 2 * cy - lq[1] : cy; }
      cx = num() + ox; cy = num() + oy;
      out.push(`Q ${P(x1, y1)} ${P(cx, cy)}`); lq = [x1, y1]; lc = null;
    } else i++;
  }
  return out.join(' ');
}

/** ganze Zeichnung um (0/0) drehen; Texte bleiben lesbar (nur ihre Lage dreht sich) */
export function rotatePrims(prims: SymbolPrim[], deg: number): SymbolPrim[] {
  if (!(((deg % 360) + 360) % 360)) return prims;
  return prims.map((p) => {
    if ('d' in p) return { ...p, d: rotatePathD(p.d, deg) };
    if ('img' in p) {
      // Bildrahmen: neue Ecken (der Bildinhalt selbst wird beim Drehen im Formular gedreht)
      const [ax, ay] = rotPt(p.x, p.y, deg), [bx, by] = rotPt(p.x + p.w, p.y + p.h, deg);
      return { ...p, x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
    }
    const [x, y] = rotPt(p.x, p.y, deg);
    return { ...p, x, y };
  });
}

/**
 * Texte einer um 180° gedrehten Zeichnung wieder lesbar anordnen: Dicht übereinander stehende Texte („D“ über „2“) werden als
 * Block um ihre gemeinsame Mitte gedreht, einzelne bleiben an ihrer Stelle. Zweimal angewendet = wieder wie vorher.
 */
const uprightCache = new WeakMap<SymbolPrim[], SymbolPrim[]>();
export function uprightTexts(prims: SymbolPrim[]): SymbolPrim[] {
  const known = uprightCache.get(prims);
  if (known) return known;
  type T = { text: string; x: number; y: number; size: number };
  const texts = prims.filter((p): p is T => 'text' in p);
  const block = new Map<T, T[]>();
  for (const t of texts) {
    const near = new Set<T[]>();
    for (const o of block.keys()) if (Math.abs(o.x - t.x) < 4 && Math.abs(o.y - t.y) <= 1.3 * Math.max(o.size, t.size)) near.add(block.get(o)!);
    const all = [t, ...[...near].flat()];
    for (const m of all) block.set(m, all);
  }
  const out = prims.map((p) => {
    if (!('text' in p)) return p;
    const b = block.get(p)!;
    if (b.length < 2) return p;
    const xs = b.map((t) => t.x), ys = b.map((t) => t.y);
    return { ...p, x: Math.min(...xs) + Math.max(...xs) - p.x, y: Math.min(...ys) + Math.max(...ys) - p.y };
  });
  uprightCache.set(prims, out);
  return out;
}
/** Steht das Symbol mit dieser Drehung auf dem Kopf? Dann werden seine Texte umgedreht gezeichnet, damit man sie lesen kann. */
export const textsUpsideDown = (deg: number) => { const a = (((deg || 0) % 360) + 360) % 360; return a > 90.01 && a < 269.99; };

/** Kreis als Pfad */
export const circlePath = (cx: number, cy: number, r: number) =>
  `M ${f3(cx - r)} ${f3(cy)} A ${f3(r)} ${f3(r)} 0 1 0 ${f3(cx + r)} ${f3(cy)} A ${f3(r)} ${f3(r)} 0 1 0 ${f3(cx - r)} ${f3(cy)}`;
