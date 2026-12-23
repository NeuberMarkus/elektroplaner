# Elektroplaner

Elektroplanung direkt in PDF-Grundrissen: Steckdosen, Schalter, Leuchten und Leitungen auf den Plan
des Architekten setzen, Mengen zählen, Pläne als PDF ausgeben. Mehrere Benutzer (Büro, Monteure),
Versionen jedes Plans, tägliche Sicherung. Bedienung im Browser – am PC und auf dem iPad.

Technik: Node.js 24 (Express, eingebaute SQLite-Datenbank), Oberfläche mit React/Vite.
Das Docker-Image wird bei jedem Push automatisch gebaut:

```
ghcr.io/neubermarkus/elektroplaner:latest
```

Bedienungsanleitung für die Nutzer: [ANLEITUNG.md](ANLEITUNG.md) ·
Alternative Installation auf einem eigenen Hetzner-Server mit HTTPS: [ONLINE.md](ONLINE.md)

---

## Umgebungsvariablen

| Name | Standard | Beschreibung |
|---|---|---|
| `IMAGE` | `ghcr.io/neubermarkus/elektroplaner:latest` | Welches Image gestartet wird. Für eine feste Version z. B. `…:1.0.0` oder `…:sha-abc1234`. *(nur docker-compose.yml)* |
| `HOST_PORT` | `3000` | Port auf dem Server. Aufruf: `http://SERVER-IP:HOST_PORT` *(nur docker-compose.yml)* |
| `DATA_PATH` | `elektroplaner-daten` | Wo die Daten liegen: Name eines Docker-Volumes **oder** ein Ordner auf dem Server, z. B. `/opt/elektroplaner/daten`. *(nur docker-compose.yml)* |
| `PUBLIC` | `0` | `0` = Aufruf per `http://`. `1` = **nur** wenn ein HTTPS-Vorschaltserver davor steht (Anmelde-Cookie dann nur über HTTPS, HSTS an). Mit `1` und `http://` klappt die Anmeldung nicht! |
| `SETUP_KEY` | *(leer)* | Schutz beim allerersten Start: Wer den ersten Admin anlegt, muss diesen Schlüssel eingeben. Empfohlen, wenn der Server aus dem Internet erreichbar ist. |
| `BACKUP_KEEP_DAYS` | `30` | Wie viele Tage die täglichen Datenbank-Sicherungen aufgehoben werden (die letzten 5 bleiben immer). |
| `TZ` | `Europe/Berlin` | Zeitzone für Uhrzeiten in den Protokollen. |
| `PORT` | `3000` | Port **im** Container. Normalerweise nicht ändern. |
| `DATA_DIR` | `/data` | Daten-Ordner **im** Container. Normalerweise nicht ändern. |

Eine kommentierte Vorlage liegt in [`.env.example`](.env.example).

## Volumes und Ports

| | Im Container | Inhalt |
|---|---|---|
| Volume | `/data` | `elektroplaner.db` (Datenbank), `pdfs/` (eingelesene Pläne), `dateien/` (Fotos, Angebote …), `logo.bin`, `sicherungen/` (tägliche Sicherung der Datenbank) |
| Port | `3000/tcp` | Weboberfläche und Schnittstelle |

**Ohne das Volume gehen beim Neu-Erstellen des Containers alle Daten verloren.**
Der Container läuft als Benutzer `node` (ID 1000). Ein Ordner auf dem Server als `DATA_PATH` muss für
diese ID beschreibbar sein:

```bash
sudo mkdir -p /opt/elektroplaner/daten
sudo chown -R 1000:1000 /opt/elektroplaner/daten
```

---

## Installation in Portainer

### a) Variante „Stack“ (Web-Editor)

