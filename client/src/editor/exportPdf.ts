// PDF-Export: Einzeichnungen werden als Vektorgrafik direkt auf die Original-Seite gezeichnet.
// Format (A0–A4), Drehung und Maßstab des Original-PDFs bleiben dadurch exakt erhalten.
import {
  PDFDocument, PDFPage, PDFFont, PDFImage, StandardFonts, rgb, RGB, LineCapStyle,
  pushGraphicsState, popGraphicsState, concatTransformationMatrix,
  PDFName, PDFDict, PDFArray, PDFRef, PDFString, PDFHexString,
} from 'pdf-lib';
import { filterPdf, hiddenStyleSpec } from './pdfStyles';

/** Sichtbarkeit der PDF-Ebenen (CAD-Layer) im exportierten PDF setzen */
function applyLayerVisibility(doc: PDFDocument, ocProps: PDFDict, vis: Record<string, boolean>) {
  if (!Object.keys(vis).length) return;
  const ctx = doc.context;
  const ocgs = ocProps.lookupMaybe(PDFName.of('OCGs'), PDFArray);
  let d = ocProps.lookupMaybe(PDFName.of('D'), PDFDict);
  if (!ocgs) return;
  if (!d) { d = ctx.obj({}); ocProps.set(PDFName.of('D'), d); }
  const refKey = (r: any) => (r instanceof PDFRef ? r.toString() : '');
  const offArr = d.lookupMaybe(PDFName.of('OFF'), PDFArray);
  const off = new Set<string>((offArr ? offArr.asArray() : []).map(refKey));
  const baseOff = d.lookupMaybe(PDFName.of('BaseState'), PDFName)?.toString() === '/OFF';
  const onArr = d.lookupMaybe(PDFName.of('ON'), PDFArray);
  const on = new Set<string>((onArr ? onArr.asArray() : []).map(refKey));
  const finalOff: PDFRef[] = [];
  const finalOn: PDFRef[] = [];
  for (const r of ocgs.asArray()) {
    if (!(r instanceof PDFRef)) continue;
    const g = ctx.lookup(r, PDFDict);
    const n = g.lookup(PDFName.of('Name'));
    const name = n instanceof PDFString || n instanceof PDFHexString ? n.decodeText() : '';
    const defVisible = baseOff ? on.has(r.toString()) : !off.has(r.toString());
    const visible = vis[name] ?? defVisible;
    (visible ? finalOn : finalOff).push(r);
  }
  d.set(PDFName.of('BaseState'), PDFName.of('ON'));
  d.set(PDFName.of('ON'), ctx.obj(finalOn));
  d.set(PDFName.of('OFF'), ctx.obj(finalOff));
  // automatische Druck-/Ansichtsregeln entfernen, damit die Auswahl überall gilt
  d.delete(PDFName.of('AS'));
}
import type { DeviceItem, FrameItem, ImageItem, PartItem, PlanData, Project, RoomItem, Settings, ShapeItem, TextItem, TradeGroup } from '../types';
import { frameGeom, frameShrink, roundRectPath } from './frames';
import { fmtM2, parseScale, polyCentroid, roomArea } from './rooms';
import { dimGeometry } from './shapes';
import { partGeometry, partLabelPos } from './parts';
import { getSymbol, SymbolDef, SYMBOL_BASE, HALO_R, STROKE, LABEL_SIZE, BADGE_SIZE } from '../symbols';
import { textsUpsideDown, uprightTexts } from '../symbolEdit';
import { drawPrims } from '../symbolFill';
import { deviceLabel, hexToRgb01, isActive } from '../util';
import { countItems } from './count';

type Mat = [number, number, number, number, number, number];
const mul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const T = (x: number, y: number): Mat => [1, 0, 0, 1, x, y];
const S = (s: number): Mat => [s, 0, 0, s, 0, 0];
const R = (deg: number): Mat => { const a = (deg * Math.PI) / 180; const c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, 0, 0]; };
const FLIP: Mat = [1, 0, 0, -1, 0, 0];
const chain = (...ms: Mat[]) => ms.reduce((a, b) => mul(a, b));

/** Matrix: Anzeige-Koordinaten (wie im Editor: oben links, y nach unten, in pt) -> PDF-Seitenkoordinaten */
function displayMatrix(page: PDFPage): { M: Mat; W: number; H: number } {
  const rot = (((page.getRotation().angle || 0) % 360) + 360) % 360;
  const { x: cx, y: cy, width: cw, height: ch } = page.getCropBox();
  switch (rot) {
    case 90: return { M: [0, 1, 1, 0, cx, cy], W: ch, H: cw };
    case 180: return { M: [-1, 0, 0, 1, cx + cw, cy], W: cw, H: ch };
    case 270: return { M: [0, -1, -1, 0, cx + cw, cy + ch], W: ch, H: cw };
    default: return { M: [1, 0, 0, -1, cx, cy + ch], W: cw, H: ch };
  }
}

function withMatrix(page: PDFPage, m: Mat, draw: () => void) {
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m));
  draw();
  page.pushOperators(popGraphicsState());
}

