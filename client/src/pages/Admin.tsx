import React, { useEffect, useState } from 'react';
import { api } from '../api';
import type { Article, Role, Settings, Template, TradeGroup, User } from '../types';
import MasterData from './MasterData';
import { can, ROLE_LABELS } from '../util';
import type { StructureEntry } from '../components/ProjectFiles';

export default function Admin({ user, groups, reloadGroups, articles, templates, reloadMaster }: {
  user: User; groups: TradeGroup[]; reloadGroups: () => void; articles: Article[]; templates: Template[]; reloadMaster: () => void;
}) {
  return (
    <div className="admin">
      <MasterData articles={articles} templates={templates} groups={groups} reload={reloadMaster} isAdmin={user.role === 'admin'} />
      <CompanySettings />
      {can(user, 'projects') && <FolderStructureSettings isAdmin={user.role === 'admin'} />}
      <GroupSettings groups={groups} reloadGroups={reloadGroups} isAdmin={user.role === 'admin'} />
      {can(user, 'users') && <UserSettings me={user} />}
      <div className="version-info">Elektroplaner Version {__BUILD__.version} · Stand {new Date(__BUILD__.builtAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</div>
    </div>
  );
}

function CompanySettings() {
  const [s, setS] = useState<Settings | null>(null);
  const [logoKey, setLogoKey] = useState(0);
  const [msg, setMsg] = useState('');
  useEffect(() => { api.get('/api/settings').then(setS).catch((e) => setMsg(e.message)); }, []);
  if (!s) return <section className="card"><h3>Firmendaten</h3><p>{msg || 'Lade …'}</p></section>;

  const save = async () => {
    try { await api.put('/api/settings', s); setMsg('Gespeichert.'); } catch (e: any) { setMsg(e.message); }
  };
  const uploadLogo = async (f: File) => {
    if (!/image\/(png|jpeg)/.test(f.type)) { alert('Bitte eine PNG- oder JPG-Datei wählen.'); return; }
    try { await api.upload('/api/settings/logo', f, f.type); setS({ ...s, hasLogo: true }); setLogoKey((k) => k + 1); } catch (e: any) { alert(e.message); }
  };

  return (
    <section className="card">
      <h3>Firmendaten für den Plankopf</h3>
      <label>Firmenname<input value={s.companyName || ''} onChange={(e) => setS({ ...s, companyName: e.target.value })} /></label>
      <label>Anschrift<textarea rows={2} value={s.companyAddress || ''} onChange={(e) => setS({ ...s, companyAddress: e.target.value })} /></label>
      <label>Telefon / E-Mail<input value={s.companyPhone || ''} onChange={(e) => setS({ ...s, companyPhone: e.target.value })} /></label>
      <div className="logo-row">
        <div className="logo-box">{s.hasLogo ? <img key={logoKey} src={`/api/settings/logo?k=${logoKey}`} alt="Logo" /> : <span className="muted">kein Logo</span>}</div>
        <label className="button">Logo hochladen (PNG/JPG)
          <input type="file" accept="image/png,image/jpeg" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadLogo(f); }} />
        </label>
      </div>
      <div className="row"><button className="primary" onClick={save}>Speichern</button><span className="muted">{msg}</span></div>
    </section>
  );
}

