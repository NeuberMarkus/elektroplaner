// Symbolbibliothek (angelehnt an DIN EN 60617 / Installationspläne).
// Jedes Symbol ist in einem Raster von -20 … +20 Einheiten gezeichnet, Mittelpunkt (0,0).
// "Oben" (negative y-Richtung) ist die Wand-/Anschlussseite.
import Konva from 'konva';
import { CAD_SYMBOLS } from './symbols-cad';
import { rotatePrims, translatePrim, uprightTexts } from './symbolEdit';
import type { Article } from './types';

export type SymbolPrim =
  /** fill: 'color' = Gruppenfarbe, 'white', oder feste Farbe als '#rrggbb' */
  /** area = nur Fläche ohne Strich (eigene Innenfarbe, siehe symbolFill.ts); fill 'line' = immer Linienfarbe */
  | { d: string; fill?: string; area?: boolean }
  | { text: string; x: number; y: number; size: number }
  /** eigenes Bild (Stammdaten), PNG als data-URL; x/y = linke obere Ecke */
  | { img: string; x: number; y: number; w: number; h: number };

export interface SymbolDef {
  id: string;
  name: string;
  category: string;
  prims: SymbolPrim[];
  defaultCount?: number;
  /** Name der Gruppe, die automatisch vorgeschlagen wird */
  defaultGroup?: string;
  /** eigene Linienfarbe (außen) als '#rrggbb', sonst Farbe der Gruppe */
  line?: string;
  /** eigene Füllfarbe (innen), sonst wie die Gruppe */
  fill?: string;
}

/** 1 Symboleinheit in PDF-Punkten (40 Einheiten ≈ 16 pt ≈ 5,6 mm) */
export const SYMBOL_BASE = 0.4;
export const HALO_R = 22;
export const STROKE = 1.6;
export const LABEL_SIZE = 20;
export const BADGE_SIZE = 18;

const circ = (cx: number, cy: number, r: number) =>
  `M ${cx - r} ${cy} A ${r} ${r} 0 1 0 ${cx + r} ${cy} A ${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;
const rect = (x: number, y: number, w: number, h: number) => `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;
const cross = (r: number) => { const k = r * 0.7071; return `M ${-k} ${-k} L ${k} ${k} M ${k} ${-k} L ${-k} ${k}`; };
const t = (text: string, size = 10, x = 0, y = 0): SymbolPrim => ({ text, x, y, size });

// Bausteine
const socket: SymbolPrim[] = [
  { d: 'M -10 0 A 10 10 0 0 0 10 0' },
  { d: 'M -12 -4 L 12 -4' },
  { d: 'M 0 -4 L 0 -14' },
];
const switchBase: SymbolPrim[] = [{ d: circ(0, 4, 4) }, { d: 'M 2.8 1.2 L 13 -10 L 17 -6' }];
const lamp: SymbolPrim[] = [{ d: circ(0, 0, 10) }, { d: cross(10) }];
const box = (label: string, size = 10): SymbolPrim[] => [{ d: rect(-16, -11, 32, 22), fill: 'white' }, t(label, size)];
const square = (label: string, size = 10): SymbolPrim[] => [{ d: rect(-13, -13, 26, 26), fill: 'white' }, t(label, size)];
const roundL = (label: string, size = 10): SymbolPrim[] => [{ d: circ(0, 0, 13), fill: 'white' }, t(label, size)];

/** Farbe einer Füllung auflösen */
export const fillOf = (fill: string | undefined, color: string, line = color) =>
  fill === 'color' ? color : fill === 'line' ? line : fill === 'white' ? '#ffffff' : fill && /^#[0-9a-f]{6}$/i.test(fill) ? fill : undefined;

// ---------------- Ausdehnung und Mittelpunkt einer Zeichnung
export interface Box { x1: number; y1: number; x2: number; y2: number }
/** Ausdehnung der gezeichneten Teile (Symboleinheiten) */
export function primsBox(prims: SymbolPrim[]): Box {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  const add = (a: number, b: number, c2: number, d: number) => { x1 = Math.min(x1, a); y1 = Math.min(y1, b); x2 = Math.max(x2, c2); y2 = Math.max(y2, d); };
  for (const p of prims) {
    if ('img' in p) add(p.x, p.y, p.x + p.w, p.y + p.h);
    else if ('d' in p) {
      try { const r = new Konva.Path({ data: p.d }).getSelfRect(); if (Number.isFinite(r.x)) add(r.x, r.y, r.x + r.width, r.y + r.height); } catch { /* ungültiger Pfad */ }
    } else {
      const w = p.text.length * p.size * 0.32;
      add(p.x - w, p.y - p.size * 0.45, p.x + w, p.y + p.size * 0.45);
    }
  }
  return Number.isFinite(x1) ? { x1, y1, x2, y2 } : { x1: -12, y1: -12, x2: 12, y2: 12 };
}
/** Ausdehnung eines Symbols – einmal berechnet je Symbol */
const boxCache = new WeakMap<SymbolDef, Box>();
export function symbolBox(sym: SymbolDef): Box {
  let b = boxCache.get(sym);
  if (!b) { b = primsBox(sym.prims); boxCache.set(sym, b); }
  return b;
}
/**
 * Zeichnung mittig auf den Einfügepunkt (0/0) schieben.
 * Viele mitgelieferte Symbole (CAD) hatten ihren Einfügepunkt am Rand → Teile lagen außerhalb von Markierung und Vorschau.
 */
