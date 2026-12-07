// Rahmen (1- bis 5-fach) um Betriebsmittel und Symbol-Ausdehnung: Geometrie für Editor und PDF-Export
import type { DeviceItem, FrameItem, Item } from '../types';
import { HALO_R, SYMBOL_BASE, getSymbol, symbolBox, type Box } from '../symbols';

export const isFrame = (it: Item): it is FrameItem => it.kind === 'frame';

/** Rastermaß: Durchmesser eines Symbols (Markierungskreis) bei Symbolgröße 100 % */
export const devicePitch = (symbolScale: number) => 2 * HALO_R * SYMBOL_BASE * (symbolScale || 1);

/** Abstand zwischen zwei Symbolen, die untereinander/nebeneinander einrasten (in Symboleinheiten) */
export const STACK_GAP = 3.75;

export type { Box };
export { symbolBox };
/** Ausdehnung eines gesetzten Betriebsmittels in pt, relativ zu seinem Mittelpunkt (mit Drehung und Größe) */
export function deviceRelBox(d: Pick<DeviceItem, 'symbolId' | 'rotation' | 'scale'>, symbolScale: number): Box {
  const b = symbolBox(getSymbol(d.symbolId));
  const s = SYMBOL_BASE * (d.scale || 1) * (symbolScale || 1);
  const a = ((d.rotation || 0) * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const [px, py] of [[b.x1, b.y1], [b.x2, b.y1], [b.x2, b.y2], [b.x1, b.y2]]) {
    const x = (px * co - py * si) * s, y = (px * si + py * co) * s;
    x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y);
  }
  return { x1, y1, x2, y2 };
}
/** Spalt beim Einrasten in pt */
export const stackGap = (symbolScale: number) => STACK_GAP * SYMBOL_BASE * (symbolScale || 1);

/**
 * Ein Platz im Rahmen (Symboleinheiten): passt zu dicht untereinander gesetzten Symbolen
 * (Schalter über Steckdose ≈ 29 Einheiten Mittenabstand).
 */
export const FRAME_SLOT = 29;
/** Rahmenbreite quer (Symboleinheiten) */
const FRAME_ACROSS = 33;
const slotSize = (symbolScale: number, f?: Pick<FrameItem, 'scale'>) => FRAME_SLOT * SYMBOL_BASE * (symbolScale || 1) * (f?.scale || 1);

/** Betriebsmittel eines Rahmens (die es noch gibt) */
export function frameMembers(f: FrameItem, items: Item[]): DeviceItem[] {
  const set = new Set(f.ids);
  return items.filter((i): i is DeviceItem => i.kind === 'device' && set.has(i.id));
}

/** Rahmen-Rechteck (Mitte, Breite, Höhe in pt, Schrägstellung rot in Grad): „fach“ Plätze hintereinander, eckig und eng */
export function frameGeom(f: FrameItem, _items: Item[] | null, symbolScale: number) {
  const S = slotSize(symbolScale, f);
  const n = Math.max(1, f.fach || 1);
  // quer etwas breiter als ein Platz, damit z. B. der Schalthebel nicht am Rahmen klebt
  const along = n * S, across = S * (FRAME_ACROSS / FRAME_SLOT);
  return { x: f.x, y: f.y, w: f.orient === 'h' ? along : across, h: f.orient === 'h' ? across : along, r: 0, slot: S, rot: f.rotation || 0 };
}

/** Richtung „längs“ des Rahmens (Einheitsvektor, mit Schrägstellung) */
function frameAxis(f: Pick<FrameItem, 'orient' | 'rotation'>) {
  const a = (((f.orient === 'h' ? 0 : 90) + (f.rotation || 0)) * Math.PI) / 180;
  return { x: Math.cos(a), y: Math.sin(a) };
}
/** Punkt in Rahmen-Koordinaten (ohne Schrägstellung, Mitte = 0/0) */
function frameLocal(f: FrameItem, x: number, y: number) {
  const a = (-(f.rotation || 0) * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
  const dx = x - f.x, dy = y - f.y;
  return { x: dx * co - dy * si, y: dx * si + dy * co };
}
/** Ecken des Rahmens im Plan (pt) */
export function frameCorners(f: FrameItem, symbolScale: number): { x: number; y: number }[] {
  const g = frameGeom(f, null, symbolScale);
  const a = (g.rot * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
    const px = (sx * g.w) / 2, py = (sy * g.h) / 2;
    return { x: g.x + px * co - py * si, y: g.y + px * si + py * co };
  });
}

/** Betriebsmittel im Rahmen werden etwas kleiner gezeichnet, damit sie nicht am Rahmen anliegen */
export const FRAME_INNER = 0.8;
/** Mindestabstand zum Rahmen (Symboleinheiten) */
const FRAME_PAD = 3;

/**
 * Verkleinerung je Betriebsmittel im Rahmen (id → Faktor < 1).
 * Mindestens FRAME_INNER, große Symbole so weit, dass sie mit etwas Luft in ihren Platz passen.
 */
