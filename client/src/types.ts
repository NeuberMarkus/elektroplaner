export type Role = 'admin' | 'buero' | 'monteur_plus' | 'monteur';

export interface User {
  id: number;
  username: string;
  displayName: string;
  role: Role;
}

export interface TradeGroup {
  id: number;
  name: string;
  color: string;
  /** Füllfarbe für gefüllte Symbolflächen ('' = wie Linienfarbe), z. B. Beleuchtung gelb */
  fill?: string;
  sort: number;
  /** frühere Namen */
  aliases?: string[];
  /** vom angemeldeten Benutzer für sich geändert; std = Standard vom Administrator */
  own?: boolean;
  std?: { name: string; color: string; fill: string };
}

/** Wer hat das Element angelegt, und ist es von einem Monteur geändert (noch zu prüfen)? */
export interface ItemMeta {
  createdBy?: number;
  createdByName?: string;
  createdAt?: string;
  review?: 'added' | 'deleted';
  reviewBy?: number;
  reviewByName?: string;
  reviewAt?: string;
}

export interface DeviceItem {
  id: string;
  kind: 'device';
  symbolId: string;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  count: number;
  circuit: string;
  height: string;
  note: string;
  groupId: number | null;
  showLabel: boolean;
  meta: ItemMeta;
  /** gesetzt mit mittig gezeichneten Symbolen (ältere Betriebsmittel werden beim Laden einmal nachgerückt) */
  centered?: boolean;
  /** gesetzt, seit die Dosen-Symbole richtig herum gezeichnet werden (ältere werden beim Laden einmal nachgedreht) */
  upright?: boolean;
}

export interface TextItem {
  id: string;
  kind: 'text';
  x: number;
  y: number;
  rotation: number;
  text: string;
  fontSize: number;
  color: string;
  meta: ItemMeta;
}

/** Raum als Vieleck. points = [x1,y1,x2,y2,…] relativ zu (x,y) */
export interface RoomItem {
  id: string;
  kind: 'room';
  x: number;
  y: number;
  points: number[];
  name: string;
  color: string;
  meta: ItemMeta;
}

/**
 * Umzeichnen: Wände, Linien, Rechtecke, Kreise, Freihand, weiße Abdeckungen.
 * points relativ zu (x,y). Bei rect/ellipse/cover: [x1,y1,x2,y2] = gegenüberliegende Ecken.
 * width = Linienstärke in pt (bei Wänden = Wandstärke in pt).
 */
export type ShapeType = 'wall' | 'line' | 'rect' | 'ellipse' | 'free' | 'cover' | 'coverfree' | 'coverround' | 'dim';
export interface ShapeItem {
  id: string;
  kind: 'shape';
  shape: ShapeType;
  x: number;
  y: number;
  points: number[];
  closed: boolean;
  stroke: string;
  fill: string; // '' = keine Füllung
  width: number;
  dash: boolean;
  meta: ItemMeta;
}

/**
 * Bauteil: Tür, Fenster, Öffnung, Treppe. (x,y) = Mittelpunkt, rotation in Grad.
 * width = Breite (Tür/Fenster) bzw. Laufbreite/Durchmesser (Treppe) in pt;
 * depth = Wandstärke (Tür/Fenster) bzw. Lauflänge (Treppe) in pt.
 * flipX = Anschlag/Drehrichtung gespiegelt, flipY = Aufschlag/Laufrichtung umgedreht.
 */
export type PartType = 'door' | 'door2' | 'slide' | 'opening' | 'window' | 'stair' | 'spiral';
export interface PartItem {
  id: string;
  kind: 'part';
  part: PartType;
  x: number;
  y: number;
  rotation: number;
  width: number;
  depth: number;
  flipX: boolean;
  flipY: boolean;
  steps: number;
  stroke: string;
  label: string;
  meta: ItemMeta;
}

/**
 * Rahmen (1- bis 5-fach) um Betriebsmittel, z. B. Schalter + Steckdose im 2-fach-Rahmen.
 * Folgt den Betriebsmitteln (ids); (x,y) = letzte Mitte (für Raumzuordnung und falls die Betriebsmittel fehlen).
 */
