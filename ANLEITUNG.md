# Elektroplaner – Anleitung

## Starten
1. Im Ordner `Dokumente\Elektroplaner` doppelt auf **„Elektroplaner starten.bat“** klicken.
2. Ein schwarzes Fenster öffnet sich (das ist der Server – **offen lassen**, solange gearbeitet wird).
3. Der Browser öffnet automatisch `http://localhost:3000`.
4. Beim allerersten Start legst du dein **Inhaber/Admin-Konto** an.

Beenden: das schwarze Fenster schließen. Es geht nichts verloren – gespeichert wird automatisch.

> Windows fragt beim ersten Start evtl., ob „Node.js“ im Netzwerk kommunizieren darf.
> „Private Netzwerke“ erlauben – das braucht das iPad, um sich zu verbinden.

## iPad benutzen (im selben WLAN)
Im schwarzen Fenster steht eine Zeile wie `Im WLAN (iPad): http://192.168.178.25:3000`.
Diese Adresse im Safari auf dem iPad eingeben. Tipp: „Teilen → Zum Home-Bildschirm“ – dann startet
die App wie eine normale App. Bedienung: **Apple Pencil** zeichnet/wählt aus,
**ein Finger** verschiebt die Ansicht, **zwei Finger** zoomen.
(Umschaltbar im Plan unter „Ebenen → Bedienung“.)

## Bedienung im Plan
| Was | Wie |
|---|---|
| Symbol einfügen | links in den Plan ziehen – oder antippen und dann in den Plan tippen (mehrfach möglich, Esc = fertig). Rastet **dicht unter/neben** anderen Symbolen ein (orange Hilfslinie, kleiner Spalt wie beim Schalter über der Steckdose); Alt gedrückt = frei |
| Rahmen (1- bis 5-fach) | links „Rahmen 3-fach“ setzen und befüllen – oder Betriebsmittel antippen → rechts „2-fach“ usw. – siehe „Rahmen“ |
| Auswählen | anklicken; Rahmen aufziehen = mehrere (Linien, Wände, Rechtecke usw. werden schon mitgenommen, wenn der Rahmen nur ein kleines Stück davon berührt; Räume nur, wenn sie ganz drin sind); statt Rechteck geht auch **Linie** oder **Lasso** (unten wählen); Umschalt+Klick = hinzufügen |
| Drehen | Drehgriff oben am Auswahlrahmen, Taste **R** (Umschalt+R = andersherum), oder Feld „Drehung“. Rechts bei **„Einrasten“** den Schritt wählen: 1°, **5° (Standard)**, 15°, 45°, 90° oder „frei“ – gilt für Griff, Taste R und die ⟲/⟳-Knöpfe |
| Größe | Eckgriffe ziehen oder Feld „Größe %“ |
| Kopieren / Einfügen / Duplizieren | Strg+C / Strg+V / Strg+D |
| Löschen | Entf |
| Rückgängig / Wiederholen | Strg+Z / Strg+Y |
| Zoom | Mausrad, + / −, Klick auf „%“ = ganzer Plan |
| Verschieben | Leertaste gedrückt halten + ziehen, mittlere Maustaste, oder Werkzeug „Hand“ |
| Text | Werkzeug „T Text“, in den Plan klicken, rechts Text eingeben |
| Bild (Foto, Skizze, Logo) | oben **„🖼 Bild“** (iPad: auch Kamera) – oder am PC die Bilddatei einfach in den Plan ziehen – siehe „Bilder im Plan“ |
| Farbige Markierung hinter den Symbolen | „Ebenen“ → „Farbige Markierung hinter den Betriebsmitteln“ (gilt für dieses Gerät und als Vorgabe für den PDF-Export) |
| Wände, Türen, Fenster, Treppen | Werkzeug „🧱 Bauteile“ (Wand: W, Türen usw.: B) – siehe „Bauteile“ |
| Linien / Formen / Abdecken | Werkzeug „✎ Zeichnen“ (L) – siehe „Umzeichnen“ |
| Blaue gestrichelte Auswahl-Linie weg | Esc drücken oder mit „↖ Auswahl“ ins Leere tippen. Beim Zeichnen wird sie gar nicht angezeigt. |
| Messen | Werkzeug „📏 Messen“ (M) – siehe „Maßstab und Messen“ |

## Bilder im Plan
- **Einfügen:** oben **„🖼 Bild“** antippen und ein oder mehrere Bilder wählen (am iPad geht auch direkt die Kamera) –
  oder am PC die Bilddatei aus dem Explorer **in den Plan ziehen** (landet dort, wo man loslässt).
- **Bearbeiten:** an den **blauen Ecken** größer/kleiner ziehen, am **runden Griff** oben drehen, in der Mitte anfassen zum Verschieben.
  Rechts: **Deckkraft** (z. B. 50 %, damit der Plan durchscheint), **dünner Rahmen**, Drehung und Breite genau eintippen.
- Bilder liegen **unter** Symbolen, Texten und Zeichnungen. Eigene Ebene „Bilder“ (rechts unter „Ebenen“) zum Ausblenden/Sperren.
- Sie kommen mit in den **PDF-Druck** (abwählbar unter „Inhalt → Bilder“) und zählen **nicht** in der Stückliste.
- Große Fotos werden beim Einfügen automatisch verkleinert (max. 2400 Pixel), damit Plan und PDF nicht riesig werden.
- Monteure dürfen Bilder einfügen (wie Symbole – orange markiert, das Büro prüft).

## Bild als Plan (Foto, Scan, Handskizze)
Bei der Baustelle **„+ Plan hochladen (PDF oder Bild)“** – statt eines PDFs einfach ein Bild wählen. Es wird automatisch
in ein PDF umgewandelt (mindestens A4, höchstens A0) und ist dann ein ganz normaler Plan.
Ein Bild hat keinen Maßstab: Zum Messen danach im Plan unter „Maßstab und Messen“ eine bekannte Länge **einmessen**.

## Leerer Plan (ohne Grundriss)
Kein Plan vom Architekten vorhanden? Dann den Grundriss selbst bauen:
1. In der Baustelle **„+ Leerer Plan“** antippen, Name (z. B. „EG“), **Papierformat** (A4–A0, quer/hoch)
   und **Maßstab** (z. B. 1:50) wählen. Die App zeigt, wie viel Fläche auf das Blatt passt (A3 quer bei 1:50 ≈ 21 × 14,8 m).
