# Elektroplaner online stellen und aktualisieren

Ziel: Der Elektroplaner läuft auf einem eigenen kleinen Server in einem deutschen Rechenzentrum (Hetzner).
Büro und Monteure erreichen ihn dann von überall – auch mit dem iPad auf der Baustelle – über eine
sichere HTTPS-Adresse. Die vorhandenen Baustellen, Pläne und Benutzer werden mit umgezogen.

**Kosten:** Server ca. 4–6 € pro Monat, empfohlene Server-Sicherung bei Hetzner etwa 1 € zusätzlich
(aktuelle Preise bei Hetzner prüfen). Abrechnung monatlich, jederzeit kündbar.

**Datenschutz:** Hetzner hat Rechenzentren in Nürnberg und Falkenstein. Den Vertrag zur Auftragsverarbeitung
(AVV) schließt du in der Hetzner-Verwaltung unter „Datenschutz“ ab.

Was du brauchst: diesen Büro-PC und ca. 30 Minuten Zeit. Alle Dateien liegen im Ordner **`deploy`**.

---

## Schritt 1 – Server-Schlüssel erstellen (einmalig, 1 Minute)

Doppelklick auf **`deploy\1 Server-Schluessel erstellen.bat`**.

Es entsteht ein digitaler Schlüssel, mit dem sich dieser PC beim Server anmeldet (statt mit Passwort).
Der **öffentliche** Teil steht danach in der Zwischenablage – den brauchst du gleich bei Hetzner.

> Der geheime Teil liegt unter `C:\Users\<Name>\.ssh\elektroplaner_ed25519`. Nicht weitergeben,
> aber mit sichern – ohne ihn kannst du keine Updates einspielen (im Notfall hilft der Hetzner-Support).

## Schritt 2 – Server bei Hetzner anlegen (10 Minuten)

1. Auf **hetzner.com/cloud** ein Konto für die Firma anlegen (Rechnungsadresse, Zahlungsart).
2. In der Hetzner-Verwaltung (Cloud Console) ein **Projekt** „Elektroplaner“ anlegen und darin **„Server hinzufügen“**:
   | Einstellung | Wählen |
   |---|---|
   | Standort | **Nürnberg** oder **Falkenstein** |
   | Image | **Ubuntu 24.04** |
   | Typ | **Shared vCPU, x86**, kleinster Typ mit **2 CPU / 4 GB** (z. B. „CX22“; Namen ändern sich gelegentlich) – reicht für die ganze Firma |
   | Netzwerk | **Öffentliche IPv4** an (und IPv6) |
   | SSH-Keys | **„SSH-Key hinzufügen“** → mit **Strg+V** einfügen (aus Schritt 1), Name z. B. „Büro-PC“ |
   | Backups | **an** (Hetzner sichert den ganzen Server täglich, 7 Tage) |
   | Cloud config | Datei **`deploy\cloud-init.yaml`** mit dem Editor öffnen, **alles** markieren (Strg+A), kopieren und hier einfügen |
   | Name | `elektroplaner` |
3. **„Kostenpflichtig erstellen“**. Nach ca. 1 Minute steht der Server mit seiner **IP-Adresse** (z. B. `116.203.12.34`) in der Liste.
4. **3 Minuten warten** – der Server richtet sich in dieser Zeit selbst ein (Firewall, Docker, automatische Sicherheitsupdates).

## Schritt 3 – Elektroplaner auf den Server bringen (10 Minuten)

Doppelklick auf **`deploy\2 Server einrichten (mit Daten).bat`** und die **IP-Adresse** eingeben.

Das Skript
- stellt die aktuellen Daten von diesem PC zusammen (Baustellen, Pläne, Benutzer, PDFs, Logo, Stammdaten),
- lädt Programm und Daten verschlüsselt auf den Server,
- baut und startet den Elektroplaner (beim ersten Mal einige Minuten),
- öffnet am Ende den Browser mit der neuen Adresse, z. B. **`https://116-203-12-34.sslip.io`**.

Anmelden wie bisher – Benutzer und Passwörter sind dieselben.

> Beim ersten Aufruf kann es 1–2 Minuten dauern, bis das HTTPS-Zertifikat da ist. Dann einfach neu laden.

### Ab jetzt nur noch online arbeiten!
Nach dem Umzug den Elektroplaner auf diesem PC **nicht mehr** zum Planen benutzen, sonst gibt es zwei
verschiedene Stände. Der Ordner `daten` auf dem PC bleibt als Kopie des alten Stands erhalten.

