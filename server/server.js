// Elektroplaner – Server
// Startet mit:  npm start   (danach im Browser: http://localhost:3000)
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { db, DATA_DIR, PDF_DIR, FILES_DIR, now, CAD_GROUP_COLORS } from './db.js';
import { scheduleBackups } from './backup.js';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const LOCK_TIMEOUT_MS = 90_000; // Sperre verfällt, wenn 90 s kein Lebenszeichen kommt
const CLIENT_DIR = path.resolve('client', 'dist');
const SESSION_DAYS = 30;
// Online-Betrieb hinter dem HTTPS-Vorschaltserver (Caddy): PUBLIC=1
const PUBLIC = process.env.PUBLIC === '1';
const VERSION = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(CLIENT_DIR, 'version.json'), 'utf8')); } catch { return { version: 'dev', builtAt: '' }; }
})();

app.disable('x-powered-by');
if (PUBLIC) app.set('trust proxy', 1);

// Sicherheits-Header (Schutz vor Einbetten in fremde Seiten, Skripten von fremden Servern usw.)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "font-src 'self' data:", "worker-src 'self' blob:", "connect-src 'self'",
    "object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'",
  ].join('; '));
  if (PUBLIC) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  // Programmdaten nie aus dem Zwischenspeicher, damit Updates sofort ankommen (Dateien in /assets haben eindeutige Namen)
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});

app.use(express.json({ limit: '100mb' }));

// ---------------------------------------------------------------- Schutz gegen Passwort-Raten
// je IP höchstens 10 Fehlversuche in 15 Minuten, je Benutzername höchstens 20
const loginFails = new Map(); // key -> { n, until }
const FAIL_WINDOW = 15 * 60_000;
function loginBlocked(keys) {
  const t = Date.now();
  return keys.some(([k, max]) => { const e = loginFails.get(k); return e && e.until > t && e.n >= max; });
}
function loginFailed(keys) {
  const t = Date.now();
  for (const [k] of keys) {
    const e = loginFails.get(k);
    if (!e || e.until < t) loginFails.set(k, { n: 1, until: t + FAIL_WINDOW });
    else e.n++;
  }
}
setInterval(() => { const t = Date.now(); for (const [k, e] of loginFails) if (e.until < t) loginFails.delete(k); }, 60_000).unref();

// ---------------------------------------------------------------- Rollen
const ROLE_PERMS = {
  admin: ['users', 'projects', 'edit', 'delete', 'review'],
  buero: ['projects', 'edit', 'delete', 'review'],
  monteur_plus: ['insert', 'delete'],
  monteur: ['insert'],
};
const ROLES = Object.keys(ROLE_PERMS);
const can = (u, p) => !!u && (ROLE_PERMS[u.role] || []).includes(p);

// ---------------------------------------------------------------- Hilfen
class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const wrap = (fn) => (req, res, next) => {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.catch === 'function') r.catch(next);
  } catch (e) { next(e); }
};

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const calc = crypto.scryptSync(pw, salt, 64);
  const want = Buffer.from(hash, 'hex');
  return want.length === calc.length && crypto.timingSafeEqual(calc, want);
}
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function currentUser(req) {
  const t = parseCookies(req).ep_session;
  if (!t) return null;
  // Sitzungen laufen nach SESSION_DAYS Tagen ab (auch auf dem Server, nicht nur im Browser)
  const minDate = new Date(Date.now() - SESSION_DAYS * 86_400_000).toISOString();
  const u = db.prepare(`SELECT u.id, u.username, u.display_name AS displayName, u.role
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND u.active = 1 AND s.created_at > ?`).get(t, minDate);
  return u ? { ...u } : null;
}
const cookieFlags = () => `HttpOnly; Path=/; SameSite=Lax${PUBLIC ? '; Secure' : ''}`;
function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId, now());
  res.setHeader('Set-Cookie', `ep_session=${token}; ${cookieFlags()}; Max-Age=${60 * 60 * 24 * SESSION_DAYS}`);
}
// abgelaufene Sitzungen aufräumen
setInterval(() => {
  db.prepare('DELETE FROM sessions WHERE created_at < ?').run(new Date(Date.now() - SESSION_DAYS * 86_400_000).toISOString());
}, 6 * 3600_000).unref();
const auth = (perm) => (req, res, next) => {
  const u = currentUser(req);
  if (!u) return res.status(401).json({ error: 'Bitte anmelden.' });
  if (perm && !can(u, perm)) return res.status(403).json({ error: 'Dafür fehlt die Berechtigung.' });
  req.user = u;
  next();
};
const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const intParam = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Ungültige ID');
  return n;
};

const EMPTY_PLAN = JSON.stringify({ v: 1, items: [], layers: {}, meta: {} });