2. **Wände** zeichnen („🧱 Bauteile“ → „Wand“, Taste W): Startpunkt antippen, dann die **Länge eintippen** (z. B. `4,20`) und
   - **Enter** = in Richtung des Mauszeigers, oder
   - einen der **Pfeile → ↓ ← ↑** antippen (praktisch auf dem iPad).
   Das Feld „Länge“ steht oben in der Hinweisleiste, sobald das Wand-Werkzeug an ist (nutzbar ab dem ersten Punkt).
   Kommt man wieder am Startpunkt an, schließt sich die Wand automatisch. Wandart (Neu/Bestand/Abbruch) und Stärke unten wählen.
   **Länge nachträglich ändern:** fertige Wand antippen → rechts unter „Länge je Stück“ die neue Länge eintippen, Enter.
   Bei geschlossenen Wänden wird **gestreckt** (alles hinter dem Stückende rückt mit, ein Rechteck bleibt rechtwinklig),
   bei offenen Wänden rücken die folgenden Stücke mit. Türen/Fenster bleiben dabei an ihrem Platz.
   Ecken rasten **rechtwinklig (90°)** zum vorigen Wandstück ein – auch wenn das Haus schräg liegt (orangenes Winkelzeichen).
   Das Eintippen von Längen geht genauso bei **Linien** und **Räumen**.
3. **Türen, Fenster, Treppen** ebenfalls unter „🧱 Bauteile“ einsetzen (siehe unten), danach Räume und Betriebsmittel wie gewohnt.

## Bauteile (Wände, Türen, Fenster, Öffnungen, Treppen)
Werkzeug **„🧱 Bauteile“** (Taste W = Wand, B = Türen usw.). Unten die Art wählen – bei Türen/Fenstern auch die Breite (übliche Rohbaumaße zur Auswahl):

| Bauteil | So geht's |
|---|---|
| **Wand** | Punkte antippen oder Länge eintippen (siehe „Leerer Plan“). Art: **Neu** (rot), **Abbruch** (gelb), **Bestand** (grau); Wandstärke in cm. Ecken rasten rechtwinklig zum vorigen Stück ein – auch beim Ansetzen an eine vorhandene Wand. Führt man eine Wand **auf eine andere Wand zu**, endet sie genau dort, wo sie **rechtwinklig** (bzw. im eingerasteten Winkel) auftrifft – auch bei schrägen Wänden; die ganze Wanddicke zählt als Fangbereich. Alt gedrückt = frei. |
| **Tür, Tür 2-flügelig, Schiebetür, Öffnung, Fenster** | auf eine **Wand tippen** – das Bauteil rastet in der Wand ein, übernimmt Richtung und Wandstärke und schneidet die Wand auf. Eine Tür **schlägt zu der Seite auf, auf der du tippst**. Neben einer Wand wird frei gesetzt (R = drehen). |
| **Treppe** | Rechteck **aufziehen** – der Lauf geht in Längsrichtung, die Stufen werden aus der Länge berechnet (ca. 27 cm Auftritt). Nur antippen = Standardgröße (Breite, Länge und Stufen unten einstellbar). |
| **Wendeltreppe** | antippen; Durchmesser und Stufen unten wählen. |

- **Ändern:** Bauteil anklicken → rechts Breite, Wandstärke bzw. Lauflänge, Stufen, Farbe und eine **Beschriftung** (z. B. „T01“, „BRH 0,90“).
  Knöpfe **„↔ Anschlag“** (Türband links/rechts), **„↕ Aufschlag“** (andere Wandseite), bei Treppen **„↕ Laufrichtung“**, **„⟳ 90°“**.
- **Versetzen:** an der Tür/dem Fenster ziehen – rastet an jeder Wand wieder ein und dreht sich mit. Zieht man eine Tür aus dem Raum an eine Wand, schlägt sie in den Raum auf.
- Bauteile liegen auf der Ebene **„Umzeichnen“** und kommen mit dem Häkchen „Umzeichnungen, Türen/Fenster/Treppen …“ in den PDF-Export.

## Rahmen (Schalterprogramm 1- bis 5-fach)
Ein Rahmen hat feste **Plätze** (3-fach = 3 Plätze) im engen Abstand, wie Schalter über Steckdose. Zwei Wege:

**A) Rahmen zuerst setzen, dann befüllen**
1. Links ganz oben unter „Rahmen“ z. B. **„Rahmen 3-fach“** antippen, darunter **senkrecht/waagerecht** wählen (oder Taste R), in den Plan tippen.
2. Betriebsmittel wie gewohnt setzen oder hineinziehen: Tippt/zieht man **in den Rahmen**, springt das Symbol auf den **nächsten freien Platz**.
   Die Platzgrenzen sind nur im Editor ganz dezent gestrichelt zu sehen, nicht im PDF.

**B) Erst Betriebsmittel, dann Rahmen**
1. Die Betriebsmittel antippen (mehrere: Auswahlrahmen aufziehen oder Umschalt+Klick).
2. Rechts unter „Rahmen“ **2-fach** (3-fach …) antippen – die Symbole rücken sofort auf die Plätze im Rahmen
   (das erste bleibt stehen, die anderen rücken darunter bzw. daneben). „ohne“ entfernt den Rahmen.

- **Ändern:** ein Symbol im Rahmen antippen → rechts die Fachzahl umstellen; die Symbole rücken mit.
- **Verschieben:** „Rahmen mit Inhalt auswählen“ antippen, dann an einem Symbol ziehen – Rahmen und Inhalt wandern zusammen.
  Ein einzelnes Symbol herausziehen nimmt es aus dem Rahmen.
- Im Rahmen werden die Betriebsmittel automatisch **etwas kleiner** gezeichnet (auch im PDF), damit sie nicht am Rahmen anliegen.
- **Zählung, Excel und PDF-Stückliste** enthalten die Rahmen als eigene Zeilen („Rahmen 3-fach“ …), auch leere und je Raum.

## Wer ändert was? (Administrator und Benutzer)
Das gilt für die **Symbol-Bibliothek**, die **Gruppen/Farben** und die **Ordner je Baustelle**:
- **Administrator:** Seine Änderungen sind der **Standard für alle** – als wären sie schon immer so gewesen, ohne Kennzeichnung.
- **Büro:** Darf ebenfalls ändern, das gilt aber **nur für ihn selbst**. Geändertes ist orange markiert („von dir geändert“),
  im Plan links mit einem **orangen Punkt** am Symbol. Mit **↺** gilt wieder der Standard. Alle anderen merken davon nichts.
- **Achtung:** Eigene Farben und Zeichnungen erscheinen auch in den **PDFs, die dieser Benutzer erstellt**.
- Nur der Administrator kann Symbole und Gruppen **löschen**, Ordner hinzufügen oder entfernen und die CAD-Farben übernehmen.
  **Neue** Gruppen und **eigene Betriebsmittel** (Stammdaten) gelten immer für alle, auch wenn das Büro sie anlegt.
- Ändert der Administrator etwas, das ein Benutzer für sich angepasst hat, behält der Benutzer an dieser Stelle seine eigene Einstellung.

