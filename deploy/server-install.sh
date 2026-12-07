#!/bin/bash
# Läuft AUF DEM SERVER (wird von den Windows-Skripten hochgeladen und gestartet).
#   server-install.sh install [--ueberschreiben]  – Programm (und ggf. Daten aus upload/daten.tar) einspielen und starten
#   server-install.sh domain <adresse>            – Internet-Adresse ändern (z. B. planer.elektro-neuber.de)
#   server-install.sh status                      – Zustand anzeigen
set -euo pipefail
BASE=/opt/elektroplaner
UP=$BASE/upload
ENVF=$BASE/.env
COMPOSE="docker compose -p elektroplaner -f $BASE/app/deploy/docker-compose.yml --env-file $ENVF"

say() { echo ">>> $*"; }
envget() { grep -E "^$1=" "$ENVF" | head -1 | cut -d= -f2-; }
healthy() {
  for _ in $(seq 1 45); do
    if $COMPOSE exec -T app wget -qO- http://127.0.0.1:3000/api/version 2>/dev/null; then echo; return 0; fi
    sleep 2
  done
  return 1
}

# Grundeinrichtung (cloud-init) abwarten
if command -v cloud-init >/dev/null; then cloud-init status --wait >/dev/null 2>&1 || true; fi
command -v docker >/dev/null || { echo "FEHLER: Docker fehlt – wurde der Server mit cloud-init.yaml angelegt?"; exit 2; }
[ -f "$ENVF" ] || { echo "FEHLER: $ENVF fehlt – wurde der Server mit cloud-init.yaml angelegt?"; exit 2; }

case "${1:-install}" in
  install)
    mkdir -p $BASE/daten
    # Daten übernehmen (nur wenn mitgeschickt)
    if [ -f $UP/daten.tar ]; then
      if [ -f $BASE/daten/elektroplaner.db ] && [ "${2:-}" != "--ueberschreiben" ]; then
        echo "FEHLER: Auf dem Server gibt es schon Daten. Zum Überschreiben die Erstinstallation mit -DatenUeberschreiben starten."
        rm -f $UP/daten.tar
        exit 3
      fi
      if [ -f $BASE/daten/elektroplaner.db ]; then
        say "Bisherige Server-Daten werden nach daten-alt-$(date +%F-%H%M) verschoben"
        $COMPOSE down 2>/dev/null || true
        mv $BASE/daten $BASE/daten-alt-$(date +%F-%H%M); mkdir -p $BASE/daten
      fi
      say "Übernehme Daten"
      tar -xf $UP/daten.tar -C $BASE/daten
      rm -f $BASE/daten/elektroplaner.db-wal $BASE/daten/elektroplaner.db-shm
      rm -f $UP/daten.tar
    fi
    chown -R 1000:1000 $BASE/daten

    # Sicherung vor dem Update (wenn schon ein Programm läuft)
    if [ -d $BASE/app ] && $COMPOSE ps -q app 2>/dev/null | grep -q .; then
      say "Sicherung vor dem Update"
      $COMPOSE exec -T app node server/backup.js vor-update || echo "(Sicherung nicht möglich – weiter)"
    fi

    say "Spiele neue Programmversion ein"
    rm -rf $BASE/app.new && mkdir -p $BASE/app.new
    tar -xf $UP/app.tar -C $BASE/app.new
    find $BASE/app.new/deploy -name '*.sh' -exec sed -i 's/\r$//' {} +
    rm -f $UP/app.tar
    if [ -d $BASE/app ]; then rm -rf $BASE/app.old; mv $BASE/app $BASE/app.old; fi
    mv $BASE/app.new $BASE/app

    say "Baue und starte (dauert beim ersten Mal einige Minuten)"
    if $COMPOSE up -d --build --remove-orphans && healthy; then
      say "FERTIG – läuft"
      docker image prune -f >/dev/null 2>&1 || true
    else
      echo "FEHLER: Die neue Version startet nicht."
      if [ -d $BASE/app.old ]; then
        say "Stelle die vorige Version wieder her"
        rm -rf $BASE/app.fehler; mv $BASE/app $BASE/app.fehler; mv $BASE/app.old $BASE/app
        $COMPOSE up -d --build --remove-orphans || true
      fi
      $COMPOSE logs --tail 40 app || true
      exit 4
    fi
    echo "ADRESSE=https://$(envget DOMAIN)"
    USERS=$($COMPOSE exec -T app node -e "import('./server/db.js').then(m=>console.log(m.db.prepare('SELECT COUNT(*) n FROM users').get().n))" 2>/dev/null || echo "?")
    if [ "$USERS" = "0" ]; then echo "SETUP_KEY=$(envget SETUP_KEY)"; fi
    ;;

  domain)
    NEW="${2:?Adresse fehlt}"
    sed -i "s/^DOMAIN=.*/DOMAIN=$NEW/" "$ENVF"
    $COMPOSE up -d caddy
    say "Adresse geändert: https://$NEW (Zertifikat wird in ca. 1 Minute geholt)"
    ;;

  status)
    $COMPOSE ps
    echo "ADRESSE=https://$(envget DOMAIN)"
    $COMPOSE exec -T app wget -qO- http://127.0.0.1:3000/api/version 2>/dev/null && echo
    echo "Sicherungen:"; ls -1t $BASE/daten/sicherungen 2>/dev/null | head -5
    df -h / | tail -1
    ;;

  *) echo "Unbekannter Befehl: $1"; exit 1 ;;
esac
