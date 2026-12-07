// Räume: Geometrie (Fläche, Schwerpunkt, Punkt-im-Raum) und Zuordnung der Betriebsmittel
import type { DeviceItem, Item, RoomItem } from '../types';
import { isActive } from '../util';

export const isRoom = (it: Item): it is RoomItem => it.kind === 'room';

/** Absolute Eckpunkte [x1,y1,…] */
export const absPoints = (r: RoomItem) => r.points.map((v, i) => v + (i % 2 ? r.y : r.x));

/** Fläche in Punkt² (Gaußsche Trapezformel) */
export function polyArea(p: number[]) {
  let a = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1];
  }
  return Math.abs(a) / 2;
}

export function polyPerimeter(p: number[]) {
  let s = 0;
  const n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    s += Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]);
  }
  return s;
}

/** Schwerpunkt (für die Beschriftung); fällt bei sehr schmalen Formen auf den Mittelwert zurück */
export function polyCentroid(p: number[]) {
  const n = p.length / 2;
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const f = p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1];
    a += f;
    cx += (p[2 * i] + p[2 * j]) * f;
    cy += (p[2 * i + 1] + p[2 * j + 1]) * f;
  }
  if (Math.abs(a) < 1e-9) {
    let sx = 0, sy = 0;
    for (let i = 0; i < n; i++) { sx += p[2 * i]; sy += p[2 * i + 1]; }
    return { x: sx / (n || 1), y: sy / (n || 1) };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function pointInPoly(x: number, y: number, p: number[]) {
  let inside = false;
  const n = p.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[2 * i], yi = p[2 * i + 1], xj = p[2 * j], yj = p[2 * j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Maßstab „1:50“ → 50 (0 wenn unbekannt) */
export function parseScale(massstab: string) {
  const m = /1\s*:\s*(\d+(?:[.,]\d+)?)/.exec(massstab || '');
  return m ? Number(m[1].replace(',', '.')) : 0;
}

/** PDF-Punkte → Meter in der Wirklichkeit */
export const ptToM = (scale: number) => (25.4 / 72 / 1000) * scale;

export function roomArea(r: RoomItem, scale: number) {
  if (!scale) return null;
  const k = ptToM(scale);
  return polyArea(r.points) * k * k;
}

export const fmtM2 = (v: number | null) => (v == null ? '' : `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²`);
export const fmtM = (v: number) => `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`;

/** Räume eines Plans (nicht gelöschte), kleinste zuerst – damit gewinnt bei Überschneidung der kleinere Raum */
export function activeRooms(items: Item[]) {
  return items.filter(isRoom).filter((r) => isActive(r) && r.points.length >= 6)
    .map((r) => ({ room: r, abs: absPoints(r), area: polyArea(r.points) }))
    .sort((a, b) => a.area - b.area);
}

/** In welchem Raum liegt das Betriebsmittel? (null = keinem) */
export function roomOf(it: Pick<DeviceItem, 'x' | 'y'>, rooms: ReturnType<typeof activeRooms>): RoomItem | null {
  for (const r of rooms) if (pointInPoly(it.x, it.y, r.abs)) return r.room;
  return null;
}

/** Räume sortiert nach Name (natürliche Sortierung: Raum 2 vor Raum 10) */
export const sortRoomsByName = <T extends { name: string }>(rs: T[]) =>
  [...rs].sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