/** Zeichen, die die Standardschrift nicht kennt, durch ? ersetzen */
function safe(font: PDFFont, s: string) {
  try { font.encodeText(s); return s; } catch {
    return Array.from(s).map((ch) => { try { font.encodeText(ch); return ch; } catch { return '?'; } }).join('');
  }
}

interface Fonts { regular: PDFFont; bold: PDFFont; images: Map<string, PDFImage> }

/** Text in "Anzeige"-Koordinaten: (x,y) ist die Oberkante der Textzeile */
function textAt(page: PDFPage, M: Mat, x: number, y: number, str: string, size: number, font: PDFFont, color: RGB, rotation = 0) {
  withMatrix(page, chain(M, T(x, y), R(rotation), FLIP), () => {
    page.drawText(safe(font, str), { x: 0, y: -0.81 * size, size, font, color });
  });
}

/** eigene Linienfarbe des Symbols, sonst die der Gruppe */
const lineOf = (sym: SymbolDef, color: RGB) => (sym.line ? rgb(...hexToRgb01(sym.line)) : color);
function drawSymbol(page: PDFPage, sym: SymbolDef, color: RGB, m: Mat, fonts: Fonts, halo: boolean, fillColor?: RGB | null, flip = false) {
  color = lineOf(sym, color);
  if (sym.fill) fillColor = rgb(...hexToRgb01(sym.fill));
  const prims = drawPrims(sym);
  if (halo) withMatrix(page, m, () => page.drawCircle({ x: 0, y: 0, size: HALO_R, color: fillColor || color, opacity: fillColor ? 0.3 : 0.18, borderWidth: 0 }));
  // flip = Symbol steht auf dem Kopf: Texte trotzdem lesbar (wie im Editor)
  for (const p of flip ? uprightTexts(prims) : prims) {
    if ('img' in p) {
      const im = fonts.images.get(p.img);
      if (!im) continue;
      const k = Math.min(p.w / im.width, p.h / im.height);
      const iw = im.width * k, ih = im.height * k;
      withMatrix(page, chain(m, T(p.x + (p.w - iw) / 2, p.y + (p.h + ih) / 2), FLIP), () => page.drawImage(im, { x: 0, y: 0, width: iw, height: ih }));
    } else if ('d' in p) {
      withMatrix(page, mul(m, FLIP), () => page.drawSvgPath(p.d, {
        x: 0, y: 0, ...(p.area ? {} : { borderColor: color, borderWidth: STROKE, borderLineCap: LineCapStyle.Round }),
        color: p.fill === 'color' ? (fillColor || color) : p.fill === 'line' ? color : p.fill === 'white' ? rgb(1, 1, 1)
          : p.fill && /^#[0-9a-f]{6}$/i.test(p.fill) ? rgb(...hexToRgb01(p.fill)) : undefined,
      }));
    } else {
      withMatrix(page, chain(m, T(p.x, p.y), R(flip ? 180 : 0), FLIP), () => {
        const txt = safe(fonts.bold, p.text);
        const w = fonts.bold.widthOfTextAtSize(txt, p.size);
        page.drawText(txt, { x: -w / 2, y: -0.31 * p.size, size: p.size, font: fonts.bold, color });
      });
    }
  }
}

/** Ecke der Planseite: unten rechts, unten links, oben rechts, oben links – 'auto' = freieste Ecke */
export type Corner = 'br' | 'bl' | 'tr' | 'tl';
export const CORNER_LABELS: Record<Corner, string> = { br: 'unten rechts', bl: 'unten links', tr: 'oben rechts', tl: 'oben links' };
export interface Rect { x: number; y: number; w: number; h: number }
export interface OverlayLayout { W: number; H: number; title?: Rect & { corner: Corner }; legend?: Rect & { corner: Corner } }

export interface ExportOptions {
  groupIds: Set<number | null>;
  titleBlock: boolean;
  /** Legende als Kasten auf der Planseite */
  legendOnPlan: boolean;
  titlePos: Corner | 'auto';
  legendPos: Corner | 'auto';
  /** frei verschoben: linke obere Ecke als Anteil der Seite (0…1) – hat Vorrang vor der Ecke */
  titleAt?: { x: number; y: number } | null;
  legendAt?: { x: number; y: number } | null;
  /** Größe von Plankopf und Legende (1 = normal) */
  boxScale: number;
  /** Legende als Zusatzseite */
  legend: boolean;
  bom: boolean;
  texts: boolean;
  labels: boolean;
  halo: boolean;
  rooms: boolean;
  drawings: boolean;
  /** Bilder im Plan (Fotos, Skizzen) – fehlt = ja */
  images?: boolean;
}