const centerCache = new WeakMap<SymbolPrim[], { prims: SymbolPrim[]; x: number; y: number }>();
export function centerPrims(prims: SymbolPrim[]): { prims: SymbolPrim[]; x: number; y: number } {
  let c = centerCache.get(prims);
  if (c) return c;
  const b = primsBox(prims);
  const x = Math.round(((b.x1 + b.x2) / 2) * 100) / 100, y = Math.round(((b.y1 + b.y2) / 2) * 100) / 100;
  c = Math.abs(x) < 0.25 && Math.abs(y) < 0.25 ? { prims, x: 0, y: 0 } : { prims: prims.map((p) => translatePrim(p, -x, -y)), x, y };
  centerCache.set(prims, c);
  return c;
}
/**
 * Wie weit die Zeichnung je Symbol verschoben wurde (Symboleinheiten).
 * Damit werden Betriebsmittel in älteren Plänen so nachgerückt, dass sie optisch an ihrer Stelle bleiben.
 */
export const SYMBOL_SHIFT: Record<string, { x: number; y: number }> = {};

const NB = 'Elektro Neuber (CAD)';
const YELLOW = '#ffe680';
// Neuber-Steckdose: Wandseite oben (Querstrich), Schale zeigt vom der Wand weg
const nbSocket: SymbolPrim[] = [
  { d: 'M -7 -14 L 7 -14' },
  { d: 'M 0 -14 L 0 3' },
  { d: 'M -9 12 A 9 9 0 0 1 9 12' },
  { d: 'M -12 12 L -9 12 M 9 12 L 12 12' },
];

