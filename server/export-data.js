// Daten für den Umzug auf den Server zusammenstellen (konsistente Kopie, geht auch während der Planer läuft)
// Aufruf: node server/export-data.js <zielordner>
import fs from 'node:fs';
import path from 'node:path';
import { db, DATA_DIR, PDF_DIR, FILES_DIR } from './db.js';

const out = path.resolve(process.argv[2] || 'daten-export');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
db.exec(`VACUUM INTO '${path.join(out, 'elektroplaner.db').replace(/'/g, "''")}'`);
fs.cpSync(PDF_DIR, path.join(out, 'pdfs'), { recursive: true });
// Dateien der Baustellen (Fotos, Angebote …)
fs.cpSync(FILES_DIR, path.join(out, 'dateien'), { recursive: true });
const logo = path.join(DATA_DIR, 'logo.bin');
if (fs.existsSync(logo)) fs.copyFileSync(logo, path.join(out, 'logo.bin'));
const n = (q) => db.prepare(q).get().n;
console.log(`Export fertig: ${n('SELECT COUNT(*) n FROM projects WHERE deleted_at IS NULL')} Baustellen, ${n('SELECT COUNT(*) n FROM plans WHERE deleted_at IS NULL')} Pläne, ${n('SELECT COUNT(*) n FROM users')} Benutzer, ${fs.readdirSync(path.join(out, 'pdfs')).length} PDF-Dateien`);
