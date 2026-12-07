// CSV lesen/schreiben – passend für Excel (deutsch): Semikolon, Dezimalkomma, UTF-8 mit BOM
import type { Article } from './types';
import { LIBRARY_SYMBOLS, SYMBOL_MAP } from './symbols';

/** Datei-Bytes → Text. UTF-8 (mit/ohne BOM); falls das nicht passt: Windows-1252 (ältere Excel-Versionen) */
export function decodeCsv(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** CSV-Text → Zeilen. Trennzeichen (; , Tab) wird erkannt, Anführungszeichen werden beachtet. */
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const counts = [';', ',', '\t'].map((d) => [d, firstLine.split(d).length] as const);
  const delim = counts.sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const esc = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (rows: unknown[][]) => '﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n') + '\r\n';

// ---------------- Stammdaten
export const ARTICLE_COLUMNS = ['ID', 'Name', 'Kategorie', 'Symbol', 'Gruppe', 'Hersteller', 'Artikelnummer', 'Preis', 'Einheit', 'Stück je Symbol', 'Bemerkung'];
const fmtPrice = (p: number | null) => (p == null ? '' : p.toFixed(2).replace('.', ','));

export function articlesToCsv(list: Article[]) {
  return toCsv([
    ARTICLE_COLUMNS,
    ...list.filter((a) => !a.deleted).map((a) => [
      a.id, a.name, a.category, a.image ? '(eigenes Bild)' : a.symbolId, a.groupName, a.manufacturer, a.articleNo,
      fmtPrice(a.price), a.unit, a.countDefault, a.note,
    ]),
  ]);
}

/** Spaltennamen in der CSV (verschiedene Schreibweisen erlaubt) → Feld */
const HEAD: Record<string, string> = {
  id: 'id', nr: 'id',
  name: 'name', bezeichnung: 'name', betriebsmittel: 'name', artikel: 'name', kurztext: 'name',
  kategorie: 'category', warengruppe: 'category',
  symbol: 'symbol', 'symbol-id': 'symbol', symbolid: 'symbol',
  gruppe: 'groupName', gewerk: 'groupName',
  hersteller: 'manufacturer', fabrikat: 'manufacturer',
  artikelnummer: 'articleNo', 'artikel-nr.': 'articleNo', 'artikel-nr': 'articleNo', 'art.-nr.': 'articleNo', artnr: 'articleNo', 'art-nr': 'articleNo',
  preis: 'price', ek: 'price', einzelpreis: 'price', 'preis €': 'price', 'preis (€)': 'price',
  einheit: 'unit', me: 'unit',
  'stück je symbol': 'countDefault', 'stueck je symbol': 'countDefault', anzahl: 'countDefault', fach: 'countDefault',
  bemerkung: 'note', notiz: 'note', langtext: 'note',
};

/** Symbol aus der CSV: Symbol-ID oder Name eines Bibliothekssymbols */
export function resolveSymbol(v: string): string | null {
  const s = v.trim();
  if (!s || s === '(eigenes Bild)') return '';
  if (SYMBOL_MAP[s] && !s.startsWith('art_')) return s;
  const low = s.toLowerCase();
  const hit = LIBRARY_SYMBOLS.find((x) => x.name.toLowerCase() === low);
  return hit ? hit.id : null;
}

export interface ParsedArticles { rows: any[]; warnings: string[]; unknownColumns: string[] }

export function csvToArticles(text: string): ParsedArticles {
  const table = parseCsv(text);
  if (table.length < 2) return { rows: [], warnings: ['Die Datei enthält keine Datenzeilen.'], unknownColumns: [] };
  const head = table[0].map((h) => HEAD[h.trim().toLowerCase()] || '');
  const unknownColumns = table[0].filter((_, i) => !head[i]).map((h) => h.trim()).filter(Boolean);
  if (!head.includes('name')) return { rows: [], warnings: ['Spalte „Name“ fehlt in der ersten Zeile.'], unknownColumns };
  const warnings: string[] = [];
  const rows = table.slice(1).map((cells, i) => {
    const o: any = {};
    head.forEach((k, j) => { if (k) o[k] = (cells[j] ?? '').trim(); });
    if (o.price !== undefined) o.price = o.price.replace(/[€\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
    if (o.countDefault !== undefined) o.countDefault = Number(o.countDefault) || 1;
    if (o.id !== undefined) o.id = Number(o.id) || undefined;
    if (o.symbol !== undefined) {
      const sid = resolveSymbol(o.symbol);
      if (sid === null) warnings.push(`Zeile ${i + 2}: Symbol „${o.symbol}“ unbekannt – wird ohne Symbol übernommen.`);
      else if (sid !== '' || o.symbol.trim() === '') o.symbolId = sid;
      delete o.symbol;
    }
    return o;
  }).filter((o) => o.name);
  return { rows, warnings, unknownColumns };
}