const BASE_SYMBOLS: SymbolDef[] = [
  // ---------------- Elektro Neuber – nach der Legende der eigenen AutoCAD-Pläne
  { id: 'nb_schuko', name: 'Schuko-Steckdose', category: NB, prims: nbSocket, defaultGroup: 'Elektro' },
  { id: 'nb_schuko2', name: 'Schuko-Steckdose 2-fach', category: NB, prims: nbSocket, defaultCount: 2, defaultGroup: 'Elektro' },
  { id: 'nb_schuko3', name: 'Schuko-Steckdose 3-fach', category: NB, prims: nbSocket, defaultCount: 3, defaultGroup: 'Elektro' },
  { id: 'nb_aus', name: 'Ausschalter 1-polig', category: NB, prims: [{ d: circ(-4, 6, 5) }, { d: 'M -0.5 2.5 L 9 -12 L 13 -8' }], defaultGroup: 'Elektro' },
  { id: 'nb_taster', name: 'Taster', category: NB, prims: [{ d: circ(0, 0, 9), fill: 'white' }, { d: circ(0, 0, 4.5) }], defaultGroup: 'Elektro' },
  { id: 'nb_einaus', name: 'EIN-AUS-Automatik Außenbel.', category: NB, prims: [{ d: rect(-12, -12, 24, 24), fill: 'white' }, { d: 'M -5 -12 L -5 -3 L 5 6 M 5 -3 L 5 12 M -5 12 L -5 6' }], defaultGroup: 'Elektro' },
  { id: 'nb_strahler', name: 'Strahler', category: NB, prims: [{ d: 'M -3 -5 L -3 -14 M 0 -5 L 0 -14 M 3 -5 L 3 -14' }, { d: circ(0, 4, 9), fill: YELLOW }, { d: circ(0, 4, 2.5) }], defaultGroup: 'Elektro' },
  { id: 'nb_auslass_w', name: 'Leuchtenauslass Wand', category: NB, prims: [{ d: 'M 0 -14 L 0 4' }, { d: 'M -9 -5 L 9 13 M 9 -5 L -9 13' }], defaultGroup: 'Elektro' },
  { id: 'nb_voute', name: 'Lichtvoute', category: NB, prims: [{ d: rect(-18, -4, 36, 8), fill: YELLOW }], defaultGroup: 'Elektro' },
  { id: 'nb_steig', name: 'Steigetrasse', category: NB, prims: [{ d: 'M -15 0 L 14 0 M 14 -6 L 14 6' }, { d: circ(-11, -4, 3) }, { d: 'M -6 0 L -6 -6 M -3 0 L -3 -6' }], defaultGroup: 'Elektro' },
  { id: 'nb_abzw', name: 'Abzweigdose', category: NB, prims: [{ d: circ(0, 0, 5), fill: 'color' }], defaultGroup: 'Elektro' },

  // ---------------- Steckdosen
  { id: 'sd1', name: 'Steckdose Schutzkontakt', category: 'Steckdosen', prims: socket, defaultGroup: 'Elektro' },
  { id: 'sd2', name: 'Steckdose 2-fach', category: 'Steckdosen', prims: socket, defaultCount: 2, defaultGroup: 'Elektro' },
  { id: 'sd3', name: 'Steckdose 3-fach', category: 'Steckdosen', prims: socket, defaultCount: 3, defaultGroup: 'Elektro' },
  { id: 'sd_ip44', name: 'Steckdose Feuchtraum IP44', category: 'Steckdosen', prims: [...socket, t('IP44', 7, 0, 12)], defaultGroup: 'Elektro' },
  { id: 'sd_usb', name: 'Steckdose mit USB', category: 'Steckdosen', prims: [...socket, t('USB', 7, 0, 13)], defaultGroup: 'Elektro' },
  { id: 'sd_cee', name: 'CEE-Steckdose 16A', category: 'Steckdosen', prims: [...socket, t('CEE', 7, 0, 13)], defaultGroup: 'Elektro' },
  { id: 'herd', name: 'Herdanschluss', category: 'Steckdosen', prims: [{ d: circ(0, 0, 10) }, { d: 'M 0 -10 L 0 -16' }, t('H', 10)], defaultGroup: 'Elektro' },
  { id: 'geraet', name: 'Geräteanschlussdose', category: 'Steckdosen', prims: [{ d: circ(0, 0, 8) }, { d: circ(0, 0, 2.5), fill: 'color' }], defaultGroup: 'Elektro' },

  // ---------------- Schalter / Taster
  { id: 'aus', name: 'Ausschalter', category: 'Schalter / Taster', prims: switchBase, defaultGroup: 'Elektro' },
  { id: 'serie', name: 'Serienschalter', category: 'Schalter / Taster', prims: [...switchBase, { d: 'M 8.5 -5 L 12.5 -1' }], defaultGroup: 'Elektro' },
  { id: 'wechsel', name: 'Wechselschalter', category: 'Schalter / Taster', prims: [...switchBase, { d: 'M -2.8 6.8 L -13 18 L -17 14' }], defaultGroup: 'Elektro' },
  { id: 'kreuz', name: 'Kreuzschalter', category: 'Schalter / Taster', prims: [...switchBase, { d: 'M -2.8 6.8 L -13 18 L -17 14' }, { d: 'M -2.8 1.2 L -13 -10 L -9 -14' }, { d: 'M 2.8 6.8 L 13 18 L 9 22' }], defaultGroup: 'Elektro' },
  { id: 'taster', name: 'Taster', category: 'Schalter / Taster', prims: [{ d: circ(0, 4, 5) }, { d: circ(0, 4, 2), fill: 'color' }, { d: 'M 0 -1 L 0 -10' }], defaultGroup: 'Elektro' },
  { id: 'dimmer', name: 'Dimmer', category: 'Schalter / Taster', prims: [...switchBase, t('D', 9, -12, 8)], defaultGroup: 'Elektro' },
  { id: 'jal', name: 'Jalousietaster', category: 'Schalter / Taster', prims: [{ d: circ(0, 4, 5) }, { d: 'M -3 -6 L 0 -11 L 3 -6 M -3 14 L 0 19 L 3 14' }], defaultGroup: 'Elektro' },
  { id: 'bwm', name: 'Bewegungsmelder', category: 'Schalter / Taster', prims: [{ d: 'M -11 6 A 11 11 0 0 1 11 6 Z' }, { d: 'M -6 -7 L -10 -14 M 0 -8 L 0 -16 M 6 -7 L 10 -14' }], defaultGroup: 'Elektro' },

  // ---------------- Leuchten
  { id: 'leuchte', name: 'Leuchte allgemein', category: 'Leuchten', prims: lamp, defaultGroup: 'Elektro' },
  { id: 'wandl', name: 'Wandleuchte', category: 'Leuchten', prims: [...lamp, { d: 'M -10 -14 L 10 -14' }, { d: 'M 0 -10 L 0 -14' }], defaultGroup: 'Elektro' },
  { id: 'spot', name: 'Einbaustrahler / Downlight', category: 'Leuchten', prims: [{ d: circ(0, 0, 8) }, { d: cross(8) }, { d: circ(0, 0, 2.5), fill: 'color' }], defaultGroup: 'Elektro' },
  { id: 'panel', name: 'LED-Panel', category: 'Leuchten', prims: [{ d: rect(-14, -14, 28, 28) }, { d: 'M -14 -14 L 14 14 M 14 -14 L -14 14' }], defaultGroup: 'Elektro' },
  { id: 'lband', name: 'Leuchtstofflampe / Lichtband', category: 'Leuchten', prims: [{ d: 'M -18 0 L 18 0' }, { d: 'M -18 -6 L -18 6 M 18 -6 L 18 6' }], defaultGroup: 'Elektro' },
  { id: 'notl', name: 'Notleuchte', category: 'Leuchten', prims: [...lamp, { d: circ(0, 0, 14) }], defaultGroup: 'Elektro' },
  { id: 'aussenl', name: 'Außenleuchte', category: 'Leuchten', prims: [...lamp, t('A', 8, 14, 12)], defaultGroup: 'Elektro' },

  // ---------------- Verteilung / Sonstiges
  { id: 'uv', name: 'Unterverteilung', category: 'Verteilung / Sonstiges', prims: [{ d: rect(-18, -9, 36, 18) }, { d: 'M -18 9 L 18 -9 L 18 9 Z', fill: 'color' }], defaultGroup: 'Elektro' },
  { id: 'zs', name: 'Zählerschrank', category: 'Verteilung / Sonstiges', prims: [{ d: rect(-18, -9, 36, 18), fill: 'white' }, t('Wh', 10)], defaultGroup: 'Elektro' },
  { id: 'abzw', name: 'Abzweigdose', category: 'Verteilung / Sonstiges', prims: [{ d: circ(0, 0, 4), fill: 'color' }], defaultGroup: 'Elektro' },
  { id: 'auslass', name: 'Auslass / Leerdose', category: 'Verteilung / Sonstiges', prims: [{ d: circ(0, 0, 7) }, { d: 'M -4 0 L 4 0' }], defaultGroup: 'Elektro' },
  { id: 'motor', name: 'Rollladen-/Motoranschluss', category: 'Verteilung / Sonstiges', prims: roundL('M', 12), defaultGroup: 'Elektro' },
  { id: 'heizung', name: 'Heizung / Thermostat', category: 'Verteilung / Sonstiges', prims: box('°C', 10), defaultGroup: 'Elektro' },
  { id: 'lsp', name: 'Lautsprecher', category: 'Verteilung / Sonstiges', prims: [{ d: 'M -9 -5 L -3 -5 L 6 -13 L 6 13 L -3 5 L -9 5 Z' }], defaultGroup: 'Elektro' },
  { id: 'wallbox', name: 'Wallbox / Ladepunkt', category: 'Verteilung / Sonstiges', prims: box('EV', 10), defaultGroup: 'Elektro' },

  // ---------------- KNX
  { id: 'knx_t', name: 'KNX Taster', category: 'KNX', prims: box('KNX', 9), defaultGroup: 'KNX' },
  { id: 'knx_pm', name: 'KNX Präsenzmelder', category: 'KNX', prims: roundL('PM', 10), defaultGroup: 'KNX' },
  { id: 'knx_rtr', name: 'KNX Raumthermostat', category: 'KNX', prims: box('RTR', 9), defaultGroup: 'KNX' },
  { id: 'knx_disp', name: 'KNX Display / Visu', category: 'KNX', prims: box('VIS', 9), defaultGroup: 'KNX' },
  { id: 'knx_ws', name: 'KNX Wetterstation', category: 'KNX', prims: roundL('WS', 10), defaultGroup: 'KNX' },

  // ---------------- Netzwerk / TV
  { id: 'dd1', name: 'Datendose 1-fach', category: 'Netzwerk / TV', prims: [{ d: 'M -12 8 L 0 -12 L 12 8 Z', fill: 'white' }, t('D', 9, 0, 2)], defaultGroup: 'Netzwerk' },
  { id: 'dd2', name: 'Datendose 2-fach', category: 'Netzwerk / TV', prims: [{ d: 'M -12 8 L 0 -12 L 12 8 Z', fill: 'white' }, t('D', 9, 0, 2)], defaultCount: 2, defaultGroup: 'Netzwerk' },
  { id: 'ap', name: 'WLAN Access Point', category: 'Netzwerk / TV', prims: roundL('AP', 10), defaultGroup: 'Netzwerk' },
  { id: 'nws', name: 'Netzwerkschrank', category: 'Netzwerk / TV', prims: box('NW', 10), defaultGroup: 'Netzwerk' },
  { id: 'tv', name: 'TV/SAT-Dose', category: 'Netzwerk / TV', prims: roundL('TV', 10), defaultGroup: 'Netzwerk' },

  // ---------------- Sprechanlage
  { id: 'ts', name: 'Außenstation / Türsprechstelle', category: 'Sprechanlage', prims: box('TS', 10), defaultGroup: 'Sprechanlage' },
  { id: 'is', name: 'Innenstation', category: 'Sprechanlage', prims: box('IS', 10), defaultGroup: 'Sprechanlage' },
  { id: 'kl', name: 'Klingeltaster', category: 'Sprechanlage', prims: [{ d: circ(0, 0, 8) }, { d: circ(0, 0, 3), fill: 'color' }], defaultGroup: 'Sprechanlage' },
  { id: 'toe', name: 'Türöffner', category: 'Sprechanlage', prims: box('TÖ', 10), defaultGroup: 'Sprechanlage' },
  { id: 'gong', name: 'Gong / Klingel', category: 'Sprechanlage', prims: [{ d: 'M -10 6 A 10 10 0 0 1 10 6 Z' }, { d: 'M 0 -4 L 0 -12' }], defaultGroup: 'Sprechanlage' },

  // ---------------- Brandmelder
  { id: 'rwm', name: 'Rauchwarnmelder (DIN 14676)', category: 'Brandmelder', prims: roundL('RWM', 8), defaultGroup: 'BMA' },
  { id: 'rm', name: 'Rauchmelder BMA', category: 'Brandmelder', prims: square('RM', 10), defaultGroup: 'BMA' },
  { id: 'wm', name: 'Wärmemelder', category: 'Brandmelder', prims: square('WM', 10), defaultGroup: 'BMA' },
  { id: 'hfm', name: 'Handfeuermelder', category: 'Brandmelder', prims: [{ d: rect(-13, -13, 26, 26), fill: 'white' }, { d: 'M -13 13 L 13 -13 L 13 13 Z', fill: 'color' }], defaultGroup: 'BMA' },
  { id: 'sig', name: 'Signalgeber / Sirene', category: 'Brandmelder', prims: [{ d: rect(-13, -13, 26, 26), fill: 'white' }, { d: 'M -7 -4 L -2 -4 L 5 -9 L 5 9 L -2 4 L -7 4 Z' }], defaultGroup: 'BMA' },

  // ---------------- EMA (Einbruchmeldeanlage)
  { id: 'ema_bwm', name: 'EMA Bewegungsmelder', category: 'EMA', prims: square('BM', 10), defaultGroup: 'EMA' },
  { id: 'ema_mk', name: 'Magnetkontakt', category: 'EMA', prims: box('MK', 10), defaultGroup: 'EMA' },
  { id: 'ema_gbm', name: 'Glasbruchmelder', category: 'EMA', prims: square('GB', 10), defaultGroup: 'EMA' },
  { id: 'ema_bt', name: 'Bedienteil', category: 'EMA', prims: box('BT', 10), defaultGroup: 'EMA' },
  { id: 'ema_sir', name: 'Außensirene', category: 'EMA', prims: [{ d: rect(-13, -13, 26, 26), fill: 'white' }, { d: 'M -7 -4 L -2 -4 L 5 -9 L 5 9 L -2 4 L -7 4 Z' }], defaultGroup: 'EMA' },
];