/** Ordner je Baustelle (Kacheln im Baustellenordner), z. B. 11_Kabellisten … 20_Schadensmeldung */
type StructureRow = StructureEntry & { /** von diesem Benutzer für sich geändert */ own?: boolean; std?: StructureEntry };
function FolderStructureSettings({ isAdmin }: { isAdmin: boolean }) {
  const [list, setList] = useState<StructureRow[] | null>(null);
  const [saved, setSaved] = useState<string>('');
  const [msg, setMsg] = useState('');
  const load = () => api.get('/api/folder-structure').then((l: StructureRow[]) => { setList(l); setSaved(JSON.stringify(l)); }).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);
  if (!list) return <section className="card"><h3>Ordner je Baustelle</h3><p>{msg || 'Lade …'}</p></section>;

  const dirty = JSON.stringify(list) !== saved;
  const set = (i: number, patch: Partial<StructureEntry>) => setList(list.map((e, j) => (j === i ? { ...e, ...patch } : e)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const l = [...list]; [l[i], l[j]] = [l[j], l[i]]; setList(l);
  };
  const save = async () => {
    try { const l = await api.put('/api/folder-structure', list); setList(l); setSaved(JSON.stringify(l)); setMsg(isAdmin ? 'Gespeichert.' : 'Gespeichert – nur für dich.'); } catch (e: any) { setMsg(e.message); }
  };
  const reset = async () => {
    if (!confirm('Deine Änderungen an den Ordnern verwerfen? Danach gilt wieder der Standard vom Administrator.')) return;
    try { const l = await api.del('/api/folder-structure/own'); setList(l); setSaved(JSON.stringify(l)); setMsg('Wieder Standard.'); } catch (e: any) { setMsg(e.message); }
  };

  return (
    <section className="card">
      <h3>Ordner je Baustelle</h3>
      <p className="hint">Diese Ordner bekommt jede Baustelle, im Baustellenordner erscheinen sie als <b>Kacheln</b> (Dateien darauf ziehen = ablegen).
        <b> Pflicht</b>: Kachel ist rot, solange nichts drin ist. <b>Foto</b>: Kachel bekommt den Kamera-Knopf.
        {isAdmin && ' Umbenennen hier benennt den Ordner in allen Baustellen mit um.'}</p>
      {!isAdmin && <p className="hint own-hint">Deine Änderungen hier gelten <b>nur für dich</b> und sind orange markiert. Ordner hinzufügen oder entfernen kann der Administrator.</p>}
      <div className="struct-list">
        {list.map((e, i) => (
          <div key={e.key} className={`struct-row ${e.own ? 'own-row' : ''}`}>
            <input className="struct-icon" value={e.icon} maxLength={4} onChange={(ev) => set(i, { icon: ev.target.value })} title="Zeichen für die Kachel" />
            <input className="struct-name" value={e.name} onChange={(ev) => set(i, { name: ev.target.value })} />
            <label className="check small"><input type="checkbox" checked={!!e.must} onChange={(ev) => set(i, { must: ev.target.checked || undefined })} /> Pflicht</label>
            <label className="check small"><input type="checkbox" checked={!!e.photo} onChange={(ev) => set(i, { photo: ev.target.checked || undefined })} /> Foto</label>
            <button className="small" disabled={i === 0} onClick={() => move(i, -1)} title="nach oben">↑</button>
            <button className="small" disabled={i === list.length - 1} onClick={() => move(i, 1)} title="nach unten">↓</button>
            {e.own && <span className="tag-changed" title={e.std ? `Standard: ${e.std.icon} ${e.std.name}` : undefined}>von dir geändert</span>}
            {e.own && e.std && <button className="small" title="Wieder wie im Standard (danach „Speichern“)" onClick={() => setList(list.map((x, j) => (j === i ? { ...e.std! } : x)))}>↺</button>}
            {isAdmin && <button className="small danger" title="Aus der Liste nehmen (vorhandene Ordner und Dateien bleiben)" onClick={() => {
              if (confirm(`„${e.name}“ aus der Liste nehmen?\nVorhandene Ordner und Dateien in den Baustellen bleiben erhalten.`)) setList(list.filter((_, j) => j !== i));
            }}>✕</button>}
          </div>
        ))}
      </div>
      <div className="row wrap" style={{ marginTop: 8 }}>
        {isAdmin && <button onClick={() => setList([...list, { key: 'k' + Date.now().toString(36), name: 'Neuer Ordner', icon: '📁' }])}>+ Ordner</button>}
        <button className="primary" disabled={!dirty} onClick={save}>Speichern</button>
        {!isAdmin && <button onClick={reset}>↺ Standard</button>}
        <button disabled={dirty} title="Bei bestehenden Baustellen fehlende Ordner anlegen" onClick={async () => {
          try { const r = await api.post('/api/folder-structure/apply'); setMsg(`${r.created} Ordner in den Baustellen angelegt.`); } catch (e: any) { setMsg(e.message); }
        }}>In allen Baustellen anlegen</button>
        <span className="muted">{msg}</span>
      </div>
    </section>
  );
}