1. In Portainer die Umgebung (meist **local**) wählen → links **Stacks** → **+ Add stack**.
2. **Name:** `elektroplaner`
3. **Build method:** **Web editor**.
4. Den Inhalt von [`docker-compose.yml`](docker-compose.yml) aus diesem Repository komplett in das Feld kopieren.
5. Unten bei **Environment variables** → **+ Add an environment variable** die gewünschten Werte setzen, z. B.

   | name | value |
   |---|---|
   | `IMAGE` | `ghcr.io/neubermarkus/elektroplaner:latest` |
   | `HOST_PORT` | `3000` |
   | `SETUP_KEY` | *(eigenes Geheimwort)* |

   (Oder **Load variables from .env file** und eine ausgefüllte Kopie von `.env.example` hochladen.)
6. **Deploy the stack** klicken. Nach ca. 20 Sekunden steht der Container unter **Containers** auf
   **running (healthy)**.
7. Im Browser `http://SERVER-IP:3000` öffnen und den ersten Admin anlegen (bei gesetztem `SETUP_KEY`
   wird dieser abgefragt).

### b) Variante „Repository“ (Stack direkt aus GitHub)

1. **Stacks** → **+ Add stack** → Name `elektroplaner` → **Build method: Repository**.
2. **Repository URL:** `https://github.com/NeuberMarkus/elektroplaner`
3. **Repository reference:** `refs/heads/main`
4. **Compose path:** `docker-compose.yml`
5. **Authentication:** aus (das Repository ist öffentlich).
6. **Environment variables** wie bei Variante a) setzen.
7. Optional **GitOps updates** (automatisch aktualisieren) einschalten:
   - **Mechanism: Polling**, Intervall z. B. `5m`.
     Zusätzlich **Re-pull image** und **Force redeployment** einschalten. Dann holt Portainer bei
     jeder Abfrage das neueste Image. Ein neues Image ist ca. 10 Minuten nach einem Push fertig gebaut.
     Der Container wird nur neu gestartet, wenn es tatsächlich ein neues Image gibt.
   - **Mechanism: Webhook**: Portainer zeigt eine Webhook-Adresse an. Ein Aufruf dieser Adresse
     (z. B. `curl -X POST <Webhook-URL>`) aktualisiert den Stack sofort. Die Adresse ist geheim –
     nicht ins Repository schreiben.
8. **Deploy the stack**.

### c) Falls das Image privat ist

Das Image unter `ghcr.io` ist normalerweise öffentlich, weil das Repository öffentlich ist. Falls
Portainer beim Herunterladen trotzdem **„unauthorized“ / „denied“** meldet:

- **Entweder** auf GitHub das Paket öffentlich stellen: Profil → **Packages** → `elektroplaner` →
  **Package settings** → ganz unten **Change visibility → Public**.
- **Oder** die Registry in Portainer eintragen:
  1. Auf GitHub: **Settings → Developer settings → Personal access tokens → Tokens (classic) →
     Generate new token**, nur Haken bei **`read:packages`**, Ablaufdatum wählen, Token kopieren.
  2. In Portainer: **Registries** → **+ Add registry** → **Custom registry**
     - Name: `GitHub`
     - Registry URL: `ghcr.io`
     - **Authentication** an, Username: GitHub-Benutzername, Password: der Token
  3. Stack neu deployen.

---

## Update

- **Variante „Stack“ (Web-Editor):** **Stacks** → `elektroplaner` → **Editor** →
  **Update the stack** mit Haken bei **Re-pull image and redeploy**.
- **Variante „Repository“:** **Stacks** → `elektroplaner` → **Pull and redeploy**
  (bzw. automatisch per GitOps, siehe oben).
- **Ohne Portainer:**
  ```bash
  docker compose pull && docker compose up -d
  ```

Die Daten im Volume bleiben bei jedem Update erhalten. Wer den Planer gerade geöffnet hat, sieht unten
„Neue Version … Jetzt neu laden“. Vor größeren Updates empfiehlt sich eine Sicherung von Hand:

```bash
docker exec elektroplaner node server/backup.js vor-update
```

