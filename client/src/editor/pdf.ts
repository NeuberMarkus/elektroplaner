// PDF-Anzeige mit PDF.js
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type PdfDoc = pdfjs.PDFDocumentProxy;

export async function loadPdf(data: ArrayBuffer): Promise<PdfDoc> {
  // Kopie übergeben, weil PDF.js den Puffer an den Hintergrund-Thread abgibt
  return pdfjs.getDocument({ data: new Uint8Array(data.slice(0)), isEvalSupported: false }).promise;
}

/** Umrechnung PDF-Koordinaten → Anzeige (Maßstab 1, inkl. Drehung) */
export async function pageTransform(doc: PdfDoc, pageIndex: number): Promise<number[]> {
  const page = await doc.getPage(pageIndex + 1);
  return page.getViewport({ scale: 1 }).transform as number[];
}

/** Größe der Seite in PDF-Punkten (so wie sie angezeigt wird, inkl. Drehung) */
export async function pageSize(doc: PdfDoc, pageIndex: number) {
  const page = await doc.getPage(pageIndex + 1);
  const vp = page.getViewport({ scale: 1 });
  return { width: vp.width, height: vp.height };
}

// ---------------------------------------------------------------- PDF-Ebenen (z. B. AutoCAD-Layer)
export interface PdfLayer { id: string; name: string; defaultVisible: boolean }
/** Sichtbarkeit je Ebenen-Name, nur Abweichungen vom PDF-Standard */
export type LayerVis = Record<string, boolean>;

export async function getPdfLayers(doc: PdfDoc): Promise<PdfLayer[]> {
  try {
    const oc: any = await doc.getOptionalContentConfig();
    const groups = oc?.getGroups?.() || {};
    return Object.entries(groups).map(([id, g]: [string, any]) => ({ id, name: String(g.name ?? id), defaultVisible: !!g.visible }));
  } catch {
    return [];
  }
}

async function ocConfig(doc: PdfDoc, vis?: LayerVis) {
  if (!vis || !Object.keys(vis).length) return undefined;
  const oc: any = await doc.getOptionalContentConfig();
  const groups = oc.getGroups?.() || {};
  for (const [id, g] of Object.entries(groups) as [string, any][]) {
    const v = vis[String(g.name)];
    if (v !== undefined) oc.setVisibility(id, v);
  }
  return oc;
}

/**
 * Seite als Bild rendern. maxPixels begrenzt den Speicher (iPad: max. ca. 16 Mio. Pixel pro Canvas).
 */
export async function renderPage(doc: PdfDoc, pageIndex: number, vis?: LayerVis, maxPixels = 12_000_000, maxScale = 4) {
  const page = await doc.getPage(pageIndex + 1);
  const vp1 = page.getViewport({ scale: 1 });
  const scale = Math.max(0.2, Math.min(maxScale, Math.sqrt(maxPixels / (vp1.width * vp1.height))));
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const oc = await ocConfig(doc, vis);
  await page.render({ canvasContext: ctx, viewport: vp, ...(oc ? { optionalContentConfigPromise: Promise.resolve(oc) } : {}) }).promise;
  return { canvas, width: vp1.width, height: vp1.height };
}

/**
 * Ausschnitt der Seite in hoher Auflösung rendern (für scharfes Hineinzoomen).
 * rect in Anzeige-Punkten. cancel() bricht ab.
 */
