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

// Standard-Gruppen beim ersten Start (gleich in den Farben der CAD-Legende)
if (db.prepare('SELECT COUNT(*) AS n FROM trade_groups').get().n === 0) {
  const ins = db.prepare('INSERT INTO trade_groups (name, color, fill, sort) VALUES (?, ?, ?, ?)');
  CAD_GROUP_COLORS.forEach(([n, c, f], i) => ins.run(n, c, f, i));
}