export interface FrameItem {
  id: string;
  kind: 'frame';
  x: number;
  y: number;
  fach: number;
  orient: 'h' | 'v';
  /** zusätzliche Schrägstellung in Grad (−45 … 45) um (x,y); 90°-Drehungen wechseln „orient“ */
  rotation?: number;
  /** eigene Größe (1 = normal), z. B. kleiner gezogen samt Inhalt */
  scale?: number;
  ids: string[];
  groupId: number | null;
  meta: ItemMeta;
}

/**
 * Bild im Plan (Foto, Skizze, Logo …). (x,y) = Mittelpunkt, w/h = Größe in pt, rotation in Grad.
 * imageId = gespeichertes Bild auf dem Server (/api/plan-images/<id>).
 */
export interface ImageItem {
  id: string;
  kind: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  imageId: number;
  /** Deckkraft 0.1 … 1 */
  opacity: number;
  /** dünner Rahmen ums Bild */
  border: boolean;
  meta: ItemMeta;
}

export type Item = DeviceItem | TextItem | RoomItem | ShapeItem | PartItem | FrameItem | ImageItem;

export type LayerKey = 'background' | 'images' | 'rooms' | 'bau' | 'devices' | 'texts' | 'lines';
export interface LayerState { visible: boolean; locked: boolean }

export interface PlanData {
  v: 1;
  items: Item[];
  layers: Record<LayerKey, LayerState>;
  /** pdfLayers: Sichtbarkeit der Ebenen im Hintergrund-PDF (z. B. AutoCAD-Layer), nur Abweichungen */
  /** unit: Einheit für Messen und Bemaßung */
  /** styleLayers: eigene Ebenen aus Linien des Plans (gleicher Stift, z. B. Möbel) */
  meta: { massstab: string; index: string; symbolScale: number; showLabels: boolean; pdfLayers: Record<string, boolean>; scaleInit: boolean; unit: 'm' | 'cm' | 'mm'; styleLayers?: StyleLayer[] };
}

/** eigene Ebene im Hintergrund-PDF: alle Linien/Flächen mit diesen Stiften (Farbe + Strichstärke) */
export interface StyleLayer {
  id: string; name: string; keys: string[]; visible: boolean;
  /** Ausnahmen: Bereiche (Vielecke in Plan-Koordinaten) – was ganz darin liegt, bleibt sichtbar (z. B. Teeküche) */
  except?: number[][];
}

export interface LockInfo { userId: number; name: string; since: string }

export interface PlanSummary {
  id: number;
  name: string;
  pageIndex: number;
  pdfName: string;
  updatedAt: string;
  updatedByName: string;
  lock: LockInfo | null;
}

export interface Project {
  id: number;
  name: string;
  number: string;
  customer: string;
  address: string;
  createdAt?: string;
  plans?: PlanSummary[];
  /** Projektleiter (Büro/Admin) */
  leaderId?: number | null;
  leaderName?: string;
  /** offene Aufträge vom Projektleiter / offene Meldungen von der Baustelle */
  openAuftraege?: number;
  openMeldungen?: number;
  /** offene Punkte fürs Angebot (was fehlt noch) */
  openAngebot?: number;
  /** Angebot (nur Entwurfspläne) → laufendes Projekt → fertig */
  status?: ProjectStatus;
  statusAt?: string | null;
}
export type ProjectStatus = 'angebot' | 'abgelehnt' | 'laufend' | 'fertig';

/** Stammdaten: eigenes Betriebsmittel (Symbol aus der Bibliothek oder eigenes Bild) */
export interface Article {
  id: number;
  name: string;
  category: string;
  symbolId: string;
  image: string; // data:image/png;base64,… oder ''
  groupName: string;
  manufacturer: string;
  articleNo: string;
  price: number | null;
  unit: string;
  countDefault: number;
  note: string;
  /** Symbol gedreht: 0, 90, 180 oder 270 Grad im Uhrzeigersinn */
  rotation?: number;
  /** eigene Farben außen (Linien) / innen (Fläche), leer = wie Symbol bzw. Gruppe */
  lineColor?: string;
  fillColor?: string;
  deleted: boolean;
}

export interface TemplateItem { symbolId: string; dx: number; dy: number; rotation: number; scale: number; count: number; circuit: string; height: string; groupName: string }
export interface Template { id: number; name: string; items: TemplateItem[]; createdAt: string; createdByName: string }

export interface Settings {
  companyName?: string;
  companyAddress?: string;
  companyPhone?: string;
  hasLogo?: boolean;
}
