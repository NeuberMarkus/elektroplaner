import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Stage, Layer, Group, Path, Text, Circle, Rect, Image as KImage, Transformer, Line, Ellipse, Shape } from 'react-konva';
import type Konva from 'konva';
import { api } from '../api';
import type { Article, DeviceItem, FrameItem, ImageItem, Item, LayerKey, PartItem, PartType, PlanData, Project, RoomItem, ShapeItem, ShapeType, StyleLayer, Template, TextItem, TradeGroup, User } from '../types';
import { isImageFile, planImage, prepareImage } from './images';
import { deviceRelBox, devicePitch, frameCorners, frameGeom,frameMembers, frameShrink, frameSlots, inFrame, isFrame, relayoutFrame, stackGap, syncFrames } from './frames';
import { PART_DEFAULT_CM, PART_ICONS, PART_LABELS, PART_ORDER, PART_SHORT, PART_WIDTHS_CM, STAIR_LEN_CM, STAIR_STEPS, isPart, isWallPart, partBounds, partGeometry, partLabelPos } from './parts';
import { absPoints, activeRooms, fmtM, fmtM2, isRoom, parseScale, polyCentroid, polyPerimeter, ptToM, roomArea, roomOf, sortRoomsByName } from './rooms';
import { SHAPE_LABELS, UNIT_FACTOR, WALL_PRESETS, WALL_THICK_CM, absShapePoints, arcThrough, dimGeometry, fmtLenPt, fmtUnit, isBoxShape, isCover, isRoundBox, isShape, type LenUnit, makeShapeGeometry, polylineLength, projectOnSegment, pointInPoly, polyTouchesPath, rotateShape, shapeMainAngle, shapeTouchesBox, shapeTouchesPath, simplify } from './shapes';
import { polyArea } from './rooms';
import { ARTICLE_INFO, CATEGORIES, SYMBOLS, getSymbol, SYMBOL_BASE, HALO_R, STROKE, LABEL_SIZE, BADGE_SIZE, FRAME_MAX, fillOf, frameSymbolId, isCadCategory, isOwnChanged, libraryReady, type SymbolDef } from '../symbols';
import { can, deviceLabel, findGroup, fmtDate, groupKey, markCentered, normalizePlanData, uid, ROLE_LABELS, ROOM_COLOR, isActive } from '../util';
import { loadPdf, renderPage, renderRegion, getPdfLayers, paperName, getPageTexts, pickDimension, pageTransform } from './pdf';
import { analyzePage, filterPdf, hiddenStyleSpec, keyColor, pathInAreas, pickStyle, specFromKey, specKey, styleLabel } from './pdfStyles';
import type { StyleAnalysis } from './pdfStyles';
import type { PdfDoc, PdfLayer, PdfText } from './pdf';
import SymbolPreview from '../components/SymbolPreview';
import { textsUpsideDown, uprightTexts } from '../symbolEdit';
import { drawPrims } from '../symbolFill';
import CountPanel from './CountPanel';
import { countItems } from './count';
import ExportDialog from './ExportDialog';
import VersionsDialog from './VersionsDialog';

type Tool = { kind: 'select' } | { kind: 'pan' } | { kind: 'text' } | { kind: 'room' } | { kind: 'place'; symbolId: string } | { kind: 'draw'; shape: ShapeType }
  | { kind: 'measure'; mode: 'len' | 'area' } | { kind: 'calib' } | { kind: 'tpl'; id: number } | { kind: 'part'; part: PartType }
  | { kind: 'frame'; fach: number; orient: 'h' | 'v' }
  /** Linien im Plan antippen → eigene Ebene (gleicher Stift); layerId = vorhandene Ebene bearbeiten */
  | { kind: 'stylepick'; layerId?: string };
/** Vorgaben für neue Bauteile (werden auf dem Gerät gemerkt): Breiten in cm je Art, Treppenlänge, Stufen */
interface PartStyle { cm: Record<PartType, number>; stairLenCm: number; steps: number; spiralSteps: number }
const DEFAULT_PART_STYLE: PartStyle = { cm: { ...PART_DEFAULT_CM }, stairLenCm: STAIR_LEN_CM, steps: STAIR_STEPS, spiralSteps: 14 };
/** Vorschau/Platz eines neuen Bauteils */
interface PartPlace { x: number; y: number; rot: number; depth: number | null; flipY: boolean; snapped: boolean; width?: number; steps?: number }
/** übliche Maßstäbe – beim Ermitteln wird ein naheliegender vorgeschlagen */
const STD_SCALES = [1, 2, 5, 10, 20, 25, 50, 75, 100, 125, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
/** Zeichenstil für neue Umzeichnungen (wird auf dem Gerät gemerkt) */
interface DrawStyle { wallColor: string; wallCm: number; stroke: string; width: number; dash: boolean; fill: 'none' | 'white' | 'color' }
const DEFAULT_STYLE: DrawStyle = { wallColor: '#d32f2f', wallCm: 24, stroke: '#d32f2f', width: 1, dash: false, fill: 'none' };
/** Wandstärke cm ↔ pt (ohne Maßstab wird 1:50 angenommen) */
const cmToPt = (cm: number, scale: number) => (cm / 100) / ptToM(scale || 50);
const ptToCm = (pt: number, scale: number) => Math.round(pt * ptToM(scale || 50) * 1000) / 10;
const dashOf = (w: number) => [Math.max(3, 4 * w), Math.max(2, 3 * w)];
type Tab = 'props' | 'groups' | 'count' | 'layers' | 'review';
interface View { x: number; y: number; scale: number }

const MIN_SCALE = 0.05;
const MAX_SCALE = 40;
/** Einrast-Schritte beim Drehen (0 = frei) */
const ROT_STEPS = [1, 5, 15, 45, 90, 0];
const rotSnaps = (step: number) => (step > 0 ? Array.from({ length: Math.round(360 / step) }, (_, i) => i * step) : []);
/** Auswahl „Einrasten beim Drehen“ */
function RotStepSelect({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <label className="check small" title="In welchen Schritten der runde Dreh-Griff einrastet (auch Taste R und die ⟲/⟳-Knöpfe)">
      Einrasten
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ width: 'auto', marginLeft: 4 }}>
        {ROT_STEPS.map((s) => <option key={s} value={s}>{s ? `${s}°` : 'frei'}</option>)}
      </select>
    </label>
  );
}
const norm360 = (r: number) => ((Math.round(r * 10) / 10) % 360 + 360) % 360;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ---- Drehen um einen Punkt (mehrere Teile gemeinsam, Text um seine Mitte)
let measureCtx: CanvasRenderingContext2D | null = null;
/** Größe eines Textes (pt) wie im Plan gezeichnet (Arial, Zeilenhöhe 1,2) */
function textSize(t: Pick<TextItem, 'text' | 'fontSize'>) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  const lines = (t.text || ' ').split('\n');
  let w = 0;
  if (measureCtx) { measureCtx.font = `${t.fontSize}px Arial, Helvetica, sans-serif`; for (const l of lines) w = Math.max(w, measureCtx.measureText(l).width); }
  else w = Math.max(...lines.map((l) => l.length)) * t.fontSize * 0.55;
  return { w, h: lines.length * t.fontSize * 1.2 };
}
const rotAround = (x: number, y: number, cx: number, cy: number, deg: number) => {
  const r = (deg * Math.PI) / 180, co = Math.cos(r), si = Math.sin(r);
  return { x: cx + (x - cx) * co - (y - cy) * si, y: cy + (x - cx) * si + (y - cy) * co };
};
/** Ausdehnung eines Teils im Plan (pt) */
function itemBox(it: Item, symbolScale: number): { x1: number; y1: number; x2: number; y2: number } {
  const ofPts = (p: number[]) => {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (let i = 0; i < p.length; i += 2) { x1 = Math.min(x1, p[i]); x2 = Math.max(x2, p[i]); y1 = Math.min(y1, p[i + 1]); y2 = Math.max(y2, p[i + 1]); }
    return { x1, y1, x2, y2 };
  };
  const corners = (x0: number, y0: number, w: number, h: number, ox: number, oy: number, rot: number) =>
    ofPts([[0, 0], [w, 0], [w, h], [0, h]].flatMap(([a, b]) => { const p = rotAround(x0 + a - ox, y0 + b - oy, x0, y0, rot); return [p.x, p.y]; }));
  switch (it.kind) {
    case 'shape': return ofPts(absShapePoints(it));
    case 'room': return ofPts(absPoints(it));
    case 'device': { const b = deviceRelBox(it, symbolScale); return { x1: it.x + b.x1, y1: it.y + b.y1, x2: it.x + b.x2, y2: it.y + b.y2 }; }
    case 'frame': return ofPts(frameCorners(it, symbolScale).flatMap((p) => [p.x, p.y]));
    case 'text': { const s = textSize(it); return corners(it.x, it.y, s.w, s.h, 0, 0, it.rotation); }
    case 'image': return corners(it.x, it.y, it.w, it.h, it.w / 2, it.h / 2, it.rotation);
    case 'part': { const b = partBounds(it); return corners(it.x, it.y, b.x2 - b.x1, b.y2 - b.y1, -b.x1, -b.y1, it.rotation); }
  }
}
/** Text auf einen Winkel stellen – dreht um die Textmitte (nicht um die linke obere Ecke) */
function textTurnTo(t: TextItem, rot: number): TextItem {
  const s = textSize(t);
  const c = rotAround(t.x + s.w / 2, t.y + s.h / 2, t.x, t.y, t.rotation);
  const p = rotAround(c.x - s.w / 2, c.y - s.h / 2, c.x, c.y, rot);
  return { ...t, x: p.x, y: p.y, rotation: norm360(rot) };
}
/** Gesamtwinkel eines Rahmens (waagerecht = 0°, senkrecht = 90°, plus Schrägstellung) */
const frameAngle = (f: FrameItem) => (f.orient === 'h' ? 0 : 90) + (f.rotation || 0);
/** Teil um den Punkt (cx,cy) drehen. Rahmen: volle Vierteldrehungen wechseln waagerecht ↔ senkrecht, der Rest wird Schrägstellung. */
function turnItem(it: Item, deg: number, cx: number, cy: number): Item {
  switch (it.kind) {
    case 'shape': return rotateShape(it, deg, { x: cx, y: cy });
    case 'room': {
      const p = absPoints(it), out: number[] = [];
      for (let i = 0; i < p.length; i += 2) { const q = rotAround(p[i], p[i + 1], cx, cy, deg); out.push(q.x, q.y); }
      const g = makeShapeGeometry(out);
      return { ...it, x: g.x, y: g.y, points: g.points };
    }
    case 'frame': {
      const q = rotAround(it.x, it.y, cx, cy, deg);
      const a = (it.rotation || 0) + deg;
      const quarter = Math.round(a / 90);
      let rest = Math.round((a - quarter * 90) * 1000) / 1000;
      if (Math.abs(rest) < 0.001) rest = 0;
      const orient: 'h' | 'v' = quarter % 2 !== 0 ? (it.orient === 'h' ? 'v' : 'h') : it.orient;
      return { ...it, x: q.x, y: q.y, orient, rotation: rest };
    }
    default: {
      const q = rotAround(it.x, it.y, cx, cy, deg);
      return { ...it, x: q.x, y: q.y, rotation: norm360(it.rotation + deg) } as Item;
    }
  }
}

type SelMode = 'rect' | 'line' | 'lasso';
type CoverMode = 'rechteck' | 'ecken' | 'bogen' | 'rund';
const SEL_MODES: { m: SelMode; ico: string; label: string; title: string }[] = [
  { m: 'rect', ico: '⬚', label: 'Rechteck', title: 'Auswahl: Rechteck aufziehen – alles, was es berührt (Räume nur ganz drin)' },
  { m: 'line', ico: '╱', label: 'Linie', title: 'Auswahl: Linie ziehen – alles, was die Linie kreuzt oder berührt' },
  { m: 'lasso', ico: '◌', label: 'Lasso', title: 'Auswahl: frei umkreisen – alles in der Schlinge oder von ihr berührt (Räume nur ganz drin)' },
];

// ---- lokale Sicherung (falls der Server kurz nicht erreichbar ist)
const backupKey = (id: number) => `ep_backup_${id}`;
const readBackup = (id: number) => { try { const s = localStorage.getItem(backupKey(id)); return s ? JSON.parse(s) : null; } catch { return null; } };
const writeBackup = (id: number, data: PlanData) => { try { localStorage.setItem(backupKey(id), JSON.stringify({ at: new Date().toISOString(), data })); } catch { /* voll */ } };
const clearBackup = (id: number) => { try { localStorage.removeItem(backupKey(id)); } catch { /* egal */ } };
const getPref = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const setPref = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* egal */ } };

interface Props {
  planId: number;
  versionId?: number;
  user: User;
  groups: TradeGroup[];
  reloadGroups: () => void;
  articles: Article[];
  templates: Template[];
  reloadMaster: () => void;
}

