// Bauteile: Türen, Fenster, Öffnungen, Treppen – als Linien/Flächen in lokalen Koordinaten.
// Dieselbe Geometrie wird im Editor (Konva) und im PDF-Export gezeichnet.
//
// Lokales System eines Bauteils: Mittelpunkt = (0,0), x entlang der Wand, y quer zur Wand (nach unten positiv).
// Tür/Fenster/Öffnung: Breite w entlang x, Wandstärke d quer (y von -d/2 bis d/2). Die Tür schlägt nach -y auf.
// Treppe: Laufbreite w entlang x, Lauflänge d entlang y; „hinauf“ zeigt nach -y.
// Wendeltreppe: Durchmesser w.
import type { Item, PartItem, PartType } from '../types';

export const isPart = (it: Item): it is PartItem => it.kind === 'part';

export const PART_LABELS: Record<PartType, string> = {
  door: 'Tür', door2: 'Tür 2-flügelig', slide: 'Schiebetür', opening: 'Öffnung / Durchgang',
  window: 'Fenster', stair: 'Treppe', spiral: 'Wendeltreppe',
};
export const PART_SHORT: Record<PartType, string> = {
  door: 'Tür', door2: 'Doppeltür', slide: 'Schiebetür', opening: 'Öffnung',
  window: 'Fenster', stair: 'Treppe', spiral: 'Wendeltr.',
};
export const PART_ICONS: Record<PartType, string> = {
  door: '🚪', door2: '⛩', slide: '⇆', opening: '▭', window: '⊟', stair: '☰', spiral: '◎',
};
export const PART_ORDER: PartType[] = ['door', 'door2', 'slide', 'opening', 'window', 'stair', 'spiral'];

/** sitzt in der Wand (wird an Wände angelegt) */
export const isWallPart = (p: PartType) => p !== 'stair' && p !== 'spiral';

/** übliche Breiten in cm (Rohbau-Richtmaße) */
export const PART_WIDTHS_CM: Record<PartType, number[]> = {
  door: [63.5, 76, 88.5, 101, 113.5, 126],
  door2: [126, 151, 176, 201],
  slide: [88.5, 101, 126, 151, 201, 251],
  opening: [76, 88.5, 101, 126, 151, 201],
  window: [51, 63.5, 76, 88.5, 101, 113.5, 126, 151, 176, 201, 251],
  stair: [80, 90, 100, 110, 120],
  spiral: [120, 140, 160, 180, 200],
};
export const PART_DEFAULT_CM: Record<PartType, number> = {
  door: 88.5, door2: 151, slide: 101, opening: 101, window: 101, stair: 100, spiral: 160,
};
/** Lauflänge einer geraden Treppe (Vorgabe) in cm */
export const STAIR_LEN_CM = 400;
export const STAIR_STEPS = 16;

/** Linienstärken in pt */
const W_THIN = 0.35, W_MID = 0.6, W_LEAF = 1.1;

export interface Prim {
  pts: number[];
  closed?: boolean;
  /** Füllung: weiß (deckt die Wand ab) */
  white?: boolean;
  /** Linienstärke; 0 = keine Linie */
  w: number;
  dash?: boolean;
}

/** Bogen als Linienzug: Mittelpunkt, Radius, Winkel in Grad (y nach unten) */
function arc(cx: number, cy: number, r: number, a0: number, a1: number, n = 24): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    out.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return out;
}
const rect = (x1: number, y1: number, x2: number, y2: number) => [x1, y1, x2, y1, x2, y2, x1, y2];