// Symbole aus der AutoCAD-Legende (automatisch umgewandelt, siehe tools/dxf2sym.mjs) – nach den eigenen Neuber-Symbolen einsortieren
const CAD_ORDER = ['Installationen', 'Beleuchtung', 'Sicherheitsbeleuchtung', 'Datentechnik / IT', 'Türsprechanlage', 'Brandmeldeanlage', 'Einbruchmeldeanlage', 'Videoanlage', 'Zutrittskontrolle'];
// Sicherheitsbeleuchtung liegt in der CAD-Legende bei der Beleuchtung – hier als eigener Ordner (samt Notleuchte)
const isSafetyLight = (id: string) => /^cad_bef_/.test(id) || id === 'notl';
for (const s of [...CAD_SYMBOLS, ...BASE_SYMBOLS]) if (isSafetyLight(s.id)) s.category = 'CAD · Sicherheitsbeleuchtung';
// In der CAD-Legende heißen je zwei BMA-Symbole intern gleich (Signalgeber und Meldersockel). Bisher galt immer das letzte –
// das behält seine Kennung (steht so in den Plänen), das erste bekommt eine eigene.
CAD_SYMBOLS.forEach((s, i) => { if (CAD_SYMBOLS.some((x, j) => j > i && x.id === s.id)) s.id += '_1'; });
const cadRank = (c: string) => { const i = CAD_ORDER.indexOf(c.replace('CAD · ', '')); return i < 0 ? 99 : i; };
const cadSorted = CAD_SYMBOLS.map((s, i) => ({ s, i })).sort((a, b) => cadRank(a.s.category) - cadRank(b.s.category) || a.i - b.i).map((x) => x.s);
const nbCount = BASE_SYMBOLS.filter((s) => s.category === NB).length;
export const SYMBOLS: SymbolDef[] = [...BASE_SYMBOLS.slice(0, nbCount), ...cadSorted, ...BASE_SYMBOLS.slice(nbCount)];

