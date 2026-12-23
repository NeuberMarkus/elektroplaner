import React, { useMemo, useState } from 'react';
import { api } from '../api';
import type { Article, Template, TradeGroup } from '../types';
import { CATEGORIES, LIBRARY_SYMBOLS, LIB_ORIGINAL, baseSymbol, folderShown, folderStored, getLibOverrides, getLibOwn, getLibStd, getSymbol, isOwnChanged, isStammCategory, originalPrims, type LibOverride, type LibOverrides, type SymbolDef } from '../symbols';
import { editableLibrary, saveLibrary, saveSymbolDrawing } from '../libraryApi';
import SymbolEditor from '../components/SymbolEditor';
import SymbolPreview from '../components/SymbolPreview';
import ColorFields from '../components/ColorFields';
import { canFill } from '../symbolFill';
import { articlesToCsv, csvToArticles, decodeCsv, type ParsedArticles } from '../csv';
import { downloadBlob, findGroup, groupKey } from '../util';
import { rotatePrims, samePrims } from '../symbolEdit';

const EMPTY: Omit<Article, 'id' | 'deleted'> = {
  name: '', category: '', symbolId: '', image: '', groupName: '', manufacturer: '', articleNo: '', price: null, unit: 'Stk', countDefault: 1, note: '', rotation: 0, lineColor: '', fillColor: '',
};
const fmtEuro = (p: number | null) => (p == null ? '' : p.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' }));

/** Bild (PNG/JPG/SVG) → kleines PNG (max. 160 px) als data-URL */
async function imageToPng(f: File): Promise<string> {
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w0 = img.naturalWidth || 160, h0 = img.naturalHeight || 160;
    const k = Math.min(1, 160 / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } finally { URL.revokeObjectURL(url); }
}

/** PNG (data-URL) um 90° drehen */
async function rotatePng(src: string, step: 90 | -90): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalHeight; c.height = img.naturalWidth;
  const g = c.getContext('2d')!;
  g.translate(c.width / 2, c.height / 2);
  g.rotate((step * Math.PI) / 180);
  g.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return c.toDataURL('image/png');
}

