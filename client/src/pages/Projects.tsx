import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { Project, ProjectStatus, TradeGroup, User } from '../types';
import { can, fmtDate } from '../util';
import { loadPdf, renderThumb, pageSize, paperName } from '../editor/pdf';
import { exportCountExcel } from '../editor/exportExcel';
import { imageToPdf, isImageFile } from '../editor/images';
import ProjectFiles, { useProjectFiles } from '../components/ProjectFiles';
import ProjectBoard, { OfferBoard } from '../components/ProjectBoard';

const emptyProject = { name: '', number: '', customer: '', address: '', leaderId: null as number | null, status: 'laufend' as ProjectStatus };

/** Reiter links: Angebote / Projekte / Fertig */
const TABS: { key: ProjectStatus; label: string; icon: string }[] = [
  { key: 'angebot', label: 'Angebote', icon: '📝' },
  { key: 'laufend', label: 'Projekte', icon: '📁' },
  { key: 'fertig', label: 'Fertig', icon: '✅' },
];
const statusOf = (p: Project): ProjectStatus => p.status || 'laufend';
/** Angebot – offen oder abgelehnt (beide nur mit Entwurfsplänen) */
const isOffer = (p: Project) => statusOf(p) === 'angebot' || statusOf(p) === 'abgelehnt';
/** großer Reiter eines Eintrags (abgelehnte liegen unter „Angebote“) */
const tabOf = (p: Project): ProjectStatus => (statusOf(p) === 'abgelehnt' ? 'angebot' : statusOf(p));
/** Zeichen und Name je Stand */
const STATUS_INFO: Record<ProjectStatus, { label: string; icon: string }> = {
  angebot: { label: 'Angebot', icon: '📝' },
  abgelehnt: { label: 'Abgelehnt', icon: '❌' },
  laufend: { label: 'Projekt', icon: '📁' },
  fertig: { label: 'Fertig', icon: '✅' },
};

/** Übersicht + Pläne + Dateien teilen sich die Dateiliste */
function ProjectFolder({ project, user, plansPart, onChanged }: { project: Project; user: User; plansPart: React.ReactNode; onChanged: () => void }) {
  const files = useProjectFiles(project.id);
  const [jump, setJump] = useState<{ folderId: number | null; seq: number } | undefined>();
  // Angebot: nur „Was fehlt noch“, Entwurfspläne und Unterlagen
  if (isOffer(project)) {
    return (
      <>
        <OfferBoard project={project} user={user} onChanged={onChanged} />
        {plansPart}
        <ProjectFiles project={project} user={user} data={files.data} err={files.err} reload={files.reload} title="Unterlagen (z. B. Leistungsverzeichnis, Angebote Großhändler)" />
      </>
    );
  }
  return (
    <>
      <ProjectBoard project={project} user={user} files={files.data} reloadFiles={files.reload} onChanged={onChanged}
        onOpenFolder={(folderId) => setJump({ folderId, seq: (jump?.seq || 0) + 1 })} />
      {plansPart}
      <ProjectFiles project={project} user={user} data={files.data} err={files.err} reload={files.reload} jump={jump} />
    </>
  );
}

