import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Project, User } from '../types';
import { can, fmtDate } from '../util';
import { FilesData, StandardFolder, showsThumb, uploadFiles } from './ProjectFiles';
import DocTemplates from './DocTemplates';

interface Task {
  id: number; kind: 'auftrag' | 'meldung' | 'angebot'; text: string; important: boolean; tag: string;
  createdAt: string; createdBy: number | null; createdByName: string; doneAt: string | null; doneByName: string;
}
interface Board {
  info: string; fields: Record<string, string>; address: string; customer: string;
  infoUpdatedAt: string | null; infoUpdatedByName: string; leaderName: string; tasks: Task[];
}
interface InfoEdit { info: string; fields: Record<string, string>; address: string }

/** feste Punkte der „Wichtigen Infos“ – Reihenfolge = Anzeige */
const INFO_ROWS: { label: string; key?: string; tel?: string; telLabel?: string; special?: 'address' | 'customer'; ph: string }[] = [
  { label: 'Standort (Straße, PLZ Ort)', special: 'address', ph: 'Hauptstraße 12, 90402 Nürnberg' },
  { label: 'Zufahrt / Parken', key: 'zufahrt', ph: 'z. B. Einfahrt über Hof, Parken vor Garage' },
  { label: 'Ansprechpartner vor Ort', key: 'ansprechName', tel: 'ansprechTel', ph: 'z. B. Hausmeister Hr. Maier' },
  { label: 'Bauleiter / Architekt', key: 'bauleiterName', tel: 'bauleiterTel', ph: 'z. B. Fr. Schulz (Architekturbüro …)' },
  { label: 'Kunde', special: 'customer', tel: 'kundeTel', ph: '' },
  { label: 'Schlüssel / Zugang', key: 'schluessel', ph: 'z. B. Schlüsselkasten Code 1234, beim Nachbarn' },
  { label: 'Baustrom / Zählerplatz', key: 'baustrom', ph: 'z. B. Baustromverteiler im Keller' },
  { label: 'Arbeitszeiten', key: 'arbeitszeit', ph: 'z. B. Mo–Fr 7–17 Uhr, Sa nach Absprache' },
  { label: 'Material / Anlieferung', key: 'lager', ph: 'z. B. Lager in der Garage, Anlieferung an Bauleiter' },
];
const telHref = (t: string) => 'tel:' + t.replace(/[^\d+]/g, '');

/** „11_Kabellisten, Leistungsberechnung“ → Nummer „11“ + Text */
const splitNo = (name: string) => { const m = /^(\d{1,3})[_\s.-]+(.*)$/.exec(name); return m ? { no: m[1], text: m[2] } : { no: '', text: name }; };
/** zieht jemand Dateien (nicht Text o. Ä.)? – types ist je nach Browser Array oder DOMStringList */
const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');
const shortDate = (s: string) => new Date(s).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });

/** Baustellenordner: das Wichtigste auf einen Blick (Infos, Aufträge, offene Punkte, Dokumente, letzte Fotos) */
export default function ProjectBoard({ project, user, files, reloadFiles, onOpenFolder, onChanged }: {
  project: Project; user: User; files: FilesData | null; reloadFiles: () => Promise<void>;
  onOpenFolder: (folderId: number | null) => void;
  /** Aufträge/Meldungen geändert → Zähler in der Baustellen-Liste neu laden */
  onChanged: () => void;
}) {
  const manage = can(user, 'projects');
  const [board, setBoard] = useState<Board | null>(null);
  const [err, setErr] = useState('');
  const [editInfo, setEditInfo] = useState<InfoEdit | null>(null);
  const [progress, setProgress] = useState('');
  const pickRef = useRef<HTMLInputElement>(null);
  const [pickArea, setPickArea] = useState<string>('');

  const load = async () => {
    try { setBoard(await api.get(`/api/projects/${project.id}/board`)); setErr(''); } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => {
    setBoard(null); setEditInfo(null); load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [project.id]);

  const run = async (fn: () => Promise<any>) => { try { await fn(); } catch (e: any) { alert(e.message); } await load(); onChanged(); };

  const saveInfo = () => {
    if (editInfo == null) return;
    const v = editInfo;
    setEditInfo(null);
    run(() => api.put(`/api/projects/${project.id}/info`, v));
  };
  const startEdit = () => setEditInfo({ info: board?.info || '', fields: { ...(board?.fields || {}) }, address: board?.address ?? project.address });
  const setField = (k: string, v: string) => setEditInfo((e) => e && ({ ...e, fields: { ...e.fields, [k]: v } }));

  const [dropKey, setDropKey] = useState('');
  // Kachel hochladen: Dateiauswahl öffnen (Foto-Kachel: Kamera)
  const pick = (s: StandardFolder) => {
    setPickArea(s.key);
    const inp = pickRef.current!;
    if (s.photo) { inp.accept = 'image/*'; inp.setAttribute('capture', 'environment'); }
    else { inp.accept = ''; inp.removeAttribute('capture'); }
    inp.click();
  };
  const uploadArea = async (key: string, list: File[]) => {
    if (!list.length || !key) return;
    await uploadFiles(project.id, list, { category: key }, setProgress);
    await reloadFiles();
  };
  const mayUpload = manage || can(user, 'insert');

  const tasks = board?.tasks || [];
  const photos = (files?.files || []).filter(showsThumb).slice(0, 8);
  const addr = (board?.address ?? project.address).trim();
  const customer = board?.customer ?? project.customer;
  const fields = board?.fields || {};
  // ausgefüllte Punkte für die Anzeige
  const shown = INFO_ROWS.map((r) => ({
    r,
    value: r.special === 'address' ? addr : r.special === 'customer' ? customer : fields[r.key!] || '',
    tel: r.tel ? fields[r.tel] || '' : '',
  })).filter((x) => x.value || x.tel);
  const anyInfo = shown.length > 0 || !!board?.info;

  return (
    // daneben fallen gelassen: nichts tun (sonst öffnet der Browser die Datei und verlässt den Planer)
    <div className="board" onDragOver={(e) => { if (hasFiles(e)) e.preventDefault(); }} onDrop={(e) => { if (hasFiles(e)) e.preventDefault(); }}>
      {err && <div className="error">{err}</div>}

      {/* Wichtige Infos (Büro schreibt, alle sehen) */}
      {board && (anyInfo || manage) && (
        <section className="board-card info-card">
          <div className="board-head">
            <h3>📌 Wichtige Infos</h3>
            {manage && editInfo == null && <button className="small" onClick={startEdit}>{anyInfo ? 'Bearbeiten' : '+ Eintragen'}</button>}
          </div>
          {editInfo != null ? (
            <>
              <div className="info-form">
                {INFO_ROWS.map((r) => (
                  <div key={r.label} className={`info-field ${r.tel ? 'with-tel' : ''}`}>
                    <label>{r.label}
                      {r.special === 'address' ? (
                        <input value={editInfo.address} placeholder={r.ph} onChange={(e) => setEditInfo({ ...editInfo, address: e.target.value })} />
                      ) : r.special === 'customer' ? (
                        <input value={customer || '–'} disabled title="Name des Kunden unter „Bearbeiten“ (oben) ändern" />
                      ) : (
                        <input value={editInfo.fields[r.key!] || ''} placeholder={r.ph} onChange={(e) => setField(r.key!, e.target.value)} />
                      )}
                    </label>
                    {r.tel && (
                      <label>Telefon
                        <input type="tel" value={editInfo.fields[r.tel] || ''} placeholder="0171 …" onChange={(e) => setField(r.tel!, e.target.value)} />
                      </label>
                    )}
                  </div>
                ))}
                <label className="info-field wide">Sonstiges
                  <textarea rows={3} value={editInfo.info} placeholder="Weitere Hinweise für die Monteure" onChange={(e) => setEditInfo({ ...editInfo, info: e.target.value })} />
                </label>
              </div>
              <div className="row" style={{ marginTop: 8 }}>
                <button className="primary" onClick={saveInfo}>Speichern</button>
                <button onClick={() => setEditInfo(null)}>Abbrechen</button>
              </div>
            </>
          ) : anyInfo ? (
            <>
              <dl className="info-list">
                {shown.map(({ r, value, tel }) => (
                  <React.Fragment key={r.label}>
                    <dt>{r.special === 'address' ? 'Standort' : r.label}</dt>
                    <dd>
                      {value}
                      {tel && <> {value && '· '}<a href={telHref(tel)}>📞 {tel}</a></>}
                      {r.special === 'address' && (
                        <> <a className="button small nav-link" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}`} target="_blank" rel="noopener">📍 Navigation</a></>
                      )}
                    </dd>
                  </React.Fragment>
                ))}
                {board.info && <><dt>Sonstiges</dt><dd className="info-text">{board.info}</dd></>}
              </dl>
              {board.infoUpdatedAt && <small className="muted">Stand {fmtDate(board.infoUpdatedAt)}{board.infoUpdatedByName ? ` · ${board.infoUpdatedByName}` : ''}</small>}
            </>
          ) : (
            <p className="muted">Noch nichts eingetragen – Standort, Ansprechpartner, Schlüssel, Baustrom, Arbeitszeiten …</p>
          )}
        </section>
      )}

      <div className="board-grid">
        <TaskList title="📋 Aufträge vom Projektleiter" sub="Was die Monteure erledigen sollen"
          kind="auftrag" tasks={tasks.filter((t) => t.kind === 'auftrag')} user={user} mayAdd={manage} loading={!board}
          placeholder="Auftrag für die Monteure, z. B. „Küche: 3 Steckdosen zusätzlich über Arbeitsplatte“"
          empty={manage ? 'Noch keine Aufträge. Oben eintragen, was die Monteure erledigen sollen.' : 'Keine offenen Aufträge.'}
          onAdd={(text, important) => run(() => api.post(`/api/projects/${project.id}/tasks`, { kind: 'auftrag', text, important }))}
          run={run} />
        <TaskList title="🔧 Offene Punkte von der Baustelle" sub="Was noch fehlt oder zu erledigen ist"
          kind="meldung" tasks={tasks.filter((t) => t.kind === 'meldung')} user={user} mayAdd loading={!board}
          placeholder="Was noch zu tun ist, z. B. „Bad: Spiegelleuchte fehlt noch, Material bestellt“"
          empty="Noch nichts gemeldet."
          onAdd={(text, important) => run(() => api.post(`/api/projects/${project.id}/tasks`, { kind: 'meldung', text, important }))}
          run={run} />
      </div>

      {/* Dokumente: Kacheln wie die Ordnerstruktur, Dateien hineinziehen oder hochladen */}
      <section className="board-card">
        <div className="board-head">
          <div><h3>🗂 Dokumente</h3>{mayUpload && <small className="muted">Dateien einfach auf eine Kachel ziehen – oder ⬆ antippen</small>}</div>
          {progress && <span className="hint">{progress}</span>}
        </div>
        <div className="area-grid">
          {(files?.standard || []).map((s) => {
            const list = s.folderId == null ? [] : (files?.files || []).filter((f) => f.folderId === s.folderId);
            const last = list[0];
            const { text } = splitNo(s.name);
            return (
              <div key={s.key} className={`area ${s.must && !list.length ? 'missing' : ''} ${dropKey === s.key ? 'drop' : ''}`}
                onDragEnter={(e) => { if (mayUpload && hasFiles(e)) { e.preventDefault(); setDropKey(s.key); } }}
                onDragOver={(e) => { if (mayUpload && hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDropKey(s.key); } }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropKey(''); }}
                onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setDropKey(''); if (mayUpload && e.dataTransfer.files.length) uploadArea(s.key, Array.from(e.dataTransfer.files)); }}>
                <button className="area-open" onClick={() => onOpenFolder(s.folderId)} title={`${s.name} – unten öffnen`}>
                  <span className="area-ico">{s.icon || '📁'}</span>
                  <span>
                    <b>{text}</b>
                    <small>{dropKey === s.key ? 'Loslassen zum Ablegen' : list.length ? `${list.length} ${list.length === 1 ? 'Datei' : 'Dateien'} · zuletzt ${shortDate(last.createdAt)}` : 'leer'}</small>
                  </span>
                </button>
                {mayUpload && <button className="small area-up" onClick={() => pick(s)} title={`In „${s.name}“ hochladen`}>{s.photo ? '📷' : '⬆'}</button>}
              </div>
            );
          })}
        </div>
        <input ref={pickRef} type="file" multiple hidden onChange={(e) => { const l = e.target.files; if (l) uploadArea(pickArea, Array.from(l)); e.target.value = ''; }} />
        {photos.length > 0 && (
          <>
            <h4>Neueste Fotos</h4>
            <div className="photo-strip">
              {photos.map((f) => (
                <a key={f.id} href={`/api/files/${f.id}`} target="_blank" rel="noopener" title={`${f.name} · ${fmtDate(f.createdAt)}${f.createdByName ? ' · ' + f.createdByName : ''}`}>
                  <img src={`/api/files/${f.id}`} alt="" loading="lazy" />
                </a>
              ))}
            </div>
          </>
        )}
      </section>

      <DocTemplates user={user} />
    </div>
  );
}

/** Angebot: nur „Was fehlt noch fürs Angebot“ (Pläne und Unterlagen kommen darunter) */
export function OfferBoard({ project, user, onChanged }: { project: Project; user: User; onChanged: () => void }) {
  const manage = can(user, 'projects');
  const [tasks, setTasks] = useState<Task[] | null>(null);
  // Notizen: gespeicherter Stand und was gerade im Feld steht
  const [notes, setNotes] = useState<{ text: string; at: string | null; by: string } | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const load = async () => {
    try {
      const b = await api.get(`/api/projects/${project.id}/board`);
      setTasks(b.tasks);
      setNotes({ text: b.offerNotes || '', at: b.offerNotesAt, by: b.offerNotesByName || '' });
    } catch (e: any) { alert(e.message); }
  };
  useEffect(() => { setTasks(null); setNotes(null); setDraft(null); load(); }, [project.id]);
  const run = async (fn: () => Promise<any>) => { try { await fn(); } catch (e: any) { alert(e.message); } await load(); onChanged(); };
  const dirty = draft != null && draft !== (notes?.text ?? '');
  const saveNotes = async () => {
    if (!dirty || saving) return;
    setSaving(true);
    try { await api.put(`/api/projects/${project.id}/offer-notes`, { notes: draft }); await load(); setDraft(null); }
    catch (e: any) { alert(e.message); } finally { setSaving(false); }
  };
  return (
    <div className="board">
      <section className="board-card offer-notes">
        <div className="board-head">
          <div><h3>🗒 Notizen zum Angebot</h3>
            <small className="muted">Was beim Angebot zu beachten ist – Absprachen, Wünsche des Kunden, Preise, Termine …</small></div>
          {dirty && <button className="primary small" disabled={saving} onClick={saveNotes}>{saving ? 'Speichert …' : 'Speichern'}</button>}
        </div>
        {manage ? (
          <textarea rows={5} value={draft ?? notes?.text ?? ''} disabled={!notes}
            placeholder="z. B. „Kunde wünscht KNX im EG, OG konventionell. Angebot bis 15.12. abgeben. Wallbox als Alternativposition.“"
            onChange={(e) => setDraft(e.target.value)} onBlur={saveNotes} />
        ) : (
          <p className="info-text">{notes?.text || <span className="muted">Noch keine Notizen.</span>}</p>
        )}
        {notes?.at && !dirty && <small className="muted">Stand {fmtDate(notes.at)}{notes.by ? ` · ${notes.by}` : ''}</small>}
        {dirty && <small className="muted">Noch nicht gespeichert – wird beim Verlassen des Feldes gespeichert.</small>}
      </section>
      <TaskList title="📝 Was fehlt noch fürs Angebot?" sub="Vom Auftraggeber, vom Großhändler oder intern – abhaken, sobald es da ist"
        kind="angebot" tasks={(tasks || []).filter((t) => t.kind === 'angebot')} user={user} mayAdd={manage} mayTick={manage}
        tags={OFFER_TAGS} loading={!tasks}
        placeholder="z. B. „Grundrisse mit Maßen vom Architekten“ oder „Angebot Großhändler für Unterverteilung fehlt“"
        empty="Nichts offen – alles da fürs Angebot."
        onAdd={(text, important, tag) => run(() => api.post(`/api/projects/${project.id}/tasks`, { kind: 'angebot', text, important, tag }))}
        run={run} />
    </div>
  );
}

/** von wem fehlt etwas fürs Angebot */
const OFFER_TAGS = [
  { key: 'auftraggeber', label: '👤 Auftraggeber' },
  { key: 'grosshandel', label: '🏭 Großhändler' },
  { key: 'intern', label: '🏢 Intern' },
];

/** Liste mit Häkchen: Aufträge, Meldungen oder Angebots-Punkte */
function TaskList({ title, sub, kind, tasks, user, mayAdd, mayTick = true, tags, loading, placeholder, empty, onAdd, run }: {
  title: string; sub: string; kind: Task['kind']; tasks: Task[]; user: User; mayAdd: boolean; mayTick?: boolean;
  /** Auswahl „von wem“ (nur Angebot) */
  tags?: { key: string; label: string }[];
  loading: boolean;
  placeholder: string; empty: string; onAdd: (text: string, important: boolean, tag: string) => void; run: (fn: () => Promise<any>) => void;
}) {
  const manage = can(user, 'projects');
  const [text, setText] = useState('');
  const [important, setImportant] = useState(false);
  const [tag, setTag] = useState(tags?.[0]?.key || '');
  const [showDone, setShowDone] = useState(false);
  const open = tasks.filter((t) => !t.doneAt);
  const done = tasks.filter((t) => t.doneAt);
  const mayEdit = (t: Task) => manage || (kind === 'meldung' && t.createdBy === user.id);
  const tagLabel = (k: string) => tags?.find((x) => x.key === k)?.label;

  const submit = () => {
    if (!text.trim()) return;
    onAdd(text.trim(), important, tag);
    setText(''); setImportant(false);
  };

  const row = (t: Task) => (
    <li key={t.id} className={`task ${t.doneAt ? 'done' : ''} ${t.important && !t.doneAt ? 'important' : ''}`}>
      <input type="checkbox" checked={!!t.doneAt} disabled={!mayTick} title={t.doneAt ? 'Wieder als offen markieren' : 'Als erledigt abhaken'}
        onChange={(e) => run(() => api.put(`/api/tasks/${t.id}`, { done: e.target.checked }))} />
      <div className="task-body">
        <div className="task-text">
          {t.important && !t.doneAt && <span className="imp">❗ Wichtig</span>}
          {tags && tagLabel(t.tag) && <span className={`task-tag ${t.tag}`}>{tagLabel(t.tag)}</span>}
          {t.text}
        </div>
        <div className="task-meta">
          <small>
            {t.createdByName} · {fmtDate(t.createdAt)}
            {t.doneAt && <> · <b>erledigt</b> {fmtDate(t.doneAt)}{t.doneByName ? ` von ${t.doneByName}` : ''}</>}
          </small>
          {mayEdit(t) && (
            <span className="task-actions">
              {!t.doneAt && <button className="link" onClick={() => run(() => api.put(`/api/tasks/${t.id}`, { important: !t.important }))}>{t.important ? 'nicht wichtig' : 'wichtig'}</button>}
              <button className="link" onClick={() => { const n = prompt('Text ändern:', t.text); if (n?.trim()) run(() => api.put(`/api/tasks/${t.id}`, { text: n.trim() })); }}>ändern</button>
              <button className="link danger" onClick={() => { if (confirm('Diesen Eintrag löschen?')) run(() => api.del(`/api/tasks/${t.id}`)); }}>löschen</button>
            </span>
          )}
        </div>
      </div>
    </li>
  );

  return (
    <section className={`board-card tasks ${kind}`}>
      <div className="board-head">
        <div><h3>{title}{open.length > 0 && <span className="count">{open.length} offen</span>}</h3><small className="muted">{sub}</small></div>
      </div>
      {mayAdd && (
        <div className="task-add">
          <textarea rows={2} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(); }} />
          <div className="row wrap">
            {tags && (
              <span className="tag-pick">
                {tags.map((x) => <button key={x.key} className={`small ${tag === x.key ? 'on' : ''}`} onClick={() => setTag(x.key)}>{x.label}</button>)}
              </span>
            )}
            <button className={`small ${important ? 'on' : ''}`} onClick={() => setImportant(!important)} title="Ganz oben und rot anzeigen">❗ Wichtig</button>
            <span className="spacer" />
            <button className="primary small" disabled={!text.trim()} onClick={submit}>Eintragen</button>
          </div>
        </div>
      )}
      {loading ? <p className="muted">Lade …</p> : (
        <>
          {open.length ? <ul className="task-list">{open.map(row)}</ul> : <p className="muted">{empty}</p>}
          {done.length > 0 && (
            <>
              <button className="link done-toggle" onClick={() => setShowDone(!showDone)}>{showDone ? '▾' : '▸'} Erledigt ({done.length})</button>
              {showDone && <ul className="task-list">{done.map(row)}</ul>}
            </>
          )}
        </>
      )}
    </section>
  );
}
