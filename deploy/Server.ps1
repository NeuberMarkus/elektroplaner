# Elektroplaner - Server-Werkzeug (laeuft auf dem Buero-PC, Windows)
#   -Aktion schluessel   SSH-Schluessel erstellen (einmalig) und in die Zwischenablage kopieren
#   -Aktion einrichten   Erstinstallation: Programm + vorhandene Daten auf den Server bringen
#   -Aktion update       neue Programmversion einspielen (Sicherung vorher, bei Fehler zurueck)
#   -Aktion adresse      eigene Internet-Adresse einstellen (z. B. planer.elektro-neuber.de)
#   -Aktion status       Zustand des Servers anzeigen
# Hinweis: Absichtlich ohne Umlaute (Windows PowerShell 5.1 liest Skripte sonst falsch).
param(
  [ValidateSet('schluessel', 'einrichten', 'update', 'adresse', 'status')] [string]$Aktion = 'status',
  [string]$Server = '',
  [switch]$OhneDaten,
  [switch]$DatenUeberschreiben
)
$ErrorActionPreference = 'Stop'
$Projekt = Split-Path -Parent $PSScriptRoot
$Key = Join-Path $env:USERPROFILE '.ssh\elektroplaner_ed25519'
$AdressDatei = Join-Path $PSScriptRoot 'server-adresse.txt'
$Tmp = Join-Path $env:TEMP 'elektroplaner-deploy'
$env:Path = "$env:LOCALAPPDATA\Programs\node-v26.13.1-win-x64;$env:Path"

function Stop-Fehler([string]$msg) { Write-Host ""; Write-Host "FEHLER: $msg" -ForegroundColor Red; exit 1 }
function Write-Schritt([string]$msg) { Write-Host ""; Write-Host ">> $msg" -ForegroundColor Cyan }

function Get-Server {
  if ($Server) { $s = $Server }
  elseif (Test-Path $AdressDatei) { $s = (Get-Content $AdressDatei -Raw).Trim() }
  else { $s = (Read-Host 'IP-Adresse des Servers (steht bei Hetzner, z. B. 116.203.12.34)').Trim() }
  if (-not $s) { Stop-Fehler 'Keine Server-Adresse angegeben.' }
  Set-Content -Path $AdressDatei -Value $s -Encoding ASCII
  return $s
}

# Befehl auf dem Server ausfuehren; Ausgabe wird angezeigt, Rueckgabe = Exit-Code
function Invoke-Ssh([string]$srv, [string]$cmd) {
  & ssh -i $Key -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 -o ServerAliveInterval=30 "root@$srv" $cmd | Out-Host
  return $LASTEXITCODE
}
# Befehl auf dem Server ausfuehren und dessen Text zurueckgeben
function Get-SshText([string]$srv, [string]$cmd) {
  return (& ssh -i $Key -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 "root@$srv" $cmd) -join "`n"
}
function Send-Datei([string]$srv, [string]$datei, [string]$ziel) {
  & scp -i $Key -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 $datei "root@${srv}:$ziel" | Out-Host
  if ($LASTEXITCODE -ne 0) { Stop-Fehler "Hochladen von $(Split-Path -Leaf $datei) fehlgeschlagen." }
}
function Test-Werkzeuge {
  foreach ($t in 'ssh', 'scp', 'tar') { if (-not (Get-Command $t -ErrorAction SilentlyContinue)) { Stop-Fehler "Das Windows-Programm '$t' fehlt (Windows-Einstellungen > Optionale Features > OpenSSH-Client)." } }
  if (-not (Test-Path $Key)) { Stop-Fehler 'Noch kein Server-Schluessel. Zuerst "1 Server-Schluessel erstellen" ausfuehren.' }
}
function New-AppPaket {
  New-Item -ItemType Directory -Force $Tmp | Out-Null
  $tar = Join-Path $Tmp 'app.tar'
  if (Test-Path $tar) { Remove-Item $tar -Force }
  & tar -cf $tar --exclude ./node_modules --exclude ./client/dist --exclude ./daten --exclude ./.claude --exclude ./deploy/server-adresse.txt --exclude '*.pdf' -C $Projekt . | Out-Host
  if ($LASTEXITCODE -ne 0) { Stop-Fehler 'Programmpaket konnte nicht erstellt werden.' }
  return $tar
}
function Invoke-Install([string]$srv, [string]$extra) {
  Send-Datei $srv (Join-Path $PSScriptRoot 'server-install.sh') '/opt/elektroplaner/upload/server-install.sh'
  $code = Invoke-Ssh $srv "sed -i 's/\r$//' /opt/elektroplaner/upload/server-install.sh && bash /opt/elektroplaner/upload/server-install.sh install $extra"
  return $code
}