export async function exportPlanPdf(args: {
  pdfBytes: ArrayBuffer; pageIndex: number; data: PlanData; groups: TradeGroup[]; options: ExportOptions;
  project: Project; planName: string; settings: Settings; logo: { bytes: ArrayBuffer; type: string } | null; userName: string;
  /** wie viel Plan liegt unter einem Kasten (0…1) – für „automatisch freieste Ecke“ */
  inkAt?: (r: Rect) => number;
}): Promise<{ bytes: Uint8Array; layout: OverlayLayout }> {
  const { data, groups, options } = args;
  // eigene Ebenen (z. B. Möbel), die ausgeblendet sind, aus dem Plan nehmen
  const hidden = hiddenStyleSpec(data.meta.styleLayers);
  const srcBytes = hidden.size ? await filterPdf(args.pdfBytes, args.pageIndex, hidden) : args.pdfBytes;
  const src = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  let out: PDFDocument;
  let page: PDFPage;
  const ocProps = src.catalog.lookupMaybe(PDFName.of('OCProperties'), PDFDict);
  if (ocProps) {
    // PDF mit Ebenen (CAD-Layer): Original-Dokument weiterverwenden, damit die Ebenen erhalten bleiben
    out = src;
    for (let i = out.getPageCount() - 1; i >= 0; i--) if (i !== args.pageIndex) out.removePage(i);
    page = out.getPage(0);
    applyLayerVisibility(out, ocProps, data.meta.pdfLayers || {});
  } else {
    out = await PDFDocument.create();
    [page] = await out.copyPages(src, [args.pageIndex]);
    out.addPage(page);
  }
  out.setTitle(`${args.project.name} – ${args.planName}`);
  out.setCreator('Elektroplaner');

  // Originalinhalt in q/Q einschließen, damit dessen Grafikzustand unsere Zeichnung nicht beeinflusst
  const ctx = out.context;
  const start = ctx.register(ctx.contentStream([pushGraphicsState()]));
  const end = ctx.register(ctx.contentStream([popGraphicsState()]));
  (page.node as any).wrapContentStreams?.(start, end);

  const fonts: Fonts = { regular: await out.embedFont(StandardFonts.Helvetica), bold: await out.embedFont(StandardFonts.HelveticaBold), images: new Map() };
  // eigene Symbolbilder (Stammdaten) vorab einbetten
  for (const it of data.items) {
    if (it.kind !== 'device') continue;
    for (const p of getSymbol(it.symbolId).prims) {
      if ('img' in p && !fonts.images.has(p.img)) {
        try { fonts.images.set(p.img, await out.embedPng(p.img)); } catch { /* Bild defekt → weglassen */ }
      }
    }
  }
  const { M, W, H } = displayMatrix(page);
  const colorOf = (gid: number | null) => {
    const g = groups.find((x) => x.id === gid);
    const [r, gg, b] = hexToRgb01(g?.color || '#222222');
    return rgb(r, gg, b);
  };
  /** Füllfarbe der Gruppe (z. B. Beleuchtung gelb) oder null */
  const fillOfGroup = (gid: number | null) => {
    const f = groups.find((x) => x.id === gid)?.fill;
    if (!f) return null;
    const [r, gg, b] = hexToRgb01(f);
    return rgb(r, gg, b);
  };
  const groupKnown = (gid: number | null) => (groups.some((g) => g.id === gid) ? gid : null);
  const deviceVisible = (it: DeviceItem) => isActive(it) && options.groupIds.has(groupKnown(it.groupId));

  const symbolScale = data.meta.symbolScale || 1;
  const devices = data.items.filter((i): i is DeviceItem => i.kind === 'device').filter(deviceVisible);
  const frames = data.items.filter((i): i is FrameItem => i.kind === 'frame' && isActive(i) && options.groupIds.has(groupKnown(i.groupId)));

  // ---- Bilder (Fotos, Skizzen …) – ganz unten, direkt über dem Plan
  if (options.images !== false && data.layers.images?.visible !== false) {
    const embedded = new Map<number, PDFImage | null>();
    for (const im of data.items.filter((i): i is ImageItem => i.kind === 'image' && isActive(i) && i.imageId > 0)) {
      if (!embedded.has(im.imageId)) {
        let e: PDFImage | null = null;
        try {
          const res = await fetch(`/api/plan-images/${im.imageId}`, { credentials: 'same-origin' });
          if (res.ok) {
            const bytes = new Uint8Array(await res.arrayBuffer());
            e = bytes[0] === 0x89 ? await out.embedPng(bytes) : await out.embedJpg(bytes);
          }
        } catch { /* Bild nicht ladbar → weglassen */ }
        embedded.set(im.imageId, e);
      }
      const e = embedded.get(im.imageId);
      if (!e) continue;
      // Mitte (x,y), gedreht; im gespiegelten Rahmen liegt die Bildunterkante bei -h/2
      withMatrix(page, chain(M, T(im.x, im.y), R(im.rotation || 0), FLIP), () => {
        page.drawImage(e, { x: -im.w / 2, y: -im.h / 2, width: im.w, height: im.h, opacity: Math.max(0.1, Math.min(1, im.opacity ?? 1)) });
        if (im.border) page.drawRectangle({ x: -im.w / 2, y: -im.h / 2, width: im.w, height: im.h, borderColor: rgb(0.2, 0.2, 0.2), borderWidth: 0.6 });
      });
    }
  }

  // ---- Umzeichnungen (Abdeckungen zuerst, dann Wände/Linien/Formen) – unter Räumen und Betriebsmitteln
  if (options.drawings && data.layers.bau?.visible !== false) {
    const shapes = data.items.filter((i): i is ShapeItem => i.kind === 'shape' && isActive(i) && i.points.length >= 4);
    const col = (h: string) => { const [r, g, b] = hexToRgb01(h); return rgb(r, g, b); };
    const coverFirst = (x: ShapeItem) => x.shape === 'cover' || x.shape === 'coverfree' || x.shape === 'coverround';
    for (const s of [...shapes.filter(coverFirst), ...shapes.filter((x) => !coverFirst(x))]) {
      if (s.shape === 'coverfree') {
        // Freihand-Abdeckung: geschlossene weiße Fläche ohne Rand
        let d = '';
        for (let i = 0; i < s.points.length; i += 2) d += `${i ? 'L' : 'M'} ${s.points[i]} ${s.points[i + 1]} `;
        withMatrix(page, mul(chain(M, T(s.x, s.y)), FLIP), () => page.drawSvgPath(d + 'Z', { x: 0, y: 0, color: rgb(1, 1, 1) }));
        continue;
      }
      const dash = s.dash ? [Math.max(3, 4 * s.width), Math.max(2, 3 * s.width)] : undefined;
      if (s.shape === 'rect' || s.shape === 'cover' || s.shape === 'ellipse' || s.shape === 'coverround') {
        const [x1, y1, x2, y2] = s.points;
        const x = s.x + Math.min(x1, x2), y = s.y + Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
        const isCov = s.shape === 'cover' || s.shape === 'coverround';
        const fill = isCov ? rgb(1, 1, 1) : s.fill ? col(s.fill) : undefined;
        const border = isCov || !s.stroke || s.width <= 0 ? undefined : col(s.stroke);
        if (s.shape === 'ellipse' || s.shape === 'coverround') {
          withMatrix(page, chain(M, T(x + w / 2, y + h / 2)), () => page.drawEllipse({
            x: 0, y: 0, xScale: w / 2, yScale: h / 2, color: fill, borderColor: border, borderWidth: border ? s.width : 0, borderDashArray: dash,
          }));
        } else {
          withMatrix(page, mul(chain(M, T(x, y)), FLIP), () => page.drawSvgPath(`M 0 0 L ${w} 0 L ${w} ${h} L 0 ${h} Z`, {
            x: 0, y: 0, color: fill, borderColor: border, borderWidth: border ? s.width : 0, borderDashArray: dash,
          }));
        }
        continue;
      }
      let d = '';
      for (let i = 0; i < s.points.length; i += 2) d += `${i ? 'L' : 'M'} ${s.points[i]} ${s.points[i + 1]} `;
      if (s.closed) d += 'Z';
      if (s.shape === 'dim') {
        const c = col(s.stroke);
        const fs = 10 * symbolScale;
        const g = dimGeometry(s.points, parseScale(data.meta.massstab), fs, data.meta.unit || 'm');
        for (const t of g.ticks) d += `M ${t[0]} ${t[1]} L ${t[2]} ${t[3]} `;
        withMatrix(page, mul(chain(M, T(s.x, s.y)), FLIP), () => page.drawSvgPath(d, { x: 0, y: 0, borderColor: c, borderWidth: s.width }));
        for (const l of g.labels) {
          const f = l.bold ? fonts.bold : fonts.regular;
          const txt = safe(f, l.text);
          const w = f.widthOfTextAtSize(txt, fs);
          textAt(page, chain(M, T(s.x + l.x, s.y + l.y), R(l.rot)), -w / 2, -fs * 1.25, txt, fs, f, c);
        }
        continue;
      }
      withMatrix(page, mul(chain(M, T(s.x, s.y)), FLIP), () => page.drawSvgPath(d, {
        x: 0, y: 0, borderColor: col(s.stroke), borderWidth: s.width, borderDashArray: dash,
        // geschlossener Linienzug mit Füllung (z. B. gedrehtes Rechteck)
        color: s.closed && s.fill && s.shape !== 'wall' ? col(s.fill) : undefined,
        borderLineCap: s.shape === 'wall' ? LineCapStyle.Projecting : LineCapStyle.Round,
      }));
    }
    // Bauteile (Türen, Fenster, Treppen) nach den Wänden: die weiße Öffnung schneidet die Wand
    for (const p of data.items.filter((i): i is PartItem => i.kind === 'part' && isActive(i))) {
      const m = chain(M, T(p.x, p.y), R(p.rotation || 0));
      const c = col(p.stroke || '#222222');
      for (const pr of partGeometry(p)) {
        let d = '';
        for (let i = 0; i < pr.pts.length; i += 2) d += `${i ? 'L' : 'M'} ${pr.pts[i]} ${pr.pts[i + 1]} `;
        if (pr.closed) d += 'Z';
        withMatrix(page, mul(m, FLIP), () => page.drawSvgPath(d, {
          x: 0, y: 0, color: pr.white ? rgb(1, 1, 1) : undefined,
          borderColor: pr.w > 0 ? c : undefined, borderWidth: pr.w, borderDashArray: pr.dash ? [3, 2] : undefined,
        }));
      }
      if (p.label) {
        const lp = partLabelPos(p);
        const fs = 9 * symbolScale;
        const ly = lp.y + (p.flipY ? -1 : 1) * fs * 0.9;
        const a = ((p.rotation || 0) * Math.PI) / 180;
        const wx = p.x + lp.x * Math.cos(a) - ly * Math.sin(a), wy = p.y + lp.x * Math.sin(a) + ly * Math.cos(a);
        const txt = safe(fonts.regular, p.label);
        const tw = fonts.regular.widthOfTextAtSize(txt, fs);
        textAt(page, M, wx - tw / 2, wy - fs / 2, txt, fs, fonts.regular, c);
      }
    }
  }

  // ---- Räume (unter den Betriebsmitteln)
  if (options.rooms && data.layers.rooms?.visible !== false) {
    const scale = parseScale(data.meta.massstab);
    for (const r of data.items.filter((i): i is RoomItem => i.kind === 'room' && isActive(i) && i.points.length >= 6)) {
      const [cr, cg, cb] = hexToRgb01(r.color);
      const color = rgb(cr, cg, cb);
      let d = '';
      for (let i = 0; i < r.points.length; i += 2) d += `${i ? 'L' : 'M'} ${r.points[i]} ${r.points[i + 1]} `;
      d += 'Z';
      withMatrix(page, mul(chain(M, T(r.x, r.y)), FLIP), () => page.drawSvgPath(d, {
        x: 0, y: 0, color, opacity: 0.08, borderColor: color, borderWidth: Math.max(1.2, 1.2 * symbolScale),
      }));
      const c = polyCentroid(r.points);
      const fs = 10 * symbolScale;
      const area = roomArea(r, scale);
      const l1 = safe(fonts.bold, r.name || '');
      const l2 = area != null ? safe(fonts.regular, fmtM2(area)) : '';
      const w1 = fonts.bold.widthOfTextAtSize(l1, fs), w2 = l2 ? fonts.regular.widthOfTextAtSize(l2, fs * 0.8) : 0;
      const bw = Math.max(w1, w2) + fs, bh = l2 ? fs * 2.3 : fs * 1.4;
      const cx = r.x + c.x, cy = r.y + c.y;
      withMatrix(page, chain(M, T(cx - bw / 2, cy - bh / 2), FLIP), () => page.drawRectangle({ x: 0, y: -bh, width: bw, height: bh, color: rgb(1, 1, 1), opacity: 0.75, borderWidth: 0 }));
      textAt(page, M, cx - w1 / 2, cy - bh / 2 + (l2 ? fs * 0.2 : fs * 0.2), l1, fs, fonts.bold, color);
      if (l2) textAt(page, M, cx - w2 / 2, cy - bh / 2 + fs * 1.3, l2, fs * 0.8, fonts.regular, color);
    }
  }

  // ---- Rahmen (unter den Betriebsmitteln)
  if (data.layers.devices.visible) {
    for (const f of frames) {
      const g = frameGeom(f, data.items, symbolScale);
      withMatrix(page, mul(chain(M, T(g.x, g.y), R(g.rot)), FLIP), () => page.drawSvgPath(roundRectPath(g.w, g.h, g.r), {
        x: 0, y: 0, borderColor: colorOf(groupKnown(f.groupId)), borderWidth: STROKE * SYMBOL_BASE * symbolScale * (f.scale || 1),
      }));
    }
  }

  // ---- Betriebsmittel
  if (data.layers.devices.visible) {
    // im Rahmen etwas kleiner (wie im Editor)
    const shrink = frameShrink(data.items, symbolScale);
    for (const it of devices) {
      const sym = getSymbol(it.symbolId);
      const color = lineOf(sym, colorOf(groupKnown(it.groupId)));
      const s = SYMBOL_BASE * (it.scale || 1) * symbolScale;
      drawSymbol(page, sym, color, chain(M, T(it.x, it.y), R(it.rotation || 0), S(s * (shrink.get(it.id) ?? 1))), fonts, options.halo, fillOfGroup(groupKnown(it.groupId)), textsUpsideDown(it.rotation));
      if (it.count > 1) {
        const txt = String(it.count);
        const fs = BADGE_SIZE * s;
        const w = fonts.bold.widthOfTextAtSize(txt, fs);
        textAt(page, M, it.x - (HALO_R + 2) * s - w, it.y - HALO_R * s, txt, fs, fonts.bold, color);
      }
      const label = deviceLabel(it);
      if (options.labels && data.meta.showLabels && it.showLabel && label) {
        textAt(page, M, it.x + (HALO_R + 2) * s, it.y - HALO_R * s, label, LABEL_SIZE * s, fonts.regular, color);
      }
    }
  }

  // ---- Texte
  if (options.texts && data.layers.texts.visible) {
    for (const it of data.items.filter((i): i is TextItem => i.kind === 'text' && isActive(i))) {
      const [r, g, b] = hexToRgb01(it.color);
      const lines = String(it.text || '').split('\n');
      withMatrix(page, chain(M, T(it.x, it.y), R(it.rotation || 0), FLIP), () => {
        lines.forEach((ln, i) => {
          page.drawText(safe(fonts.regular, ln), { x: 0, y: -(i * 1.2 * it.fontSize + 0.91 * it.fontSize), size: it.fontSize, font: fonts.regular, color: rgb(r, g, b) });
        });
      });
    }
  }

  // ---- Plankopf und Legende auf der Planseite
  const rows = countItems([...devices, ...frames], groups);
  const k = Math.max(0.6, Math.min(3, Math.min(W, H) / 842)) * (options.boxScale || 1);
  const legend = options.legendOnPlan ? measureLegend(rows, fonts, H / k) : null;
  const layout = placeOverlays(W, H, k, options.titleBlock ? { w: TB_W, h: TB_H } : null, legend, options.titlePos, options.legendPos, args.inkAt,
    options.titleAt, options.legendAt);
  if (layout.legend && legend) drawLegendBox(page, M, layout.legend, k, legend, fonts, colorOf, fillOfGroup);
  if (layout.title) await drawTitleBlock(out, page, M, layout.title, k, fonts, args);

  // ---- Legende / Stückliste als Zusatzseite(n)
  if (options.legend || options.bom) drawListPages(out, rows, fonts, options, args, colorOf, fillOfGroup);

  return { bytes: await out.save(), layout };
}