// Gruppen wie in der CAD-Legende: Leuchten → Beleuchtung (gelb mit rotem Rand),
// Not-/Sicherheitsbeleuchtung → Sicherheitsbeleuchtung (grün), Leuchtenauslass bleibt Elektro (blau)
for (const s of SYMBOLS) {
  if (isSafetyLight(s.id)) s.defaultGroup = 'Sicherheitsbeleuchtung';
  else if ((s.category === 'CAD · Beleuchtung' && !/^cad_bel_aus_/.test(s.id)) || s.category === 'Leuchten' || s.id === 'nb_strahler' || s.id === 'nb_voute') s.defaultGroup = 'Beleuchtung';
}
// Diese Dosen stehen in der CAD-Legende mit dem Anschluss nach unten – hier wie die Neuber-Symbole: Anschluss oben (Wandseite).
// Gleiche Liste wie TURNED_SYMBOLS in server/db.js; bereits Gesetztes wird beim Laden nachgedreht (util.ts).
const UPSIDE_DOWN = new Set([
  'cad_ins_std_cee_leg', 'cad_ins_std_leg', 'cad_ins_std_x_leg', 'cad_ins_std_sb_leg', 'cad_ins_std_sb_x_leg', 'cad_ins_std_d_leg',
  'cad_ins_std_l_leg', 'cad_ins_std_l_x_leg', 'cad_ins_std_d_x_leg', 'cad_iuk_d_leg', 'cad_iuk_d_x_leg', 'cad_a_c20aaf23e',
  'cad_a_c99557cf0', 'cad_tva_d_leg', 'cad_tva_d_v_leg',
]);
for (const s of SYMBOLS) if (UPSIDE_DOWN.has(s.id)) s.prims = uprightTexts(rotatePrims(s.prims, 180));
/** Symbol-IDs, die in älteren Plänen um 180° nachgedreht werden (kommt vom Server) */
export const SYMBOL_TURN = new Set<string>();
export const setSymbolTurn = (ids: string[] | undefined) => { SYMBOL_TURN.clear(); for (const id of ids || []) SYMBOL_TURN.add(id); };

