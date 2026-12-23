import type { DeviceItem, FrameItem, Item, TradeGroup } from '../types';
import { ARTICLE_INFO, FRAME_MAX, frameSymbolId, getSymbol } from '../symbols';
import { isActive } from '../util';
import { activeRooms, parseScale, roomArea, roomOf, sortRoomsByName } from './rooms';

export interface CountRow {
  key: string;
  symbolId: string;
  name: string;
  category: string;
  groupId: number | null;
  groupName: string;
  /** Anzahl gezeichneter Symbole */
  symbols: number;
  /** Stückzahl (Steckdose 3-fach = 3) */
  qty: number;
  /** aus den Stammdaten (leer bei Bibliothekssymbolen) */
  manufacturer: string;
  articleNo: string;
  price: number | null;
  unit: string;
}

export function groupNameOf(groups: TradeGroup[], id: number | null) {
  if (id == null) return 'ohne Gruppe';
  return groups.find((g) => g.id === id)?.name || 'ohne Gruppe';
}

/** Zählt Betriebsmittel je Symbol + Gruppe (Rahmen als eigene Zeilen „Rahmen n-fach“) */
export function countItems(items: Item[], groups: TradeGroup[], filter?: (it: DeviceItem | FrameItem) => boolean): CountRow[] {
  const map = new Map<string, CountRow>();
  for (const it of items) {
    if ((it.kind !== 'device' && it.kind !== 'frame') || !isActive(it)) continue;
    if (filter && !filter(it)) continue;
    const gid = groups.some((g) => g.id === it.groupId) ? it.groupId : null;
    const symbolId = it.kind === 'frame' ? frameSymbolId(Math.max(1, Math.min(FRAME_MAX, it.fach || 1))) : it.symbolId;
    const key = `${symbolId}|${gid ?? ''}`;
    const sym = getSymbol(symbolId);
    let row = map.get(key);
    if (!row) {
      const art = ARTICLE_INFO[symbolId];
      row = {
        key, symbolId, name: sym.name, category: sym.category, groupId: gid, groupName: groupNameOf(groups, gid), symbols: 0, qty: 0,
        manufacturer: art?.manufacturer || '', articleNo: art?.articleNo || '', price: art?.price ?? null, unit: art?.unit || 'Stk',
      };
      map.set(key, row);
    }
    row.symbols += 1;
    row.qty += it.kind === 'frame' ? 1 : Math.max(1, Number(it.count) || 1);
  }
  return sortRows([...map.values()], groups);
}

export function sortRows(rows: CountRow[], groups: TradeGroup[]) {
  const gOrder = (id: number | null) => { const i = groups.findIndex((g) => g.id === id); return i < 0 ? 9999 : i; };
  return rows.sort((a, b) => gOrder(a.groupId) - gOrder(b.groupId) || a.category.localeCompare(b.category, 'de') || a.name.localeCompare(b.name, 'de'));
}

export interface RoomCount { roomId: string | null; name: string; area: number | null; rows: CountRow[]; qty: number }

/** Zählung je Raum (Raum = Vieleck, in dem der Einfügepunkt des Symbols liegt). Letzter Eintrag: „ohne Raum“ */
export function countByRoom(items: Item[], groups: TradeGroup[], massstab: string): RoomCount[] {
  const rooms = activeRooms(items);
  const scale = parseScale(massstab);
  const byDevice = new Map<string, string | null>();
  for (const it of items) if (it.kind === 'device' || it.kind === 'frame') byDevice.set(it.id, roomOf(it, rooms)?.id ?? null);
  const out: RoomCount[] = sortRoomsByName(rooms.map((r) => r.room)).map((r) => {
    const rows = countItems(items, groups, (d) => byDevice.get(d.id) === r.id);
    return { roomId: r.id, name: r.name || 'Raum', area: roomArea(r, scale), rows, qty: rows.reduce((s, x) => s + x.qty, 0) };
  });
  const rest = countItems(items, groups, (d) => byDevice.get(d.id) == null);
  if (rest.length) out.push({ roomId: null, name: 'ohne Raum', area: null, rows: rest, qty: rest.reduce((s, x) => s + x.qty, 0) });
  return out;
}

// ---------------- Mehrere Pläne (z. B. EG, OG, DG) und Zwischensummen je Art