// ---------------------------------------------------------------- Plankopf/Legende platzieren
const TB_W = 270, TB_H = 112, MARGIN = 14, GAP = 6;

function cornerRect(W: number, H: number, k: number, c: Corner, w: number, h: number): Rect {
  const x = c === 'br' || c === 'tr' ? W - (MARGIN + w) * k : MARGIN * k;
  const y = c === 'br' || c === 'bl' ? H - (MARGIN + h) * k : MARGIN * k;
  return { x, y, w: w * k, h: h * k };
}
/** Legende in der gleichen Ecke wie der Plankopf: darüber (unten) bzw. darunter (oben) */
function stackRect(title: Rect, c: Corner, k: number, W: number, w: number, h: number): Rect {
  const x = c === 'br' || c === 'tr' ? title.x + title.w - w * k : title.x;
  const y = c === 'br' || c === 'bl' ? title.y - GAP * k - h * k : title.y + title.h + GAP * k;
  return { x: Math.max(0, Math.min(W - w * k, x)), y, w: w * k, h: h * k };
}
const CORNERS: Corner[] = ['br', 'tr', 'bl', 'tl'];

function placeOverlays(W: number, H: number, k: number, tb: { w: number; h: number } | null, lg: { w: number; h: number } | null,
  tPos: Corner | 'auto', lPos: Corner | 'auto', inkAt?: (r: Rect) => number,
  tAt?: { x: number; y: number } | null, lAt?: { x: number; y: number } | null): OverlayLayout {
  const ink = (r: Rect) => (inkAt ? inkAt(r) : 0);
  const out: OverlayLayout = { W, H };
  /** frei verschobener Kasten: bleibt ganz auf der Seite; „corner“ = nächstgelegene Ecke */
  const free = (at: { x: number; y: number }, w: number, h: number): Rect & { corner: Corner } => {
    const x = Math.max(0, Math.min(W - w, at.x * W)), y = Math.max(0, Math.min(H - h, at.y * H));
    const right = x + w / 2 > W / 2, bottom = y + h / 2 > H / 2;
    return { x, y, w, h, corner: bottom ? (right ? 'br' : 'bl') : (right ? 'tr' : 'tl') };
  };
  if (tb && tAt) out.title = free(tAt, tb.w * k, tb.h * k);
  else if (tb) {
    // automatisch: Ecke mit am wenigsten Plan darunter (bei Gleichstand unten rechts)
    const c = tPos !== 'auto' ? tPos : CORNERS.reduce((best, c2) => (ink(cornerRect(W, H, k, c2, tb.w, tb.h)) < ink(cornerRect(W, H, k, best, tb.w, tb.h)) - 0.002 ? c2 : best), 'br' as Corner);
    out.title = { ...cornerRect(W, H, k, c, tb.w, tb.h), corner: c };
  }
  if (lg && lAt) out.legend = free(lAt, lg.w * k, lg.h * k);
  else if (lg) {
    const rectFor = (c: Corner) => (out.title && !tAt && out.title.corner === c ? stackRect(out.title, c, k, W, lg.w, lg.h) : cornerRect(W, H, k, c, lg.w, lg.h));
    const fits = (r: Rect) => r.y >= 0 && r.y + r.h <= H;
    const cost = (c: Corner) => { const r = rectFor(c); return fits(r) ? ink(r) : 1; };
    const c = lPos !== 'auto' ? lPos : CORNERS.reduce((best, c2) => (cost(c2) < cost(best) - 0.002 ? c2 : best), (out.title?.corner || 'br') as Corner);
    out.legend = { ...rectFor(c), corner: c };
  }
  return out;
}

