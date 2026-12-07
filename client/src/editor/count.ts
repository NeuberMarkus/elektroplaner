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