switch ($Aktion) {
  'schluessel' {
    if (-not (Get-Command ssh-keygen -ErrorAction SilentlyContinue)) { Stop-Fehler 'ssh-keygen fehlt (Windows-Einstellungen > Optionale Features > OpenSSH-Client).' }
    if (-not (Test-Path $Key)) {
      New-Item -ItemType Directory -Force (Split-Path $Key) | Out-Null
      & ssh-keygen -t ed25519 -N '""' -C 'elektroplaner-buero' -f $Key | Out-Null
      if (-not (Test-Path $Key)) { & ssh-keygen -t ed25519 -N "" -C 'elektroplaner-buero' -f $Key | Out-Null }
      if (-not (Test-Path $Key)) { Stop-Fehler 'Schluessel konnte nicht erstellt werden.' }
      Write-Host 'Neuer Schluessel erstellt.' -ForegroundColor Green
    } else { Write-Host 'Schluessel ist schon vorhanden.' -ForegroundColor Green }
    $pub = (Get-Content "$Key.pub" -Raw).Trim()
    Set-Clipboard -Value $pub
    Write-Host ''
    Write-Host 'Der OEFFENTLICHE Schluessel ist jetzt in der Zwischenablage.' -ForegroundColor Yellow
    Write-Host 'Bei Hetzner beim Anlegen des Servers unter "SSH-Keys" > "SSH-Key hinzufuegen" einfuegen (Strg+V).'
    Write-Host ''
    Write-Host $pub
    Write-Host ''
    Write-Host "Die geheime Haelfte bleibt auf diesem PC: $Key  (nicht weitergeben, aber mitsichern!)"
  }

  'einrichten' {
    Test-Werkzeuge
    $srv = Get-Server
    Write-Schritt "Verbinde mit $srv"
    if ((Invoke-Ssh $srv 'echo ok') -ne 0) { Stop-Fehler 'Keine Verbindung. Laeuft der Server schon 2-3 Minuten? Stimmt die IP? Wurde der SSH-Schluessel bei Hetzner hinterlegt?' }
    Write-Schritt 'Warte, bis die Grundeinrichtung des Servers fertig ist (kann beim ersten Mal ein paar Minuten dauern)'
    if ((Invoke-Ssh $srv 'cloud-init status --wait >/dev/null 2>&1; mkdir -p /opt/elektroplaner/upload; test -f /opt/elektroplaner/.env') -ne 0) { Stop-Fehler 'Der Server wurde nicht mit cloud-init.yaml angelegt (Datei /opt/elektroplaner/.env fehlt). Siehe ONLINE.md, Schritt 2.' }

    if (-not $OhneDaten) {
      Write-Schritt 'Stelle die vorhandenen Daten zusammen (Baustellen, Plaene, Benutzer, PDFs, Logo)'
      $exp = Join-Path $Tmp 'daten'
      Push-Location $Projekt
      & node server/export-data.js $exp
      $ok = $LASTEXITCODE
      Pop-Location
      if ($ok -ne 0) { Stop-Fehler 'Daten konnten nicht exportiert werden.' }
      $dtar = Join-Path $Tmp 'daten.tar'
      if (Test-Path $dtar) { Remove-Item $dtar -Force }
      & tar -cf $dtar -C $exp .
      Write-Schritt 'Lade Daten hoch'
      Send-Datei $srv $dtar '/opt/elektroplaner/upload/daten.tar'
      Remove-Item $dtar, $exp -Recurse -Force
    }
    Write-Schritt 'Lade Programm hoch'
    Send-Datei $srv (New-AppPaket) '/opt/elektroplaner/upload/app.tar'
    Write-Schritt 'Installiere auf dem Server'
    $extra = ''; if ($DatenUeberschreiben) { $extra = '--ueberschreiben' }
    $out = Invoke-Install $srv $extra
    if ($out -ne 0) { Stop-Fehler 'Installation fehlgeschlagen (siehe Meldungen oben).' }
    $url = (Get-SshText $srv "grep ^DOMAIN= /opt/elektroplaner/.env | cut -d= -f2").Trim()
    Write-Host ''
    Write-Host "FERTIG. Der Elektroplaner ist erreichbar unter:  https://$url" -ForegroundColor Green
    Write-Host 'Beim allerersten Aufruf kann das HTTPS-Zertifikat noch 1-2 Minuten brauchen.'
    if ($OhneDaten) { Write-Host 'Fuer das erste Konto wird der SETUP_KEY von oben gebraucht.' -ForegroundColor Yellow }
    Start-Process "https://$url"
  }

  'update' {
    Test-Werkzeuge
    $srv = Get-Server
    Write-Schritt "Verbinde mit $srv"
    if ((Invoke-Ssh $srv 'mkdir -p /opt/elektroplaner/upload && echo ok') -ne 0) { Stop-Fehler 'Keine Verbindung zum Server.' }
    Write-Schritt 'Lade neue Programmversion hoch'
    Send-Datei $srv (New-AppPaket) '/opt/elektroplaner/upload/app.tar'
    Write-Schritt 'Installiere (vorher automatische Sicherung)'
    if ((Invoke-Install $srv '') -ne 0) { Stop-Fehler 'Update fehlgeschlagen - die vorige Version laeuft weiter (siehe Meldungen oben).' }
    Write-Host ''
    Write-Host 'FERTIG. Geoeffnete Browser/iPads zeigen in den naechsten Minuten "Neue Version - neu laden".' -ForegroundColor Green
  }

  'adresse' {
    Test-Werkzeuge
    $srv = Get-Server
    $neu = (Read-Host 'Neue Adresse (z. B. planer.elektro-neuber.de) - der DNS-Eintrag muss schon auf die Server-IP zeigen').Trim()
    if ($neu -notmatch '^[a-z0-9.-]+\.[a-z]{2,}$') { Stop-Fehler 'Ungueltige Adresse.' }
    $ip = (Resolve-DnsName $neu -Type A -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress } | Select-Object -First 1).IPAddress
    if ($ip -ne $srv) { Write-Host "Achtung: $neu zeigt auf '$ip', nicht auf $srv. Erst den DNS-Eintrag pruefen (kann bis zu 1 Stunde dauern)." -ForegroundColor Yellow; if ((Read-Host 'Trotzdem umstellen? (j/n)') -ne 'j') { exit 1 } }
    Send-Datei $srv (Join-Path $PSScriptRoot 'server-install.sh') '/opt/elektroplaner/upload/server-install.sh'
    if ((Invoke-Ssh $srv "sed -i 's/\r$//' /opt/elektroplaner/upload/server-install.sh && bash /opt/elektroplaner/upload/server-install.sh domain $neu") -ne 0) { Stop-Fehler 'Umstellen fehlgeschlagen.' }
    Write-Host "FERTIG: https://$neu" -ForegroundColor Green
  }

  'status' {
    Test-Werkzeuge
    $srv = Get-Server
    Send-Datei $srv (Join-Path $PSScriptRoot 'server-install.sh') '/opt/elektroplaner/upload/server-install.sh'
    Invoke-Ssh $srv "sed -i 's/\r$//' /opt/elektroplaner/upload/server-install.sh && bash /opt/elektroplaner/upload/server-install.sh status" | Out-Null
  }
}