// ---------------------------------------------------------------- Legende als Kasten auf dem Plan
interface LegendMeasure { w: number; h: number; cols: number; perCol: number; colW: number; rows: { r: ReturnType<typeof countItems>[number]; text: string }[] }
const LG = { pad: 6, head: 15, row: 13, font: 6.5, sym: 0.27, textX: 17, maxColW: 175 };

function measureLegend(rows: ReturnType<typeof countItems>, fonts: Fonts, hUnits: number): LegendMeasure {
  // je Symbol und Gruppe eine Zeile
  const seen = new Set<string>();
  const uniq = rows.filter((r) => { const key = `${r.symbolId}|${r.groupId}`; if (seen.has(key)) return false; seen.add(key); return true; });
  const symCount = new Map<string, number>();
  for (const r of uniq) symCount.set(r.symbolId, (symCount.get(r.symbolId) || 0) + 1);
  const fit = (s: string) => {
    let t = safe(fonts.regular, s);
    const max = LG.maxColW - LG.textX - 6;
    if (fonts.regular.widthOfTextAtSize(t, LG.font) <= max) return t;
    while (t.length > 3 && fonts.regular.widthOfTextAtSize(t + '…', LG.font) > max) t = t.slice(0, -1);
    return safe(fonts.regular, t + '…');
  };
  const list = uniq.map((r) => ({ r, text: fit((symCount.get(r.symbolId) || 0) > 1 && r.groupName ? `${r.name} (${r.groupName})` : r.name) }));
  if (!list.length) list.push({ r: null as any, text: 'Keine Betriebsmittel' });
  // höchstens knapp die halbe Seitenhöhe, sonst weitere Spalten
  const maxRows = Math.max(5, Math.floor((hUnits * 0.45 - LG.head - LG.pad * 1.5) / LG.row));
  const cols = Math.ceil(list.length / maxRows);
  const perCol = Math.ceil(list.length / cols);
  const tw = Math.max(...list.map((x) => fonts.regular.widthOfTextAtSize(x.text, LG.font)), fonts.bold.widthOfTextAtSize('Legende', 8.5));
  const colW = Math.min(LG.maxColW, LG.textX + tw + 8);
  return { w: LG.pad * 2 + cols * colW, h: LG.pad + LG.head + perCol * LG.row + LG.pad * 0.5, cols, perCol, colW, rows: list };
}