export const isCadCategory = (c: string) => c.startsWith('CAD · ');

export const SYMBOL_MAP: Record<string, SymbolDef> = Object.fromEntries(SYMBOLS.map((s) => [s.id, s]));
export const CATEGORIES: string[] = Array.from(new Set(SYMBOLS.map((s) => s.category)));
/** mitgelieferte Bibliothek im Original (ohne Änderungen aus der Verwaltung) */
const LIB_ORIG = [...SYMBOLS];
export const LIB_ORIGINAL: ReadonlyArray<SymbolDef> = LIB_ORIG;

// ---------------- Rahmen (1- bis 5-fach) – Symbole für Legende/Stückliste, gezeichnet wird der Rahmen um die Betriebsmittel
export const FRAME_MAX = 5;
export const frameSymbolId = (n: number) => `frame_${n}`;
for (let n = 1; n <= FRAME_MAX; n++) {
  const w = 34 / Math.max(n, 1.6), L = w * n;
  const k = 34 / Math.max(L, w);
  const rw = L * k, rh = w * k;
  const d = rect(-rw / 2, -rh / 2, rw, rh);
  const seps = Array.from({ length: n - 1 }, (_, i) => { const x = -rw / 2 + (rw * (i + 1)) / n; return `M ${x} ${-rh / 2 + rh * 0.2} L ${x} ${rh / 2 - rh * 0.2}`; }).join(' ');
  SYMBOL_MAP[frameSymbolId(n)] = { id: frameSymbolId(n), name: `Rahmen ${n}-fach`, category: 'Rahmen', prims: seps ? [{ d }, { d: seps }] : [{ d }], defaultGroup: 'Elektro' };
}

// ---------------- Stammdaten: eigene Betriebsmittel als zusätzliche Symbole „art_<id>“
export const STAMM_PREFIX = 'Stammdaten · ';
export const isStammCategory = (c: string) => c.startsWith(STAMM_PREFIX);
export interface ArticleInfo { articleId: number; manufacturer: string; articleNo: string; price: number | null; unit: string; note: string }
/** Zusatzdaten (Hersteller, Art.-Nr., Preis) je Symbol-ID – für Zählung, Excel, Stückliste */
export const ARTICLE_INFO: Record<string, ArticleInfo> = {};
export const articleSymbolId = (id: number) => `art_${id}`;
/** Bibliothek mit den Änderungen aus der Verwaltung (alle, auch ausgeblendete) */
export const LIBRARY_SYMBOLS: SymbolDef[] = [...LIB_ORIG];

/**
 * Änderungen an der mitgelieferten Bibliothek (Verwaltung → Symbol-Bibliothek), je Symbol-ID:
 * hidden = ausgeblendet („weggestrichen“), name/category (Ordner)/group (Gruppe)/count (Stück je Symbol).
 */
/** Der Administrator ändert für alle (Standard); Änderungen anderer Benutzer gelten nur für sie und liegen darüber. */
export interface LibOverride { hidden?: boolean; /** gelöscht (nur Administrator) – erscheint auch in der Verwaltung nicht mehr */ deleted?: boolean; name?: string; category?: string; group?: string; count?: number; /** geänderte Zeichnung (Symbol-Editor) */ prims?: SymbolPrim[]; /** eigene Farben außen/innen: '#rrggbb', 'group' = ausdrücklich wie die Gruppe (hebt den Standard auf) */ line?: string; fill?: string }
export type LibOverrides = Record<string, LibOverride>;
/** wirksam = Standard + eigene Änderungen */
let libOverrides: LibOverrides = {};
let libStd: LibOverrides = {};
/** eigene Änderungen; null = Administrator (ändert den Standard) */
let libOwn: LibOverrides | null = null;
let lastArticles: Article[] = [];

