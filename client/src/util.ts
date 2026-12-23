import type { DeviceItem, Item, PlanData, Role, TradeGroup, User } from './types';
import { SYMBOL_BASE, SYMBOL_SHIFT, SYMBOL_TURN } from './symbols';

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Inhaber / Admin',
  buero: 'Büro',
  monteur_plus: 'Monteur (Einfügen + Löschen)',
  monteur: 'Monteur (Einfügen)',
};

const PERMS: Record<Role, string[]> = {
  admin: ['users', 'projects', 'edit', 'delete', 'review'],
  buero: ['projects', 'edit', 'delete', 'review'],
  monteur_plus: ['insert', 'delete'],
  monteur: ['insert'],
};

export const can = (u: User | null | undefined, perm: string) => !!u && (PERMS[u.role] || []).includes(perm);

/** Gruppe nach Namen suchen – auch wenn sie inzwischen umbenannt wurde (früherer Name oder Name im Standard) */
export function findGroup(groups: TradeGroup[], name?: string | null): TradeGroup | undefined {
  const n = (name || '').trim().toLowerCase();
  if (!n) return undefined;
  const is = (x?: string) => (x || '').trim().toLowerCase() === n;
  return groups.find((g) => is(g.std?.name || g.name)) || groups.find((g) => is(g.name)) || groups.find((g) => (g.aliases || []).some(is));
}
/** Name, unter dem eine Gruppe gespeichert wird (für alle gleich, auch wenn der Benutzer sie für sich umbenannt hat) */
export const groupKey = (g?: TradeGroup) => g?.std?.name || g?.name || '';

export const ROOM_COLOR = '#7b4fc9';

export const uid = () => 'it_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

function fixItem(it: any): Item {
  const meta = it.meta && typeof it.meta === 'object' ? it.meta : {};
  if (it.kind === 'text') {
    return { rotation: 0, fontSize: 12, color: '#000000', text: '', ...it, meta };
  }
  if (it.kind === 'room') {
    return { x: 0, y: 0, name: 'Raum', color: ROOM_COLOR, ...it, points: Array.isArray(it.points) ? it.points.map(Number) : [], meta };
  }
  if (it.kind === 'image') {
    return { x: 0, y: 0, w: 100, h: 100, rotation: 0, opacity: 1, border: false, ...it, imageId: Number(it.imageId) || 0, meta };
  }
  if (it.kind === 'frame') {
    return { x: 0, y: 0, fach: 1, orient: 'h', groupId: null, ...it, ids: Array.isArray(it.ids) ? it.ids.map(String) : [], meta };
  }
  if (it.kind === 'part') {
    return {
      x: 0, y: 0, part: 'door', rotation: 0, width: 50, depth: 14, flipX: false, flipY: false, steps: 16, stroke: '#222222', label: '',
      ...it, meta,
    };
  }
  if (it.kind === 'shape') {
    return {
      x: 0, y: 0, shape: 'line', closed: false, stroke: '#000000', fill: '', width: 1, dash: false,
      ...it, points: Array.isArray(it.points) ? it.points.map(Number) : [], meta,
    };
  }
  return {
    rotation: 0, scale: 1, count: 1, circuit: '', height: '', note: '', groupId: null, showLabel: true,
    ...it, kind: 'device', meta,
  };
}

/**
 * Symbole werden seit Version 2026-11 mittig auf den Einfügepunkt gezeichnet.
 * Ältere Betriebsmittel (ohne „centered“) einmal so nachrücken, dass sie optisch an ihrer Stelle bleiben.
 * Betriebsmittel in einem Rahmen bleiben auf ihrem Platz – sie sitzen dann sauber mittig im Rahmen.
 */
