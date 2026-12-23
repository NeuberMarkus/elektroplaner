// Änderungen an der Symbol-Bibliothek speichern (Verwaltung und Symbol-Editor nutzen dieselbe Stelle).
// Administrator: gilt für alle. Andere Benutzer: gilt nur für sie selbst.
import { api } from './api';
import { getLibOwn, getLibStd, registerLibrary, type LibOverride, type LibOverrides, type SymbolPrim } from './symbols';

/** Änderungsliste, die dieser Benutzer bearbeitet (Administrator: Standard, sonst eigene Änderungen) */
export const editableLibrary = (): LibOverrides => getLibOwn() ?? getLibStd();

/** ganze Änderungsliste speichern; sofort lokal übernehmen, danach den Stand vom Server */
export async function saveLibrary(next: LibOverrides): Promise<LibOverrides> {
  const personal = getLibOwn() !== null;
  const apply = (l: LibOverrides) => (personal ? registerLibrary(getLibStd(), l) : registerLibrary(l, null));
  apply(next);
  const r = await api.put(personal ? '/api/library/own' : '/api/library', next);
  apply(r);
  return r;
}

/** ein Symbol ändern (immer auf dem aktuellen Stand aufbauen) */
export function patchSymbol(id: string, fn: (o: LibOverride) => LibOverride | null) {
  const next = { ...editableLibrary() };
  const o = fn({ ...(next[id] || {}) });
  if (o && Object.keys(o).length) next[id] = o; else delete next[id];
  return saveLibrary(next);
}

/** Zeichnung eines Symbols speichern (null = wie im Standard bzw. wie geliefert), auf Wunsch mit eigenen Farben (null = wie im Standard) */
export function saveSymbolDrawing(id: string, prims: SymbolPrim[] | null, colors?: { line: string | null; fill: string | null }) {
  return patchSymbol(id, (o) => {
    if (prims && prims.length) o.prims = prims; else delete o.prims;
    if (colors) for (const k of ['line', 'fill'] as const) { if (colors[k] === null) delete o[k]; else o[k] = colors[k] || 'group'; }
    return o;
  });
}
