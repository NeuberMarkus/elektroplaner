// Eigene Ebenen aus dem Plan: Linien im Hintergrund-PDF nach „Stift“ (Farbe, Strichstärke, gestrichelt) ordnen
// und ausgewählte Stifte ausblenden – auch wenn das PDF keine CAD-Layer hat (z. B. Möbel dünn und grau).
// Ausgeblendet wird, indem die Zeichenbefehle dieser Linien im PDF durch „nicht malen“ ersetzt werden.
import { PDFDocument, PDFPage, PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFNumber, PDFStream, decodePDFRawStream } from 'pdf-lib';
import type { PDFObject } from 'pdf-lib';

type Mat = [number, number, number, number, number, number];
const ID: Mat = [1, 0, 0, 1, 0, 0];
/** a, dann b */
const mul = (a: Mat, b: Mat): Mat => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
];

/** ein gemalter Linienzug bzw. eine Fläche des PDFs (Anzeige-Koordinaten wie der Plan im Editor) */
export interface StylePath {
  /** Stift fürs Umranden / Füllen (Schlüssel), falls umrandet bzw. gefüllt */
  s?: string;
  f?: string;
  sub: Float32Array[];
  closed: boolean[];
  box: [number, number, number, number];
}
export interface StyleInfo { key: string; kind: 'S' | 'F'; color: string; width: number; dashed: boolean; count: number }
export interface StyleAnalysis { paths: StylePath[]; styles: Map<string, StyleInfo> }

// ---------------------------------------------------------------- Grafikzustand
interface GS { ctm: Mat; lw: number; sc: string; fc: string; scs: string; fcs: string; dash: boolean }
const initGS = (ctm: Mat): GS => ({ ctm, lw: 1, sc: 'g(0)', fc: 'g(0)', scs: 'DeviceGray', fcs: 'DeviceGray', dash: false });
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const strokeKey = (g: GS) => {
  const sc = Math.sqrt(Math.abs(g.ctm[0] * g.ctm[3] - g.ctm[1] * g.ctm[2]));
  const w = Math.round(g.lw * sc * 100) / 100;
  return `S|${g.sc}|${w}|${g.dash ? 'd' : ''}`;
};
const fillKey = (g: GS) => `F|${g.fc}`;

/** Farbe eines Stift-Schlüssels als #rrggbb (zur Anzeige) */
export function keyColor(key: string): string {
  const m = /\(([^)]*)\)/.exec(key.split('|')[1] || '');
  const nums = (m?.[1] || '').split(',').map(Number).filter((v) => Number.isFinite(v));
  const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
  if (nums.length === 1) return hex(nums[0], nums[0], nums[0]);
  if (nums.length === 3) return hex(nums[0], nums[1], nums[2]);
  if (nums.length === 4) { const [c, mm, y, k] = nums; return hex((1 - c) * (1 - k), (1 - mm) * (1 - k), (1 - y) * (1 - k)); }
  return '#888888';
}
/** Strichstärke eines Stift-Schlüssels in pt */
export const keyWidth = (key: string) => Number(key.split('|')[2]) || 0;

// ---------------------------------------------------------------- Lesen der Zeichenbefehle
const WS = new Uint8Array(256); for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
const DL = new Uint8Array(256); for (const c of [40, 41, 60, 62, 91, 93, 123, 125, 47, 37]) DL[c] = 1;
const NUM = /^[+-]?(\d+\.?\d*|\.\d+)$/;
const str = (b: Uint8Array, s: number, e: number) => { let o = ''; for (let i = s; i < e; i++) o += String.fromCharCode(b[i]); return o; };
type Arg = number | { name: string } | Arg[] | string | null;

