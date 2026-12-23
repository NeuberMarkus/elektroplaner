# Elektroplaner – Anweisungen für Claude

Web-App für Elektroplanung direkt in PDF-Grundrissen (Büro am PC, Monteure am iPad).

## Umgang mit dem Nutzer

- Der Nutzer programmiert nicht. Antworte auf Deutsch, kurz und ohne Fachbegriffe, und erkläre
  Änderungen aus Sicht der Bedienung („Unter Ebenen gibt es jetzt …“).
- Entscheide technische Details selbst. Frag nach, bevor du Funktionen entfernst oder grundlegend änderst.
- Sag ehrlich, was getestet ist und was nicht (z. B. „nicht auf dem iPad geprüft“).

## Feste Regeln

- **Das Repository ist öffentlich.** Niemals Kundendaten, Baustellen, PDFs, Datenbanken, Passwörter oder
  Schlüssel hochladen. Vor jedem Commit `git status` prüfen.
- **Der Ordner `daten/` enthält echte Baustellen** (nur auf dem Büro-PC, nicht im Repository). Nie darin
  lesen, schreiben, löschen oder damit testen. Zum Testen immer `DATA_DIR` auf einen leeren,
  temporären Ordner setzen.
- **Vorhandene Daten müssen nach jedem Update weiter funktionieren.** Datenbank nur erweitern
  (neue Tabellen/Spalten in `server/db.js`), nie Spalten löschen oder umbenennen. Neue Felder in den
  Plandaten sind optional und bekommen in `normalizePlanData` (`client/src/util.ts`) einen Standardwert.
- Das Original-PDF eines Plans wird nie verändert. Einzeichnungen, Abdeckungen und Ebenen liegen getrennt
  in den Plandaten.
- Symbol-Bibliothek, Gruppen und Ordnerstruktur: Der Administrator ändert den Standard für alle (ohne Kennzeichnung), andere
  Benutzer nur für sich selbst (Tabelle `user_overrides`, orange markiert). Persönliche Namen nie in gemeinsame Daten speichern
  (`groupKey`, `folderStored`).
- Bedienung muss mit Maus **und** Finger/Stift funktionieren (iPad, Safari).

## Aufbau

| Pfad | Inhalt |
|---|---|
| `server/server.js` | Express-Server: Anmeldung, Projekte, Pläne, Sperren, Versionen, Dateien |
| `server/db.js` | SQLite (`node:sqlite`, in Node eingebaut), Tabellen und Erweiterungen |
| `server/backup.js` | tägliche Sicherung |
| `client/src/pages`, `client/src/components` | Seiten und Bausteine außerhalb des Editors |
| `client/src/editor/Editor.tsx` | Plan-Editor (Konva); sehr groß, gezielt suchen statt ganz lesen |
| `client/src/editor/pdf.ts` | PDF-Anzeige mit pdf.js |
| `client/src/editor/pdfStyles.ts` | Linien nach Stift erkennen und ausblenden (Möbel-Ebenen, Ausnahmen) |
| `client/src/editor/exportPdf.ts`, `exportExcel.ts` | Ausgabe als PDF und Excel |
| `client/src/symbols.ts`, `symbols-cad.ts` | Symbole |
| `client/src/symbolFill.ts` | eigene Farben je Symbol (Innenfläche ermitteln); gezeichnet wird immer `drawPrims(sym)`, nicht `sym.prims` |
| `client/src/types.ts` | Datenmodell der Pläne |
| `ANLEITUNG.md` | Bedienungsanleitung – bei neuen oder geänderten Funktionen mitpflegen |
| `README.md`, `ONLINE.md`, `deploy/` | Betrieb mit Docker/Portainer bzw. auf einem eigenen Server |

## Bauen und testen

```bash
npm ci
npx tsc --noEmit -p tsconfig.json                              # Typen prüfen
npm run build                                                  # Oberfläche nach client/dist
node --check server/server.js
DATA_DIR=$(mktemp -d) PORT=3100 node server/server.js          # Test-Server mit leeren Daten
```

- Braucht Node 24 oder neuer (das Docker-Image nutzt Node 24). In Cloud-Sitzungen ist oft Node 22
  voreingestellt, dann zuerst `export PATH=/opt/node24/bin:$PATH`.
- Auf einem leeren Test-Server wird beim ersten Aufruf ein Admin angelegt (`POST /api/auth/setup`).
- Test-PDFs bei Bedarf mit `pdf-lib` in einem temporären Ordner erzeugen. `*.pdf` wird nicht eingecheckt.
- Es gibt keine automatischen Tests. Geänderte Funktionen deshalb wirklich ausprobieren, nicht nur bauen.

## Hochladen

- Commit-Texte auf Deutsch, eine kurze erste Zeile.
- Am Büro-PC direkt auf `main` hochladen. In einer Cloud-Sitzung, die nur einen eigenen Zweig hochladen
  darf, einen Pull Request nach `main` anlegen und dem Nutzer sagen, dass er ihn noch übernehmen muss.
- Jede Änderung auf `main` startet `.github/workflows/docker.yml`: Image bauen, Container testen, nach
  `ghcr.io/neubermarkus/elektroplaner` hochladen. Danach prüfen, ob der Lauf grün ist.
- Es wird von mehreren Geräten aus gearbeitet (Büro-PC, Handy, iPad, andere PCs). Vor neuer Arbeit deshalb
  immer den aktuellen Stand von `main` holen und fertige Arbeit immer hochladen, nichts nur lokal liegen lassen.
- Auf den Büro-PC kommt der neue Stand mit „Elektroplaner aktualisieren.bat“.