/** Reihenfolge der Arten in Zählung und Excel, danach alphabetisch */
const ART_ORDER = ['Steckdosen', 'Schalter / Taster', 'Leuchten', 'Sicherheitsbeleuchtung', 'Leuchtenauslässe', 'Anschlüsse', 'Rahmen', 'KNX', 'Netzwerk / TV', 'Sprechanlage', 'Brandmeldeanlage', 'Einbruchmeldeanlage'];
/** Ordner, die für sich schon eine Art sind – hier zählt der Name nicht (ein „Klingeltaster“ ist kein Lichttaster) */
const ART_OF_FOLDER: Record<string, string> = {
  Rahmen: 'Rahmen', KNX: 'KNX', 'Netzwerk / TV': 'Netzwerk / TV', 'Datentechnik / IT': 'Netzwerk / TV',
  Sicherheitsbeleuchtung: 'Sicherheitsbeleuchtung', Sprechanlage: 'Sprechanlage', Türsprechanlage: 'Sprechanlage', Brandmelder: 'Brandmeldeanlage', Brandmeldeanlage: 'Brandmeldeanlage',
  EMA: 'Einbruchmeldeanlage', Einbruchmeldeanlage: 'Einbruchmeldeanlage', Videoanlage: 'Videoanlage', Zutrittskontrolle: 'Zutrittskontrolle',
};

/**
 * Art eines Betriebsmittels für die Zwischensummen. Gleiche Dinge liegen in verschiedenen Ordnern (Neuber, CAD-Legende,
 * Bibliothek, Stammdaten), deshalb entscheidet der Name – der Ordner nur bei den eigenen Gewerken oder wenn der Name nichts hergibt.
 */
export function artOf(name: string, category: string): string {
  const folder = category.replace(/^(CAD|Stammdaten) · /, '').trim();
  if (ART_OF_FOLDER[folder]) return ART_OF_FOLDER[folder];
  const n = name.toLowerCase();
  if (/daten(steck)?dose|netzwerk|wlan|telefon|antenne|\b(tv|sat|edv|rj45)\b/.test(n) && !/würfel/.test(n)) return 'Netzwerk / TV';
  if (/steckdose|schuko|\bcee\b/.test(n) && !/würfel|verteiler/.test(n)) return 'Steckdosen';
  if (/schalter|taster|dimmer|bewegungsmelder|präsenzmelder|automatik/.test(n)) return 'Schalter / Taster';
  if (/leuchtenauslass|lichtauslass/.test(n)) return 'Leuchtenauslässe';
  if (/leuchte|leuchtstoff|strahler|downlight|lichtband|lichtvoute|led-panel|lampe/.test(n)) return 'Leuchten';
  if (/anschluss|elektroherd|\bherd/.test(n)) return 'Anschlüsse';
  return !folder || /^(Elektro Neuber \(CAD\)|Installationen|Beleuchtung|Steckdosen|Schalter \/ Taster|Leuchten|Verteilung \/ Sonstiges|Allgemein)$/.test(folder) ? 'Sonstiges' : folder;
}

export interface PlanCountRow extends CountRow { /** Stück je Plan, gleiche Reihenfolge wie die übergebenen Pläne */ perPlan: number[] }

/** Zählt mehrere Pläne zusammen: eine Zeile je Betriebsmittel, Stückzahl je Plan und Summe */
export function countPlans(itemsPerPlan: Item[][], groups: TradeGroup[]): PlanCountRow[] {
  const all = new Map<string, PlanCountRow>();
  itemsPerPlan.forEach((items, idx) => {
    for (const r of countItems(items, groups)) {
      const cur = all.get(r.key) || { ...r, qty: 0, symbols: 0, perPlan: itemsPerPlan.map(() => 0) };
      cur.qty += r.qty;
      cur.symbols += r.symbols;
      cur.perPlan[idx] += r.qty;
      all.set(r.key, cur);
    }
  });
  return sortRows([...all.values()], groups) as PlanCountRow[];
}

export interface ArtCount { art: string; rows: PlanCountRow[]; symbols: number; qty: number; perPlan: number[] }

/** Zwischensummen je Art (alle Steckdosen, alle Schalter …) mit den zugehörigen Zeilen */
export function countByArt(rows: PlanCountRow[]): ArtCount[] {
  const m = new Map<string, ArtCount>();
  for (const r of rows) {
    const art = artOf(r.name, r.category);
    let a = m.get(art);
    if (!a) { a = { art, rows: [], symbols: 0, qty: 0, perPlan: r.perPlan.map(() => 0) }; m.set(art, a); }
    a.rows.push(r);
    a.symbols += r.symbols;
    a.qty += r.qty;
    r.perPlan.forEach((v, i) => { a!.perPlan[i] += v; });
  }
  const rank = (s: string) => { const i = ART_ORDER.indexOf(s); return s === 'Sonstiges' ? 999 : i < 0 ? 99 : i; };
  return [...m.values()].sort((a, b) => rank(a.art) - rank(b.art) || a.art.localeCompare(b.art, 'de'));
}

/** Summen je Gruppe */
export function totalsByGroup(rows: CountRow[]) {
  const m = new Map<string, { groupName: string; groupId: number | null; qty: number; symbols: number }>();
  for (const r of rows) {
    const k = String(r.groupId);
    const cur = m.get(k) || { groupName: r.groupName, groupId: r.groupId, qty: 0, symbols: 0 };
    cur.qty += r.qty;
    cur.symbols += r.symbols;
    m.set(k, cur);
  }
  return [...m.values()];
}