function GroupSettings({ groups, reloadGroups, isAdmin }: { groups: TradeGroup[]; reloadGroups: () => void; isAdmin: boolean }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('#0077cc');
  const run = async (fn: () => Promise<any>) => { try { await fn(); reloadGroups(); } catch (e: any) { alert(e.message); } };
  return (
    <section className="card">
      <h3>Gruppen / Gewerke</h3>
      <p className="hint">Jede Gruppe hat eine <b>Linienfarbe</b> und auf Wunsch eine <b>Füllfarbe</b> für die gefüllten Flächen der Symbole
        (z. B. Beleuchtung: gelb mit rotem Rahmen). Betriebsmittel werden im Plan und im PDF so dargestellt.</p>
      {!isAdmin && <p className="hint own-hint">Änderst du hier Farbe oder Name, gilt das <b>nur für dich</b> (Plan und PDF) und ist orange markiert. Neue Gruppen gelten für alle. Löschen kann der Administrator.</p>}
      {isAdmin && <button className="full" onClick={() => {
        if (!confirm('Gruppenfarben wie in der CAD-Legende übernehmen?\n\nElektro (Installationen) blau · Beleuchtung gelb mit rotem Rahmen · Sicherheitsbeleuchtung grün · Netzwerk (Datentechnik) grün · BMA rot · EMA grün.\nFehlende Gruppen (Beleuchtung, Sicherheitsbeleuchtung) werden angelegt. Andere Gruppen bleiben, wie sie sind.')) return;
        run(async () => { const r = await api.post('/api/groups/cad-colors'); alert(`Fertig: ${r.changed} Gruppen umgefärbt, ${r.created} neu angelegt.\nNeu eingefügte Leuchten kommen automatisch in „Beleuchtung“; bereits gesetzte Betriebsmittel behalten ihre Gruppe.`); });
      }}>🎨 Farben wie CAD-Legende übernehmen</button>}
      <table className="table">
        <thead><tr><th>Linie</th><th>Name</th><th>Füllung</th><th></th></tr></thead>
        <tbody>
          {groups.map((g) => (
            <GroupRow key={g.id} g={g} onReset={() => run(() => api.del(`/api/groups/${g.id}/own`))} onSave={(n, c, f) => run(() => api.put(`/api/groups/${g.id}`, { name: n, color: c, fill: f }))}
              onDelete={isAdmin ? () => { if (confirm(`Gruppe „${g.name}“ löschen? Betriebsmittel dieser Gruppe werden danach „ohne Gruppe“ angezeigt.`)) run(() => api.del(`/api/groups/${g.id}`)); } : undefined} />
          ))}
        </tbody>
      </table>
      <div className="row">
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        <input placeholder="Neue Gruppe, z. B. Photovoltaik" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="primary" disabled={!name.trim()} onClick={() => run(() => api.post('/api/groups', { name, color })).then(() => setName(''))}>Hinzufügen</button>
      </div>
    </section>
  );
}