export default function MasterData({ articles: stored, templates, groups, reload, isAdmin = false }: {
  articles: Article[]; templates: Template[]; groups: TradeGroup[]; reload: () => void; /** darf mitgelieferte Symbole löschen */ isAdmin?: boolean;
}) {
  // Ordner so anzeigen, wie sie bei diesem Benutzer heißen (gespeichert wird immer der Name im Standard)
  const articles = stored.map((a) => ({ ...a, category: folderShown(a.category) }));
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<(Omit<Article, 'id' | 'deleted'> & { id?: number }) | null>(null);
  const [imp, setImp] = useState<{ parsed: ParsedArticles; dry: any; fileName: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // Symbol-Editor: welches Symbol (Bibliothek „sd1“ … oder eigenes „art_12“)
  const [drawId, setDrawId] = useState<string | null>(null);
  const needle = q.trim().toLowerCase();
  const list = articles.filter((a) => !a.deleted && (!needle || `${a.name} ${a.category} ${a.manufacturer} ${a.articleNo}`.toLowerCase().includes(needle)));
  const cats = Array.from(new Set(articles.map((a) => a.category).filter(Boolean))).sort();
  // vorhandene Ordner der Symbol-Bibliothek (dorthin lassen sich eigene Betriebsmittel einsortieren)
  const ov = getLibOverrides();
  const libFolders = Array.from(new Set(LIBRARY_SYMBOLS.filter((s) => !ov[s.id]?.deleted).map((s) => s.category)));
  const isLibFolder = (c: string) => libFolders.some((f) => f.toLowerCase() === c.trim().toLowerCase());
  const ownFolders = cats.filter((c) => !isLibFolder(c));
  /** eigenes Betriebsmittel in einen Ordner verschieben ('' = Stammdaten · Allgemein) */
  const moveArticle = async (id: number, folder: string) => {
    const a = articles.find((x) => x.id === id);
    if (!a || a.category === folder) return;
    try { await api.put(`/api/articles/${id}`, { category: folderStored(folder) }); reload(); } catch (e: any) { alert(e.message); }
  };
  const [dragArt, setDragArt] = useState<number | null>(null);

  const save = async () => {
    if (!edit) return;
    setBusy(true);
    try {
      const body = { ...edit, category: folderStored(edit.category) };
      if (edit.id) await api.put(`/api/articles/${edit.id}`, body); else await api.post('/api/articles', body);
      setEdit(null);
      reload();
    } catch (e: any) { alert(e.message); } finally { setBusy(false); }
  };
  /** direkt in der Liste um 90° drehen (eigenes Bild: das Bild selbst) */
  const turnArticle = async (a: Article) => {
    try {
      await api.put(`/api/articles/${a.id}`, a.image ? { image: await rotatePng(a.image, 90) } : { rotation: ((a.rotation || 0) + 90) % 360 });
      reload();
    } catch (e: any) { alert(e.message); }
  };
  const del = async (a: Article) => {
    if (!confirm(`„${a.name}“ aus den Stammdaten entfernen?\nBereits gesetzte Symbole bleiben in den Plänen erhalten und werden weiter gezählt.`)) return;
    try { await api.del(`/api/articles/${a.id}`); reload(); } catch (e: any) { alert(e.message); }
  };
  const exportCsv = () => downloadBlob(new Blob([articlesToCsv(stored)], { type: 'text/csv;charset=utf-8' }), `Stammdaten Betriebsmittel ${new Date().toLocaleDateString('de-DE')}.csv`);
  const pickCsv = async (f: File) => {
    const parsed = csvToArticles(decodeCsv(await f.arrayBuffer()));
    if (!parsed.rows.length) { alert(parsed.warnings.join('\n') || 'Keine Daten gefunden.'); return; }
    try {
      const dry = await api.post('/api/articles/import', { rows: parsed.rows, dryRun: true });
      setImp({ parsed, dry, fileName: f.name });
    } catch (e: any) { alert(e.message); }
  };
  const runImport = async () => {
    if (!imp) return;
    setBusy(true);
    try {
      const r = await api.post('/api/articles/import', { rows: imp.parsed.rows });
      setImp(null);
      reload();
      alert(`Import fertig: ${r.created} neu, ${r.updated} geändert, ${r.unchanged} unverändert${r.errors.length ? `, ${r.errors.length} Fehler` : ''}.`);
    } catch (e: any) { alert(e.message); } finally { setBusy(false); }
  };
  const vorlage = () => downloadBlob(new Blob([articlesToCsv([{ ...EMPTY, id: '' as any, deleted: false, name: 'Steckdose 2-fach Gira E2 reinweiß', category: 'Schalterprogramm', symbolId: 'nb_schuko2', groupName: 'Elektro', manufacturer: 'Gira', articleNo: '078103', price: 12.5, countDefault: 2 }])],
    { type: 'text/csv;charset=utf-8' }), 'Stammdaten Muster.csv');

  return (
    <section className="card master">
      <h3>Stammdaten – eigene Betriebsmittel</h3>
      <p className="hint">Gelten für alle Baustellen und werden mit Hersteller, Artikelnummer und Preis gezählt (Zählung, Excel, Stückliste im PDF).
        Im Plan erscheinen sie links unter „Stammdaten“ – oder in einem <b>vorhandenen Ordner</b> der Symbol-Bibliothek: dazu rechts in der Spalte
        „Ordner“ einen Ordner wählen oder die Zeile mit <b>⠿</b> unten auf einen Ordner der Symbol-Bibliothek ziehen.</p>
      <div className="row wrap">
        <button className="primary" onClick={() => setEdit({ ...EMPTY, groupName: groupKey(groups[0]) })}>+ Neues Betriebsmittel</button>
        <button onClick={exportCsv} disabled={!list.length}>CSV exportieren</button>
        <label className="button">CSV importieren …
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pickCsv(f); }} />
        </label>
        <button className="ghost" onClick={vorlage} title="Leere CSV mit allen Spalten und einer Beispielzeile">Muster-CSV</button>
        <div className="spacer" />
        <input className="search" placeholder="Suchen …" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <table className="table master-table">
        <thead><tr><th></th><th>Name</th><th>Ordner</th><th>Gruppe</th><th>Hersteller</th><th>Art.-Nr.</th><th className="num">Preis</th><th></th></tr></thead>
        <tbody>
          {list.map((a) => (
            <tr key={a.id} className={dragArt === a.id ? 'dragging' : ''}>
              <td className="nowrap">
                <span className="drag-handle" draggable title="Ziehen: auf einen Ordner der Symbol-Bibliothek (unten) fallen lassen"
                  onDragStart={(e) => { e.dataTransfer.setData('text/x-article', String(a.id)); e.dataTransfer.effectAllowed = 'move'; setDragArt(a.id); }}
                  onDragEnd={() => setDragArt(null)}>⠿</span>
                <SymbolPreview sym={getSymbol(`art_${a.id}`)} color={findGroup(groups, a.groupName)?.color || '#222'} fill={findGroup(groups, a.groupName)?.fill} size={28} />
              </td>
              <td>{a.name}{a.countDefault > 1 && <small className="muted"> ({a.countDefault}-fach)</small>}</td>
              <td>
                <select className="folder-select" value={a.category} onChange={(e) => moveArticle(a.id, e.target.value)} title="In welchem Ordner das Betriebsmittel im Plan links erscheint">
                  {!a.category && <option value="">Stammdaten · Allgemein</option>}
                  {a.category && !isLibFolder(a.category) && !ownFolders.includes(a.category) && <option value={a.category}>{a.category}</option>}
                  <optgroup label="Eigene Ordner (Stammdaten)">
                    {ownFolders.map((c) => <option key={c} value={c}>Stammdaten · {c}</option>)}
                    {a.category && <option value="">Stammdaten · Allgemein</option>}
                  </optgroup>
                  <optgroup label="Ordner der Symbol-Bibliothek">
                    {libFolders.map((c) => <option key={c} value={isLibFolder(a.category) && a.category.toLowerCase() === c.toLowerCase() ? a.category : c}>📁 {c}</option>)}
                  </optgroup>
                </select>
              </td>
              <td>{findGroup(groups, a.groupName)?.name || a.groupName}</td>
              <td>{a.manufacturer}</td>
              <td>{a.articleNo}</td>
              <td className="num">{fmtEuro(a.price)}{a.price != null && a.unit !== 'Stk' ? ` / ${a.unit}` : ''}</td>
              <td className="nowrap">
                <button className="small" onClick={() => turnArticle(a)} title="Symbol um 90° im Uhrzeigersinn drehen (gilt auch in allen Plänen)">⟳</button>
                <button className="small" onClick={() => setEdit({ ...a })}>Bearbeiten</button>
                <button className="small danger" onClick={() => del(a)}>Löschen</button>
              </td>
            </tr>
          ))}
          {!list.length && <tr><td colSpan={8} className="muted">{articles.some((a) => !a.deleted) ? 'Nichts gefunden.' : 'Noch keine Stammdaten. Neu anlegen oder eine CSV-Datei importieren.'}</td></tr>}
        </tbody>
      </table>

      <LibraryManager groups={groups} reload={reload} onDraw={setDrawId} isAdmin={isAdmin}
        articles={articles.filter((a) => !a.deleted)} dragArt={dragArt} onDropArticle={(id, folder) => { setDragArt(null); moveArticle(id, folder); }}
        onEditArticle={(a) => setEdit({ ...a })}
        onCopy={(sym, o) => setEdit({ ...EMPTY, name: o.name || sym.name, symbolId: sym.id, groupName: o.group || sym.defaultGroup || '', countDefault: o.count || sym.defaultCount || 1, category: o.category || '' })} />

      <h3 className="mt">Vorlagen (Kombinationen)</h3>
      <p className="hint">Anlegen im Plan: mehrere Symbole auswählen → rechts „Als Vorlage speichern“. Einsetzen: im Plan links unter „Vorlagen“.</p>
      <table className="table">
        <tbody>
          {templates.map((t) => (
            <tr key={t.id}>
              <td>{t.name}</td>
              <td className="muted">{t.items.length} Symbole: {summarize(t)}</td>
              <td className="nowrap">
                <button className="small" onClick={async () => { const n = prompt('Neuer Name der Vorlage:', t.name); if (n?.trim()) { try { await api.put(`/api/templates/${t.id}`, { name: n.trim() }); reload(); } catch (e: any) { alert(e.message); } } }}>Umbenennen</button>
                <button className="small danger" onClick={async () => { if (confirm(`Vorlage „${t.name}“ löschen?`)) { try { await api.del(`/api/templates/${t.id}`); reload(); } catch (e: any) { alert(e.message); } } }}>Löschen</button>
              </td>
            </tr>
          ))}
          {!templates.length && <tr><td className="muted">Noch keine Vorlagen.</td></tr>}
        </tbody>
      </table>

      {edit && (
        <div className="modal-back" onClick={() => setEdit(null)}>
          <div className="modal wide" onClick={(e) => e.stopPropagation()}>
            <h3>{edit.id ? 'Betriebsmittel bearbeiten' : 'Neues Betriebsmittel (Stammdaten)'}</h3>
            <ArticleForm a={edit} setA={setEdit} groups={groups} cats={[...ownFolders, ...libFolders]} />
            <div className="modal-buttons">
              <button onClick={() => setEdit(null)}>Abbrechen</button>
              <button className="primary" disabled={busy || !edit.name.trim()} onClick={save}>Speichern</button>
            </div>
          </div>
        </div>
      )}

      {drawId && (
        <SymbolEditor symbolId={drawId} onClose={() => setDrawId(null)} onSaved={reload}
          color={findGroup(groups, getSymbol(drawId).defaultGroup)?.color || '#1e63c8'} fill={findGroup(groups, getSymbol(drawId).defaultGroup)?.fill} />
      )}

      {imp && (
        <div className="modal-back" onClick={() => setImp(null)}>
          <div className="modal wide" onClick={(e) => e.stopPropagation()}>
            <h3>CSV importieren – Vorschau</h3>
            <p><b>{imp.fileName}</b>: {imp.parsed.rows.length} Zeilen gelesen.</p>
            <ul>
              <li><b>{imp.dry.created}</b> werden neu angelegt</li>
              <li><b>{imp.dry.updated}</b> werden geändert (gleiche ID, Artikelnummer oder Name + Kategorie)</li>
              <li><b>{imp.dry.unchanged}</b> sind unverändert</li>
            </ul>
            {imp.parsed.unknownColumns.length > 0 && <p className="hint">Nicht verwendete Spalten: {imp.parsed.unknownColumns.join(', ')}</p>}
            {[...imp.parsed.warnings, ...imp.dry.errors].length > 0 && (
              <div className="import-warn">{[...imp.parsed.warnings, ...imp.dry.errors].slice(0, 30).map((w, i) => <div key={i}>⚠ {w}</div>)}</div>
            )}
            <table className="table small-table">
              <thead><tr><th>Name</th><th>Kategorie</th><th>Hersteller</th><th>Art.-Nr.</th><th className="num">Preis</th></tr></thead>
              <tbody>
                {imp.parsed.rows.slice(0, 8).map((r, i) => (
                  <tr key={i}><td>{r.name}</td><td>{r.category}</td><td>{r.manufacturer}</td><td>{r.articleNo}</td><td className="num">{r.price}</td></tr>
                ))}
              </tbody>
            </table>
            {imp.parsed.rows.length > 8 && <p className="hint">… und {imp.parsed.rows.length - 8} weitere</p>}
            <div className="modal-buttons">
              <button onClick={() => setImp(null)}>Abbrechen</button>
              <button className="primary" disabled={busy || imp.dry.created + imp.dry.updated === 0} onClick={runImport}>Übernehmen</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// ====================================================================== Symbol-Bibliothek verwalten
/** Mitgelieferte Symbole ausblenden („wegstreichen“), umbenennen, in andere Ordner/Gruppen schieben */
function LibraryManager({ groups, reload, onCopy, onDraw, isAdmin, articles, dragArt, onDropArticle, onEditArticle }: {
  groups: TradeGroup[]; reload: () => void; onCopy: (s: SymbolDef, o: LibOverride) => void; onDraw: (id: string) => void; isAdmin: boolean;
  /** eigene Betriebsmittel (Stammdaten) – können in Ordner der Bibliothek einsortiert werden */
  articles: Article[]; dragArt: number | null; onDropArticle: (id: number, folder: string) => void; onEditArticle: (a: Article) => void;
}) {
  const [dropCat, setDropCat] = useState('');
  const ownIn = (c: string) => articles.filter((a) => a.category.trim().toLowerCase() === c.toLowerCase());
  const isArtDrag = (e: React.DragEvent) => Array.from(e.dataTransfer?.types || []).includes('text/x-article');
  const dropProps = (c: string) => ({
    onDragEnter: (e: React.DragEvent) => { if (isArtDrag(e)) { e.preventDefault(); setDropCat(c); } },
    onDragOver: (e: React.DragEvent) => { if (isArtDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDropCat(c); } },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropCat((x) => (x === c ? '' : x)); },
    onDrop: (e: React.DragEvent) => {
      const id = Number(e.dataTransfer.getData('text/x-article'));
      setDropCat('');
      if (id) { e.preventDefault(); onDropArticle(id, c); }
    },
  });
  // immer der aktuelle Stand (auch nach Änderungen im Symbol-Editor)
  const [, setTick] = useState(0);
  const ov = getLibOverrides();
  // Administrator: ändert für alle, ohne Kennzeichnung. Andere Benutzer: nur für sich, Geändertes ist markiert.
  const personal = getLibOwn() !== null;
  const layer = editableLibrary();
  const [q, setQ] = useState('');
  const [onlyHidden, setOnlyHidden] = useState(false);
  /** Papierkorb: gelöschte Symbole anzeigen (nur Administrator) */
  const [showDeleted, setShowDeleted] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState('');
  const eff = (s: SymbolDef) => {
    const o = ov[s.id] || {};
    return { name: o.name || s.name, category: o.category || s.category, group: o.group || s.defaultGroup || '', count: o.count || s.defaultCount || 1, hidden: !!o.hidden };
  };
  const save = async (next: LibOverrides) => {
    setMsg('Speichert …');
    const p = saveLibrary(next);
    setTick((t) => t + 1);
    try { await p; setMsg('✓ Gespeichert'); reload(); } catch (e: any) { setMsg('⚠ ' + e.message); }
    setTick((t) => t + 1);
  };
  /** Änderung an einem oder mehreren Symbolen; Werte gleich dem Standard (Administrator: wie geliefert) werden entfernt */
  const patch = (ids: string[], p: LibOverride) => {
    const next = { ...layer };
    for (const id of ids) {
      const lib = LIB_ORIGINAL.find((s) => s.id === id);
      if (!lib) continue;
      const orig = baseSymbol(lib);
      const o: LibOverride = { ...(next[id] || {}), ...p };
      if (!!o.hidden === (personal && !!getLibStd()[id]?.hidden)) delete o.hidden;
      if (!o.deleted) delete o.deleted;
      if (!o.name || o.name === orig.name) delete o.name;
      if (!o.category || o.category === orig.category) delete o.category;
      if (!o.group || o.group === orig.defaultGroup) delete o.group;
      if (!o.count || o.count === (orig.defaultCount || 1)) delete o.count;
      if (Object.keys(o).length) next[id] = o; else delete next[id];
    }
    save(next);
  };
  const s = q.trim().toLowerCase();
  const isDel = (id: string) => !!ov[id]?.deleted;
  const rows = LIB_ORIGINAL.map((x) => ({ sym: x, e: eff(x) }))
    .filter(({ sym }) => (showDeleted ? isDel(sym.id) : !isDel(sym.id)))
    .filter(({ sym, e }) => (showDeleted || !onlyHidden || e.hidden) && (!s || `${e.name} ${e.category} ${sym.name} ${e.group}`.toLowerCase().includes(s)));
  const cats = Array.from(new Set(rows.map((r) => r.e.category)));
  const allCats = Array.from(new Set(LIB_ORIGINAL.filter((x) => !isDel(x.id)).map((x) => eff(x).category))).sort((a, b) => a.localeCompare(b, 'de'));
  const hiddenCount = LIB_ORIGINAL.filter((x) => ov[x.id]?.hidden && !isDel(x.id)).length;
  const deletedCount = LIB_ORIGINAL.filter((x) => isDel(x.id)).length;
  const changed = Object.keys(layer).filter((id) => !isDel(id)).length;
  /** Löschen (nur Administrator): Symbol verschwindet aus der Auswahl und aus dieser Liste; gesetzte Symbole bleiben in den Plänen */
  const remove = (ids: string[], what: string) => {
    if (!confirm(`${what} löschen?\n\nDas Symbol verschwindet aus der Auswahl im Plan und aus dieser Liste.\nBereits gesetzte Betriebsmittel bleiben in den Plänen und werden weiter gezählt.\nWiederherstellen geht über „🗑 Gelöschte“.`)) return;
    patch(ids, { deleted: true });
  };
  const restore = (ids: string[]) => patch(ids, { deleted: false });
  /** mitgeliefertes Symbol um 90° drehen (als geänderte Zeichnung; nach 4× wieder „wie geliefert“) */
  const turnLib = async (id: string) => {
    const next = rotatePrims(getSymbol(id).prims, 90);
    setMsg('Speichert …');
    try { await saveSymbolDrawing(id, samePrims(next, originalPrims(id)) ? null : next); setMsg('✓ Gespeichert'); setTick((t) => t + 1); reload(); }
    catch (e: any) { setMsg('⚠ ' + e.message); }
  };
  const colorOf = (g: string) => findGroup(groups, g)?.color || '#222';
  const fillOfG = (g: string) => findGroup(groups, g)?.fill;
  const toggle = (c: string) => { const n = new Set(open); n.has(c) ? n.delete(c) : n.add(c); setOpen(n); };

  return (
    <>
      <h3 className="mt">Symbol-Bibliothek (mitgelieferte Betriebsmittel)</h3>
      <p className="hint">
        Hier legst du fest, welche Symbole links im Plan zur Auswahl stehen. <b>Haken weg</b> = ausblenden („wegstreichen“) – bereits gesetzte
        Symbole bleiben in den Plänen und werden weiter gezählt. Name, <b>Ordner</b> (Kategorie in der Liste links), <b>Gruppe</b> (Farbe/Gewerk)
        und Stück je Symbol lassen sich ändern. Mit <b>🎨 ✎</b> bekommt ein einzelnes Symbol <b>eigene Farben</b> (z. B. innen gelb, außen rot)
        oder eine geänderte Zeichnung. <b>Neue Betriebsmittel</b> legst du oben unter „+ Neues Betriebsmittel“ an –
        oder hier mit „Kopie“ ein vorhandenes Symbol als Vorlage nehmen.
      </p>
      {personal
        ? <p className="hint own-hint">Deine Änderungen hier gelten <b>nur für dich</b> und sind orange markiert. Mit <b>↺</b> gilt wieder der Standard. Für alle ändert der Administrator.</p>
        : <p className="hint">Als Administrator änderst du den <b>Standard für alle Benutzer</b>.</p>}
      <div className="row wrap">
        <input className="search" placeholder="Symbol suchen …" value={q} onChange={(e) => setQ(e.target.value)} />
        {!showDeleted && <label className="check small"><input type="checkbox" checked={onlyHidden} onChange={(e) => setOnlyHidden(e.target.checked)} /> nur ausgeblendete ({hiddenCount})</label>}
        {isAdmin && (deletedCount > 0 || showDeleted) && (
          <button className={`small ${showDeleted ? 'on' : ''}`} onClick={() => setShowDeleted(!showDeleted)} title="Gelöschte Symbole anzeigen und wiederherstellen">
            {showDeleted ? '← zurück zur Bibliothek' : `🗑 Gelöschte (${deletedCount})`}
          </button>
        )}
        <div className="spacer" />
        <span className="muted">{msg}</span>
        {personal && changed > 0 && <button className="small" onClick={() => {
          if (confirm(`Deine ${changed} Änderungen an Symbolen verwerfen? Danach gilt wieder der Standard vom Administrator.`)) save({});
        }}>↺ Meine Änderungen verwerfen ({changed})</button>}
        {!personal && changed > 0 && !showDeleted && <button className="small" title="Bibliothek für alle wieder so, wie sie ursprünglich geliefert wurde" onClick={() => {
          if (!confirm('Alle Änderungen an der Symbol-Bibliothek zurücksetzen (für alle Benutzer, alles wieder wie geliefert)?\nGelöschte Symbole bleiben gelöscht.')) return;
          const keep: LibOverrides = {};
          for (const id of Object.keys(layer)) if (layer[id]?.deleted) keep[id] = { deleted: true };
          save(keep);
        }}>Alles zurücksetzen</button>}
      </div>
      {showDeleted && <p className="hint">Gelöschte Symbole – mit „Wiederherstellen“ kommen sie zurück in die Bibliothek.</p>}
      <datalist id="lib-cats">{allCats.map((c) => <option key={c} value={c} />)}</datalist>
      <div className="lib-list">
        {cats.map((c) => {
          const list = rows.filter((r) => r.e.category === c);
          const ids = list.map((r) => r.sym.id);
          const vis = list.filter((r) => !r.e.hidden).length;
          const expanded = open.has(c) || !!s || onlyHidden || showDeleted;
          if (showDeleted) return (
            <div key={c} className="lib-cat">
              <div className="lib-cat-head">
                <b>{c}</b> <small className="muted">({list.length} gelöscht)</small>
                <div className="spacer" />
                <button className="small" onClick={() => restore(ids)}>Alle wiederherstellen</button>
              </div>
              <table className="table lib-table">
                <tbody>
                  {list.map(({ sym, e }) => (
                    <tr key={sym.id} className="lib-hidden">
                      <td><SymbolPreview sym={getSymbol(sym.id)} color={colorOf(e.group)} fill={fillOfG(e.group)} size={26} count={e.count} /></td>
                      <td>{e.name}</td>
                      <td className="muted">{e.group}</td>
                      <td className="nowrap"><button className="small" onClick={() => restore([sym.id])}>Wiederherstellen</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
          const own = ownIn(c);
          return (
            <div key={c} className={`lib-cat ${dropCat === c ? 'drop' : ''} ${dragArt != null ? 'drop-ready' : ''}`} {...dropProps(c)}>
              <div className="lib-cat-head">
                <input type="checkbox" checked={vis === list.length} ref={(el) => { if (el) el.indeterminate = vis > 0 && vis < list.length; }}
                  onChange={(e) => patch(ids, { hidden: !e.target.checked })} title="ganzen Ordner ein-/ausblenden" />
                <button className="link" onClick={() => toggle(c)}>{expanded ? '▾' : '▸'} <b>{c}</b> <small className="muted">({vis}/{list.length} sichtbar{own.length ? ` + ${own.length} eigene` : ''})</small></button>
                {ids.some(isOwnChanged) && <span className="tag-changed" title="Hier hast du etwas für dich geändert">geändert ({ids.filter(isOwnChanged).length})</span>}
                {dropCat === c && <span className="drop-hint">Loslassen = hier einsortieren</span>}
                <div className="spacer" />
                <select value="" onChange={(e) => { if (e.target.value) patch(ids, { group: e.target.value }); }} title="Gruppe für alle Symbole dieses Ordners">
                  <option value="">Gruppe für alle …</option>
                  {groups.map((g) => <option key={g.id} value={groupKey(g)}>{g.name}</option>)}
                </select>
                <button className="small" onClick={async () => {
                  const n = prompt(`Ordner „${c}“ umbenennen in:`, c)?.trim();
                  if (!n || n === c) return;
                  patch(ids, { category: n });
                  if (personal) return; // eigene Betriebsmittel folgen bei diesem Benutzer von selbst (folderShown)
                  // eigene Betriebsmittel in diesem Ordner wandern mit
                  for (const a of own) { try { await api.put(`/api/articles/${a.id}`, { category: n }); } catch (e: any) { alert(e.message); break; } }
                  if (own.length) reload();
                }}>Ordner umbenennen</button>
                {isAdmin && <button className="small danger" onClick={() => remove(ids, `Ganzen Ordner „${c}“ (${ids.length} Symbole)`)} title="Alle Symbole dieses Ordners löschen (nur Administrator)">Ordner löschen</button>}
              </div>
              {expanded && (
                <table className="table lib-table">
                  <tbody>
                    {list.map(({ sym, e }) => {
                      const o = ov[sym.id];
                      const mine = isOwnChanged(sym.id);
                      const grp = findGroup(groups, e.group);
                      return (
                        <tr key={sym.id} className={`${e.hidden ? 'lib-hidden' : ''} ${mine ? 'lib-changed' : ''}`}>
                          <td><input type="checkbox" checked={!e.hidden} onChange={(ev) => patch([sym.id], { hidden: !ev.target.checked })} title="im Plan zur Auswahl anbieten" /></td>
                          <td><SymbolPreview sym={getSymbol(sym.id)} color={colorOf(e.group)} fill={fillOfG(e.group)} size={26} count={e.count} /></td>
                          <td><input key={'n' + e.name} defaultValue={e.name} placeholder={baseSymbol(sym).name} onBlur={(ev) => { if (ev.target.value.trim() !== e.name) patch([sym.id], { name: ev.target.value.trim() }); }} /></td>
                          <td><input key={'c' + e.category} list="lib-cats" defaultValue={e.category} onBlur={(ev) => { if (ev.target.value.trim() && ev.target.value.trim() !== e.category) patch([sym.id], { category: ev.target.value.trim() }); }} title="Ordner (Kategorie in der Symbolliste)" /></td>
                          <td>
                            <select value={grp ? groupKey(grp) : e.group} onChange={(ev) => patch([sym.id], { group: ev.target.value })} title="Gruppe (Farbe/Gewerk) beim Einfügen">
                              {!grp && <option value={e.group}>{e.group || '(keine)'}</option>}
                              {groups.map((g) => <option key={g.id} value={groupKey(g)}>{g.name}</option>)}
                            </select>
                          </td>
                          <td><input type="number" min={1} max={99} className="lib-count" value={e.count} onChange={(ev) => patch([sym.id], { count: Math.max(1, Math.min(99, Number(ev.target.value) || 1)) })} title="Stück je Symbol (z. B. 2 bei 2-fach)" /></td>
                          <td className="nowrap">
                            <button className="small" onClick={() => turnLib(sym.id)} title={`Symbol um 90° im Uhrzeigersinn drehen (gilt auch in allen Plänen${personal ? ', nur für dich' : ''})`}>⟳</button>
                            <button className={`small ${mine && (layer[sym.id]?.prims || layer[sym.id]?.line || layer[sym.id]?.fill) ? 'on' : ''}`} onClick={() => onDraw(sym.id)} title="Farben (außen/innen) und Zeichnung ändern – z. B. innen gelb, außen rot, oder einen Strich wegnehmen">🎨 ✎</button>
                            <button className="small" onClick={() => onCopy(sym, { ...o, name: e.name, group: e.group, count: e.count })} title="Als eigenes Betriebsmittel (Stammdaten) mit Hersteller/Art.-Nr./Preis anlegen">Kopie</button>
                            {mine && <button className="small" onClick={() => { const next = { ...layer }; delete next[sym.id]; save(next); }} title="Meine Änderung verwerfen – wieder wie im Standard">↺</button>}
                            {mine && <span className="tag-changed">von dir geändert</span>}
                            {isAdmin && <button className="small danger" onClick={() => remove([sym.id], `„${e.name}“`)} title="Symbol löschen (nur Administrator)">🗑</button>}
                          </td>
                        </tr>
                      );
                    })}
                    {/* eigene Betriebsmittel (Stammdaten) in diesem Ordner */}
                    {own.map((a) => (
                      <tr key={'a' + a.id} className="lib-own">
                        <td></td>
                        <td><SymbolPreview sym={getSymbol(`art_${a.id}`)} color={colorOf(a.groupName)} fill={fillOfG(a.groupName)} size={26} /></td>
                        <td colSpan={2}>{a.name} <small className="tag-own">eigenes Betriebsmittel</small></td>
                        <td className="muted">{findGroup(groups, a.groupName)?.name || a.groupName}</td>
                        <td className="muted">{a.countDefault > 1 ? `${a.countDefault}×` : ''}</td>
                        <td className="nowrap">
                          <button className="small" onClick={() => onEditArticle(a)}>Bearbeiten</button>
                          <button className="small" onClick={() => onDropArticle(a.id, '')} title="Wieder unter „Stammdaten · Allgemein“ anzeigen">Herausnehmen</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          );
        })}
        {!cats.length && <p className="muted">Nichts gefunden.</p>}
      </div>
    </>
  );
}

function summarize(t: Template) {
  const m = new Map<string, number>();
  for (const it of t.items) { const n = getSymbol(it.symbolId).name; m.set(n, (m.get(n) || 0) + 1); }
  return [...m.entries()].map(([n, c]) => `${c}× ${n}`).join(', ');
}

function ArticleForm({ a, setA, groups, cats }: {
  a: Omit<Article, 'id' | 'deleted'> & { id?: number }; setA: (a: any) => void; groups: TradeGroup[]; cats: string[];
}) {
  const set = (k: string, v: any) => setA({ ...a, [k]: v });
  const [symQ, setSymQ] = useState('');
  const libCats = CATEGORIES.filter((c) => !isStammCategory(c));
  const symList = LIBRARY_SYMBOLS.filter((s) => !getLibOverrides()[s.id]?.deleted).filter((s) => !symQ.trim() || `${s.name} ${s.category}`.toLowerCase().includes(symQ.trim().toLowerCase()));
  const color = findGroup(groups, a.groupName)?.color || '#222';
  const grp = findGroup(groups, a.groupName);
  const rot = a.rotation || 0;
  const base = getSymbol(a.symbolId);
  const preview = a.image ? { id: '', name: '', category: '', prims: [{ img: a.image, x: -18, y: -18, w: 36, h: 36 }] } : { ...base, prims: rotatePrims(base.prims, rot), line: a.lineColor || base.line, fill: a.fillColor || base.fill };
  const [turning, setTurning] = useState(false);
  /** um 90° drehen: eigenes Bild wird selbst gedreht, Bibliothekssymbol bekommt die Drehung mit */
  const turn = async (step: 90 | -90) => {
    if (!a.image) { setA({ ...a, rotation: (((rot + step) % 360) + 360) % 360 }); return; }
    setTurning(true);
    try { setA({ ...a, image: await rotatePng(a.image, step) }); } catch { alert('Das Bild konnte nicht gedreht werden.'); } finally { setTurning(false); }
  };
  return (
    <div className="article-form">
      <div className="two">
        <label>Name *<input autoFocus value={a.name} placeholder="z. B. Steckdose 2-fach Gira E2" onChange={(e) => set('name', e.target.value)} /></label>
        <label>Ordner (links im Plan)<input list="art-cats" value={a.category} placeholder="z. B. Schalterprogramm oder vorhandener Ordner" onChange={(e) => set('category', e.target.value)} />
          <datalist id="art-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
          <small className="muted">{a.category.trim() && LIBRARY_SYMBOLS.some((s) => !getLibOverrides()[s.id]?.deleted && s.category.toLowerCase() === a.category.trim().toLowerCase())
            ? '📁 kommt in den vorhandenen Ordner der Symbol-Bibliothek' : `erscheint unter „Stammdaten · ${a.category.trim() || 'Allgemein'}“`}</small></label>
      </div>
      <div className="two">
        <label>Hersteller<input value={a.manufacturer} onChange={(e) => set('manufacturer', e.target.value)} /></label>
        <label>Artikelnummer<input value={a.articleNo} onChange={(e) => set('articleNo', e.target.value)} /></label>
      </div>
      <div className="three">
        <label>Preis € (optional)<input inputMode="decimal" value={a.price == null ? '' : String(a.price).replace('.', ',')}
          onChange={(e) => { const v = e.target.value.trim(); set('price', v === '' ? null : Number(v.replace(',', '.')) || 0); }} /></label>
        <label>Einheit<input value={a.unit} onChange={(e) => set('unit', e.target.value)} /></label>
        <label>Stück je Symbol<input type="number" min={1} max={99} value={a.countDefault} onChange={(e) => set('countDefault', Math.max(1, Number(e.target.value) || 1))} /></label>
      </div>
      <div className="two">
        <label>Standardgruppe
          <select value={grp ? groupKey(grp) : a.groupName} onChange={(e) => set('groupName', e.target.value)}>
            <option value="">(automatisch)</option>
            {a.groupName && !grp && <option value={a.groupName}>{a.groupName}</option>}
            {groups.map((g) => <option key={g.id} value={groupKey(g)}>{g.name}</option>)}
          </select>
        </label>
        <label>Bemerkung<input value={a.note} onChange={(e) => set('note', e.target.value)} /></label>
      </div>
      <h4>Symbol</h4>
      <div className="sym-choose">
        <div className="sym-current">
          <SymbolPreview sym={preview as any} color={color} fill={grp?.fill} size={56} />
          <div className="sym-turn">
            <button type="button" className="small" disabled={turning} onClick={() => turn(-90)} title="Symbol 90° gegen den Uhrzeigersinn drehen">⟲</button>
            <span>Drehen{!a.image && rot ? ` (${rot}°)` : ''}</span>
            <button type="button" className="small" disabled={turning} onClick={() => turn(90)} title="Symbol 90° im Uhrzeigersinn drehen">⟳</button>
          </div>
          <label className="button small">Eigenes Bild (PNG/JPG/SVG)
            <input type="file" accept="image/png,image/jpeg,image/svg+xml" hidden onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = '';
              if (!f) return;
              try { setA({ ...a, image: await imageToPng(f), rotation: 0 }); } catch { alert('Das Bild konnte nicht gelesen werden.'); }
            }} />
          </label>
          {a.image && <button className="small" onClick={() => set('image', '')}>Bild entfernen</button>}
        </div>
        <div className="sym-pick">
          {!a.image && <ColorFields line={a.lineColor} fill={a.fillColor} setLine={(c) => set('lineColor', c)} setFill={(c) => set('fillColor', c)}
            groupLine={base.line || color} groupFill={base.fill || grp?.fill} noFill={!canFill(base.prims)} none={base.line || base.fill ? 'wie Symbol' : 'wie Gruppe'} />}
          <input placeholder="Symbol aus der Bibliothek suchen …" value={symQ} onChange={(e) => setSymQ(e.target.value)} />
          <div className="sym-pick-list">
            {libCats.map((c) => {
              const l = symList.filter((s) => s.category === c);
              if (!l.length) return null;
              return (
                <div key={c}>
                  <div className="sym-pick-cat">{c}</div>
                  <div className="sym-pick-grid">
                    {l.map((s) => (
                      <button key={s.id} type="button" className={`sym-pick-tile ${!a.image && a.symbolId === s.id ? 'on' : ''}`} title={s.name}
                        onClick={() => setA({ ...a, symbolId: s.id, image: '', rotation: 0, name: a.name || s.name })}>
                        <SymbolPreview sym={s} color={color} size={30} />
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
