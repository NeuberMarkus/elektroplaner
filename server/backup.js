// Sicherung der Datenbank: konsistente Kopie per „VACUUM INTO“ (geht auch während des Betriebs).
// PDFs und Logo werden nie überschrieben oder gelöscht – sie liegen weiter im Ordner „pdfs“.
// Aufruf von Hand (z. B. vor einem Update):  node server/backup.js  [grund]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, DATA_DIR } from './db.js';

export const BACKUP_DIR = path.join(DATA_DIR, 'sicherungen');
const KEEP_DAYS = Number(process.env.BACKUP_KEEP_DAYS || 30);

export function makeBackup(reason = 'taeglich') {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const file = path.join(BACKUP_DIR, `elektroplaner-${stamp}-${reason.replace(/[^a-z0-9-]/gi, '')}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  // alte Sicherungen aufräumen (die letzten 5 bleiben immer)
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.db')).sort();
  const limit = Date.now() - KEEP_DAYS * 86_400_000;
  files.slice(0, -5).forEach((f) => {
    const p = path.join(BACKUP_DIR, f);
    if (fs.statSync(p).mtimeMs < limit) fs.rmSync(p);
  });
  return file;
}

/** Tägliche Sicherung: beim Start (falls heute noch keine) und dann alle 24 h */
export function scheduleBackups() {
  const today = new Date().toISOString().slice(0, 10);
  const has = fs.existsSync(BACKUP_DIR) && fs.readdirSync(BACKUP_DIR).some((f) => f.startsWith(`elektroplaner-${today}`));
  const run = () => { try { console.log('Sicherung erstellt:', path.basename(makeBackup())); } catch (e) { console.error('Sicherung fehlgeschlagen:', e.message); } };
  if (!has) run();
  setInterval(run, 24 * 3600_000).unref();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log('Sicherung erstellt:', makeBackup(process.argv[2] || 'manuell'));
}