/** Befehle eines Inhalts-Streams der Reihe nach melden (mit Position des Befehlsworts) */
function lex(b: Uint8Array, onOp: (op: string, args: Arg[], s: number, e: number, argAt: number[]) => void) {
  const n = b.length;
  let args: Arg[] = [];
  let argAt: number[] = [];
  const arrs: Arg[][] = [];
  let tok = 0;
  const push = (v: Arg) => { if (arrs.length) arrs[arrs.length - 1].push(v); else { args.push(v); argAt.push(tok); } };
  const skipString = (j: number) => { let d = 1; while (j < n && d > 0) { const c = b[j]; if (c === 92) { j += 2; continue; } if (c === 40) d++; else if (c === 41) d--; j++; } return j; };
  let i = 0;
  while (i < n) {
    const c = b[i];
    if (WS[c]) { i++; continue; }
    if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; }
    tok = i;
    if (c === 47) { let j = i + 1; while (j < n && !WS[b[j]] && !DL[b[j]]) j++; push({ name: str(b, i + 1, j) }); i = j; continue; }
    if (c === 40) { i = skipString(i + 1); push('s'); continue; }
    if (c === 60) {
      if (b[i + 1] === 60) {
        let d = 1, j = i + 2;
        while (j < n && d > 0) {
          if (b[j] === 60 && b[j + 1] === 60) { d++; j += 2; } else if (b[j] === 62 && b[j + 1] === 62) { d--; j += 2; } else if (b[j] === 40) j = skipString(j + 1); else j++;
        }
        push(null); i = j; continue;
      }
      let j = i + 1; while (j < n && b[j] !== 62) j++;
      push('s'); i = j + 1; continue;
    }
    if (c === 91) { arrs.push([]); i++; continue; }
    if (c === 93) { const a = arrs.pop() || []; push(a); i++; continue; }
    if (DL[c]) { i++; continue; }
    let j = i; while (j < n && !WS[b[j]] && !DL[b[j]]) j++;
    const t = str(b, i, j);
    if (NUM.test(t)) push(Number(t));
    else if (t === 'true' || t === 'false' || t === 'null') push(null);
    else if (t === 'BI') {
      // eingebettetes Bild: bis „EI“ überspringen
      let k = j;
      while (k < n - 2 && !(b[k] === 73 && b[k + 1] === 68 && WS[b[k - 1]] && WS[b[k + 2]])) k++;
      k += 3;
      while (k < n - 2 && !(WS[b[k]] && b[k + 1] === 69 && b[k + 2] === 73 && (k + 3 >= n || WS[b[k + 3]] || DL[b[k + 3]]))) k++;
      args = []; argAt = []; arrs.length = 0; i = k + 3; continue;
    } else { onOp(t, args, i, j, argAt); args = []; argAt = []; arrs.length = 0; }
    i = j;
  }
}

// ---------------------------------------------------------------- Durchlaufen (Seite + Blöcke/Formulare)
interface Walker {
  /** Pfad wird gemalt: Befehl, Zustand, Pfad (Seiten-Koordinaten), Position */
  paint(op: string, g: GS, sub: number[][], closed: boolean[], s: number, e: number, stream: Edits): void;
  /** Block (Form-XObject) wird aufgerufen – fehlt = einfach hineingehen */
  form?(f: FormCall): void;
}
interface FormCall {
  name: string; nameAt: number; ref: PDFRef | null; raw: PDFRawStream; g: GS; res: PDFDict | undefined;
  /** XObject-Verzeichnis des aufrufenden Inhalts (dort kann ein geänderter Block eingetragen werden) */
  xo: PDFDict | undefined; depth: number; edits: Edits;
}
type Edits = { s: number; e: number; r: string }[];

const num = (a: Arg) => (typeof a === 'number' ? a : 0);
const nameOf = (a: Arg) => (a && typeof a === 'object' && !Array.isArray(a) ? a.name : '');

function lookupDict(doc: PDFDocument, o: PDFObject | undefined): PDFDict | undefined {
  const v = o instanceof PDFRef ? doc.context.lookup(o) : o;
  return v instanceof PDFDict ? v : v instanceof PDFStream ? v.dict : undefined;
}
function decode(raw: PDFRawStream): Uint8Array {
  try { return decodePDFRawStream(raw).decode(); } catch { return new Uint8Array(0); }
}