/** Zeichnung eines Bauteils (lokale Koordinaten, Spiegelung bereits eingerechnet) */
export function partGeometry(p: Pick<PartItem, 'part' | 'width' | 'depth' | 'flipX' | 'flipY' | 'steps'>): Prim[] {
  const w = Math.max(1, p.width), d = Math.max(0.5, p.depth);
  const hw = w / 2, hd = d / 2;
  const out: Prim[] = [];
  const cut = () => out.push({ pts: rect(-hw, -hd, hw, hd), closed: true, white: true, w: 0 });
  const jambs = () => {
    out.push({ pts: [-hw, -hd, -hw, hd], w: W_MID });
    out.push({ pts: [hw, -hd, hw, hd], w: W_MID });
  };
  switch (p.part) {
    case 'door': {
      cut(); jambs();
      // Band links, Flügel steht offen nach -y, Bogen von der Schließkante
      out.push({ pts: [-hw, -hd, -hw, -hd - w], w: W_LEAF });
      out.push({ pts: arc(-hw, -hd, w, 0, -90), w: W_THIN });
      break;
    }
    case 'door2': {
      cut(); jambs();
      out.push({ pts: [-hw, -hd, -hw, -hd - hw], w: W_LEAF });
      out.push({ pts: arc(-hw, -hd, hw, 0, -90, 16), w: W_THIN });
      out.push({ pts: [hw, -hd, hw, -hd - hw], w: W_LEAF });
      out.push({ pts: arc(hw, -hd, hw, 180, 270, 16), w: W_THIN });
      break;
    }
    case 'slide': {
      cut(); jambs();
      const t = Math.min(hd * 0.45, w * 0.04);
      out.push({ pts: rect(-hw, -t, w * 0.06, 0), closed: true, w: W_MID });
      out.push({ pts: rect(-w * 0.06, 0, hw, t), closed: true, w: W_MID });
      // Pfeile (Schieberichtung)
      const ay = -hd - Math.max(t * 2, w * 0.06), al = w * 0.25, ah = w * 0.05;
      out.push({ pts: [-al, ay, al, ay], w: W_THIN });
      out.push({ pts: [al - ah, ay - ah, al, ay, al - ah, ay + ah], w: W_THIN });
      out.push({ pts: [-al + ah, ay - ah, -al, ay, -al + ah, ay + ah], w: W_THIN });
      break;
    }
    case 'opening': {
      cut(); jambs();
      // Sturz: gestrichelte Linien an beiden Wandseiten
      out.push({ pts: [-hw, -hd, hw, -hd], w: W_THIN, dash: true });
      out.push({ pts: [-hw, hd, hw, hd], w: W_THIN, dash: true });
      break;
    }
    case 'window': {
      cut();
      out.push({ pts: rect(-hw, -hd, hw, hd), closed: true, w: W_MID });
      const g = Math.max(d * 0.08, 0.4);
      out.push({ pts: [-hw, -g, hw, -g], w: W_THIN });
      out.push({ pts: [-hw, g, hw, g], w: W_THIN });
      // Fensterbank innen (Seite -y)
      out.push({ pts: [-hw - d * 0.15, -hd - d * 0.2, hw + d * 0.15, -hd - d * 0.2], w: W_THIN });
      break;
    }
    case 'stair': {
      const L = d, hl = L / 2;
      const n = Math.max(2, Math.round(p.steps || STAIR_STEPS));
      out.push({ pts: rect(-hw, -hl, hw, hl), closed: true, white: true, w: W_MID });
      for (let i = 1; i < n; i++) { const y = -hl + (L * i) / n; out.push({ pts: [-hw, y, hw, y], w: W_THIN }); }
      // Lauflinie mit Punkt am Antritt und Pfeil oben
      const st = L / n;
      const y0 = hl - st / 2, y1 = -hl + st * 0.2;
      out.push({ pts: [0, y0, 0, y1], w: W_THIN });
      out.push({ pts: arc(0, y0, Math.min(st * 0.25, hw * 0.15), 0, 360, 16), closed: true, w: W_THIN });
      const ah = Math.min(hw * 0.25, st * 0.8);
      out.push({ pts: [-ah * 0.6, y1 + ah, 0, y1, ah * 0.6, y1 + ah], w: W_THIN });
      break;
    }
    case 'spiral': {
      const R = hw, r = Math.max(R * 0.12, 1);
      const n = Math.max(4, Math.round(p.steps || 14));
      out.push({ pts: arc(0, 0, R, 0, 360, 48), closed: true, white: true, w: W_MID });
      out.push({ pts: arc(0, 0, r, 0, 360, 16), closed: true, w: W_THIN });
      // Stufen über 330°
      const span = 330, a0 = -90;
      for (let i = 0; i <= n; i++) {
        const a = ((a0 + (span * i) / n) * Math.PI) / 180;
        out.push({ pts: [r * Math.cos(a), r * Math.sin(a), R * Math.cos(a), R * Math.sin(a)], w: W_THIN });
      }
      // Lauflinie
      const rl = R * 0.62;
      const half = (span / n) * 0.5;
      out.push({ pts: arc(0, 0, rl, a0 + half, a0 + span - half, 40), w: W_THIN });
      const ae = ((a0 + span - half) * Math.PI) / 180;
      const ex = rl * Math.cos(ae), ey = rl * Math.sin(ae);
      // Pfeil in Laufrichtung (Tangente)
      const tx = -Math.sin(ae), ty = Math.cos(ae), nx = Math.cos(ae), ny = Math.sin(ae), ah = R * 0.12;
      out.push({ pts: [ex - tx * ah + nx * ah * 0.6, ey - ty * ah + ny * ah * 0.6, ex, ey, ex - tx * ah - nx * ah * 0.6, ey - ty * ah - ny * ah * 0.6], w: W_THIN });
      break;
    }
  }
  const sx = p.flipX ? -1 : 1, sy = p.flipY ? -1 : 1;
  if (sx === 1 && sy === 1) return out;
  return out.map((pr) => ({ ...pr, pts: pr.pts.map((v, i) => v * (i % 2 ? sy : sx)) }));
}

/** Umriss für Auswahl/Treffer (lokal): Rechteck um alle Linien */
export function partBounds(p: Pick<PartItem, 'part' | 'width' | 'depth' | 'flipX' | 'flipY' | 'steps'>) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const pr of partGeometry(p)) for (let i = 0; i < pr.pts.length; i += 2) {
    x1 = Math.min(x1, pr.pts[i]); x2 = Math.max(x2, pr.pts[i]);
    y1 = Math.min(y1, pr.pts[i + 1]); y2 = Math.max(y2, pr.pts[i + 1]);
  }
  return { x1, y1, x2, y2 };
}

/** Position der Beschriftung (lokal, vor Drehung): unter dem Bauteil auf der Seite +y */
export function partLabelPos(p: PartItem) {
  const b = partBounds(p);
  return { x: 0, y: p.flipY ? b.y1 : b.y2 };
}