## Symbol-Bibliothek verwalten
„Verwaltung“ → Stammdaten → **„Symbol-Bibliothek (mitgelieferte Betriebsmittel)“** – oder im Plan links „⚙ Symbole verwalten“.
- **Haken weg** = Symbol ausblenden („wegstreichen“); der Haken am Ordner blendet den ganzen Ordner aus (z. B. „CAD · Zeitdienstanlage“).
  Bereits gesetzte Symbole bleiben in den Plänen und werden weiter gezählt. „nur ausgeblendete“ zeigt, was weggestrichen ist.
- **Löschen (nur Administrator):** 🗑 in der Zeile bzw. „Ordner löschen“. Das Symbol verschwindet aus der Auswahl im Plan
  **und** aus dieser Liste. Gesetzte Betriebsmittel bleiben in den Plänen. Zurückholen: Knopf **„🗑 Gelöschte (n)“** → „Wiederherstellen“.
  Eigene Betriebsmittel (Stammdaten oben) löscht man mit „Löschen“ in ihrer Zeile.
- **Name**, **Ordner** (Kategorie in der Liste links; neuer Name = neuer Ordner), **Gruppe** (Farbe/Gewerk beim Einfügen) und **Stück je Symbol** direkt ändern.
  Für einen ganzen Ordner: „Gruppe für alle …“ und „Ordner umbenennen“.
- **Hinzufügen:** „+ Neues Betriebsmittel“ (Stammdaten) oder bei einem Symbol **„Kopie“** – dann mit Hersteller, Art.-Nr. und Preis.
- **In vorhandene Ordner einsortieren:** Eigene Betriebsmittel (Stammdaten) lassen sich in einen Ordner der Symbol-Bibliothek
  schieben (z. B. „Elektro Neuber (CAD)“) – dann stehen sie im Plan links genau dort statt unter „Stammdaten · …“.
  Dazu in der Liste in der Spalte **„Ordner“** den Ordner wählen (geht auch am iPad) oder die Zeile am Griff **⠿** auf einen
  Ordner der Symbol-Bibliothek ziehen. Dort stehen sie dann blau markiert als „eigenes Betriebsmittel“; **„Herausnehmen“**
  holt sie zurück. Beim „Ordner umbenennen“ wandern sie mit. Beim Anlegen geht es auch über das Feld „Ordner (links im Plan)“.
- **Drehen:** In der Liste mit **⟳** (90° je Klick) – bei den eigenen Stammdaten und bei der Symbol-Bibliothek.
  Oder im Fenster „Betriebsmittel bearbeiten“ unter dem Symbol mit **⟲ / ⟳**, bzw. im Zeichen-Fenster (✎) mit „⟲ 90° / ⟳ 90°“.
  Das gilt für neu gesetzte und für schon gesetzte Symbole in allen Plänen. Eigene Bilder werden dabei selbst mitgedreht.
- **Zurück zum Original (Administrator):** Zeichnung und Farben über **🎨 ✎ → „↺ Wie geliefert“**, Name durch Leeren des Feldes, die ganze Bibliothek mit „Alles zurücksetzen“.
  Benutzer verwerfen ihre eigenen Änderungen mit **↺** in der Zeile oder „↺ Meine Änderungen verwerfen“.
- **Steckdosen, Daten- und Antennendosen** der CAD-Legende stehen mit dem Anschluss nach oben (Wandseite), wie die Neuber-Symbole.
  In älteren Plänen bleiben bereits gesetzte Dosen so, wie sie eingezeichnet wurden.

### Eigene Farben für ein Symbol (z. B. innen gelb, außen rot)
Normalerweise hat ein Symbol die Farben seiner Gruppe. Einzelne Symbole können eigene bekommen:
**Verwaltung → Stammdaten → Symbol-Bibliothek** → beim Symbol **„🎨 ✎“** → rechts oben **Farben**:
- **Außen (Linien)** und **Innen (Fläche)** getrennt wählen – Farbpunkt antippen oder über das Farbfeld daneben jede andere Farbe.
- Was „innen“ ist, erkennt die App selbst; offene Formen wie die Schale einer Steckdose werden gerade geschlossen gefüllt.
  Wenige Symbole bestehen nur aus Strichen (z. B. Leuchtenauslass) – dort lässt sich nur „Außen“ einstellen.
- **„wie Gruppe“** nimmt die eigene Farbe wieder weg.
- Die Farben gelten in allen Plänen (auch für schon gesetzte Symbole), im PDF, in Legende und Stückliste.
  Vom Administrator geändert: für alle. Vom Büro geändert: nur für diesen Benutzer (orange markiert).
- **Eigene Betriebsmittel** (Stammdaten): „Bearbeiten“ → unter „Symbol“ gibt es dieselbe Farbauswahl. Das gilt immer für alle.

### Symbol-Zeichnung bearbeiten (z. B. einen Strich wegnehmen)
Nur in der Verwaltung: **Stammdaten → Symbol-Bibliothek** → beim Symbol **„🎨 ✎“** (im Plan selbst geht das bewusst nicht).
- **↖ Auswählen:** Strich, Bogen, Kreis oder Text antippen (rot = ausgewählt, Umschalt = mehrere, oder **Rahmen aufziehen**; „Alles auswählen“ bzw. Strg+A) → **„Entfernen“** oder Entf-Taste.
- **Verschieben:** Ausgewähltes mit Finger/Maus **ziehen** – oder mit den **Pfeiltasten** bzw. den Knöpfen ← ↑ ↓ → schieben (½ Einheit, mit Umschalt 2½).
- **Mitte:** Das **orange Kreuz** ist der Einfügepunkt – dort sitzt das Symbol im Plan, danach richten sich Einrasten, Drehen und Rahmen.
  Alle Symbole werden **automatisch mittig** auf diesen Punkt gesetzt – auch die mitgelieferten CAD-Symbole und eigene Zeichnungen
  (nach dem Speichern). „⊕ Mittig setzen“ zeigt das schon beim Bearbeiten.
  Betriebsmittel, die in älteren Plänen schon gesetzt sind, bleiben dabei optisch an ihrer Stelle; in einem Rahmen sitzen sie jetzt sauber mittig in ihrem Platz.
  In den Vorschaubildchen (Seitenleiste, Verwaltung) werden große Symbole verkleinert, damit nichts abgeschnitten wird.
  Achtung: Bereits gesetzte Symbole erscheinen danach im Plan entsprechend versetzt.
- **╱ Linie:** Anfang antippen, dann Punkt für Punkt (Esc oder „Fertig“ beendet). **◯ Kreis:** Mittelpunkt, dann ein Punkt auf dem Kreis. **T Text:** Stelle antippen.
  Alles rastet auf ½ Einheit im Raster ein.
