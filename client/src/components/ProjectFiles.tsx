import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { Project, User } from '../types';
import { can, fmtDate } from '../util';

export interface Folder { id: number; parentId: number | null; name: string; createdAt: string }
export interface FileRow { id: number; folderId: number | null; name: string; mime: string; size: number; createdAt: string; createdByName: string }
/** feste Ordnerstruktur jeder Baustelle (11_Kabellisten …), in der Verwaltung einstellbar */
export interface StructureEntry { key: string; name: string; icon: string; must?: boolean; photo?: boolean }
export interface StandardFolder extends StructureEntry { folderId: number | null }
export interface FilesData { folders: Folder[]; files: FileRow[]; standard: StandardFolder[] }

/** Dateien einer Baustelle laden (wird von Übersicht und Dateiliste gemeinsam benutzt) */
export function useProjectFiles(projectId: number) {
  const [data, setData] = useState<FilesData | null>(null);
  const [err, setErr] = useState('');
  const reload = async () => {
    try { setData(await api.get(`/api/projects/${projectId}/files`)); setErr(''); } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { setData(null); reload(); }, [projectId]);
  return { data, err, reload };
}

/** Dateien hochladen – entweder in einen Ordner oder in einen festen Bereich (category) */
export async function uploadFiles(projectId: number, list: FileList | File[], target: { folder?: number | null; category?: string }, onProgress: (t: string) => void) {
  const arr = Array.from(list);
  const failed: string[] = [];
  for (let i = 0; i < arr.length; i++) {
    const f = arr[i];
    onProgress(`Lade hoch ${i + 1} von ${arr.length}: ${f.name} …`);
    // Fotos vom iPad heißen oft „image.jpg“ – dann Datum/Uhrzeit als Name
    let name = f.name || 'Datei';
    if (/^image\.(jpe?g|png|heic)$/i.test(name)) {
      const d = new Date(), z = (n: number) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`;
      name = `Foto ${stamp}${arr.length > 1 ? ` (${i + 1})` : ''}.${name.split('.').pop()!.toLowerCase()}`;
    }
    const q = target.category ? `&category=${encodeURIComponent(target.category)}` : target.folder != null ? `&folder=${target.folder}` : '';
    try {
      await api.upload(`/api/projects/${projectId}/files?name=${encodeURIComponent(name)}${q}`, f, 'application/octet-stream');
    } catch (e: any) { failed.push(`${f.name}: ${e.message}`); }
  }
  onProgress('');
  if (failed.length) alert('Nicht hochgeladen:\n' + failed.join('\n'));
}

export const fmtSize = (n: number) => n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
export const iconOf = (f: FileRow) => {
  const e = (/\.([a-z0-9]+)$/i.exec(f.name)?.[1] || '').toLowerCase();
  if (f.mime.startsWith('image/')) return '🖼️';
  if (e === 'pdf') return '📕';
  if (['xls', 'xlsx', 'xlsm', 'csv', 'ods'].includes(e)) return '📊';
  if (['doc', 'docx', 'odt', 'rtf', 'txt'].includes(e)) return '📝';
  if (['dwg', 'dxf'].includes(e)) return '📐';
  if (['mp4', 'mov'].includes(e)) return '🎬';
  if (['msg', 'eml'].includes(e)) return '✉️';
  if (e === 'zip') return '🗜️';
  return '📄';
};
/** Bilder, die der Browser selbst anzeigen kann (für Vorschaubildchen) */
export const showsThumb = (f: FileRow) => /^image\/(png|jpeg|gif|webp)$/.test(f.mime);

/** Eigene Ordner und Dateien einer Baustelle (Fotos, Angebote, Datenblätter …) */
export default function ProjectFiles({ project, user, data, err, reload, jump, title = 'Alle Dateien' }: {
  project: Project; user: User; data: FilesData | null; err: string; reload: () => Promise<void>; title?: string;
  /** von außen einen Ordner öffnen (seq ändert sich bei jedem Klick) */
  jump?: { folderId: number | null; seq: number };
}) {
  const manage = can(user, 'projects');
  const mayUpload = manage || can(user, 'insert');
  const [cur, setCur] = useState<number | null>(null);
  const [progress, setProgress] = useState('');
  const [drag, setDrag] = useState(false);
  const [move, setMove] = useState<{ kind: 'file' | 'folder'; id: number; name: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => { setCur(null); }, [project.id]);
  useEffect(() => {
    if (!jump) return;
    setCur(jump.folderId);
    setQ('');
    requestAnimationFrame(() => box.current?.scrollIntoView({ block: 'start' }));
  }, [jump?.seq]);
  // Ordner weg (z. B. gelöscht)? → nach oben
  useEffect(() => { if (data && cur != null && !data.folders.some((f) => f.id === cur)) setCur(null); }, [data, cur]);

  const folders = data?.folders || [];
  const path = useMemo(() => {
    const out: Folder[] = [];
    for (let id = cur; id != null;) { const f = folders.find((x) => x.id === id); if (!f || out.includes(f)) break; out.unshift(f); id = f.parentId; }
    return out;
  }, [folders, cur]);
  const subFolders = folders.filter((f) => f.parentId === cur);
  const files = (data?.files || []).filter((f) => f.folderId === cur);
  /** Anzahl Dateien in einem Ordner samt Unterordnern */
  const countIn = (id: number): number => (data?.files || []).filter((f) => f.folderId === id).length + folders.filter((f) => f.parentId === id).reduce((s, f) => s + countIn(f.id), 0);

  const run = async (fn: () => Promise<any>) => { try { await fn(); } catch (e: any) { alert(e.message); } await reload(); };

  // Suche über alle Dateien der Baustelle (Dateiname und Ordnername, alle Wörter müssen vorkommen)
  const [q, setQ] = useState('');
  const folderPath = (id: number | null): string => {
    const names: string[] = [];
    for (let i = id, n = 0; i != null && n < 30; n++) { const f = folders.find((x) => x.id === i); if (!f) break; names.unshift(f.name); i = f.parentId; }
    return names.join(' › ');
  };
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? (data?.files || []).filter((f) => {
    const hay = `${f.name} ${folderPath(f.folderId)} ${f.createdByName}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  }) : [];

  const upload = async (list: FileList | File[]) => {
    if (!Array.from(list).length) return;
    await uploadFiles(project.id, list, { folder: cur }, setProgress);
    await reload();
  };

  const newFolder = () => {
    const n = prompt(cur != null ? `Neuer Unterordner in „${path[path.length - 1]?.name}“:` : 'Name des neuen Ordners (z. B. Angebote, Datenblätter):');
    if (n?.trim()) run(() => api.post(`/api/projects/${project.id}/folders`, { name: n.trim(), parentId: cur }));
  };

  return (
    <div ref={box} className={`files-box ${drag ? 'drag' : ''}`}
      onDragEnter={(e) => { if (mayUpload && Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); setDrag(true); } }}
      onDragOver={(e) => { if (mayUpload && Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDrag(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (mayUpload && e.dataTransfer.files.length) upload(e.dataTransfer.files); }}>
      <div className="plans-head">
        <h3>{title}</h3>
        <span className="row wrap">
          {manage && <button onClick={newFolder}>+ Ordner</button>}
          {mayUpload && <button onClick={() => photoInput.current?.click()} title="Foto aufnehmen oder aus den Fotos wählen">📷 Foto</button>}
          {mayUpload && <button className="primary" onClick={() => fileInput.current?.click()}>⬆ Dateien hochladen</button>}
        </span>
        <input ref={fileInput} type="file" multiple hidden onChange={(e) => { const l = e.target.files; if (l) upload(Array.from(l)); e.target.value = ''; }} />
        <input ref={photoInput} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => { const l = e.target.files; if (l) upload(Array.from(l)); e.target.value = ''; }} />
      </div>

      <div className="file-search">
        <input type="search" placeholder="🔍 Dateien suchen (Name oder Ordner) …" value={q} onChange={(e) => setQ(e.target.value)} />
        {q && <button className="small" onClick={() => setQ('')}>✕</button>}
      </div>

      {!words.length && (
        <div className="crumbs">
          <button className="link" onClick={() => setCur(null)}>📁 {project.name}</button>
          {path.map((f) => <React.Fragment key={f.id}> › <button className="link" onClick={() => setCur(f.id)}>{f.name}</button></React.Fragment>)}
        </div>
      )}

      {err && <div className="error">{err}</div>}
      {progress && <div className="hint">{progress}</div>}
      {!data && !err && <p className="muted">Lade …</p>}

      {data && words.length > 0 && (
        <div className="file-list">
          <p className="muted search-count">{hits.length === 1 ? '1 Datei gefunden' : `${hits.length} Dateien gefunden`}</p>
          {hits.slice(0, 200).map((f) => (
            <div key={'s' + f.id} className="file-row">
              <a className="file-open" href={`/api/files/${f.id}`} target="_blank" rel="noopener">
                <span className="file-ico">{showsThumb(f) ? <img src={`/api/files/${f.id}`} alt="" loading="lazy" /> : iconOf(f)}</span>
                <span className="file-name">{f.name}<small>📁 {folderPath(f.folderId) || 'oberste Ebene'} · {fmtDate(f.createdAt)}{f.createdByName ? ` · ${f.createdByName}` : ''}</small></span>
              </a>
              <span className="file-actions">
                <button className="small" onClick={() => { setQ(''); setCur(f.folderId); }}>Ordner öffnen</button>
                <a className="button small" href={`/api/files/${f.id}?download=1`} title="Herunterladen">⬇</a>
              </span>
            </div>
          ))}
        </div>
      )}

      {data && !words.length && (
        <div className="file-list">
          {cur != null && (
            <div className="file-row folder" onClick={() => setCur(path.length > 1 ? path[path.length - 2].id : null)}>
              <span className="file-ico">↩</span><span className="file-name">… eine Ebene zurück</span>
            </div>
          )}
          {subFolders.map((f) => (
            <div key={'d' + f.id} className="file-row folder" onClick={() => setCur(f.id)}>
              <span className="file-ico">📁</span>
              <span className="file-name"><b>{f.name}</b><small>{countIn(f.id) === 1 ? '1 Datei' : `${countIn(f.id)} Dateien`}</small></span>
              {manage && (
                <span className="file-actions" onClick={(e) => e.stopPropagation()}>
                  <button className="small" onClick={() => { const n = prompt('Ordner umbenennen:', f.name); if (n?.trim() && n.trim() !== f.name) run(() => api.put(`/api/folders/${f.id}`, { name: n.trim() })); }}>Umbenennen</button>
                  <button className="small" onClick={() => setMove({ kind: 'folder', id: f.id, name: f.name })}>Verschieben</button>
                  <button className="small danger" onClick={() => {
                    const n = countIn(f.id);
                    if (confirm(`Ordner „${f.name}“${n ? ` mit ${n} Datei(en)` : ''} löschen?`)) run(() => api.del(`/api/folders/${f.id}`));
                  }}>Löschen</button>
                </span>
              )}
            </div>
          ))}
          {files.map((f) => (
            <div key={'f' + f.id} className="file-row">
              <a className="file-open" href={`/api/files/${f.id}`} target="_blank" rel="noopener">
                <span className="file-ico">{showsThumb(f) ? <img src={`/api/files/${f.id}`} alt="" loading="lazy" /> : iconOf(f)}</span>
                <span className="file-name">{f.name}<small>{fmtSize(f.size)} · {fmtDate(f.createdAt)}{f.createdByName ? ` · ${f.createdByName}` : ''}</small></span>
              </a>
              <span className="file-actions">
                <a className="button small" href={`/api/files/${f.id}?download=1`} title="Herunterladen">⬇</a>
                {manage && <button className="small" onClick={() => { const n = prompt('Datei umbenennen:', f.name); if (n?.trim()) run(() => api.put(`/api/files/${f.id}`, { name: n.trim() })); }}>Umbenennen</button>}
                {manage && <button className="small" onClick={() => setMove({ kind: 'file', id: f.id, name: f.name })}>Verschieben</button>}
                {manage && <button className="small danger" onClick={() => { if (confirm(`Datei „${f.name}“ löschen?`)) run(() => api.del(`/api/files/${f.id}`)); }}>Löschen</button>}
              </span>
            </div>
          ))}
          {!subFolders.length && !files.length && (
            <p className="muted">{cur != null ? 'Dieser Ordner ist leer.' : 'Noch keine Dateien.'}{mayUpload ? ' Dateien hochladen oder hierher ziehen.' : ''}</p>
          )}
        </div>
      )}

      {move && (
        <MoveDialog folders={folders} item={move} projectName={project.name} onClose={() => setMove(null)}
          onPick={(target) => {
            const m = move;
            setMove(null);
            run(() => m.kind === 'file' ? api.put(`/api/files/${m.id}`, { folderId: target }) : api.put(`/api/folders/${m.id}`, { parentId: target }));
          }} />
      )}
    </div>
  );
}

/** Zielordner wählen */
function MoveDialog({ folders, item, projectName, onClose, onPick }: {
  folders: Folder[]; item: { kind: 'file' | 'folder'; id: number; name: string }; projectName: string; onClose: () => void; onPick: (id: number | null) => void;
}) {
  // Ordner als eingerückte Liste; ein Ordner kann nicht in sich selbst
  const rows: { f: Folder; depth: number }[] = [];
  const walk = (parent: number | null, depth: number) => {
    for (const f of folders.filter((x) => x.parentId === parent)) {
      if (item.kind === 'folder' && f.id === item.id) continue;
      rows.push({ f, depth }); walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>„{item.name}“ verschieben nach …</h3>
        <div className="move-list">
          <button className="move-target" onClick={() => onPick(null)}>📁 {projectName} (oberste Ebene)</button>
          {rows.map(({ f, depth }) => (
            <button key={f.id} className="move-target" style={{ paddingLeft: 12 + (depth + 1) * 18 }} onClick={() => onPick(f.id)}>📁 {f.name}</button>
          ))}
        </div>
        <div className="modal-buttons"><button onClick={onClose}>Abbrechen</button></div>
      </div>
    </div>
  );
}