/** Bibliotheks-Änderungen übernehmen (Symbolliste wird neu aufgebaut) */
export function registerLibrary(std: LibOverrides, own: LibOverrides | null) {
  libStd = std && typeof std === 'object' ? std : {};
  libOwn = own && typeof own === 'object' ? own : null;
  libOverrides = { ...libStd };
  for (const [id, o] of Object.entries(libOwn || {})) libOverrides[id] = { ...libStd[id], ...o };
  rebuild(lastArticles);
}
export const getLibStd = () => libStd;
/** eigene Änderungen des Benutzers (null = Administrator) */
export const getLibOwn = () => libOwn;
/** hat der angemeldete Benutzer dieses Symbol für sich geändert? */
export const isOwnChanged = (symbolId: string) => !!libOwn?.[symbolId];
/** Symbol im Standard (für Benutzer: wie vom Administrator eingestellt; für den Administrator: wie geliefert) */
export function baseSymbol(s: SymbolDef): SymbolDef {
  const o = libOwn ? libStd[s.id] : undefined;
  return o ? { ...s, name: o.name?.trim() || s.name, category: o.category?.trim() || s.category, defaultGroup: o.group || s.defaultGroup, defaultCount: o.count || s.defaultCount, line: ownColor(o.line), fill: ownColor(o.fill) } : s;
}
const ownColor = (c?: string) => (c && c !== 'group' ? c : undefined);
const lc = (s?: string) => (s || '').trim().toLowerCase();
/** Ordner aus den Stammdaten → so heißt er bei diesem Benutzer (er kann ihn für sich umbenannt haben) */
export function folderShown(name: string): string {
  if (!libOwn || !name.trim() || LIBRARY_SYMBOLS.some((s) => lc(s.category) === lc(name))) return name;
  const s = LIB_ORIG.find((x) => !libStd[x.id]?.deleted && lc(baseSymbol(x).category) === lc(name));
  return s ? SYMBOL_MAP[s.id].category : name;
}
/** Umkehrung: angezeigter Ordner → Name im Standard (so wird er in den Stammdaten gespeichert, die für alle gelten) */
export function folderStored(name: string): string {
  if (!libOwn || !name.trim() || LIB_ORIG.some((x) => lc(baseSymbol(x).category) === lc(name))) return name;
  const s = LIB_ORIG.find((x) => !libStd[x.id]?.deleted && lc(SYMBOL_MAP[x.id].category) === lc(name));
  return s ? baseSymbol(s).category : name;
}
let readyResolve: () => void = () => {};
/** erfüllt, sobald Bibliothek und Stammdaten vom Server übernommen sind (für das Nachrücken alter Pläne) */
export const libraryReady = new Promise<void>((r) => { readyResolve = r; });
export const markLibraryReady = () => readyResolve();
export const getLibOverrides = () => libOverrides;
/** Zeichnung „wie geliefert“: Bibliothek im Original; eigenes Betriebsmittel = sein Bibliothekssymbol (Benutzer: Standard vom Administrator) */
export function originalPrims(symbolId: string): SymbolPrim[] {
  const std = libOwn && libStd[symbolId]?.prims;
  if (std && std.length) return centerPrims(std).prims;
  const lib = LIB_ORIG.find((s) => s.id === symbolId);
  if (lib) return centerPrims(lib.prims).prims;
  const m = /^art_(\d+)$/.exec(symbolId);
  const a = m ? lastArticles.find((x) => x.id === Number(m[1])) : null;
  return a && a.symbolId && SYMBOL_MAP[a.symbolId] ? SYMBOL_MAP[a.symbolId].prims : UNKNOWN_SYMBOL.prims;
}

/** Stammdaten übernehmen: Symbolliste und Kategorien werden an Ort und Stelle neu aufgebaut */
export function registerArticles(list: Article[]) {
  rebuild(list);
  markLibraryReady();
}

/** Zeichnung mittig setzen und die Verschiebung merken */
function centered(id: string, prims: SymbolPrim[]): SymbolPrim[] {
  const c = centerPrims(prims);
  if (c.x || c.y) SYMBOL_SHIFT[id] = { x: c.x, y: c.y }; else delete SYMBOL_SHIFT[id];
  return c.prims;
}