function walk(doc: PDFDocument, bytes: Uint8Array, res: PDFDict | undefined, g0: GS, w: Walker, depth: number, edits: Edits) {
  let g: GS = { ...g0 };
  const stack: GS[] = [];
  let sub: number[][] = [], closed: boolean[] = [];
  let cur: number[] | null = null, cx = 0, cy = 0, sx = 0, sy = 0;
  const startAt = (x: number, y: number) => { cur = [x, y]; sub.push(cur); closed.push(false); cx = sx = x; cy = sy = y; };
  const lineTo = (x: number, y: number) => { if (!cur) startAt(cx, cy); cur!.push(x, y); cx = x; cy = y; };
  const curve = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
    if (!cur) startAt(cx, cy);
    const x0 = cx, y0 = cy;
    for (const t of [0.25, 0.5, 0.75, 1]) {
      const u = 1 - t;
      cur!.push(u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3);
    }
    cx = x3; cy = y3;
  };
  const resDict = (kind: string) => lookupDict(doc, res?.get(PDFName.of(kind)));
  lex(bytes, (op, a, s, e, argAt) => {
    switch (op) {
      case 'q': stack.push({ ...g }); break;
      case 'Q': if (stack.length) g = stack.pop()!; break;
      case 'cm': g.ctm = mul([num(a[0]), num(a[1]), num(a[2]), num(a[3]), num(a[4]), num(a[5])], g.ctm); break;
      case 'w': g.lw = num(a[0]); break;
      case 'd': g.dash = Array.isArray(a[0]) && (a[0] as Arg[]).some((v) => num(v) > 0); break;
      case 'gs': {
        const gd = lookupDict(doc, resDict('ExtGState')?.get(PDFName.of(nameOf(a[0]))));
        const lw = gd?.lookup(PDFName.of('LW'));
        if (lw instanceof PDFNumber) g.lw = lw.asNumber();
        const d = gd?.lookup(PDFName.of('D'));
        if (d instanceof PDFArray) { const arr = d.lookup(0); g.dash = arr instanceof PDFArray && arr.asArray().some((v) => v instanceof PDFNumber && v.asNumber() > 0); }
        break;
      }
      case 'G': g.sc = `g(${r3(num(a[0]))})`; g.scs = 'DeviceGray'; break;
      case 'g': g.fc = `g(${r3(num(a[0]))})`; g.fcs = 'DeviceGray'; break;
      case 'RG': g.sc = `rgb(${a.slice(0, 3).map((v) => r3(num(v))).join(',')})`; g.scs = 'DeviceRGB'; break;
      case 'rg': g.fc = `rgb(${a.slice(0, 3).map((v) => r3(num(v))).join(',')})`; g.fcs = 'DeviceRGB'; break;
      case 'K': g.sc = `cmyk(${a.slice(0, 4).map((v) => r3(num(v))).join(',')})`; g.scs = 'DeviceCMYK'; break;
      case 'k': g.fc = `cmyk(${a.slice(0, 4).map((v) => r3(num(v))).join(',')})`; g.fcs = 'DeviceCMYK'; break;
      case 'CS': g.scs = nameOf(a[0]); g.sc = `${g.scs}()`; break;
      case 'cs': g.fcs = nameOf(a[0]); g.fc = `${g.fcs}()`; break;
      case 'SC': case 'SCN': case 'sc': case 'scn': {
        const nums = a.filter((v) => typeof v === 'number').map((v) => r3(v as number));
        const pat = a.map(nameOf).find(Boolean);
        const col = `${op === 'SC' || op === 'SCN' ? g.scs : g.fcs}(${nums.join(',')}${pat ? '/' + pat : ''})`;
        if (op === 'SC' || op === 'SCN') g.sc = col; else g.fc = col;
        break;
      }
      case 'm': startAt(num(a[0]), num(a[1])); break;
      case 'l': lineTo(num(a[0]), num(a[1])); break;
      case 'c': curve(num(a[0]), num(a[1]), num(a[2]), num(a[3]), num(a[4]), num(a[5])); break;
      case 'v': curve(cx, cy, num(a[0]), num(a[1]), num(a[2]), num(a[3])); break;
      case 'y': curve(num(a[0]), num(a[1]), num(a[2]), num(a[3]), num(a[2]), num(a[3])); break;
      case 'h': if (cur) { closed[closed.length - 1] = true; cur = null; cx = sx; cy = sy; } break;
      case 're': {
        const x = num(a[0]), y = num(a[1]), ww = num(a[2]), hh = num(a[3]);
        sub.push([x, y, x + ww, y, x + ww, y + hh, x, y + hh]); closed.push(true); cur = null; cx = sx = x; cy = sy = y;
        break;
      }
      case 'S': case 's': case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*':
        if (sub.length) w.paint(op, g, sub, closed, s, e, edits);
        sub = []; closed = []; cur = null;
        break;
      case 'n': sub = []; closed = []; cur = null; break;
      case 'Do': {
        if (depth > 12) break;
        const xo = resDict('XObject');
        const refOrObj = xo?.get(PDFName.of(nameOf(a[0])));
        const ref = refOrObj instanceof PDFRef ? refOrObj : null;
        const raw = ref ? doc.context.lookup(ref) : refOrObj;
        if (!(raw instanceof PDFRawStream)) break;
        if (raw.dict.lookup(PDFName.of('Subtype'))?.toString() !== '/Form') break;
        const mArr = raw.dict.lookup(PDFName.of('Matrix'));
        const fm: Mat = mArr instanceof PDFArray && mArr.size() === 6 ? mArr.asArray().map((v) => (v instanceof PDFNumber ? v.asNumber() : 0)) as Mat : [...ID];
        const fres = lookupDict(doc, raw.dict.get(PDFName.of('Resources'))) || res;
        const fg = { ...g, ctm: mul(fm, g.ctm) };
        if (w.form) { w.form({ name: nameOf(a[0]), nameAt: argAt[0] ?? -1, ref, raw, g: fg, res: fres, xo, depth: depth + 1, edits }); break; }
        walk(doc, decode(raw), fres, fg, w, depth + 1, []);
        break;
      }
    }
  });
}