- **↶ Rückgängig**, **↺ Wie geliefert** (Zeichnung und Farben im Original zurück). Rechts die Vorschau in Originalgröße.
- Die Änderung gilt **überall**: in allen Plänen (auch bereits gesetzte Symbole), im PDF, in Legende und Stückliste –
  auch bei eigenen Betriebsmitteln (Stammdaten), die dieses Symbol verwenden.

## Zählung über mehrere Pläne (EG, OG, DG …)
Alle Pläne einer Baustelle lassen sich zusammen zählen – dafür müssen sie nur in **derselben Baustelle** liegen.
1. Einen der Pläne öffnen → rechts **„Zählung“** → oben **„Ganze Baustelle“**.
2. Jeder Plan hat eine eigene Spalte, rechts steht die **Summe**. Bei vielen Plänen seitlich wischen, die Summe bleibt stehen.
3. Unter **„Pläne: alle … auswählen“** Pläne abwählen, die nicht mitzählen sollen (z. B. eine alte Fassung).
   Die Auswahl merkt sich das Gerät je Baustelle; neue Pläne zählen automatisch mit.
- **Zwischensummen:** Die hinterlegten Zeilen fassen gleiche Dinge zusammen („Steckdosen“, „Schalter / Taster“, „Leuchten“ …).
  Zugeordnet wird nach dem **Namen** des Betriebsmittels, egal in welchem Ordner es liegt. Herd- und Festanschlüsse stehen
  unter „Anschlüsse“, Datendosen unter „Netzwerk / TV“.
- Gezählt wird in **Stück**: Eine Steckdose 2-fach zählt als 2.
- **Excel** aus der Zählung enthält nur die ausgewählten Pläne (abgewählte stehen oben als Hinweis) und zusätzlich das Blatt **„Je Art“**.
  „Zählliste Baustelle (Excel)“ auf der Baustellen-Seite enthält immer alle Pläne.

## Räume und Raumzählung
1. Unter „Ebenen“ den **Maßstab** eintragen (z. B. `1:50`) – dann rechnet die App Fläche und Umfang aus.
2. Werkzeug **„▱ Raum“** (Taste G):
   - **Rechteck:** gedrückt halten und aufziehen.
   - **Vieleck:** Ecke für Ecke antippen. Fertig mit Antippen des Startpunkts, Doppelklick, Enter oder „Raum fertig“.
     Rücktaste = letzte Ecke weg, Esc = verwerfen. Linien rasten fast waagerecht/senkrecht automatisch ein
     (Alt gedrückt = frei), Ecken rasten an Ecken anderer Räume ein.
3. Danach rechts den **Raumnamen** eingeben (z. B. „Küche“ oder „0.12“).
- **Ändern:** Raum am Rand oder Namen anklicken. Weiße Punkte ziehen = Ecke verschieben,
  Quadrat auf der Kante = neue Ecke, Doppelklick auf einen Punkt = Ecke löschen, am Rand/Namen ziehen = ganzer Raum.
- **Zählung:** „Zählung“ → „nach Räumen aufteilen“. Ein Betriebsmittel gehört zu dem Raum, in dem sein Mittelpunkt liegt.
  Excel-Export enthält zusätzlich die Blätter „Je Raum“ und „Raum-Matrix“ (Betriebsmittel × Räume).
- **PDF-Export:** Häkchen „Räume (Umriss, Name, Fläche)“.

## Umzeichnen (Linien, Formen, Abdecken)
Werkzeug **„✎ Zeichnen“** (Taste L). Unten erscheint eine Leiste mit den Formen (Wände liegen jetzt unter „🧱 Bauteile“):

| Form | So geht's |
|---|---|
| **Linie** (Taste L) | Punkte antippen (Fertig: Doppelklick, Enter oder „Fertig“; Startpunkt antippen = geschlossen) – oder ein Stück aufziehen; Farbe, Strichstärke, gestrichelt wählbar |
| **Rechteck / Kreis** | gedrückt halten und aufziehen; wahlweise weiß oder farbig gefüllt |
| **Freihand** | gedrückt halten und zeichnen (gut mit dem Apple Pencil) |
| **Abdecken** | verdeckt den Plan darunter weiß (z. B. abgebrochene Wände, alte Einträge). Unten wählen: **▭ Rechteck** – gedrückt halten und Rechteck aufziehen; **╱ Linie** – **wie beim Raum zeichnen**: Ecke für Ecke antippen oder das erste Stück aufziehen (wie bei der Linie), rastet rechtwinklig und an Wänden/Ecken ein, Länge eintippbar; fertig mit Startpunkt (orange Kreis), Doppeltipp an derselben Stelle, „Fertig“ oder Enter. Beim Zeichnen sieht man die Fläche mit gestricheltem Umriss; die Leiste unten wird klein (nur „Linie / Bogen“), damit sie den Plan nicht verdeckt. Schnelles Antippen verschiedener Ecken beendet nicht mehr aus Versehen; **◠ Bogen** – für Rundungen erst einen Punkt **auf der Rundung**, dann das **Ende des Bogens** antippen (zwischen Linie und Bogen jederzeit umschaltbar, Startpunkt = fertig); **◯ Rund** – Kreis/Ellipse aufziehen. Abdeckungen sind randlos; nur beim Anklicken erscheint ein dünner grauer Strich |

- **Länge eintippen:** nach dem ersten Punkt einfach die Zahl tippen (z. B. `3,65`), dann Enter (Richtung zum Zeiger) oder Pfeil → ↓ ← ↑.
- **Einrasten:** an Endpunkte und Ecken anderer Wände/Linien/Räume, auf Wände (T-Anschluss) und auf
  rechtwinklig zum vorigen Stück, waagerecht/senkrecht/45°. Der Winkel rastet nur ein, wenn man **ganz nah** dran ist
  (wenige Bildschirmpunkte) – leicht schräge Linien bleiben schräg. Beim Zeichnen wird die Länge angezeigt (mit Maßstab in Metern).
- **Frei zeichnen:** in der Leiste oben **„🧲 Einrasten: an“** antippen → „aus“ (orange). Dann wird gar nicht mehr ausgerichtet,
  nur an vorhandenen Eckpunkten (zum Schließen) rastet es noch. Gilt auch für Räume; bleibt so eingestellt, bis man es wieder anschaltet.
  Am PC geht auch Alt gedrückt halten.
- **Markieren beim Zeichnen:** in der Zeichnen- bzw. Bauteile-Leiste ganz links **„↖ Markieren“** – dann Teile antippen oder Rahmen
  aufziehen, verschieben, drehen. Die Leiste bleibt offen; zurück zum Zeichnen: einfach eine Form (Linie, Rechteck …) antippen.