function drawLegendBox(page: PDFPage, M: Mat, r: Rect, k: number, lg: LegendMeasure, fonts: Fonts, colorOf: (g: number | null) => RGB, fillOfGroup: (g: number | null) => RGB | null) {
  const L = chain(M, T(r.x, r.y), S(k));
  const black = rgb(0, 0, 0);
  withMatrix(page, chain(L, T(0, lg.h), FLIP), () => page.drawRectangle({ x: 0, y: 0, width: lg.w, height: lg.h, color: rgb(1, 1, 1), borderColor: black, borderWidth: 0.8 }));
  textAt(page, L, LG.pad, LG.pad - 1, 'Legende', 8.5, fonts.bold, black);
  withMatrix(page, L, () => page.drawLine({ start: { x: 0, y: LG.pad + 11 }, end: { x: lg.w, y: LG.pad + 11 }, thickness: 0.5, color: black }));
  lg.rows.forEach((x, i) => {
    const col = Math.floor(i / lg.perCol), row = i % lg.perCol;
    const x0 = LG.pad + col * lg.colW, mid = LG.pad + LG.head + row * LG.row + LG.row / 2;
    if (x.r) drawSymbol(page, getSymbol(x.r.symbolId), colorOf(x.r.groupId), chain(L, T(x0 + 7, mid), S(LG.sym)), fonts, false, fillOfGroup(x.r.groupId));
    textAt(page, L, x0 + LG.textX, mid - LG.font * 0.55, x.text, LG.font, fonts.regular, black);
  });
}