function pageContent(doc: PDFDocument, pageIndex: number) {
  const page = doc.getPage(pageIndex);
  const c = page.node.get(PDFName.of('Contents'));
  const streams: PDFRawStream[] = [];
  const add = (o: PDFObject | undefined) => { const v = o instanceof PDFRef ? doc.context.lookup(o) : o; if (v instanceof PDFRawStream) streams.push(v); };
  const arr = c instanceof PDFRef ? doc.context.lookup(c) : c;
  if (arr instanceof PDFArray) for (const o of arr.asArray()) add(o); else add(c);
  const parts = streams.map(decode);
  const total = parts.reduce((t, p) => t + p.length + 1, 0);
  const bytes = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { bytes.set(p, o); o += p.length; bytes[o++] = 10; }
  return { page, bytes, res: page.node.Resources() };
}

async function open(buf: ArrayBuffer) {
  const doc = await PDFDocument.load(buf, { ignoreEncryption: true, updateMetadata: false });
  if (doc.isEncrypted) throw new Error('Das PDF ist geschützt (verschlüsselt) – seine Linien können nicht ausgewertet werden. Bitte ein ungeschütztes PDF vom Architekten anfordern.');
  return doc;
}

/**
 * Alle gemalten Linien/Flächen der Seite mit ihrem Stift.
 * vp = Umrechnung PDF → Anzeige (PDF.js: page.getViewport({ scale: 1 }).transform).
 */
export async function analyzePage(buf: ArrayBuffer, pageIndex: number, vp: number[]): Promise<StyleAnalysis> {
  const doc = await open(buf);
  const { bytes, res } = pageContent(doc, pageIndex);
  const paths: StylePath[] = [];
  const styles = new Map<string, StyleInfo>();
  const V = vp as Mat;
  const count = (key: string, kind: 'S' | 'F') => {
    let st = styles.get(key);
    if (!st) { st = { key, kind, color: keyColor(key), width: kind === 'S' ? keyWidth(key) : 0, dashed: kind === 'S' && key.endsWith('|d'), count: 0 }; styles.set(key, st); }
    st.count++;
  };
  walk(doc, bytes, res, initGS([...ID]), {
    paint(op, g, sub, closed) {
      const stroke = op === 'S' || op === 's' || op.startsWith('B') || op.startsWith('b');
      const fill = op !== 'S' && op !== 's';
      const p: StylePath = { sub: [], closed: [...closed], box: [Infinity, Infinity, -Infinity, -Infinity] };
      if (stroke) { p.s = strokeKey(g); count(p.s, 'S'); }
      if (fill) { p.f = fillKey(g); count(p.f, 'F'); }
      if (op === 's' || op === 'b' || op === 'b*') p.closed[p.closed.length - 1] = true;
      if (paths.length > 400_000) return; // sehr große Pläne: nur noch zählen
      const M = mul(g.ctm, V);
      for (const sp of sub) {
        const f = new Float32Array(sp.length);
        for (let i = 0; i < sp.length; i += 2) {
          const x = M[0] * sp[i] + M[2] * sp[i + 1] + M[4], y = M[1] * sp[i] + M[3] * sp[i + 1] + M[5];
          f[i] = x; f[i + 1] = y;
          if (x < p.box[0]) p.box[0] = x; if (y < p.box[1]) p.box[1] = y; if (x > p.box[2]) p.box[2] = x; if (y > p.box[3]) p.box[3] = y;
        }
        p.sub.push(f);
      }
      paths.push(p);
    },
  }, 0, []);
  return { paths, styles };
}