export function frameShrink(items: Item[], symbolScale: number): Map<string, number> {
  const out = new Map<string, number>();
  if (!items.some(isFrame)) return out;
  const k = SYMBOL_BASE * (symbolScale || 1);
  for (const f of items) {
    if (!isFrame(f) || f.meta?.review === 'deleted') continue;
    // freier Platz je Betriebsmittel (pt): längs = ein Platz, quer = Rahmenbreite
    const fk = k * (f.scale || 1);
    const along = (FRAME_SLOT - 2 * FRAME_PAD) * fk, across = (FRAME_ACROSS - 2 * FRAME_PAD) * fk;
    const W = f.orient === 'h' ? along : across, H = f.orient === 'h' ? across : along;
    for (const d of frameMembers(f, items)) {
      const b = deviceRelBox({ ...d, rotation: (d.rotation || 0) - (f.rotation || 0) }, symbolScale);
      const fit = Math.min(W / Math.max(1e-6, b.x2 - b.x1), H / Math.max(1e-6, b.y2 - b.y1));
      out.set(d.id, Math.max(0.5, Math.min(FRAME_INNER, fit)));
    }
  }
  return out;
}

/** Mittelpunkte der Plätze (oben→unten bzw. links→rechts) */
export function frameSlots(f: FrameItem, symbolScale: number): { x: number; y: number }[] {
  const S = slotSize(symbolScale, f);
  const n = Math.max(1, f.fach || 1);
  const ax = frameAxis(f);
  return Array.from({ length: n }, (_, i) => {
    const o = (i - (n - 1) / 2) * S;
    return { x: f.x + o * ax.x, y: f.y + o * ax.y };
  });
}

/** liegt der Punkt im Rahmen? */
export function inFrame(f: FrameItem, x: number, y: number, symbolScale: number, margin = 0) {
  const g = frameGeom(f, null, symbolScale);
  const p = frameLocal(f, x, y);
  return Math.abs(p.x) <= g.w / 2 + margin && Math.abs(p.y) <= g.h / 2 + margin;
}

/** Mitglieder der Rahmen nachführen: alle Betriebsmittel, deren Mittelpunkt im Rahmen liegt (gleiche Liste, wenn sich nichts ändert) */
export function syncFrames(items: Item[], symbolScale = 1): Item[] {
  if (!items.some(isFrame)) return items;
  const devs = items.filter((i): i is DeviceItem => i.kind === 'device' && i.meta?.review !== 'deleted');
  let changed = false;
  const out = items.map((it) => {
    if (!isFrame(it)) return it;
    const ids = devs.filter((d) => inFrame(it, d.x, d.y, symbolScale, -0.01)).map((d) => d.id);
    if (ids.length === it.ids.length && ids.every((x, i) => x === it.ids[i])) return it;
    changed = true;
    return { ...it, ids };
  });
  return changed ? out : items;
}

/**
 * Rahmen neu ordnen (Fachzahl/Ausrichtung geändert): der erste Platz bleibt, wo er ist,
 * die Betriebsmittel rücken der Reihe nach auf die Plätze.
 */
export function relayoutFrame(items: Item[], frameId: string, fach: number, orient: 'h' | 'v', symbolScale: number): Item[] {
  const f = items.find((i): i is FrameItem => i.id === frameId && isFrame(i));
  if (!f) return items;
  const first = frameSlots(f, symbolScale)[0];
  const S = slotSize(symbolScale, f);
  const n = Math.max(1, Math.min(5, fach));
  const off = ((n - 1) / 2) * S;
  const ax = frameAxis({ orient, rotation: f.rotation });
  const nf: FrameItem = { ...f, fach: n, orient, x: first.x + off * ax.x, y: first.y + off * ax.y };
  const oldAx = frameAxis(f);
  const members = frameMembers(f, items).sort((a, b) => (a.x - b.x) * oldAx.x + (a.y - b.y) * oldAx.y);
  const slots = frameSlots(nf, symbolScale);
  const pos = new Map(members.map((d, i) => [d.id, slots[Math.min(i, slots.length - 1)]]));
  return items.map((i) => (i.id === frameId ? nf : pos.has(i.id) ? { ...i, ...pos.get(i.id)! } as Item : i));
}

/** Rahmen als SVG-Pfad (abgerundetes Rechteck, Mitte 0/0) */
export function roundRectPath(w: number, h: number, r: number) {
  const a = w / 2, b = h / 2;
  if (r <= 0) return `M ${-a} ${-b} L ${a} ${-b} L ${a} ${b} L ${-a} ${b} Z`;
  return `M ${-a + r} ${-b} L ${a - r} ${-b} A ${r} ${r} 0 0 1 ${a} ${-b + r} L ${a} ${b - r} A ${r} ${r} 0 0 1 ${a - r} ${b} `
    + `L ${-a + r} ${b} A ${r} ${r} 0 0 1 ${-a} ${b - r} L ${-a} ${-b + r} A ${r} ${r} 0 0 1 ${-a + r} ${-b} Z`;
}