export function renderRegion(doc: PdfDoc, pageIndex: number, rect: { x: number; y: number; w: number; h: number }, scale: number, vis?: LayerVis) {
  let task: any = null;
  let cancelled = false;
  const promise = (async () => {
    const page = await doc.getPage(pageIndex + 1);
    if (cancelled) throw new Error('cancelled');
    const vp = page.getViewport({ scale, offsetX: -rect.x * scale, offsetY: -rect.y * scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(rect.w * scale));
    canvas.height = Math.max(1, Math.ceil(rect.h * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const oc = await ocConfig(doc, vis);
    if (cancelled) throw new Error('cancelled');
    task = page.render({ canvasContext: ctx, viewport: vp, ...(oc ? { optionalContentConfigPromise: Promise.resolve(oc) } : {}) });
    await task.promise;
    return { canvas, ...rect };
  })();
  return { promise, cancel: () => { cancelled = true; try { task?.cancel(); } catch { /* egal */ } } };
}

// ---------------------------------------------------------------- Texte der Seite (z. B. Maßzahlen aus dem CAD)
/** Text auf der Seite in Anzeige-Koordinaten: o = Anfang der Grundlinie, dir = Leserichtung, up = nach oben, w/h in pt */
export interface PdfText { str: string; ox: number; oy: number; dir: [number, number]; up: [number, number]; w: number; h: number }

export async function getPageTexts(doc: PdfDoc, pageIndex: number): Promise<PdfText[]> {
  const page = await doc.getPage(pageIndex + 1);
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const out: PdfText[] = [];
  for (const it of tc.items as any[]) {
    const str = String(it.str || '').trim();
    if (!str) continue;
    const m = pdfjs.Util.transform(vp.transform, it.transform);
    const sx = Math.hypot(m[0], m[1]) || 1;
    const h = Math.hypot(m[2], m[3]) || 1;
    // Breite: in Textrichtung, im Seitenmaßstab
    const w = (it.width || str.length * h * 0.6) * (sx / (Math.hypot(it.transform[0], it.transform[1]) || sx));
    out.push({ str, ox: m[4], oy: m[5], dir: [m[0] / sx, m[1] / sx], up: [-m[2] / h, -m[3] / h], w, h });
  }
  return out;
}

/** Ecken eines Textes (für die Hervorhebung) */
export function textCorners(t: PdfText) {
  const [dx, dy] = t.dir, [ux, uy] = t.up;
  const p = (u: number, v: number) => [t.ox + dx * u - ux * v, t.oy + dy * u - uy * v];
  return [...p(0, -0.2 * t.h), ...p(t.w, -0.2 * t.h), ...p(t.w, t.h), ...p(0, t.h)];
}

/**
 * Maßzahl an der Stelle (x,y) lesen. CAD-Schreibweise: „6.27⁵“ (hochgestellte 5 als eigener, kleinerer Text).
 * Ergebnis: Zahl wie geschrieben + vermutete Einheit (mit Komma/Punkt → m, sonst cm).
 */
export function pickDimension(texts: PdfText[], x: number, y: number, tol: number) {
  const local = (t: PdfText, px: number, py: number) => {
    const rx = px - t.ox, ry = py - t.oy;
    return { u: rx * t.dir[0] + ry * t.dir[1], v: -(rx * t.up[0] + ry * t.up[1]) };
  };
  const NUM = /^-?\d+([.,]\d+)?$/;
  let best: { t: PdfText; d: number } | null = null;
  for (const t of texts) {
    if (!NUM.test(t.str)) continue;
    const { u, v } = local(t, x, y);
    const du = u < 0 ? -u : u > t.w ? u - t.w : 0;
    const dv = v < -0.2 * t.h ? -0.2 * t.h - v : v > t.h ? v - t.h : 0;
    const d = Math.hypot(du, dv);
    if (d <= tol && (!best || d < best.d)) best = { t, d };
  }
  if (!best) return null;
  const main = best.t;
  // hochgestellte Ziffer direkt dahinter (kleinere Schrift)?
  let sup: PdfText | null = null;
  for (const t of texts) {
    if (t === main || !/^\d$/.test(t.str) || t.h > main.h * 0.85) continue;
    const { u, v } = local(main, t.ox, t.oy);
    if (u >= main.w - 0.4 * main.h && u <= main.w + 0.9 * main.h && v >= -0.6 * main.h && v <= main.h * 1.2) { sup = t; break; }
  }
  const hasSep = /[.,]/.test(main.str);
  let num = main.str.replace(',', '.');
  if (sup) num = hasSep ? num + sup.str : `${num}.${sup.str}`;
  const value = Number(num);
  if (!Number.isFinite(value) || value <= 0) return null;
  const label = main.str + (sup ? ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'][Number(sup.str)] : '');
  return { value, unit: (hasSep ? 'm' : 'cm') as 'm' | 'cm', label, boxes: [textCorners(main), ...(sup ? [textCorners(sup)] : [])] };
}

/** Seite verkleinert auf eine Leinwand zeichnen (längste Seite = maxSide Pixel); scale = Pixel je Punkt */
export async function renderSmall(doc: PdfDoc, pageIndex: number, maxSide: number) {
  const page = await doc.getPage(pageIndex + 1);
  const vp1 = page.getViewport({ scale: 1 });
  const scale = maxSide / Math.max(vp1.width, vp1.height);
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return { canvas, scale };
}

/** Kleine Vorschau für die Seitenauswahl */
export async function renderThumb(doc: PdfDoc, pageIndex: number, maxSide = 160): Promise<string> {
  return (await renderSmall(doc, pageIndex, maxSide)).canvas.toDataURL('image/png');
}

/** Papierformat erkennen (A0–A4), nur zur Anzeige */
export function paperName(wPt: number, hPt: number) {
  const mm = (p: number) => (p / 72) * 25.4;
  const a = Math.min(mm(wPt), mm(hPt));
  const b = Math.max(mm(wPt), mm(hPt));
  const formats: [string, number, number][] = [['A0', 841, 1189], ['A1', 594, 841], ['A2', 420, 594], ['A3', 297, 420], ['A4', 210, 297]];
  for (const [n, fa, fb] of formats) if (Math.abs(a - fa) < 8 && Math.abs(b - fb) < 8) return `${n} ${wPt > hPt ? 'quer' : 'hoch'}`;
  return `${Math.round(mm(wPt))} × ${Math.round(mm(hPt))} mm`;
}