/** Ersatz für einen Malbefehl, wenn Umranden und/oder Füllen ausgeblendet wird */
function replaceOp(op: string, hideS: boolean, hideF: boolean): string | null {
  const stroke = op === 'S' || op === 's' || op.startsWith('B') || op.startsWith('b');
  const fill = op !== 'S' && op !== 's';
  const hs = stroke && hideS, hf = fill && hideF;
  if (!hs && !hf) return null;
  if ((hs || !stroke) && (hf || !fill)) return 'n';
  if (hs) return op === 'B' || op === 'b' ? 'f' : 'f*'; // nur noch füllen
  return op === 'B' || op === 'B*' ? 'S' : 's'; // nur noch umranden
}

function applyEdits(bytes: Uint8Array, edits: Edits): Uint8Array {
  if (!edits.length) return bytes;
  edits.sort((x, y) => x.s - y.s);
  const parts: Uint8Array[] = [];
  let pos = 0, total = 0;
  for (const ed of edits) {
    parts.push(bytes.subarray(pos, ed.s));
    const r = new Uint8Array(ed.r.length); for (let i = 0; i < ed.r.length; i++) r[i] = ed.r.charCodeAt(i);
    parts.push(r);
    pos = ed.e;
  }
  parts.push(bytes.subarray(pos));
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/**
 * Umrechnung PDF → Anzeige wie bei PDF.js (page.getViewport({ scale: 1 }).transform),
 * damit Ausnahme-Bereiche auch beim Export an derselben Stelle liegen.
 */
export function viewportOf(page: PDFPage): number[] {
  const mb = page.getMediaBox(), cb = page.getCropBox();
  const x0 = Math.max(mb.x, cb.x), y0 = Math.max(mb.y, cb.y);
  const x1 = Math.min(mb.x + mb.width, cb.x + cb.width), y1 = Math.min(mb.y + mb.height, cb.y + cb.height);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let rot = page.getRotation().angle % 360; if (rot < 0) rot += 360;
  const [A, B, C, D] = rot === 90 ? [0, 1, 1, 0] : rot === 180 ? [-1, 0, 0, 1] : rot === 270 ? [0, -1, -1, 0] : [1, 0, 0, -1];
  const ox = A === 0 ? Math.abs(cy - y0) : Math.abs(cx - x0);
  const oy = A === 0 ? Math.abs(cx - x0) : Math.abs(cy - y0);
  return [A, B, C, D, ox - A * cx - C * cy, oy - B * cx - D * cy];
}

/** liegt der Linienzug ganz in einem der Bereiche? (Anzeige-Koordinaten) */
export function pathInAreas(sub: ArrayLike<number>[], areas: number[][]): boolean {
  if (!areas.length) return false;
  return areas.some((poly) => sub.every((f) => { for (let i = 0; i < f.length; i += 2) if (!inside(poly, f[i], f[i + 1])) return false; return true; }));
}

/**
 * PDF ohne die Linien/Flächen der angegebenen Stifte (nur die eine Seite wird geändert).
 * hidden: Stift → Ausnahme-Bereiche (was ganz darin liegt, bleibt sichtbar).
 * Blöcke, die mehrfach vorkommen, werden je Einsatz passend umgeschrieben (z. B. ein Stuhl bleibt, die anderen nicht).
 */
export async function filterPdf(buf: ArrayBuffer, pageIndex: number, hidden: Map<string, number[][]>, vp?: number[]): Promise<Uint8Array> {
  const doc = await open(buf);
  const ctx = doc.context;
  const { page, bytes, res } = pageContent(doc, pageIndex);
  const V = (vp || viewportOf(page)) as Mat;
  const decoded = new Map<string, Uint8Array>();
  const made = new Map<string, { name: string; ref: PDFRef }>();
  let counter = 0;
  const run = (b: Uint8Array, r: PDFDict | undefined, g0: GS, depth: number): Edits => {
    const out: Edits = [];
    walk(doc, b, r, g0, {
      paint(op, g, sub, _closed, s, e, edits) {
        const sa = hidden.get(strokeKey(g)), fa = hidden.get(fillKey(g));
        if (!sa && !fa) return;
        let pts: number[][] | null = null;
        const kept = (areas: number[][]) => {
          if (!areas.length) return false;
          if (!pts) {
            const M = mul(g.ctm, V);
            pts = sub.map((sp) => { const o: number[] = []; for (let i = 0; i < sp.length; i += 2) o.push(M[0] * sp[i] + M[2] * sp[i + 1] + M[4], M[1] * sp[i] + M[3] * sp[i + 1] + M[5]); return o; });
          }
          return pathInAreas(pts, areas);
        };
        const rep = replaceOp(op, !!sa && !kept(sa), !!fa && !kept(fa));
        if (rep != null) edits.push({ s, e, r: rep });
      },
      form(f) {
        if (!f.ref || !f.xo || f.nameAt < 0) return;
        const k = f.ref.toString();
        let fb = decoded.get(k);
        if (!fb) { fb = decode(f.raw); decoded.set(k, fb); }
        const fe = run(fb, f.res, f.g, f.depth);
        if (!fe.length) return; // dieser Einsatz bleibt unverändert
        const sig = k + '|' + fe.map((x) => `${x.s},${x.r}`).join(';');
        let m = made.get(sig);
        if (!m) {
          const ns = ctx.flateStream(applyEdits(fb, fe));
          for (const [kk, v] of f.raw.dict.entries()) {
            const key = kk.asString();
            if (key === '/Length' || key === '/Filter' || key === '/DecodeParms') continue;
            ns.dict.set(kk, v);
          }
          m = { name: `EPs${++counter}`, ref: ctx.register(ns) };
          made.set(sig, m);
        }
        f.xo.set(PDFName.of(m.name), m.ref);
        f.edits.push({ s: f.nameAt, e: f.nameAt + 1 + f.name.length, r: '/' + m.name });
      },
    }, depth, out);
    return out;
  };
  const pageEdits = run(bytes, res, initGS([...ID]), 0);
  if (pageEdits.length) page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(applyEdits(bytes, pageEdits))));
  return doc.save({ updateFieldAppearances: false });
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function inside(f: ArrayLike<number>, x: number, y: number) {
  let c = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const yi = f[i + 1], yj = f[j + 1];
    if ((yi > y) !== (yj > y) && x < ((f[j] - f[i]) * (y - yi)) / (yj - yi) + f[i]) c = !c;
  }
  return c;
}