function GroupRow({ g, onSave, onDelete, onReset }: { g: TradeGroup; onSave: (n: string, c: string, f: string) => void; onDelete?: () => void; onReset: () => void }) {
  const [n, setN] = useState(g.name);
  const [c, setC] = useState(g.color);
  const [f, setF] = useState(g.fill || '');
  useEffect(() => { setN(g.name); setC(g.color); setF(g.fill || ''); }, [g.name, g.color, g.fill]);
  const dirty = n !== g.name || c !== g.color || f !== (g.fill || '');
  return (
    <tr className={g.own ? 'own-row' : ''}>
      <td><input type="color" value={c} onChange={(e) => setC(e.target.value)} title="Linienfarbe" /></td>
      <td><input value={n} onChange={(e) => setN(e.target.value)} />
        {g.own && g.std && <div className="own-note"><span className="tag-changed">von dir geändert</span> Standard: <span className="swatch" style={{ background: g.std.color }} />{g.std.fill && <span className="swatch" style={{ background: g.std.fill }} />} {g.std.name}</div>}</td>
      <td className="nowrap">
        <label className="check small" title="Gefüllte Flächen der Symbole in eigener Farbe (sonst in der Linienfarbe)">
          <input type="checkbox" checked={!!f} onChange={(e) => setF(e.target.checked ? '#ffe680' : '')} /> eigene
        </label>
        {f && <input type="color" value={f} onChange={(e) => setF(e.target.value)} title="Füllfarbe" />}
      </td>
      <td className="nowrap">
        {dirty && <button className="small primary" onClick={() => onSave(n, c, f)}>Speichern</button>}
        {g.own && !dirty && <button className="small" onClick={onReset} title="Meine Änderung verwerfen">↺ Standard</button>}
        {onDelete && <button className="small danger" onClick={onDelete}>Löschen</button>}
      </td>
    </tr>
  );
}

const ROLES: Role[] = ['admin', 'buero', 'monteur_plus', 'monteur'];

function UserSettings({ me }: { me: User }) {
  const [users, setUsers] = useState<(User & { active: number })[]>([]);
  const [form, setForm] = useState({ username: '', displayName: '', role: 'monteur' as Role, password: '' });
  const load = () => api.get('/api/users').then(setUsers).catch((e) => alert(e.message));
  useEffect(() => { load(); }, []);
  const run = async (fn: () => Promise<any>) => { try { await fn(); load(); } catch (e: any) { alert(e.message); } };

  return (
    <section className="card">
      <h3>Benutzer</h3>
      <div className="hint">
        <b>Büro</b>: alles bearbeiten, Baustellen anlegen; Änderungen an Symbolen, Gruppen und Ordnern gelten nur für den Benutzer selbst (der Admin ändert für alle). <b>Monteur (Einfügen)</b>: darf Betriebsmittel/Texte einfügen – diese werden orange markiert, bis das Büro sie prüft.
        <b> Monteur (Einfügen + Löschen)</b>: darf zusätzlich löschen – Löschungen werden ebenfalls nur markiert. Monteure dürfen keine Baustellen anlegen.
        Jeder frühere Stand bleibt als Version erhalten.
      </div>
      <table className="table">
        <thead><tr><th>Name</th><th>Benutzername</th><th>Rolle</th><th>Aktiv</th><th></th></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className={u.active ? '' : 'inactive'}>
              <td>{u.displayName}</td>
              <td>{u.username}</td>
              <td>
                <select value={u.role} disabled={u.id === me.id} onChange={(e) => run(() => api.put(`/api/users/${u.id}`, { role: e.target.value }))}>
                  {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                </select>
              </td>
              <td><input type="checkbox" checked={!!u.active} disabled={u.id === me.id} onChange={(e) => run(() => api.put(`/api/users/${u.id}`, { active: e.target.checked }))} /></td>
              <td><button className="small" onClick={() => {
                const pw = prompt(`Neues Passwort für ${u.displayName} (mind. 6 Zeichen):`);
                if (pw) run(() => api.put(`/api/users/${u.id}`, { password: pw }));
              }}>Passwort ändern</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4>Neuer Benutzer</h4>
      <div className="form-grid">
        <input placeholder="Anzeigename" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
        <input placeholder="Benutzername" autoCapitalize="none" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
        </select>
        <input placeholder="Start-Passwort" type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <button className="primary" disabled={!form.username || form.password.length < 6}
          onClick={() => run(() => api.post('/api/users', form)).then(() => setForm({ username: '', displayName: '', role: 'monteur', password: '' }))}>Anlegen</button>
      </div>
    </section>
  );
}