- **Auswahl-Art:** unten in der Leiste (bei „Auswahl“ bzw. „Markieren“) wählen, wie man mehrere Teile markiert:
  **⬚ Rechteck** aufziehen · **╱ Linie** ziehen – alles, was die Linie kreuzt oder berührt · **◌ Lasso** – frei um die Teile herumfahren.
  Es reicht, ein Teil zu berühren. Räume werden nur mitgenommen, wenn sie ganz im Rechteck bzw. Lasso liegen (mit der Linie nie).
  Die gewählte Art bleibt gespeichert.
- **Verschieben:** eine markierte Form (Rechteck, Kreis, geschlossene Wand) kann man auch **innen** anfassen und ziehen – nicht nur am Strich.
  Die kleinen Quadrate auf den Kanten setzen erst beim **Antippen** einen neuen Eckpunkt (nicht mehr schon beim Anfassen).
- **Drehen per Hand:** Form anklicken → am **runden Griff** über der Form ziehen – wie bei den Betriebsmitteln. Beim Ziehen steht der Winkel daneben.
  Normal rastet die Form auf **0°, 5°, 10° … 90°** ein – auch eine schräg gezeichnete Linie wird so genau waagerecht/senkrecht.
  Rechts bei **„Einrasten“** einen anderen Schritt wählen (1°, 5°, 15°, 45°, 90°) oder **„frei“** für jeden beliebigen Winkel.
- **Drehen genau:** rechts unter „Drehen“ **⟲/⟳ 90°**, **⟲/⟳ 5°** (bzw. der eingestellte Schritt) oder einen Winkel eintippen (z. B. 30, + = im Uhrzeigersinn).
  Gilt für Rechtecke, Kreise, Linien, Abdeckungen und Wände. Ein Rechteck wird dabei zum geschlossenen Linienzug (Farbe/Füllung bleiben),
  danach lassen sich die Ecken einzeln ziehen.
- **Mehrere zusammen verschieben:** Rahmen aufziehen (oder Umschalt+Klick), dann ein markiertes Teil ziehen – alle markierten
  Teile (Linien, Wände, Räume, Türen, Symbole, Texte, Bilder) wandern gemeinsam mit.
- **Mehrere zusammen drehen:** mehrere Teile markieren → gestrichelter Rahmen um alles mit **rundem Griff** oben: ziehen dreht alles
  gemeinsam um die Mitte (auch Taste R oder ⟲/⟳ rechts). Rahmen mit Betriebsmitteln drehen dabei mit.
- **Rahmen drehen:** Rahmen anklicken → der runde Griff sitzt **direkt oben am Rahmen**. Daran ziehen: der Rahmen dreht um seine Mitte
  und rastet alle **5°** ein (Schritt bei „Einrasten“ änderbar, „frei“ = jeder Winkel). Die Betriebsmittel drehen mit und bleiben auf ihren Plätzen.
  Rechts gehen auch **⟲/⟳ 5°**, **⟲/⟳ 90°** oder ein Winkel im Feld **„Drehung °“** (waagerecht = 0, senkrecht = 90, z. B. 45 für schräg).
- **Rahmen kleiner/größer:** Rahmen anklicken → an einer **Ecke** des blauen Auswahlrahmens ziehen. Rahmen **und** Betriebsmittel darin
  werden zusammen kleiner bzw. größer und bleiben auf ihren Plätzen.
- **Text drehen:** Text anklicken → runder Griff oben oder Feld „Drehung“ – der Text dreht jetzt um seine **Mitte** und bleibt an seinem Platz.
- **Wandstärke** braucht den Maßstab unter „Ebenen“ – ohne Maßstab wird 1:50 angenommen.
- **Ändern:** anklicken. Punkte ziehen = verschieben, Quadrat auf der Linie = neuer Punkt,
  Doppelklick auf einen Punkt = löschen. Rechtecke/Kreise/Abdeckungen über die vier Eckpunkte in der Größe ändern.
- Alles liegt auf der Ebene **„Umzeichnen“** (unter „Ebenen“ ein-/ausblendbar und sperrbar) und
  kommt mit dem Häkchen „Umzeichnungen“ in den PDF-Export.

## Maßstab und Messen
- **Maßstab eintragen:** „Ebenen“ → Maßstab aus der **Liste** wählen (1:20, 1:50, 1:100 …) oder selbst eintippen.
- **Einheit:** „Ebenen“ → „Einheit (Messen)“ oder direkt im Messen-Werkzeug **m / cm / mm** – gilt für Messen und Bemaßungen.
- **Maßzahl im Plan antippen:** beim Kalibrieren nach den zwei Punkten einfach auf die Maßzahl im CAD-Plan tippen
  (z. B. `6.27⁵` oder `24`). Die App liest den Wert selbst aus (mit Komma/Punkt = Meter, ohne = Zentimeter,
  hochgestellte Ziffer wird mitgelesen) und markiert ihn orange. Stimmt die Einheit nicht, auf m / cm / mm tippen.
  Klappt nur, wenn das PDF echte Schrift enthält (bei euren CAD-Plänen der Fall).
- **Maßstab ermitteln/prüfen:** „Ebenen“ → **„📏 Maßstab im Plan ermitteln“**. Anfang und Ende einer bekannten
  Strecke antippen (z. B. eine Bemaßung oder einen Achsabstand – vorher hineinzoomen), dann die wirkliche Länge
  in Metern eingeben. Die App schlägt den passenden üblichen Maßstab vor (z. B. 1:50) oder übernimmt den genauen Wert.
- **Kalibrieren beim Messen:** im Messen-Werkzeug **„📏 An Maß kalibrieren“** (zwei Punkte eines vorhandenen Maßes
  antippen) – oder eine Strecke messen und **„📏 Diese Strecke als Maß“** wählen, wirkliche Länge eingeben.
  Danach geht es direkt mit dem Messen weiter.
- **Messen:** Werkzeug **„📏 Messen“** (Taste M).
  - **Strecke:** Punkte antippen, fertig mit Doppelklick oder Enter → Länge je Abschnitt und gesamt
    (z. B. für Leitungslängen). „Als Bemaßung einfügen“ übernimmt das Maß in den Plan.
  - **Fläche:** Ecken antippen, Startpunkt antippen = fertig → Fläche und Umfang. „Als Raum übernehmen“ legt daraus einen Raum an.
  - Es rastet genauso ein wie beim Zeichnen (Ecken, Wände, waagerecht/senkrecht/45°; Alt = frei).
- **Bemaßungen** passen sich an, wenn der Maßstab später geändert wird, und kommen mit „Umzeichnungen und
  Bemaßungen“ in den PDF-Export.