function recenterOldDevices(items: Item[], symbolScale: number): Item[] {
  if (!items.some((it) => it.kind === 'device' && !it.centered)) return items;
  const inFrame = new Set(items.flatMap((it) => (it.kind === 'frame' ? it.ids : [])));
  return items.map((it) => {
    if (it.kind !== 'device' || it.centered) return it;
    const sh = SYMBOL_SHIFT[it.symbolId];
    if (!sh || inFrame.has(it.id)) return { ...it, centered: true };
    const s = SYMBOL_BASE * (it.scale || 1) * symbolScale;
    const a = ((it.rotation || 0) * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
    return { ...it, x: it.x + (sh.x * co - sh.y * si) * s, y: it.y + (sh.x * si + sh.y * co) * s, centered: true };
  });
}

/**
 * Einige Dosen-Symbole standen auf dem Kopf und werden seit 12/2026 richtig herum gezeichnet.
 * Schon gesetzte (ohne „upright“) einmal um 180° nachdrehen – dann sehen sie im Plan genauso aus wie vorher.
 */
function turnOldDevices(items: Item[]): Item[] {
  if (!items.some((it) => it.kind === 'device' && !it.upright)) return items;
  return items.map((it) => (it.kind !== 'device' || it.upright ? it
    : { ...it, rotation: SYMBOL_TURN.has(it.symbolId) ? ((it.rotation || 0) + 180) % 360 : it.rotation, upright: true }));
}

/** neue Betriebsmittel kennzeichnen (sind schon mittig und richtig herum gezeichnet) */
export function markCentered(items: Item[]): Item[] {
  if (!items.some((it) => it.kind === 'device' && !(it.centered && it.upright))) return items;
  return items.map((it) => (it.kind === 'device' && !(it.centered && it.upright) ? { ...it, centered: true, upright: true } : it));
}

export function normalizePlanData(raw: any): PlanData {
  const d = raw && typeof raw === 'object' ? raw : {};
  const L = (k: string, locked = false) => ({
    visible: d.layers?.[k]?.visible ?? true,
    locked: d.layers?.[k]?.locked ?? locked,
  });
  const items: Item[] = Array.isArray(d.items) ? d.items.map(fixItem) : [];
  return {
    v: 1,
    items: recenterOldDevices(turnOldDevices(items), Number(d.meta?.symbolScale) || 1),
    layers: { background: L('background', true), images: L('images'), rooms: L('rooms'), bau: L('bau'), devices: L('devices'), texts: L('texts'), lines: L('lines') },
    meta: {
      massstab: d.meta?.massstab ?? '',
      index: d.meta?.index ?? '',
      symbolScale: d.meta?.symbolScale ?? 1,
      showLabels: d.meta?.showLabels ?? true,
      pdfLayers: d.meta?.pdfLayers && typeof d.meta.pdfLayers === 'object' ? d.meta.pdfLayers : {},
      scaleInit: !!d.meta?.scaleInit,
      unit: ['m', 'cm', 'mm'].includes(d.meta?.unit) ? d.meta.unit : 'm',
      styleLayers: Array.isArray(d.meta?.styleLayers)
        ? d.meta.styleLayers.filter((l: any) => l && Array.isArray(l.keys)).map((l: any) => ({
          id: String(l.id || Math.random().toString(36).slice(2)), name: String(l.name || 'Ebene'),
          keys: l.keys.map(String), visible: l.visible !== false,
          except: Array.isArray(l.except) ? l.except.filter((p: any) => Array.isArray(p) && p.length >= 6).map((p: any[]) => p.map(Number)) : [],
        }))
        : [],
    },
  };
}

export const fmtDate = (s?: string | null) =>
  s ? new Date(s).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '';

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

export const deviceLabel = (it: DeviceItem) => [it.circuit, it.height].map((s) => (s || '').trim()).filter(Boolean).join(' / ');

export const safeFileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim();

/** Elemente, die tatsächlich zählen (vom Monteur gelöschte, noch nicht geprüfte zählen nicht mehr mit) */
export const isActive = (it: Item) => it.meta?.review !== 'deleted';

export function hexToRgb01(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0x333333;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