async function drawTitleBlock(out: PDFDocument, page: PDFPage, M: Mat, r: Rect, k: number, fonts: Fonts, args: any) {
  const { project, planName, settings, logo, data, userName } = args;
  const bw = TB_W, bh = TB_H;
  const black = rgb(0, 0, 0);
  const grey = rgb(0.35, 0.35, 0.35);
  const L = chain(M, T(r.x, r.y), S(k)); // y nach unten, Ursprung oben links im Kasten
  let logoImg: any = null;
  if (logo) {
    try { logoImg = logo.type.includes('png') ? await out.embedPng(logo.bytes) : await out.embedJpg(logo.bytes); } catch { logoImg = null; }
  }
  // Rahmen
  withMatrix(page, chain(L, T(0, bh), FLIP), () => {
    page.drawRectangle({ x: 0, y: 0, width: bw, height: bh, color: rgb(1, 1, 1), borderColor: black, borderWidth: 0.8 });
    page.drawLine({ start: { x: 0, y: bh - 40 }, end: { x: bw, y: bh - 40 }, thickness: 0.5, color: black });
    page.drawLine({ start: { x: 0, y: 30 }, end: { x: bw, y: 30 }, thickness: 0.5, color: black });
    let x = 0;
    for (const w of [120, 50, 60]) { x += w; page.drawLine({ start: { x, y: 0 }, end: { x, y: 30 }, thickness: 0.5, color: black }); }
    if (logoImg) {
      const maxW = 80, maxH = 32;
      const sc = Math.min(maxW / logoImg.width, maxH / logoImg.height);
      page.drawImage(logoImg, { x: 5, y: bh - 36, width: logoImg.width * sc, height: logoImg.height * sc });
    }
  });
  const tx = logoImg ? 92 : 6;
  textAt(page, L, tx, 5, settings.companyName || '', 9, fonts.bold, black);
  const addr = String(settings.companyAddress || '').replace(/\s*\n\s*/g, ', ');
  textAt(page, L, tx, 17, addr, 6.5, fonts.regular, grey);
  textAt(page, L, tx, 26, settings.companyPhone || '', 6.5, fonts.regular, grey);

  textAt(page, L, 6, 45, project.name || '', 10, fonts.bold, black);
  textAt(page, L, 6, 58, [project.number && `Projekt-Nr. ${project.number}`, project.customer && `Kunde: ${project.customer}`].filter(Boolean).join('   ·   '), 7, fonts.regular, black);
  textAt(page, L, 6, 68, String(project.address || '').replace(/\s*\n\s*/g, ', '), 7, fonts.regular, black);

  const cells: [string, string, number][] = [
    ['Plan', planName, 0], ['Maßstab', data.meta.massstab || '', 120], ['Datum', new Date().toLocaleDateString('de-DE'), 170], ['Index / Bearb.', [data.meta.index, userName].filter(Boolean).join(' · '), 230],
  ];
  for (const [label, val, x] of cells) {
    textAt(page, L, x + 3, bh - 28, label, 5.5, fonts.regular, grey);
    textAt(page, L, x + 3, bh - 18, val, label === 'Index / Bearb.' ? 6 : 8, fonts.bold, black);
  }
}