/** Stift der Linie (oder sonst der kleinsten Fläche) an der Stelle x,y; ausgeblendete Stifte zählen nicht */
export function pickStyle(ana: StyleAnalysis, x: number, y: number, tol: number, hidden: Set<string>): string | null {
  let best: string | null = null, bestD = tol;
  let fillKeyHit: string | null = null, fillArea = Infinity;
  for (const p of ana.paths) {
    const b = p.box;
    if (x < b[0] - tol || x > b[2] + tol || y < b[1] - tol || y > b[3] + tol) continue;
    if (p.s && !hidden.has(p.s)) {
      for (let k = 0; k < p.sub.length; k++) {
        const f = p.sub[k], n = f.length;
        for (let i = 2; i < n; i += 2) {
          const d = segDist(x, y, f[i - 2], f[i - 1], f[i], f[i + 1]);
          if (d < bestD) { bestD = d; best = p.s; }
        }
        if (p.closed[k] && n >= 4) { const d = segDist(x, y, f[n - 2], f[n - 1], f[0], f[1]); if (d < bestD) { bestD = d; best = p.s; } }
      }
    }
    if (p.f && !hidden.has(p.f)) {
      const area = (b[2] - b[0]) * (b[3] - b[1]);
      if (area < fillArea && p.sub.some((f) => f.length >= 6 && inside(f, x, y))) { fillArea = area; fillKeyHit = p.f; }
    }
  }
  return best || fillKeyHit;
}

/** kurze Beschreibung eines Stifts, z. B. „Linie 0,13 mm“ */
export function styleLabel(key: string): string {
  if (key.startsWith('F|')) return 'Fläche';
  const mm = (keyWidth(key) * 25.4) / 72;
  return `Linie ${mm < 0.01 ? 'haarfein' : String(Math.round(mm * 100) / 100).replace('.', ',') + ' mm'}${key.endsWith('|d') ? ' gestrichelt' : ''}`;
}

/** ausgeblendete Stifte aller ausgeschalteten eigenen Ebenen, je mit den Ausnahme-Bereichen ihrer Ebene */
export function hiddenStyleSpec(layers: { keys: string[]; visible: boolean; except?: number[][] }[] | undefined): Map<string, number[][]> {
  const out = new Map<string, number[][]>();
  for (const l of layers || []) if (!l.visible) for (const k of l.keys) out.set(k, [...(out.get(k) || []), ...(l.except || [])]);
  return out;
}
/** kurzer Text, an dem man erkennt, ob sich die ausgeblendeten Ebenen geändert haben */
export const specKey = (spec: Map<string, number[][]>) => (spec.size ? JSON.stringify([...spec].sort((a, b) => (a[0] < b[0] ? -1 : 1))) : '');
export const specFromKey = (key: string) => new Map<string, number[][]>(key ? JSON.parse(key) : []);