function rebuild(list: Article[]) {
  lastArticles = list;
  // Bibliothek mit Änderungen aus der Verwaltung – jede Zeichnung mittig auf dem Einfügepunkt
  const eff = LIB_ORIG.map((s) => {
    const o = libOverrides[s.id];
    // Verschiebung für ältere Pläne immer nach der Standard-Zeichnung (eigene Änderungen gibt es erst seit später)
    let prims = centered(s.id, libStd[s.id]?.prims?.length ? libStd[s.id].prims! : s.prims);
    const own = libOwn?.[s.id]?.prims;
    if (own?.length) prims = centerPrims(own).prims;
    if (!o) return prims === s.prims ? s : { ...s, prims };
    return {
      ...s, name: o.name?.trim() || s.name, category: o.category?.trim() || s.category, defaultGroup: o.group || s.defaultGroup,
      defaultCount: o.count && o.count > 0 ? o.count : s.defaultCount, prims,
      line: ownColor(o.line), fill: ownColor(o.fill),
    };
  });
  for (const s of eff) SYMBOL_MAP[s.id] = s;
  LIBRARY_SYMBOLS.splice(0, LIBRARY_SYMBOLS.length, ...eff);
  const visibleLib = eff.filter((s) => !libOverrides[s.id]?.hidden && !libOverrides[s.id]?.deleted);
  for (const k of Object.keys(SYMBOL_MAP)) if (k.startsWith('art_')) delete SYMBOL_MAP[k];
  for (const k of Object.keys(ARTICLE_INFO)) delete ARTICLE_INFO[k];
  const arts: SymbolDef[] = [];
  /** eigene Betriebsmittel, die in einen vorhandenen Ordner der Bibliothek einsortiert sind */
  const inLib: SymbolDef[] = [];
  // vorhandene Ordner der Bibliothek (Schreibweise wie dort)
  const libFolders = new Map<string, string>();
  for (const s of eff) if (!libOverrides[s.id]?.deleted) libFolders.set(s.category.trim().toLowerCase(), s.category);
  for (const a of list) {
    const base = a.symbolId && SYMBOL_MAP[a.symbolId] && !a.symbolId.startsWith('art_') ? SYMBOL_MAP[a.symbolId] : null;
    // eigene Zeichnung aus dem Symbol-Editor hat Vorrang vor dem Bibliothekssymbol
    const own = libOverrides[articleSymbolId(a.id)]?.prims;
    // Drehung aus den Stammdaten (eigene Bilder werden schon beim Bearbeiten selbst gedreht)
    const rot = a.image ? 0 : a.rotation || 0;
    const drawn = own?.length ? centered(articleSymbolId(a.id), own) : base ? base.prims : UNKNOWN_SYMBOL.prims;
    const prims: SymbolPrim[] = a.image ? [{ img: a.image, x: -18, y: -18, w: 36, h: 36 }] : rotatePrims(drawn, rot);
    // Stammdaten-Symbol mit Bibliothekszeichnung: gleiche Verschiebung wie die Vorlage (mitgedreht)
    if (!own?.length && !a.image) {
      const sh = base && SYMBOL_SHIFT[base.id];
      if (sh) { const r = rotatePrims([{ text: '', x: sh.x, y: sh.y, size: 1 }], rot)[0] as { x: number; y: number }; SYMBOL_SHIFT[articleSymbolId(a.id)] = { x: r.x, y: r.y }; }
      else delete SYMBOL_SHIFT[articleSymbolId(a.id)];
    }
    if (a.image) delete SYMBOL_SHIFT[articleSymbolId(a.id)];
    // Ordner: heißt er wie ein Ordner der Bibliothek, kommt das Betriebsmittel dort hinein, sonst „Stammdaten · …“
    const folder = libFolders.get(lc(folderShown(a.category || '')));
    const def: SymbolDef = {
      id: articleSymbolId(a.id), name: a.name, category: folder || STAMM_PREFIX + (a.category || 'Allgemein'), prims,
      defaultCount: a.countDefault > 1 ? a.countDefault : base?.defaultCount, defaultGroup: a.groupName || base?.defaultGroup,
      line: a.lineColor || base?.line, fill: a.fillColor || base?.fill,
    };
    SYMBOL_MAP[def.id] = def;
    ARTICLE_INFO[def.id] = { articleId: a.id, manufacturer: a.manufacturer, articleNo: a.articleNo, price: a.price, unit: a.unit, note: a.note };
    if (!a.deleted) (folder ? inLib : arts).push(def);
  }
  arts.sort((x, y) => x.category.localeCompare(y.category, 'de') || x.name.localeCompare(y.name, 'de'));
  inLib.sort((x, y) => x.name.localeCompare(y.name, 'de'));
  // eigene im Bibliotheks-Ordner: am Ende ihres Ordners (die Reihenfolge der Ordner bestimmt die Bibliothek)
  SYMBOLS.splice(0, SYMBOLS.length, ...arts, ...visibleLib, ...inLib);
  CATEGORIES.splice(0, CATEGORIES.length, ...Array.from(new Set(SYMBOLS.map((s) => s.category))));
}

export const UNKNOWN_SYMBOL: SymbolDef = { id: '?', name: 'Unbekanntes Symbol', category: '', prims: [{ d: rect(-12, -12, 24, 24) }, t('?', 14)] };
export const getSymbol = (id: string) => SYMBOL_MAP[id] || UNKNOWN_SYMBOL;

// gleich beim Start alle Zeichnungen mittig setzen (Änderungen aus der Verwaltung kommen nach dem Anmelden dazu)
rebuild([]);