## Pläne aus AutoCAD
- **Layer ein-/ausblenden:** im Plan rechts „Ebenen“ → „Ebenen im PDF (CAD-Layer)“. Layer aus Xrefs
  (z. B. der Architekten-Grundriss) sind als Gruppe zusammengefasst und lassen sich mit einem Haken schalten.
  Die Auswahl gilt auch für den PDF-Export.
- **Möbel ausblenden (eigene Ebene, auch ohne CAD-Layer):** rechts „Ebenen“ → „Eigene Ebenen aus dem Plan“ →
  „+ Linien im Plan antippen“. Dann eine Möbel-Linie antippen: alle Linien mit **gleicher Farbe und Strichstärke**
  werden orange markiert. Weitere Linien antippen nimmt sie dazu, nochmal antippen nimmt sie wieder weg.
  Namen eingeben (z. B. „Möbel“) → „Ebene anlegen & ausblenden“. Danach lässt sich die Ebene mit dem Haken
  ein- und ausblenden; das gilt auch für den PDF-Export. ✎ = Linien der Ebene ändern, 🗑 = Ebene löschen.
- **Ausnahmen (z. B. Teeküche soll sichtbar bleiben):** beim Anlegen oder über ✎ auf „✂ Ausnahme“ tippen,
  „▭ Rechteck“ oder „◯ Lasso“ wählen und um das ziehen, was sichtbar bleiben soll. Was ganz im Bereich liegt,
  wird grün und bleibt beim Ausblenden stehen (auch im PDF-Export). Mehrere Ausnahmen sind möglich;
  eine Ausnahme antippen nimmt sie wieder weg. Funktioniert auch für einzelne Möbel aus einem Block
  (z. B. nur ein Stuhl von vieren bleibt).
  Grenzen: Zeichnet der Architekt Möbel mit demselben Stift wie die Wände, verschwinden die Wände mit.
  Texte (z. B. Raumnamen) bleiben immer stehen. Eingescannte Pläne (nur ein Bild) gehen nicht.
- **Scharf zoomen:** beim Hineinzoomen wird der sichtbare Ausschnitt nach kurzer Pause scharf nachgezeichnet.
- **Eigene Symbole:** die Kategorie „Elektro Neuber (CAD)“ enthält die Symbole aus der Legende eurer Pläne.
- **Symbolbibliothek aus AutoCAD:** Die Kategorien **„CAD · …“** (Installationen, Beleuchtung, Datentechnik,
  Türsprechanlage, BMA, EMA, Video, Zutritt, Lichtruf, ELA, Antennen, Uhren, RWA, Aussparungen …) enthalten
  316 Symbole, automatisch übernommen aus `Legende_INST.dxf`. Sie sind anfangs zugeklappt – am schnellsten über
  die Suche („Rauchmelder“, „Präsenz“ …). Neue Gruppen werden passend vorgeschlagen (z. B. BMA-Symbole → Gruppe BMA).
- **Legende geändert?** Neue DXF aus AutoCAD speichern und umwandeln lassen:
  `node tools\dxf2sym.mjs "Pfad\Legende_INST.dxf" client\src\symbols-cad.ts vorschau.svg`, danach die App neu bauen.
  Bereits gesetzte Symbole behalten ihr Aussehen-Kennzeichen (Blockname), deshalb Blocknamen in der Legende möglichst nicht umbenennen.
- **Symbolgröße:** wird bei neuen Plänen automatisch an das Papierformat angepasst (änderbar unter „Ebenen“).
- **Plankopf:** CAD-Pläne haben schon einen eigenen Plankopf – beim Export ist der zusätzliche deshalb aus.

## PDF-Export / Drucken (mit Vorschau)
Oben links **„PDF-Export“**. Rechts im Fenster steht eine **Vorschau der ersten Seite** – so, wie sie gedruckt wird.
- **Legende auf dem Plan:** Unter „Auf dem Plan“ → Legende **„auf dem Plan (erste Seite)“** (Standard). Sie zeigt nur die
  Symbole, die im Plan vorkommen. Alternativ „als Zusatzseite“ oder „keine“. Die Stückliste kommt weiterhin als eigene Seite.
- **Position:** „automatisch“ sucht die Ecke, in der am wenigsten Plan liegt (die gewählte Ecke steht dahinter).
  Sonst unten rechts / unten links / oben rechts / oben links. Liegen Plankopf und Legende in derselben Ecke,
  kommt die Legende über (bzw. unter) den Plankopf.
- **Frei verschieben:** In der Vorschau den grünen Kasten **„✥ Plankopf“** oder **„✥ Legende“** anfassen und an die gewünschte
  Stelle ziehen – beide unabhängig voneinander. Die Position heißt dann „frei verschoben“; eine Ecke auswählen setzt sie zurück.
  Die Lage wird je Plan gemerkt (in diesem Browser).
- **Größe:** 60 % bis 150 % für Plankopf und Legende – kleiner machen, wenn wenig Platz ist.
- **Prüfung:** In der Vorschau sind Plankopf und Legende umrandet: **grün** = liegt frei, **rot** = verdeckt einen Teil des Plans
  (darunter steht dann ein Hinweis). Dann andere Ecke wählen oder kleiner machen.
- Die Prüfung schaut, ob unter dem Kasten etwas gezeichnet ist (Grundriss, Betriebsmittel, Texte). Feine, sehr helle Linien erkennt sie evtl. nicht.

## Gruppen und Farben (wie CAD-Legende)
„Verwaltung“ → **Gruppen / Gewerke**. Jede Gruppe hat eine **Linienfarbe** und auf Wunsch eine **Füllfarbe** für die gefüllten
Flächen der Symbole (Haken „eigene“). Plan, PDF, Legende und Stückliste zeigen die Symbole in diesen Farben.
- **„🎨 Farben wie CAD-Legende übernehmen“** stellt alles wie in der Legende eurer AutoCAD-Pläne ein:
  | Gruppe | Farbe |
  |---|---|
  | Elektro (Installationen, Leuchtenauslass) | blau |
  | **Beleuchtung** (Leuchten, Strahler, Lichtvoute) | **gelb mit rotem Rahmen** |
  | Sicherheitsbeleuchtung (Not-/Fluchtwegleuchten) | grün |
  | Netzwerk (Datentechnik) | grün |
  | BMA | rot |
  | EMA (auch Video/Zutritt) | grün |
  Fehlende Gruppen (Beleuchtung, Sicherheitsbeleuchtung) werden angelegt; Sprechanlage und KNX bleiben, wie sie sind.
- **Neu eingefügte** Leuchten kommen automatisch in die Gruppe Beleuchtung bzw. Sicherheitsbeleuchtung.
  Die Symbole der Sicherheitsbeleuchtung haben links im Plan und in der Symbol-Bibliothek einen eigenen Ordner
  („CAD · Sicherheitsbeleuchtung“) und in der Zählung eine eigene Zwischensumme.
  **Bereits gesetzte** Betriebsmittel behalten ihre Gruppe – zum Umstellen im Plan auswählen (z. B. mit Auswahlrahmen) und rechts die Gruppe ändern.