Neue Versionsnummer veröffentlichen: in `package.json` die Version erhöhen und einen Tag pushen
(`git tag v1.1.0 && git push --tags`). Das Image erhält dann zusätzlich die Tags `1.1.0` und `1.1`.

## Mit Claude weiterentwickeln (Handy, iPad, jeder PC)

1. In der Claude-App (oder im Browser auf `claude.ai/code`) mit demselben Claude-Konto anmelden und **Code** öffnen.
2. Beim ersten Mal GitHub verbinden und das Repository `NeuberMarkus/elektroplaner` freigeben.
3. Eine **Cloud**-Sitzung mit diesem Repository und dem Zweig `main` starten und beschreiben, was sich ändern soll.
   Die Regeln für das Projekt liest Claude aus [CLAUDE.md](CLAUDE.md).
4. Claude legt die Änderung als eigenen Zweig bzw. **Pull Request** ab. Erst mit **Merge** auf GitHub kommt sie
   nach `main`, und das Docker-Image wird neu gebaut.
5. Auf dem Büro-PC den Elektroplaner beenden und **„Elektroplaner aktualisieren.bat“** doppelklicken.
   Die Datenbank wird vorher gesichert.

Baustellen und Pläne liegen nicht auf GitHub. Claude sieht sie in einer Cloud-Sitzung nicht.

## Lokaler Start

Voraussetzung: Docker (bzw. Docker Desktop).

```bash
cp .env.example .env      # optional, Werte anpassen
docker compose up -d
```

Danach `http://localhost:3000` öffnen. Selbst bauen statt das fertige Image zu laden:

```bash
docker build -t elektroplaner .
docker run -d --name elektroplaner -p 3000:3000 -v elektroplaner-daten:/data elektroplaner
```

Ohne Docker (Windows, Entwicklung): `npm ci`, `npm run build`, `npm start` – Daten liegen dann im Ordner `daten`.

### Vorhandene Daten übernehmen

Den Inhalt des bisherigen Ordners `daten` (mit `elektroplaner.db`, `pdfs`, `dateien` …) in das Volume
kopieren, **während der Container gestoppt ist** und das alte Programm nicht mehr läuft:

```bash
docker stop elektroplaner
docker cp ./daten/. elektroplaner:/data/
docker start elektroplaner
```

Bei einem Ordner als `DATA_PATH` die Dateien einfach dorthin kopieren und `chown -R 1000:1000` ausführen.

---

## Fehlersuche

**Protokoll ansehen:** Portainer → **Containers** → `elektroplaner` → **Logs**
(oder `docker logs -f elektroplaner`). Beim Start steht dort „Elektroplaner läuft.“ und der Daten-Ordner.

| Problem | Ursache / Lösung |
|---|---|
| Anmeldung klappt nicht, man landet immer wieder auf der Anmeldeseite | `PUBLIC=1`, aber Aufruf per `http://`. → `PUBLIC=0` setzen oder HTTPS-Vorschaltserver verwenden. |
| `EACCES: permission denied, open '/data/…'` | Der Ordner bei `DATA_PATH` gehört nicht Benutzer 1000 → `sudo chown -R 1000:1000 <Ordner>`. |
| `port is already allocated` | Port 3000 ist belegt → `HOST_PORT` z. B. auf `3080` setzen. |
| `unauthorized` / `denied` beim Image-Download | Paket ist privat → siehe Abschnitt c). |
| Container „unhealthy“ | Logs ansehen. Meist kann die Datenbank im Volume nicht geöffnet werden (Rechte, voller Datenträger). |
| Nach Update alte Oberfläche | Im Browser neu laden; auf dem iPad die Web-App einmal schließen und neu öffnen. |
| Hochladen großer PDFs bricht ab | Ein Vorschaltserver (Nginx Proxy Manager …) begrenzt die Größe → dort z. B. `client_max_body_size 300m;` eintragen. |
| Erster Admin kann nicht angelegt werden | `SETUP_KEY` ist gesetzt → genau diesen Wert im Einrichtungs-Formular eingeben. |