function getPlan(id) {
  const p = db.prepare('SELECT * FROM plans WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!p) throw new HttpError(404, 'Plan nicht gefunden');
  return { ...p };
}
function getProject(id) {
  const p = db.prepare('SELECT * FROM projects WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!p) throw new HttpError(404, 'Baustelle nicht gefunden');
  return { ...p };
}
function userName(id) {
  if (!id) return '';
  return db.prepare('SELECT display_name FROM users WHERE id = ?').get(id)?.display_name || '?';
}
function lockInfo(plan) {
  if (!plan.locked_by || !plan.locked_at) return null;
  if (Date.now() - Date.parse(plan.locked_at) > LOCK_TIMEOUT_MS) return null;
  return { userId: plan.locked_by, name: userName(plan.locked_by), since: plan.locked_since };
}
// Versionsstand sichern (nur wenn sich seit der letzten Version etwas geändert hat)
function snapshot(plan, userId, reason, force = false) {
  const last = db.prepare('SELECT data FROM plan_versions WHERE plan_id = ? ORDER BY id DESC LIMIT 1').get(plan.id);
  if (last && last.data === plan.data) return;
  if (!last && !force) {
    // noch ganz leerer Plan: nichts zu sichern („Wie eingelesen“ gibt es ohnehin)
    try {
      const d = JSON.parse(plan.data);
      const m = d.meta || {};
      const empty = !(d.items || []).length && !(m.styleLayers || []).length && !Object.keys(m.pdfLayers || {}).length;
      if (empty) return;
    } catch { /* trotzdem sichern */ }
  }
  db.prepare('INSERT INTO plan_versions (plan_id, data, created_at, created_by, reason) VALUES (?, ?, ?, ?, ?)')
    .run(plan.id, plan.data, now(), userId, reason);
}
function planSummary(p) {
  return {
    id: p.id, name: p.name, pageIndex: p.page_index, pdfName: p.pdf_name,
    updatedAt: p.updated_at || p.created_at, updatedByName: userName(p.updated_by), lock: lockInfo(p),
  };
}

// ---------------------------------------------------------------- Anmeldung
/** Symbole, die in älteren Plänen einmal um 180° nachgedreht werden (siehe db.js) */
function symbolTurn() {
  try { return JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'symbolTurn'").get()?.value || '[]'); } catch { return []; }
}
app.get('/api/auth/status', wrap((req, res) => {
  const n = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  res.json({ needsSetup: n === 0, needsSetupKey: n === 0 && !!process.env.SETUP_KEY, user: currentUser(req), symbolTurn: symbolTurn() });
}));

// Programmversion (für „Neue Version verfügbar“ und die Anzeige in der Verwaltung)
app.get('/api/version', (req, res) => res.json(VERSION));

app.post('/api/auth/setup', wrap((req, res) => {
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) throw new HttpError(400, 'Einrichtung ist bereits erfolgt.');
  // Online: das erste Konto darf nur mit dem Einrichtungs-Schlüssel angelegt werden (sonst könnte es jeder tun)
  if (process.env.SETUP_KEY && String(req.body.setupKey || '') !== process.env.SETUP_KEY) throw new HttpError(403, 'Einrichtungs-Schlüssel fehlt oder ist falsch.');
  const username = str(req.body.username, 50).toLowerCase();
  const displayName = str(req.body.displayName, 100) || username;
  const password = String(req.body.password || '');
  if (!username || password.length < 6) throw new HttpError(400, 'Benutzername und Passwort (mind. 6 Zeichen) angeben.');
  const r = db.prepare('INSERT INTO users (username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(username, displayName, hashPassword(password), 'admin', now());
  createSession(res, Number(r.lastInsertRowid));
  res.json({ ok: true });
}));

app.post('/api/auth/login', wrap((req, res) => {
  const username = str(req.body.username, 50).toLowerCase();
  const keys = [[`ip:${req.ip}`, 10], [`user:${username}`, 20]];
  if (loginBlocked(keys)) throw new HttpError(429, 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.');
  const u = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(username);
  if (!u || !verifyPassword(String(req.body.password || ''), u.password_hash)) {
    loginFailed(keys);
    throw new HttpError(401, 'Benutzername oder Passwort falsch.');
  }
  createSession(res, u.id);
  res.json({ ok: true });
}));

app.post('/api/auth/logout', wrap((req, res) => {
  const t = parseCookies(req).ep_session;
  if (t) db.prepare('DELETE FROM sessions WHERE token = ?').run(t);
  res.setHeader('Set-Cookie', `ep_session=; ${cookieFlags()}; Max-Age=0`);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Benutzer
app.get('/api/users', auth('users'), wrap((req, res) => {
  res.json(db.prepare('SELECT id, username, display_name AS displayName, role, active FROM users ORDER BY display_name').all());
}));

app.post('/api/users', auth('users'), wrap((req, res) => {
  const username = str(req.body.username, 50).toLowerCase();
  const displayName = str(req.body.displayName, 100) || username;
  const role = String(req.body.role);
  const password = String(req.body.password || '');
  if (!username) throw new HttpError(400, 'Benutzername fehlt.');
  if (!ROLES.includes(role)) throw new HttpError(400, 'Unbekannte Rolle.');
  if (password.length < 6) throw new HttpError(400, 'Passwort muss mind. 6 Zeichen haben.');
  if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) throw new HttpError(400, 'Benutzername ist schon vergeben.');
  db.prepare('INSERT INTO users (username, display_name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(username, displayName, hashPassword(password), role, now());
  res.json({ ok: true });
}));

app.put('/api/users/:id', auth('users'), wrap((req, res) => {
  const id = intParam(req.params.id);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!u) throw new HttpError(404, 'Benutzer nicht gefunden');
  const role = req.body.role ?? u.role;
  const active = req.body.active === undefined ? u.active : (req.body.active ? 1 : 0);
  if (!ROLES.includes(role)) throw new HttpError(400, 'Unbekannte Rolle.');
  if (id === req.user.id && (role !== 'admin' || !active)) throw new HttpError(400, 'Du kannst dir selbst die Admin-Rechte nicht entziehen.');
  db.prepare('UPDATE users SET display_name = ?, role = ?, active = ? WHERE id = ?')
    .run(str(req.body.displayName, 100) || u.display_name, role, active, id);
  if (req.body.password) {
    if (String(req.body.password).length < 6) throw new HttpError(400, 'Passwort muss mind. 6 Zeichen haben.');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(req.body.password)), id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND user_id != ?').run(id, req.user.id);
  }
  if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Baustellen
app.get('/api/projects', auth(), wrap((req, res) => {
  const projects = db.prepare('SELECT * FROM projects WHERE deleted_at IS NULL ORDER BY created_at DESC').all();
  const plans = db.prepare('SELECT * FROM plans WHERE deleted_at IS NULL ORDER BY created_at').all();
  // offene Punkte je Baustelle (für die Zahl in der Liste)
  const open = new Map(db.prepare(`SELECT project_id, kind, COUNT(*) AS n FROM project_tasks
    WHERE deleted_at IS NULL AND done_at IS NULL GROUP BY project_id, kind`).all().map((r) => [`${r.project_id}:${r.kind}`, r.n]));
  res.json(projects.map((p) => ({
    id: p.id, name: p.name, number: p.number, customer: p.customer, address: p.address, createdAt: p.created_at,
    leaderId: p.leader_id || null, leaderName: userName(p.leader_id),
    openAuftraege: open.get(`${p.id}:auftrag`) || 0, openMeldungen: open.get(`${p.id}:meldung`) || 0,
    openAngebot: open.get(`${p.id}:angebot`) || 0,
    status: PROJECT_STATUS.includes(p.status) ? p.status : 'laufend', statusAt: p.status_at || null,
    plans: plans.filter((pl) => pl.project_id === p.id).map(planSummary),
  })));
}));

/** Angebot → Projekt (laufend) → fertig; oder Angebot → abgelehnt */
const PROJECT_STATUS = ['angebot', 'abgelehnt', 'laufend', 'fertig'];
const isOffer = (s) => s === 'angebot' || s === 'abgelehnt';
app.put('/api/projects/:id/status', auth('projects'), wrap((req, res) => {
  const p = getProject(intParam(req.params.id));
  const status = String(req.body.status);
  if (!PROJECT_STATUS.includes(status)) throw new HttpError(400, 'Unbekannter Stand.');
  db.prepare('UPDATE projects SET status = ?, status_at = ? WHERE id = ?').run(status, now(), p.id);
  // aus dem Angebot wird ein Projekt: Ordnerstruktur anlegen
  if (!isOffer(status)) for (const s of getStructure()) standardFolder(p.id, s.key, req.user.id);
  res.json({ ok: true });
}));

/** Projektleiter: nur aktive Büro-/Admin-Benutzer */
function leaderIn(v) {
  if (v === null || v === undefined || v === '' || v === 0) return null;
  const u = db.prepare("SELECT id FROM users WHERE id = ? AND active = 1 AND role IN ('admin', 'buero')").get(Number(v));
  if (!u) throw new HttpError(400, 'Projektleiter nicht gefunden.');
  return u.id;
}
app.get('/api/leaders', auth('projects'), wrap((req, res) => {
  res.json(db.prepare("SELECT id, display_name AS displayName FROM users WHERE active = 1 AND role IN ('admin', 'buero') ORDER BY display_name COLLATE NOCASE").all());
}));

app.post('/api/projects', auth('projects'), wrap((req, res) => {
  const name = str(req.body.name, 200);
  if (!name) throw new HttpError(400, 'Name der Baustelle fehlt.');
  const status = req.body.status === 'angebot' ? 'angebot' : 'laufend';
  const r = db.prepare('INSERT INTO projects (name, number, customer, address, leader_id, status, status_at, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(name, str(req.body.number, 100), str(req.body.customer, 200), str(req.body.address, 500), leaderIn(req.body.leaderId), status, now(), now(), req.user.id);
  const id = Number(r.lastInsertRowid);
  // Ordnerstruktur (11_Kabellisten …) gleich anlegen – Angebote bekommen sie erst, wenn der Auftrag kommt
  if (status !== 'angebot') for (const s of getStructure()) standardFolder(id, s.key, req.user.id);
  res.json({ id });
}));

app.put('/api/projects/:id', auth('projects'), wrap((req, res) => {
  const p = getProject(intParam(req.params.id));
  const leader = 'leaderId' in req.body ? leaderIn(req.body.leaderId) : p.leader_id;
  db.prepare('UPDATE projects SET name = ?, number = ?, customer = ?, address = ?, leader_id = ? WHERE id = ?')
    .run(str(req.body.name, 200) || p.name, str(req.body.number, 100), str(req.body.customer, 200), str(req.body.address, 500), leader, p.id);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Baustellenordner: Infos, Aufträge, Meldungen
// Aufträge (vom Projektleiter an die Monteure): anlegen/ändern/löschen nur Büro und Admin, abhaken dürfen alle.
// Meldungen (von der Baustelle, „was noch fehlt“): anlegen dürfen alle; ändern/löschen der Verfasser oder Büro/Admin; abhaken dürfen alle.
// Angebot (kind 'angebot'): „Was fehlt noch fürs Angebot“ – nur Büro/Admin, tag = von wem (Auftraggeber, Großhändler, intern)
const TASK_KINDS = ['auftrag', 'meldung', 'angebot'];
const TASK_TAGS = ['', 'auftraggeber', 'grosshandel', 'intern'];
const taskOut = (t) => ({
  id: t.id, kind: t.kind, text: t.text, important: !!t.important, tag: t.tag || '',
  createdAt: t.created_at, createdBy: t.created_by, createdByName: userName(t.created_by),
  doneAt: t.done_at || null, doneByName: userName(t.done_by),
});
function getTask(id) {
  const t = db.prepare('SELECT * FROM project_tasks WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!t) throw new HttpError(404, 'Eintrag nicht gefunden');
  getProject(t.project_id);
  return { ...t };
}
const mayEditTask = (u, t) => can(u, 'projects') || (t.kind === 'meldung' && t.created_by === u.id);

/** feste Felder der „Wichtigen Infos“ (Reihenfolge und Beschriftung legt die Oberfläche fest) */
const INFO_FIELDS = ['zufahrt', 'ansprechName', 'ansprechTel', 'bauleiterName', 'bauleiterTel', 'kundeTel',
  'schluessel', 'baustrom', 'arbeitszeit', 'lager'];
const parseFields = (s) => { try { const o = JSON.parse(s || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };

app.get('/api/projects/:id/board', auth(), wrap((req, res) => {
  const p = getProject(intParam(req.params.id));
  const tasks = db.prepare('SELECT * FROM project_tasks WHERE project_id = ? AND deleted_at IS NULL ORDER BY done_at IS NOT NULL, important DESC, created_at DESC').all(p.id);
  res.json({
    info: p.info || '', fields: parseFields(p.info_fields), address: p.address, customer: p.customer,
    infoUpdatedAt: p.info_updated_at || null, infoUpdatedByName: userName(p.info_updated_by),
    leaderName: userName(p.leader_id),
    offerNotes: p.offer_notes || '', offerNotesAt: p.offer_notes_at || null, offerNotesByName: userName(p.offer_notes_by),
    tasks: tasks.map(taskOut),
  });
}));

// Notizen fürs Angebot (frei, steht ganz oben im Angebot)
app.put('/api/projects/:id/offer-notes', auth('projects'), wrap((req, res) => {
  const p = getProject(intParam(req.params.id));
  db.prepare('UPDATE projects SET offer_notes = ?, offer_notes_at = ?, offer_notes_by = ? WHERE id = ?')
    .run(String(req.body.notes ?? '').slice(0, 20000), now(), req.user.id, p.id);
  res.json({ ok: true });
}));

app.put('/api/projects/:id/info', auth('projects'), wrap((req, res) => {
  const p = getProject(intParam(req.params.id));
  const fields = {};
  const inFields = req.body.fields && typeof req.body.fields === 'object' ? req.body.fields : parseFields(p.info_fields);
  for (const k of INFO_FIELDS) { const v = str(inFields[k], 300); if (v) fields[k] = v; }
  // Standort = Adresse der Baustelle
  const address = 'address' in req.body ? str(req.body.address, 500) : p.address;
  db.prepare('UPDATE projects SET info = ?, info_fields = ?, address = ?, info_updated_at = ?, info_updated_by = ? WHERE id = ?')
    .run(String(req.body.info ?? p.info ?? '').slice(0, 5000), JSON.stringify(fields), address, now(), req.user.id, p.id);
  res.json({ ok: true });
}));

app.post('/api/projects/:id/tasks', auth(), wrap((req, res) => {
  const p = getProject(intParam(req.params.id));
  const kind = String(req.body.kind);
  if (!TASK_KINDS.includes(kind)) throw new HttpError(400, 'Unbekannte Art.');
  if (kind !== 'meldung' && !can(req.user, 'projects')) throw new HttpError(403, 'Das kann nur das Büro (Projektleiter) eintragen.');
  const text = String(req.body.text ?? '').trim().slice(0, 2000);
  if (!text) throw new HttpError(400, 'Text fehlt.');
  const tag = TASK_TAGS.includes(req.body.tag) ? req.body.tag : '';
  const r = db.prepare('INSERT INTO project_tasks (project_id, kind, text, important, tag, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(p.id, kind, text, req.body.important ? 1 : 0, tag, now(), req.user.id);
  res.json({ id: Number(r.lastInsertRowid) });
}));

app.put('/api/tasks/:id', auth(), wrap((req, res) => {
  const t = getTask(intParam(req.params.id));
  if (t.kind === 'angebot' && !can(req.user, 'projects')) throw new HttpError(403, 'Angebots-Punkte bearbeitet nur das Büro.');
  if ('text' in req.body || 'important' in req.body || 'tag' in req.body) {
    if (!mayEditTask(req.user, t)) throw new HttpError(403, 'Ändern darf nur, wer den Eintrag geschrieben hat, oder das Büro.');
    const text = 'text' in req.body ? String(req.body.text ?? '').trim().slice(0, 2000) || t.text : t.text;
    const important = 'important' in req.body ? (req.body.important ? 1 : 0) : t.important;
    const tag = 'tag' in req.body && TASK_TAGS.includes(req.body.tag) ? req.body.tag : t.tag;
    db.prepare('UPDATE project_tasks SET text = ?, important = ?, tag = ? WHERE id = ?').run(text, important, tag, t.id);
  }
  if ('done' in req.body) {
    if (req.body.done) db.prepare('UPDATE project_tasks SET done_at = ?, done_by = ? WHERE id = ?').run(now(), req.user.id, t.id);
    else db.prepare('UPDATE project_tasks SET done_at = NULL, done_by = NULL WHERE id = ?').run(t.id);
  }
  res.json({ ok: true });
}));

app.delete('/api/tasks/:id', auth(), wrap((req, res) => {
  const t = getTask(intParam(req.params.id));
  if (!mayEditTask(req.user, t)) throw new HttpError(403, 'Löschen darf nur, wer den Eintrag geschrieben hat, oder das Büro.');
  db.prepare('UPDATE project_tasks SET deleted_at = ? WHERE id = ?').run(now(), t.id);
  res.json({ ok: true });
}));

// Löschen = in den Papierkorb (Daten bleiben in der Datenbank erhalten)
app.delete('/api/projects/:id', auth('projects'), wrap((req, res) => {
  const p = getProject(intParam(req.params.id));
  db.prepare('UPDATE projects SET deleted_at = ? WHERE id = ?').run(now(), p.id);
  res.json({ ok: true });
}));

// PDF-Datei hochladen (einmal), danach können daraus ein oder mehrere Pläne (Seiten) angelegt werden
app.post('/api/projects/:id/pdfs', auth('projects'),
  express.raw({ type: 'application/pdf', limit: '300mb' }),
  wrap((req, res) => {
    getProject(intParam(req.params.id));
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length < 5 || buf.subarray(0, 5).toString() !== '%PDF-') {
      throw new HttpError(400, 'Die Datei ist kein gültiges PDF.');
    }
    const file = `${crypto.randomUUID()}.pdf`;
    fs.writeFileSync(path.join(PDF_DIR, file), buf);
    res.json({ file });
  }));

app.post('/api/projects/:id/plans', auth('projects'), wrap((req, res) => {
  const project = getProject(intParam(req.params.id));
  const file = String(req.body.file || '');
  if (!/^[0-9a-f-]{36}\.pdf$/.test(file) || !fs.existsSync(path.join(PDF_DIR, file))) throw new HttpError(400, 'PDF-Datei nicht gefunden.');
  const name = str(req.body.name, 200) || 'Plan';
  const pageIndex = Math.max(0, Number(req.body.pageIndex) || 0);
  // Leerer Plan (ohne Grundriss): Maßstab gleich mitgeben
  const massstab = /^1:\d+([.,]\d+)?$/.test(String(req.body.massstab || '')) ? String(req.body.massstab) : '';
  const data = massstab ? JSON.stringify({ v: 1, items: [], layers: {}, meta: { massstab } }) : EMPTY_PLAN;
  const r = db.prepare('INSERT INTO plans (project_id, name, pdf_file, pdf_name, page_index, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(project.id, name, file, str(req.body.pdfName, 300), pageIndex, data, now());
  res.json({ id: Number(r.lastInsertRowid) });
}));

// Alle Plandaten einer Baustelle (für die Gesamtzählung)
app.get('/api/projects/:id/plan-data', auth(), wrap((req, res) => {
  const project = getProject(intParam(req.params.id));
  const plans = db.prepare('SELECT id, name, data FROM plans WHERE project_id = ? AND deleted_at IS NULL ORDER BY created_at').all(project.id);
  res.json(plans.map((p) => ({ id: p.id, name: p.name, data: JSON.parse(p.data) })));
}));

// ---------------------------------------------------------------- Dateien und Ordner je Baustelle
// Alle angemeldeten Benutzer dürfen ansehen und hochladen (z. B. Monteur: Baustellenfotos).
// Ordner anlegen, umbenennen, verschieben und löschen: Büro und Administrator.
// Löschen = Papierkorb: Die Datei bleibt im Ordner „daten/dateien“ erhalten.
const FILE_TYPES = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff', bmp: 'image/bmp',
  txt: 'text/plain', csv: 'text/csv', rtf: 'application/rtf',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet',
  dwg: 'application/acad', dxf: 'application/dxf', zip: 'application/zip', msg: 'application/vnd.ms-outlook', eml: 'message/rfc822',
  mp4: 'video/mp4', mov: 'video/quicktime', m4a: 'audio/mp4', mp3: 'audio/mpeg',
};
/** diese Arten öffnen direkt im Browser, alles andere wird heruntergeladen */
const INLINE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'text/plain', 'video/mp4', 'video/quicktime', 'audio/mp4', 'audio/mpeg']);
/** feste Ordner jeder Baustelle – dorthin kann jeder direkt hochladen („📋 Prüfprotokoll“ …) */
// Die Ordnerstruktur ist in der Verwaltung einstellbar (Einstellung 'folderStructure').
// key = feste Kennung (bleibt beim Umbenennen), must = rot, solange leer, photo = Kachel mit Kamera-Knopf
const DEFAULT_STRUCTURE = [
  { key: 's11', name: '11_Kabellisten, Leistungsberechnung', icon: '📊' },
  { key: 's12', name: '12_Verteilerplanung', icon: '🗄️' },
  { key: 's13', name: '13_Bauzeitenplanung', icon: '📅' },
  { key: 's14', name: '14_Tech Unterlagen, Datenblätter', icon: '📘' },
  { key: 's15', name: '15_Regieberichte, Tagesberichte', icon: '🕒' },
  { key: 's16', name: '16_Aufmass', icon: '📏' },
  { key: 's17', name: '17_Allg. Messprotokolle', icon: '📋', must: true },
  { key: 's18', name: '18_Bilder', icon: '📷', photo: true },
  { key: 's19', name: '19_Schemen', icon: '⚡' },
  { key: 's20', name: '20_Schadensmeldung', icon: '⚠️' },
];
function getStructure() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'folderStructure'").get();
  try { const v = row?.value ? JSON.parse(row.value) : null; if (Array.isArray(v)) return v; } catch { /* Standard */ }
  return DEFAULT_STRUCTURE;
}
function structureIn(list) {
  if (!Array.isArray(list) || list.length > 60) throw new HttpError(400, 'Ungültige Ordnerliste.');
  const seen = new Set();
  const out = [];
  for (const e of list) {
    const key = String(e?.key || '');
    const name = cleanName(e?.name);
    if (!/^[a-z0-9_-]{1,24}$/i.test(key) || seen.has(key) || !name) continue;
    seen.add(key);
    out.push({ key, name, icon: str(e.icon, 8) || '📁', ...(e.must ? { must: true } : {}), ...(e.photo ? { photo: true } : {}) });
  }
  return out;
}
/** Ordner der Struktur in einer Baustelle finden (Kennung, sonst gleicher Name) */
function findStdFolder(projectId, s) {
  return db.prepare('SELECT id FROM project_folders WHERE project_id = ? AND parent_id IS NULL AND deleted_at IS NULL AND std_key = ? ORDER BY id LIMIT 1').get(projectId, s.key)
    || db.prepare('SELECT id FROM project_folders WHERE project_id = ? AND parent_id IS NULL AND deleted_at IS NULL AND name = ? COLLATE NOCASE ORDER BY id LIMIT 1').get(projectId, s.name);
}
/** Ordner der Struktur suchen oder anlegen */
function standardFolder(projectId, key, userId) {
  const s = getStructure().find((f) => f.key === key);
  if (!s) throw new HttpError(400, 'Unbekannter Ordner.');
  const found = findStdFolder(projectId, s);
  if (found) { db.prepare('UPDATE project_folders SET std_key = ? WHERE id = ?').run(s.key, found.id); return found.id; }
  const r = db.prepare('INSERT INTO project_folders (project_id, parent_id, name, std_key, created_at, created_by) VALUES (?, NULL, ?, ?, ?, ?)').run(projectId, s.name, s.key, now(), userId);
  return Number(r.lastInsertRowid);
}
const fileExt = (name) =>(/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] || '').toLowerCase();
const cleanName = (v) => str(v, 200).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');

function getFolder(id) {
  const f = db.prepare('SELECT * FROM project_folders WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!f) throw new HttpError(404, 'Ordner nicht gefunden');
  return { ...f };
}
function getFile(id) {
  const f = db.prepare('SELECT * FROM project_files WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!f) throw new HttpError(404, 'Datei nicht gefunden');
  getProject(f.project_id);
  return { ...f };
}
/** Zielordner prüfen (muss zur gleichen Baustelle gehören); null = oberste Ebene */
function folderIn(projectId, v) {
  if (v === null || v === undefined || v === '' || v === 0 || v === '0') return null;
  const f = getFolder(intParam(v));
  if (f.project_id !== projectId) throw new HttpError(400, 'Ordner gehört zu einer anderen Baustelle.');
  return f.id;
}

app.get('/api/projects/:id/files', auth(), wrap((req, res) => {
  const project = getProject(intParam(req.params.id));
  // fehlende Ordner der Ordnerstruktur anlegen (z. B. bei Baustellen von früher) – nicht bei Angeboten
  if (!isOffer(project.status)) for (const s of getStructure()) {
    if (!db.prepare('SELECT 1 FROM project_folders WHERE project_id = ? AND parent_id IS NULL AND deleted_at IS NULL AND std_key = ?').get(project.id, s.key)) {
      standardFolder(project.id, s.key, req.user.id);
    }
  }
  const folders = db.prepare('SELECT * FROM project_folders WHERE project_id = ? AND deleted_at IS NULL ORDER BY name COLLATE NOCASE').all(project.id);
  const files = db.prepare('SELECT * FROM project_files WHERE project_id = ? AND deleted_at IS NULL ORDER BY created_at DESC').all(project.id);
  const structure = structureFor(req.user);
  // persönlich umbenannter Ordner: auch in der Dateiliste so anzeigen (nicht, wenn er in dieser Baustelle anders heißt)
  const ownFolderName = (f) => {
    const s = f.std_key && f.parent_id === null ? structure.find((x) => x.key === f.std_key) : null;
    return s?.own && s.std.name === f.name ? s.name : f.name;
  };
  res.json({
    folders: folders.map((f) => ({ id: f.id, parentId: f.parent_id, name: ownFolderName(f), createdAt: f.created_at })),
    files: files.map((f) => ({ id: f.id, folderId: f.folder_id, name: f.name, mime: f.mime, size: f.size, createdAt: f.created_at, createdByName: userName(f.created_by) })),
    // feste Ordnerstruktur (Kacheln) mit ihrem Ordner, falls schon vorhanden
    standard: structure.map(({ own, std, ...s }) => {
      const top = folders.filter((f) => f.parent_id === null);
      const f = top.find((x) => x.std_key === s.key) || top.find((x) => x.name.toLowerCase() === (std || s).name.toLowerCase());
      return { ...s, folderId: f?.id ?? null };
    }),
  });
}));

// ---------------------------------------------------------------- Ordnerstruktur (Verwaltung)
/** Ordnerliste, wie dieser Benutzer sie sieht: eigene Abweichungen mit own/std (= Standard) gekennzeichnet */
function structureFor(user) {
  const own = getOwn(user, 'folders');
  const items = own.items || {};
  const list = getStructure().map((s) => {
    const o = items[s.key];
    if (!o) return s;
    const m = { ...s, ...o };
    for (const k of ['must', 'photo']) if (!m[k]) delete m[k];
    return { ...m, own: true, std: s };
  });
  if (Array.isArray(own.order)) {
    const pos = (s) => { const i = own.order.indexOf(s.key); return i < 0 ? 999 : i; };
    list.sort((a, b) => pos(a) - pos(b));
  }
  return list;
}
app.get('/api/folder-structure', auth(), wrap((req, res) => { res.json(structureFor(req.user)); }));
app.delete('/api/folder-structure/own', auth('projects'), wrap((req, res) => { setOwn(req.user, 'folders', {}); res.json(structureFor(req.user)); }));
app.put('/api/folder-structure', auth('projects'), wrap((req, res) => {
  const list = structureIn(req.body);
  if (isPersonal(req.user)) {
    // nur für diesen Benutzer: Name, Zeichen, Pflicht, Foto und Reihenfolge (Ordner anlegen/entfernen: Administrator)
    const std = getStructure(), own = {}, items = {};
    for (const s of std) {
      const e = list.find((x) => x.key === s.key);
      if (!e) continue;
      const d = {};
      if (e.name !== s.name) d.name = e.name;
      if (e.icon !== s.icon) d.icon = e.icon;
      for (const k of ['must', 'photo']) if (!!e[k] !== !!s[k]) d[k] = !!e[k];
      if (Object.keys(d).length) items[s.key] = d;
    }
    if (Object.keys(items).length) own.items = items;
    const order = list.map((e) => e.key).filter((k) => std.some((s) => s.key === k));
    if (order.join() !== std.map((s) => s.key).join()) own.order = order;
    setOwn(req.user, 'folders', own);
    return res.json(structureFor(req.user));
  }
  // umbenannte Einträge: Ordner in allen Baustellen mit umbenennen
  const old = getStructure();
  for (const s of list) {
    const o = old.find((x) => x.key === s.key);
    if (o && o.name !== s.name) {
      db.prepare('UPDATE project_folders SET name = ? WHERE std_key = ? AND parent_id IS NULL AND deleted_at IS NULL').run(s.name, s.key);
    }
  }
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('folderStructure', JSON.stringify(list));
  res.json(list);
}));
// fehlende Ordner in allen Baustellen anlegen
app.post('/api/folder-structure/apply', auth('projects'), wrap((req, res) => {
  let created = 0;
  for (const p of db.prepare('SELECT id FROM projects WHERE deleted_at IS NULL').all()) {
    for (const s of getStructure()) {
      if (!findStdFolder(p.id, s)) created++;
      standardFolder(p.id, s.key, req.user.id);
    }
  }
  res.json({ created });
}));

// ---------------------------------------------------------------- Dokument-Vorlagen (für alle Baustellen)
// Büro/Admin laden hoch, benennen um, löschen; alle Angemeldeten sehen und laden herunter.
const tplOut = (t) => ({ id: t.id, name: t.name, mime: t.mime, size: t.size, createdAt: t.created_at, createdByName: userName(t.created_by) });
function getTpl(id) {
  const t = db.prepare('SELECT * FROM doc_templates WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!t) throw new HttpError(404, 'Vorlage nicht gefunden');
  return { ...t };
}
app.get('/api/doc-templates', auth(), wrap((req, res) => {
  res.json(db.prepare('SELECT * FROM doc_templates WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE').all().map(tplOut));
}));
app.post('/api/doc-templates', auth('projects'),
  express.raw({ type: 'application/octet-stream', limit: '250mb' }),
  wrap((req, res) => {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) throw new HttpError(400, 'Die Datei ist leer.');
    const name = cleanName(req.query.name);
    const ext = fileExt(name);
    if (!name || !FILE_TYPES[ext]) throw new HttpError(400, `Dateiart „.${ext || '?'}“ ist nicht erlaubt.`);
    const stored = `${crypto.randomUUID()}.${ext}`;
    fs.writeFileSync(path.join(FILES_DIR, stored), buf);
    const r = db.prepare('INSERT INTO doc_templates (name, stored, mime, size, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)')
      .run(name, stored, FILE_TYPES[ext], buf.length, now(), req.user.id);
    res.json({ id: Number(r.lastInsertRowid) });
  }));
app.get('/api/doc-templates/:id', auth(), wrap((req, res) => sendStored(req, res, getTpl(intParam(req.params.id)))));
app.put('/api/doc-templates/:id', auth('projects'), wrap((req, res) => {
  const t = getTpl(intParam(req.params.id));
  let name = cleanName(req.body.name) || t.name;
  if (fileExt(name) !== fileExt(t.name)) name = `${name}.${fileExt(t.name)}`;
  db.prepare('UPDATE doc_templates SET name = ? WHERE id = ?').run(name, t.id);
  res.json({ ok: true });
}));
app.delete('/api/doc-templates/:id', auth('projects'), wrap((req, res) => {
  const t = getTpl(intParam(req.params.id));
  db.prepare('UPDATE doc_templates SET deleted_at = ? WHERE id = ?').run(now(), t.id);
  res.json({ ok: true });
}));

app.post('/api/projects/:id/folders', auth('projects'), wrap((req, res) => {
  const project = getProject(intParam(req.params.id));
  const name = cleanName(req.body.name);
  if (!name) throw new HttpError(400, 'Name des Ordners fehlt.');
  const parent = folderIn(project.id, req.body.parentId);
  const r = db.prepare('INSERT INTO project_folders (project_id, parent_id, name, created_at, created_by) VALUES (?, ?, ?, ?, ?)')
    .run(project.id, parent, name, now(), req.user.id);
  res.json({ id: Number(r.lastInsertRowid) });
}));

app.put('/api/folders/:id', auth('projects'), wrap((req, res) => {
  const f = getFolder(intParam(req.params.id));
  getProject(f.project_id);
  const name = 'name' in req.body ? cleanName(req.body.name) || f.name : f.name;
  let parent = f.parent_id;
  if ('parentId' in req.body) {
    parent = folderIn(f.project_id, req.body.parentId);
    // nicht in sich selbst oder einen eigenen Unterordner schieben
    for (let p = parent; p; p = db.prepare('SELECT parent_id FROM project_folders WHERE id = ?').get(p)?.parent_id) {
      if (p === f.id) throw new HttpError(400, 'Ein Ordner kann nicht in sich selbst verschoben werden.');
    }
  }
  db.prepare('UPDATE project_folders SET name = ?, parent_id = ? WHERE id = ?').run(name, parent, f.id);
  res.json({ ok: true });
}));

// Ordner samt Inhalt (Unterordner, Dateien) in den Papierkorb
app.delete('/api/folders/:id', auth('projects'), wrap((req, res) => {
  const f = getFolder(intParam(req.params.id));
  const t = now();
  const all = db.prepare('SELECT id, parent_id FROM project_folders WHERE project_id = ? AND deleted_at IS NULL').all(f.project_id);
  const ids = [f.id];
  for (let i = 0; i < ids.length; i++) for (const c of all) if (c.parent_id === ids[i]) ids.push(c.id);
  const delF = db.prepare('UPDATE project_folders SET deleted_at = ? WHERE id = ?');
  const delD = db.prepare('UPDATE project_files SET deleted_at = ? WHERE folder_id = ? AND deleted_at IS NULL');
  for (const id of ids) { delF.run(t, id); delD.run(t, id); }
  res.json({ ok: true });
}));

// Datei hochladen: Inhalt roh im Körper, Name und Ordner in der Adresse
app.post('/api/projects/:id/files', auth(),
  express.raw({ type: 'application/octet-stream', limit: '250mb' }),
  wrap((req, res) => {
    const project = getProject(intParam(req.params.id));
    if (!can(req.user, 'projects') && !can(req.user, 'insert')) throw new HttpError(403, 'Dafür fehlt die Berechtigung.');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) throw new HttpError(400, 'Die Datei ist leer.');
    const name = cleanName(req.query.name);
    const ext = fileExt(name);
    if (!name || !FILE_TYPES[ext]) {
      throw new HttpError(400, `Dateiart „.${ext || '?'}“ ist nicht erlaubt. Erlaubt sind z. B. PDF, Fotos (JPG/PNG/HEIC), Word, Excel, DWG/DXF, ZIP, Videos.`);
    }
    const folder = req.query.category ? standardFolder(project.id, String(req.query.category), req.user.id) : folderIn(project.id, req.query.folder);
    const stored = `${crypto.randomUUID()}.${ext}`;
    fs.writeFileSync(path.join(FILES_DIR, stored), buf);
    const r = db.prepare('INSERT INTO project_files (project_id, folder_id, name, stored, mime, size, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(project.id, folder, name, stored, FILE_TYPES[ext], buf.length, now(), req.user.id);
    res.json({ id: Number(r.lastInsertRowid) });
  }));

// Datei öffnen (?download=1 = immer herunterladen)
app.get('/api/files/:id', auth(), wrap((req, res) => sendStored(req, res, getFile(intParam(req.params.id)))));

/** gespeicherte Datei ausliefern (?download=1 = immer herunterladen) */
function sendStored(req, res, f) {
  const p = path.join(FILES_DIR, f.stored);
  if (!/^[0-9a-f-]{36}\.[a-z0-9]{1,5}$/.test(f.stored) || !fs.existsSync(p)) throw new HttpError(404, 'Datei nicht gefunden');
  const inline = !req.query.download && INLINE_TYPES.has(f.mime);
  res.setHeader('Content-Type', inline ? (f.mime.startsWith('text/') ? `${f.mime}; charset=utf-8` : f.mime) : 'application/octet-stream');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${f.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.sendFile(p);
}

app.put('/api/files/:id', auth('projects'), wrap((req, res) => {
  const f = getFile(intParam(req.params.id));
  let name = f.name;
  if ('name' in req.body) {
    name = cleanName(req.body.name) || f.name;
    // Endung bleibt (sonst stimmt die Dateiart nicht mehr)
    if (fileExt(name) !== fileExt(f.name)) name = `${name}.${fileExt(f.name)}`;
  }
  const folder = 'folderId' in req.body ? folderIn(f.project_id, req.body.folderId) : f.folder_id;
  db.prepare('UPDATE project_files SET name = ?, folder_id = ? WHERE id = ?').run(name, folder, f.id);
  res.json({ ok: true });
}));

app.delete('/api/files/:id', auth('projects'), wrap((req, res) => {
  const f = getFile(intParam(req.params.id));
  db.prepare('UPDATE project_files SET deleted_at = ? WHERE id = ?').run(now(), f.id);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Pläne
app.get('/api/plans/:id', auth(), wrap((req, res) => {
  const p = getPlan(intParam(req.params.id));
  const project = getProject(p.project_id);
  res.json({
    plan: { ...planSummary(p), projectId: p.project_id, revision: p.revision },
    project: { id: project.id, name: project.name, number: project.number, customer: project.customer, address: project.address },
    data: JSON.parse(p.data),
  });
}));

app.get('/api/plans/:id/pdf', auth(), wrap((req, res) => {
  const p = getPlan(intParam(req.params.id));
  res.setHeader('Content-Type', 'application/pdf');
  res.sendFile(path.join(PDF_DIR, p.pdf_file));
}));

// Bild in den Plan einfügen: Inhalt roh (JPG/PNG, im Browser schon verkleinert)
app.post('/api/plans/:id/images', auth(),
  express.raw({ type: ['image/jpeg', 'image/png'], limit: '25mb' }),
  wrap((req, res) => {
    const p = getPlan(intParam(req.params.id));
    if (!can(req.user, 'edit') && !can(req.user, 'insert')) throw new HttpError(403, 'Dafür fehlt die Berechtigung.');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length < 8) throw new HttpError(400, 'Das Bild ist leer.');
    // Dateiart am Inhalt prüfen, nicht an der Angabe
    const isPng = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (!isPng && !isJpg) throw new HttpError(400, 'Nur Bilder (JPG oder PNG) sind erlaubt.');
    const ext = isPng ? 'png' : 'jpg';
    const stored = `${crypto.randomUUID()}.${ext}`;
    fs.writeFileSync(path.join(FILES_DIR, stored), buf);
    const r = db.prepare('INSERT INTO plan_images (plan_id, stored, mime, size, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)')
      .run(p.id, stored, isPng ? 'image/png' : 'image/jpeg', buf.length, now(), req.user.id);
    res.json({ id: Number(r.lastInsertRowid) });
  }));
// Bild eines Plans laden (ändert sich nie → lange zwischenspeichern)
app.get('/api/plan-images/:id', auth(), wrap((req, res) => {
  const f = db.prepare('SELECT * FROM plan_images WHERE id = ?').get(intParam(req.params.id));
  if (!f || !/^[0-9a-f-]{36}\.(jpg|png)$/.test(f.stored)) throw new HttpError(404, 'Bild nicht gefunden');
  const p = path.join(FILES_DIR, f.stored);
  if (!fs.existsSync(p)) throw new HttpError(404, 'Bild nicht gefunden');
  res.setHeader('Content-Type', f.mime);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.sendFile(p);
}));

app.put('/api/plans/:id', auth('projects'), wrap((req, res) => {
  const p = getPlan(intParam(req.params.id));
  const name = str(req.body.name, 200);
  if (!name) throw new HttpError(400, 'Name fehlt.');
  db.prepare('UPDATE plans SET name = ? WHERE id = ?').run(name, p.id);
  res.json({ ok: true });
}));

app.post('/api/plans/:id/duplicate', auth('projects'), wrap((req, res) => {
  const p = getPlan(intParam(req.params.id));
  const r = db.prepare('INSERT INTO plans (project_id, name, pdf_file, pdf_name, page_index, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(p.project_id, `${p.name} (Kopie)`, p.pdf_file, p.pdf_name, p.page_index, p.data, now());
  res.json({ id: Number(r.lastInsertRowid) });
}));

app.delete('/api/plans/:id', auth('projects'), wrap((req, res) => {
  const p = getPlan(intParam(req.params.id));
  const lock = lockInfo(p);
  if (lock && lock.userId !== req.user.id) throw new HttpError(409, `Der Plan wird gerade von ${lock.name} bearbeitet.`);
  db.prepare('UPDATE plans SET deleted_at = ? WHERE id = ?').run(now(), p.id);
  res.json({ ok: true });
}));

// --- Sperren: immer nur eine Person bearbeitet einen Plan
app.get('/api/plans/:id/lock', auth(), wrap((req, res) => {
  res.json({ lock: lockInfo(getPlan(intParam(req.params.id))) });
}));

app.post('/api/plans/:id/lock', auth(), wrap((req, res) => {
  const p = getPlan(intParam(req.params.id));
  const lock = lockInfo(p);
  if (lock && lock.userId !== req.user.id) {
    return res.status(409).json({ error: `Wird gerade von ${lock.name} bearbeitet.`, lock });
  }
  const since = lock ? p.locked_since : now();
  db.prepare('UPDATE plans SET locked_by = ?, locked_at = ?, locked_since = ? WHERE id = ?').run(req.user.id, now(), since, p.id);
  if (!lock) snapshot(p, req.user.id, `Stand vor Bearbeitung durch ${req.user.displayName}`);
  res.json({ ok: true });
}));

app.post('/api/plans/:id/heartbeat', auth(), wrap((req, res) => {
  const p = getPlan(intParam(req.params.id));
  const lock = lockInfo(p);
  if (lock && lock.userId !== req.user.id) return res.status(409).json({ error: `Wird gerade von ${lock.name} bearbeitet.`, lock });
  db.prepare('UPDATE plans SET locked_by = ?, locked_at = ?, locked_since = COALESCE(locked_since, ?) WHERE id = ?')
    .run(req.user.id, now(), now(), p.id);
  res.json({ ok: true });
}));

app.post('/api/plans/:id/unlock', auth(), wrap((req, res) => {
  const p = getPlan(intParam(req.params.id));
  if (p.locked_by === req.user.id) {
    db.prepare('UPDATE plans SET locked_by = NULL, locked_at = NULL, locked_since = NULL WHERE id = ?').run(p.id);
    snapshot(p, req.user.id, `Stand nach Bearbeitung durch ${req.user.displayName}`);
  }
  res.json({ ok: true });
}));

// --- Speichern (automatisch aus dem Editor)
app.put('/api/plans/:id/data', auth(), wrap((req, res) => {
  const p = getPlan(intParam(req.params.id));
  const lock = lockInfo(p);
  if (lock && lock.userId !== req.user.id) return res.status(409).json({ error: `Wird gerade von ${lock.name} bearbeitet.`, lock });
  if (!lock && p.locked_by && p.locked_by !== req.user.id) {
    // Sperre war abgelaufen und wurde zwischendurch von jemand anderem übernommen
    return res.status(409).json({ error: 'Die Bearbeitungssperre ist abgelaufen.' });
  }
  const data = req.body.data;
  if (!data || typeof data !== 'object' || !Array.isArray(data.items)) throw new HttpError(400, 'Ungültige Plandaten.');
  const json = JSON.stringify(data);
  const t = now();
  db.prepare(`UPDATE plans SET data = ?, revision = revision + 1, updated_at = ?, updated_by = ?,
      locked_by = ?, locked_at = ?, locked_since = COALESCE(locked_since, ?) WHERE id = ?`)
    .run(json, t, req.user.id, req.user.id, t, t, p.id);
  res.json({ ok: true, revision: p.revision + 1, savedAt: t });
}));

// --- Versionen (ältere Stände bleiben erhalten)
app.get('/api/plans/:id/versions', auth(), wrap((req, res) => {
  const p = getPlan(intParam(req.params.id));
  const rows = db.prepare(`SELECT v.id, v.created_at AS createdAt, v.reason, u.display_name AS byName
    FROM plan_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.plan_id = ? ORDER BY v.id DESC`).all(p.id);
  // ganz unten immer: der Plan so, wie er eingelesen wurde
  rows.push({ id: -p.id, createdAt: p.created_at, reason: START_REASON, byName: null, start: true });
  res.json(rows);
}));

// „Wie eingelesen“: der Plan ohne alles Eingezeichnete (Kennung = minus Plan-ID, wird nicht gespeichert).
// Maßstab, Einheit und Symbolgröße bleiben – sie gehören zum PDF, nicht zu den Einzeichnungen.
const START_REASON = 'Wie eingelesen (leer – Maßstab bleibt)';
function startVersion(plan) {
  let meta = {};
  try {
    const m = JSON.parse(plan.data).meta || {};
    for (const k of ['massstab', 'unit', 'symbolScale', 'scaleInit']) if (m[k] !== undefined) meta[k] = m[k];
  } catch { meta = {}; }
  return { id: -plan.id, plan_id: plan.id, data: JSON.stringify({ v: 1, items: [], layers: {}, meta }), created_at: plan.created_at, created_by: null, reason: START_REASON };
}
function getVersion(raw) {
  const n = Number(raw);
  if (Number.isInteger(n) && n < 0) return startVersion(getPlan(-n));
  const v = db.prepare('SELECT * FROM plan_versions WHERE id = ?').get(intParam(raw));
  if (!v) throw new HttpError(404, 'Version nicht gefunden');
  return v;
}

app.get('/api/versions/:vid', auth(), wrap((req, res) => {
  const v = getVersion(req.params.vid);
  getPlan(v.plan_id);
  res.json({ id: v.id, planId: v.plan_id, createdAt: v.created_at, reason: v.reason, byName: v.created_by ? userName(v.created_by) : '', data: JSON.parse(v.data) });
}));

app.post('/api/versions/:vid/restore', auth('edit'), wrap((req, res) => {
  const v = getVersion(req.params.vid);
  const p = getPlan(v.plan_id);
  const lock = lockInfo(p);
  if (lock && lock.userId !== req.user.id) throw new HttpError(409, `Der Plan wird gerade von ${lock.name} bearbeitet.`);
  snapshot(p, req.user.id, `Stand vor Wiederherstellung durch ${req.user.displayName}`, true);
  db.prepare('UPDATE plans SET data = ?, revision = revision + 1, updated_at = ?, updated_by = ? WHERE id = ?')
    .run(v.data, now(), req.user.id, p.id);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Persönliche Änderungen
// Der Administrator ändert Symbole, Gruppen und Ordner für alle. Ändert ein anderer Benutzer etwas, gilt das nur für ihn
// (user_overrides) und liegt als Abweichung über dem Standard.
const isPersonal = (u) => u.role !== 'admin';
function getOwn(u, kind) {
  if (!isPersonal(u) || !can(u, 'edit')) return {};
  const row = db.prepare('SELECT value FROM user_overrides WHERE user_id = ? AND kind = ?').get(u.id, kind);
  try { const v = row ? JSON.parse(row.value) : {}; return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
function setOwn(u, kind, value) {
  if (!Object.keys(value).length) { db.prepare('DELETE FROM user_overrides WHERE user_id = ? AND kind = ?').run(u.id, kind); return; }
  db.prepare('INSERT INTO user_overrides (user_id, kind, value) VALUES (?, ?, ?) ON CONFLICT(user_id, kind) DO UPDATE SET value = excluded.value').run(u.id, kind, JSON.stringify(value));
}

// ---------------------------------------------------------------- Gruppen / Gewerke
app.get('/api/groups', auth(), wrap((req, res) => {
  const own = getOwn(req.user, 'groups');
  res.json(db.prepare('SELECT id, name, color, fill, sort, aliases FROM trade_groups ORDER BY sort, id').all().map((g) => {
    const std = { name: g.name, color: g.color, fill: g.fill };
    const out = { ...g, aliases: g.aliases ? g.aliases.split('\n') : [] };
    return own[g.id] ? { ...out, ...own[g.id], own: true, std } : out;
  }));
}));
const validColor = (c) => (/^#[0-9a-fA-F]{6}$/.test(String(c)) ? String(c) : '#444444');
const validFill = (c) => (/^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? String(c) : '');
app.post('/api/groups', auth('edit'), wrap((req, res) => {
  const name = str(req.body.name, 100);
  if (!name) throw new HttpError(400, 'Name fehlt.');
  const sort = (db.prepare('SELECT MAX(sort) AS m FROM trade_groups').get().m ?? 0) + 1;
  const r = db.prepare('INSERT INTO trade_groups (name, color, fill, sort) VALUES (?, ?, ?, ?)').run(name, validColor(req.body.color), validFill(req.body.fill), sort);
  res.json({ id: Number(r.lastInsertRowid) });
}));
app.put('/api/groups/:id', auth('edit'), wrap((req, res) => {
  const id = intParam(req.params.id);
  const old = db.prepare('SELECT name, color, fill, aliases FROM trade_groups WHERE id = ?').get(id);
  if (!old) throw new HttpError(404, 'Gruppe nicht gefunden');
  const next = { name: str(req.body.name, 100) || 'Gruppe', color: validColor(req.body.color), fill: 'fill' in req.body ? validFill(req.body.fill) : old.fill };
  if (isPersonal(req.user)) {
    // nur für diesen Benutzer: gespeichert wird, was vom Standard abweicht
    const own = getOwn(req.user, 'groups');
    const diff = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== old[k]));
    if (Object.keys(diff).length) own[id] = diff; else delete own[id];
    setOwn(req.user, 'groups', own);
    return res.json({ ok: true, personal: true });
  }
  let aliases = old.aliases ? old.aliases.split('\n') : [];
  if (next.name !== old.name) aliases = [...new Set([...aliases, old.name])].filter((n) => n.toLowerCase() !== next.name.toLowerCase());
  db.prepare('UPDATE trade_groups SET name = ?, color = ?, fill = ?, aliases = ? WHERE id = ?').run(next.name, next.color, next.fill, aliases.join('\n'), id);
  res.json({ ok: true });
}));
// eigene Änderung an einer Gruppe verwerfen (wieder wie vom Administrator eingestellt)
app.delete('/api/groups/:id/own', auth('edit'), wrap((req, res) => {
  const own = getOwn(req.user, 'groups');
  delete own[intParam(req.params.id)];
  setOwn(req.user, 'groups', own);
  res.json({ ok: true });
}));
// Farben wie in der CAD-Legende übernehmen: vorhandene Gruppen (gleicher Name) umfärben, fehlende (z. B. Beleuchtung) anlegen
app.post('/api/groups/cad-colors', auth('users'), wrap((req, res) => {
  const all = db.prepare('SELECT id, name, aliases FROM trade_groups').all();
  let changed = 0, created = 0;
  db.exec('BEGIN');
  try {
    for (const [name, color, fill] of CAD_GROUP_COLORS) {
      const g = all.find((x) => x.name.trim().toLowerCase() === name.toLowerCase())
        || all.find((x) => x.aliases.toLowerCase().split('\n').includes(name.toLowerCase()));
      if (g) { db.prepare('UPDATE trade_groups SET color = ?, fill = ? WHERE id = ?').run(color, fill, g.id); changed++; }
      else {
        const sort = (db.prepare('SELECT MAX(sort) AS m FROM trade_groups').get().m ?? 0) + 1;
        db.prepare('INSERT INTO trade_groups (name, color, fill, sort) VALUES (?, ?, ?, ?)').run(name, color, fill, sort);
        created++;
      }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  res.json({ changed, created });
}));
// Löschen wirkt in allen Plänen → nur der Administrator
app.delete('/api/groups/:id', auth('users'), wrap((req, res) => {
  db.prepare('DELETE FROM trade_groups WHERE id = ?').run(intParam(req.params.id));
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Stammdaten (eigene Betriebsmittel)
const articleOut = (a) => ({
  id: a.id, name: a.name, category: a.category, symbolId: a.symbol_id, image: a.image, groupName: a.group_name,
  manufacturer: a.manufacturer, articleNo: a.article_no, price: a.price, unit: a.unit, countDefault: a.count_default,
  note: a.note, rotation: a.rotation || 0, lineColor: a.line_color, fillColor: a.fill_color, deleted: !!a.deleted_at,
});
/** Eingaben prüfen; image nur als kleines PNG-Bild (data-URL) */
function articleIn(b, old = {}) {
  const pick = (k, max) => (k in b ? str(b[k], max) : old[k] ?? '');
  const image = 'image' in b ? String(b.image || '') : old.image || '';
  if (image && (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 400_000)) throw new HttpError(400, 'Symbolbild ungültig oder zu groß.');
  let price = 'price' in b ? b.price : old.price ?? null;
  if (price === '' || price === undefined) price = null;
  if (price !== null) { price = Number(String(price).replace(',', '.')); if (!Number.isFinite(price) || price < 0) throw new HttpError(400, 'Preis ungültig.'); }
  const color = (k) => { const c = pick(k, 7); return /^#[0-9a-fA-F]{6}$/.test(c) ? c : ''; };
  const cnt = 'countDefault' in b ? Math.round(Number(b.countDefault) || 1) : old.countDefault ?? 1;
  const out = {
    name: pick('name', 200), category: pick('category', 100), symbolId: pick('symbolId', 100), image,
    groupName: pick('groupName', 100), manufacturer: pick('manufacturer', 200), articleNo: pick('articleNo', 100),
    price, unit: pick('unit', 20) || 'Stk', countDefault: Math.max(1, Math.min(99, cnt)), note: pick('note', 1000),
    // Drehung des Symbols: nur ganze Vierteldrehungen
    rotation: ((Math.round((Number('rotation' in b ? b.rotation : old.rotation) || 0) / 90) * 90) % 360 + 360) % 360,
    lineColor: color('lineColor'), fillColor: color('fillColor'),
  };
  if (!out.name) throw new HttpError(400, 'Name fehlt.');
  return out;
}
const saveArticle = (id, a) => {
  const vals = [a.name, a.category, a.symbolId, a.image, a.groupName, a.manufacturer, a.articleNo, a.price, a.unit, a.countDefault, a.note, a.rotation || 0, a.lineColor, a.fillColor, now()];
  if (id) { db.prepare(`UPDATE articles SET name=?, category=?, symbol_id=?, image=?, group_name=?, manufacturer=?, article_no=?, price=?, unit=?, count_default=?, note=?, rotation=?, line_color=?, fill_color=?, updated_at=?, deleted_at=NULL WHERE id=?`).run(...vals, id); return id; }
  return Number(db.prepare(`INSERT INTO articles (name, category, symbol_id, image, group_name, manufacturer, article_no, price, unit, count_default, note, rotation, line_color, fill_color, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...vals).lastInsertRowid);
};
const getArticle = (id) => { const a = db.prepare('SELECT * FROM articles WHERE id = ?').get(id); if (!a) throw new HttpError(404, 'Betriebsmittel nicht gefunden'); return articleOut(a); };

app.get('/api/articles', auth(), wrap((req, res) => {
  res.json(db.prepare('SELECT * FROM articles ORDER BY category, name').all().map(articleOut));
}));
app.post('/api/articles', auth('edit'), wrap((req, res) => {
  res.json({ id: saveArticle(0, articleIn(req.body)) });
}));
app.put('/api/articles/:id', auth('edit'), wrap((req, res) => {
  const old = getArticle(intParam(req.params.id));
  saveArticle(old.id, articleIn(req.body, old));
  res.json({ ok: true });
}));
// Löschen = ausblenden; bereits gesetzte Symbole bleiben erhalten und werden weiter gezählt
app.delete('/api/articles/:id', auth('edit'), wrap((req, res) => {
  const a = getArticle(intParam(req.params.id));
  db.prepare('UPDATE articles SET deleted_at = ? WHERE id = ?').run(now(), a.id);
  res.json({ ok: true });
}));
/**
 * CSV-Import (Zeilen kommen bereits zerlegt vom Browser).
 * Zuordnung: ID → Artikelnummer → Name + Kategorie, sonst neu. dryRun = nur zählen.
 */
app.post('/api/articles/import', auth('edit'), wrap((req, res) => {
  const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
  if (rows.length > 20000) throw new HttpError(400, 'Zu viele Zeilen.');
  const all = db.prepare('SELECT * FROM articles').all().map(articleOut);
  const byId = new Map(all.map((a) => [a.id, a]));
  const byNo = new Map(all.filter((a) => a.articleNo).map((a) => [a.articleNo.toLowerCase(), a]));
  const byName = new Map(all.map((a) => [`${a.name}|${a.category}`.toLowerCase(), a]));
  const result = { created: 0, updated: 0, unchanged: 0, errors: [] };
  const plan = [];
  rows.forEach((r, i) => {
    try {
      const old = (r.id && byId.get(Number(r.id))) || (r.articleNo && byNo.get(String(r.articleNo).toLowerCase())) || byName.get(`${r.name}|${r.category || ''}`.toLowerCase()) || null;
      const { id, ...rest } = r;
      const a = articleIn(rest, old || {});
      if (old) {
        const same = ['name', 'category', 'symbolId', 'groupName', 'manufacturer', 'articleNo', 'price', 'unit', 'countDefault', 'note'].every((k) => (old[k] ?? null) === (a[k] ?? null)) && !old.deleted;
        if (same) result.unchanged++; else { result.updated++; plan.push([old.id, a]); }
      } else { result.created++; plan.push([0, a]); }
    } catch (e) { result.errors.push(`Zeile ${i + 2}: ${e.message}`); }
  });
  if (!req.body.dryRun) {
    db.exec('BEGIN');
    try { for (const [id, a] of plan) saveArticle(id, a); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  res.json(result);
}));

// ---------------------------------------------------------------- Vorlagen (Kombinationen)
const templateOut = (t) => ({ id: t.id, name: t.name, items: JSON.parse(t.items), createdAt: t.created_at, createdByName: userName(t.created_by) });
function templateItems(v) {
  if (!Array.isArray(v) || !v.length || v.length > 200) throw new HttpError(400, 'Die Vorlage braucht mindestens ein Symbol.');
  return v.map((x) => ({
    symbolId: str(x.symbolId, 100), dx: Number(x.dx) || 0, dy: Number(x.dy) || 0, rotation: Number(x.rotation) || 0,
    scale: Number(x.scale) || 1, count: Math.max(1, Math.min(99, Math.round(Number(x.count) || 1))),
    circuit: str(x.circuit, 50), height: str(x.height, 50), groupName: str(x.groupName, 100),
  }));
}
app.get('/api/templates', auth(), wrap((req, res) => {
  res.json(db.prepare('SELECT * FROM templates ORDER BY name').all().map(templateOut));
}));
app.post('/api/templates', auth('edit'), wrap((req, res) => {
  const name = str(req.body.name, 200);
  if (!name) throw new HttpError(400, 'Name fehlt.');
  const r = db.prepare('INSERT INTO templates (name, items, created_at, created_by) VALUES (?, ?, ?, ?)')
    .run(name, JSON.stringify(templateItems(req.body.items)), now(), req.user.id);
  res.json({ id: Number(r.lastInsertRowid) });
}));
app.put('/api/templates/:id', auth('edit'), wrap((req, res) => {
  const id = intParam(req.params.id);
  const t = db.prepare('SELECT * FROM templates WHERE id = ?').get(id);
  if (!t) throw new HttpError(404, 'Vorlage nicht gefunden');
  db.prepare('UPDATE templates SET name = ? WHERE id = ?').run(str(req.body.name, 200) || t.name, id);
  res.json({ ok: true });
}));
app.delete('/api/templates/:id', auth('edit'), wrap((req, res) => {
  db.prepare('DELETE FROM templates WHERE id = ?').run(intParam(req.params.id));
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- Symbol-Bibliothek: Änderungen an den mitgelieferten Symbolen
// je Symbol-ID: ausgeblendet, Name, Ordner (Kategorie), Gruppe, Stück je Symbol
// own = persönliche Änderungen: dort bedeutet hidden:false „wieder einblenden“, Löschen gibt es nicht
function libraryIn(v, own = false) {
  const out = {};
  if (!v || typeof v !== 'object') return out;
  for (const [id, o] of Object.entries(v).slice(0, 5000)) {
    if (!/^[\w.:-]{1,100}$/.test(id) || !o || typeof o !== 'object' || id.startsWith('frame_')) continue;
    const e = {};
    if (o.hidden) e.hidden = true; else if (own && o.hidden === false) e.hidden = false;
    if (o.deleted && !own) e.deleted = true;
    for (const k of ['name', 'category', 'group']) { const s = str(o[k], 200); if (s) e[k] = s; }
    const c = Math.round(Number(o.count) || 0);
    if (c >= 1 && c <= 99) e.count = c;
    // eigene Farben außen/innen; 'group' = ausdrücklich wie die Gruppe (nur nötig, um den Standard aufzuheben)
    for (const k of ['line', 'fill']) if (typeof o[k] === 'string' && (/^#[0-9a-fA-F]{6}$/.test(o[k]) || (own && o[k] === 'group'))) e[k] = o[k];
    // geänderte Zeichnung (Symbol-Editor): nur Pfade und kurze Texte
    if (Array.isArray(o.prims) && o.prims.length && o.prims.length <= 400) {
      const prims = [];
      for (const p of o.prims) {
        if (p && typeof p.d === 'string' && p.d.length <= 60000 && /^[MLHVACSQTZmlhvacsqtz0-9eE.,\s+-]+$/.test(p.d)) {
          const q = { d: p.d };
          if (typeof p.fill === 'string' && /^(color|white|#[0-9a-fA-F]{6})$/.test(p.fill)) q.fill = p.fill;
          prims.push(q);
        } else if (p && typeof p.text === 'string' && [p.x, p.y, p.size].every((n) => Number.isFinite(Number(n)))) {
          prims.push({ text: str(p.text, 20), x: Number(p.x), y: Number(p.y), size: Math.max(2, Math.min(40, Number(p.size))) });
        }
      }
      if (prims.length) e.prims = prims;
    }
    if (Object.keys(e).length) out[id] = e;
  }
  return out;
}
app.get('/api/library', auth(), wrap((req, res) => {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'library'").get();
  let v = {};
  try { v = row?.value ? JSON.parse(row.value) : {}; } catch { v = {}; }
  res.json(v);
}));
// persönliche Änderungen des angemeldeten Benutzers (null = Administrator, ändert den Standard)
app.get('/api/library/own', auth(), wrap((req, res) => { res.json({ own: isPersonal(req.user) ? getOwn(req.user, 'library') : null }); }));
app.put('/api/library/own', auth('edit'), wrap((req, res) => {
  if (!isPersonal(req.user)) throw new HttpError(400, 'Der Administrator ändert die Bibliothek für alle.');
  const v = libraryIn(req.body, true);
  setOwn(req.user, 'library', v);
  res.json(v);
}));
app.put('/api/library', auth('edit'), wrap((req, res) => {
  // für alle ändern darf nur der Administrator (auch Löschen/Wiederherstellen)
  if (isPersonal(req.user)) throw new HttpError(403, 'Bitte die Seite neu laden – für alle ändert nur der Administrator.');
  const v = libraryIn(req.body);
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('library', JSON.stringify(v));
  res.json(v);
}));

// ---------------------------------------------------------------- Firmendaten / Logo
const SETTING_KEYS = ['companyName', 'companyAddress', 'companyPhone'];
app.get('/api/settings', auth(), wrap((req, res) => {
  const out = { hasLogo: false };
  for (const row of db.prepare('SELECT key, value FROM settings').all()) {
    if (SETTING_KEYS.includes(row.key)) out[row.key] = row.value;
    if (row.key === 'logoType') out.hasLogo = true;
  }
  res.json(out);
}));
app.put('/api/settings', auth('projects'), wrap((req, res) => {
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const k of SETTING_KEYS) if (k in req.body) up.run(k, str(req.body[k], 1000));
  res.json({ ok: true });
}));
app.post('/api/settings/logo', auth('projects'),
  express.raw({ type: ['image/png', 'image/jpeg'], limit: '10mb' }),
  wrap((req, res) => {
    const type = req.headers['content-type'];
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Bitte PNG oder JPG hochladen.');
    fs.writeFileSync(path.join(DATA_DIR, 'logo.bin'), req.body);
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('logoType', type);
    res.json({ ok: true });
  }));
app.get('/api/settings/logo', auth(), wrap((req, res) => {
  const type = db.prepare("SELECT value FROM settings WHERE key = 'logoType'").get()?.value;
  const file = path.join(DATA_DIR, 'logo.bin');
  if (!type || !fs.existsSync(file)) throw new HttpError(404, 'Kein Logo');
  res.setHeader('Content-Type', type);
  res.send(fs.readFileSync(file));
}));

// Erster Start: Logo aus dem App-Ordner („Logo….png/jpg“) und Firmendaten vorbelegen, wenn noch nichts eingestellt ist
(() => {
  const has = (k) => !!db.prepare('SELECT value FROM settings WHERE key = ?').get(k);
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING');
  if (!has('logoType')) {
    try {
      const f = fs.readdirSync(process.cwd()).find((n) => /^logo.*\.(png|jpe?g)$/i.test(n));
      if (f) {
        fs.writeFileSync(path.join(DATA_DIR, 'logo.bin'), fs.readFileSync(path.join(process.cwd(), f)));
        up.run('logoType', /\.png$/i.test(f) ? 'image/png' : 'image/jpeg');
        console.log(`Logo übernommen: ${f}`);
      }
    } catch (e) { console.warn('Logo konnte nicht übernommen werden:', e.message); }
  }
  if (!has('companyName')) {
    up.run('companyName', 'Elektro Neuber GmbH');
    up.run('companyAddress', 'Stanglmühle 2, 85283 Wolnzach');
    up.run('companyPhone', '08442 - 968200');
  }
})();

// ---------------------------------------------------------------- Oberfläche ausliefern
app.use('/api', (req, res) => res.status(404).json({ error: 'Unbekannte Adresse' }));
if (fs.existsSync(CLIENT_DIR)) {
  app.use(express.static(CLIENT_DIR));
  app.get('*', (req, res) => res.sendFile(path.join(CLIENT_DIR, 'index.html')));
} else {
  app.get('/', (req, res) => res.send('Die Oberfläche wurde noch nicht gebaut. Bitte "npm run build" ausführen.'));
}

// Fehlerbehandlung
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (!(err instanceof HttpError)) console.error(err);
  const status = err.status || 500;
  res.status(status).json({ error: status === 500 ? `Serverfehler: ${err.message}` : err.message, ...(err.extra || {}) });
});

scheduleBackups();

const httpServer = app.listen(PORT, '0.0.0.0', () => {
  console.log('\n  Elektroplaner läuft.');
  console.log(`  Auf diesem PC:     http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  Im WLAN (iPad):    http://${a.address}:${PORT}`);
    }
  }
  console.log(`  Daten-Ordner:      ${DATA_DIR}\n`);
});

// Sauber beenden (z. B. „docker stop“ / Portainer „Stop“): keine neuen Anfragen mehr annehmen,
// laufende noch fertig machen, Datenbank schließen. Nach spätestens 8 s wird hart beendet.
let stopping = false;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} empfangen – Elektroplaner wird beendet …`);
  const done = (code) => {
    try { db.close(); } catch { /* schon geschlossen */ }
    process.exit(code);
  };
  setTimeout(() => done(1), 8000).unref();
  httpServer.close(() => done(0));
  httpServer.closeIdleConnections?.();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