function drawListPages(out: PDFDocument, rows: ReturnType<typeof countItems>, fonts: Fonts, options: ExportOptions, args: any, colorOf: (g: number | null) => RGB, fillOfGroup: (g: number | null) => RGB | null) {
  const PW = 595.28, PH = 841.89;
  const M: Mat = [1, 0, 0, -1, 0, PH];
  const black = rgb(0, 0, 0), grey = rgb(0.4, 0.4, 0.4);
  const title = options.legend && options.bom ? 'Legende und Stückliste' : options.legend ? 'Legende' : 'Stückliste';
  const rowH = options.legend ? 22 : 15;
  let page: PDFPage | null = null;
  let y = 0;
  const newPage = () => {
    page = out.addPage([PW, PH]);
    textAt(page, M, 40, 36, title, 16, fonts.bold, black);
    textAt(page, M, 40, 58, `${args.project.name} – ${args.planName}`, 9, fonts.regular, grey);
    y = 84;
    const cols: [string, number][] = [];
    if (options.legend) cols.push(['Symbol', 40]);
    cols.push(['Betriebsmittel', options.legend ? 90 : 40], ['Gruppe', 330]);
    if (options.bom) cols.push(['Symbole', 440], ['Stück', 500]);
    for (const [t, x] of cols) textAt(page, M, x, y, t, 8, fonts.bold, black);
    y += 14;
    withMatrix(page, M, () => page!.drawLine({ start: { x: 40, y }, end: { x: PW - 40, y }, thickness: 0.6, color: black }));
    y += 6;
  };
  newPage();
  let total = 0, totalSym = 0;
  for (const r of rows) {
    if (y + rowH > PH - 50) newPage();
    const p = page!;
    const color = colorOf(r.groupId);
    const mid = y + rowH / 2;
    if (options.legend) drawSymbol(p, getSymbol(r.symbolId), color, chain(M, T(58, mid), S(0.42)), fonts, false, fillOfGroup(r.groupId));
    const extra = [r.manufacturer, r.articleNo && `Art.-Nr. ${r.articleNo}`].filter(Boolean).join(' · ');
    const ty = mid - (extra ? 8 : 4.5);
    textAt(p, M, options.legend ? 90 : 40, ty, r.name, 9, fonts.regular, black);
    if (extra) textAt(p, M, options.legend ? 90 : 40, ty + 11, extra, 7, fonts.regular, grey);
    textAt(p, M, 330, ty, r.groupName, 9, fonts.regular, color);
    if (options.bom) {
      textAt(p, M, 440, ty, String(r.symbols), 9, fonts.regular, black);
      textAt(p, M, 500, ty, String(r.qty), 9, fonts.bold, black);
    }
    total += r.qty; totalSym += r.symbols;
    y += rowH;
  }
  if (options.bom) {
    if (y + 24 > PH - 50) newPage();
    withMatrix(page!, M, () => page!.drawLine({ start: { x: 40, y: y + 4 }, end: { x: PW - 40, y: y + 4 }, thickness: 0.6, color: black }));
    textAt(page!, M, options.legend ? 90 : 40, y + 10, 'Gesamt', 9, fonts.bold, black);
    textAt(page!, M, 440, y + 10, String(totalSym), 9, fonts.bold, black);
    textAt(page!, M, 500, y + 10, String(total), 9, fonts.bold, black);
  }
  if (!rows.length) textAt(page!, M, 40, y + 10, 'Keine Betriebsmittel in den gewählten Gruppen.', 9, fonts.regular, grey);
}