export default function Editor({ planId, versionId, user, groups, reloadGroups, articles, templates, reloadMaster }: Props) {
  // ------------------------------------------------------------------ Zustand
  const [info, setInfo] = useState<{ plan: any; project: Project } | null>(null);
  const [versionInfo, setVersionInfo] = useState<any>(null);
  const [data, setDataState] = useState<PlanData | null>(null);
  const dataRef = useRef<PlanData | null>(null);
  const [bg, setBg] = useState<{ canvas: HTMLCanvasElement; width: number; height: number } | null>(null);
  const pdfRef = useRef<PdfDoc | null>(null);
  // Original-PDF (Bytes + geladen) und Fassungen ohne ausgeblendete eigene Ebenen
  const pdfOrigRef = useRef<PdfDoc | null>(null);
  const pdfBufRef = useRef<ArrayBuffer | null>(null);
  const styleDocCache = useRef(new Map<string, Promise<PdfDoc>>());
  const styleAnaJob = useRef<Promise<StyleAnalysis> | null>(null);
  const [styleAna, setStyleAna] = useState<StyleAnalysis | null>(null);
  const [styleAnaErr, setStyleAnaErr] = useState('');
  // keys = gewählte Stifte, except = Ausnahme-Bereiche, exMode = gerade Ausnahme markieren
  const [stylePick, setStylePick] = useState<{ keys: string[]; name: string; except: number[][]; exMode: boolean }>({ keys: [], name: 'Möbel', except: [], exMode: false });
  const [exShape, setExShapeState] = useState<'rect' | 'lasso'>(() => (getPref('ep_exshape', 'rect') === 'lasso' ? 'lasso' : 'rect'));
  const setExShape = (s: 'rect' | 'lasso') => { setExShapeState(s); setPref('ep_exshape', s); };
  const [exDrag, setExDrag] = useState<number[] | null>(null);
  const [pdfReady, setPdfReady] = useState(0);
  const [pdfLayers, setPdfLayers] = useState<PdfLayer[]>([]);
  const [bgBusy, setBgBusy] = useState(false);
  const [hi, setHiState] = useState<{ canvas: HTMLCanvasElement; x: number; y: number; w: number; h: number; scale: number } | null>(null);
  const hiRef = useRef(hi);
  const setHi = (v: typeof hi) => { hiRef.current = v; setHiState(v); };
  const [loadMsg, setLoadMsg] = useState('Lade Plan …');
  const [error, setError] = useState('');
  const [lock, setLock] = useState<{ state: 'mine' | 'other' | 'none' | 'pending'; name?: string; since?: string }>({ state: 'pending' });
  const lockRef = useRef(lock);
  lockRef.current = lock;
  const [saveStatus, setSaveStatus] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved');
  const [view, setViewState] = useState<View>({ x: 0, y: 0, scale: 1 });
  const viewRef = useRef(view);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [tool, setToolState] = useState<Tool>({ kind: 'select' });
  const toolRef = useRef(tool);
  /** „Markieren“ in der Zeichnen-/Bauteile-Leiste: Auswahl-Werkzeug, die Leiste bleibt offen (Werkzeug davor) */
  const [pickFrom, setPickFrom] = useState<Tool | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selBox, setSelBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  // Art der Auswahl beim Aufziehen: Rechteck, Linie (alles, was sie berührt) oder Lasso (frei umkreisen)
  const [selMode, setSelModeState] = useState<SelMode>(() => { const m = getPref('ep_selmode', 'rect'); return m === 'line' || m === 'lasso' ? m : 'rect'; });
  const setSelMode = (m: SelMode) => { setSelModeState(m); setPref('ep_selmode', m); };
  const [selPath, setSelPath] = useState<{ mode: 'line' | 'lasso'; pts: number[] } | null>(null);
  /** die letzten zwei Tipp-Stellen (Bildschirm): Doppeltipp beendet Raum/Abdeckung nur, wenn beide Tipps fast an derselben Stelle waren */
  const lastDowns = useRef<{ x: number; y: number }[]>([]);
  const dblTapHere = () => { const d = lastDowns.current; return d.length < 2 || Math.hypot(d[1].x - d[0].x, d[1].y - d[0].y) < 15; };
  const [tab, setTab] = useState<Tab>('props');
  const [hiddenGroups, setHiddenGroups] = useState<Set<number | null>>(new Set());
  const [newGroup, setNewGroup] = useState<string>('auto');
  // Einrasten beim Drehen: 1°, 5° (Standard), 15°, 45°, 90° oder 0 = frei
  const [rotStep, setRotStepState] = useState<number>(() => { const n = Number(getPref('ep_rotstep', '5')); return ROT_STEPS.includes(n) ? n : 5; });
  const setRotStep = (n: number) => { setRotStepState(n); setPref('ep_rotstep', String(n)); };
  const [fingerPans, setFingerPans] = useState(getPref('ep_fingerPans', '1') === '1');
  // farbige Markierung (Gruppenfarbe) hinter den Betriebsmitteln – auf diesem Gerät ein-/ausschaltbar
  const [showHalo, setShowHaloState] = useState(getPref('ep_showHalo', '1') === '1');
  const setShowHalo = (v: boolean) => { setShowHaloState(v); setPref('ep_showHalo', v ? '1' : '0'); };
  const fingerPansRef = useRef(fingerPans);
  fingerPansRef.current = fingerPans;
  const [showLeft, setShowLeft] = useState(true);
  const [showRight, setShowRight] = useState(true);
  const [dialog, setDialog] = useState<'export' | 'versions' | null>(null);
  const [ghost, setGhost] = useState<{ symbolId: string; x: number; y: number } | null>(null);
  const [toast, setToast] = useState('');
  const [symSearch, setSymSearch] = useState('');
  // die vielen CAD-Kategorien anfangs zugeklappt (Suche öffnet sie automatisch)
  const [closedCats, setClosedCats] = useState<Set<string>>(() => new Set(CATEGORIES.filter(isCadCategory)));
  const [focusText, setFocusText] = useState(0);
  // Raum zeichnen: gesetzte Ecken (absolut), aktuelle Zeigerposition, Rechteck aufziehen
  const [roomDraft, setRoomDraftState] = useState<number[]>([]);
  const roomDraftRef = useRef<number[]>([]);
  const setRoomDraft = (p: number[]) => { roomDraftRef.current = p; setRoomDraftState(p); };
  const [hoverPt, setHoverPt] = useState<{ x: number; y: number } | null>(null);
  const [rectDrag, setRectDragState] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const rectDragRef = useRef<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const setRectDrag = (v: typeof rectDrag) => { rectDragRef.current = v; setRectDragState(v); };
  // Umzeichnen: Linienzug (Wand/Linie) Ecke für Ecke, bzw. gerade aufgezogene Form
  const [drawDraft, setDrawDraftState] = useState<number[]>([]);
  const drawDraftRef = useRef<number[]>([]);
  const setDrawDraft = (p: number[]) => { drawDraftRef.current = p; setDrawDraftState(p); };
  const [drawDrag, setDrawDragState] = useState<number[] | null>(null);
  const drawDragRef = useRef<number[] | null>(null);
  const setDrawDrag = (p: number[] | null) => { drawDragRef.current = p; setDrawDragState(p); };
  const [drawStyle, setDrawStyleState] = useState<DrawStyle>(() => { try { return { ...DEFAULT_STYLE, ...JSON.parse(getPref('ep_drawStyle', '{}')) }; } catch { return DEFAULT_STYLE; } });
  const setDrawStyle = (p: Partial<DrawStyle>) => setDrawStyleState((s) => { const n = { ...s, ...p }; setPref('ep_drawStyle', JSON.stringify(n)); return n; });
  // Messen: abgeschlossene Messung bleibt sichtbar; Maßstab ermitteln: zwei Punkte + wirkliche Länge
  const [measureResult, setMeasureResult] = useState<{ pts: number[]; area: boolean } | null>(null);
  const [calibPts, setCalibPts] = useState<number[] | null>(null);
  const [calibInput, setCalibInput] = useState('');
  // Kalibrieren aus dem Messen heraus → danach zurück zum Messen
  const [calibFromMeasure, setCalibFromMeasure] = useState(false);
  // Maßzahl aus dem PDF angetippt (Text der Seite wird beim Kalibrieren einmal gelesen)
  const pageTextsRef = useRef<PdfText[] | null>(null);
  const [calibPick, setCalibPick] = useState<{ label: string; boxes: number[][] } | null>(null);
  // Ecken eines Raums oder einer Zeichnung verschieben (Live-Vorschau)
  const [roomEdit, setRoomEditState] = useState<{ id: string; points: number[] } | null>(null);
  const roomEditRef = useRef<{ id: string; points: number[] } | null>(null);
  const setRoomEdit = (v: { id: string; points: number[] } | null) => { roomEditRef.current = v; setRoomEditState(v); };
  // Auswahl am runden Griff drehen (Live-Vorschau direkt an den Konva-Knoten)
  const [turnLive, setTurnLive] = useState<{ deg: number; hx: number; hy: number } | null>(null);
  const turnDrag = useRef<{ cx: number; cy: number; a0: number; base: number | null; frame: boolean; ids: string[];
    nodes: { n: Konva.Node; x: number; y: number; r: number }[]; deg: number } | null>(null);
  // Bauteile: Vorschau am Zeiger, Treppe aufziehen, Drehung beim freien Setzen, Vorgaben
  const [partGhost, setPartGhost] = useState<PartPlace | null>(null);
  const [partDrag, setPartDragState] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const partDragRef = useRef<typeof partDrag>(null);
  const setPartDrag = (v: typeof partDrag) => { partDragRef.current = v; setPartDragState(v); };
  const [partRot, setPartRotState] = useState(0);
  const partRotRef = useRef(0);
  const setPartRot = (r: number) => { partRotRef.current = r; setPartRotState(r); };
  const [partStyle, setPartStyleState] = useState<PartStyle>(() => {
    try { const s = JSON.parse(getPref('ep_partStyle', '{}')); return { ...DEFAULT_PART_STYLE, ...s, cm: { ...DEFAULT_PART_STYLE.cm, ...(s.cm || {}) } }; } catch { return DEFAULT_PART_STYLE; }
  });
  const setPartStyle = (p: Partial<PartStyle>) => setPartStyleState((s) => { const n = { ...s, ...p }; setPref('ep_partStyle', JSON.stringify(n)); return n; });
  /** beim Verschieben einer Tür an eine Wand angelegt: neue Wandstärke */
  const partSnapDrag = useRef<{ id: string; depth: number | null } | null>(null);
  // Betriebsmittel einrasten: Hilfslinien und Vorschau beim Setzen
  const [guides, setGuides] = useState<{ gx: number | null; gy: number | null } | null>(null);
  const [placeGhost, setPlaceGhost] = useState<{ x: number; y: number } | null>(null);
  const [frameOrient, setFrameOrient] = useState<'h' | 'v'>('v');
  // Abdecken: Ecken (Vieleck), Bogen (Rundungen im Vieleck) oder rund (Kreis/Ellipse aufziehen)
  // rechteck = nur aufziehen; ecken („Linie“) = Ecke für Ecke wie beim Raum; bogen = Rundungen; rund = Kreis/Ellipse
  const [coverMode, setCoverModeState] = useState<CoverMode>(() => { const m = getPref('ep_covermode', 'ecken'); return (['rechteck', 'ecken', 'bogen', 'rund'] as string[]).includes(m) ? m as CoverMode : 'ecken'; });
  const coverModeRef = useRef(coverMode);
  const setCoverMode = (m: CoverMode) => {
    coverModeRef.current = m; setCoverModeState(m); setArcMid(null); setPref('ep_covermode', m);
    // Rechteck/Rund passen nicht zu angefangenen Ecken → Entwurf verwerfen
    if (m === 'rechteck' || m === 'rund') { setDrawDraft([]); setHoverPt(null); }
  };
  const [arcMid, setArcMidState] = useState<{ x: number; y: number } | null>(null);
  const arcMidRef = useRef<{ x: number; y: number } | null>(null);
  const setArcMid = (p: { x: number; y: number } | null) => { arcMidRef.current = p; setArcMidState(p); };
  // Wand/Raum mit Maß: Länge eintippen
  const [lenInput, setLenInput] = useState('');
  const lenInputRef = useRef<HTMLInputElement>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const spaceRef = useRef(false);
  const lastPointerType = useRef('mouse');
  const hist = useRef({ past: [] as Item[][], future: [] as Item[][], lastKey: '', lastTime: 0 });
  const clipboard = useRef<Item[]>([]);
  const dirtyRef = useRef(false);
  const [dirtyTick, setDirtyTick] = useState(0);
  const restoreFromBackup = useRef(false);

  const isEditor = can(user, 'edit');
  const mayDelete = can(user, 'delete');
  const readOnly = !!versionId || lock.state !== 'mine';
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;

  const setView = (v: View) => { viewRef.current = v; setViewState(v); };
  const setTool = (t: Tool) => {
    const prev = toolRef.current;
    toolRef.current = t; setToolState(t);
    if (t.kind !== 'select') setPickFrom(null);
    if (t.kind !== 'room') { setRoomDraft([]); setRectDrag(null); }
    if (t.kind !== 'draw' || prev.kind !== 'draw' || prev.shape !== t.shape) { setDrawDraft([]); setDrawDrag(null); }
    if (t.kind !== 'measure' || prev.kind !== 'measure' || prev.mode !== t.mode) setMeasureResult(null);
    if (t.kind !== 'calib') { setCalibPts(null); setCalibInput(''); setCalibPick(null); }
    if (t.kind !== 'part') { setPartGhost(null); setPartDrag(null); }
    if (t.kind !== 'place' && t.kind !== 'frame') setPlaceGhost(null);
    setGuides(null);
    setArcMid(null);
    setLenInput('');
    setHoverPt(null);
  };
  const showToast = (msg: string) => { setToast(msg); window.setTimeout(() => setToast((t) => (t === msg ? '' : t)), 3500); };

  const commitData = (d0: PlanData) => { const items = markCentered(d0.items); const d = items === d0.items ? d0 : { ...d0, items }; dataRef.current = d; setDataState(d); };
  const markDirty = () => setDirtyTick((t) => t + 1);

  // ------------------------------------------------------------------ Laden
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get(`/api/plans/${planId}`);
        // erst Bibliothek/Stammdaten abwarten (max. 10 s) – ältere Betriebsmittel werden passend zur Zeichnung nachgerückt
        await Promise.race([libraryReady, new Promise((r) => setTimeout(r, 10_000))]);
        let d = normalizePlanData(res.data);
        if (versionId) {
          const v = await api.get(`/api/versions/${versionId}`);
          d = normalizePlanData(v.data);
          if (!cancelled) setVersionInfo(v);
        } else {
          const b = readBackup(planId);
          if (b && JSON.stringify(normalizePlanData(b.data)) !== JSON.stringify(d)) {
            if (confirm(`Für diesen Plan gibt es Änderungen vom ${fmtDate(b.at)}, die noch nicht auf dem Server gespeichert wurden.\n\nSollen diese Änderungen wiederhergestellt werden?`)) {
              d = normalizePlanData(b.data);
              restoreFromBackup.current = true;
            } else clearBackup(planId);
          }
        }
        if (cancelled) return;
        setInfo({ plan: res.plan, project: res.project });
        commitData(d);
        setLoadMsg('Lade PDF …');
        const buf = await api.buffer(`/api/plans/${planId}/pdf`);
        const pdf = await loadPdf(buf);
        setLoadMsg('Bereite Plan auf …');
        const layers = await getPdfLayers(pdf);
        if (cancelled) return;
        pdfRef.current = pdf;
        pdfOrigRef.current = pdf;
        pdfBufRef.current = buf;
        styleDocCache.current.clear();
        styleAnaJob.current = null;
        setStyleAna(null); setStyleAnaErr('');
        setPdfLayers(layers);
        setPdfReady((n) => n + 1);
      } catch (e: any) {
        if (!cancelled) setError(e.message || String(e));
      }
    })();
    return () => { cancelled = true; };
  }, [planId, versionId]);

  // Hintergrund rendern (neu, wenn PDF-Ebenen ein-/ausgeblendet werden)
  const pdfVis = data?.meta.pdfLayers;
  const pdfVisKey = JSON.stringify(pdfVis || {});
  // ausgeblendete eigene Ebenen (beim Bearbeiten einer Ebene wird diese gezeigt)
  const editLayerId = tool.kind === 'stylepick' ? tool.layerId : undefined;
  const styleHidden = specKey(hiddenStyleSpec((data?.meta.styleLayers || []).filter((l) => l.id !== editLayerId)));
  useEffect(() => {
    const orig = pdfOrigRef.current;
    if (!pdfReady || !orig || !info) return;
    let cancelled = false;
    setBgBusy(true);
    (async () => {
      let pdf = orig;
      const buf = pdfBufRef.current;
      if (styleHidden && buf) {
        const cache = styleDocCache.current;
        let job = cache.get(styleHidden);
        if (!job) {
          if (cache.size > 4) cache.clear();
          const pi = info.plan.pageIndex;
          job = pageTransform(orig, pi)
            .then((vp) => filterPdf(buf, pi, specFromKey(styleHidden), vp))
            .then((b) => loadPdf(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer));
          cache.set(styleHidden, job);
        }
        try { pdf = await job; } catch (e: any) {
          cache.delete(styleHidden);
          if (!cancelled) showToast('Eigene Ebenen konnten nicht ausgeblendet werden: ' + (e?.message || e));
        }
      }
      if (cancelled) return;
      pdfRef.current = pdf;
      const r = await renderPage(pdf, info.plan.pageIndex, pdfVis);
      if (!cancelled) { setBg(r); setHi(null); }
    })()
      .catch((e) => { if (!cancelled) setError(e.message || String(e)); })
      .finally(() => { if (!cancelled) setBgBusy(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfReady, pdfVisKey, styleHidden, info?.plan.pageIndex]);

  // Linien des Plans nach Stift auswerten (erst, wenn „Linien im Plan antippen“ benutzt wird)
  useEffect(() => {
    if (tool.kind !== 'stylepick' || styleAna || !pdfReady || !info) return;
    const buf = pdfBufRef.current, orig = pdfOrigRef.current;
    if (!buf || !orig) return;
    let cancelled = false;
    if (!styleAnaJob.current) {
      const pi = info.plan.pageIndex;
      styleAnaJob.current = pageTransform(orig, pi).then((vp) => analyzePage(buf, pi, vp));
    }
    styleAnaJob.current
      .then((a) => { if (!cancelled) setStyleAna(a); })
      .catch((e) => { styleAnaJob.current = null; if (!cancelled) setStyleAnaErr(e?.message || String(e)); });
    return () => { cancelled = true; };
  }, [tool.kind, styleAna, pdfReady, info]);

  // Hervorhebung: gewählte Linien (orange = wird ausgeblendet, grün = Ausnahme, bleibt sichtbar)
  const stylePickPaths = useMemo(() => {
    const hide: StyleAnalysis['paths'] = [], keep: StyleAnalysis['paths'] = [];
    if (!styleAna || !stylePick.keys.length) return { hide, keep };
    const sel = new Set(stylePick.keys);
    for (const p of styleAna.paths) {
      if (!(p.s && sel.has(p.s)) && !(p.f && sel.has(p.f))) continue;
      (pathInAreas(p.sub, stylePick.except) ? keep : hide).push(p);
    }
    return { hide, keep };
  }, [styleAna, stylePick.keys, stylePick.except]);

  // Beim Kalibrieren die Texte der Seite einmal lesen (für „Maßzahl im Plan antippen“)
  useEffect(() => {
    if (tool.kind !== 'calib' || pageTextsRef.current || !pdfRef.current || !info) return;
    getPageTexts(pdfRef.current, info.plan.pageIndex).then((t) => { pageTextsRef.current = t; }).catch(() => { pageTextsRef.current = []; });
  }, [tool.kind, pdfReady, info]);

  // Scharf nachzeichnen beim Hineinzoomen: sichtbaren Ausschnitt in hoher Auflösung rendern
  useEffect(() => {
    const pdf = pdfRef.current;
    if (!bg || !pdf || !info) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const baseScale = bg.canvas.width / bg.width;
    let need = view.scale * dpr;
    if (need <= baseScale * 1.15) { setHi(null); return; }
    const x1 = Math.max(0, -view.x / view.scale), y1 = Math.max(0, -view.y / view.scale);
    const x2 = Math.min(bg.width, (size.w - view.x) / view.scale), y2 = Math.min(bg.height, (size.h - view.y) / view.scale);
    if (x2 <= x1 || y2 <= y1) return;
    // Bereits passend gerendert?
    const cur = hiRef.current;
    if (cur && cur.scale >= need * 0.95 && cur.scale <= need * 1.6 && cur.x <= x1 && cur.y <= y1 && cur.x + cur.w >= x2 && cur.y + cur.h >= y2) return;
    const mx = (x2 - x1) * 0.15, my = (y2 - y1) * 0.15;
    const rect = { x: Math.max(0, x1 - mx), y: Math.max(0, y1 - my), w: 0, h: 0 };
    rect.w = Math.min(bg.width, x2 + mx) - rect.x;
    rect.h = Math.min(bg.height, y2 + my) - rect.y;
    need = Math.min(need, 12, Math.sqrt(14_000_000 / (rect.w * rect.h)));
    if (need <= baseScale * 1.15) return;
    let job: ReturnType<typeof renderRegion> | null = null;
    const t = window.setTimeout(() => {
      job = renderRegion(pdf, info.plan.pageIndex, rect, need, pdfVis);
      job.promise.then((r) => setHi({ ...r, scale: need })).catch(() => { /* abgebrochen */ });
    }, 250);
    return () => { window.clearTimeout(t); job?.cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, size, bg]);

  // ------------------------------------------------------------------ Speichern
  const doSave = useCallback(async () => {
    if (!dirtyRef.current || readOnlyRef.current || !dataRef.current) return;
    dirtyRef.current = false;
    setSaveStatus('saving');
    try {
      await api.put(`/api/plans/${planId}/data`, { data: dataRef.current });
      if (!dirtyRef.current) { setSaveStatus('saved'); clearBackup(planId); }
    } catch (e: any) {
      dirtyRef.current = true;
      setSaveStatus('error');
      if (e.status === 409) {
        setLock({ state: 'other', name: e.data?.lock?.name, since: e.data?.lock?.since });
        alert('Speichern nicht möglich: ' + e.message + '\nDeine Änderungen sind lokal auf diesem Gerät gesichert.');
      }
    }
  }, [planId]);
  const doSaveRef = useRef(doSave);
  doSaveRef.current = doSave;

  useEffect(() => {
    if (dirtyTick === 0 || readOnlyRef.current || !dataRef.current) return;
    dirtyRef.current = true;
    setSaveStatus('dirty');
    writeBackup(planId, dataRef.current);
    const t = window.setTimeout(() => doSaveRef.current(), 800);
    return () => window.clearTimeout(t);
  }, [dirtyTick, planId]);

  // ------------------------------------------------------------------ Sperre
  const tryLock = useCallback(async () => {
    try {
      await api.post(`/api/plans/${planId}/lock`);
      setLock({ state: 'mine' });
    } catch (e: any) {
      if (e.status === 409) setLock({ state: 'other', name: e.data?.lock?.name, since: e.data?.lock?.since });
      else setLock({ state: 'none' });
    }
  }, [planId]);

  useEffect(() => {
    if (versionId) { setLock({ state: 'none' }); return; }
    tryLock();
    const iv = window.setInterval(async () => {
      if (lockRef.current.state === 'mine') {
        try { await api.post(`/api/plans/${planId}/heartbeat`); } catch (e: any) {
          if (e.status === 409) { setLock({ state: 'other', name: e.data?.lock?.name, since: e.data?.lock?.since }); alert(e.message); }
        }
      } else if (lockRef.current.state === 'other') {
        try { const r = await api.get(`/api/plans/${planId}/lock`); if (!r.lock) setLock({ state: 'none' }); } catch { /* egal */ }
      }
    }, 20000);
    const onHide = () => {
      if (lockRef.current.state === 'mine') {
        if (dirtyRef.current && dataRef.current) writeBackup(planId, dataRef.current);
        navigator.sendBeacon(`/api/plans/${planId}/unlock`);
      }
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      window.clearInterval(iv);
      window.removeEventListener('pagehide', onHide);
      if (lockRef.current.state === 'mine') {
        doSaveRef.current().finally(() => fetch(`/api/plans/${planId}/unlock`, { method: 'POST', keepalive: true, credentials: 'same-origin' }));
      }
    };
  }, [planId, versionId, tryLock]);

  // aus lokaler Sicherung wiederhergestellt -> sobald Sperre da ist, speichern
  useEffect(() => {
    if (lock.state === 'mine' && restoreFromBackup.current) { restoreFromBackup.current = false; markDirty(); }
  }, [lock.state]);

  // ------------------------------------------------------------------ Größe / Ansicht
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [bg]);

  const fit = useCallback(() => {
    const el = containerRef.current;
    if (!el || !bg) return;
    const cw = el.clientWidth, ch = el.clientHeight;
    const s = Math.min(cw / bg.width, ch / bg.height) * 0.95;
    setView({ scale: s, x: (cw - bg.width * s) / 2, y: (ch - bg.height * s) / 2 });
  }, [bg]);
  // nur beim ersten Anzeigen (bzw. anderer Seitengröße) einpassen – nicht, wenn Ebenen ein-/ausgeblendet werden
  const fittedFor = useRef('');
  useEffect(() => {
    if (!bg) return;
    const k = `${planId}|${bg.width}|${bg.height}`;
    if (fittedFor.current === k) return;
    fittedFor.current = k;
    fit();
  }, [bg, fit, planId]);

  const zoomAt = (factor: number, px?: number, py?: number) => {
    const v = viewRef.current;
    const cx = px ?? size.w / 2, cy = py ?? size.h / 2;
    const s = clamp(v.scale * factor, MIN_SCALE, MAX_SCALE);
    setView({ scale: s, x: cx - ((cx - v.x) * s) / v.scale, y: cy - ((cy - v.y) * s) / v.scale });
  };

  // Mausrad, Pinch-Zoom, Verschieben (Hand, mittlere Maustaste, Leertaste, Finger)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const touches = new Map<number, { x: number; y: number }>();
    let pan: { sx: number; sy: number; v0: View } | null = null;
    let pinch: { d0: number; c0: { x: number; y: number }; v0: View } | null = null;
    const dist = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const mid = (a: any, b: any) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const factor = Math.pow(1.0015, -e.deltaY * (e.deltaMode === 1 ? 30 : 1));
      const v = viewRef.current;
      const px = e.clientX - r.left, py = e.clientY - r.top;
      const s = clamp(v.scale * factor, MIN_SCALE, MAX_SCALE);
      setView({ scale: s, x: px - ((px - v.x) * s) / v.scale, y: py - ((py - v.y) * s) / v.scale });
    };
    const stopDrags = () => { stageRef.current?.find('.item').forEach((n) => n.isDragging() && n.stopDrag()); };
    const onDown = (e: PointerEvent) => {
      lastPointerType.current = e.pointerType;
      if (e.pointerType === 'touch') {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touches.size === 2) {
          stopDrags();
          const [a, b] = [...touches.values()];
          pinch = { d0: dist(a, b), c0: mid(a, b), v0: { ...viewRef.current } };
          pan = null;
        } else if (touches.size === 1 && (fingerPansRef.current || toolRef.current.kind === 'pan')) {
          pan = { sx: e.clientX, sy: e.clientY, v0: { ...viewRef.current } };
        }
        return;
      }
      if (e.button === 1 || (e.button === 0 && (spaceRef.current || toolRef.current.kind === 'pan'))) {
        e.preventDefault();
        pan = { sx: e.clientX, sy: e.clientY, v0: { ...viewRef.current } };
      }
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && touches.has(e.pointerId)) {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch && touches.size >= 2) {
          const [a, b] = [...touches.values()];
          const r = el.getBoundingClientRect();
          const v0 = pinch.v0;
          const s = clamp((v0.scale * dist(a, b)) / pinch.d0, MIN_SCALE, MAX_SCALE);
          const wx = (pinch.c0.x - r.left - v0.x) / v0.scale;
          const wy = (pinch.c0.y - r.top - v0.y) / v0.scale;
          const c = mid(a, b);
          setView({ scale: s, x: c.x - r.left - wx * s, y: c.y - r.top - wy * s });
          return;
        }
      }
      if (pan) setView({ ...pan.v0, x: pan.v0.x + e.clientX - pan.sx, y: pan.v0.y + e.clientY - pan.sy });
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        touches.delete(e.pointerId);
        if (touches.size < 2) pinch = null;
        if (touches.size === 1 && (fingerPansRef.current || toolRef.current.kind === 'pan')) {
          const [a] = [...touches.values()];
          pan = { sx: a.x, sy: a.y, v0: { ...viewRef.current } };
        } else if (touches.size === 0) pan = null;
        return;
      }
      pan = null;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [bg]);

  // ------------------------------------------------------------------ Elemente bearbeiten
  const items = data?.items || [];
  const itemById = (id: string) => dataRef.current?.items.find((i) => i.id === id);
  const groupKnown = (gid: number | null) => (groups.some((g) => g.id === gid) ? gid : null);
  const colorOf = (gid: number | null) => groups.find((g) => g.id === gid)?.color || '#222222';
  /** Füllfarbe der Gruppe (z. B. Beleuchtung gelb); '' = wie Linienfarbe */
  const fillColorOf = (gid: number | null) => groups.find((g) => g.id === gid)?.fill || '';
  const layerOf = (it: Item): LayerKey => (it.kind === 'device' || it.kind === 'frame' ? 'devices' : it.kind === 'room' ? 'rooms' : it.kind === 'shape' || it.kind === 'part' ? 'bau' : it.kind === 'image' ? 'images' : 'texts');
  const layerEditable = (k: LayerKey) => !!data && data.layers[k].visible && !data.layers[k].locked;
  const isOwnNew = (it: Item) => it.meta?.review === 'added' && it.meta.reviewBy === user.id;
  const canTouch = (it: Item) => !readOnly && (isEditor || isOwnNew(it));
  const canMove = (it: Item) => canTouch(it) && layerEditable(layerOf(it)) && it.meta?.review !== 'deleted';
  const isVisible = (it: Item) => (it.kind !== 'device' && it.kind !== 'frame') || !hiddenGroups.has(groupKnown(it.groupId));

  const newMeta = () => {
    const base = { createdBy: user.id, createdByName: user.displayName, createdAt: new Date().toISOString() };
    return isEditor ? base : { ...base, review: 'added' as const, reviewBy: user.id, reviewByName: user.displayName, reviewAt: base.createdAt };
  };

  /** Änderung übernehmen (mit Rückgängig-Möglichkeit) */
  const applyItems = (next: Item[] | ((cur: Item[]) => Item[]), coalesceKey?: string) => {
    const d = dataRef.current;
    if (!d || readOnlyRef.current) return;
    // Rahmen folgen ihren Betriebsmitteln (und verschwinden mit ihnen)
    const nextItems = syncFrames(typeof next === 'function' ? next(d.items) : next, d.meta.symbolScale || 1);
    if (nextItems === d.items) return;
    const h = hist.current;
    const t = Date.now();
    if (!(coalesceKey && coalesceKey === h.lastKey && t - h.lastTime < 1500)) {
      h.past.push(d.items);
      if (h.past.length > 200) h.past.shift();
    }
    h.future = [];
    h.lastKey = coalesceKey || '';
    h.lastTime = t;
    commitData({ ...d, items: nextItems });
    markDirty();
  };
  const updateData = (patch: Partial<PlanData>) => {
    const d = dataRef.current;
    if (!d || readOnlyRef.current) return;
    commitData({ ...d, ...patch });
    markDirty();
  };
  const undo = () => {
    const h = hist.current; const d = dataRef.current;
    if (!d || readOnlyRef.current || !h.past.length) return;
    h.future.push(d.items);
    h.lastKey = '';
    commitData({ ...d, items: h.past.pop()! });
    markDirty();
  };
  const redo = () => {
    const h = hist.current; const d = dataRef.current;
    if (!d || readOnlyRef.current || !h.future.length) return;
    h.past.push(d.items);
    h.lastKey = '';
    commitData({ ...d, items: h.future.pop()! });
    markDirty();
  };

  const groupForNew = (sym: SymbolDef): number | null => {
    if (newGroup !== 'auto') return Number(newGroup);
    const byName = findGroup(groups, sym.defaultGroup);
    return byName?.id ?? groups[0]?.id ?? null;
  };

  const placeSymbol = (symbolId: string, x: number, y: number) => {
    if (readOnlyRef.current) return;
    if (!layerEditable('devices')) { showToast('Die Ebene „Betriebsmittel“ ist ausgeblendet oder gesperrt.'); return; }
    const sym = getSymbol(symbolId);
    const it: DeviceItem = {
      id: uid(), kind: 'device', symbolId, x, y, rotation: 0, scale: 1, count: sym.defaultCount || 1,
      circuit: '', height: '', note: '', groupId: groupForNew(sym), showLabel: true, meta: newMeta(),
    };
    applyItems((cur) => [...cur, it]);
    setSelectedIds([it.id]);
  };

  /** Vorlage einsetzen: Symbole mit ihrer gespeicherten Anordnung um den Klickpunkt */
  const placeTemplate = (t: Template, x: number, y: number) => {
    if (readOnlyRef.current) return;
    if (!layerEditable('devices')) { showToast('Die Ebene „Betriebsmittel“ ist ausgeblendet oder gesperrt.'); return; }
    const k = dataRef.current?.meta.symbolScale || 1;
    const meta = newMeta();
    const created: DeviceItem[] = t.items.map((ti) => {
      const sym = getSymbol(ti.symbolId);
      const g = findGroup(groups, ti.groupName);
      return {
        id: uid(), kind: 'device', symbolId: ti.symbolId, x: x + ti.dx * k, y: y + ti.dy * k, rotation: ti.rotation || 0, scale: ti.scale || 1,
        count: ti.count || 1, circuit: ti.circuit || '', height: ti.height || '', note: '', groupId: g ? g.id : groupForNew(sym), showLabel: true, meta: { ...meta },
      };
    });
    applyItems((cur) => [...cur, ...created]);
    setSelectedIds(created.map((c) => c.id));
  };
  const saveTemplate = async (devs: DeviceItem[]) => {
    if (!devs.length) return;
    const name = prompt(`Name der Vorlage (${devs.length} Symbole), z. B. „Arbeitsplatz Büro“:`);
    if (!name?.trim()) return;
    const k = dataRef.current?.meta.symbolScale || 1;
    const cx = devs.reduce((s, d) => s + d.x, 0) / devs.length, cy = devs.reduce((s, d) => s + d.y, 0) / devs.length;
    const items = devs.map((d) => ({
      symbolId: d.symbolId, dx: (d.x - cx) / k, dy: (d.y - cy) / k, rotation: d.rotation, scale: d.scale, count: d.count,
      circuit: d.circuit, height: d.height, groupName: groupKey(groups.find((g) => g.id === d.groupId)),
    }));
    try { await api.post('/api/templates', { name: name.trim(), items }); reloadMaster(); showToast(`Vorlage „${name.trim()}“ gespeichert – links unter „Vorlagen“.`); }
    catch (e: any) { alert(e.message); }
  };

  const addText = (x: number, y: number) => {
    if (readOnlyRef.current) return;
    if (!layerEditable('texts')) { showToast('Die Ebene „Texte“ ist ausgeblendet oder gesperrt.'); return; }
    const it: TextItem = { id: uid(), kind: 'text', x, y, rotation: 0, text: 'Text', fontSize: 10, color: '#000000', meta: newMeta() };
    applyItems((cur) => [...cur, it]);
    setSelectedIds([it.id]);
    setTab('props');
    setShowRight(true);
    setFocusText((n) => n + 1);
  };

  /**
   * Bilder einfügen (Foto, Skizze …): im Browser verkleinern, hochladen, im Plan setzen.
   * at = Stelle im Plan (beim Hineinziehen), sonst Mitte der Ansicht.
   */
  const insertImages = async (files: File[], at?: { x: number; y: number }) => {
    if (readOnlyRef.current) { showToast('Nur Ansicht – Bearbeiten ist gerade nicht möglich.'); return; }
    if (!layerEditable('images')) { showToast('Die Ebene „Bilder“ ist ausgeblendet oder gesperrt.'); return; }
    const imgs = files.filter(isImageFile);
    if (!imgs.length) { showToast('Bitte ein Bild (JPG, PNG …) wählen.'); return; }
    const d = dataRef.current;
    if (!d) return;
    const v = viewRef.current;
    const c = at || { x: (size.w / 2 - v.x) / v.scale, y: (size.h / 2 - v.y) / v.scale };
    const created: ImageItem[] = [];
    for (let i = 0; i < imgs.length; i++) {
      try {
        showToast(`Bild ${imgs.length > 1 ? `${i + 1} von ${imgs.length} ` : ''}wird hochgeladen …`);
        const p = await prepareImage(imgs[i]);
        const r = await fetch(`/api/plans/${planId}/images`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': p.type }, body: p.blob });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'Hochladen fehlgeschlagen.');
        // Startgröße: etwa ein Viertel der Planbreite, nie größer als die halbe Seite
        const maxW = (bg?.width || 842) * 0.25, maxH = (bg?.height || 595) * 0.4;
        const k = Math.min(maxW / p.w, maxH / p.h);
        created.push({
          id: uid(), kind: 'image', x: c.x + i * 20, y: c.y + i * 20, w: p.w * k, h: p.h * k, rotation: 0,
          imageId: j.id, opacity: 1, border: false, meta: newMeta(),
        });
      } catch (e: any) { alert(`„${imgs[i].name}“: ${e.message || e}`); }
    }
    if (!created.length) return;
    applyItems((cur) => [...cur, ...created]);
    setTool({ kind: 'select' });
    setSelectedIds(created.map((x) => x.id));
    showToast(created.length > 1 ? `${created.length} Bilder eingefügt.` : 'Bild eingefügt – an den Ecken größer/kleiner ziehen, oben drehen.');
  };
  const imgInputRef = useRef<HTMLInputElement>(null);
  /** mehrere markierte Teile gemeinsam ziehen: gezogenes Teil + Startlage der übrigen */
  const groupDrag = useRef<{ id: string; x: number; y: number; others: Map<string, { n: Konva.Node; x: number; y: number }> } | null>(null);
  /** Einrasten beim Zeichnen (Winkel, Wände) an/aus – gemerkt in diesem Browser */
  const [snapOn, setSnapOnState] = useState<boolean>(() => { try { return localStorage.getItem('elektroplaner.snap') !== 'off'; } catch { return true; } });
  const snapOnRef = useRef(snapOn);
  const setSnapOn = (v: boolean) => { snapOnRef.current = v; setSnapOnState(v); try { localStorage.setItem('elektroplaner.snap', v ? 'on' : 'off'); } catch { /* egal */ } };
  const snapToggle = (
    <button className={`small snap-toggle ${snapOn ? 'on' : ''}`} onClick={() => setSnapOn(!snapOn)}
      title={snapOn ? 'Einrasten an: rechte Winkel, 45°, an Wänden und Linien. Klicken = frei zeichnen.' : 'Einrasten aus: ganz frei zeichnen (nur an Eckpunkten zum Schließen). Klicken = wieder einrasten.'}>
      🧲 Einrasten: {snapOn ? 'an' : 'aus'}
    </button>
  );

  const deleteItems = (ids: string[]) => {
    if (readOnlyRef.current || !ids.length) return;
    let blocked = 0;
    const now = new Date().toISOString();
    applyItems((cur) => {
      const out: Item[] = [];
      for (const it of cur) {
        if (!ids.includes(it.id)) { out.push(it); continue; }
        if (isEditor || isOwnNew(it)) continue; // wirklich entfernen
        if (mayDelete && it.meta?.review !== 'deleted') {
          out.push({ ...it, meta: { ...it.meta, review: 'deleted', reviewBy: user.id, reviewByName: user.displayName, reviewAt: now } } as Item);
          continue;
        }
        blocked++;
        out.push(it);
      }
      return out;
    });
    setSelectedIds([]);
    if (blocked) showToast('Du darfst nur selbst eingefügte Elemente löschen.');
    else if (!isEditor) showToast('Löschung ist markiert und wird vom Büro geprüft.');
  };

  const updateItems = (ids: string[], patch: (it: Item) => Item, key?: string) => {
    applyItems((cur) => cur.map((it) => (ids.includes(it.id) && canTouch(it) ? patch(it) : it)), key);
  };

  const copySel = () => { clipboard.current = items.filter((i) => selectedIds.includes(i.id)).map((i) => JSON.parse(JSON.stringify(i))); };
  const paste = (offset = 15) => {
    if (readOnlyRef.current || !clipboard.current.length) return;
    const idMap = new Map<string, string>();
    const copies = clipboard.current.map((i) => { const id = uid(); idMap.set(i.id, id); return { ...JSON.parse(JSON.stringify(i)), id, x: i.x + offset, y: i.y + offset, meta: newMeta() }; });
    // kopierte Rahmen gehören zu den kopierten Betriebsmitteln
    for (const c of copies) if (c.kind === 'frame') c.ids = (c.ids as string[]).map((x) => idMap.get(x)).filter(Boolean);
    clipboard.current = copies.map((c) => JSON.parse(JSON.stringify(c)));
    applyItems((cur) => [...cur, ...copies]);
    setSelectedIds(copies.map((c) => c.id));
  };
  const duplicateSel = () => { copySel(); paste(); };
  /**
   * Was beim Drehen der Auswahl mitgedreht wird (Rahmen nehmen ihre Betriebsmittel mit)
   * und um welchen Punkt: ein Teil um seine eigene Mitte, mehrere um die gemeinsame Mitte.
   */
  const turnPlan = (ids: string[]) => {
    const d = dataRef.current;
    if (!d) return null;
    const ss = d.meta.symbolScale || 1;
    const set = new Set<string>();
    for (const id of ids) {
      const it = d.items.find((i) => i.id === id);
      if (!it || !canMove(it)) continue;
      set.add(id);
      if (isFrame(it)) for (const m of it.ids) set.add(m);
    }
    const list = d.items.filter((i) => set.has(i.id) && canMove(i));
    if (!list.length) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const it of list) { const b = itemBox(it, ss); x1 = Math.min(x1, b.x1); y1 = Math.min(y1, b.y1); x2 = Math.max(x2, b.x2); y2 = Math.max(y2, b.y2); }
    const single = ids.length === 1 ? d.items.find((i) => i.id === ids[0]) : undefined;
    // Symbole, Bauteile, Bilder, Rahmen drehen um ihren Mittelpunkt
    const own = single && (single.kind === 'device' || single.kind === 'part' || single.kind === 'image' || single.kind === 'frame');
    const cx = own ? single!.x : (x1 + x2) / 2, cy = own ? single!.y : (y1 + y2) / 2;
    return { ids: list.map((i) => i.id), cx, cy, box: { x1, y1, x2, y2 }, hasFrame: list.some(isFrame), single };
  };
  const turnIds = (ids: string[], delta: number, key = 'rot') => {
    const tp = turnPlan(ids);
    if (!tp || !delta) return;
    const set = new Set(tp.ids);
    applyItems((cur) => cur.map((it) => (set.has(it.id) && canTouch(it) ? turnItem(it, delta, tp.cx, tp.cy) : it)), key);
  };
  const rotateSel = (delta: number) => turnIds(selectedIds, delta);

  // ------------------------------------------------------------------ Betriebsmittel einrasten
  /**
   * Beim Setzen/Verschieben: genau unter/neben anderen Betriebsmitteln ausrichten (gleiche x bzw. y)
   * und in der Reihe auf Symbolabstand einrasten (untereinander/nebeneinander wie in einer Kombination).
   */
  const snapDevice = (x: number, y: number, skip: string[] = [], free = false, me?: Pick<DeviceItem, 'symbolId' | 'rotation' | 'scale'>) => {
    const d = dataRef.current;
    if (!d || free) return { x, y, gx: null as number | null, gy: null as number | null };
    const ss = d.meta.symbolScale || 1;
    // 1. In einen Rahmen getippt/gezogen → auf den nächsten freien Platz springen
    {
      const devs = d.items.filter((i): i is DeviceItem => i.kind === 'device' && !skip.includes(i.id) && i.meta?.review !== 'deleted');
      let best: { x: number; y: number; dist: number } | null = null;
      for (const f of d.items) {
        if (!isFrame(f) || f.meta?.review === 'deleted' || !inFrame(f, x, y, ss, 6 / viewRef.current.scale)) continue;
        const half = frameGeom(f, null, ss).slot * 0.45;
        for (const s of frameSlots(f, ss)) {
          if (devs.some((o) => Math.abs(o.x - s.x) < half && Math.abs(o.y - s.y) < half)) continue;
          const dist = Math.hypot(s.x - x, s.y - y);
          if (!best || dist < best.dist) best = { x: s.x, y: s.y, dist };
        }
      }
      if (best) return { x: best.x, y: best.y, gx: null as number | null, gy: null as number | null };
    }
    const pitch = devicePitch(ss);
    const gap = stackGap(ss);
    // Ausdehnung des gesetzten/gezogenen Symbols (ohne Angabe: übliche Symbolgröße)
    const mb = me ? deviceRelBox(me, ss) : { x1: -pitch * 0.35, y1: -pitch * 0.35, x2: pitch * 0.35, y2: pitch * 0.35 };
    const mw = mb.x2 - mb.x1, mh = mb.y2 - mb.y1;
    // Fangbereich: ca. 9 Bildschirmpixel, aber nie mehr als ein knappes halbes Symbol (sonst landet man beim Herauszoomen auf dem Nachbarn)
    const tol = Math.min(9 / viewRef.current.scale, Math.max(mw, mh) * 0.4);
    const near = d.items.filter((i): i is DeviceItem => i.kind === 'device' && !skip.includes(i.id) && i.meta?.review !== 'deleted'
      && Math.abs(i.x - x) < pitch * 12 && Math.abs(i.y - y) < pitch * 12);
    let bx: DeviceItem | null = null, by: DeviceItem | null = null;
    for (const o of near) {
      if (Math.abs(o.x - x) < tol && (!bx || Math.abs(o.x - x) < Math.abs(bx.x - x))) bx = o;
      if (Math.abs(o.y - y) < tol && (!by || Math.abs(o.y - y) < Math.abs(by.y - y))) by = o;
    }
    // genau auf ein vorhandenes Symbol → stattdessen darunter/daneben einrasten
    if (bx && by && Math.abs(x - bx.x) < mw && Math.abs(y - by.y) < mh) {
      if (Math.abs(y - by.y) >= Math.abs(x - bx.x)) by = null; else bx = null;
    }
    let nx = bx ? bx.x : x, ny = by ? by.y : y;
    // in einer Spalte: dicht untereinander – unteres Ende des oberen Symbols + kleiner Spalt + oberes Ende des unteren
    if (bx && !by) {
      let best = Math.max(tol, mh * 0.45);
      for (const o of near) if (Math.abs(o.x - nx) < 1e-6) {
        const ob = deviceRelBox(o, ss);
        for (const cy of [o.y + ob.y2 + gap - mb.y1, o.y + ob.y1 - gap - mb.y2]) if (Math.abs(cy - y) < best) { best = Math.abs(cy - y); ny = cy; }
      }
    }
    // in einer Zeile: genauso dicht nebeneinander
    if (by && !bx) {
      let best = Math.max(tol, mw * 0.45);
      for (const o of near) if (Math.abs(o.y - ny) < 1e-6) {
        const ob = deviceRelBox(o, ss);
        for (const cx of [o.x + ob.x2 + gap - mb.x1, o.x + ob.x1 - gap - mb.x2]) if (Math.abs(cx - x) < best) { best = Math.abs(cx - x); nx = cx; }
      }
    }
    return { x: nx, y: ny, gx: bx ? nx : null, gy: by ? ny : null };
  };

  // ------------------------------------------------------------------ Rahmen (1- bis 5-fach)
  /** Rahmen um die ausgewählten Betriebsmittel legen bzw. Fachzahl ändern */
  const setFrameFor = (fach: number | null) => {
    const d = dataRef.current;
    if (!d || readOnlyRef.current) return;
    const devs = d.items.filter((i): i is DeviceItem => i.kind === 'device' && selectedIds.includes(i.id));
    if (!devs.length) return;
    const ids = devs.map((x) => x.id);
    const ss = d.meta.symbolScale || 1;
    // Rahmen, in dem alle ausgewählten Betriebsmittel stecken → dessen Fachzahl ändern
    const same = d.items.find((i): i is FrameItem => isFrame(i) && ids.every((x) => i.ids.includes(x)));
    if (fach == null) {
      // Rahmen entfernen, in denen die ausgewählten Betriebsmittel stecken
      applyItems((cur) => cur.filter((i) => !(isFrame(i) && i.ids.some((x) => ids.includes(x)))));
      return;
    }
    if (same) { applyItems((cur) => relayoutFrame(cur, same.id, Math.max(fach, same.ids.length), same.orient, ss)); return; }
    // neuer Rahmen: erster Platz auf dem ersten Betriebsmittel, die anderen rücken auf die nächsten Plätze
    const xs = devs.map((x) => x.x), ys = devs.map((x) => x.y);
    const orient: 'h' | 'v' = devs.length === 1 ? 'v' : Math.max(...ys) - Math.min(...ys) >= Math.max(...xs) - Math.min(...xs) ? 'v' : 'h';
    const sorted = [...devs].sort((a, b) => (orient === 'h' ? a.x - b.x : a.y - b.y));
    const n = Math.max(fach, devs.length);
    const f: FrameItem = { id: uid(), kind: 'frame', x: sorted[0].x, y: sorted[0].y, fach: 1, orient, ids: [sorted[0].id], groupId: devs[0].groupId, meta: newMeta() };
    applyItems((cur) => {
      // ausgewählte Betriebsmittel aus alten Rahmen lösen (die alten Rahmen werden entfernt)
      let next = cur.filter((i) => !(isFrame(i) && i.ids.some((x) => ids.includes(x))));
      next = [...next, f];
      // erst 1-fach am ersten Symbol, dann auf n Plätze erweitern; die Reihenfolge der Symbole bleibt
      next = next.map((i) => (i.id === f.id ? { ...f, ids } : i));
      return relayoutFrame(next, f.id, n, orient, ss);
    });
  };

  /** Rahmen ändern (Fachzahl/Ausrichtung): Betriebsmittel rücken mit */
  const editFrame = (id: string, fach: number, orient: 'h' | 'v') => {
    const d = dataRef.current;
    if (!d || readOnlyRef.current) return;
    applyItems((cur) => relayoutFrame(cur, id, fach, orient, d.meta.symbolScale || 1));
  };

  /** leeren Rahmen setzen (Betriebsmittel springen danach hinein) */
  const placeFrame = (fach: number, orient: 'h' | 'v', x: number, y: number) => {
    if (readOnlyRef.current) return;
    if (!layerEditable('devices')) { showToast('Die Ebene „Betriebsmittel“ ist ausgeblendet oder gesperrt.'); return; }
    const gid = newGroup !== 'auto' ? Number(newGroup) : (findGroup(groups, 'Elektro')?.id ?? groups[0]?.id ?? null);
    const f: FrameItem = { id: uid(), kind: 'frame', x, y, fach, orient, ids: [], groupId: gid, meta: newMeta() };
    applyItems((cur) => [...cur, f]);
    setSelectedIds([f.id]);
  };

  // ------------------------------------------------------------------ Räume
  const roomCount = items.filter(isRoom).length;
  const addRoom = (abs: number[]) => {
    if (readOnlyRef.current || abs.length < 6) return;
    if (!layerEditable('rooms')) { showToast('Die Ebene „Räume“ ist ausgeblendet oder gesperrt.'); return; }
    let minX = Infinity, minY = Infinity;
    for (let i = 0; i < abs.length; i += 2) { minX = Math.min(minX, abs[i]); minY = Math.min(minY, abs[i + 1]); }
    const r: RoomItem = {
      id: uid(), kind: 'room', x: minX, y: minY, points: abs.map((v, i) => v - (i % 2 ? minY : minX)),
      name: `Raum ${roomCount + 1}`, color: ROOM_COLOR, meta: newMeta(),
    };
    applyItems((cur) => [r, ...cur]);
    setSelectedIds([r.id]);
    setTab('props');
    setShowRight(true);
    setFocusText((n) => n + 1);
  };
  const finishRoom = () => {
    const p = roomDraftRef.current;
    if (p.length >= 6) addRoom(p);
    else if (p.length) showToast('Ein Raum braucht mindestens 3 Ecken.');
    setRoomDraft([]);
    setHoverPt(null);
  };
  /** Fangen: an Ecken vorhandener Räume / am Startpunkt, sonst fast waagerecht/senkrecht → genau waagerecht/senkrecht */
  const snapRoomPoint = (x: number, y: number, free0 = false) => {
    const free = free0 || !snapOnRef.current;
    const tol = 8 / viewRef.current.scale;
    const draft = roomDraftRef.current;
    let best: { x: number; y: number; d: number } | null = null;
    const consider = (px: number, py: number) => {
      const d = Math.hypot(px - x, py - y);
      if (d < tol && (!best || d < best.d)) best = { x: px, y: py, d };
    };
    for (const it of dataRef.current?.items || []) {
      if (!isRoom(it)) continue;
      const a = absPoints(it);
      for (let i = 0; i < a.length; i += 2) consider(a[i], a[i + 1]);
    }
    if (draft.length >= 2) consider(draft[0], draft[1]);
    if (best) return { x: (best as any).x, y: (best as any).y, snapped: true };
    if (!free && draft.length >= 4) {
      // rechtwinklig (oder gerade weiter) zur vorigen Raumkante – auch bei schräg liegenden Räumen
      const n = draft.length, lx = draft[n - 2], ly = draft[n - 1];
      const ref = Math.atan2(ly - draft[n - 3], lx - draft[n - 4]);
      const L = Math.hypot(x - lx, y - ly), ang = Math.atan2(y - ly, x - lx);
      for (let k = 0; k < 4; k++) {
        const c = ref + (k * Math.PI) / 2;
        const dd = Math.abs((((ang - c) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
        // nur einrasten, wenn der Zeiger auf dem Bildschirm wenige Pixel neben der Richtung liegt
        if (dd < (5 * Math.PI) / 180 && L * viewRef.current.scale * Math.sin(dd) < 6) return { x: lx + L * Math.cos(c), y: ly + L * Math.sin(c), snapped: false, right: k % 2 === 1 };
      }
    }
    if (!free && draft.length >= 2) {
      const lx = draft[draft.length - 2], ly = draft[draft.length - 1];
      const ang = Math.abs((Math.atan2(y - ly, x - lx) * 180) / Math.PI);
      const off = Math.min(ang % 90, 90 - (ang % 90));
      const Lpx = Math.hypot(x - lx, y - ly) * viewRef.current.scale;
      if (off < 3.5 && Lpx * Math.sin((off * Math.PI) / 180) < 6) {
        if (Math.abs(x - lx) > Math.abs(y - ly)) return { x, y: ly, snapped: false };
        return { x: lx, y, snapped: false };
      }
    }
    return { x, y, snapped: false };
  };
  const roomClickPoint = (x: number, y: number, free: boolean) => {
    const p = snapRoomPoint(x, y, free);
    const d = roomDraftRef.current;
    // Klick auf den Startpunkt schließt den Raum
    if (d.length >= 6 && Math.hypot(p.x - d[0], p.y - d[1]) < 1e-6) { finishRoom(); return; }
    // doppelt gesetzter Punkt (Doppelklick) → ignorieren
    if (d.length >= 2 && Math.hypot(p.x - d[d.length - 2], p.y - d[d.length - 1]) < 2 / viewRef.current.scale) return;
    setRoomDraft([...d, p.x, p.y]);
  };

  // ------------------------------------------------------------------ Umzeichnen
  const addShape = (shape: ShapeType, abs: number[], closed = false) => {
    if (readOnlyRef.current) return;
    if (!layerEditable('bau')) { showToast('Die Ebene „Umzeichnen“ ist ausgeblendet oder gesperrt.'); return; }
    const g = makeShapeGeometry(abs);
    const st = drawStyle;
    const scale = parseScale(dataRef.current?.meta.massstab || '');
    const s: ShapeItem = {
      id: uid(), kind: 'shape', shape, ...g, closed,
      stroke: shape === 'wall' ? st.wallColor : isCover(shape) ? '' : shape === 'dim' ? '#0d47a1' : st.stroke,
      fill: isCover(shape) ? '#ffffff' : (shape === 'rect' || shape === 'ellipse') ? (st.fill === 'white' ? '#ffffff' : st.fill === 'color' ? st.stroke : '') : '',
      width: shape === 'wall' ? cmToPt(st.wallCm, scale) : isCover(shape) ? 0 : shape === 'dim' ? 0.5 : st.width,
      dash: isCover(shape) || shape === 'wall' || shape === 'dim' ? false : st.dash,
      meta: newMeta(),
    };
    applyItems((cur) => [...cur, s]);
    // Abdeckungen und Wände nicht auswählen – sonst stört der Auswahlrahmen beim Weiterarbeiten
    setSelectedIds(isCover(shape) || shape === 'wall' ? [] : [s.id]);
  };
  const isFreeDraw = (t: Tool) => t.kind === 'draw' && t.shape === 'free';
  /** Ecke für Ecke: Wand, Linie und Abdeckung (Abdeckung wie beim Raum: antippen = Vieleck, ziehen = Rechteck) */
  const isPolyTool = (t: Tool) => t.kind === 'draw' && (t.shape === 'wall' || t.shape === 'line' || t.shape === 'cover');
  const finishDraw = (closed = false) => {
    const t = toolRef.current;
    const p = drawDraftRef.current;
    if (t.kind === 'draw' && t.shape === 'cover') {
      // Abdeckung ist immer eine geschlossene Fläche
      if (p.length >= 6) addShape('coverfree', p, true);
      else if (p.length) showToast('Eine Abdeckung braucht mindestens 3 Ecken.');
    } else if (t.kind === 'draw' && p.length >= 4) addShape(t.shape, p, closed && p.length >= 6);
    setDrawDraft([]);
    setArcMid(null);
    setHoverPt(null);
  };
  /** Fangen beim Zeichnen: Endpunkte/Ecken → auf Wand-/Linien-/Raumkanten → Winkel 0/45/90° zum vorigen Punkt */
  const snapDrawPoint = (x: number, y: number, free0: boolean, prev: { x: number; y: number } | null, skipId?: string, ref?: number | null): { x: number; y: number; snapped: boolean; right?: boolean } => {
    // „Einrasten aus“: nur noch an vorhandene Punkte (zum Schließen), sonst ganz frei
    const free = free0 || !snapOnRef.current;
    const tol = 8 / viewRef.current.scale;
    let best: { x: number; y: number; d: number } | null = null;
    const pt = (px: number, py: number) => { const d = Math.hypot(px - x, py - y); if (d < tol && (!best || d < best.d)) best = { x: px, y: py, d }; };
    // Kanten mit halber Wanddicke (bei Wänden zählt die ganze sichtbare Wand als Fangbereich)
    const segs: { p: number[]; half: number }[] = [];
    for (const it of dataRef.current?.items || []) {
      if (it.id === skipId) continue;
      if (isRoom(it)) { const a = absPoints(it); for (let i = 0; i < a.length; i += 2) pt(a[i], a[i + 1]); segs.push({ p: [...a, a[0], a[1]], half: 0 }); }
      else if (isShape(it) && it.shape !== 'free') {
        const a = absShapePoints(it);
        if (isBoxShape(it.shape)) {
          const [x1, y1, x2, y2] = a;
          const box = [x1, y1, x2, y1, x2, y2, x1, y2];
          for (let i = 0; i < 8; i += 2) pt(box[i], box[i + 1]);
          if (!isRoundBox(it.shape)) segs.push({ p: [...box, x1, y1], half: 0 });
        } else {
          for (let i = 0; i < a.length; i += 2) pt(a[i], a[i + 1]);
          segs.push({ p: it.closed ? [...a, a[0], a[1]] : a, half: it.shape === 'wall' ? it.width / 2 : 0 });
        }
      }
    }
    const d = drawDraftRef.current;
    for (let i = 0; i < d.length; i += 2) pt(d[i], d[i + 1]);
    if (best) return { x: (best as any).x as number, y: (best as any).y as number, snapped: true };
    if (!free) {
      const diff = (a: number, b: number) => Math.abs((((a - b) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
      /**
       * eingerastete Richtung vom vorigen Punkt aus (rechtwinklig zum vorigen Stück, sonst waagerecht/senkrecht/45°).
       * Rastet nur ein, wenn der Zeiger auf dem Bildschirm nah an der Richtung ist (wenige Pixel) –
       * bei langen Stücken also nicht schon bei mehreren Grad Abweichung.
       */
      const L0 = prev ? Math.hypot(x - prev.x, y - prev.y) * viewRef.current.scale : 0;
      const near = (dAng: number, maxDeg: number) => dAng < (maxDeg * Math.PI) / 180 && L0 * Math.sin(dAng) < 6;
      const snapAngle = (ang: number): { a: number; right: boolean } | null => {
        if (ref != null) for (let k = 0; k < 4; k++) {
          const c = ref + (k * Math.PI) / 2;
          if (near(diff(ang, c), 5)) return { a: c, right: k % 2 === 1 };
        }
        const step = Math.PI / 4;
        const c = Math.round(ang / step) * step;
        return near(diff(ang, c), 3.5) ? { a: c, right: false } : null;
      };
      // nächste Kante (T-Anschluss an eine Wand)
      let bs: { x: number; y: number; d: number; ax: number; ay: number; bx: number; by: number; half: number } | null = null;
      for (const s of segs) for (let i = 0; i + 3 < s.p.length; i += 2) {
        // die Wand, an der das Stück beginnt, zieht den Zeiger nicht zurück
        if (prev && projectOnSegment(prev.x, prev.y, s.p[i], s.p[i + 1], s.p[i + 2], s.p[i + 3]).d < 0.5) continue;
        const p = projectOnSegment(x, y, s.p[i], s.p[i + 1], s.p[i + 2], s.p[i + 3]);
        if (p.d < tol * 0.7 + s.half && (!bs || p.d - s.half < bs.d - bs.half)) bs = { ...p, ax: s.p[i], ay: s.p[i + 1], bx: s.p[i + 2], by: s.p[i + 3], half: s.half };
      }
      if (bs && prev) {
        // Ende an einer Wand: dort, wo das Stück im eingerasteten Winkel auf die Wand trifft …
        const ex = bs.bx - bs.ax, ey = bs.by - bs.ay, el = Math.hypot(ex, ey) || 1;
        const onSeg = (qx: number, qy: number) => { const t = ((qx - bs!.ax) * ex + (qy - bs!.ay) * ey) / (el * el); return t >= -0.02 && t <= 1.02; };
        const reach = tol * 2 + bs.half;
        const sa = snapAngle(Math.atan2(y - prev.y, x - prev.x));
        if (sa) {
          const dx = Math.cos(sa.a), dy = Math.sin(sa.a);
          const den = dx * ey - dy * ex;
          if (Math.abs(den) > 1e-9) {
            const t = ((bs.ax - prev.x) * ey - (bs.ay - prev.y) * ex) / den;
            const ix = prev.x + t * dx, iy = prev.y + t * dy;
            if (t > tol && onSeg(ix, iy) && Math.hypot(ix - x, iy - y) < reach) return { x: ix, y: iy, snapped: true, right: sa.right };
          }
        }
        // … sonst rechtwinklig auf diese Wand (Lot vom vorigen Punkt)
        const t = ((prev.x - bs.ax) * ex + (prev.y - bs.ay) * ey) / (el * el);
        const fx = bs.ax + t * ex, fy = bs.ay + t * ey;
        if (onSeg(fx, fy) && Math.hypot(fx - x, fy - y) < reach && Math.hypot(fx - prev.x, fy - prev.y) > 1e-6) return { x: fx, y: fy, snapped: true };
        return { x: bs.x, y: bs.y, snapped: true };
      }
      if (bs) return { x: bs.x, y: bs.y, snapped: true };
      if (prev) {
        const L = Math.hypot(x - prev.x, y - prev.y);
        const sa = snapAngle(Math.atan2(y - prev.y, x - prev.x));
        if (sa) return { x: prev.x + L * Math.cos(sa.a), y: prev.y + L * Math.sin(sa.a), snapped: false, right: sa.right };
      }
    }
    return { x, y, snapped: false };
  };
  /**
   * Richtung, zu der rechtwinklig eingerastet wird: das letzte Stück des Linienzugs –
   * oder beim ersten Stück die vorhandene Wand/Linie/Raumkante, an deren Ende oder auf der man ansetzt.
   */
  const refAngle = (d: number[], skipId?: string): number | null => {
    const n = d.length;
    if (n >= 4) return Math.atan2(d[n - 1] - d[n - 3], d[n - 2] - d[n - 4]);
    if (n < 2) return null;
    const px = d[0], py = d[1];
    for (const it of dataRef.current?.items || []) {
      if (it.id === skipId) continue;
      let pts: number[] | null = null;
      if (isShape(it) && (it.shape === 'wall' || it.shape === 'line')) { const a = absShapePoints(it); pts = it.closed ? [...a, a[0], a[1]] : a; }
      else if (isRoom(it)) { const a = absPoints(it); pts = [...a, a[0], a[1]]; }
      if (!pts) continue;
      for (let i = 0; i + 3 < pts.length; i += 2) {
        if (projectOnSegment(px, py, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]).d < 0.5) return Math.atan2(pts[i + 3] - pts[i + 1], pts[i + 2] - pts[i]);
      }
    }
    return null;
  };
  const finishMeasure = () => {
    const t = toolRef.current;
    const p = drawDraftRef.current;
    if (p.length >= 4) setMeasureResult({ pts: p, area: t.kind === 'measure' && t.mode === 'area' && p.length >= 6 });
    setDrawDraft([]);
    setHoverPt(null);
  };
  const isPointTool = (t: Tool) => isPolyTool(t) || t.kind === 'measure' || t.kind === 'calib';
  const finishPoly = () => { if (toolRef.current.kind === 'measure') finishMeasure(); else if (isPolyTool(toolRef.current)) finishDraw(); };
  const drawClickPoint = (x: number, y: number, free: boolean) => {
    const t = toolRef.current;
    const d = drawDraftRef.current;
    const prev = d.length >= 2 ? { x: d[d.length - 2], y: d[d.length - 1] } : null;
    const p = snapDrawPoint(x, y, free, prev, undefined, t.kind === 'draw' ? refAngle(d) : null);
    // Abdecken mit Bogen: 1. Tippen = Bogenpunkt, 2. Tippen = Ende des Bogens
    if (t.kind === 'draw' && t.shape === 'cover' && coverModeRef.current === 'bogen' && prev) {
      if (Math.hypot(p.x - prev.x, p.y - prev.y) < 2 / viewRef.current.scale) return;
      const m = arcMidRef.current;
      if (!m) { setArcMid({ x: p.x, y: p.y }); return; }
      setArcMid(null);
      const arc = arcThrough(prev.x, prev.y, m.x, m.y, p.x, p.y);
      // Bogen zurück zum Startpunkt → Abdeckung fertig
      if (d.length >= 2 && Math.hypot(p.x - d[0], p.y - d[1]) < 1e-6) { setDrawDraft([...d, ...arc.slice(0, -2)]); finishDraw(true); return; }
      setDrawDraft([...d, ...arc]);
      return;
    }
    // Klick auf den Startpunkt schließt den Linienzug
    if (d.length >= 6 && Math.hypot(p.x - d[0], p.y - d[1]) < 1e-6) { if (t.kind === 'measure') finishMeasure(); else finishDraw(true); return; }
    if (prev && Math.hypot(p.x - prev.x, p.y - prev.y) < 2 / viewRef.current.scale) return;
    const nd = [...d, p.x, p.y];
    if (t.kind === 'calib' && nd.length >= 4) { setCalibPts(nd); setDrawDraft([]); setHoverPt(null); return; }
    setDrawDraft(nd);
  };

  // ------------------------------------------------------------------ Bauteile (Tür, Fenster, Öffnung, Treppe)
  const curScale = () => parseScale(dataRef.current?.meta.massstab || '');
  /**
   * Tür/Fenster an die nächste Wand anlegen: Mitte auf die Wandachse, Drehung entlang der Wand, Wandstärke übernehmen.
   * Aufschlag zu der Seite, auf der der Zeiger ist. prefRot: bei mehreren gleichwertigen Drehungen die nächstliegende.
   */
  const snapPart = (x: number, y: number, skipId?: string, prefRot?: number, from?: { x: number; y: number; flipY: boolean }): PartPlace | null => {
    const tol = 12 / viewRef.current.scale;
    let best: { px: number; py: number; d: number; ang: number; depth: number | null } | null = null;
    const seg = (ax: number, ay: number, bx: number, by: number, half: number, depth: number | null) => {
      const p = projectOnSegment(x, y, ax, ay, bx, by);
      if (p.d <= half + tol && (!best || p.d < best.d)) best = { px: p.x, py: p.y, d: p.d, ang: (Math.atan2(by - ay, bx - ax) * 180) / Math.PI, depth };
    };
    for (const it of dataRef.current?.items || []) {
      if (it.id === skipId || it.meta?.review === 'deleted') continue;
      if (isShape(it) && (it.shape === 'wall' || it.shape === 'line')) {
        const a = absShapePoints(it);
        const pts = it.closed ? [...a, a[0], a[1]] : a;
        for (let i = 0; i + 3 < pts.length; i += 2) seg(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], it.shape === 'wall' ? it.width / 2 : 0, it.shape === 'wall' ? it.width : null);
      } else if (isRoom(it)) {
        const a = absPoints(it);
        const pts = [...a, a[0], a[1]];
        for (let i = 0; i + 3 < pts.length; i += 2) seg(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], 0, null);
      }
    }
    if (!best) return null;
    const b = best as { px: number; py: number; d: number; ang: number; depth: number | null };
    let rot = ((b.ang % 180) + 180) % 180; // 0 … <180
    if (rot >= 90) rot -= 180; // -90 … <90: Beschriftung bleibt lesbar
    // Verschieben: die Tür schlägt zu der Seite auf, von der sie gekommen ist (z. B. aus dem Raum an die Wand gezogen → in den Raum)
    const ra = (rot * Math.PI) / 180, sy = from?.flipY ? -1 : 1;
    const toward = from ? (sy * Math.sin(ra)) * (from.x - b.px) + (-sy * Math.cos(ra)) * (from.y - b.py) : 0;
    if (from && Math.abs(toward) > Math.hypot(from.x - b.px, from.y - b.py) * 0.3) {
      if (toward < 0) rot += 180;
    } else if (prefRot != null) {
      const diff = (a: number) => Math.abs((((a - prefRot) % 360) + 540) % 360 - 180);
      if (diff(rot + 180) < diff(rot)) rot += 180;
    }
    const a = (rot * Math.PI) / 180;
    // Zeiger auf der Seite von lokal -y → Tür schlägt dorthin auf
    const side = (x - b.px) * Math.sin(a) - (y - b.py) * Math.cos(a);
    return { x: b.px, y: b.py, rot: norm360(rot), depth: b.depth, flipY: side < 0, snapped: true };
  };
  /** Treppe aus aufgezogenem Rechteck: Lauf in Längsrichtung */
  const stairFromDrag = (d: { x1: number; y1: number; x2: number; y2: number }): PartPlace => {
    const w = Math.abs(d.x2 - d.x1), h = Math.abs(d.y2 - d.y1);
    const along = Math.max(w, h), across = Math.min(w, h);
    const sc = curScale();
    const steps = sc ? clamp(Math.round((along * ptToM(sc)) / 0.27), 3, 40) : partStyle.steps;
    return { x: (d.x1 + d.x2) / 2, y: (d.y1 + d.y2) / 2, rot: h >= w ? 0 : 90, depth: along, width: across, flipY: false, snapped: false, steps };
  };
  const placeFor = (part: PartType, x: number, y: number): PartPlace => {
    if (isWallPart(part)) {
      const s = snapPart(x, y);
      if (s) return s;
    }
    return { x, y, rot: partRotRef.current, depth: null, flipY: false, snapped: false };
  };
  const partFromPlace = (part: PartType, pl: PartPlace): PartItem => {
    const sc = curScale();
    const width = pl.width ?? cmToPt(partStyle.cm[part], sc);
    const depth = part === 'stair' ? (pl.depth ?? cmToPt(partStyle.stairLenCm, sc))
      : part === 'spiral' ? width
      : (pl.depth ?? cmToPt(drawStyle.wallCm, sc));
    return {
      id: uid(), kind: 'part', part, x: pl.x, y: pl.y, rotation: pl.rot, width, depth, flipX: false, flipY: pl.flipY,
      steps: pl.steps ?? (part === 'spiral' ? partStyle.spiralSteps : partStyle.steps), stroke: '#222222', label: '', meta: newMeta(),
    };
  };
  const addPart = (part: PartType, pl: PartPlace) => {
    if (readOnlyRef.current) return;
    if (!layerEditable('bau')) { showToast('Die Ebene „Umzeichnen“ ist ausgeblendet oder gesperrt.'); return; }
    const it = partFromPlace(part, pl);
    applyItems((cur) => [...cur, it]);
    setSelectedIds([it.id]);
  };

  // ------------------------------------------------------------------ Länge eintippen (Wand, Linie, Raum)
  /** aktiver Linienzug: Wand/Linie/Abdeckung oder Raum */
  const lenDraft = () => (toolRef.current.kind === 'room' ? roomDraftRef.current : isPolyTool(toolRef.current) ? drawDraftRef.current : null);
  /** nächsten Punkt mit eingetippter Länge setzen; Richtung: dir, sonst Richtung zum Zeiger, sonst wie das letzte Stück, sonst nach rechts */
  const addLenPoint = (dir?: { dx: number; dy: number }) => {
    const d = lenDraft();
    if (!d || d.length < 2) return;
    const val = Number(lenInput.replace(',', '.'));
    if (!(val > 0)) return;
    const u = dataRef.current?.meta.unit || 'm';
    const L = val / UNIT_FACTOR[u] / ptToM(curScale() || 50);
    const lx = d[d.length - 2], ly = d[d.length - 1];
    let v = dir || null;
    if (!v && hoverPt && Math.hypot(hoverPt.x - lx, hoverPt.y - ly) > 1e-6) v = { dx: hoverPt.x - lx, dy: hoverPt.y - ly };
    if (!v && d.length >= 4) v = { dx: lx - d[d.length - 4], dy: ly - d[d.length - 3] };
    if (!v) v = { dx: 1, dy: 0 };
    const n = Math.hypot(v.dx, v.dy) || 1;
    const nx = lx + (v.dx / n) * L, ny = ly + (v.dy / n) * L;
    setLenInput('');
    setHoverPt(null);
    // wieder am Startpunkt angekommen → Wand/Raum schließen
    if (d.length >= 6 && Math.hypot(nx - d[0], ny - d[1]) < 0.5) {
      lenInputRef.current?.blur();
      if (toolRef.current.kind === 'room') { setRoomDraft(d); finishRoom(); } else { setDrawDraft(d); finishDraw(true); }
      return;
    }
    if (toolRef.current.kind === 'room') setRoomDraft([...d, nx, ny]); else setDrawDraft([...d, nx, ny]);
  };

  // ------------------------------------------------------------------ Tastatur
  const keyHandlers = useRef<any>({});
  keyHandlers.current = { undo, redo, deleteItems, copySel, paste, duplicateSel, rotateSel, selectedIds, items, fit, finishRoom, finishDraw, finishPoly, rotStep };
  useEffect(() => {
    const isField = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    const down = (e: KeyboardEvent) => {
      if (isField(e.target)) return;
      // ein Dialog ist offen (z. B. Symbol-Editor) → Tasten gehören dem Dialog
      if (document.querySelector('.modal-back')) return;
      const k = keyHandlers.current;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (e.code === 'Space') { spaceRef.current = true; e.preventDefault(); return; }
      // Zahl tippen beim Wand-/Linien-/Raum-Zeichnen → Längenfeld
      const ld = toolRef.current.kind === 'room' ? roomDraftRef.current : isPolyTool(toolRef.current) ? drawDraftRef.current : null;
      if (ld && ld.length >= 2 && !mod && /^[0-9]$/.test(e.key) && lenInputRef.current) {
        e.preventDefault();
        setLenInput(e.key);
        lenInputRef.current.focus();
        return;
      }
      // Bauteil frei setzen: R dreht die Vorschau
      { const ft = toolRef.current; if (ft.kind === 'frame' && key === 'r' && !mod) { setTool({ ...ft, orient: ft.orient === 'h' ? 'v' : 'h' }); return; } }
      if (toolRef.current.kind === 'part' && key === 'r' && !mod) { setPartRot(norm360(partRotRef.current + (e.shiftKey ? -15 : 15))); return; }
      // beim Raum-Zeichnen: Enter = fertig, Rücktaste = letzte Ecke weg, Esc = verwerfen
      if (toolRef.current.kind === 'room' && roomDraftRef.current.length) {
        if (key === 'enter') { e.preventDefault(); k.finishRoom(); return; }
        if (key === 'backspace' || key === 'delete') { e.preventDefault(); setRoomDraft(roomDraftRef.current.slice(0, -2)); return; }
        if (key === 'escape') { setRoomDraft([]); setHoverPt(null); return; }
      }
      // beim Wand-/Linien-Zeichnen genauso
      if (isPointTool(toolRef.current) && drawDraftRef.current.length) {
        if (key === 'enter') { e.preventDefault(); k.finishPoly(); return; }
        if (key === 'backspace' || key === 'delete') { e.preventDefault(); if (arcMidRef.current) setArcMid(null); else setDrawDraft(drawDraftRef.current.slice(0, -2)); return; }
        if (key === 'escape') { setDrawDraft([]); setArcMid(null); setHoverPt(null); return; }
      }
      if (mod && key === 'z' && !e.shiftKey) { e.preventDefault(); k.undo(); }
      else if (mod && (key === 'y' || (key === 'z' && e.shiftKey))) { e.preventDefault(); k.redo(); }
      else if (mod && key === 'c') { k.copySel(); }
      else if (mod && key === 'v') { e.preventDefault(); k.paste(); }
      else if (mod && key === 'd') { e.preventDefault(); k.duplicateSel(); }
      else if (mod && key === 'a') { e.preventDefault(); setSelectedIds(k.items.map((i: Item) => i.id)); }
      else if (key === 'delete' || key === 'backspace') { e.preventDefault(); k.deleteItems(k.selectedIds); }
      else if (key === 'escape') { setTool({ kind: 'select' }); setSelectedIds([]); }
      else if (key === 'v') setTool({ kind: 'select' });
      else if (key === 'h') setTool({ kind: 'pan' });
      else if (key === 't') setTool({ kind: 'text' });
      else if (key === 'g') setTool({ kind: 'room' });
      else if (key === 'w') setTool({ kind: 'draw', shape: 'wall' });
      else if (key === 'l') setTool({ kind: 'draw', shape: 'line' });
      else if (key === 'b') setTool({ kind: 'part', part: toolRef.current.kind === 'part' ? toolRef.current.part : 'door' });
      else if (key === 'm') setTool({ kind: 'measure', mode: 'len' });
      else if (key === 'r') { const st = k.rotStep || 1; k.rotateSel(e.shiftKey ? -st : st); }
      else if (key === '0' || key === 'f') k.fit();
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') spaceRef.current = false; };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  // ------------------------------------------------------------------ Auswahl-Rahmen (Transformer)
  useEffect(() => {
    const tr = trRef.current;
    const stage = stageRef.current;
    if (!tr || !stage) return;
    // ein markierter Rahmen hängt mit seinen Betriebsmitteln am Auswahlrahmen → Größer/kleiner ziehen nimmt alles mit
    const ids = new Set<string>();
    for (const id of selectedIds) {
      const it = items.find((i) => i.id === id);
      if (!it || it.kind === 'room' || it.kind === 'shape' || it.kind === 'part' || !canMove(it) || !isVisible(it)) continue;
      ids.add(id);
      if (isFrame(it)) for (const m of it.ids) { const d = items.find((i) => i.id === m); if (d && canMove(d) && isVisible(d)) ids.add(m); }
    }
    const nodes = [...ids].map((id) => stage.findOne('#' + id)).filter(Boolean) as Konva.Node[];
    tr.nodes(nodes);
    tr.getLayer()?.batchDraw();
  });

  // ------------------------------------------------------------------ Zeiger auf der Zeichenfläche
  const findItemNode = (target: Konva.Node | null): Konva.Node | null => {
    let n: Konva.Node | null = target;
    while (n && n !== stageRef.current) {
      if (n.hasName('item')) return n;
      n = n.getParent() as Konva.Node | null;
    }
    return null;
  };

  // ------------------------------------------------------------------ Eigene Ebenen aus Linien des Plans (z. B. Möbel)
  const startStylePick = (layerId?: string) => {
    const l = layerId ? dataRef.current?.meta.styleLayers?.find((x) => x.id === layerId) : undefined;
    setStylePick({ keys: l ? [...l.keys] : [], name: l ? l.name : 'Möbel', except: l?.except ? l.except.map((p) => [...p]) : [], exMode: false });
    setExDrag(null);
    setSelectedIds([]);
    setTool({ kind: 'stylepick', layerId: l?.id });
  };
  const pickStyleTap = (x: number, y: number) => {
    if (!styleAna) return;
    const hidden = new Set(specFromKey(styleHidden).keys());
    const key = pickStyle(styleAna, x, y, 8 / viewRef.current.scale, hidden);
    if (!key) { showToast('Dort ist keine Linie – genauer auf eine Linie tippen (vorher hineinzoomen).'); return; }
    setStylePick((p) => ({ ...p, keys: p.keys.includes(key) ? p.keys.filter((k) => k !== key) : [...p.keys, key] }));
  };
  const saveStyleLayer = () => {
    const d = dataRef.current;
    if (!d || !stylePick.keys.length || tool.kind !== 'stylepick') return;
    const name = stylePick.name.trim() || 'Ebene';
    const keys = stylePick.keys;
    // ein Stift gehört nur zu einer Ebene
    const others = (d.meta.styleLayers || []).filter((l) => l.id !== tool.layerId)
      .map((l) => ({ ...l, keys: l.keys.filter((k) => !keys.includes(k)) })).filter((l) => l.keys.length);
    const old = d.meta.styleLayers?.find((l) => l.id === tool.layerId);
    const layer = { id: old?.id || uid(), name, keys, visible: false, except: stylePick.except };
    const list = old ? (d.meta.styleLayers || []).map((l) => (l.id === old.id ? layer : others.find((o) => o.id === l.id))).filter(Boolean) as typeof others : [...others, layer];
    updateData({ meta: { ...d.meta, styleLayers: list } });
    setTool({ kind: 'select' });
    showToast(`Ebene „${name}“ ${old ? 'geändert' : 'angelegt'} und ausgeblendet – unter Ebenen wieder einblendbar.`);
  };

  const onStagePointerDown = (e: Konva.KonvaEventObject<PointerEvent>) => {
    const evt = e.evt;
    if (evt.pointerType === 'touch' && fingerPans) return;
    if (evt.button === 1 || evt.button === 2 || spaceRef.current || tool.kind === 'pan') return;
    const stage = stageRef.current!;
    const pos = stage.getRelativePointerPosition();
    if (!pos) return;
    lastDowns.current = [...lastDowns.current.slice(-1), { x: evt.clientX, y: evt.clientY }];
    if (tool.kind === 'stylepick') {
      if (stylePick.exMode) setExDrag([pos.x, pos.y]); // Ausnahme-Bereich aufziehen
      else pickStyleTap(pos.x, pos.y);
      return;
    }
    if (tool.kind === 'frame') { placeFrame(tool.fach, tool.orient, pos.x, pos.y); setTool({ kind: 'select' }); return; }
    if (tool.kind === 'place') { const s = snapDevice(pos.x, pos.y, [], evt.altKey, { symbolId: tool.symbolId, rotation: 0, scale: 1 }); placeSymbol(tool.symbolId, s.x, s.y); setGuides(null); return; }
    if (tool.kind === 'tpl') { const t = templates.find((x) => x.id === tool.id); if (t) placeTemplate(t, pos.x, pos.y); return; }
    if (tool.kind === 'text') { addText(pos.x, pos.y); setTool({ kind: 'select' }); return; }
    if (tool.kind === 'part') {
      if (readOnly) return;
      if (!layerEditable('bau')) { showToast('Die Ebene „Umzeichnen“ ist ausgeblendet oder gesperrt.'); return; }
      // Treppe: gedrückt halten und aufziehen; sonst sofort setzen
      if (tool.part === 'stair') { setPartDrag({ x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y }); return; }
      addPart(tool.part, placeFor(tool.part, pos.x, pos.y));
      return;
    }
    if (tool.kind === 'room') {
      if (readOnly) return;
      if (!roomDraftRef.current.length) {
        // erster Punkt: gedrückt halten und ziehen = Rechteck, nur tippen = Vieleck beginnen
        const p = snapRoomPoint(pos.x, pos.y, evt.altKey);
        setRectDrag({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
      } else roomClickPoint(pos.x, pos.y, evt.altKey);
      return;
    }
    if (tool.kind === 'calib' && calibPts && pageTextsRef.current) {
      // Strecke steht schon: Tippen auf eine Maßzahl im Plan übernimmt deren Wert
      const res = pickDimension(pageTextsRef.current, pos.x, pos.y, 8 / viewRef.current.scale);
      if (res) {
        setCalibInput(String(res.value).replace('.', ','));
        setCalibPick({ label: res.label, boxes: res.boxes });
        const d = dataRef.current;
        if (d && d.meta.unit !== res.unit) updateData({ meta: { ...d.meta, unit: res.unit } });
        return;
      }
    }
    if (tool.kind === 'measure' || tool.kind === 'calib') {
      if (!drawDraftRef.current.length) { setMeasureResult(null); if (tool.kind === 'calib') { setCalibPts(null); setCalibInput(''); setCalibPick(null); } }
      drawClickPoint(pos.x, pos.y, evt.altKey);
      return;
    }
    if (tool.kind === 'draw') {
      if (readOnly) return;
      if (!layerEditable('bau')) { showToast('Die Ebene „Umzeichnen“ ist ausgeblendet oder gesperrt.'); return; }
      if (isFreeDraw(tool)) { setDrawDrag([pos.x, pos.y]); return; }
      if (isPolyTool(tool) && drawDraftRef.current.length) { drawClickPoint(pos.x, pos.y, evt.altKey); return; }
      // erster Punkt: gedrückt halten und ziehen = ein Stück / Form aufziehen, nur tippen = Linienzug beginnen
      const p = snapDrawPoint(pos.x, pos.y, evt.altKey, null);
      setDrawDrag([p.x, p.y, p.x, p.y]);
      return;
    }
    if (e.target.getParent()?.className === 'Transformer') return;
    const node = findItemNode(e.target);
    if (node) {
      const id = node.id();
      if (evt.shiftKey || evt.ctrlKey || evt.metaKey) setSelectedIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
      else if (!selectedIds.includes(id)) setSelectedIds([id]);
      return;
    }
    if (!(evt.shiftKey || evt.ctrlKey)) setSelectedIds([]);
    if (selMode === 'line') setSelPath({ mode: 'line', pts: [pos.x, pos.y, pos.x, pos.y] });
    else if (selMode === 'lasso') setSelPath({ mode: 'lasso', pts: [pos.x, pos.y] });
    else setSelBox({ x1: pos.x, y1: pos.y, x2: pos.x, y2: pos.y });
  };
  const onStagePointerMove = (e: Konva.KonvaEventObject<PointerEvent>) => {
    if (tool.kind === 'stylepick') {
      const pos = stageRef.current?.getRelativePointerPosition();
      if (!pos || !exDrag) return;
      if (exShape === 'rect') setExDrag([exDrag[0], exDrag[1], pos.x, pos.y]);
      else if (Math.hypot(pos.x - exDrag[exDrag.length - 2], pos.y - exDrag[exDrag.length - 1]) > 3 / viewRef.current.scale) setExDrag([...exDrag, pos.x, pos.y]);
      return;
    }
    if (tool.kind === 'frame') {
      const pos = stageRef.current?.getRelativePointerPosition();
      if (pos) setPlaceGhost({ x: pos.x, y: pos.y });
      return;
    }
    if (tool.kind === 'place') {
      const pos = stageRef.current?.getRelativePointerPosition();
      if (!pos) return;
      const s = snapDevice(pos.x, pos.y, [], e.evt.altKey, { symbolId: tool.symbolId, rotation: 0, scale: 1 });
      setPlaceGhost({ x: s.x, y: s.y });
      setGuides(s.gx != null || s.gy != null ? { gx: s.gx, gy: s.gy } : null);
      return;
    }
    if (tool.kind === 'part') {
      const pos = stageRef.current?.getRelativePointerPosition();
      if (!pos) return;
      const pd = partDragRef.current;
      if (pd) setPartDrag({ ...pd, x2: pos.x, y2: pos.y });
      else setPartGhost(placeFor(tool.part, pos.x, pos.y));
      return;
    }
    if (tool.kind === 'room') {
      const pos = stageRef.current?.getRelativePointerPosition();
      if (!pos) return;
      const rd = rectDragRef.current;
      if (rd) {
        const p = snapRoomPoint(pos.x, pos.y, true);
        setRectDrag({ ...rd, x2: p.x, y2: p.y });
      } else if (roomDraftRef.current.length) {
        setHoverPt(snapRoomPoint(pos.x, pos.y, e.evt.altKey));
      }
      return;
    }
    if (tool.kind === 'measure' || tool.kind === 'calib') {
      const pos = stageRef.current?.getRelativePointerPosition();
      const d = drawDraftRef.current;
      if (pos && d.length) setHoverPt(snapDrawPoint(pos.x, pos.y, e.evt.altKey, { x: d[d.length - 2], y: d[d.length - 1] }));
      return;
    }
    if (tool.kind === 'draw') {
      const pos = stageRef.current?.getRelativePointerPosition();
      if (!pos) return;
      const dd = drawDragRef.current;
      if (dd) {
        if (isFreeDraw(tool)) {
          const lx = dd[dd.length - 2], ly = dd[dd.length - 1];
          if (Math.hypot(pos.x - lx, pos.y - ly) > 1.5 / viewRef.current.scale) setDrawDrag([...dd, pos.x, pos.y]);
        } else {
          const poly = isPolyTool(tool) && (tool.shape !== 'cover' || coverModeRef.current === 'ecken');
          const p = snapDrawPoint(pos.x, pos.y, e.evt.altKey, poly ? { x: dd[0], y: dd[1] } : null, undefined, poly ? refAngle([dd[0], dd[1]]) : null);
          setDrawDrag([dd[0], dd[1], p.x, p.y]);
          setHoverPt(p);
        }
      } else if (drawDraftRef.current.length) {
        const d = drawDraftRef.current;
        setHoverPt(snapDrawPoint(pos.x, pos.y, e.evt.altKey, { x: d[d.length - 2], y: d[d.length - 1] }, undefined, refAngle(d)));
      }
      return;
    }
    if (selPath) {
      const pos = stageRef.current?.getRelativePointerPosition();
      if (!pos) return;
      const p = selPath.pts;
      if (selPath.mode === 'line') setSelPath({ mode: 'line', pts: [p[0], p[1], pos.x, pos.y] });
      else if (Math.hypot(pos.x - p[p.length - 2], pos.y - p[p.length - 1]) > 3 / viewRef.current.scale) setSelPath({ mode: 'lasso', pts: [...p, pos.x, pos.y] });
      return;
    }
    if (!selBox) return;
    const pos = stageRef.current?.getRelativePointerPosition();
    if (pos) setSelBox({ ...selBox, x2: pos.x, y2: pos.y });
  };
  const onStagePointerUp = () => {
    const dd = drawDragRef.current;
    const t = toolRef.current;
    if (t.kind === 'stylepick' && exDrag) {
      setExDrag(null);
      const minPx = 8 / viewRef.current.scale;
      let poly: number[] | null = null;
      if (exShape === 'rect' && exDrag.length === 4) {
        const [x1, y1, x2, y2] = exDrag;
        if (Math.abs(x2 - x1) > minPx && Math.abs(y2 - y1) > minPx) poly = [x1, y1, x2, y1, x2, y2, x1, y2];
      } else if (exShape === 'lasso' && exDrag.length >= 8) poly = exDrag;
      if (poly) { const p = poly; setStylePick((s) => ({ ...s, except: [...s.except, p] })); return; }
      // nur getippt: eine vorhandene Ausnahme an dieser Stelle wieder entfernen
      const [x, y] = exDrag;
      const i = stylePick.except.findIndex((a) => pathInAreas([[x, y]], [a]));
      if (i >= 0) setStylePick((s) => ({ ...s, except: s.except.filter((_, k) => k !== i) }));
      else showToast(exShape === 'rect' ? 'Ausnahme: gedrückt halten und ein Rechteck um das ziehen, was sichtbar bleiben soll.' : 'Ausnahme: gedrückt halten und das, was sichtbar bleiben soll, umkreisen.');
      return;
    }
    const pd = partDragRef.current;
    if (pd && t.kind === 'part') {
      setPartDrag(null);
      const minPx = 8 / viewRef.current.scale;
      if (Math.abs(pd.x2 - pd.x1) > minPx && Math.abs(pd.y2 - pd.y1) > minPx) addPart(t.part, stairFromDrag(pd));
      else addPart(t.part, { x: pd.x1, y: pd.y1, rot: partRotRef.current, depth: null, flipY: false, snapped: false });
      return;
    }
    if (dd && t.kind === 'draw') {
      setDrawDrag(null);
      setHoverPt(null);
      const minPx = 8 / viewRef.current.scale;
      if (t.shape === 'free') {
        if (dd.length >= 4) addShape('free', simplify(dd, 0.6 / viewRef.current.scale));
        return;
      }
      const [x1, y1, x2, y2] = dd;
      // Abdecken „Linie“ / „Bogen“: Ecke für Ecke wie beim Raum – Ziehen = erstes Stück (wie bei der Linie), Tippen = erste Ecke
      if (t.shape === 'cover' && (coverModeRef.current === 'ecken' || coverModeRef.current === 'bogen')) {
        setDrawDraft(coverModeRef.current === 'ecken' && Math.hypot(x2 - x1, y2 - y1) > minPx ? [x1, y1, x2, y2] : [x1, y1]);
        return;
      }
      if (isBoxShape(t.shape)) {
        const round = t.shape === 'cover' && coverModeRef.current === 'rund';
        if (Math.abs(x2 - x1) > minPx && Math.abs(y2 - y1) > minPx) addShape(round ? 'coverround' : t.shape, [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]);
        else if (round) showToast('Runde Abdeckung: gedrückt halten und Kreis/Ellipse aufziehen.');
        else if (t.shape === 'cover') showToast('Rechteck-Abdeckung: gedrückt halten und aufziehen. Ecke für Ecke: „╱ Linie“ wählen.');
        else showToast('Zum Zeichnen gedrückt halten und aufziehen.');
        return;
      }
      if (Math.hypot(x2 - x1, y2 - y1) > minPx) addShape(t.shape, dd);
      else setDrawDraft([x1, y1]);
      return;
    }
    const rd = rectDragRef.current;
    if (rd) {
      const { x1, y1, x2, y2 } = rd;
      setRectDrag(null);
      const minPx = 8 / viewRef.current.scale;
      if (Math.abs(x2 - x1) > minPx && Math.abs(y2 - y1) > minPx) addRoom([x1, y1, x2, y1, x2, y2, x1, y2]);
      else setRoomDraft([x1, y1]);
      return;
    }
    if (selPath) {
      const { mode, pts } = selPath;
      setSelPath(null);
      const lasso = mode === 'lasso';
      let len = 0;
      for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
      if (len < 6 / view.scale || (lasso && pts.length < 6)) return;
      const stage = stageRef.current!;
      const hits = stage.find('.item').filter((n) => {
        const it = itemById(n.id());
        if (!it) return false;
        // Räume nur, wenn sie ganz in der Schlinge liegen (mit der Linie nie – sonst hätte man ständig den Raum mit dabei)
        if (it.kind === 'room') { const p = absPoints(it); if (!lasso) return false; for (let i = 0; i < p.length; i += 2) if (!pointInPoly(p[i], p[i + 1], pts)) return false; return true; }
        if (it.kind === 'shape') return shapeTouchesPath(it, pts, lasso);
        const r = n.getClientRect({ relativeTo: stage as any });
        return polyTouchesPath([r.x, r.y, r.x + r.width, r.y, r.x + r.width, r.y + r.height, r.x, r.y + r.height], true, true, pts, lasso);
      }).map((n) => n.id());
      setSelectedIds((s) => Array.from(new Set([...s, ...hits])));
      return;
    }
    if (!selBox) return;
    const box = { x: Math.min(selBox.x1, selBox.x2), y: Math.min(selBox.y1, selBox.y2), width: Math.abs(selBox.x2 - selBox.x1), height: Math.abs(selBox.y2 - selBox.y1) };
    setSelBox(null);
    if (box.width < 2 / view.scale && box.height < 2 / view.scale) return;
    const stage = stageRef.current!;
    const hits = stage.find('.item').filter((n) => {
      const r = n.getClientRect({ relativeTo: stage as any });
      // Räume nur, wenn sie ganz im Rahmen liegen (sonst würde man beim Auswählen von Symbolen immer den Raum mitnehmen)
      const it = itemById(n.id());
      const k = it?.kind;
      if (k === 'room') return r.x >= box.x && r.y >= box.y && r.x + r.width <= box.x + box.width && r.y + r.height <= box.y + box.height;
      // Zeichnungen (Wände, Linien, Rechtecke …): es reicht, ein Stück davon zu berühren
      if (k === 'shape') return shapeTouchesBox(it as ShapeItem, box);
      return r.x < box.x + box.width && r.x + r.width > box.x && r.y < box.y + box.height && r.y + r.height > box.y;
    }).map((n) => n.id());
    setSelectedIds((s) => Array.from(new Set([...s, ...hits])));
  };

  const dragCommitPending = useRef(false);
  const onItemDragStart = (e: Konva.KonvaEventObject<DragEvent>) => {
    if (lastPointerType.current === 'touch' && fingerPansRef.current) { e.target.stopDrag(); return; }
    const id = e.target.id();
    if (!selectedIds.includes(id)) { setSelectedIds([id]); groupDrag.current = null; return; }
    // mehrere markiert: alle anderen markierten Teile ziehen mit (Wände, Linien, Räume, Türen … – nicht nur Symbole)
    const stage = stageRef.current;
    if (!stage || selectedIds.length < 2) { groupDrag.current = null; return; }
    const trIds = new Set((trRef.current?.nodes() || []).map((n) => n.id()));
    const others = new Map<string, { n: Konva.Node; x: number; y: number }>();
    for (const sid of selectedIds) {
      if (sid === id) continue;
      const it = itemById(sid);
      if (!it || !canMove(it)) continue;
      // hängen beide am Auswahlrahmen, bewegt Konva sie schon selbst
      if (trIds.has(id) && trIds.has(sid)) continue;
      const n = stage.findOne('#' + sid);
      if (n) others.set(sid, { n, x: n.x(), y: n.y() });
    }
    groupDrag.current = others.size ? { id, x: e.target.x(), y: e.target.y(), others } : null;
  };
  /** beim Ziehen: die mitgezogenen Teile um dasselbe Stück verschieben */
  const onStageDragMove = (e: Konva.KonvaEventObject<DragEvent>) => {
    const g = groupDrag.current;
    if (!g || e.target.id() !== g.id) return;
    const dx = e.target.x() - g.x, dy = e.target.y() - g.y;
    for (const o of g.others.values()) o.n.position({ x: o.x + dx, y: o.y + dy });
  };
  /** Betriebsmittel ziehen: einrasten (nur wenn eines allein gezogen wird) */
  const onDeviceDragMove = (e: Konva.KonvaEventObject<DragEvent>) => {
    if (selectedIds.length > 1) return;
    const n = e.target;
    const me = itemById(n.id());
    const s = snapDevice(n.x(), n.y(), [n.id()], (e.evt as any)?.altKey, me?.kind === 'device' ? me : undefined);
    n.position({ x: s.x, y: s.y });
    setGuides(s.gx != null || s.gy != null ? { gx: s.gx, gy: s.gy } : null);
  };
  const onItemDragEnd = () => {
    setGuides(null);
    groupDrag.current = null;
    if (dragCommitPending.current) return;
    dragCommitPending.current = true;
    window.setTimeout(() => {
      dragCommitPending.current = false;
      const stage = stageRef.current;
      if (!stage) return;
      const pos = new Map<string, Partial<PartItem>>();
      const ps = partSnapDrag.current;
      partSnapDrag.current = null;
      stage.find('.item').forEach((n) => {
        const it = itemById(n.id());
        if (!it) return;
        const moved = Math.abs(n.x() - it.x) > 1e-6 || Math.abs(n.y() - it.y) > 1e-6;
        // Bauteil an eine Wand angelegt: Drehung (und Wandstärke) mit übernehmen
        if (it.kind === 'part' && (moved || Math.abs(n.rotation() - it.rotation) > 1e-6)) {
          pos.set(it.id, { x: n.x(), y: n.y(), rotation: norm360(n.rotation()), ...(ps?.id === it.id && ps.depth ? { depth: ps.depth } : {}) });
        } else if (moved) pos.set(it.id, { x: n.x(), y: n.y() });
      });
      // alle Betriebsmittel eines Rahmens gemeinsam verschoben → Rahmen wandert mit
      for (const f of dataRef.current?.items || []) {
        if (!isFrame(f) || pos.has(f.id) || !f.ids.length) continue;
        const ms = f.ids.map((id) => ({ it: itemById(id), p: pos.get(id) }));
        if (ms.some((m) => !m.it || !m.p)) continue;
        const dx = ms[0].p!.x! - ms[0].it!.x, dy = ms[0].p!.y! - ms[0].it!.y;
        if (ms.every((m) => Math.abs(m.p!.x! - m.it!.x - dx) < 1e-6 && Math.abs(m.p!.y! - m.it!.y - dy) < 1e-6)) pos.set(f.id, { x: f.x + dx, y: f.y + dy });
      }
      if (pos.size) applyItems((cur) => cur.map((i) => (pos.has(i.id) ? { ...i, ...pos.get(i.id)! } as Item : i)));
    }, 0);
  };
  const onTransformEnd = () => {
    const tr = trRef.current;
    if (!tr) return;
    const changes = new Map<string, Item>();
    tr.nodes().forEach((n) => {
      const it = itemById(n.id());
      if (!it) return;
      const k = n.scaleX();
      if (it.kind === 'device') {
        changes.set(it.id, { ...it, x: n.x(), y: n.y(), rotation: norm360(it.rotation + n.rotation()), scale: clamp(it.scale * k, 0.2, 10) });
        n.rotation(0);
      } else if (it.kind === 'text') {
        changes.set(it.id, { ...it, x: n.x(), y: n.y(), rotation: norm360(n.rotation()), fontSize: clamp(Math.round(it.fontSize * k * 10) / 10, 2, 500) });
      } else if (it.kind === 'image') {
        const ky = n.scaleY();
        changes.set(it.id, { ...it, x: n.x(), y: n.y(), rotation: norm360(n.rotation()), w: Math.max(4, it.w * k), h: Math.max(4, it.h * ky) });
      } else if (it.kind === 'frame') {
        changes.set(it.id, { ...it, x: n.x(), y: n.y(), scale: clamp((it.scale || 1) * k, 0.2, 10) });
      }
      n.scaleX(1); n.scaleY(1);
    });
    applyItems((cur) => cur.map((i) => changes.get(i.id) || i));
  };

  // ------------------------------------------------------------------ Symbol aus Seitenleiste ziehen
  const startSymbolDrag = (symbolId: string, e: React.PointerEvent) => {
    if (readOnly) { showToast('Nur Ansicht – Bearbeiten ist gerade nicht möglich.'); return; }
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6) moved = true;
      if (moved) setGhost({ symbolId, x: ev.clientX, y: ev.clientY });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setGhost(null);
      if (!moved) { setTool({ kind: 'place', symbolId }); return; }
      const el = containerRef.current;
      if (!el || ev.type === 'pointercancel') return;
      const r = el.getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) return;
      const v = viewRef.current;
      const s = snapDevice((ev.clientX - r.left - v.x) / v.scale, (ev.clientY - r.top - v.y) / v.scale, [], ev.altKey, { symbolId, rotation: 0, scale: 1 });
      placeSymbol(symbolId, s.x, s.y);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // Neue Pläne: Symbolgröße einmalig an das Papierformat anpassen (A3 = 100 %, A0 ≈ 170 %)
  useEffect(() => {
    const d = dataRef.current;
    if (!bg || !d || d.meta.scaleInit || lock.state !== 'mine' || versionId) return;
    const k = Math.round(Math.min(3, Math.max(1, Math.sqrt(Math.min(bg.width, bg.height) / 842))) * 10) / 10;
    updateData({ meta: { ...d.meta, scaleInit: true, symbolScale: d.items.length ? d.meta.symbolScale : k } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bg, lock.state]);

  // ------------------------------------------------------------------ Darstellung
  if (error) {
    return <div className="center-page"><div className="card"><h2>Plan kann nicht geöffnet werden</h2><p>{error}</p><a className="button" href="#/">Zurück zur Übersicht</a></div></div>;
  }
  if (!data || !info) return <div className="center-page">{loadMsg}</div>;

  const selected = items.filter((i) => selectedIds.includes(i.id));
  const reviewItems = items.filter((i) => i.meta?.review);
  const symbolScale = data.meta.symbolScale || 1;
  const pageW = bg?.width || 842, pageH = bg?.height || 595;
  const placingSym = tool.kind === 'place' ? getSymbol(tool.symbolId) : null;
  const massScale = parseScale(data.meta.massstab);
  const selRoom = selected.length === 1 && selected[0].kind === 'room' && canMove(selected[0]) ? (selected[0] as RoomItem) : null;
  const selRoomPts = selRoom ? (roomEdit?.id === selRoom.id ? roomEdit.points : selRoom.points) : null;
  const hs = 1 / view.scale; // 1 Bildschirmpixel in Planeinheiten
  const snapRoomPointForEdit = (room: RoomItem, idx: number, x: number, y: number) => {
    const tol = 10 * hs;
    let best = { x, y, d: tol };
    for (const it of items) {
      if (!isRoom(it)) continue;
      const a = absPoints(it);
      for (let i = 0; i < a.length; i += 2) {
        if (it.id === room.id && i / 2 === idx) continue;
        const d = Math.hypot(a[i] - x, a[i + 1] - y);
        if (d < best.d) best = { x: a[i], y: a[i + 1], d };
      }
    }
    return best;
  };
  const commitRoomPoints = (id: string, pts: number[]) => {
    roomEditRef.current = null;
    setRoomEdit(null);
    applyItems((cur) => cur.map((i) => (i.id === id && (i.kind === 'room' || i.kind === 'shape') ? { ...i, points: pts } : i)));
  };
  const selShape = selected.length === 1 && selected[0].kind === 'shape' && selected[0].shape !== 'free' && canMove(selected[0]) ? (selected[0] as ShapeItem) : null;
  const selShapePts = selShape ? (roomEdit?.id === selShape.id ? roomEdit.points : selShape.points) : null;
  // Dreh-Griff: bei mehreren markierten Teilen immer; bei einem Teil für Formen, Räume, Rahmen, Bauteile und Text
  // (Betriebsmittel und Bilder haben den Griff am blauen Auswahlrahmen)
  const turnPlanNow = (() => {
    if (tool.kind !== 'select' || roomEdit || !selected.length) return null;
    const one = selected.length === 1 ? selected[0] : null;
    if (one && !((one.kind === 'shape' && one.shape !== 'dim') || one.kind === 'room' || one.kind === 'frame' || one.kind === 'part' || one.kind === 'text')) return null;
    return turnPlan(selectedIds);
  })();
  const shapesLive = items.filter(isShape).map((s) => (roomEdit?.id === s.id ? { ...s, points: roomEdit.points } : s));
  /** Länge für die Anzeige beim Zeichnen */
  const unit = data.meta.unit || 'm';
  const fmtLen = (pt: number) => fmtLenPt(pt, massScale, unit);
  const drawPreview = (() => {
    if (tool.kind !== 'draw') return null;
    const col = tool.shape === 'wall' ? drawStyle.wallColor : drawStyle.stroke;
    const w = tool.shape === 'wall' ? cmToPt(drawStyle.wallCm, massScale) : Math.max(drawStyle.width, 0.5);
    if (drawDrag) {
      // Abdecken „Linie“: erstes Stück wie eine Linie zeigen; „Bogen“: nur der Startpunkt
      if (tool.shape === 'cover' && coverMode === 'bogen') return { pts: drawDrag.slice(0, 2), col, w, box: null as null | number[] };
      if (isFreeDraw(tool) || !isBoxShape(tool.shape) || (tool.shape === 'cover' && coverMode === 'ecken')) return { pts: drawDrag, col, w, box: null as null | number[] };
      return { pts: null, col, w, box: drawDrag };
    }
    // Abdecken mit Bogen: Bogen vom letzten Punkt über den Bogenpunkt zum Zeiger
    if (drawDraft.length && arcMid) {
      const n = drawDraft.length;
      const tail = hoverPt ? arcThrough(drawDraft[n - 2], drawDraft[n - 1], arcMid.x, arcMid.y, hoverPt.x, hoverPt.y) : [arcMid.x, arcMid.y];
      return { pts: [...drawDraft, ...tail], col, w, box: null };
    }
    if (drawDraft.length) return { pts: hoverPt ? [...drawDraft, hoverPt.x, hoverPt.y] : drawDraft, col, w, box: null };
    return null;
  })();
  // Längenanzeige am Zeiger
  const lenLabel = (() => {
    if (tool.kind !== 'measure' && tool.kind !== 'calib' && (tool.kind !== 'draw' || tool.shape === 'free')) return null;
    if (drawDrag && tool.kind === 'draw' && isBoxShape(tool.shape)) {
      const [x1, y1, x2, y2] = drawDrag;
      return { x: x2, y: y2, text: `${fmtLen(Math.abs(x2 - x1))} × ${fmtLen(Math.abs(y2 - y1))}` };
    }
    const p = drawDrag || (drawDraft.length && hoverPt ? [...drawDraft.slice(-2), hoverPt.x, hoverPt.y] : null);
    if (!p || p.length < 4) return null;
    const n = p.length;
    return { x: p[n - 2], y: p[n - 1], text: fmtLen(Math.hypot(p[n - 2] - p[n - 4], p[n - 1] - p[n - 3])) };
  })();
  // Messen: was gerade gemessen wird (laufend) bzw. das Ergebnis
  const measure = (() => {
    if (tool.kind !== 'measure' && tool.kind !== 'calib') return null;
    const pts = tool.kind === 'calib' && calibPts ? calibPts
      : drawDraft.length ? (hoverPt ? [...drawDraft, hoverPt.x, hoverPt.y] : drawDraft) : measureResult?.pts || null;
    if (!pts || pts.length < 2) return null;
    const area = tool.kind === 'measure' && tool.mode === 'area' && pts.length >= 6 && (!!drawDraft.length || !!measureResult?.area);
    const len = polylineLength(pts, area);
    const k = massScale ? ptToM(massScale) : 0;
    return { pts, area, len, lenText: fmtLen(len), areaText: area && k ? fmtM2(polyArea(pts) * k * k) : '', done: !drawDraft.length };
  })();
  // Maßstab ermitteln: aus der Strecke im Plan und der wirklichen Länge
  const calib = (() => {
    if (!calibPts) return null;
    const paperM = (Math.hypot(calibPts[2] - calibPts[0], calibPts[3] - calibPts[1]) * 25.4) / 72 / 1000;
    // Eingabe in der gewählten Einheit → Meter
    const real = Number(calibInput.replace(',', '.')) / UNIT_FACTOR[unit];
    if (!(real > 0) || !(paperM > 0)) return { paperMm: paperM * 1000, exact: 0, std: 0 };
    const exact = real / paperM;
    const std = STD_SCALES.find((s) => Math.abs(exact / s - 1) < 0.03) || 0;
    return { paperMm: paperM * 1000, exact: Math.round(exact * 10) / 10, std };
  })();
  const applyScale = (n: number) => {
    const d = dataRef.current;
    if (!d) return;
    updateData({ meta: { ...d.meta, massstab: `1:${String(n).replace('.', ',')}` } });
    showToast(`Maßstab 1:${String(n).replace('.', ',')} übernommen.`);
    setTool(calibFromMeasure ? { kind: 'measure', mode: 'len' } : { kind: 'select' });
    setCalibFromMeasure(false);
  };
  /** Einheit für Messen/Bemaßung wechseln; eine schon eingegebene Kalibrier-Länge wird mit umgerechnet */
  const setUnit = (u: LenUnit) => {
    const d = dataRef.current;
    if (!d || u === unit) return;
    const n = Number(calibInput.replace(',', '.'));
    // aus dem Plan gelesene Zahl: Einheit nur anders deuten (z. B. „24“ war doch mm), nicht umrechnen
    if (!calibPick && calibInput.trim() && Number.isFinite(n)) setCalibInput(String(Math.round((n / UNIT_FACTOR[unit]) * UNIT_FACTOR[u] * 1000) / 1000).replace('.', ','));
    updateData({ meta: { ...d.meta, unit: u } });
  };
  /** Kalibrieren aus dem Messen: optional gleich mit der eben gemessenen Strecke */
  const startCalibFromMeasure = (pts?: number[]) => {
    setTool({ kind: 'calib' });
    setCalibFromMeasure(true);
    if (pts && pts.length === 4) { setCalibPts(pts); setCalibInput(''); }
  };
  /** Werkzeug „Bauteile“: Wand oder Tür/Fenster/Treppe */
  const isBauTool = tool.kind === 'part' || (tool.kind === 'draw' && tool.shape === 'wall');
  const picking = tool.kind === 'select' && !!pickFrom;
  const palTool: Tool = picking ? pickFrom! : tool;
  const palBau = palTool.kind === 'part' || (palTool.kind === 'draw' && palTool.shape === 'wall');
  const palDraw = palTool.kind === 'draw' && palTool.shape !== 'wall';
  const pickBtn = (
    <button className={picking ? 'on' : ''} onClick={() => { if (picking) return; const from = tool; setTool({ kind: 'select' }); setPickFrom(from); }}
      title="Markieren: Teile antippen oder Rahmen aufziehen – dann verschieben (innen anfassen) oder am runden Griff drehen. Zurück zum Zeichnen: Form wählen.">
      <span className="ico">↖</span>Markieren
    </button>
  );
  /** Wahl der Auswahl-Art (Rechteck / Linie / Lasso) */
  const selModeRow = (
    <div className="draw-style sel-mode" onPointerDown={(e) => e.stopPropagation()}>
      <span>Auswahl:</span>
      {SEL_MODES.map((s) => (
        <button key={s.m} className={`small ${selMode === s.m ? 'on' : ''}`} onClick={() => setSelMode(s.m)} title={s.title}>
          <span className="ico">{s.ico}</span> {s.label}
        </button>
      ))}
    </div>
  );
  /** blaue gestrichelte Auswahl-Markierung nur im Auswahl-Werkzeug (stört sonst beim Zeichnen) */
  const showSel = tool.kind === 'select';
  // Wand/Linie/Raum: nächste Länge eintippen (Richtung: Zeiger oder Pfeil-Knopf)
  const lenEntry = (() => {
    const d = tool.kind === 'room' ? roomDraft : isPolyTool(tool) ? drawDraft : null;
    if (!d || readOnly) return null;
    // Feld gleich zeigen (Wand, Linie, Raum) – nutzbar ab dem ersten Punkt
    const started = d.length >= 2;
    // Abdecken: Länge wie beim Raum gleich anbieten (nur bei Ecken – nicht bei „rund“ und während eines Bogens)
    if (tool.kind === 'draw' && tool.shape === 'cover' && (coverMode === 'rund' || coverMode === 'rechteck' || (coverMode === 'bogen' && !started))) return null;
    const ok = started && Number(lenInput.replace(',', '.')) > 0;
    const go = (dx: number, dy: number) => addLenPoint({ dx, dy });
    return (
      <span className="len-entry" title="Länge eintippen, dann Enter (Richtung zum Zeiger) oder Pfeil antippen">
        Länge
        <input ref={lenInputRef} className="calib-input" inputMode="decimal" value={lenInput} disabled={!started}
          placeholder={!started ? 'erst Startpunkt antippen' : unit === 'm' ? 'z. B. 4,20' : unit === 'cm' ? 'z. B. 420' : 'z. B. 4200'}
          onChange={(e) => setLenInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (lenInput.trim()) addLenPoint();
              else { e.currentTarget.blur(); if (tool.kind === 'room') finishRoom(); else finishPoly(); }
            } else if (e.key === 'Escape') { setLenInput(''); e.currentTarget.blur(); }
          }} />
        {unit}
        <button className="small" disabled={!ok} onClick={() => go(1, 0)} title="nach rechts">→</button>
        <button className="small" disabled={!ok} onClick={() => go(0, 1)} title="nach unten">↓</button>
        <button className="small" disabled={!ok} onClick={() => go(-1, 0)} title="nach links">←</button>
        <button className="small" disabled={!ok} onClick={() => go(0, -1)} title="nach oben">↑</button>
        {!massScale && <small className="warn-text">ohne Maßstab: 1:50</small>}
      </span>
    );
  })();
  // Mindest-Trefferfläche ca. 14 Bildschirmpixel, damit man Symbole auch bei kleinem Zoom mit dem Stift trifft
  const minHitR = Math.round((14 / view.scale) * 10) / 10;
  // Betriebsmittel im Rahmen etwas kleiner, damit sie nicht am Rahmen anliegen
  const shrink = frameShrink(items, symbolScale);

  const filteredSymbols = SYMBOLS.filter((s) => !symSearch.trim() || `${s.name} ${s.category}`.toLowerCase().includes(symSearch.trim().toLowerCase()));
  const backHref = `#/baustelle/${info.plan.projectId}`;

  return (
    <div className="editor">
      {/* ---------------- Werkzeugleiste */}
      <header className="toolbar">
        <a className="button ghost" href={backHref} title="Zurück zur Baustelle">←</a>
        <div className="plan-title">
          <strong>{info.plan.name}</strong>
          <small>{info.project.name}{bg ? ` · ${paperName(bg.width, bg.height)}` : ''}</small>
        </div>
        <div className="tool-group">
          <button className={tool.kind === 'select' && !picking ? 'on' : ''} onClick={() => { setTool({ kind: 'select' }); setPickFrom(null); }} title="Auswählen / Verschieben (V)">↖ Auswahl</button>
          <button className={tool.kind === 'pan' ? 'on' : ''} onClick={() => setTool({ kind: 'pan' })} title="Ansicht verschieben (H oder Leertaste gedrückt halten)">✋ Hand</button>
          <button className={tool.kind === 'text' ? 'on' : ''} disabled={readOnly} onClick={() => setTool({ kind: 'text' })} title="Text einfügen (T)">T Text</button>
          <button disabled={readOnly} onClick={() => imgInputRef.current?.click()} title="Bild einfügen (Foto, Skizze, Logo) – am PC auch einfach ins Plan-Fenster ziehen">🖼 Bild</button>
          <input ref={imgInputRef} type="file" accept="image/*" multiple hidden
            onChange={(e) => { const l = Array.from(e.target.files || []); e.target.value = ''; if (l.length) insertImages(l); }} />
          <button className={tool.kind === 'room' ? 'on' : ''} disabled={readOnly} onClick={() => setTool({ kind: 'room' })} title="Raum zeichnen (G)">▱ Raum</button>
          <button className={palDraw ? 'on' : ''} disabled={readOnly}
            onClick={() => { const off = palDraw; setTool(off ? { kind: 'select' } : { kind: 'draw', shape: 'line' }); if (off) setPickFrom(null); }}
            title="Umzeichnen: Linien, Formen, Freihand, weiß abdecken (L)">✎ Zeichnen</button>
          <button className={palBau ? 'on' : ''} disabled={readOnly}
            onClick={() => { const off = palBau; setTool(off ? { kind: 'select' } : { kind: 'draw', shape: 'wall' }); if (off) setPickFrom(null); }}
            title="Bauteile: Wände (W), Türen, Fenster, Öffnungen, Treppen (B)">🧱<span className="lbl"> Bauteile</span></button>
          <button className={tool.kind === 'measure' ? 'on' : ''}
            onClick={() => setTool(tool.kind === 'measure' ? { kind: 'select' } : { kind: 'measure', mode: 'len' })}
            title="Strecke oder Fläche messen (M)">📏<span className="lbl"> Messen</span></button>
        </div>
        <div className="tool-group">
          <button disabled={readOnly} onClick={undo} title="Rückgängig (Strg+Z)">↶</button>
          <button disabled={readOnly} onClick={redo} title="Wiederholen (Strg+Y)">↷</button>
        </div>
        <div className="tool-group">
          <button onClick={() => zoomAt(1 / 1.25)} title="Verkleinern">−</button>
          <button onClick={fit} title="Ganzen Plan zeigen (F)" className="zoom-label">{Math.round(view.scale * 100)} %</button>
          <button onClick={() => zoomAt(1.25)} title="Vergrößern">+</button>
        </div>
        <div className="spacer" />
        <span className={`save-status ${saveStatus}`}>
          {readOnly ? 'Nur Ansicht' : saveStatus === 'saved' ? '✓ Gespeichert' : saveStatus === 'saving' ? 'Speichert …' : saveStatus === 'dirty' ? 'Ungespeichert …' : '⚠ Nicht gespeichert'}
        </span>
        <button onClick={() => setDialog('versions')} title="Frühere Stände ansehen">🕘<span className="lbl"> Versionen</span></button>
        <button className="primary" onClick={() => setDialog('export')}>PDF-Export</button>
      </header>

      {versionId && versionInfo && (
        <div className="banner info">
          Du siehst einen <b>früheren Stand</b> vom {fmtDate(versionInfo.createdAt)} ({versionInfo.reason}). Nur Ansicht.
          <a className="button small" href={`#/plan/${planId}`}>Zum aktuellen Stand</a>
          {isEditor && (
            <button className="small" onClick={async () => {
              if (!confirm('Diesen Stand wiederherstellen? Der aktuelle Stand wird vorher als Version gesichert.')) return;
              try { await api.post(`/api/versions/${versionId}/restore`); window.location.hash = `/plan/${planId}`; } catch (e: any) { alert(e.message); }
            }}>Diesen Stand wiederherstellen</button>
          )}
        </div>
      )}
      {!versionId && lock.state === 'other' && (
        <div className="banner warn">
          🔒 Dieser Plan wird gerade von <b>{lock.name || 'jemand anderem'}</b> bearbeitet{lock.since ? ` (seit ${fmtDate(lock.since)})` : ''}. Du kannst ihn nur ansehen.
          <button className="small" onClick={tryLock}>Erneut versuchen</button>
        </div>
      )}
      {!versionId && lock.state === 'none' && (
        <div className="banner info">Der Plan ist jetzt frei. <button className="small primary" onClick={tryLock}>Bearbeiten</button></div>
      )}
      {!isEditor && !readOnly && (
        <div className="banner monteur">Monteur-Modus ({ROLE_LABELS[user.role]}): Deine Einfügungen{mayDelete ? ' und Löschungen' : ''} werden markiert und vom Büro geprüft.</div>
      )}

      <div className="editor-body">
        {/* ---------------- Symbolbibliothek */}
        <aside className={`sidebar left ${showLeft ? '' : 'collapsed'}`}>
          <button className="collapse" onClick={() => setShowLeft(!showLeft)} title="Seitenleiste ein-/ausklappen">{showLeft ? '«' : '»'}</button>
          {showLeft && (
            <div className="sidebar-inner">
              <input className="search" placeholder="Symbol suchen …" value={symSearch} onChange={(e) => setSymSearch(e.target.value)} />
              <div className="new-group">
                <span>Neue Symbole in:</span>
                <select value={newGroup} onChange={(e) => setNewGroup(e.target.value)}>
                  <option value="auto">Gruppe automatisch</option>
                  {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </div>
              <p className="hint tiny">In den Plan ziehen – oder antippen und dann in den Plan tippen. Rastet unter/neben anderen Symbolen ein (Alt = frei).
                {can(user, 'projects') && <> <a href="#/verwaltung" title="Symbole ein-/ausblenden, umbenennen, Ordner und Gruppen ändern">⚙ Symbole verwalten</a></>}</p>
              {/* Rahmen zuerst setzen – Betriebsmittel springen danach auf die freien Plätze */}
              {(!symSearch.trim() || 'rahmen'.includes(symSearch.trim().toLowerCase())) && (
                <div className="cat">
                  <button className="cat-head" onClick={() => { const n = new Set(closedCats); n.has('__frame') ? n.delete('__frame') : n.add('__frame'); setClosedCats(n); }}>
                    {closedCats.has('__frame') ? '▸' : '▾'} Rahmen (zuerst setzen, dann befüllen)
                  </button>
                  {!closedCats.has('__frame') && (
                    <>
                      <div className="sym-grid">
                        {Array.from({ length: FRAME_MAX }, (_, i) => i + 1).map((n) => (
                          <div key={n} className={`sym-tile ${tool.kind === 'frame' && tool.fach === n ? 'on' : ''} ${readOnly ? 'disabled' : ''}`} title={`Rahmen ${n}-fach setzen`}
                            onClick={() => { if (!readOnly) setTool(tool.kind === 'frame' && tool.fach === n ? { kind: 'select' } : { kind: 'frame', fach: n, orient: frameOrient }); }}>
                            <SymbolPreview sym={getSymbol(frameSymbolId(n))} color={colorOf(findGroup(groups, 'Elektro')?.id ?? null)} />
                            <span>Rahmen {n}-fach</span>
                          </div>
                        ))}
                      </div>
                      <div className="seg frame-orient">
                        <button className={`small ${frameOrient === 'v' ? 'on' : ''}`} onClick={() => { setFrameOrient('v'); if (tool.kind === 'frame') setTool({ ...tool, orient: 'v' }); }}>senkrecht</button>
                        <button className={`small ${frameOrient === 'h' ? 'on' : ''}`} onClick={() => { setFrameOrient('h'); if (tool.kind === 'frame') setTool({ ...tool, orient: 'h' }); }}>waagerecht</button>
                      </div>
                    </>
                  )}
                </div>
              )}
              {templates.length > 0 && !symSearch.trim() && (
                <div className="cat">
                  <button className="cat-head" onClick={() => { const n = new Set(closedCats); n.has('__tpl') ? n.delete('__tpl') : n.add('__tpl'); setClosedCats(n); }}>
                    {closedCats.has('__tpl') ? '▸' : '▾'} Vorlagen
                  </button>
                  {!closedCats.has('__tpl') && templates.map((t) => (
                    <button key={t.id} className={`tpl-tile ${tool.kind === 'tpl' && tool.id === t.id ? 'on' : ''}`} disabled={readOnly}
                      title={`${t.items.length} Symbole – antippen, dann in den Plan tippen`}
                      onClick={() => setTool(tool.kind === 'tpl' && tool.id === t.id ? { kind: 'select' } : { kind: 'tpl', id: t.id })}>
                      <SymbolPreview sym={getSymbol(t.items[0]?.symbolId)} color={colorOf(findGroup(groups, t.items[0]?.groupName)?.id ?? null)} size={24} />
                      <span>{t.name} <small className="muted">({t.items.length})</small></span>
                    </button>
                  ))}
                </div>
              )}
              {CATEGORIES.map((cat) => {
                const list = filteredSymbols.filter((s) => s.category === cat);
                if (!list.length) return null;
                const open = !closedCats.has(cat) || !!symSearch.trim();
                return (
                  <div key={cat} className="cat">
                    <button className="cat-head" onClick={() => { const n = new Set(closedCats); n.has(cat) ? n.delete(cat) : n.add(cat); setClosedCats(n); }}>
                      {open ? '▾' : '▸'} {cat}
                    </button>
                    {open && (
                      <div className="sym-grid">
                        {list.map((s) => {
                          const g = groupForNew(s);
                          return (
                            <div key={s.id} className={`sym-tile ${tool.kind === 'place' && tool.symbolId === s.id ? 'on' : ''} ${readOnly ? 'disabled' : ''} ${isOwnChanged(s.id) ? 'own-changed' : ''}`}
                              onPointerDown={(e) => startSymbolDrag(s.id, e)} title={isOwnChanged(s.id) ? `${s.name} – von dir geändert (nur für dich)` : s.name}>
                              <SymbolPreview sym={s} color={colorOf(g)} fill={fillColorOf(g)} count={s.defaultCount} />
                              <span>{s.name}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* ---------------- Zeichenfläche */}
        <div className={`canvas-wrap tool-${tool.kind}`} ref={containerRef}
          // Bilddatei aus dem Explorer in den Plan ziehen → an dieser Stelle einfügen
          onDragOver={(e) => { if (Array.from(e.dataTransfer?.types || []).includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
          onDrop={(e) => {
            const fl = Array.from(e.dataTransfer?.files || []);
            if (!fl.length) return;
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect(), v = viewRef.current;
            insertImages(fl, { x: (e.clientX - r.left - v.x) / v.scale, y: (e.clientY - r.top - v.y) / v.scale });
          }}>
          {!bg && <div className="canvas-loading">{loadMsg}</div>}
          {bg && (
            <Stage
              ref={stageRef}
              width={size.w}
              height={size.h}
              x={view.x}
              y={view.y}
              scaleX={view.scale}
              scaleY={view.scale}
              onPointerDown={onStagePointerDown}
              onDragMove={onStageDragMove}
              onPointerMove={onStagePointerMove}
              onPointerUp={onStagePointerUp}
              onDblClick={() => { if (!dblTapHere()) return; if (toolRef.current.kind === 'room') finishRoom(); else finishPoly(); }}
              onDblTap={() => { if (!dblTapHere()) return; if (toolRef.current.kind === 'room') finishRoom(); else finishPoly(); }}
              onContextMenu={(e) => e.evt.preventDefault()}
            >
              <Layer listening={false}>
                <Rect x={0} y={0} width={pageW} height={pageH} fill="#fff" shadowColor="#000" shadowBlur={12 / view.scale} shadowOpacity={0.25} />
                {data.layers.background.visible && <KImage image={bg.canvas} x={0} y={0} width={pageW} height={pageH} />}
                {data.layers.background.visible && hi && <KImage image={hi.canvas} x={hi.x} y={hi.y} width={hi.w} height={hi.h} />}
              </Layer>
              {/* Bilder (Fotos, Skizzen) direkt über dem Plan, unter allem anderen */}
              <Layer visible={data.layers.images.visible}>
                {items.filter((i): i is ImageItem => i.kind === 'image').map((it) => (
                  <ImageNode key={it.id} it={it} hs={hs} selected={showSel && selectedIds.includes(it.id)}
                    draggable={tool.kind === 'select' && canMove(it)} onDragStart={onItemDragStart} onDragEnd={onItemDragEnd} />
                ))}
              </Layer>
              <Layer visible={data.layers.bau.visible}>
                {/* Abdeckungen zuerst (verdecken nur den Plan), dann Wände, Linien, Formen */}
                {[...shapesLive.filter((s) => isCover(s.shape)), ...shapesLive.filter((s) => !isCover(s.shape))].map((s) => (
                  <ShapeNode key={s.id} s={s} hs={hs} selected={showSel && selectedIds.includes(s.id)} massScale={massScale} labelScale={symbolScale} unit={unit}
                    draggable={tool.kind === 'select' && canMove(s)} onDragStart={onItemDragStart} onDragEnd={onItemDragEnd} />
                ))}
                {/* Bauteile nach den Wänden: die weiße Öffnung schneidet die Wand */}
                {items.filter(isPart).map((p) => (
                  <PartNode key={p.id} it={p} hs={hs} labelScale={symbolScale} selected={showSel && selectedIds.includes(p.id)}
                    draggable={tool.kind === 'select' && canMove(p)} onDragStart={onItemDragStart} onDragEnd={onItemDragEnd}
                    onDragMove={(e) => {
                      const n = e.target;
                      if (!isWallPart(p.part) || selectedIds.length > 1) return;
                      const s = snapPart(n.x(), n.y(), p.id, p.rotation, { x: p.x, y: p.y, flipY: p.flipY });
                      if (s) { n.position({ x: s.x, y: s.y }); n.rotation(s.rot); partSnapDrag.current = { id: p.id, depth: s.depth }; }
                      else { n.rotation(p.rotation); partSnapDrag.current = null; }
                    }} />
                ))}
              </Layer>
              <Layer visible={data.layers.rooms.visible}>
                {items.filter(isRoom).map((r) => (
                  <RoomNode key={r.id} r={roomEdit?.id === r.id ? { ...r, points: roomEdit.points } : r} massScale={massScale}
                    labelScale={symbolScale} hs={hs} selected={showSel && selectedIds.includes(r.id)}
                    draggable={tool.kind === 'select' && canMove(r)} onDragStart={onItemDragStart} onDragEnd={onItemDragEnd} />
                ))}
              </Layer>
              <Layer visible={data.layers.devices.visible}>
                {/* Rahmen unter den Symbolen */}
                {items.filter((i): i is FrameItem => isFrame(i) && isVisible(i)).map((f) => (
                  <FrameNode key={f.id} f={f} symbolScale={symbolScale} hs={hs} color={colorOf(groupKnown(f.groupId))}
                    selected={showSel && selectedIds.includes(f.id)}
                    draggable={tool.kind === 'select' && canMove(f)} onDragStart={onItemDragStart} onDragEnd={onItemDragEnd}
                    onDragMove={(e) => {
                      // Inhalt des Rahmens wandert mit (hängt er am Auswahlrahmen, schiebt Konva ihn schon selbst)
                      const n = e.target, dx = n.x() - f.x, dy = n.y() - f.y, st = stageRef.current;
                      if (trRef.current?.nodes().includes(n)) return;
                      for (const m of frameMembers(f, items)) st?.findOne('#' + m.id)?.position({ x: m.x + dx, y: m.y + dy });
                    }} />
                ))}
                {tool.kind === 'frame' && placeGhost && (
                  <Group listening={false} opacity={0.5}>
                    <FrameNode f={{ id: '__frameghost', kind: 'frame', x: placeGhost.x, y: placeGhost.y, fach: tool.fach, orient: tool.orient, ids: [], groupId: null, meta: {} }}
                      symbolScale={symbolScale} hs={hs} color={colorOf(findGroup(groups, 'Elektro')?.id ?? groups[0]?.id ?? null)} selected={false} draggable={false} ghost />
                  </Group>
                )}
                {items.filter((i): i is DeviceItem => i.kind === 'device' && isVisible(i)).map((it) => (
                  <DeviceNode key={it.id} it={it} color={colorOf(groupKnown(it.groupId))} fillColor={fillColorOf(groupKnown(it.groupId))} symbolScale={symbolScale} minHitR={minHitR} halo={showHalo}
                    showLabels={data.meta.showLabels} draggable={tool.kind === 'select' && canMove(it)}
                    showReview={!!it.meta?.review} symVer={articles} inner={shrink.get(it.id) ?? 1}
                    onDragStart={onItemDragStart} onDragMove={onDeviceDragMove} onDragEnd={onItemDragEnd} />
                ))}
                {/* Vorschau beim Setzen eines Symbols (eingerastet) */}
                {tool.kind === 'place' && placeGhost && (
                  <Group listening={false} opacity={0.45}>
                    <DeviceNode it={{ id: '__ghost', kind: 'device', symbolId: tool.symbolId, x: placeGhost.x, y: placeGhost.y, rotation: 0, scale: 1, count: 1, circuit: '', height: '', note: '', groupId: null, showLabel: false, meta: {} }}
                      color={colorOf(groupForNew(getSymbol(tool.symbolId)))} fillColor={fillColorOf(groupForNew(getSymbol(tool.symbolId)))} symbolScale={symbolScale} minHitR={0} halo={showHalo}
                      showLabels={false} draggable={false} showReview={false} symVer={articles} />
                  </Group>
                )}
              </Layer>
              <Layer visible={data.layers.texts.visible}>
                {items.filter((i): i is TextItem => i.kind === 'text').map((it) => (
                  <Group key={it.id} opacity={it.meta?.review === 'deleted' ? 0.35 : 1}>
                    <Text id={it.id} name="item" x={it.x} y={it.y} text={it.text} fontSize={it.fontSize} fill={it.color}
                      rotation={it.rotation} fontFamily="Arial, Helvetica, sans-serif" lineHeight={1.2}
                      draggable={tool.kind === 'select' && canMove(it)} onDragStart={onItemDragStart} onDragEnd={onItemDragEnd}
                      onDblClick={() => { setSelectedIds([it.id]); setTab('props'); setShowRight(true); setFocusText((n) => n + 1); }}
                      onDblTap={() => { setSelectedIds([it.id]); setTab('props'); setShowRight(true); setFocusText((n) => n + 1); }}
                      stroke={it.meta?.review === 'added' ? '#ff8f00' : undefined} strokeWidth={it.meta?.review === 'added' ? 0.3 : 0} />
                  </Group>
                ))}
              </Layer>
              <Layer>
                <Transformer
                  ref={trRef}
                  rotateEnabled={!turnPlanNow}
                  rotationSnaps={rotSnaps(rotStep)}
                  rotationSnapTolerance={rotStep ? rotStep / 2 : 0}
                  enabledAnchors={['top-left', 'top-right', 'bottom-left', 'bottom-right']}
                  keepRatio
                  flipEnabled={false}
                  anchorSize={12}
                  rotateAnchorOffset={24}
                  anchorCornerRadius={6}
                  borderStroke="#1a73e8"
                  anchorStroke="#1a73e8"
                  boundBoxFunc={(oldBox, newBox) => (Math.abs(newBox.width) < 4 || Math.abs(newBox.height) < 4 ? oldBox : newBox)}
                  onTransformEnd={onTransformEnd}
                />
                {selPath && (
                  <Line points={selPath.pts} closed={selPath.mode === 'lasso'} fill={selPath.mode === 'lasso' ? 'rgba(26,115,232,0.08)' : undefined}
                    stroke="#1a73e8" strokeWidth={1.5 / view.scale} dash={[4 / view.scale, 3 / view.scale]} lineJoin="round" listening={false} />
                )}
                {selBox && (
                  <Rect x={Math.min(selBox.x1, selBox.x2)} y={Math.min(selBox.y1, selBox.y2)} width={Math.abs(selBox.x2 - selBox.x1)} height={Math.abs(selBox.y2 - selBox.y1)}
                    fill="rgba(26,115,232,0.08)" stroke="#1a73e8" strokeWidth={1 / view.scale} dash={[4 / view.scale, 3 / view.scale]} listening={false} />
                )}
                {/* Hilfslinien beim Einrasten von Betriebsmitteln */}
                {guides?.gx != null && <Line points={[guides.gx, 0, guides.gx, pageH]} stroke="#e07b10" strokeWidth={hs} dash={[5 * hs, 4 * hs]} listening={false} />}
                {guides?.gy != null && <Line points={[0, guides.gy, pageW, guides.gy]} stroke="#e07b10" strokeWidth={hs} dash={[5 * hs, 4 * hs]} listening={false} />}
                {/* Abdecken mit Bogen: gesetzter Bogenpunkt */}
                {tool.kind === 'draw' && tool.shape === 'cover' && arcMid && (
                  <Circle x={arcMid.x} y={arcMid.y} radius={5 * hs} fill="#e07b10" stroke="#fff" strokeWidth={1.5 * hs} listening={false} />
                )}
                {/* Raum zeichnen: Vorschau */}
                {tool.kind === 'room' && roomDraft.length > 0 && (
                  <>
                    <Line points={hoverPt ? [...roomDraft, hoverPt.x, hoverPt.y] : roomDraft} stroke={ROOM_COLOR} strokeWidth={2 * hs}
                      dash={[6 * hs, 4 * hs]} fill="rgba(123,79,201,0.10)" closed={roomDraft.length >= 4} listening={false} />
                    {Array.from({ length: roomDraft.length / 2 }, (_, i) => (
                      <Circle key={i} x={roomDraft[2 * i]} y={roomDraft[2 * i + 1]} radius={(i === 0 ? 7 : 4) * hs}
                        fill={i === 0 ? '#fff' : ROOM_COLOR} stroke={ROOM_COLOR} strokeWidth={2 * hs} listening={false} />
                    ))}
                    {hoverPt && (hoverPt as any).snapped && <Circle x={hoverPt.x} y={hoverPt.y} radius={9 * hs} stroke="#e07b10" strokeWidth={2 * hs} listening={false} />}
                  </>
                )}
                {rectDrag && (
                  <Rect x={Math.min(rectDrag.x1, rectDrag.x2)} y={Math.min(rectDrag.y1, rectDrag.y2)} width={Math.abs(rectDrag.x2 - rectDrag.x1)} height={Math.abs(rectDrag.y2 - rectDrag.y1)}
                    stroke={ROOM_COLOR} strokeWidth={2 * hs} dash={[6 * hs, 4 * hs]} fill="rgba(123,79,201,0.10)" listening={false} />
                )}
                {/* Ecken des ausgewählten Raums: ziehen = verschieben, Doppelklick = löschen; Punkte auf den Kanten = neue Ecke */}
                {selRoom && selRoomPts && tool.kind === 'select' && (
                  <Group x={selRoom.x} y={selRoom.y}>
                    {Array.from({ length: selRoomPts.length / 2 }, (_, i) => {
                      const j = (i + 1) % (selRoomPts.length / 2);
                      const mx = (selRoomPts[2 * i] + selRoomPts[2 * j]) / 2, my = (selRoomPts[2 * i + 1] + selRoomPts[2 * j + 1]) / 2;
                      return (
                        <Rect key={'m' + i} x={mx - 4 * hs} y={my - 4 * hs} width={8 * hs} height={8 * hs} fill="#fff" stroke={ROOM_COLOR} strokeWidth={1.5 * hs}
                          hitStrokeWidth={12 * hs}
                          onPointerDown={(e) => {
                            e.cancelBubble = true;
                            const pts = [...selRoomPts.slice(0, 2 * i + 2), mx, my, ...selRoomPts.slice(2 * i + 2)];
                            commitRoomPoints(selRoom.id, pts);
                          }} />
                      );
                    })}
                    {Array.from({ length: selRoomPts.length / 2 }, (_, i) => (
                      <Circle key={'v' + i} x={selRoomPts[2 * i]} y={selRoomPts[2 * i + 1]} radius={6 * hs} hitStrokeWidth={14 * hs}
                        fill="#fff" stroke={ROOM_COLOR} strokeWidth={2 * hs} draggable
                        onPointerDown={(e) => { e.cancelBubble = true; }}
                        onDragMove={(e) => {
                          const re = roomEditRef.current;
                          const base = re?.id === selRoom.id ? re.points : selRoom.points;
                          const abs = snapRoomPointForEdit(selRoom, i, e.target.x() + selRoom.x, e.target.y() + selRoom.y);
                          e.target.position({ x: abs.x - selRoom.x, y: abs.y - selRoom.y });
                          const pts = [...base]; pts[2 * i] = abs.x - selRoom.x; pts[2 * i + 1] = abs.y - selRoom.y;
                          setRoomEdit({ id: selRoom.id, points: pts });
                        }}
                        onDragEnd={() => { const re = roomEditRef.current; if (re?.id === selRoom.id) commitRoomPoints(selRoom.id, re.points); }}
                        onDblClick={() => { if (selRoomPts.length > 6) commitRoomPoints(selRoom.id, [...selRoomPts.slice(0, 2 * i), ...selRoomPts.slice(2 * i + 2)]); }}
                        onDblTap={() => { if (selRoomPts.length > 6) commitRoomPoints(selRoom.id, [...selRoomPts.slice(0, 2 * i), ...selRoomPts.slice(2 * i + 2)]); }} />
                    ))}
                  </Group>
                )}
                {/* Bauteil: Vorschau am Zeiger bzw. aufgezogene Treppe */}
                {tool.kind === 'part' && (partDrag || partGhost) && (() => {
                  const pl = partDrag ? stairFromDrag(partDrag) : partGhost!;
                  return (
                    <Group listening={false} opacity={0.6}>
                      <PartNode it={partFromPlace(tool.part, pl)} hs={hs} labelScale={symbolScale} selected={false} draggable={false} ghost />
                      {pl.snapped && <Circle x={pl.x} y={pl.y} radius={8 * hs} stroke="#e07b10" strokeWidth={2 * hs} />}
                    </Group>
                  );
                })()}
                {/* Umzeichnen: Vorschau */}
                {drawPreview?.pts && tool.kind === 'draw' && tool.shape === 'cover' && (
                  // Abdeckung: weiße Fläche mit deutlich sichtbarem gestricheltem Umriss (wie beim Raum), damit man auf weißem Plan sieht, was abgedeckt wird
                  <Line points={drawPreview.pts} closed={drawPreview.pts.length >= 6} fill="rgba(255,255,255,0.85)" stroke="#546e7a" strokeWidth={2 * hs}
                    dash={[6 * hs, 4 * hs]} lineJoin="round" listening={false} />
                )}
                {drawPreview?.pts && !(tool.kind === 'draw' && tool.shape === 'cover') && (
                  <Line points={drawPreview.pts} stroke={drawPreview.col} strokeWidth={drawPreview.w} opacity={0.6}
                    lineCap={tool.kind === 'draw' && tool.shape === 'wall' ? 'square' : 'round'} lineJoin="miter" listening={false} />
                )}
                {drawPreview?.box && tool.kind === 'draw' && (() => {
                  const [x1, y1, x2, y2] = drawPreview.box;
                  const bx = Math.min(x1, x2), by = Math.min(y1, y2), bw = Math.abs(x2 - x1), bh = Math.abs(y2 - y1);
                  const stroke = tool.shape === 'cover' ? '#888' : drawPreview.col;
                  return tool.shape === 'ellipse' || (tool.shape === 'cover' && coverMode === 'rund')
                    ? <Ellipse x={bx + bw / 2} y={by + bh / 2} radiusX={bw / 2} radiusY={bh / 2} stroke={stroke} strokeWidth={Math.max(drawStyle.width, hs)} dash={[6 * hs, 4 * hs]} listening={false} />
                    : <Rect x={bx} y={by} width={bw} height={bh} fill={tool.shape === 'cover' ? 'rgba(255,255,255,0.85)' : undefined}
                        stroke={stroke} strokeWidth={tool.shape === 'cover' ? hs : Math.max(drawStyle.width, hs)} dash={[6 * hs, 4 * hs]} listening={false} />;
                })()}
                {tool.kind === 'draw' && drawDraft.length > 0 && (() => {
                  const cov = tool.shape === 'cover', c = cov ? '#546e7a' : '#1a73e8';
                  return Array.from({ length: drawDraft.length / 2 }, (_, i) => (
                    <Circle key={'dd' + i} x={drawDraft[2 * i]} y={drawDraft[2 * i + 1]} radius={(i === 0 ? (cov ? 7 : 6) : (cov ? 4 : 3.5)) * hs}
                      fill={i === 0 ? '#fff' : c} stroke={c} strokeWidth={(cov ? 2 : 1.5) * hs} listening={false} />
                  ));
                })()}
                {/* Startpunkt gefangen (Abdeckung schließt sich) – wie beim Raum orange markiert */}
                {tool.kind === 'draw' && tool.shape === 'cover' && drawDraft.length >= 6 && hoverPt && Math.hypot(hoverPt.x - drawDraft[0], hoverPt.y - drawDraft[1]) < 1e-6 && (
                  <Circle x={drawDraft[0]} y={drawDraft[1]} radius={9 * hs} stroke="#e07b10" strokeWidth={2 * hs} listening={false} />
                )}
                {/* rechter Winkel: kleines Winkelzeichen an der Ecke */}
                {hoverPt && (hoverPt as any).right && (() => {
                  const d = tool.kind === 'room' ? roomDraft : drawDraft.length ? drawDraft : drawDrag ? drawDrag.slice(0, 2) : [];
                  if (d.length < 2) return null;
                  const n = d.length, cx = d[n - 2], cy = d[n - 1];
                  const ux0 = hoverPt.x - cx, uy0 = hoverPt.y - cy, ul = Math.hypot(ux0, uy0);
                  if (ul < 1e-6) return null;
                  const ux = ux0 / ul, uy = uy0 / ul;
                  let vx = -uy, vy = ux;
                  if (n >= 4) { const px = d[n - 4] - cx, py = d[n - 3] - cy, pl = Math.hypot(px, py) || 1; vx = px / pl; vy = py / pl; }
                  const s = 10 * hs;
                  return <Line points={[cx + ux * s, cy + uy * s, cx + (ux + vx) * s, cy + (uy + vy) * s, cx + vx * s, cy + vy * s]}
                    stroke="#e07b10" strokeWidth={2 * hs} listening={false} />;
                })()}
                {tool.kind === 'draw' && hoverPt && (hoverPt as any).snapped && <Circle x={hoverPt.x} y={hoverPt.y} radius={8 * hs} stroke="#e07b10" strokeWidth={2 * hs} listening={false} />}
                {lenLabel && (
                  <Group x={lenLabel.x + 12 * hs} y={lenLabel.y + 12 * hs} listening={false}>
                    <Rect width={(lenLabel.text.length * 7 + 10) * hs} height={18 * hs} fill="rgba(255,255,255,0.9)" stroke="#1a73e8" strokeWidth={hs} cornerRadius={3 * hs} />
                    <Text text={lenLabel.text} x={5 * hs} y={4 * hs} fontSize={12 * hs} fontFamily="Arial, Helvetica, sans-serif" fill="#1a3d6e" />
                  </Group>
                )}
                {/* angetippte Maßzahl hervorheben */}
                {tool.kind === 'calib' && calibPick && calibPick.boxes.map((b, i) => (
                  <Line key={'cp' + i} points={b} closed stroke="#e07b10" strokeWidth={2 * hs} fill="rgba(224,123,16,0.15)" listening={false} />
                ))}
                {/* eigene Ebene: alle Linien mit den gewählten Stiften hervorheben */}
                {tool.kind === 'stylepick' && (['hide', 'keep'] as const).map((which) => stylePickPaths[which].length > 0 && (
                  <Shape key={which} listening={false} stroke={which === 'hide' ? '#e07b10' : '#2e9d44'} strokeWidth={3 * hs} opacity={0.85} lineCap="round" lineJoin="round"
                    sceneFunc={(ctx, shape) => {
                      ctx.beginPath();
                      for (const p of stylePickPaths[which]) {
                        p.sub.forEach((f, i) => {
                          if (f.length < 2) return;
                          ctx.moveTo(f[0], f[1]);
                          for (let j = 2; j < f.length; j += 2) ctx.lineTo(f[j], f[j + 1]);
                          if (p.closed[i]) ctx.closePath();
                        });
                      }
                      ctx.strokeShape(shape);
                    }} />
                ))}
                {/* Ausnahme-Bereiche (bleiben sichtbar) */}
                {tool.kind === 'stylepick' && stylePick.except.map((a, i) => (
                  <Line key={'ex' + i} points={a} closed stroke="#2e9d44" strokeWidth={1.5 * hs} dash={[6 * hs, 4 * hs]} fill="rgba(46,157,68,0.07)" listening={false} />
                ))}
                {tool.kind === 'stylepick' && exDrag && (
                  <Line points={exShape === 'rect' && exDrag.length === 4 ? [exDrag[0], exDrag[1], exDrag[2], exDrag[1], exDrag[2], exDrag[3], exDrag[0], exDrag[3]] : exDrag}
                    closed stroke="#2e9d44" strokeWidth={1.5 * hs} dash={[6 * hs, 4 * hs]} fill="rgba(46,157,68,0.1)" listening={false} />
                )}
                {/* Messen / Maßstab ermitteln */}
                {measure && (() => {
                  const fs = 12 * hs;
                  const g = dimGeometry(measure.pts, massScale, fs, unit);
                  const c = measure.area ? polyCentroid(measure.pts) : null;
                  return (
                    <Group listening={false}>
                      <Line points={measure.pts} closed={measure.area} stroke="#1a73e8" strokeWidth={2 * hs} dash={measure.done ? undefined : [6 * hs, 4 * hs]}
                        fill={measure.area ? 'rgba(26,115,232,0.12)' : undefined} />
                      {Array.from({ length: measure.pts.length / 2 }, (_, i) => (
                        <Circle key={i} x={measure.pts[2 * i]} y={measure.pts[2 * i + 1]} radius={(i === 0 ? 5 : 3.5) * hs} fill={i === 0 ? '#fff' : '#1a73e8'} stroke="#1a73e8" strokeWidth={1.5 * hs} />
                      ))}
                      {measure.done && g.labels.filter((l) => !l.bold).map((l, i) => (
                        <Group key={'ml' + i} x={l.x} y={l.y} rotation={l.rot}>
                          <Rect x={-(l.text.length * fs * 0.3 + 4 * hs)} y={-fs * 1.45} width={l.text.length * fs * 0.6 + 8 * hs} height={fs * 1.3} fill="rgba(255,255,255,0.9)" cornerRadius={2 * hs} />
                          <Text text={l.text} x={-300 * hs} width={600 * hs} align="center" y={-fs * 1.3} fontSize={fs} fontFamily="Arial, Helvetica, sans-serif" fill="#0d47a1" />
                        </Group>
                      ))}
                      {c && measure.areaText && (
                        <Group x={c.x} y={c.y}>
                          <Rect x={-(measure.areaText.length * fs * 0.35 + 6 * hs)} y={-fs * 0.85} width={measure.areaText.length * fs * 0.7 + 12 * hs} height={fs * 1.7} fill="rgba(255,255,255,0.92)" stroke="#1a73e8" strokeWidth={hs} cornerRadius={3 * hs} />
                          <Text text={measure.areaText} x={-300 * hs} width={600 * hs} align="center" y={-fs * 0.6} fontSize={fs * 1.2} fontStyle="bold" fontFamily="Arial, Helvetica, sans-serif" fill="#0d47a1" />
                        </Group>
                      )}
                    </Group>
                  );
                })()}
                {/* Ausgewählte Zeichnung: Punkte ziehen / einfügen / löschen */}
                {/* Dreh-Griff über der ausgewählten Form (wie bei Betriebsmitteln): ziehen = drehen; rastet im gewählten Schritt ein (Standard 5°) */}
                {turnPlanNow && (() => {
                  const tp = turnPlanNow;
                  const oneFrame = tp.single && isFrame(tp.single) ? tp.single : null;
                  const multi = selectedIds.length > 1;
                  // Ansatz des Griffs: oben am markierten Teil (ein Rahmen: Mitte seiner oberen Kante, auch wenn er schräg steht)
                  let sx = (tp.box.x1 + tp.box.x2) / 2, sy = tp.box.y1 - (multi ? 4 * hs : 0), nx = 0, ny = -1;
                  if (oneFrame) {
                    const c = frameCorners(oneFrame, symbolScale);
                    const mids = c.map((p, i) => ({ x: (p.x + c[(i + 1) % 4].x) / 2, y: (p.y + c[(i + 1) % 4].y) / 2 }));
                    const top = mids.reduce((a, b) => (b.y < a.y - 1e-6 ? b : a));
                    const len = Math.hypot(top.x - oneFrame.x, top.y - oneFrame.y) || 1;
                    nx = (top.x - oneFrame.x) / len; ny = (top.y - oneFrame.y) / len;
                    sx = top.x + nx * 3 * hs; sy = top.y + ny * 3 * hs;
                  }
                  const hx0 = sx + nx * 22 * hs, hy0 = sy + ny * 22 * hs;
                  const bx = sx;
                  const live = turnLive;
                  const col = '#1a73e8';
                  return (
                    <>
                      {/* gemeinsamer Auswahlrahmen bei mehreren Teilen */}
                      {multi && !live && (
                        <Rect x={tp.box.x1 - 4 * hs} y={tp.box.y1 - 4 * hs} width={tp.box.x2 - tp.box.x1 + 8 * hs} height={tp.box.y2 - tp.box.y1 + 8 * hs}
                          stroke={col} strokeWidth={hs} dash={[5 * hs, 4 * hs]} listening={false} />
                      )}
                      <Line points={live ? [tp.cx, tp.cy, live.hx, live.hy] : [bx, sy, hx0, hy0]} stroke={col} strokeWidth={1.2 * hs} dash={live ? [4 * hs, 3 * hs] : undefined} listening={false} />
                      {live && <Circle x={tp.cx} y={tp.cy} radius={3 * hs} fill={col} listening={false} />}
                      <Group x={hx0} y={hy0} draggable name="turn-handle"
                        onPointerDown={(e) => { e.cancelBubble = true; }}
                        onMouseEnter={(e) => { const c = e.target.getStage()?.container(); if (c) c.style.cursor = 'grab'; }}
                        onMouseLeave={(e) => { const c = e.target.getStage()?.container(); if (c) c.style.cursor = ''; }}
                        onDragStart={(e) => {
                          e.cancelBubble = true;
                          const stage = stageRef.current;
                          if (!stage) return;
                          // Grundrichtung eines einzelnen Teils: damit es genau waagerecht/senkrecht einrastet
                          const one = tp.single;
                          const base = !one ? null
                            : one.kind === 'shape' ? shapeMainAngle(one)
                            : one.kind === 'room' ? shapeMainAngle({ ...one, kind: 'shape', shape: 'line', closed: true } as unknown as ShapeItem)
                            : one.kind === 'text' || one.kind === 'part' ? one.rotation
                            : one.kind === 'frame' ? frameAngle(one) : null;
                          const nodes = tp.ids.map((id) => stage.findOne('#' + id)).filter(Boolean)
                            .map((n) => ({ n: n as Konva.Node, x: n!.x(), y: n!.y(), r: n!.rotation() }));
                          turnDrag.current = { cx: tp.cx, cy: tp.cy, a0: Math.atan2(hy0 - tp.cy, hx0 - tp.cx), base, frame: tp.hasFrame, ids: tp.ids, nodes, deg: 0 };
                          setTurnLive({ deg: 0, hx: hx0, hy: hy0 });
                        }}
                        onDragMove={(e) => {
                          e.cancelBubble = true;
                          const st = turnDrag.current; if (!st) return;
                          const hx = e.target.x(), hy = e.target.y();
                          const raw = ((Math.atan2(hy - st.cy, hx - st.cx) - st.a0) * 180) / Math.PI;
                          let deg = raw;
                          const step = rotStep;
                          if (!step) deg = Math.round(deg * 2) / 2;
                          else if (st.base != null) deg = Math.round((st.base + deg) / step) * step - st.base; // auf 0°, 5°, 10° … 90° ausrichten
                          else deg = Math.round(deg / step) * step;
                          if (Math.abs(raw) < 1) deg = 0;
                          deg = Math.round((((deg % 360) + 540) % 360 - 180) * 100) / 100; // -180 … 180
                          if (deg === -180) deg = 180;
                          st.deg = deg;
                          // Vorschau: alle Teile starr um den Mittelpunkt drehen
                          for (const o of st.nodes) { o.n.position(rotAround(o.x, o.y, st.cx, st.cy, deg)); o.n.rotation(o.r + deg); }
                          setTurnLive({ deg, hx, hy });
                        }}
                        onDragEnd={(e) => {
                          e.cancelBubble = true;
                          const st = turnDrag.current; turnDrag.current = null;
                          setTurnLive(null);
                          e.target.position({ x: hx0, y: hy0 });
                          if (!st) return;
                          for (const o of st.nodes) { o.n.position({ x: o.x, y: o.y }); o.n.rotation(o.r); }
                          if (!st.deg) return;
                          const set = new Set(st.ids);
                          applyItems((cur) => cur.map((it) => (set.has(it.id) && canTouch(it) ? turnItem(it, st.deg, st.cx, st.cy) : it)), 'rot');
                        }}>
                        <Circle radius={6 * hs} hitStrokeWidth={16 * hs} fill="#fff" stroke={col} strokeWidth={1 * hs} />
                      </Group>
                      {live && (
                        <Group x={live.hx + 14 * hs} y={live.hy - 22 * hs} listening={false}>
                          <Rect width={(String(live.deg).length * 7 + 18) * hs} height={18 * hs} fill="rgba(255,255,255,0.92)" stroke={col} strokeWidth={hs} cornerRadius={3 * hs} />
                          <Text text={`${live.deg.toLocaleString('de-DE')}°`} x={5 * hs} y={3 * hs} fontSize={12 * hs} fontFamily="Arial, Helvetica, sans-serif" fill="#0d47a1" />
                        </Group>
                      )}
                    </>
                  );
                })()}
                {selShape && selShapePts && tool.kind === 'select' && !turnLive && (
                  <Group x={selShape.x} y={selShape.y}>
                    {isBoxShape(selShape.shape) ? (() => {
                      const [a, b, c, d] = selShapePts;
                      const corners = [[a, b, c, d], [c, b, a, d], [c, d, a, b], [a, d, c, b]]; // [Ecke x,y, gegenüber x,y]
                      return corners.map(([cx, cy, ox, oy], i) => (
                        <Rect key={'c' + i} x={cx - 5 * hs} y={cy - 5 * hs} width={10 * hs} height={10 * hs} fill="#fff" stroke={isCover(selShape.shape) ? '#757575' : '#1a73e8'} strokeWidth={1.5 * hs}
                          hitStrokeWidth={12 * hs} draggable
                          onPointerDown={(e) => { e.cancelBubble = true; }}
                          onDragMove={(e) => {
                            const p = snapDrawPoint(e.target.x() + 5 * hs + selShape.x, e.target.y() + 5 * hs + selShape.y, false, null, selShape.id);
                            const nx = p.x - selShape.x, ny = p.y - selShape.y;
                            e.target.position({ x: nx - 5 * hs, y: ny - 5 * hs });
                            setRoomEdit({ id: selShape.id, points: [Math.min(nx, ox), Math.min(ny, oy), Math.max(nx, ox), Math.max(ny, oy)] });
                          }}
                          onDragEnd={() => { const re = roomEditRef.current; if (re?.id === selShape.id) commitRoomPoints(selShape.id, re.points); }} />
                      ));
                    })() : (
                      <>
                        {Array.from({ length: selShapePts.length / 2 - (selShape.closed ? 0 : 1) }, (_, i) => {
                          const j = (i + 1) % (selShapePts.length / 2);
                          const mx = (selShapePts[2 * i] + selShapePts[2 * j]) / 2, my = (selShapePts[2 * i + 1] + selShapePts[2 * j + 1]) / 2;
                          return (
                            <Rect key={'m' + i} x={mx - 4 * hs} y={my - 4 * hs} width={8 * hs} height={8 * hs} fill="#fff" stroke={isCover(selShape.shape) ? '#757575' : '#1a73e8'} strokeWidth={1.5 * hs}
                              hitStrokeWidth={12 * hs}
                              onPointerDown={(e) => { e.cancelBubble = true; }}
                              onClick={() => commitRoomPoints(selShape.id, [...selShapePts.slice(0, 2 * i + 2), mx, my, ...selShapePts.slice(2 * i + 2)])}
                              onTap={() => commitRoomPoints(selShape.id, [...selShapePts.slice(0, 2 * i + 2), mx, my, ...selShapePts.slice(2 * i + 2)])} />
                          );
                        })}
                        {Array.from({ length: selShapePts.length / 2 }, (_, i) => {
                          const minPts = selShape.closed ? 6 : 4;
                          const del = () => { if (selShapePts.length > minPts) commitRoomPoints(selShape.id, [...selShapePts.slice(0, 2 * i), ...selShapePts.slice(2 * i + 2)]); };
                          return (
                            <Circle key={'v' + i} x={selShapePts[2 * i]} y={selShapePts[2 * i + 1]} radius={6 * hs} hitStrokeWidth={14 * hs}
                              fill="#fff" stroke={isCover(selShape.shape) ? '#757575' : '#1a73e8'} strokeWidth={2 * hs} draggable
                              onPointerDown={(e) => { e.cancelBubble = true; }}
                              onDragMove={(e) => {
                                const re = roomEditRef.current;
                                const base = re?.id === selShape.id ? re.points : selShape.points;
                                const n = base.length / 2;
                                const pi = i > 0 ? i - 1 : selShape.closed ? n - 1 : -1;
                                const prev = pi >= 0 ? { x: base[2 * pi] + selShape.x, y: base[2 * pi + 1] + selShape.y } : null;
                                // rechtwinklig zum Stück davor
                                const ppi = pi > 0 ? pi - 1 : selShape.closed && pi === 0 ? n - 1 : -1;
                                const ref = pi >= 0 && ppi >= 0 && ppi !== i ? Math.atan2(base[2 * pi + 1] - base[2 * ppi + 1], base[2 * pi] - base[2 * ppi]) : null;
                                const p = snapDrawPoint(e.target.x() + selShape.x, e.target.y() + selShape.y, false, prev, selShape.id, ref);
                                e.target.position({ x: p.x - selShape.x, y: p.y - selShape.y });
                                const pts = [...base]; pts[2 * i] = p.x - selShape.x; pts[2 * i + 1] = p.y - selShape.y;
                                setRoomEdit({ id: selShape.id, points: pts });
                              }}
                              onDragEnd={() => { const re = roomEditRef.current; if (re?.id === selShape.id) commitRoomPoints(selShape.id, re.points); }}
                              onDblClick={del} onDblTap={del} />
                          );
                        })}
                      </>
                    )}
                  </Group>
                )}
              </Layer>
            </Stage>
          )}
          {tool.kind === 'frame' && (
            <div className="place-hint">
              <b>Rahmen {tool.fach}-fach</b> ({tool.orient === 'v' ? 'senkrecht' : 'waagerecht'}): in den Plan tippen. Danach Betriebsmittel hineinsetzen – sie springen auf die freien Plätze.
              <button className="small" onClick={() => { const o = tool.orient === 'v' ? 'h' : 'v'; setFrameOrient(o); setTool({ ...tool, orient: o }); }}>↻ {tool.orient === 'v' ? 'waagerecht' : 'senkrecht'} (R)</button>
              <button className="small" onClick={() => setTool({ kind: 'select' })}>Abbrechen (Esc)</button>
            </div>
          )}
          {tool.kind === 'tpl' && (
            <div className="place-hint">
              Vorlage: <b>{templates.find((t) => t.id === tool.id)?.name}</b> – in den Plan tippen (mehrfach möglich). <button className="small" onClick={() => setTool({ kind: 'select' })}>Fertig (Esc)</button>
            </div>
          )}
          {placingSym && (
            <div className="place-hint">
              Platzieren: <b>{placingSym.name}</b> – in den Plan tippen/klicken. <button className="small" onClick={() => setTool({ kind: 'select' })}>Fertig (Esc)</button>
            </div>
          )}
          {tool.kind === 'room' && (
            <div className="place-hint">
              {roomDraft.length === 0
                ? <>Raum: <b>Rechteck aufziehen</b> – oder Ecke für Ecke antippen.</>
                : <>Ecken antippen ({roomDraft.length / 2}). Fertig: Startpunkt antippen, Doppelklick oder Enter.</>}
              {lenEntry}
              {snapToggle}
              {roomDraft.length > 0 && <button className="small" onClick={() => setRoomDraft(roomDraft.slice(0, -2))}>Letzte Ecke weg</button>}
              {roomDraft.length >= 6 && <button className="small primary" onClick={finishRoom}>Raum fertig</button>}
              <button className="small" onClick={() => setTool({ kind: 'select' })}>Beenden (Esc)</button>
            </div>
          )}
          {tool.kind === 'select' && !picking && !readOnly && (
            <div className="draw-palette sel-float">{selModeRow}</div>
          )}
          {palDraw && palTool.kind === 'draw' && (
            <div className={`draw-palette ${drawDraft.length ? 'drafting' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
              {/* während Ecken gesetzt werden: Formen-Knöpfe ausblenden, damit die Leiste den Plan nicht verdeckt (wie beim Raum) */}
              {!drawDraft.length && <div className="draw-shapes">
                {pickBtn}
                {(['line', 'rect', 'ellipse', 'free', 'cover'] as ShapeType[]).map((sh) => (
                  <button key={sh} className={!picking && palTool.shape === sh ? 'on' : ''} onClick={() => setTool({ kind: 'draw', shape: sh })} title={SHAPE_LABELS[sh]}>
                    <span className="ico">{{ wall: '▬', line: '╱', rect: '▭', ellipse: '◯', free: '〰', cover: '⬜' }[sh]}</span>
                    {{ wall: 'Wand', line: 'Linie', rect: 'Rechteck', ellipse: 'Kreis', free: 'Freihand', cover: 'Abdecken' }[sh]}
                  </button>
                ))}
              </div>}
              {picking && selModeRow}
              {palTool.shape === 'cover' && (
                <div className="draw-style">
                  <span>Abdecken:</span>
                  {/* während Ecken gesetzt werden nur Linie/Bogen (umschaltbar) – Rechteck und Rund sind eigene Arten */}
                  {!drawDraft.length && <button className={`small ${coverMode === 'rechteck' ? 'on' : ''}`} onClick={() => setCoverMode('rechteck')} title="Rechteck aufziehen (gedrückt halten und ziehen)">▭ Rechteck</button>}
                  <button className={`small ${coverMode === 'ecken' ? 'on' : ''}`} onClick={() => setCoverMode('ecken')} title="Ecke für Ecke wie beim Raum: Punkte antippen oder ein Stück aufziehen – fertig mit Startpunkt, Doppeltipp oder Enter">╱ Linie</button>
                  <button className={`small ${coverMode === 'bogen' ? 'on' : ''}`} onClick={() => setCoverMode('bogen')} title="Rundungen: Bogenpunkt antippen, dann Ende des Bogens – jederzeit zwischen Linie und Bogen wechselbar">◠ Bogen</button>
                  {!drawDraft.length && <button className={`small ${coverMode === 'rund' ? 'on' : ''}`} onClick={() => setCoverMode('rund')} title="Kreis oder Ellipse aufziehen">◯ Rund</button>}
                </div>
              )}
              {palTool.shape !== 'cover' && (
                <div className="draw-style">
                  <input type="color" value={drawStyle.stroke} onChange={(e) => setDrawStyle({ stroke: e.target.value })} title="Farbe" />
                  <select value={drawStyle.width} onChange={(e) => setDrawStyle({ width: Number(e.target.value) })} title="Strichstärke">
                    {[0.35, 0.5, 1, 1.5, 2, 3, 5].map((w) => <option key={w} value={w}>{String(w).replace('.', ',')} pt</option>)}
                  </select>
                  <label className="check small"><input type="checkbox" checked={drawStyle.dash} onChange={(e) => setDrawStyle({ dash: e.target.checked })} /> gestrichelt</label>
                  {(palTool.shape === 'rect' || palTool.shape === 'ellipse') && (
                    <select value={drawStyle.fill} onChange={(e) => setDrawStyle({ fill: e.target.value as DrawStyle['fill'] })} title="Füllung">
                      <option value="none">ohne Füllung</option>
                      <option value="white">weiß gefüllt</option>
                      <option value="color">farbig gefüllt</option>
                    </select>
                  )}
                </div>
              )}
            </div>
          )}
          {palBau && (
            <div className="draw-palette" onPointerDown={(e) => e.stopPropagation()}>
              <div className="draw-shapes">
                {pickBtn}
                <button className={!picking && palTool.kind === 'draw' ? 'on' : ''} onClick={() => setTool({ kind: 'draw', shape: 'wall' })} title="Wand (W)">
                  <span className="ico">▬</span>Wand
                </button>
                {PART_ORDER.map((pt) => (
                  <button key={pt} className={!picking && palTool.kind === 'part' && palTool.part === pt ? 'on' : ''} onClick={() => setTool({ kind: 'part', part: pt })} title={PART_LABELS[pt]}>
                    <span className="ico">{PART_ICONS[pt]}</span>{PART_SHORT[pt]}
                  </button>
                ))}
              </div>
              {picking && selModeRow}
              {palTool.kind === 'draw' && (
                <div className="draw-style">
                  {WALL_PRESETS.map((p) => (
                    <button key={p.key} className={`small ${drawStyle.wallColor === p.color ? 'on' : ''}`} onClick={() => setDrawStyle({ wallColor: p.color })}>
                      <span className="swatch" style={{ background: p.color }} /> {p.label}
                    </button>
                  ))}
                  <select value={drawStyle.wallCm} onChange={(e) => setDrawStyle({ wallCm: Number(e.target.value) })} title="Wandstärke">
                    {Array.from(new Set([...WALL_THICK_CM, drawStyle.wallCm])).sort((a, b) => a - b).map((c) => <option key={c} value={c}>{String(c).replace('.', ',')} cm</option>)}
                  </select>
                  {!massScale && <small className="warn-text">Kein Maßstab – Wandstärke für 1:50 gerechnet</small>}
                </div>
              )}
              {palTool.kind === 'part' && (
              <div className="draw-style">
                <span>{palTool.part === 'stair' ? 'Laufbreite' : palTool.part === 'spiral' ? 'Durchmesser' : 'Breite'}</span>
                <select value={partStyle.cm[palTool.part]} onChange={(e) => setPartStyle({ cm: { ...partStyle.cm, [palTool.part]: Number(e.target.value) } })}>
                  {Array.from(new Set([...PART_WIDTHS_CM[palTool.part], partStyle.cm[palTool.part]])).sort((a, b) => a - b).map((c) => (
                    <option key={c} value={c}>{String(c).replace('.', ',')} cm</option>
                  ))}
                </select>
                {palTool.part === 'stair' && (
                  <>
                    <span>Länge</span>
                    <select value={partStyle.stairLenCm} onChange={(e) => setPartStyle({ stairLenCm: Number(e.target.value) })}>
                      {Array.from(new Set([200, 250, 300, 350, 400, 450, 500, 550, partStyle.stairLenCm])).sort((a, b) => a - b).map((c) => <option key={c} value={c}>{c} cm</option>)}
                    </select>
                  </>
                )}
                {(palTool.part === 'stair' || palTool.part === 'spiral') && (
                  <>
                    <span>Stufen</span>
                    <select value={palTool.part === 'stair' ? partStyle.steps : partStyle.spiralSteps}
                      onChange={(e) => setPartStyle(palTool.part === 'stair' ? { steps: Number(e.target.value) } : { spiralSteps: Number(e.target.value) })}>
                      {Array.from({ length: 23 }, (_, i) => i + 4).map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </>
                )}
                {isWallPart(palTool.part) && <small className="muted">Wandstärke wird von der Wand übernommen</small>}
                {!massScale && <small className="warn-text">Kein Maßstab – Maße für 1:50 gerechnet</small>}
              </div>
              )}
            </div>
          )}
          {tool.kind === 'part' && (
            <div className="place-hint">
              {isWallPart(tool.part)
                ? <><b>{PART_LABELS[tool.part]}</b>: auf eine Wand tippen – rastet in der Wand ein{tool.part === 'door' || tool.part === 'door2' ? ' und schlägt zu der Seite auf, auf der du tippst' : ''}. Neben einer Wand: frei (R = drehen).</>
                : tool.part === 'stair'
                  ? <><b>Treppe</b>: Rechteck aufziehen (Lauf in Längsrichtung, Stufen werden berechnet) – oder antippen für {String(partStyle.cm.stair).replace('.', ',')} × {partStyle.stairLenCm} cm. R = drehen.</>
                  : <><b>Wendeltreppe</b>: antippen. R = drehen.</>}
              <button className="small" onClick={() => setTool({ kind: 'select' })}>Fertig (Esc)</button>
            </div>
          )}
          {tool.kind === 'measure' && (
            <div className="place-hint measure-hint">
              <span className="seg">
                <button className={`small ${tool.mode === 'len' ? 'on' : ''}`} onClick={() => setTool({ kind: 'measure', mode: 'len' })}>Strecke</button>
                <button className={`small ${tool.mode === 'area' ? 'on' : ''}`} onClick={() => setTool({ kind: 'measure', mode: 'area' })}>Fläche</button>
              </span>
              {!measure ? <span>Punkte antippen{tool.mode === 'area' ? ' (Startpunkt antippen = fertig)' : ''}. Fertig: Doppelklick oder Enter.</span>
                : <span>{tool.mode === 'area' && measure.area ? 'Umfang' : 'Länge'}: <b>{measure.lenText}</b>{measure.areaText && <> · Fläche: <b>{measure.areaText}</b></>}</span>}
              {massScale ? <UnitSelect unit={unit} onChange={setUnit} disabled={readOnly} /> : <small className="warn-text">kein Maßstab – Werte auf dem Papier</small>}
              {!measure?.done && drawDraft.length >= 4 && <button className="small primary" onClick={finishMeasure}>Fertig</button>}
              {measure?.done && !measure.area && !readOnly && measureResult && (
                <button className="small" onClick={() => { addShape('dim', measureResult.pts); setMeasureResult(null); }} title="Als Bemaßung in den Plan (Ebene Umzeichnen)">Als Bemaßung einfügen</button>
              )}
              {measure?.done && measure.area && !readOnly && measureResult && (
                <button className="small" onClick={() => { addRoom(measureResult.pts); setMeasureResult(null); }}>Als Raum übernehmen</button>
              )}
              {isEditor && !readOnly && (measure?.done && measureResult && measureResult.pts.length === 4 && !measure.area
                ? <button className="small" onClick={() => startCalibFromMeasure(measureResult.pts)} title="Die eben gemessene Strecke ist ein bekanntes Maß → wirkliche Länge eingeben">📏 Diese Strecke als Maß</button>
                : <button className="small" onClick={() => startCalibFromMeasure()} title="Zwei Punkte eines vorhandenen Maßes antippen und die wirkliche Länge eingeben">📏 An Maß kalibrieren</button>)}
              <button className="small" onClick={() => setTool({ kind: 'select' })}>Beenden (Esc)</button>
            </div>
          )}
          {tool.kind === 'calib' && (
            <div className="place-hint measure-hint">
              {!calibPts ? (
                <span>Maßstab ermitteln: <b>Anfang und Ende einer bekannten Strecke</b> antippen (z. B. eine Bemaßung oder Achsabstand). Zum genauen Treffen vorher hineinzoomen.</span>
              ) : (
                <>
                  <span>Strecke im Plan: {String(calib ? Math.round(calib.paperMm * 10) / 10 : 0).replace('.', ',')} mm. Wirklich:</span>
                  <input className="calib-input" autoFocus inputMode="decimal" placeholder={unit === 'm' ? 'z. B. 5,00' : unit === 'cm' ? 'z. B. 500' : 'z. B. 5000'} value={calibInput} onChange={(e) => { setCalibInput(e.target.value); setCalibPick(null); }} />
                  <UnitSelect unit={unit} onChange={setUnit} />
                  {!calibInput && <span className="calib-or">– oder die <b>Maßzahl im Plan antippen</b></span>}
                  {calibPick && <span className="calib-or">gelesen: <b>{calibPick.label}</b> (Einheit falsch? m / cm / mm umschalten)</span>}
                  {calib && calib.exact > 0 && (
                    <>
                      {calib.std > 0 && <button className="small primary" onClick={() => applyScale(calib.std)}>1:{calib.std} übernehmen</button>}
                      {calib.std !== calib.exact && <button className={`small ${calib.std ? '' : 'primary'}`} onClick={() => applyScale(calib.exact)}>genau 1:{String(calib.exact).replace('.', ',')}</button>}
                    </>
                  )}
                </>
              )}
              <button className="small" onClick={() => { setTool(calibFromMeasure ? { kind: 'measure', mode: 'len' } : { kind: 'select' }); setCalibFromMeasure(false); }}>Abbrechen</button>
            </div>
          )}
          {tool.kind === 'draw' && (
            <div className="place-hint">
              {tool.shape === 'free' ? <>Freihand: <b>gedrückt halten und zeichnen</b>.</>
                : tool.shape === 'cover' ? (coverMode === 'rund'
                  ? <>Runde Abdeckung: <b>Kreis/Ellipse aufziehen</b>.</>
                  : coverMode === 'rechteck'
                  ? <>Rechteck-Abdeckung: <b>gedrückt halten und aufziehen</b>.</>
                  : drawDraft.length === 0
                  ? (coverMode === 'bogen' ? <>Abdecken mit Bogen: <b>Startpunkt antippen</b>.</>
                    : <>Abdecken wie beim Raum: <b>Ecke für Ecke antippen</b> – oder ein Stück aufziehen.</>)
                  : coverMode === 'bogen'
                  ? (arcMid ? <>Bogen: jetzt das <b>Ende des Bogens</b> antippen (Startpunkt = fertig).</> : <>Bogen: einen <b>Punkt auf der Rundung</b> antippen. Gerade weiter: „╱ Linie“.</>)
                  : <>Ecken antippen ({drawDraft.length / 2}). Für Rundungen „◠ Bogen“. Fertig: Startpunkt antippen, Doppeltipp oder Enter.</>)
                : isBoxShape(tool.shape) ? <>{SHAPE_LABELS[tool.shape]}: <b>gedrückt halten und aufziehen</b>.</>
                : drawDraft.length === 0 ? <>{SHAPE_LABELS[tool.shape]}: <b>Punkte antippen</b> – oder ein Stück aufziehen. Nach dem 1. Punkt kannst du die Länge eintippen. Frei zeichnen: „🧲 Einrasten“ ausschalten (oder Alt halten).</>
                : <>Punkte antippen ({drawDraft.length / 2}). Fertig: Doppelklick oder Enter.</>}
              {lenEntry}
              {tool.shape !== 'free' && snapToggle}
              {drawDraft.length > 0 && <button className="small" onClick={() => { if (arcMid) setArcMid(null); else setDrawDraft(drawDraft.slice(0, -2)); }}>Letzter Punkt weg</button>}
              {drawDraft.length >= (tool.shape === 'cover' ? 6 : 4) && <button className="small primary" onClick={() => finishDraw()}>Fertig</button>}
              <button className="small" onClick={() => setTool({ kind: 'select' })}>Beenden (Esc)</button>
            </div>
          )}
          {tool.kind === 'stylepick' && (
            <div className="place-hint measure-hint style-hint">
              {styleAnaErr ? <span className="warn-text">{styleAnaErr}</span>
                : !styleAna ? <span>Linien des Plans werden ausgewertet …</span>
                : stylePick.keys.length === 0
                  ? <span><b>Eine Linie antippen</b>, z. B. von einem Möbelstück – alle Linien mit gleicher Farbe und Strichstärke werden orange markiert. Zum genauen Treffen hineinzoomen.</span>
                  : <>
                    <span className="style-chips">
                      {stylePick.keys.map((k) => (
                        <span key={k} className="style-chip" title={k}>
                          <i style={{ background: keyColor(k) }} />{styleLabel(k)} <small>({styleAna.styles.get(k)?.count ?? 0}×)</small>
                          <button className="link" title="wieder herausnehmen" onClick={() => setStylePick((p) => ({ ...p, keys: p.keys.filter((x) => x !== k) }))}>✕</button>
                        </span>
                      ))}
                    </span>
                    {!stylePick.exMode
                      ? <span>Weitere Linie antippen = dazunehmen, nochmal = weg.</span>
                      : <span><b>Ausnahme:</b> {exShape === 'rect' ? 'Rechteck um' : 'Schlinge um'} das ziehen, was <b>sichtbar bleiben</b> soll (z. B. Teeküche) – wird grün. Ausnahme antippen = wieder weg.</span>}
                    <span className="seg">
                      <button className={`small ${stylePick.exMode ? 'on' : ''}`} title="Bereiche markieren, deren Linien trotzdem sichtbar bleiben"
                        onClick={() => setStylePick((p) => ({ ...p, exMode: !p.exMode }))}>✂ Ausnahme</button>
                      {stylePick.exMode && <>
                        <button className={`small ${exShape === 'rect' ? 'on' : ''}`} onClick={() => setExShape('rect')}>▭ Rechteck</button>
                        <button className={`small ${exShape === 'lasso' ? 'on' : ''}`} onClick={() => setExShape('lasso')}>◯ Lasso</button>
                      </>}
                    </span>
                    {stylePick.except.length > 0 && (
                      <span className="style-chip">{stylePick.except.length} Ausnahme{stylePick.except.length > 1 ? 'n' : ''} ({stylePickPaths.keep.length} Linien bleiben)
                        <button className="link" title="alle Ausnahmen entfernen" onClick={() => setStylePick((p) => ({ ...p, except: [] }))}>✕</button>
                      </span>
                    )}
                    <span>Name:</span>
                    <input className="calib-input" value={stylePick.name} onChange={(e) => setStylePick((p) => ({ ...p, name: e.target.value }))}
                      onKeyDown={(e) => { if (e.key === 'Enter') saveStyleLayer(); }} />
                    <button className="small primary" onClick={saveStyleLayer}>{tool.layerId ? 'Übernehmen' : 'Ebene anlegen & ausblenden'}</button>
                  </>}
              <button className="small" onClick={() => setTool({ kind: 'select' })}>Abbrechen</button>
            </div>
          )}
          {toast && <div className="toast">{toast}</div>}
        </div>

        {/* ---------------- rechte Leiste */}
        <aside className={`sidebar right ${showRight ? '' : 'collapsed'}`}>
          <button className="collapse" onClick={() => setShowRight(!showRight)} title="Seitenleiste ein-/ausklappen">{showRight ? '»' : '«'}</button>
          {showRight && (
            <div className="sidebar-inner">
              <div className="tabs">
                <button className={tab === 'props' ? 'on' : ''} onClick={() => setTab('props')}>Eigenschaften</button>
                <button className={tab === 'groups' ? 'on' : ''} onClick={() => setTab('groups')}>Gruppen</button>
                <button className={tab === 'count' ? 'on' : ''} onClick={() => setTab('count')}>Zählung</button>
                <button className={tab === 'layers' ? 'on' : ''} onClick={() => setTab('layers')}>Ebenen</button>
                {reviewItems.length > 0 && (
                  <button className={`${tab === 'review' ? 'on' : ''} review-tab`} onClick={() => setTab('review')}>Prüfen <span className="badge">{reviewItems.length}</span></button>
                )}
              </div>

              {tab === 'props' && (
                <PropertiesPanel
                  selected={selected} allItems={items} massScale={massScale} groups={groups} canTouch={canTouch} readOnly={readOnly}
                  update={(patch, key) => updateItems(selectedIds, patch, key)}
                  onDelete={() => deleteItems(selectedIds)} onDuplicate={duplicateSel} onRotate={rotateSel}
                  rotStep={rotStep} setRotStep={setRotStep} textAreaRef={textAreaRef} focusToken={focusText}
                  onSaveTemplate={isEditor && !readOnly ? saveTemplate : undefined} unit={unit}
                  onFrame={!readOnly ? setFrameFor : undefined} onFrameEdit={!readOnly ? editFrame : undefined} onSelectItems={setSelectedIds}
                />
              )}
              {tab === 'groups' && (
                <GroupsPanel groups={groups} items={items} hidden={hiddenGroups} setHidden={setHiddenGroups} />
              )}
              {tab === 'count' && (
                <CountPanel data={data} groups={groups} project={info.project} planId={planId} planName={info.plan.name}
                  onSelectRoom={(id) => {
                    const r = itemById(id);
                    if (!r || r.kind !== 'room') return;
                    setSelectedIds([id]); setTab('props');
                    const c = polyCentroid(absPoints(r));
                    const s = Math.max(view.scale, 0.5);
                    setView({ scale: s, x: size.w / 2 - c.x * s, y: size.h / 2 - c.y * s });
                  }} />
              )}
              {tab === 'layers' && (
                <LayersPanel data={data} readOnly={readOnly} isEditor={isEditor} updateData={updateData} pdfLayers={pdfLayers} bgBusy={bgBusy}
                  onCalibrate={() => setTool({ kind: 'calib' })} showHalo={showHalo} setShowHalo={setShowHalo} onStylePick={startStylePick}
                  fingerPans={fingerPans} setFingerPans={(v) => { setFingerPans(v); setPref('ep_fingerPans', v ? '1' : '0'); }} />
              )}
              {tab === 'review' && (
                <ReviewPanel items={reviewItems} isEditor={isEditor} readOnly={readOnly} userId={user.id}
                  onSelect={(id) => { setSelectedIds([id]); const it = itemById(id); if (it) { const s = Math.max(view.scale, 2); setView({ scale: s, x: size.w / 2 - it.x * s, y: size.h / 2 - it.y * s }); } }}
                  onAccept={(ids) => applyItems((cur) => cur.flatMap((i) => {
                    if (!ids.includes(i.id)) return [i];
                    if (i.meta.review === 'deleted') return [];
                    const { review, reviewBy, reviewByName, reviewAt, ...rest } = i.meta;
                    return [{ ...i, meta: rest } as Item];
                  }))}
                  onReject={(ids) => applyItems((cur) => cur.flatMap((i) => {
                    if (!ids.includes(i.id)) return [i];
                    if (i.meta.review === 'added') return [];
                    const { review, reviewBy, reviewByName, reviewAt, ...rest } = i.meta;
                    return [{ ...i, meta: rest } as Item];
                  }))}
                />
              )}
            </div>
          )}
        </aside>
      </div>

      {ghost && (
        <div className="drag-ghost" style={{ left: ghost.x, top: ghost.y }}>
          <SymbolPreview sym={getSymbol(ghost.symbolId)} color={colorOf(groupForNew(getSymbol(ghost.symbolId)))} fill={fillColorOf(groupForNew(getSymbol(ghost.symbolId)))} size={44} />
        </div>
      )}

      {dialog === 'export' && (
        <ExportDialog onClose={() => setDialog(null)} planId={planId} pageIndex={info.plan.pageIndex} planName={info.plan.name}
          project={info.project} data={data} groups={groups} userName={user.displayName} isCad={pdfLayers.length > 0} haloDefault={showHalo} />
      )}
      {dialog === 'versions' && <VersionsDialog planId={planId} onClose={() => setDialog(null)} />}
    </div>
  );
}

// ====================================================================== Bild im Plan
function ImageNode({ it, hs, selected, draggable, onDragStart, onDragEnd }: {
  it: ImageItem; hs: number; selected: boolean; draggable: boolean;
  onDragStart?: (e: any) => void; onDragEnd?: (e: any) => void;
}) {
  const [, setTick] = useState(0);
  const img = it.imageId ? planImage(it.imageId, () => setTick((t) => t + 1)) : null;
  const review = it.meta?.review;
  return (
    <Group id={it.id} name="item" x={it.x} y={it.y} rotation={it.rotation} draggable={draggable} onDragStart={onDragStart} onDragEnd={onDragEnd}
      opacity={review === 'deleted' ? 0.35 : 1}>
      {img ? (
        <KImage image={img} x={-it.w / 2} y={-it.h / 2} width={it.w} height={it.h} opacity={Math.max(0.1, Math.min(1, it.opacity ?? 1))} />
      ) : (
        // lädt noch (oder fehlt): grauer Platzhalter, trotzdem anfassbar
        <Rect x={-it.w / 2} y={-it.h / 2} width={it.w} height={it.h} fill="#eef1f5" stroke="#b9c3d0" strokeWidth={hs} dash={[4 * hs, 3 * hs]} />
      )}
      {it.border && <Rect x={-it.w / 2} y={-it.h / 2} width={it.w} height={it.h} stroke="#333" strokeWidth={0.6} listening={false} />}
      {(selected || review === 'added') && (
        <Rect x={-it.w / 2} y={-it.h / 2} width={it.w} height={it.h} stroke={review === 'added' ? '#ff8f00' : '#1a73e8'} strokeWidth={2 * hs}
          dash={review === 'added' ? [6 * hs, 4 * hs] : undefined} listening={false} />
      )}
    </Group>
  );
}

// ====================================================================== Betriebsmittel-Symbol
const DeviceNode = React.memo(function DeviceNode({ it, color, fillColor, symbolScale, minHitR, showLabels, draggable, showReview, onDragStart, onDragMove, onDragEnd, halo, inner = 1 }: {
  it: DeviceItem; color: string; symbolScale: number; minHitR: number; showLabels: boolean; draggable: boolean; showReview: boolean; halo: boolean;
  /** Verkleinerung im Rahmen (1 = normal) – nur die Zeichnung, nicht Beschriftung/Anzahl */
  inner?: number;
  /** Füllfarbe der Gruppe für gefüllte Flächen (z. B. Beleuchtung gelb mit roten Linien) */
  fillColor?: string;
  /** ändert sich, wenn Stammdaten neu geladen wurden → Symbol neu zeichnen */
  symVer: unknown;
  onDragStart?: (e: any) => void; onDragMove?: (e: any) => void; onDragEnd?: (e: any) => void;
}) {
  const sym = getSymbol(it.symbolId);
  // eigene Farben des Symbols gehen vor der Gruppenfarbe
  color = sym.line || color;
  fillColor = sym.fill || fillColor;
  const prims = drawPrims(sym);
  const s = SYMBOL_BASE * (it.scale || 1) * symbolScale;
  const label = showLabels && it.showLabel ? deviceLabel(it) : '';
  const deleted = it.meta?.review === 'deleted';
  // auf dem Kopf stehende Symbole: Texte trotzdem lesbar
  const flip = textsUpsideDown(it.rotation);
  return (
    <Group id={it.id} name="item" x={it.x} y={it.y} draggable={draggable} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd} opacity={deleted ? 0.4 : 1}>
      <Group rotation={it.rotation} scaleX={s * inner} scaleY={s * inner}>
        {/* Markierung; ausgeschaltet bleibt der Kreis unsichtbar als Trefferfläche erhalten */}
        <Circle radius={HALO_R} fill={halo ? fillColor || color : 'rgba(0,0,0,0)'} opacity={fillColor ? 0.3 : 0.18} perfectDrawEnabled={false}
          hitFunc={(ctx, shape) => { ctx.beginPath(); ctx.arc(0, 0, Math.max(HALO_R, minHitR / (s * inner)), 0, Math.PI * 2, false); ctx.closePath(); ctx.fillStrokeShape(shape); }} />
        {(flip ? uprightTexts(prims) : prims).map((p, i) =>
          'img' in p ? (
            <ImgPrim key={i} src={p.img} x={p.x} y={p.y} w={p.w} h={p.h} />
          ) : 'd' in p ? (
            <Path key={i} data={p.d} stroke={p.area ? undefined : color} strokeWidth={STROKE} lineCap="round" lineJoin="round" perfectDrawEnabled={false}
              fill={fillOf(p.fill, fillColor || color, color)} listening={false} />
          ) : (
            <Text key={i} text={p.text} x={p.x} y={p.y} offsetX={30} offsetY={p.size / 2} rotation={flip ? 180 : 0} width={60} height={p.size} align="center" verticalAlign="middle"
              fontSize={p.size} fontStyle="bold" fontFamily="Arial, Helvetica, sans-serif" fill={color} listening={false} />
          ),
        )}
        {showReview && !deleted && <Circle radius={HALO_R + 5} stroke="#ff8f00" strokeWidth={2.5} dash={[5, 3]} listening={false} />}
      </Group>
      {it.count > 1 && (
        <Text text={String(it.count)} x={-(HALO_R + 2) * s - 40 * s} y={-HALO_R * s} width={40 * s} align="right"
          fontSize={BADGE_SIZE * s} fontStyle="bold" fontFamily="Arial, Helvetica, sans-serif" fill={color} />
      )}
      {label && (
        <Text text={label} x={(HALO_R + 2) * s} y={-HALO_R * s} fontSize={LABEL_SIZE * s} fontFamily="Arial, Helvetica, sans-serif" fill={color} />
      )}
      {deleted && (
        <Line points={[-HALO_R * s, -HALO_R * s, HALO_R * s, HALO_R * s, 0, 0, HALO_R * s, -HALO_R * s, -HALO_R * s, HALO_R * s]}
          stroke="#e53935" strokeWidth={2.5 * s} listening={false} />
      )}
    </Group>
  );
});

// Eigene Symbolbilder (Stammdaten): einmal laden, dann aus dem Zwischenspeicher
const imgCache = new Map<string, HTMLImageElement>();
function ImgPrim({ src, x, y, w, h }: { src: string; x: number; y: number; w: number; h: number }) {
  const [img, setImg] = useState<HTMLImageElement | null>(() => { const c = imgCache.get(src); return c && c.complete ? c : null; });
  useEffect(() => {
    if (img) return;
    let el = imgCache.get(src);
    if (!el) { el = new window.Image(); el.src = src; imgCache.set(src, el); }
    const done = () => setImg(el!);
    if (el.complete) done(); else el.addEventListener('load', done, { once: true });
  }, [src, img]);
  if (!img) return null;
  // Seitenverhältnis erhalten
  const k = Math.min(w / img.width, h / img.height);
  const iw = img.width * k, ih = img.height * k;
  return <KImage image={img} x={x + (w - iw) / 2} y={y + (h - ih) / 2} width={iw} height={ih} listening={false} />;
}

// ====================================================================== Raum
function hexA(hex: string, a: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0x7b4fc9;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function RoomNode({ r, massScale, labelScale, hs, selected, draggable, onDragStart, onDragEnd }: {
  r: RoomItem; massScale: number; labelScale: number; hs: number; selected: boolean; draggable: boolean;
  onDragStart: (e: Konva.KonvaEventObject<DragEvent>) => void; onDragEnd: () => void;
}) {
  if (r.points.length < 6) return null;
  const c = polyCentroid(r.points);
  const area = roomArea(r, massScale);
  const deleted = r.meta?.review === 'deleted';
  const added = r.meta?.review === 'added';
  const stroke = deleted ? '#e53935' : added ? '#ff8f00' : r.color;
  const fs = 10 * labelScale;
  const line2 = area != null ? fmtM2(area) : '';
  const w = Math.max(r.name.length * fs * 0.62, line2.length * fs * 0.8 * 0.58) + fs;
  const h = line2 ? fs * 2.3 : fs * 1.4;
  return (
    <Group id={r.id} name="item" x={r.x} y={r.y} draggable={draggable} onDragStart={onDragStart} onDragEnd={onDragEnd} opacity={deleted ? 0.5 : 1}>
      <Line points={r.points} closed fill={hexA(r.color, selected ? 0.16 : 0.08)} listening={false} perfectDrawEnabled={false} />
      <Line points={r.points} closed stroke={stroke} strokeWidth={Math.max(1.2, 1.2 * labelScale)} hitStrokeWidth={14 * hs}
        dash={deleted ? [8, 5] : undefined} fillEnabled={false} perfectDrawEnabled={false} />
      {selected && <Line points={r.points} closed stroke="#1a73e8" strokeWidth={2 * hs} dash={[6 * hs, 4 * hs]} listening={false} />}
      <Group x={c.x} y={c.y}>
        <Rect x={-w / 2} y={-h / 2} width={w} height={h} fill="rgba(255,255,255,0.75)" cornerRadius={fs * 0.25} />
        <Text text={r.name} x={-w / 2} y={line2 ? -h / 2 + fs * 0.2 : -fs / 2} width={w} align="center" fontSize={fs} fontStyle="bold"
          fontFamily="Arial, Helvetica, sans-serif" fill={stroke} listening={false} />
        {line2 && <Text text={line2} x={-w / 2} y={-h / 2 + fs * 1.3} width={w} align="center" fontSize={fs * 0.8}
          fontFamily="Arial, Helvetica, sans-serif" fill={stroke} listening={false} />}
      </Group>
    </Group>
  );
}

// ====================================================================== Einheit m / cm / mm
function UnitSelect({ unit, onChange, disabled }: { unit: LenUnit; onChange: (u: LenUnit) => void; disabled?: boolean }) {
  return (
    <span className="seg unit-seg" title="Einheit für Messen und Bemaßung">
      {(['m', 'cm', 'mm'] as LenUnit[]).map((u) => (
        <button key={u} className={`small ${unit === u ? 'on' : ''}`} disabled={disabled} onClick={() => onChange(u)}>{u}</button>
      ))}
    </span>
  );
}

// ====================================================================== Umzeichnen (Wand, Linie, Form, Freihand, Abdeckung)
function ShapeNode({ s, hs, selected, draggable, onDragStart, onDragEnd, massScale, labelScale, unit }: {
  s: ShapeItem; hs: number; selected: boolean; draggable: boolean; massScale: number; labelScale: number; unit: LenUnit;
  onDragStart: (e: Konva.KonvaEventObject<DragEvent>) => void; onDragEnd: () => void;
}) {
  const deleted = s.meta?.review === 'deleted';
  const added = s.meta?.review === 'added';
  const hit = Math.max(s.width, 14 * hs);
  const dash = s.dash ? dashOf(s.width) : undefined;
  const mark = (extra: object) => (
    <>
      {/* Abdeckungen ohne blauen Rand: nur ausgewählt ein dünner grauer Strich, damit man sie wiederfindet */}
      {selected && (isCover(s.shape)
        ? <Shape0 s={s} props={{ stroke: '#9e9e9e', strokeWidth: hs, dash: [4 * hs, 3 * hs], fill: undefined, listening: false, ...extra }} />
        : <Shape0 s={s} props={{ stroke: '#1a73e8', strokeWidth: 2 * hs, dash: [6 * hs, 4 * hs], fill: undefined, listening: false, ...extra }} />)}
      {(added || deleted) && !selected && <Shape0 s={s} props={{ stroke: deleted ? '#e53935' : '#ff8f00', strokeWidth: 2 * hs, dash: [5 * hs, 3 * hs], fill: undefined, listening: false, ...extra }} />}
    </>
  );
  let body: React.ReactNode;
  if (s.shape === 'dim') {
    const fs = 10 * labelScale;
    const g = dimGeometry(s.points, massScale, fs, unit);
    body = (
      <>
        <Line points={s.points} stroke={s.stroke} strokeWidth={s.width} hitStrokeWidth={hit} perfectDrawEnabled={false} />
        {g.ticks.map((t, i) => <Line key={'t' + i} points={t} stroke={s.stroke} strokeWidth={s.width * 2} listening={false} />)}
        {g.labels.map((l, i) => (
          <Group key={'l' + i} x={l.x} y={l.y} rotation={l.rot}>
            <Text text={l.text} x={-200 * labelScale} width={400 * labelScale} align="center" y={-fs * 1.25} fontSize={fs}
              fontStyle={l.bold ? 'bold' : 'normal'} fontFamily="Arial, Helvetica, sans-serif" fill={s.stroke} listening={false} />
          </Group>
        ))}
      </>
    );
  } else if (isCover(s.shape)) {
    // rein weiß, ohne Rand – wie radiert
    body = <Shape0 s={s} props={{ fill: '#ffffff', strokeEnabled: false }} />;
  } else if (s.shape === 'rect' || s.shape === 'ellipse') {
    // ausgewählt: auch innen anfassbar (zum Verschieben), nicht nur am Strich
    const grab = selected && !s.fill;
    body = <Shape0 s={s} props={{ fill: s.fill || (grab ? 'rgba(0,0,0,0)' : undefined), stroke: s.stroke, strokeWidth: s.width, dash, hitStrokeWidth: hit, fillEnabled: !!s.fill || grab }} />;
  } else {
    // geschlossener Linienzug (z. B. gedrehtes Rechteck) darf gefüllt sein
    const filled = s.closed && !!s.fill && s.shape !== 'wall';
    const grab = selected && s.closed && !filled;
    body = <Line points={s.points} closed={s.closed} stroke={s.stroke} strokeWidth={s.width} dash={dash} hitStrokeWidth={hit}
      lineCap={s.shape === 'wall' ? 'square' : 'round'} lineJoin={s.shape === 'free' ? 'round' : 'miter'}
      fill={filled ? s.fill : grab ? 'rgba(0,0,0,0)' : undefined} fillEnabled={filled || grab} perfectDrawEnabled={false} />;
  }
  return (
    <Group id={s.id} name="item" x={s.x} y={s.y} draggable={draggable} onDragStart={onDragStart} onDragEnd={onDragEnd} opacity={deleted ? 0.45 : 1}>
      {body}
      {mark({})}
    </Group>
  );
}
// ====================================================================== Rahmen um Betriebsmittel
function FrameNode({ f, symbolScale, hs, color, selected, draggable, onDragStart, onDragMove, onDragEnd, ghost }: {
  f: FrameItem; symbolScale: number; hs: number; color: string; selected: boolean; draggable: boolean; ghost?: boolean;
  onDragStart?: (e: any) => void; onDragMove?: (e: any) => void; onDragEnd?: () => void;
}) {
  const g = frameGeom(f, null, symbolScale);
  const deleted = f.meta?.review === 'deleted', added = f.meta?.review === 'added';
  const n = Math.max(1, f.fach || 1);
  return (
    <Group id={ghost ? undefined : f.id} name={ghost ? undefined : 'item'} x={g.x} y={g.y} rotation={g.rot} opacity={deleted ? 0.4 : 1}
      draggable={draggable} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd}>
      {/* ganze Fläche anklickbar (leere Plätze), Symbole darüber haben Vorrang */}
      <Rect x={-g.w / 2} y={-g.h / 2} width={g.w} height={g.h} cornerRadius={g.r} stroke={color} strokeWidth={STROKE * SYMBOL_BASE * symbolScale * (f.scale || 1)}
        hitStrokeWidth={Math.max(8 * hs, 3)} fill="rgba(0,0,0,0)" perfectDrawEnabled={false} />
      {/* Platzgrenzen nur im Editor (dezent), nicht im PDF */}
      {Array.from({ length: n - 1 }, (_, i) => {
        const o = -((f.orient === 'h' ? g.w : g.h) / 2) + g.slot * (i + 1);
        return <Line key={i} points={f.orient === 'h' ? [o, -g.h / 2, o, g.h / 2] : [-g.w / 2, o, g.w / 2, o]} stroke={color} opacity={0.35}
          strokeWidth={hs} dash={[3 * hs, 3 * hs]} listening={false} />;
      })}
      {(selected || added || deleted) && (
        <Rect x={-g.w / 2 - 3 * hs} y={-g.h / 2 - 3 * hs} width={g.w + 6 * hs} height={g.h + 6 * hs} cornerRadius={g.r}
          stroke={selected ? '#1a73e8' : deleted ? '#e53935' : '#ff8f00'} strokeWidth={1.5 * hs} dash={[5 * hs, 3 * hs]} listening={false} />
      )}
    </Group>
  );
}

function FrameProps({ frames, groups, dis, update, onEdit }: {
  frames: FrameItem[]; groups: TradeGroup[]; dis: boolean; update: (patch: (it: Item) => Item, key?: string) => void;
  onEdit?: (id: string, fach: number, orient: 'h' | 'v') => void;
}) {
  const f = frames[0];
  const setF = (p: Partial<FrameItem>, key: string) => update((it) => (it.kind === 'frame' ? { ...it, ...p } : it), 'f:' + key);
  return (
    <>
      <label>Rahmen ({f.ids.length} von {f.fach} Plätzen belegt)</label>
      <div className="btn-row">
        {Array.from({ length: FRAME_MAX }, (_, i) => i + 1).map((n) => (
          <button key={n} className={`small ${frames.every((x) => x.fach === n) ? 'on' : ''}`} disabled={dis}
            onClick={() => frames.forEach((x) => onEdit?.(x.id, n, x.orient))}>{n}-fach</button>
        ))}
      </div>
      <div className="two">
        <label>Ausrichtung
          <select disabled={dis} value={f.orient} onChange={(e) => frames.forEach((x) => onEdit?.(x.id, x.fach, e.target.value as 'h' | 'v'))}>
            <option value="h">waagerecht</option>
            <option value="v">senkrecht</option>
          </select>
        </label>
        <label>Gruppe
          <select disabled={dis} value={String(f.groupId ?? '')} onChange={(e) => setF({ groupId: e.target.value === '' ? null : Number(e.target.value) }, 'group')}>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
      </div>
      <p className="hint tiny">Betriebsmittel in den Rahmen setzen oder ziehen – sie springen auf den nächsten freien Platz. Rahmen ziehen nimmt den Inhalt mit.
        Steht als „Rahmen {f.fach}-fach“ in Zählung und Stückliste. „Löschen“ entfernt nur den Rahmen.</p>
    </>
  );
}

// ====================================================================== Bauteil (Tür, Fenster, Öffnung, Treppe)
function PartNode({ it, hs, labelScale, selected, draggable, onDragStart, onDragMove, onDragEnd, ghost }: {
  it: PartItem; hs: number; labelScale: number; selected: boolean; draggable: boolean; ghost?: boolean;
  onDragStart?: (e: Konva.KonvaEventObject<DragEvent>) => void; onDragMove?: (e: Konva.KonvaEventObject<DragEvent>) => void; onDragEnd?: () => void;
}) {
  const deleted = it.meta?.review === 'deleted';
  const added = it.meta?.review === 'added';
  const geo = partGeometry(it);
  const b = partBounds(it);
  const pad = 4 * hs;
  const fs = 9 * labelScale;
  const lp = it.label ? partLabelPos(it) : null;
  const mark = selected ? '#1a73e8' : deleted ? '#e53935' : added ? '#ff8f00' : '';
  return (
    <Group id={ghost ? undefined : it.id} name={ghost ? undefined : 'item'} x={it.x} y={it.y} rotation={it.rotation}
      draggable={draggable} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd} opacity={deleted ? 0.45 : 1} listening={!ghost}>
      {/* unsichtbare Trefferfläche über das ganze Bauteil (inkl. Türflügel) */}
      <Rect x={b.x1 - pad} y={b.y1 - pad} width={b.x2 - b.x1 + 2 * pad} height={b.y2 - b.y1 + 2 * pad} fill="rgba(0,0,0,0)" perfectDrawEnabled={false} />
      {geo.map((pr, i) => (
        <Line key={i} points={pr.pts} closed={!!pr.closed} fill={pr.white ? '#ffffff' : undefined} fillEnabled={!!pr.white}
          stroke={it.stroke} strokeWidth={pr.w} strokeEnabled={pr.w > 0} dash={pr.dash ? [3, 2] : undefined}
          lineCap="butt" lineJoin="miter" listening={false} perfectDrawEnabled={false} />
      ))}
      {mark && <Rect x={b.x1 - pad} y={b.y1 - pad} width={b.x2 - b.x1 + 2 * pad} height={b.y2 - b.y1 + 2 * pad}
        stroke={mark} strokeWidth={(selected ? 2 : 1.5) * hs} dash={[6 * hs, 4 * hs]} listening={false} />}
      {lp && (
        <Group x={lp.x} y={lp.y + (it.flipY ? -1 : 1) * fs * 0.9} rotation={-it.rotation}>
          <Text text={it.label} x={-(it.label.length * fs * 0.62 + fs) / 2} width={it.label.length * fs * 0.62 + fs} y={-fs / 2} align="center" fontSize={fs} wrap="none"
            fontFamily="Arial, Helvetica, sans-serif" fill={it.stroke} listening={false} />
        </Group>
      )}
    </Group>
  );
}

function PartProps({ parts, massScale, dis, update }: {
  parts: PartItem[]; massScale: number; dis: boolean; update: (patch: (it: Item) => Item, key?: string) => void;
}) {
  const p = parts[0];
  const setP = (patch: Partial<PartItem> | ((it: PartItem) => Partial<PartItem>), key: string) =>
    update((it) => (it.kind === 'part' ? { ...it, ...(typeof patch === 'function' ? patch(it) : patch) } : it), 'p:' + key);
  const same = parts.every((x) => x.part === p.part);
  const wall = isWallPart(p.part);
  const family = wall ? PART_ORDER.filter(isWallPart) : PART_ORDER.filter((x) => !isWallPart(x));
  const widthCm = ptToCm(p.width, massScale);
  return (
    <>
      <label>Art
        <select disabled={dis} value={same ? p.part : ''} onChange={(e) => {
          const np = e.target.value as PartType;
          setP((it) => (np === 'spiral' ? { part: np, depth: it.width, steps: it.part === 'spiral' ? it.steps : 14 } : { part: np }), 'part');
        }}>
          {!same && <option value="">(verschieden)</option>}
          {family.map((x) => <option key={x} value={x}>{PART_LABELS[x]}</option>)}
        </select>
      </label>
      <div className="two">
        <label>{p.part === 'stair' ? 'Laufbreite (cm)' : p.part === 'spiral' ? 'Durchmesser (cm)' : 'Breite (cm)'}
          <NumField min={10} max={2000} step={0.5} disabled={dis} value={widthCm}
            onChange={(n) => setP((it) => { const w = cmToPt(clamp(n, 10, 2000), massScale); return it.part === 'spiral' ? { width: w, depth: w } : { width: w }; }, 'width')} />
        </label>
        {p.part !== 'spiral' && (
          <label>{p.part === 'stair' ? 'Lauflänge (cm)' : 'Wandstärke (cm)'}
            <NumField min={1} max={3000} step={0.5} disabled={dis} value={ptToCm(p.depth, massScale)}
              onChange={(n) => setP({ depth: cmToPt(clamp(n, 1, 3000), massScale) }, 'depth')} />
          </label>
        )}
      </div>
      <select disabled={dis} value="" onChange={(e) => { if (e.target.value) setP((it) => { const w = cmToPt(Number(e.target.value), massScale); return it.part === 'spiral' ? { width: w, depth: w } : { width: w }; }, 'width'); }}>
        <option value="">übliche Breiten …</option>
        {PART_WIDTHS_CM[p.part].map((c) => <option key={c} value={c}>{String(c).replace('.', ',')} cm</option>)}
      </select>
      {(p.part === 'stair' || p.part === 'spiral') && (
        <label>Stufen
          <NumField min={2} max={60} disabled={dis} value={p.steps} onChange={(n) => setP({ steps: clamp(Math.round(n), 2, 60) }, 'steps')} />
        </label>
      )}
      {p.part === 'stair' && massScale > 0 && p.steps > 0 && (
        <p className="hint tiny">Auftritt ca. {(Math.round((ptToCm(p.depth, massScale) / p.steps) * 10) / 10).toString().replace('.', ',')} cm je Stufe</p>
      )}
      <div className="btn-row">
        {(p.part === 'door' || p.part === 'door2' || p.part === 'slide') && (
          <button className="small" disabled={dis} onClick={() => setP((it) => ({ flipX: !it.flipX }), 'flipX')} title="Türband links/rechts">↔ Anschlag</button>
        )}
        {wall && (
          <button className="small" disabled={dis} onClick={() => setP((it) => ({ flipY: !it.flipY }), 'flipY')} title="zur anderen Wandseite">↕ {p.part === 'window' ? 'innen/außen' : 'Aufschlag'}</button>
        )}
        {p.part === 'stair' && <button className="small" disabled={dis} onClick={() => setP((it) => ({ flipY: !it.flipY }), 'flipY')}>↕ Laufrichtung</button>}
        {p.part === 'spiral' && <button className="small" disabled={dis} onClick={() => setP((it) => ({ flipX: !it.flipX }), 'flipX')}>↔ Drehrichtung</button>}
        <button className="small" disabled={dis} onClick={() => setP((it) => ({ rotation: norm360(it.rotation + 90) }), 'rot')} title="um 90° drehen">⟳ 90°</button>
      </div>
      <div className="two">
        <label>Drehung °
          <NumField disabled={dis} value={p.rotation} onChange={(n) => setP({ rotation: norm360(n) }, 'rot')} />
        </label>
        <label>Farbe<input type="color" disabled={dis} value={p.stroke} onChange={(e) => setP({ stroke: e.target.value }, 'stroke')} /></label>
      </div>
      {parts.length === 1 && (
        <label>Beschriftung
          <input disabled={dis} value={p.label} placeholder={p.part === 'window' ? 'z. B. F01 · BRH 0,90' : p.part === 'stair' ? 'z. B. 16 Stg 17,5/28' : 'z. B. T01'}
            onChange={(e) => setP({ label: e.target.value }, 'label')} />
        </label>
      )}
      {!massScale && <p className="hint tiny">Kein Maßstab eingetragen – Maße werden für 1:50 gerechnet.</p>}
      <p className="hint tiny">{wall ? 'Zum Versetzen an der Tür/dem Fenster ziehen – rastet an Wänden ein und dreht sich mit.' : 'Zum Versetzen ziehen; R dreht um den Einrast-Schritt (Standard 5°).'}</p>
    </>
  );
}

/** Grundform einer Zeichnung (in Shape-Koordinaten) */
function Shape0({ s, props }: { s: ShapeItem; props: any }) {
  if (isBoxShape(s.shape)) {
    const [x1, y1, x2, y2] = s.points;
    const x = Math.min(x1, x2), y = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
    if (isRoundBox(s.shape)) return <Ellipse x={x + w / 2} y={y + h / 2} radiusX={w / 2} radiusY={h / 2} perfectDrawEnabled={false} {...props} />;
    return <Rect x={x} y={y} width={w} height={h} perfectDrawEnabled={false} {...props} />;
  }
  return <Line points={s.points} closed={s.closed} perfectDrawEnabled={false} {...props} />;
}

function ShapeProps({ shapes, massScale, dis, update, unit, rotStep, setRotStep, onRotate }: {
  shapes: ShapeItem[]; massScale: number; dis: boolean; update: (patch: (it: Item) => Item, key?: string) => void; unit: LenUnit;
  rotStep: number; setRotStep: (n: number) => void; onRotate: (deg: number) => void;
}) {
  const s = shapes[0];
  const setS = (patch: Partial<ShapeItem>, key: string) => update((it) => (it.kind === 'shape' ? { ...it, ...patch } : it), 's:' + key);
  const allWalls = shapes.every((x) => x.shape === 'wall');
  const anyCover = shapes.some((x) => isCover(x.shape));
  const len = shapes.filter((x) => x.shape === 'wall' || x.shape === 'line' || x.shape === 'free' || x.shape === 'dim').reduce((t, x) => t + polylineLength(x.points, x.closed), 0);
  return (
    <>
      {allWalls && (
        <>
          <label>Art</label>
          <div className="btn-row">
            {WALL_PRESETS.map((p) => (
              <button key={p.key} className={`small ${s.stroke === p.color ? 'on' : ''}`} disabled={dis} onClick={() => setS({ stroke: p.color }, 'stroke')}>
                <span className="swatch" style={{ background: p.color }} /> {p.label}
              </button>
            ))}
          </div>
          <div className="two">
            <label>Wandstärke (cm)
              <NumField min={1} max={200} step={0.5} disabled={dis} value={ptToCm(s.width, massScale)} onChange={(n) => setS({ width: cmToPt(clamp(n, 1, 200), massScale) }, 'width')} />
            </label>
            <label>Farbe<input type="color" disabled={dis} value={s.stroke} onChange={(e) => setS({ stroke: e.target.value }, 'stroke')} /></label>
          </div>
          {!massScale && <p className="hint tiny">Kein Maßstab eingetragen – die Wandstärke wird für 1:50 gerechnet.</p>}
        </>
      )}
      {!allWalls && !anyCover && (
        <>
          <div className="two">
            <label>Farbe<input type="color" disabled={dis} value={s.stroke || '#000000'} onChange={(e) => setS({ stroke: e.target.value }, 'stroke')} /></label>
            <label>Strichstärke (pt)
              <NumField min={0.1} max={50} step={0.5} disabled={dis} value={s.width} onChange={(n) => setS({ width: clamp(n, 0.1, 50) }, 'width')} />
            </label>
          </div>
          <label className="check"><input type="checkbox" disabled={dis} checked={s.dash} onChange={(e) => setS({ dash: e.target.checked }, 'dash')} /> gestrichelt</label>
          {shapes.every((x) => x.shape === 'rect' || x.shape === 'ellipse' || (x.shape === 'line' && x.closed)) && (
            <label>Füllung
              <select disabled={dis} value={!s.fill ? 'none' : s.fill.toLowerCase() === '#ffffff' ? 'white' : 'color'}
                onChange={(e) => update((it) => (it.kind === 'shape' ? { ...it, fill: e.target.value === 'none' ? '' : e.target.value === 'white' ? '#ffffff' : it.stroke } : it), 's:fill')}>
                <option value="none">ohne</option>
                <option value="white">weiß</option>
                <option value="color">in Linienfarbe</option>
              </select>
            </label>
          )}
        </>
      )}
      {shapes.some((x) => x.shape !== 'dim') && <ShapeRotate dis={dis} onRotate={onRotate} step={rotStep || 1} />}
      {s.shape !== 'dim' && <RotStepSelect value={rotStep} onChange={setRotStep} />}
      {anyCover && <p className="hint">Die Abdeckung deckt den Plan darunter weiß ab – z. B. für abgebrochene Wände oder alte Einträge. Im Export ist sie ohne Rand.</p>}
      {len > 0 && <p className="hint">Länge: <b>{massScale ? fmtUnit(len * ptToM(massScale), unit) : `${Math.round(len * 25.4 / 72)} mm auf dem Papier`}</b></p>}
      {shapes.length === 1 && (s.shape === 'wall' || s.shape === 'line') && s.points.length >= 4 && (
        <SegmentLengths s={s} massScale={massScale} unit={unit} dis={dis}
          onChange={(points) => update((it) => (it.id === s.id && it.kind === 'shape' ? { ...it, points } : it), 's:seg')} />
      )}
      {shapes.length === 1 && s.shape !== 'free' && (
        <p className="hint tiny">{isBoxShape(s.shape) ? 'Größe ändern: Eckpunkte ziehen.' : 'Punkte ziehen = verschieben · Quadrat auf der Linie = neuer Punkt · Doppelklick auf Punkt = löschen.'} Ganz verschieben: an der Linie ziehen.</p>
      )}
    </>
  );
}

// ====================================================================== Form drehen
/** Zeichnung (Rechteck, Linie, Wand, Abdeckung …) um ihre Mitte drehen: Knöpfe oder Winkel eintippen */
function ShapeRotate({ dis, onRotate, step }: { dis: boolean; onRotate: (deg: number) => void; step: number }) {
  const [deg, setDeg] = useState('');
  const go = () => { const n = Number(deg.replace(',', '.')); if (n) { onRotate(n); setDeg(''); } };
  return (
    <>
      <label>Drehen</label>
      <div className="btn-row">
        <button className="small" disabled={dis} onClick={() => onRotate(-90)} title="90° nach links">⟲ 90°</button>
        {step !== 90 && <button className="small" disabled={dis} onClick={() => onRotate(-step)} title={`${step}° nach links (Umschalt+R)`}>⟲ {step}°</button>}
        {step !== 90 && <button className="small" disabled={dis} onClick={() => onRotate(step)} title={`${step}° nach rechts (R)`}>⟳ {step}°</button>}
        <button className="small" disabled={dis} onClick={() => onRotate(90)} title="90° nach rechts">⟳ 90°</button>
      </div>
      <div className="row small-gap">
        <input className="deg-input" inputMode="decimal" disabled={dis} placeholder="z. B. 30 oder -12,5" value={deg}
          onChange={(e) => setDeg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} />
        <span>°</span>
        <button className="small" disabled={dis || !deg.trim()} onClick={go}>drehen</button>
      </div>
      <p className="hint tiny">Oder am runden Griff über der Form ziehen – wie bei den Betriebsmitteln. Dreht um die Mitte (+ = im Uhrzeigersinn). Ein Rechteck wird dabei zum Linienzug – die Ecken lassen sich danach einzeln ziehen.</p>
    </>
  );
}

// ====================================================================== Länge je Wandstück eintippen
/**
 * Jedes Stück einer Wand/Linie mit seiner Länge; neue Länge eintippen → das Stück wird in seiner Richtung
 * länger/kürzer, alle folgenden Punkte rücken mit (Winkel bleiben erhalten).
 */
function SegmentLengths({ s, massScale, unit, dis, onChange }: {
  s: ShapeItem; massScale: number; unit: LenUnit; dis: boolean; onChange: (points: number[]) => void;
}) {
  const k = ptToM(massScale || 50); // Meter je pt
  const p = s.points;
  const n = p.length / 2;
  const fmt = (pt: number) => (Math.round(pt * k * UNIT_FACTOR[unit] * 1000) / 1000).toLocaleString('de-DE', { maximumFractionDigits: unit === 'm' ? 3 : 1, useGrouping: false });
  const setLen = (i: number, val: number) => {
    const x1 = p[2 * i], y1 = p[2 * i + 1], x2 = p[2 * i + 2], y2 = p[2 * i + 3];
    const L = Math.hypot(x2 - x1, y2 - y1);
    const want = val / UNIT_FACTOR[unit] / k;
    if (!(want > 0) || L < 1e-9 || Math.abs(want - L) < 1e-6) return;
    const ux = (x2 - x1) / L, uy = (y2 - y1) / L;
    const dx = ux * want - (x2 - x1), dy = uy * want - (y2 - y1);
    if (s.closed) {
      // geschlossene Wand: strecken wie im CAD – alle Punkte hinter dem Stückende rücken mit (Rechteck bleibt Rechteck)
      const moves = (j: number) => (p[2 * j] - x2) * ux + (p[2 * j + 1] - y2) * uy >= -1e-6;
      onChange(p.map((v, j) => (moves(Math.floor(j / 2)) ? v + (j % 2 ? dy : dx) : v)));
      return;
    }
    // offener Linienzug: Endpunkt und alle folgenden Punkte verschieben
    onChange(p.map((v, j) => (Math.floor(j / 2) > i ? v + (j % 2 ? dy : dx) : v)));
  };
  return (
    <>
      <label>Länge je Stück ({unit}) – eintippen und Enter</label>
      <div className="seg-lens">
        {Array.from({ length: n - 1 }, (_, i) => (
          <React.Fragment key={i}>
            <span className="muted">{n > 2 ? `Stück ${i + 1}` : 'Länge'}</span>
            <LenField key={`${i}:${fmt(Math.hypot(p[2 * i + 2] - p[2 * i], p[2 * i + 3] - p[2 * i + 1]))}`} disabled={dis}
              value={fmt(Math.hypot(p[2 * i + 2] - p[2 * i], p[2 * i + 3] - p[2 * i + 1]))} onCommit={(v) => setLen(i, v)} />
            <span className="muted">{unit}</span>
          </React.Fragment>
        ))}
        {s.closed && n > 2 && (
          <>
            <span className="muted">Schluss</span>
            <input disabled value={fmt(Math.hypot(p[0] - p[2 * n - 2], p[1] - p[2 * n - 1]))} title="ergibt sich aus den anderen Stücken" />
            <span className="muted">{unit}</span>
          </>
        )}
      </div>
      {!massScale && <p className="hint tiny">Kein Maßstab eingetragen – Längen für 1:50 gerechnet.</p>}
      {n > 2 && <p className="hint tiny">{s.closed
        ? 'Geschlossene Wand: wird gestreckt – alles hinter dem Ende des Stücks rückt mit (ein Rechteck bleibt rechtwinklig).'
        : 'Ein Stück ändern verschiebt die folgenden Stücke mit; Winkel bleiben gleich.'}</p>}
    </>
  );
}
/** Textfeld für eine Zahl; übernimmt erst bei Enter oder beim Verlassen */
function LenField({ value, onCommit, disabled }: { value: string; onCommit: (v: number) => void; disabled?: boolean }) {
  const [txt, setTxt] = useState(value);
  // „4,20“ und „4.20“ gelten beide als 4,2
  const commit = () => { const v = Number(txt.trim().replace(',', '.')); if (txt.trim() && Number.isFinite(v) && v > 0) onCommit(v); else setTxt(value); };
  return (
    <input inputMode="decimal" disabled={disabled} value={txt} onChange={(e) => setTxt(e.target.value)}
      onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); } else if (e.key === 'Escape') { setTxt(value); } }} />
  );
}

// ====================================================================== Zahlenfeld (darf beim Tippen kurz leer sein)
function NumField({ value, onChange, min, max, step, disabled, placeholder }: {
  value: number | ''; onChange: (v: number) => void; min?: number; max?: number; step?: number; disabled?: boolean; placeholder?: string;
}) {
  const [txt, setTxt] = useState(String(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setTxt(value === '' ? '' : String(value)); }, [value]);
  return (
    <input type="number" inputMode="decimal" min={min} max={max} step={step} disabled={disabled} placeholder={placeholder} value={txt}
      onFocus={() => { focused.current = true; }}
      onBlur={() => { focused.current = false; setTxt(value === '' ? '' : String(value)); }}
      onChange={(e) => {
        setTxt(e.target.value);
        const n = Number(e.target.value.replace(',', '.'));
        if (e.target.value.trim() !== '' && Number.isFinite(n)) onChange(n);
      }} />
  );
}

// ====================================================================== Eigenschaften
function RoomProps({ room, allItems, groups, massScale, dis, update, nameRef }: {
  room: RoomItem; allItems: Item[]; groups: TradeGroup[]; massScale: number; dis: boolean;
  update: (patch: (it: Item) => Item, key?: string) => void; nameRef: React.RefObject<HTMLInputElement>;
}) {
  const set = (k: 'name' | 'color', v: string) => update((it) => (it.kind === 'room' ? { ...it, [k]: v } : it), 'r:' + k);
  const rows = useMemo(() => {
    const rooms = activeRooms(allItems);
    return countItems(allItems, groups, (d) => roomOf(d, rooms)?.id === room.id);
  }, [allItems, groups, room.id]);
  const area = roomArea(room, massScale);
  const colorOf = (gid: number | null) => groups.find((g) => g.id === gid)?.color || '#222';
  return (
    <>
      <label>Raumname
        <input ref={nameRef} disabled={dis} value={room.name} placeholder="z. B. Küche, 0.12" onChange={(e) => set('name', e.target.value)} />
      </label>
      <div className="two">
        <label>Farbe<input type="color" disabled={dis} value={room.color} onChange={(e) => set('color', e.target.value)} /></label>
        <label>Ecken<input disabled value={room.points.length / 2} /></label>
      </div>
      {massScale ? (
        <p className="hint">Fläche: <b>{fmtM2(area)}</b> · Umfang: <b>{fmtM(polyPerimeter(room.points) * ptToM(massScale))}</b> (Maßstab 1:{massScale})</p>
      ) : (
        <p className="hint">Für die Fläche bitte unter „Ebenen“ den Maßstab eintragen (z. B. 1:50).</p>
      )}
      <p className="hint tiny">Ecken verschieben: weiße Punkte ziehen · Neue Ecke: Quadrat auf der Kante antippen · Ecke löschen: Doppelklick auf den Punkt · Ganzen Raum verschieben: am Rand oder Namen ziehen.</p>
      <h4>Im Raum</h4>
      <table className="table count">
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td><SymbolPreview sym={getSymbol(r.symbolId)} color={colorOf(r.groupId)} fill={groups.find((g) => g.id === r.groupId)?.fill} size={20} /></td>
              <td>{r.name}</td>
              <td className="num"><b>{r.qty}</b></td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={3} className="muted">Noch keine Betriebsmittel in diesem Raum.</td></tr>}
          {rows.length > 0 && <tr className="sum"><td></td><td>Gesamt</td><td className="num"><b>{rows.reduce((s, r) => s + r.qty, 0)}</b></td></tr>}
        </tbody>
      </table>
    </>
  );
}

function PropertiesPanel({ selected, allItems, massScale, groups, canTouch, readOnly, update, onDelete, onDuplicate, onRotate, rotStep, setRotStep, textAreaRef, focusToken, onSaveTemplate, unit, onFrame, onFrameEdit, onSelectItems }: {
  unit: LenUnit;
  onFrame?: (fach: number | null) => void;
  onFrameEdit?: (id: string, fach: number, orient: 'h' | 'v') => void;
  onSelectItems?: (ids: string[]) => void;
  selected: Item[]; allItems: Item[]; massScale: number; groups: TradeGroup[]; canTouch: (it: Item) => boolean; readOnly: boolean;
  update: (patch: (it: Item) => Item, key?: string) => void; onDelete: () => void; onDuplicate: () => void; onRotate: (d: number) => void;
  rotStep: number; setRotStep: (n: number) => void; textAreaRef: React.RefObject<HTMLTextAreaElement>; focusToken: number;
  onSaveTemplate?: (devs: DeviceItem[]) => void;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusToken) return;
    const t = window.setTimeout(() => {
      const el = textAreaRef.current || nameRef.current;
      el?.focus(); el?.select();
    }, 0);
    return () => window.clearTimeout(t);
  }, [focusToken]);
  if (!selected.length) {
    return (
      <div className="panel-section muted">
        <p>Nichts ausgewählt.</p>
        <p className="hint">Tipps:<br />• Symbol links in den Plan ziehen<br />• Klick/Stift auf ein Symbol wählt es aus<br />• Rahmen aufziehen für Mehrfachauswahl, Umschalt+Klick zum Hinzufügen<br />• Mausrad = Zoom, Leertaste/mittlere Maustaste = verschieben<br />• iPad: zwei Finger = Zoom, ein Finger = verschieben</p>
      </div>
    );
  }
  const devices = selected.filter((i): i is DeviceItem => i.kind === 'device');
  const texts = selected.filter((i): i is TextItem => i.kind === 'text');
  const rooms = selected.filter(isRoom);
  const shapes = selected.filter(isShape);
  const parts = selected.filter(isPart);
  const frames = selected.filter(isFrame);
  const images = selected.filter((i): i is ImageItem => i.kind === 'image');
  const setI = (patch: Partial<ImageItem>, key: string) => update((it) => (it.kind === 'image' ? ({ ...it, ...patch }) : it), 'i:' + key);
  const editable = selected.some(canTouch);
  // Rahmen, der genau die ausgewählten Betriebsmittel umschließt
  const devIds = selected.filter((i) => i.kind === 'device').map((i) => i.id);
  const curFrame = devIds.length ? allItems.find((i): i is FrameItem => isFrame(i) && devIds.every((x) => i.ids.includes(x))) : undefined;
  const inOtherFrame = devIds.some((id) => allItems.some((i) => isFrame(i) && i !== curFrame && i.ids.includes(id)));
  const dis = readOnly || !editable;
  const same = <K extends keyof DeviceItem>(k: K): DeviceItem[K] | '' => (devices.every((d) => d[k] === devices[0][k]) ? devices[0][k] : '');
  const setD = (k: keyof DeviceItem, v: any) => update((it) => (it.kind === 'device' ? ({ ...it, [k]: v }) : it), 'd:' + k);
  const setT = (k: keyof TextItem, v: any) => update((it) => (it.kind === 'text' ? ({ ...it, [k]: v }) : it), 't:' + k);
  const meta = selected.length === 1 ? selected[0].meta : null;

  return (
    <div className="panel-section props">
      <div className="sel-info">{selected.length === 1 ? (devices[0] ? getSymbol(devices[0].symbolId).name : rooms[0] ? 'Raum' : shapes[0] ? SHAPE_LABELS[shapes[0].shape] : parts[0] ? PART_LABELS[parts[0].part] : frames[0] ? `Rahmen ${frames[0].fach}-fach` : images[0] ? 'Bild' : 'Text') : `${selected.length} Elemente ausgewählt`}</div>
      {images.length > 0 && images.length === selected.length && (
        <>
          <p className="hint tiny">An den blauen Ecken größer/kleiner ziehen, am runden Griff oben drehen, in der Mitte anfassen zum Verschieben.</p>
          <label>Deckkraft: {Math.round((images.every((x) => x.opacity === images[0].opacity) ? images[0].opacity : 1) * 100)} %
            <input type="range" min={10} max={100} step={5} disabled={dis}
              value={Math.round((images.every((x) => x.opacity === images[0].opacity) ? images[0].opacity : 1) * 100)}
              onChange={(e) => setI({ opacity: Number(e.target.value) / 100 }, 'opacity')} />
          </label>
          <label className="check"><input type="checkbox" disabled={dis} checked={images.every((x) => x.border)}
            onChange={(e) => setI({ border: e.target.checked }, 'border')} /> dünner Rahmen ums Bild</label>
          {images.length === 1 && (
            <div className="two">
              <label>Drehung °
                <NumField disabled={dis} value={Math.round(images[0].rotation * 10) / 10} onChange={(n) => setI({ rotation: norm360(n) }, 'rot')} />
              </label>
              <label>Breite (pt)
                <NumField min={4} max={20000} disabled={dis} value={Math.round(images[0].w)}
                  onChange={(n) => { const w = clamp(n, 4, 20000); setI({ w, h: images[0].h * (w / images[0].w) }, 'size'); }} />
              </label>
            </div>
          )}
          {images.length === 1 && <a className="button small" href={`/api/plan-images/${images[0].imageId}`} target="_blank" rel="noopener">Bild in voller Größe öffnen</a>}
        </>
      )}
      {frames.length > 0 && frames.length === selected.length && <FrameProps frames={frames} groups={groups} dis={dis} update={update} onEdit={onFrameEdit} />}
      {parts.length > 0 && parts.length === selected.length && (parts.every((x) => isWallPart(x.part)) || parts.every((x) => !isWallPart(x.part))) && (
        <PartProps parts={parts} massScale={massScale} dis={dis} update={update} />
      )}
      {shapes.length > 0 && shapes.length === selected.length && (
        <ShapeProps shapes={shapes} massScale={massScale} dis={dis} update={update} unit={unit} rotStep={rotStep} setRotStep={setRotStep} onRotate={onRotate} />
      )}
      {rooms.length === 1 && selected.length === 1 && (
        <RoomProps room={rooms[0]} allItems={allItems} groups={groups} massScale={massScale} dis={dis} update={update} nameRef={nameRef} />
      )}
      {!editable && !readOnly && <p className="hint">Dieses Element darfst du nicht ändern.</p>}

      {devices.length > 0 && (
        <>
          <label>Betriebsmittel
            <select disabled={dis} value={same('symbolId') as string} onChange={(e) => setD('symbolId', e.target.value)}>
              {same('symbolId') === '' && <option value="">(verschieden)</option>}
              {same('symbolId') !== '' && !SYMBOLS.some((s) => s.id === same('symbolId')) && (
                <option value={same('symbolId') as string}>{getSymbol(same('symbolId') as string).name} (nicht mehr in den Stammdaten)</option>
              )}
              {CATEGORIES.map((c) => (
                <optgroup key={c} label={c}>{SYMBOLS.filter((s) => s.category === c).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
              ))}
            </select>
          </label>
          {(() => {
            const art = same('symbolId') !== '' ? ARTICLE_INFO[same('symbolId') as string] : undefined;
            if (!art) return null;
            const parts = [art.manufacturer, art.articleNo && `Art.-Nr. ${art.articleNo}`, art.price != null && art.price.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }) + (art.unit && art.unit !== 'Stk' ? ` / ${art.unit}` : '')].filter(Boolean);
            return parts.length ? <p className="hint tiny">Stammdaten: {parts.join(' · ')}</p> : null;
          })()}
          <div className="two">
            <label>Anzahl (Stück)
              <NumField min={1} max={99} disabled={dis} value={same('count') as any} placeholder="versch."
                onChange={(n) => setD('count', clamp(Math.round(n) || 1, 1, 99))} />
            </label>
            <label>Stromkreis
              <input disabled={dis} value={same('circuit') as string} placeholder={devices.length > 1 ? 'versch.' : 'z. B. 2F3'} onChange={(e) => setD('circuit', e.target.value)} />
            </label>
          </div>
          <label>Höhe
            <input disabled={dis} value={same('height') as string} placeholder="z. B. OKFF +30" onChange={(e) => setD('height', e.target.value)} />
          </label>
          <label>Gruppe
            <select disabled={dis} value={String(same('groupId') ?? '')} onChange={(e) => setD('groupId', e.target.value === '' ? null : Number(e.target.value))}>
              {same('groupId') === '' && devices.length > 1 && <option value="">(verschieden)</option>}
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </label>
          <label>Bemerkung
            <textarea rows={2} disabled={dis} value={same('note') as string} onChange={(e) => setD('note', e.target.value)} />
          </label>
          <label className="check"><input type="checkbox" disabled={dis} checked={devices.every((d) => d.showLabel)} onChange={(e) => setD('showLabel', e.target.checked)} /> Beschriftung (Stromkreis/Höhe) anzeigen</label>
          {onFrame && (
            <>
              <label>Rahmen {devices.length > 1 ? `um die ${devices.length} Betriebsmittel` : ''}</label>
              <div className="btn-row frame-row">
                {Array.from({ length: FRAME_MAX }, (_, i) => i + 1).map((n) => (
                  <button key={n} className={`small ${curFrame?.fach === n ? 'on' : ''}`} disabled={dis} onClick={() => onFrame(n)} title={`${n}-fach-Rahmen um die Auswahl`}>{n}-fach</button>
                ))}
                {(curFrame || inOtherFrame) && <button className="small" disabled={dis} onClick={() => onFrame(null)}>ohne</button>}
              </div>
              {curFrame && onSelectItems && (
                <button className="small" onClick={() => onSelectItems([curFrame.id, ...curFrame.ids])} title="Rahmen samt Inhalt auswählen – dann an einem Symbol ziehen, alles wandert mit">
                  ▭ Rahmen mit Inhalt auswählen ({curFrame.ids.length} von {curFrame.fach} Plätzen belegt)
                </button>
              )}
              {devices.length === 1 && !curFrame && <p className="hint tiny">Mehrere Betriebsmittel in einen Rahmen: Rahmen aufziehen oder Umschalt+Klick, dann hier die Fachzahl wählen.</p>}
            </>
          )}
          <div className="two">
            <label>Drehung °
              <NumField disabled={dis} value={same('rotation') as any} onChange={(n) => setD('rotation', norm360(n))} />
            </label>
            <label>Größe %
              <NumField min={20} max={1000} step={10} disabled={dis} value={same('scale') === '' ? '' : Math.round((same('scale') as number) * 100)}
                onChange={(n) => setD('scale', clamp(n / 100, 0.2, 10))} />
            </label>
          </div>
        </>
      )}

      {texts.length > 0 && (
        <>
          {texts.length === 1 && (
            <label>Text
              <textarea ref={textAreaRef} rows={3} disabled={dis} value={texts[0].text} onChange={(e) => setT('text', e.target.value)} />
            </label>
          )}
          <div className="two">
            <label>Schriftgröße (pt)
              <NumField min={2} max={500} disabled={dis} value={texts.every((t) => t.fontSize === texts[0].fontSize) ? texts[0].fontSize : ''}
                onChange={(n) => setT('fontSize', clamp(n, 2, 500))} />
            </label>
            <label>Farbe
              <input type="color" disabled={dis} value={texts[0].color} onChange={(e) => setT('color', e.target.value)} />
            </label>
          </div>
          {devices.length === 0 && (
            <label>Drehung °
              <NumField disabled={dis} value={texts[0].rotation} onChange={(n) => update((it) => (it.kind === 'text' ? textTurnTo(it, n) : it), 't:rotation')} />
            </label>
          )}
        </>
      )}

      {rooms.length + shapes.length < selected.length && (
        <>
          <div className="btn-row">
            <button disabled={dis} onClick={() => onRotate(-90)} title="90° nach links">⟲ 90°</button>
            {(rotStep || 1) !== 90 && <button disabled={dis} onClick={() => onRotate(-(rotStep || 1))} title={`${rotStep || 1}° nach links (Umschalt+R)`}>⟲ {rotStep || 1}°</button>}
            {(rotStep || 1) !== 90 && <button disabled={dis} onClick={() => onRotate(rotStep || 1)} title={`${rotStep || 1}° nach rechts (R)`}>⟳ {rotStep || 1}°</button>}
            <button disabled={dis} onClick={() => onRotate(90)} title="90° nach rechts">⟳ 90°</button>
            <RotStepSelect value={rotStep} onChange={setRotStep} />
          </div>
          {frames.length === 1 && selected.length === 1 && (() => {
            // ein Rahmen sieht nach 180° gleich aus → 0 … 180 anzeigen
            const cur = Math.round((norm360(frameAngle(frames[0])) % 180) * 10) / 10;
            return (
              <label>Drehung ° (waagerecht = 0, senkrecht = 90)
                <NumField disabled={dis} value={cur} onChange={(n) => { const d = Math.round((n - cur) * 1000) / 1000; if (d) onRotate(d); }} />
              </label>
            );
          })()}
          {selected.length > 1 && <p className="hint tiny">Mehrere markiert: alles dreht sich gemeinsam um die Mitte – auch am runden Griff über der Auswahl.</p>}
          {frames.length > 0 && selected.length === 1 && <p className="hint tiny">Rahmen drehen: am runden Griff oben am Rahmen ziehen (rastet im Schritt von „Einrasten“ ein, Standard 5°) oder ⟲/⟳ – die Betriebsmittel drehen mit.</p>}
        </>
      )}
      <div className="btn-row">
        <button disabled={readOnly} onClick={onDuplicate} title="Strg+D">Duplizieren</button>
        <button className="danger" disabled={readOnly} onClick={onDelete} title="Entf">Löschen</button>
      </div>
      {onSaveTemplate && devices.length >= 1 && (
        <button className="full" onClick={() => onSaveTemplate(devices)} title="Die ausgewählten Symbole mit ihrer Anordnung als Vorlage speichern (z. B. „Arbeitsplatz Büro“)">
          ★ Als Vorlage speichern ({devices.length} Symbole)
        </button>
      )}
      {meta && (meta.createdByName || meta.review) && (
        <p className="hint tiny">
          {meta.createdByName && <>Eingefügt von {meta.createdByName}{meta.createdAt ? `, ${fmtDate(meta.createdAt)}` : ''}<br /></>}
          {meta.review === 'added' && <span className="mark-added">Neu durch Monteur – noch nicht geprüft</span>}
          {meta.review === 'deleted' && <span className="mark-deleted">Zum Löschen markiert von {meta.reviewByName}</span>}
        </p>
      )}
    </div>
  );
}

// ====================================================================== Gruppen-Filter
function GroupsPanel({ groups, items, hidden, setHidden }: {
  groups: TradeGroup[]; items: Item[]; hidden: Set<number | null>; setHidden: (s: Set<number | null>) => void;
}) {
  const countOf = (gid: number | null) => items.filter((i) => i.kind === 'device' && (groups.some((g) => g.id === i.groupId) ? i.groupId : null) === gid).length;
  const toggle = (gid: number | null) => { const n = new Set(hidden); n.has(gid) ? n.delete(gid) : n.add(gid); setHidden(n); };
  const only = (gid: number | null) => setHidden(new Set<number | null>([...groups.map((g) => g.id), null].filter((x) => x !== gid)));
  const rows: { id: number | null; name: string; color: string; own?: boolean }[] = [...groups.map((g) => ({ id: g.id, name: g.name, color: g.color, own: g.own }))];
  if (countOf(null) > 0) rows.push({ id: null, name: 'ohne Gruppe', color: '#222' });
  return (
    <div className="panel-section">
      <p className="hint">Gruppen ein-/ausblenden (nur Ansicht). Farben und neue Gruppen unter „Verwaltung“.</p>
      <table className="table groups">
        <tbody>
          {rows.map((g) => (
            <tr key={String(g.id)} className={hidden.has(g.id) ? 'off' : ''}>
              <td><input type="checkbox" checked={!hidden.has(g.id)} onChange={() => toggle(g.id)} /></td>
              <td><span className="swatch" style={{ background: g.color }} /> {g.name}{g.own && <span className="tag-changed" title="Von dir geändert – gilt nur für dich">geändert</span>}</td>
              <td className="num">{countOf(g.id)}</td>
              <td><button className="small" onClick={() => only(g.id)}>nur diese</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="full" onClick={() => setHidden(new Set())}>Alle anzeigen</button>
    </div>
  );
}

// ====================================================================== Ebenen & Plan-Einstellungen
const LAYER_LABELS: [LayerKey, string, boolean][] = [
  ['background', 'Hintergrund-PDF', true],
  ['images', 'Bilder (Fotos, Skizzen)', true],
  ['rooms', 'Räume', true],
  ['bau', 'Umzeichnen (Wände, Türen, Fenster, Treppen, Linien)', true],
  ['devices', 'Betriebsmittel', true],
  ['texts', 'Texte', true],
  ['lines', 'Leitungen', false],
];
function PdfLayersSection({ layers, vis, disabled, busy, setVis }: {
  layers: PdfLayer[]; vis: Record<string, boolean>; disabled: boolean; busy: boolean; setVis: (v: Record<string, boolean>) => void;
}) {
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  // gleiche Namen nur einmal; nach Xref (Teil vor „|“) gruppieren
  const names = Array.from(new Map(layers.map((l) => [l.name, l])).values());
  const groups = new Map<string, PdfLayer[]>();
  for (const l of names) {
    const i = l.name.indexOf('|');
    const g = i > 0 ? l.name.slice(0, i) : '';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(l);
  }
  const isOn = (l: PdfLayer) => vis[l.name] ?? l.defaultVisible;
  const setMany = (ls: PdfLayer[], on: boolean) => {
    const next = { ...vis };
    for (const l of ls) { if (on === l.defaultVisible) delete next[l.name]; else next[l.name] = on; }
    setVis(next);
  };
  const f = filter.trim().toLowerCase();
  const keys = Array.from(groups.keys()).sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.localeCompare(b)));
  return (
    <>
      <h4>Ebenen im PDF (CAD-Layer) {busy && <small>– wird aktualisiert …</small>}</h4>
      <p className="hint">Layer aus AutoCAD ein- oder ausblenden, z. B. die alte Installation ausblenden und nur den Grundriss zeigen. Gilt auch für den PDF-Export.</p>
      <input placeholder="Layer suchen …" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="pdf-layers">
        {keys.map((g) => {
          const ls = groups.get(g)!.filter((l) => !f || l.name.toLowerCase().includes(f));
          if (!ls.length) return null;
          const all = groups.get(g)!;
          const onCount = all.filter(isOn).length;
          const expanded = !!f || open.has(g) || g === '';
          return (
            <div key={g || '_'} className="pdf-layer-group">
              {g !== '' && (
                <div className="pdf-layer-head">
                  <input type="checkbox" disabled={disabled} checked={onCount === all.length}
                    ref={(el) => { if (el) el.indeterminate = onCount > 0 && onCount < all.length; }}
                    onChange={(e) => setMany(all, e.target.checked)} />
                  <button className="link" onClick={() => { const n = new Set(open); if (n.has(g)) n.delete(g); else n.add(g); setOpen(n); }}>
                    {expanded ? '▾' : '▸'} Xref: {g} <small>({onCount}/{all.length})</small>
                  </button>
                </div>
              )}
              {expanded && ls.map((l) => (
                <label key={l.name} className={`check pdf-layer ${g ? 'nested' : ''}`} title={l.name}>
                  <input type="checkbox" disabled={disabled} checked={isOn(l)} onChange={(e) => setMany([l], e.target.checked)} />
                  {g ? l.name.slice(g.length + 1) : l.name}
                </label>
              ))}
            </div>
          );
        })}
      </div>
      <div className="two">
        <button disabled={disabled} onClick={() => setVis({})}>Alle wie im Original</button>
        <button disabled={disabled} onClick={() => setMany(names, false)}>Alle aus</button>
      </div>
    </>
  );
}

function StyleLayersSection({ data, disabled, busy, setLayers, onPick }: {
  data: PlanData; disabled: boolean; busy: boolean; setLayers: (l: StyleLayer[]) => void; onPick: (layerId?: string) => void;
}) {
  const list = data.meta.styleLayers || [];
  const patch = (id: string, p: Partial<StyleLayer>) => setLayers(list.map((l) => (l.id === id ? { ...l, ...p } : l)));
  return (
    <>
      <h4>Eigene Ebenen aus dem Plan {busy && list.length > 0 && <small>– wird aktualisiert …</small>}</h4>
      <p className="hint">Linien im Plan antippen (z. B. Möbel) – alle Linien mit gleicher Farbe und Strichstärke werden zu einer Ebene, die du ein- und ausblenden kannst. Gilt auch für den PDF-Export.</p>
      {list.map((l) => (
        <div key={l.id} className="style-layer">
          <label className="check" title={l.keys.map(styleLabel).join(', ')}>
            <input type="checkbox" disabled={disabled} checked={l.visible} onChange={(e) => patch(l.id, { visible: e.target.checked })} />
            <span className="style-swatches">{l.keys.slice(0, 4).map((k) => <i key={k} style={{ background: keyColor(k) }} />)}</span>
            {l.name}{l.except?.length ? <small> ({l.except.length} Ausnahme{l.except.length > 1 ? 'n' : ''})</small> : null}
          </label>
          <button className="small" disabled={disabled} title="Linien dieser Ebene ändern, Ausnahmen (z. B. Teeküche sichtbar lassen), umbenennen" onClick={() => onPick(l.id)}>✎</button>
          <button className="small" disabled={disabled} title="Ebene löschen (die Linien werden wieder normal gezeigt)"
            onClick={() => { if (confirm(`Ebene „${l.name}“ löschen? Die Linien werden dann wieder ganz normal im Plan gezeigt.`)) setLayers(list.filter((x) => x.id !== l.id)); }}>🗑</button>
        </div>
      ))}
      <button disabled={disabled} onClick={() => onPick()}>+ Linien im Plan antippen</button>
    </>
  );
}

function LayersPanel({ data, readOnly, isEditor, updateData, pdfLayers, bgBusy, fingerPans, setFingerPans, onCalibrate, showHalo, setShowHalo, onStylePick }: {
  data: PlanData; readOnly: boolean; isEditor: boolean; updateData: (p: Partial<PlanData>) => void; pdfLayers: PdfLayer[]; bgBusy: boolean; fingerPans: boolean; setFingerPans: (v: boolean) => void;
  onCalibrate: () => void; showHalo: boolean; setShowHalo: (v: boolean) => void; onStylePick: (layerId?: string) => void;
}) {
  const setLayer = (k: LayerKey, patch: Partial<{ visible: boolean; locked: boolean }>) =>
    updateData({ layers: { ...data.layers, [k]: { ...data.layers[k], ...patch } } });
  const setMeta = (patch: Partial<PlanData['meta']>) => updateData({ meta: { ...data.meta, ...patch } });
  const dis = readOnly || !isEditor;
  return (
    <div className="panel-section">
      <table className="table layers">
        <thead><tr><th>Ebene</th><th title="sichtbar">👁</th><th title="gesperrt">🔒</th></tr></thead>
        <tbody>
          {LAYER_LABELS.map(([k, label, ready]) => (
            <tr key={k} className={ready ? '' : 'off'}>
              <td>{label}{!ready && <small> (folgt)</small>}</td>
              <td><input type="checkbox" disabled={readOnly || !ready} checked={data.layers[k].visible} onChange={(e) => setLayer(k, { visible: e.target.checked })} /></td>
              <td><input type="checkbox" disabled={readOnly || !ready || k === 'background'} checked={data.layers[k].locked} onChange={(e) => setLayer(k, { locked: e.target.checked })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {pdfLayers.length > 0 && (
        <PdfLayersSection layers={pdfLayers} vis={data.meta.pdfLayers} disabled={readOnly} busy={bgBusy}
          setVis={(v) => setMeta({ pdfLayers: v })} />
      )}
      <StyleLayersSection data={data} disabled={readOnly} busy={bgBusy} setLayers={(l) => setMeta({ styleLayers: l })} onPick={onStylePick} />
      <h4>Plan</h4>
      <div>
        <label>Maßstab
          <span className="scale-pick">
            <select disabled={dis} value={STD_SCALES.some((s) => `1:${s}` === data.meta.massstab.replace(/\s/g, '')) ? data.meta.massstab.replace(/\s/g, '') : ''}
              onChange={(e) => { if (e.target.value) setMeta({ massstab: e.target.value }); }} title="Maßstab aus der Liste wählen">
              <option value="">{data.meta.massstab ? 'eigener' : 'wählen …'}</option>
              {STD_SCALES.filter((s) => s >= 1).map((s) => <option key={s} value={`1:${s}`}>1:{s}</option>)}
            </select>
            <input disabled={dis} value={data.meta.massstab} placeholder="z. B. 1:100" onChange={(e) => setMeta({ massstab: e.target.value })} title="oder selbst eintippen" />
          </span>
        </label>
      </div>
      <div className="two">
        <label>Index<input disabled={dis} value={data.meta.index} placeholder="z. B. A" onChange={(e) => setMeta({ index: e.target.value })} /></label>
        <label>Einheit (Messen)
          <select disabled={readOnly} value={data.meta.unit || 'm'} onChange={(e) => setMeta({ unit: e.target.value as LenUnit })}>
            <option value="m">Meter (m)</option>
            <option value="cm">Zentimeter (cm)</option>
            <option value="mm">Millimeter (mm)</option>
          </select>
        </label>
      </div>
      <button className="full" disabled={dis} onClick={onCalibrate} title="Zwei Punkte einer bekannten Strecke im Plan antippen und die wirkliche Länge eingeben">
        📏 Maßstab im Plan ermitteln / prüfen
      </button>
      {!parseScale(data.meta.massstab) && <p className="hint tiny">Ohne Maßstab gibt es keine Flächen, Längen in Metern und Wandstärken in cm.</p>}
      <label>Symbolgröße im ganzen Plan: {Math.round(data.meta.symbolScale * 100)} %
        <input type="range" min={0.4} max={4} step={0.1} disabled={dis} value={data.meta.symbolScale} onChange={(e) => setMeta({ symbolScale: Number(e.target.value) })} />
      </label>
      <label className="check"><input type="checkbox" disabled={dis} checked={data.meta.showLabels} onChange={(e) => setMeta({ showLabels: e.target.checked })} /> Beschriftungen anzeigen</label>
      <label className="check"><input type="checkbox" checked={showHalo} onChange={(e) => setShowHalo(e.target.checked)} /> Farbige Markierung hinter den Betriebsmitteln</label>
      <h4>Bedienung (dieses Gerät)</h4>
      <label className="check"><input type="checkbox" checked={fingerPans} onChange={(e) => setFingerPans(e.target.checked)} /> Finger verschiebt nur die Ansicht, Stift zeichnet (iPad)</label>
    </div>
  );
}

// ====================================================================== Prüfen (Monteur-Änderungen)
function ReviewPanel({ items, isEditor, readOnly, userId, onSelect, onAccept, onReject }: {
  items: Item[]; isEditor: boolean; readOnly: boolean; userId: number;
  onSelect: (id: string) => void; onAccept: (ids: string[]) => void; onReject: (ids: string[]) => void;
}) {
  const name = (it: Item) => (it.kind === 'device' ? getSymbol(it.symbolId).name : it.kind === 'room' ? `Raum „${it.name}“` : it.kind === 'shape' ? SHAPE_LABELS[it.shape] : it.kind === 'part' ? PART_LABELS[it.part] : it.kind === 'frame' ? `Rahmen ${it.fach}-fach` : it.kind === 'image' ? 'Bild' : `Text „${it.text.slice(0, 20)}“`);
  return (
    <div className="panel-section">
      <p className="hint">Änderungen von Monteuren. <span className="mark-added">Orange</span> = neu eingefügt, <span className="mark-deleted">rot durchgestrichen</span> = zum Löschen markiert.</p>
      {isEditor && !readOnly && (
        <div className="btn-row">
          <button className="primary" onClick={() => onAccept(items.map((i) => i.id))}>Alle übernehmen</button>
          <button onClick={() => { if (confirm('Alle Monteur-Änderungen verwerfen?')) onReject(items.map((i) => i.id)); }}>Alle verwerfen</button>
        </div>
      )}
      <ul className="review-list">
        {items.map((it) => (
          <li key={it.id}>
            <button className="link" onClick={() => onSelect(it.id)}>
              <span className={it.meta.review === 'added' ? 'mark-added' : 'mark-deleted'}>{it.meta.review === 'added' ? '+ neu' : '− löschen'}</span> {name(it)}
              <small>{it.meta.reviewByName} · {fmtDate(it.meta.reviewAt)}</small>
            </button>
            {!readOnly && (isEditor || it.meta.reviewBy === userId) && (
              <span className="nowrap">
                {isEditor && <button className="small primary" onClick={() => onAccept([it.id])} title="Übernehmen">✓</button>}
                <button className="small" onClick={() => onReject([it.id])} title={isEditor ? 'Verwerfen' : 'Zurücknehmen'}>✕</button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
