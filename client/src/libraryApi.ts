// Änderungen an der Symbol-Bibliothek speichern (Verwaltung und Symbol-Editor nutzen dieselbe Stelle)
import { api } from './api';
import { getLibOverrides, registerLibrary, type LibOverride, type LibOverrides, type SymbolPrim } from './symbols';

/** ganze Änderungsliste speichern; sofort lokal übernehmen, danach den Stand vom Server */
export async function saveLibrary(next: LibOverrides): Promise<LibOverrides> {
  registerLibrary(next);
  const r = await api.put('/api/library', next);
  registerLibrary(r);
  return r;
}

/** ein Symbol ändern (immer auf dem aktuellen Stand aufbauen) */
export function patchSymbol(id: string, fn: (o: LibOverride) => LibOverride | null) {
  const next = { ...getLibOverrides() };
  const o = fn({ ...(next[id] || {}) });
  if (o && Object.keys(o).length) next[id] = o; else delete next[id];
  return saveLibrary(next);
}

/** Zeichnung eines Symbols speichern (null = wie geliefert) */
export function saveSymbolDrawing(id: string, prims: SymbolPrim[] | null) {
  return patchSymbol(id, (o) => {
    if (prims && prims.length) o.prims = prims; else delete o.prims;
    return o;
  });
}