### iPad und andere PCs
- Die neue Adresse in Safari öffnen → **Teilen → „Zum Home-Bildschirm“** (das alte Symbol mit der WLAN-Adresse löschen).
- Funktioniert jetzt überall mit Internet (WLAN oder Mobilfunk), nicht mehr nur im Büro-WLAN.

---

## Updates einspielen

Wenn ich (Claude) den Elektroplaner auf diesem PC geändert habe:

Doppelklick auf **`deploy\Server aktualisieren (Update).bat`** – fertig.

- Vor jedem Update wird automatisch eine **Sicherung** der Datenbank erstellt.
- Startet die neue Version nicht, wird **automatisch die vorige Version** wiederhergestellt – es geht nichts verloren.
- Wer den Planer gerade offen hat, sieht unten den Hinweis **„Neue Version … Jetzt neu laden“**. Gespeichert ist
  bereits alles; ein Tipp auf „Jetzt neu laden“ genügt.
- Die aktuelle Version steht unten auf der Seite „Verwaltung“.

## Eigene Adresse (z. B. planer.elektro-neuber.de) – später, optional

Die Adresse `…sslip.io` funktioniert sofort und ist sicher (HTTPS). Schöner ist eine eigene Unteradresse:

1. Wer eure Domain **elektro-neuber.de** betreut (Webhoster/Provider, bei dem auch die E-Mail-Adressen liegen, oder eure IT),
   legt einen **DNS-Eintrag** an:
   | Typ | Name | Wert |
   |---|---|---|
   | **A** | `planer` | die **IP-Adresse des Servers** |
2. Ca. 1 Stunde warten, dann Doppelklick auf **`deploy\Server-Adresse aendern.bat`** und `planer.elektro-neuber.de` eingeben.
3. Auf den iPads die neue Adresse wieder zum Home-Bildschirm hinzufügen.

## Sicherungen

| Was | Wo | Wie lange |
|---|---|---|
| Datenbank, täglich + vor jedem Update | auf dem Server in `/opt/elektroplaner/daten/sicherungen` | 30 Tage |
| PDFs und Logo | werden nie gelöscht oder überschrieben | dauerhaft |
| Ganzer Server (Hetzner-Backup) | Hetzner-Verwaltung → Server → Backups | 7 Tage |

Wiederherstellen eines älteren Plan-Stands geht wie bisher direkt im Plan über **„🕘 Versionen“**.

## Sicherheit – was eingebaut ist

- **HTTPS** (verschlüsselt), Zertifikat wird automatisch erneuert.
- **Anmeldesperre:** nach 10 falschen Passwörtern ist für 15 Minuten Schluss (Schutz vor Passwort-Raten).
- Anmeldung verfällt nach 30 Tagen; ausgetretene Mitarbeiter unter „Verwaltung“ auf **nicht aktiv** setzen.
- **Firewall:** nur HTTPS und die Wartungs-Verbindung (nur mit Schlüssel) sind offen.
- **Automatische Sicherheitsupdates** für das Betriebssystem.
- Tipp: Für alle Konten **gute Passwörter** (mind. 10 Zeichen) verwenden.

## Wenn etwas nicht geht

- **`deploy\Server-Status.bat`** zeigt, ob alles läuft, die Adresse, die Version und die letzten Sicherungen.
- Server hängt: in der Hetzner-Verwaltung **„Aus- und wieder einschalten“** – der Elektroplaner startet von selbst wieder.
- Sonst: mich (Claude) fragen und die Meldungen aus dem schwarzen Fenster mitschicken.

---

### Für Technik-Interessierte
- `Dockerfile` – baut das Programm (Node 24, läuft als Nicht-Admin-Benutzer)
- `deploy/docker-compose.yml` + `deploy/Caddyfile` – Programm + HTTPS-Vorschaltserver (Caddy, Let's Encrypt)
- `deploy/cloud-init.yaml` – Grundeinrichtung (Docker, ufw, fail2ban, unattended-upgrades, kein Passwort-Login)
- `deploy/server-install.sh` – Installation/Update auf dem Server, mit Sicherung und automatischem Zurückrollen
- `deploy/Server.ps1` – Windows-Seite (ssh/scp/tar sind in Windows enthalten)
- Daten auf dem Server: `/opt/elektroplaner/daten`, Einstellungen: `/opt/elektroplaner/.env` (DOMAIN, SETUP_KEY)