## Stammdaten (eigene Betriebsmittel)
„Verwaltung“ → **Stammdaten**. Gelten für alle Baustellen.
- **Neu anlegen:** Name, Kategorie, Hersteller, Artikelnummer, Preis (optional), Einheit, Stück je Symbol
  (z. B. 2 bei einer 2-fach-Steckdose), Standardgruppe und Symbol – aus der Bibliothek wählen oder
  **eigenes Bild** hochladen (PNG/JPG/SVG).
- **Im Plan:** erscheinen links ganz oben unter „Stammdaten · Kategorie“. Wählt man ein solches Symbol aus,
  stehen rechts Hersteller, Art.-Nr. und Preis.
- **Zählung:** Excel enthält zusätzlich Hersteller, Artikel-Nr., Einheit, Einzel- und Gesamtpreis;
  die PDF-Stückliste zeigt Hersteller und Art.-Nr. (keine Preise, da sie oft an Kunden geht).
- **Löschen** blendet das Betriebsmittel nur aus – bereits gesetzte Symbole bleiben und werden weiter gezählt.

### CSV-Import/-Export
- **CSV exportieren** → Datei in Excel öffnen, bearbeiten, als „CSV (Trennzeichen-getrennt)“ speichern, wieder **importieren**.
- Spalten: `ID; Name; Kategorie; Symbol; Gruppe; Hersteller; Artikelnummer; Preis; Einheit; Stück je Symbol; Bemerkung`.
  Nur „Name“ ist Pflicht; andere Schreibweisen wie „Bezeichnung“, „Art.-Nr.“, „EK“, „Fabrikat“ werden erkannt,
  unbekannte Spalten ignoriert. Preise mit Komma (12,50) oder Punkt, auch mit €-Zeichen.
- **Symbol:** Name aus der Bibliothek (z. B. `Schuko-Steckdose 2-fach`) oder die Symbol-ID aus dem Export.
- **Zuordnung beim Import:** gleiche ID → gleiche Artikelnummer → gleicher Name + Kategorie wird **aktualisiert**,
  sonst **neu angelegt**. Vor dem Übernehmen zeigt eine Vorschau, was passiert. Fehlende Spalten bleiben unverändert
  (z. B. nur Artikelnummer + Preis importieren = Preisliste aktualisieren).
- „Muster-CSV“ lädt eine Vorlage mit allen Spalten und einer Beispielzeile.

## Vorlagen (Kombinationen)
- **Anlegen:** im Plan mehrere Symbole auswählen (Rahmen aufziehen) → rechts **„★ Als Vorlage speichern“**,
  Namen eingeben (z. B. „Arbeitsplatz Büro“ = 3× Steckdose 2-fach + 1× Datendose). Anordnung, Stückzahl,
  Gruppe, Stromkreis und Höhe werden gespeichert.
- **Einsetzen:** links unter „Vorlagen“ antippen, dann in den Plan tippen (mehrfach möglich).
- Umbenennen/Löschen unter „Verwaltung“ → Stammdaten.

## Logo
Liegt im App-Ordner eine Datei `Logo….png` (oder .jpg), wird sie beim ersten Start automatisch übernommen.
Ändern: „Verwaltung“ → Firmendaten → Logo hochladen.

## Rollen
| Rolle | darf |
|---|---|
| Inhaber/Admin | alles, inkl. Benutzerverwaltung |
| Büro | Baustellen/Pläne anlegen, alles bearbeiten, Monteur-Änderungen prüfen; Symbole, Gruppen und Ordner nur für sich selbst ändern |
| Monteur (Einfügen + Löschen) | einfügen und löschen – beides wird **markiert**, bis das Büro es übernimmt |
| Monteur (Einfügen) | nur einfügen (orange markiert) |

- Ein Plan kann immer nur von **einer Person** bearbeitet werden. Die anderen sehen „wird gerade von … bearbeitet“.
- **Nichts wird überschrieben:** Beim Öffnen und Schließen eines Plans wird der Stand gesichert.
  Unter „🕘 Versionen“ kann jeder frühere Stand angesehen und (Büro) wiederhergestellt werden.
  Ganz unten steht immer **„Wie eingelesen (leer – Maßstab bleibt)“**: der Plan ohne alle Einzeichnungen,
  Abdeckungen und eigenen Ebenen – so wie das PDF eingelesen wurde. Maßstab und Symbolgröße bleiben erhalten.
  Beim Wiederherstellen wird der aktuelle Stand vorher gesichert, man kann also jederzeit zurück.
- Gelöschte Baustellen/Pläne landen im Papierkorb der Datenbank (Wiederherstellen-Knopf folgt).

## Online stellen und Updates
Siehe **[ONLINE.md](ONLINE.md)**: eigener Server in Deutschland, Zugriff von überall (auch iPad auf der Baustelle),
Updates per Doppelklick auf `deploy\Server aktualisieren (Update).bat`.

## Angebote, Projekte, Fertig
Links über der Liste drei Reiter: **📝 Angebote**, **📁 Projekte** (laufend) und **✅ Fertig** – jeweils mit Anzahl.
Das Suchfeld sucht in allen dreien.
- **+ Neues Angebot** (im Reiter Angebote): Ein Angebot hat nur
  - ganz oben **🗒 Notizen zum Angebot** – freier Text (Absprachen, Kundenwünsche, Termine). Wird beim Verlassen des Feldes
    oder mit „Speichern“ gespeichert; darunter steht, wer zuletzt geändert hat.
  - **📝 Was fehlt noch fürs Angebot?** – Punkte eintragen und markieren, von wem es fehlt: **👤 Auftraggeber**,
    **🏭 Großhändler** oder **🏢 Intern** (z. B. „Angebot Großhändler für Unterverteilung fehlt“). Abhaken, sobald es da ist.
    In der Liste links steht z. B. „📝 3 fehlt“.
  - **Entwurfspläne** – zum Zeichnen und Zählen; **„Mengen fürs Angebot (Excel)“** liefert die Stückzahlen.
  - **Unterlagen** – z. B. Leistungsverzeichnis, Angebote vom Großhändler.
- **✓ Auftrag erhalten → Projekt** (lila Leiste oben): Aus dem Angebot wird ein laufendes Projekt mit Ordnern, Aufträgen,
  offenen Punkten und Infos. Die Entwurfspläne bleiben erhalten.
