// Datenbank (SQLite, in Node.js eingebaut) – alle Daten liegen im Ordner "daten"
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'daten');
export const PDF_DIR = path.join(DATA_DIR, 'pdfs');
fs.mkdirSync(PDF_DIR, { recursive: true });
/** hochgeladene Dateien der Baustellen (Fotos, Angebote …) – werden wie die PDFs nie überschrieben */
export const FILES_DIR = path.join(DATA_DIR, 'dateien');
fs.mkdirSync(FILES_DIR, { recursive: true });

export const now = () => new Date().toISOString();

export const db = new DatabaseSync(path.join(DATA_DIR, 'elektroplaner.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  number TEXT NOT NULL DEFAULT '',
  customer TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  created_by INTEGER,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  pdf_file TEXT NOT NULL,
  pdf_name TEXT NOT NULL DEFAULT '',
  page_index INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  updated_by INTEGER,
  locked_by INTEGER,
  locked_at TEXT,
  locked_since TEXT,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS plan_versions (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  reason TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS trade_groups (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- Stammdaten: eigene Betriebsmittel (gelten für alle Baustellen)
CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  symbol_id TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  group_name TEXT NOT NULL DEFAULT '',
  manufacturer TEXT NOT NULL DEFAULT '',
  article_no TEXT NOT NULL DEFAULT '',
  price REAL,
  unit TEXT NOT NULL DEFAULT 'Stk',
  count_default INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT,
  deleted_at TEXT
);

-- Eigene Ordner und Dateien je Baustelle (Fotos, Angebote, Datenblätter …)
CREATE TABLE IF NOT EXISTS project_folders (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_id INTEGER,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS project_files (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  folder_id INTEGER,
  name TEXT NOT NULL,
  stored TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  deleted_at TEXT
);

-- Baustellenordner: Aufträge vom Projektleiter (kind 'auftrag') und Meldungen der Monteure (kind 'meldung')
CREATE TABLE IF NOT EXISTS project_tasks (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  important INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  done_at TEXT,
  done_by INTEGER,
  deleted_at TEXT
);

-- Dokument-Vorlagen für alle Baustellen (Regiebericht, Messprotokoll …): Büro lädt hoch, Monteure laden herunter
CREATE TABLE IF NOT EXISTS doc_templates (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  stored TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by INTEGER,
  deleted_at TEXT
);

-- Bilder im Plan (Foto, Skizze, Logo …): Datei liegt bei den Dateien, der Plan verweist mit der id darauf
CREATE TABLE IF NOT EXISTS plan_images (
  id INTEGER PRIMARY KEY,
  plan_id INTEGER NOT NULL,
  stored TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by INTEGER
);

-- Vorlagen: häufige Kombinationen (z. B. „Arbeitsplatz Büro“)
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  items TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by INTEGER
);
`);

// Gruppen: zusätzliche Füllfarbe (z. B. Beleuchtung gelb mit rotem Rahmen); '' = Füllung in Linienfarbe
if (!db.prepare('PRAGMA table_info(trade_groups)').all().some((c) => c.name === 'fill')) {
  db.exec("ALTER TABLE trade_groups ADD COLUMN fill TEXT NOT NULL DEFAULT ''");
}

// Baustellen: „Wichtige Infos“ (Schlüssel, Ansprechpartner …) und Projektleiter
{
  const cols = db.prepare('PRAGMA table_info(projects)').all().map((c) => c.name);
  if (!cols.includes('info')) db.exec("ALTER TABLE projects ADD COLUMN info TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('info_updated_at')) db.exec('ALTER TABLE projects ADD COLUMN info_updated_at TEXT');
  if (!cols.includes('info_updated_by')) db.exec('ALTER TABLE projects ADD COLUMN info_updated_by INTEGER');
  if (!cols.includes('leader_id')) db.exec('ALTER TABLE projects ADD COLUMN leader_id INTEGER');
  // feste Felder der „Wichtigen Infos“ (Ansprechpartner, Schlüssel, Baustrom …) als JSON
  if (!cols.includes('info_fields')) db.exec("ALTER TABLE projects ADD COLUMN info_fields TEXT NOT NULL DEFAULT '{}'");
  // Stand: 'angebot' (nur Entwurfspläne), 'laufend' (Projekt/Baustelle), 'fertig' (abgeschlossen)
  if (!cols.includes('status')) db.exec("ALTER TABLE projects ADD COLUMN status TEXT NOT NULL DEFAULT 'laufend'");
  if (!cols.includes('status_at')) db.exec('ALTER TABLE projects ADD COLUMN status_at TEXT');
  // freie Notizen fürs Angebot
  if (!cols.includes('offer_notes')) db.exec("ALTER TABLE projects ADD COLUMN offer_notes TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('offer_notes_at')) db.exec('ALTER TABLE projects ADD COLUMN offer_notes_at TEXT');
  if (!cols.includes('offer_notes_by')) db.exec('ALTER TABLE projects ADD COLUMN offer_notes_by INTEGER');
}
// Angebots-Punkte: von wem fehlt etwas (Auftraggeber, Großhändler, intern)
if (!db.prepare('PRAGMA table_info(project_tasks)').all().some((c) => c.name === 'tag')) {
  db.exec("ALTER TABLE project_tasks ADD COLUMN tag TEXT NOT NULL DEFAULT ''");
}
// Stammdaten: Symbol gedreht (0, 90, 180, 270 Grad im Uhrzeigersinn)
if (!db.prepare('PRAGMA table_info(articles)').all().some((c) => c.name === 'rotation')) {
  db.exec('ALTER TABLE articles ADD COLUMN rotation INTEGER NOT NULL DEFAULT 0');
}
// eigene Farben eines Betriebsmittels: außen (Linien) und innen (Fläche), '' = wie Symbol/Gruppe
for (const c of ['line_color', 'fill_color']) {
  if (!db.prepare('PRAGMA table_info(articles)').all().some((x) => x.name === c)) db.exec(`ALTER TABLE articles ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
}
// Ordner der festen Ordnerstruktur merken sich ihre Kennung (bleibt beim Umbenennen erhalten)
if (!db.prepare('PRAGMA table_info(project_folders)').all().some((c) => c.name === 'std_key')) {
  db.exec('ALTER TABLE project_folders ADD COLUMN std_key TEXT');
}

/** Farben wie in der CAD-Legende (Elektro Neuber): [Name, Linienfarbe, Füllfarbe] */
export const CAD_GROUP_COLORS = [
  ['Elektro', '#0000ff', ''],
  ['Beleuchtung', '#ff0000', '#ffe680'],
  ['Sicherheitsbeleuchtung', '#00ff00', ''],
  ['Netzwerk', '#00ff00', ''],
  ['Sprechanlage', '#8e44ad', ''],
  ['KNX', '#e07b10', ''],
  ['BMA', '#ff0000', ''],
  ['EMA', '#00ff00', ''],
];

// Gruppen: frühere Namen (Zeile je Name) – nach dem Umbenennen finden Symbole, Stammdaten und Vorlagen ihre Gruppe weiter
if (!db.prepare('PRAGMA table_info(trade_groups)').all().some((c) => c.name === 'aliases')) {
  db.exec("ALTER TABLE trade_groups ADD COLUMN aliases TEXT NOT NULL DEFAULT ''");
}
// Persönliche Änderungen eines Benutzers (nur für ihn): kind = 'library' | 'groups' | 'folders', value = JSON
db.exec(`CREATE TABLE IF NOT EXISTS user_overrides (
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (user_id, kind)
)`);

// Standard-Gruppen beim ersten Start (gleich in den Farben der CAD-Legende)
if (db.prepare('SELECT COUNT(*) AS n FROM trade_groups').get().n === 0) {
  const ins = db.prepare('INSERT INTO trade_groups (name, color, fill, sort) VALUES (?, ?, ?, ?)');
  CAD_GROUP_COLORS.forEach(([n, c, f], i) => ins.run(n, c, f, i));
}

// ---------------------------------------------------------------- Dosen richtig herum (einmalig)
// Diese CAD-Symbole standen auf dem Kopf (Anschluss unten) und werden jetzt mit dem Anschluss nach oben geliefert
// (gleiche Liste wie UPSIDE_DOWN in client/src/symbols.ts). Damit bereits Gesetztes genauso aussieht wie vorher, merkt sich
// 'symbolTurn', welche Symbole in älteren Plänen um 180° nachgedreht werden (macht der Editor beim Laden, siehe util.ts).
export const TURNED_SYMBOLS = [
  'cad_ins_std_cee_leg', 'cad_ins_std_leg', 'cad_ins_std_x_leg', 'cad_ins_std_sb_leg', 'cad_ins_std_sb_x_leg', 'cad_ins_std_d_leg',
  'cad_ins_std_l_leg', 'cad_ins_std_l_x_leg', 'cad_ins_std_d_x_leg', 'cad_iuk_d_leg', 'cad_iuk_d_x_leg', 'cad_a_c20aaf23e',
  'cad_a_c99557cf0', 'cad_tva_d_leg', 'cad_tva_d_v_leg',
];
if (!db.prepare("SELECT 1 FROM settings WHERE key = 'symbolTurn'").get()) {
  let lib = {};
  try { lib = JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'library'").get()?.value || '{}') || {}; } catch { lib = {}; }
  // schon selbst geänderte Zeichnungen bleiben, wie sie sind
  const turn = TURNED_SYMBOLS.filter((id) => !lib[id]?.prims);
  const half = (r) => ((Number(r) || 0) + 180) % 360;
  db.exec('BEGIN');
  try {
    // eigene Betriebsmittel mit so einem Symbol: ungedrehte stehen jetzt auch richtig, selbst gedrehte bleiben, wie sie sind
    for (const a of db.prepare("SELECT id, symbol_id, rotation FROM articles WHERE image = ''").all()) {
      if (!turn.includes(a.symbol_id) || lib[`art_${a.id}`]?.prims) continue;
      if (a.rotation) db.prepare('UPDATE articles SET rotation = ? WHERE id = ?').run(half(a.rotation), a.id);
      else turn.push(`art_${a.id}`);
    }
    // Vorlagen: Anordnung sieht aus wie vorher
    for (const t of db.prepare('SELECT id, items FROM templates').all()) {
      let items;
      try { items = JSON.parse(t.items); } catch { continue; }
      if (!Array.isArray(items) || !items.some((i) => turn.includes(i.symbolId))) continue;
      db.prepare('UPDATE templates SET items = ? WHERE id = ?').run(JSON.stringify(items.map((i) => (turn.includes(i.symbolId) ? { ...i, rotation: half(i.rotation) } : i))), t.id);
    }
    db.prepare("INSERT INTO settings (key, value) VALUES ('symbolTurn', ?)").run(JSON.stringify(turn));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
