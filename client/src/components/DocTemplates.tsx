import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { User } from '../types';
import { can, fmtDate } from '../util';
import { fmtSize, iconOf } from './ProjectFiles';

interface Tpl { id: number; name: string; mime: string; size: number; createdAt: string; createdByName: string }

/** Vorlagen für alle Baustellen: Büro lädt hoch, Monteure laden herunter, füllen aus und legen sie in der Baustelle ab */
export default function DocTemplates({ user }: { user: User }) {
  const manage = can(user, 'projects');
  const [list, setList] = useState<Tpl[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(true);
  const [drag, setDrag] = useState(false);
  const [progress, setProgress] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const load = async () => { try { setList(await api.get('/api/doc-templates')); setErr(''); } catch (e: any) { setErr(e.message); } };
  useEffect(() => { load(); }, []);
  const run = async (fn: () => Promise<any>) => { try { await fn(); } catch (e: any) { alert(e.message); } await load(); };

  const upload = async (files: File[]) => {
    const failed: string[] = [];
    for (let i = 0; i < files.length; i++) {
      setProgress(`Lade hoch ${i + 1} von ${files.length}: ${files[i].name} …`);
      try { await api.upload(`/api/doc-templates?name=${encodeURIComponent(files[i].name)}`, files[i], 'application/octet-stream'); }
      catch (e: any) { failed.push(`${files[i].name}: ${e.message}`); }
    }
    setProgress('');
    await load();
    if (failed.length) alert('Nicht hochgeladen:\n' + failed.join('\n'));
  };

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (list || []).filter((t) => words.every((w) => t.name.toLowerCase().includes(w)));

  return (
    <section className={`board-card tpl-card ${drag ? 'drop' : ''}`}
      onDragEnter={(e) => { if (manage && Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); setDrag(true); } }}
      onDragOver={(e) => { if (manage && Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDrag(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setDrag(false); if (manage && e.dataTransfer.files.length) upload(Array.from(e.dataTransfer.files)); }}>
      <div className="board-head">
        <div>
          <h3><button className="link tpl-toggle" onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} 📄 Vorlagen</button>{list && <span className="count gray">{list.length}</span>}</h3>
          <small className="muted">{manage ? 'Für alle Baustellen – hier hochladen oder hineinziehen. Monteure können sie herunterladen.' : 'Vom Büro – herunterladen, ausfüllen und oben im passenden Ordner ablegen.'}</small>
        </div>
        {manage && <button className="small primary" onClick={() => input.current?.click()}>⬆ Vorlage hochladen</button>}
        <input ref={input} type="file" multiple hidden onChange={(e) => { const l = e.target.files; if (l) upload(Array.from(l)); e.target.value = ''; }} />
      </div>
      {open && (
        <>
          {err && <div className="error">{err}</div>}
          {progress && <div className="hint">{progress}</div>}
          {list && list.length > 6 && <input className="tpl-search" placeholder="🔍 Vorlage suchen …" value={q} onChange={(e) => setQ(e.target.value)} />}
          {!list ? <p className="muted">Lade …</p> : !list.length ? (
            <p className="muted">{manage ? 'Noch keine Vorlagen. Z. B. Regiebericht, Messprotokoll, Abnahmeprotokoll, Schadensmeldung hochladen.' : 'Das Büro hat noch keine Vorlagen hinterlegt.'}</p>
          ) : (
            <div className="file-list">
              {shown.map((t) => (
                <div key={t.id} className="file-row">
                  <a className="file-open" href={`/api/doc-templates/${t.id}`} target="_blank" rel="noopener">
                    <span className="file-ico">{iconOf({ ...t, folderId: null })}</span>
                    <span className="file-name">{t.name}<small>{fmtSize(t.size)} · {fmtDate(t.createdAt)}{t.createdByName ? ` · ${t.createdByName}` : ''}</small></span>
                  </a>
                  <span className="file-actions">
                    <a className="button small" href={`/api/doc-templates/${t.id}?download=1`} title="Herunterladen">⬇ Herunterladen</a>
                    {manage && <button className="small" onClick={() => { const n = prompt('Vorlage umbenennen:', t.name); if (n?.trim()) run(() => api.put(`/api/doc-templates/${t.id}`, { name: n.trim() })); }}>Umbenennen</button>}
                    {manage && <button className="small danger" onClick={() => { if (confirm(`Vorlage „${t.name}“ löschen?`)) run(() => api.del(`/api/doc-templates/${t.id}`)); }}>Löschen</button>}
                  </span>
                </div>
              ))}
              {!shown.length && <p className="muted">Keine Vorlage gefunden.</p>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