- **❌ Abgelehnt** (lila Leiste beim Angebot): Das Angebot wandert unter Angebote in den kleinen Reiter **„❌ Abgelehnt“**
  (unter den großen Reitern: **Offen | Abgelehnt**) und bleibt mit Entwurfsplänen und Unterlagen erhalten.
  Dort: **Wieder als Angebot öffnen** oder **✓ Doch Auftrag erhalten**.
- **✅ Fertig melden** (bei laufenden Projekten): wandert zu „Fertig“, bleibt vollständig erhalten. **Wieder öffnen** holt es zurück.
- Den Stand kann man auch unter **Bearbeiten → Stand** ändern. Angebote und Stand ändern: nur Büro und Admin.

## Baustellenordner (das Wichtigste auf einen Blick)
Wer eine Baustelle öffnet, sieht oben gleich:
- **📌 Wichtige Infos** – gelber Kasten mit festen Punkten zum Ausfüllen: **Standort** (Straße, PLZ Ort), **Zufahrt/Parken**,
  **Ansprechpartner vor Ort** + Telefon, **Bauleiter/Architekt** + Telefon, **Kunde** + Telefon, **Schlüssel/Zugang**,
  **Baustrom/Zählerplatz**, **Arbeitszeiten**, **Material/Anlieferung** und **Sonstiges** (freier Text).
  Ausfüllen darf das **Büro/Admin** (Bearbeiten), alle sehen es; angezeigt werden nur ausgefüllte Punkte.
  Telefonnummern antippen = anrufen (iPad/Handy). **📍 Navigation** öffnet den Standort in Google Maps.
  Der Standort ist dieselbe Adresse wie unter „Bearbeiten“ der Baustelle, der Kundenname wird dort geändert.
- **📋 Aufträge vom Projektleiter** (blau) – was die Monteure erledigen sollen. Eintragen, ändern, löschen: **Büro/Admin**.
  **Abhaken dürfen alle** – dabei steht, wer es wann erledigt hat.
- **🔧 Offene Punkte von der Baustelle** (orange) – hier schreibt der **Monteur** auf, was noch fehlt oder zu tun ist
  (z. B. „Spiegelleuchte fehlt, Material bestellt“). Eintragen dürfen alle; ändern/löschen der, der es geschrieben hat, oder das Büro.
- Mit **❗ Wichtig** steht ein Eintrag ganz oben und rot. Erledigte Einträge sind unter **„▸ Erledigt“** eingeklappt
  (Häkchen wieder weg = wieder offen). Mit Strg+Enter wird ein Text sofort eingetragen.
- **🗂 Dokumente** – eine **Kachel je Ordner** wie in der Firmen-Ordnerstruktur (11_Kabellisten … 20_Schadensmeldung)
  mit Anzahl und Datum. Am PC **Dateien einfach auf eine Kachel ziehen** – sie landen sofort in dem Ordner.
  Am iPad **⬆** (bzw. **📷** bei „Bilder“) antippen. Das dürfen auch Monteure. Pflicht-Ordner (z. B. Messprotokolle) sind rot,
  solange nichts drin ist. Kachel antippen öffnet den Ordner unten in „Alle Dateien“. Darunter die **neuesten Fotos**.
- **📄 Vorlagen** – für **alle Baustellen** gleich (Regiebericht, Messprotokoll, Schadensmeldung …). Das **Büro** lädt sie hoch
  (Knopf oder hineinziehen), benennt um oder löscht. **Monteure** laden sie herunter, füllen sie aus und legen sie auf der
  passenden Kachel ab. Ab 7 Vorlagen gibt es ein Suchfeld.
- **Ordnerstruktur einstellen**: Verwaltung → **„Ordner je Baustelle“**. Ordner hinzufügen, umbenennen (wird in allen
  Baustellen mit umbenannt), Reihenfolge ↑↓, Zeichen für die Kachel, **Pflicht** (rot wenn leer), **Foto** (Kamera-Knopf).
  Neue Baustellen bekommen die Ordner automatisch; für bestehende **„In allen Baustellen anlegen“** drücken.
  Aus der Liste genommene Ordner bleiben in den Baustellen samt Dateien erhalten.
- In der Baustellen-Liste links zeigen **📋 3** und **🔧 2**, wie viele Aufträge bzw. offene Punkte es noch gibt.
- **Projektleiter** wird unter „Bearbeiten“ ausgewählt (Büro- oder Admin-Benutzer). Neue Baustellen bekommen die vier
  Standard-Ordner gleich mit.
- Die Seite aktualisiert sich alle 20 Sekunden selbst – was das Büro einträgt, sieht der Monteur auf dem iPad ohne Neuladen.

## Dateien und Ordner je Baustelle
In der Baustelle unter den Plänen: Bereich **„Alle Dateien“** für Fotos, Angebote, Datenblätter, Abnahmeprotokolle …
- **🔍 Suchen**: Suchfeld über der Liste durchsucht alle Dateien der Baustelle (Dateiname, Ordnername, wer hochgeladen hat;
  mehrere Wörter = alle müssen passen, z. B. „regie kw48“). Bei jedem Treffer steht der Ordner; „Ordner öffnen“ springt hin.
- **+ Ordner** legt einen Ordner an (auch Unterordner: erst in den Ordner tippen, dann „+ Ordner“). Oben die Pfadleiste
  („📁 Baustelle › Fotos“) führt zurück.
- **⬆ Dateien hochladen** (mehrere auf einmal) oder am PC einfach **in den Bereich ziehen**. **📷 Foto** öffnet am iPad
  die Kamera bzw. die Fotos. Fotos ohne Namen heißen automatisch „Foto Datum Uhrzeit“.
- Erlaubt: PDF, Fotos (JPG, PNG, HEIC …), Word, Excel, PowerPoint, Text/CSV, DWG/DXF, ZIP, Outlook-Mails, Videos – bis 250 MB je Datei.
- **Antippen** öffnet die Datei (PDF und Fotos direkt im Browser, anderes wird heruntergeladen), **⬇** lädt sie herunter.
- **Umbenennen, Verschieben, Löschen** bei Ordnern und Dateien: nur **Büro und Administrator**. Monteure dürfen ansehen und hochladen
  (z. B. Baustellenfotos), aber nichts löschen oder verschieben. Beim Hochladen steht dabei, wer es war.
- Gelöschte Dateien verschwinden aus der Liste, die Datei selbst bleibt aber im Ordner `daten\dateien` erhalten.

## Daten & Sicherung
Alle Daten liegen im Unterordner **`daten`** (Datenbank + PDFs + Logo + Dateien der Baustellen im Unterordner `dateien`).
**Sicherung = diesen Ordner regelmäßig kopieren** (z. B. auf USB-Stick/NAS).

## Testplan
`Testplan.pdf` ist ein erfundener Beispiel-Grundriss (2 Seiten) zum Ausprobieren.