export default function Projects({ user, selectedId, groups }: { user: User; selectedId?: number; groups: TradeGroup[] }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<(typeof emptyProject & { id?: number }) | null>(null);
  const [upload, setUpload] = useState<File | null>(null);
  const [blank, setBlank] = useState(false);
  const [err, setErr] = useState('');
  const mayManage = can(user, 'projects');
  const [leaders, setLeaders] = useState<{ id: number; displayName: string }[]>([]);
  useEffect(() => { if (edit && mayManage) api.get('/api/leaders').then(setLeaders).catch(() => {}); }, [!!edit]);

  const load = async () => {
    try { setProjects(await api.get('/api/projects')); } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, []);

  const [tab, setTab] = useState<ProjectStatus>('laufend');
  const selected = projects?.find((p) => p.id === selectedId) || null;
  // kleiner Reiter unter „Angebote“: offene oder abgelehnte
  const [offerSub, setOfferSub] = useState<'angebot' | 'abgelehnt'>('angebot');
  // ausgewählte Baustelle → passender Reiter
  useEffect(() => {
    if (!selected) return;
    setTab(tabOf(selected));
    if (isOffer(selected)) setOfferSub(statusOf(selected) as 'angebot' | 'abgelehnt');
  }, [selected?.id, selected?.status]);
  const q = search.trim().toLowerCase();
  const listStatus: ProjectStatus = tab === 'angebot' ? offerSub : tab;
  // beim Suchen: alle Reiter durchsuchen
  const filtered = useMemo(() => (projects || []).filter((p) =>
    q ? [p.name, p.number, p.customer, p.address].join(' ').toLowerCase().includes(q) : statusOf(p) === listStatus,
  ), [projects, q, listStatus]);
  const countOf = (s: ProjectStatus) => (projects || []).filter((p) => statusOf(p) === s).length;

  const setStatus = (p: Project, status: ProjectStatus, question: string) => {
    if (confirm(question)) action(() => api.put(`/api/projects/${p.id}/status`, { status }));
  };

  const saveProject = async () => {
    if (!edit) return;
    try {
      if (edit.id) {
        await api.put(`/api/projects/${edit.id}`, edit);
        const old = projects?.find((p) => p.id === edit.id);
        if (old && statusOf(old) !== edit.status) await api.put(`/api/projects/${edit.id}/status`, { status: edit.status });
      } else {
        const r = await api.post('/api/projects', edit);
        window.location.hash = `/baustelle/${r.id}`;
      }
      setEdit(null);
      load();
    } catch (e: any) { alert(e.message); }
  };

  const action = async (fn: () => Promise<any>) => { try { await fn(); await load(); } catch (e: any) { alert(e.message); } };

  const exportProjectCount = async () => {
    if (!selected) return;
    try {
      const plans = await api.get(`/api/projects/${selected.id}/plan-data`);
      await exportCountExcel(selected, plans, groups);
    } catch (e: any) { alert(e.message); }
  };

  return (
    <div className="projects-layout">
      <aside className="project-list">
        <div className="status-tabs">
          {TABS.map((t) => (
            <button key={t.key} className={`${tab === t.key && !q ? 'on' : ''} st-${t.key}`} onClick={() => { setTab(t.key); setSearch(''); }}>
              {t.icon} {t.label} <span className="st-count">{countOf(t.key)}</span>
            </button>
          ))}
        </div>
        {tab === 'angebot' && !q && (
          <div className="sub-tabs">
            <button className={offerSub === 'angebot' ? 'on' : ''} onClick={() => setOfferSub('angebot')}>Offen <span className="st-count">{countOf('angebot')}</span></button>
            <button className={`${offerSub === 'abgelehnt' ? 'on' : ''} st-abgelehnt`} onClick={() => setOfferSub('abgelehnt')}>❌ Abgelehnt <span className="st-count">{countOf('abgelehnt')}</span></button>
          </div>
        )}
        <div className="row">
          <input placeholder="Suchen (alle Angebote und Projekte) …" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {mayManage && tab !== 'fertig' && !(tab === 'angebot' && offerSub === 'abgelehnt') && (
          <button className="primary full" onClick={() => setEdit({ ...emptyProject, leaderId: user.id, status: tab })}>
            {tab === 'angebot' ? '+ Neues Angebot' : '+ Neues Projekt'}
          </button>
        )}
        {err && <div className="error">{err}</div>}
        {!projects && <p className="muted">Lade …</p>}
        {projects && filtered.length === 0 && <p className="muted">{q ? 'Nichts gefunden.' : listStatus === 'angebot' ? 'Keine offenen Angebote.' : listStatus === 'abgelehnt' ? 'Keine abgelehnten Angebote.' : listStatus === 'fertig' ? 'Noch keine fertigen Projekte.' : 'Keine laufenden Projekte.'}</p>}
        <ul>
          {filtered.map((p) => {
            const key = statusOf(p);
            const st = { key, ...STATUS_INFO[key] };
            return (
              <li key={p.id}>
                <a className={`project-item ${p.id === selectedId ? 'active' : ''} st-${st.key}`} href={`#/baustelle/${p.id}`}>
                  <span className="folder">{st.icon}</span>
                  <span>
                    <strong>{p.name}</strong>
                    <small>{[p.number, p.customer].filter(Boolean).join(' · ')}</small>
                    <small>{q ? `${st.label} · ` : ''}{key === 'abgelehnt' && p.statusAt ? `abgelehnt ${new Date(p.statusAt).toLocaleDateString('de-DE')} · ` : ''}{p.plans?.length || 0} {isOffer(p) ? 'Entwurfspläne' : 'Pläne'}</small>
                    {(p.openAuftraege || p.openMeldungen || p.openAngebot) && st.key !== 'fertig' ? (
                      <span className="open-badges">
                        {st.key === 'angebot' && !!p.openAngebot && <span className="ob angebot" title="fehlt noch fürs Angebot">📝 {p.openAngebot} fehlt</span>}
                        {st.key === 'laufend' && !!p.openAuftraege && <span className="ob auftrag" title="offene Aufträge vom Projektleiter">📋 {p.openAuftraege}</span>}
                        {st.key === 'laufend' && !!p.openMeldungen && <span className="ob meldung" title="offene Punkte von der Baustelle">🔧 {p.openMeldungen}</span>}
                      </span>
                    ) : null}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      </aside>

      <main className="project-detail">
        {!selected && <div className="empty-hint">Links ein Angebot oder Projekt auswählen{mayManage ? ' oder neu anlegen' : ''}.</div>}
        {selected && (
          <>
            {statusOf(selected) === 'fertig' && (
              <div className="status-banner fertig">✅ Projekt abgeschlossen{selected.statusAt ? ` am ${new Date(selected.statusAt).toLocaleDateString('de-DE')}` : ''}.
                {mayManage && <button className="small" onClick={() => setStatus(selected, 'laufend', `„${selected.name}“ wieder öffnen (zurück zu den laufenden Projekten)?`)}>Wieder öffnen</button>}
              </div>
            )}
            {statusOf(selected) === 'angebot' && (
              <div className="status-banner angebot">📝 Angebot – hier nur Entwurfspläne zum Zeichnen und Zählen fürs Angebot.
                {mayManage && <button className="small primary" onClick={() => setStatus(selected, 'laufend',
                  `Auftrag für „${selected.name}“ erhalten?\n\nAus dem Angebot wird ein Projekt: Es bekommt die Ordner, Aufträge, offene Punkte und Infos. Die Entwurfspläne bleiben erhalten.`)}>✓ Auftrag erhalten → Projekt</button>}
                {mayManage && <button className="small" onClick={() => setStatus(selected, 'abgelehnt',
                  `Angebot „${selected.name}“ wurde abgelehnt?\n\nEs wandert unter Angebote → „Abgelehnt“ und bleibt dort mit Plänen und Unterlagen erhalten.`)}>❌ Abgelehnt</button>}
              </div>
            )}
            {statusOf(selected) === 'abgelehnt' && (
              <div className="status-banner abgelehnt">❌ Angebot abgelehnt{selected.statusAt ? ` am ${new Date(selected.statusAt).toLocaleDateString('de-DE')}` : ''}.
                {mayManage && <button className="small" onClick={() => setStatus(selected, 'angebot', `„${selected.name}“ wieder als offenes Angebot führen?`)}>Wieder als Angebot öffnen</button>}
                {mayManage && <button className="small" onClick={() => setStatus(selected, 'laufend',
                  `Doch Auftrag für „${selected.name}“ erhalten?\n\nAus dem Angebot wird ein Projekt mit Ordnern, Aufträgen und Infos.`)}>✓ Doch Auftrag erhalten</button>}
              </div>
            )}
            <div className="detail-head">
              <div>
                <h2>{selected.name}</h2>
                <div className="muted">
                  {selected.number && <>Projekt-Nr. {selected.number} · </>}
                  {selected.customer && <>Kunde: {selected.customer} · </>}
                  {selected.address}
                </div>
                {selected.leaderName && <div className="muted">Projektleiter: <b>{selected.leaderName}</b></div>}
              </div>
              <div className="spacer" />
              <button onClick={exportProjectCount}>{isOffer(selected) ? 'Mengen fürs Angebot (Excel)' : 'Zählliste Baustelle (Excel)'}</button>
              {mayManage && statusOf(selected) === 'laufend' && (
                <button onClick={() => setStatus(selected, 'fertig', `„${selected.name}“ als fertig abschließen?\n\nEs wandert zu „Fertig“ und bleibt dort vollständig erhalten.`)}>✅ Fertig melden</button>
              )}
              {mayManage && <button onClick={() => setEdit({ id: selected.id, name: selected.name, number: selected.number, customer: selected.customer, address: selected.address, leaderId: selected.leaderId ?? null, status: statusOf(selected) })}>Bearbeiten</button>}
              {mayManage && (
                <button className="danger" onClick={() => {
                  if (confirm(`Baustelle „${selected.name}“ in den Papierkorb verschieben?\n(Die Daten bleiben gespeichert und können wiederhergestellt werden.)`)) {
                    action(() => api.del(`/api/projects/${selected.id}`)).then(() => { window.location.hash = '/'; });
                  }
                }}>Löschen</button>
              )}
            </div>

            <ProjectFolder key={selected.id} project={selected} user={user} onChanged={load} plansPart={<>
            <div className="plans-head plans-section">
              <h3>{isOffer(selected) ? 'Entwurfspläne' : 'Pläne'}</h3>
              {mayManage && (
                <span className="row">
                  <button onClick={() => setBlank(true)} title="Ohne Grundriss anfangen und Wände, Türen, Fenster und Treppen selbst zeichnen">+ Leerer Plan</button>
                  <label className="button primary" title="PDF-Grundriss – oder ein Bild (Foto, Scan, Skizze), es wird automatisch zum PDF">
                    + Plan hochladen (PDF oder Bild)
                    <input type="file" accept="application/pdf,.pdf,image/*" hidden onChange={async (e) => {
                      const f = e.target.files?.[0]; e.target.value = '';
                      if (!f) return;
                      if (!isImageFile(f)) { setUpload(f); return; }
                      // Bild → einseitiges PDF, dann wie ein normaler Plan
                      try { setUpload(await imageToPdf(f)); } catch (err: any) { alert('Das Bild konnte nicht umgewandelt werden: ' + (err?.message || err)); }
                    }} />
                  </label>
                </span>
              )}
            </div>
            {(selected.plans || []).length === 0 && <p className="muted">Noch keine Pläne. {mayManage ? 'Lade einen PDF-Grundriss oder ein Bild (Foto, Scan) hoch – oder lege einen leeren Plan an und zeichne den Grundriss selbst.' : ''}</p>}
            <div className="plan-grid">
              {(selected.plans || []).map((pl) => (
                <div key={pl.id} className="plan-card">
                  <a href={`#/plan/${pl.id}`} className="plan-open">
                    <span className="plan-icon">🗺️</span>
                    <strong>{pl.name}</strong>
                    <small>{pl.pdfName}{pl.pageIndex > 0 ? ` · Seite ${pl.pageIndex + 1}` : ''}</small>
                    <small>Geändert {fmtDate(pl.updatedAt)}{pl.updatedByName ? ` von ${pl.updatedByName}` : ''}</small>
                    {pl.lock && <span className="lock-badge">🔒 in Bearbeitung: {pl.lock.name}</span>}
                  </a>
                  {mayManage && (
                    <div className="plan-actions">
                      <button className="small" onClick={() => {
                        const n = prompt('Neuer Name für den Plan:', pl.name);
                        if (n && n.trim()) action(() => api.put(`/api/plans/${pl.id}`, { name: n.trim() }));
                      }}>Umbenennen</button>
                      <button className="small" onClick={() => action(() => api.post(`/api/plans/${pl.id}/duplicate`))}>Duplizieren</button>
                      <button className="small danger" onClick={() => {
                        if (confirm(`Plan „${pl.name}“ in den Papierkorb verschieben?`)) action(() => api.del(`/api/plans/${pl.id}`));
                      }}>Löschen</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
            </>} />
          </>
        )}
      </main>

      {edit && (
        <div className="modal-back" onClick={() => setEdit(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>{edit.id ? 'Bearbeiten' : edit.status === 'angebot' ? 'Neues Angebot' : 'Neues Projekt'}</h3>
            <label>Stand
              <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value as ProjectStatus })}>
                <option value="angebot">📝 Angebot (nur Entwurfspläne)</option>
                <option value="laufend">📁 Projekt (laufend)</option>
                {edit.id && <option value="abgelehnt">❌ Angebot abgelehnt</option>}
                {edit.id && <option value="fertig">✅ Fertig</option>}
              </select>
            </label>
            <label>Name / Bauvorhaben *<input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label>Projektnummer<input value={edit.number} onChange={(e) => setEdit({ ...edit, number: e.target.value })} /></label>
            <label>Kunde<input value={edit.customer} onChange={(e) => setEdit({ ...edit, customer: e.target.value })} /></label>
            <label>Adresse<textarea rows={2} value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></label>
            <label>Projektleiter
              <select value={edit.leaderId ?? ''} onChange={(e) => setEdit({ ...edit, leaderId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">– keiner –</option>
                {leaders.map((l) => <option key={l.id} value={l.id}>{l.displayName}</option>)}
              </select>
            </label>
            <div className="modal-buttons">
              <button onClick={() => setEdit(null)}>Abbrechen</button>
              <button className="primary" disabled={!edit.name.trim()} onClick={saveProject}>Speichern</button>
            </div>
          </div>
        </div>
      )}

      {upload && selected && (
        <UploadDialog file={upload} project={selected} onClose={() => setUpload(null)} onDone={() => { setUpload(null); load(); }} />
      )}
      {blank && selected && (
        <BlankPlanDialog project={selected} onClose={() => setBlank(false)} onDone={(id) => { setBlank(false); window.location.hash = `/plan/${id}`; }} />
      )}
    </div>
  );
}

// Papierformate in pt (hochkant: Breite × Höhe)
const PAPER: Record<string, [number, number]> = {
  A4: [595.28, 841.89], A3: [841.89, 1190.55], A2: [1190.55, 1683.78], A1: [1683.78, 2383.94], A0: [2383.94, 3370.39],
};

/** Leerer Plan: ein weißes Blatt im gewünschten Format wird als PDF erzeugt – darauf wird der Grundriss selbst gezeichnet */
function BlankPlanDialog({ project, onClose, onDone }: { project: Project; onClose: () => void; onDone: (planId: number) => void }) {
  const [name, setName] = useState('EG');
  const [paper, setPaper] = useState('A3');
  const [landscape, setLandscape] = useState(true);
  const [scale, setScale] = useState('50');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pw, ph] = PAPER[paper];
  const [w, h] = landscape ? [ph, pw] : [pw, ph];
  const n = Number(scale) || 0;
  const realM = (pt: number) => ((pt * 25.4) / 72 / 1000) * n;
  const fmt = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });

  const create = async () => {
    setBusy(true);
    try {
      const { PDFDocument } = await import('pdf-lib');
      const doc = await PDFDocument.create();
      doc.addPage([w, h]);
      doc.setTitle(`${project.name} – ${name}`);
      doc.setCreator('Elektroplaner');
      const bytes = await doc.save();
      const label = `Leerer Plan ${paper} ${landscape ? 'quer' : 'hoch'}`;
      const file = new File([bytes], `${label}.pdf`, { type: 'application/pdf' });
      const { file: stored } = await api.upload(`/api/projects/${project.id}/pdfs`, file, 'application/pdf');
      const r = await api.post(`/api/projects/${project.id}/plans`, { name: name.trim() || 'Plan', file: stored, pageIndex: 0, pdfName: label, massstab: n ? `1:${n}` : '' });
      onDone(r.id);
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Leerer Plan</h3>
        <p className="hint">Ohne Grundriss anfangen: unter „🧱 Bauteile“ Wände zeichnen (Länge eintippen), dann Türen, Fenster und Treppen einsetzen.</p>
        {err && <div className="error">{err}</div>}
        <label>Name<input autoFocus value={name} placeholder="z. B. EG, 1.OG, Wohnung links" onChange={(e) => setName(e.target.value)} /></label>
        <div className="two">
          <label>Papierformat
            <select value={paper} onChange={(e) => setPaper(e.target.value)}>
              {Object.keys(PAPER).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label>Ausrichtung
            <select value={landscape ? 'quer' : 'hoch'} onChange={(e) => setLandscape(e.target.value === 'quer')}>
              <option value="quer">quer</option>
              <option value="hoch">hoch</option>
            </select>
          </label>
        </div>
        <label>Maßstab
          <select value={scale} onChange={(e) => setScale(e.target.value)}>
            {['20', '25', '50', '75', '100', '200'].map((s) => <option key={s} value={s}>1:{s}</option>)}
          </select>
        </label>
        {n > 0 && <p className="hint">Auf das Blatt passen ca. <b>{fmt(realM(w))} × {fmt(realM(h))} m</b>.</p>}
        <div className="modal-buttons">
          <button onClick={onClose} disabled={busy}>Abbrechen</button>
          <button className="primary" disabled={busy || !name.trim()} onClick={create}>{busy ? 'Wird angelegt …' : 'Anlegen und öffnen'}</button>
        </div>
      </div>
    </div>
  );
}

interface PageChoice { index: number; thumb?: string; size: string; checked: boolean; name: string }

function UploadDialog({ file, project, onClose, onDone }: { file: File; project: Project; onClose: () => void; onDone: () => void }) {
  const [pages, setPages] = useState<PageChoice[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const baseName = file.name.replace(/\.pdf$/i, '');

  useEffect(() => {
    let cancel = false;
    (async () => {
      try {
        const doc = await loadPdf(await file.arrayBuffer());
        const n = doc.numPages;
        const list: PageChoice[] = [];
        for (let i = 0; i < n; i++) {
          const s = await pageSize(doc, i);
          list.push({ index: i, size: paperName(s.width, s.height), checked: n === 1, name: n === 1 ? baseName : `${baseName} – Seite ${i + 1}` });
        }
        if (!cancel) setPages([...list]);
        for (let i = 0; i < Math.min(n, 40); i++) {
          const thumb = await renderThumb(doc, i);
          if (cancel) return;
          list[i] = { ...list[i], thumb };
          setPages((cur) => (cur ? cur.map((p) => (p.index === i ? { ...p, thumb } : p)) : cur));
        }
      } catch (e: any) { if (!cancel) setErr('Das PDF konnte nicht gelesen werden: ' + e.message); }
    })();
    return () => { cancel = true; };
  }, [file]);

  const create = async () => {
    if (!pages) return;
    const chosen = pages.filter((p) => p.checked);
    if (!chosen.length) return;
    setBusy(true);
    try {
      const { file: stored } = await api.upload(`/api/projects/${project.id}/pdfs`, file, 'application/pdf');
      for (const p of chosen) {
        await api.post(`/api/projects/${project.id}/plans`, { name: p.name.trim() || `Seite ${p.index + 1}`, file: stored, pageIndex: p.index, pdfName: file.name });
      }
      onDone();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };

  return (
    <div className="modal-back">
      <div className="modal wide">
        <h3>PDF hochladen: {file.name}</h3>
        {err && <div className="error">{err}</div>}
        {!pages && !err && <p>PDF wird gelesen …</p>}
        {pages && (
          <>
            <p className="hint">{pages.length > 1 ? 'Wähle die Seiten aus, aus denen je ein Plan entstehen soll (z. B. EG, 1.OG), und gib ihnen einen Namen.' : 'Gib dem Plan einen Namen (z. B. „EG“ oder „1.OG“).'}</p>
            <div className="page-pick">
              {pages.map((p) => (
                <label key={p.index} className={`page-choice ${p.checked ? 'on' : ''}`}>
                  <div className="thumb">{p.thumb ? <img src={p.thumb} alt="" /> : <span>Seite {p.index + 1}</span>}</div>
                  <div className="row">
                    <input type="checkbox" checked={p.checked} onChange={(e) => setPages(pages.map((x) => (x.index === p.index ? { ...x, checked: e.target.checked } : x)))} />
                    <span>Seite {p.index + 1} · {p.size}</span>
                  </div>
                  <input value={p.name} onChange={(e) => setPages(pages.map((x) => (x.index === p.index ? { ...x, name: e.target.value, checked: true } : x)))} />
                </label>
              ))}
            </div>
          </>
        )}
        <div className="modal-buttons">
          <button onClick={onClose} disabled={busy}>Abbrechen</button>
          <button className="primary" disabled={busy || !pages?.some((p) => p.checked)} onClick={create}>
            {busy ? 'Wird hochgeladen …' : `${pages?.filter((p) => p.checked).length || 0} Plan/Pläne anlegen`}
          </button>
        </div>
      </div>
    </div>
  );
}
