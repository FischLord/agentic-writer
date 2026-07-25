# BEFUNDE — echter Durchlauf (Branch `test/echter-lauf`)

> Live gesammelte UX-/Funktions-Befunde aus dem echten Nachspiel-Durchlauf (Beispiel:
> Bachelorarbeit Grundschulpädagogik, systematisches Review zu kooperativem Lernen).
> Zweck: Backlog. Fixen erfolgt NACH dem Durchlauf, nicht mittendrin. Neue Befunde unten anhängen.

## Stand 2026-07-25 — G-1 entschieden und umgesetzt (Mittelweg C)

Die Design-Frage **G-1** (Unterkapitel-Granularität) ist entschieden: **Mittelweg C** — Unterkapitel
werden Schreib-/Tracking-Einheit, das Kapitel bleibt Freigabe-/Claim-Einheit (ein Namespace `KNN-Cxx`,
ein TOR 3, ein TOR 4). Umgesetzt in der „Maschine" (CLAUDE.md §2, LEGENDE, claim-register-Spalte
`unterkapitel`, `argumentation`, Plan-Vorlage, `schreibagent`-Unterkapitel-Modus, `/kapitel NN 2.1`,
`/ueberarbeiten`) **und** im Cockpit (pro Unterkapitel „Schreiben"/„Überarbeiten"-Knopf). `cd gui &&
npm test`: **437/437 grün** (8 neue Tests). Details unter G-1.

## Stand 2026-07-24 — Behebungsdurchgang auf `fix/befunde-echter-lauf`

16 Katalog-Befunde behoben (plus ein neu gefundener), je mit Regressionstest (vorher rot, nachher
grün). `cd gui && npm test`:
**429/429 grün** (Baseline vor dem Durchgang: 347 — also 82 neue Tests, kein Regress).

| behoben | offen (bewusst nicht angefasst) |
|---|---|
| E-1, E-2, E-4, F-1, F-2, F-3, D-1, D-2, Q-1, T-1, T-2, V-1, V-2, V-3, V-4, V-5 **+ N-1** (neu gefunden); **G-1** (2026-07-25, s. o.) | Q-2, Q-3, Q-4, R-1, V-6, F-4, F-7, E-3 |

Arbeitsweise: vier parallele Teammates mit disjunktem Datei-Eigentum (Renderer / Oberfläche /
Motor+Register / Upload-Server), jedes mit eigener Diagnose und ausdrücklicher Erlaubnis, einen Befund
anders zu lösen oder zu verwerfen. Drei Befunde wurden dadurch **anders gelöst als im Katalog
vorgeschlagen** — nachzulesen jeweils unter dem Befund: T-2 (Schnappschuss-Vergleich statt PDF↔Zeile-Guard),
T-1 (an der Quelle statt display-seitig, inkl. bewusst umgeschriebenem Bestandstest), F-2/V-3 (kein
Cross-Event-Puffer, weil es auf dieser Ebene kein Zeichen-Delta-Streaming gibt).
Zwei Defekte fanden sich erst beim Beheben: **N-1** (`weiterPruefer` existierte nicht) und die zweite
Ursache hinter **V-5** (Fehlerbox-HTML wurde nie aus dem DOM entfernt).

## Setup / Einrichtung

### E-1 [BEHOBEN 2026-07-24] Upload gibt kein Feedback + keine Dateiübersicht + kein Entfernen
**Fix:** Server: `GET /api/uploads?kind=…` (Name + Größe) und `POST /api/upload-loeschen {kind,name}`
in `gui/server/index.mjs`. Client: Dateiliste mit Löschen an jedem Upload-Punkt der Setup-Checkliste
(unabhängig vom „erledigt"-Status) plus eigene Sektion „Hochgeladene PDF-Dateien" in der Quellen-Karte;
Inline-Hinweis `✓ Hochgeladen` / `✕ <Klartext>` statt verworfener Erfolgsantwort.
Zäune: `istUnterhalb` + `istReserviertesZiel` wie beim Upload, zusätzlich **kein Verzeichnistrenner im
Namen** (roh UND nach `decodeURIComponent`) — sonst hätte `kind=leitfaden` (Ziel = Projektwurzel) über
`sources/x.pdf` an der CITABLE-Sperre vorbei löschen können. CITABLE-Quellen: 409, nur lesend über
`readQuellen()` geprüft. Löschen während eines laufenden/wartenden Vorgangs: 409 (ein Agent könnte die
Datei gerade lesen). Tests in `index.test.mjs` inkl. vier Pfad-Ausbruchsvarianten → 403 + Datei nachweislich
unangetastet.
Beim Hochladen der Leitfaden-Dokumente (Schritt „Vorgaben"):
- Kein Feedback, ob der Upload erfolgreich war oder fehlschlug.
- Der Nutzer sieht nicht direkt, **welche** Dateien **wo** liegen.
- Es fehlt eine Möglichkeit, eine hochgeladene Datei wieder **zu entfernen**.
**Idee:** nach Upload eine kleine Liste der abgelegten Dateien (Name + Ort) mit Lösch-Knopf und
klarer Erfolgs-/Fehlermeldung.

### E-2 [BEHOBEN 2026-07-24] „Einlesen" startet ohne sofortiges Start-Feedback
**Fix:** `aktion(body, ausloeser)` bekam einen optionalen zweiten Parameter: der auslösende Knopf wird
gesperrt, zeigt „Wird gestartet …" und die Klasse `.laedt`, alles im `finally` zurückgesetzt. An allen
persistenten Aktionsknöpfen verdrahtet, nicht nur bei „Einlesen".
Nach dem Klick auf „Einlesen" ist nicht direkt sichtbar, dass etwas läuft — die Lauf-Anzeige oben
rechts ist dezent und leicht zu übersehen. Optik an sich gut, aber es braucht ein sofortiges
„die Agenten starten gerade"-Feedback am Ort der Aktion (nicht nur oben rechts).
(Verwandt mit dem früher gebauten `#lauf-anzeige`/`lokalerLauf`-Platzhalter — greift hier gefühlt zu leise.)

### E-3 [OFFEN / Design] Sessionunabhängiger Live-Zustand verunsichert Laien
Zwei offene Tabs zeigen denselben Lauf live (by design, korrekt). Aber: ein Laie (Zielnutzerin)
könnte dadurch verunsichert werden oder „aus Versehen etwas kaputt machen". Kein akuter Bug —
Frage ist, ob es einen Schutz/eine Beruhigung braucht (z. B. Hinweis „läuft bereits in einem anderen
Fenster", sekundäre Tabs nur-lesend, o. Ä.).

### E-4 [BEHOBEN 2026-07-24] Klärungen einzeln statt gesammelt + fehlender Kontext je Feld
**Fix (rein clientseitig, bewusste Entscheidung):** Ab zwei offenen Entscheidungen erscheint
„Alle gemeinsam beantworten" → ein Overlay mit einem Feld je Frage, die Frage als `<label>` darüber
(Idee 2 miterledigt). Ein Absenden kombiniert alle Paare zu EINER Nachricht und startet EINEN Lauf über
die bestehende Aktion `vorgaben-klaeren`. `aktionen.mjs`/`index.mjs` blieben unangetastet — die Aktion
nimmt weiterhin genau ein `frage`/`antwort`-Paar entgegen. Bei genau einer offenen Frage bleibt der alte
Einzelweg unverändert.
Mehrere offene Rückfragen aus `vorgaben.md` (hier: 3 Stück). Aktueller Ablauf: „Klären" öffnet ein
Chatfeld, der Lauf arbeitet (ok), danach verschwindet die Klär-Zeile **und der Live-Chat** wieder.
- **Idee 1:** alle Klärungen **gesammelt** beantworten (ein Formular, einmal absenden) statt je einen
  eigenen Lauf pro Frage, der die Ansicht wegräumt.
- **Idee 2:** falls einzeln per Dropdown lösbar, **über jedem Feld kurz anzeigen, was zu klären ist**
  (die konkrete Rückfrage als Label), damit man weiß, worauf man antwortet.

## Forschungsfrage (TOR 1) & Gliederung (TOR 2)

### F-1 [BEHOBEN 2026-07-24] Kein Ladeindikator, bis die erste Antwort kommt
**Fix:** `#buehne-lade` (mittiger Ring) und `#verlauf-lade` (im Live-Ausgabefeld), gesteuert von
`aktualisiereLadeanzeige()` — sichtbar, solange ein Lauf läuft/gestartet wird und der Verlaufspuffer
noch leer ist. `renderBuehne()` bekam zusätzlich einen Zweig für „Klick raus, aktiverRun noch nicht
gesetzt" (zeigte vorher fälschlich „Bereit").
Nach „Vorschlag erarbeiten" (Themenfeld) UND nach „Gliederung entwerfen" ist wieder unklar, ob etwas
passiert, bis die erste Ausgabe eintrifft.
**Idee:** ein rotierender Ladekreis mittig in der Bühne, bis die erste Antwort da ist; zusätzlich die
Lauf-Anzeige direkt im Live-Ausgabefeld auf Höhe des „Bereit" auf der gegenüberliegenden Seite.

### F-2 [BEHOBEN 2026-07-24] Live-Ausgabe zeigt halbfertiges Markdown
**Fix:** siehe V-3 (gemeinsam gelöst).
Im Live-Verlauf erscheint teils gerendertes, teils rohes Markdown — v. a. Überschriften (`###`,
`##`, `####`) und Trennlinien (`---`) werden nicht konvertiert. Tritt bei Forschungsfrage UND
Gliederung auf. (Der zeilenweise `inline`-Renderer deckt Block-Elemente wie Überschriften/HR nicht ab.)

### F-3 [BEHOBEN 2026-07-24] „… ansehen"-Knopf zeigt TBD-Vorlage vor der Freigabe
**Fix:** Variante „ausblenden" gewählt. `dokumenteFuerTor()` zeigt „Forschungsfrage/Gliederung ansehen"
nur noch, wenn `p.setup.forschungsfrage` bzw. `.gliederung` true ist (serverseitiges `istAusgefuellt()`,
also kein TBD mehr) — nutzt ein vorhandenes verlässliches Signal statt neuer Logik.
In der TOR-1-Ansicht öffnet „Forschungsfrage ansehen" ein Dokument voller `TBD`. Grund: der
`forschungsfrage`-Agent ist read-only und schreibt nichts; `forschungsfrage.md` wird erst NACH der
Freigabe (durch die Engine) mit echtem Inhalt gefüllt — vorher steht die leere Vorlage drin. Gleiches
gilt für „Gliederung ansehen" bei TOR 2. Der Knopf ist damit vor der Freigabe sinnlos/irreführend.
**Idee:** Knopf vor der Freigabe ausblenden (oder die reale Antwort aus dem Live-Verlauf zeigen).

### F-4 [OFFEN / Idee] Zweiter Weg für bereits bekannte Forschungsfrage
Wenn die Forschungsfrage schon feststeht (wie in diesem Nachspiel), sollte man das „Frage finden"
überspringen können und die bekannte Frage direkt eingeben — der Agent philosophiert dann nur noch
das Drumherum (Unterfragen, Abgrenzung) aus.

### F-7 [OFFEN] TOR-2-Eingabefeld zu klein
Das Freitextfeld an TOR 2 zeigt nur ~2,5 Zeilen, danach muss man scrollen — für eine ganze Gliederung
zu klein. Höher/größer machen (bzw. auto-wachsend).

## Übergreifend / Dokumente / Token

### D-1 [BEHOBEN 2026-07-24] „Ansehen"-Knöpfe im Dokumente-Reiter nicht rechtsbündig
**Fix:** `.dok-zeile .tat { margin-left: auto }` analog zum bereits vorhandenen `.dok-zeile a`.
Der Test prüft den CSS-Quelltext per Regex (linkedom rechnet kein Layout) — am Test ausdrücklich als
„kein Layout-Test" gekennzeichnet.
Die „Ansehen"-Knöpfe hinter Vorgaben/Forschungsfrage (später mehr) sollten rechtsbündig sein, dann
stehen sie gleichauf.

### D-2 [BEHOBEN 2026-07-24] Token-Anzeige: Einheitenwechsel k → M
**Fix:** `formatiereTokens(n)` in `gui/web/token-historie.mjs`: unter 1000 exakt, ab 1000 „k" mit einer
Nachkommastelle, ab 1 Mio. „M". Ersetzt die zweimal duplizierte Formel `(n/1000).toFixed(0)` in app.js
und behebt nebenbei, dass alles unter 500 Token als „0k" erschien. Grenzfall 999999 wird zu „1.0M"
statt „1000.0k".
Sehr große Token-Zahlen werden unhandlich. Ab einer Schwelle von `k` auf `M` umstellen.

### R-1 [OFFEN / Nutzer-Wunsch] Wichtige Zitierstile im Repo mitliefern
Der Nutzer hat das Repo nach `/home/repos` geklont; der CSL-Index zeigt per Default auf einen
Geschwisterordner, der so nicht existiert → man muss erst suchen/hochladen. Wunsch: einen kleinen
Vorrat gängiger CSL-Stile (APA 7, DGPs, Deutsche Zitierweise, Harvard, Chicago, MLA, DIN 1505-2) fest
im Repo ablegen und den Index standardmäßig dorthin zeigen lassen — nur wer einen exotischen Stil
braucht, muss dann noch manuell ran.

## Quellen / Recherche / Scan

### Q-1 [BEHOBEN 2026-07-24] Suchstrings schwer kopierbar
**Fix:** Backticks werden jetzt als `<code>` gerendert (V-2) und im „Ansehen"-Overlay hängt
`fuegeCodeKopierKnoepfeEin()` an JEDE `<code>`-Spanne einen Kopier-Knopf mit kurzem `✓`-Feedback.
Bewusst auf alle Dokumente verallgemeinert statt nur auf `suchauftraege.md` — deckt die Quellen-Landkarte
gleich mit ab.
Die Suchaufträge sind nur über den Dokumente-Reiter in der Markdown-Ansicht von `suchauftraege.md`
einsehbar. Die Suchstrings stehen zwar in Backticks, sind aber nicht hervorgehoben, nicht markiert,
nicht einzeln/freistehend → mühsam zu kopieren. **Idee:** Suchstrings einzeln, hervorgehoben, mit
Kopier-Knopf darstellen.

### Q-2 [OFFEN / Idee] Google-Scholar-Direktlinks generieren
Analog zur OpenAlex-Suche könnte das Cockpit aus den Suchstrings direkt Google-Scholar-Such-URLs
bauen (Scholar hat keine offizielle API, aber die Such-URL lässt sich zusammensetzen). Schema (vom
Nutzer geliefert): `https://scholar.google.com/scholar?hl=de&as_sdt=0%2C5&q=<url-encoded query>&btnG=`.
Reine Vorschlagsschicht (extern öffnen, nichts automatisch herunterladen — Grundgesetz 3).

### Q-3 [OFFEN / Idee] Große PDFs auf mehrere Scanner-Sessions aufteilen
Zur Qualitätssteigerung große Quellen nicht einem einzigen Scanner-Agenten geben, sondern aufteilen
(z. B. 25 Seiten pro Agent bei einem 100-Seiten-Dokument). (Berührt Q-5: der 963-KB-Sidecar allein
ist ~250k Token.)

### Q-4 [OFFEN / Idee] Vor-Entlastung für spätere Agenten
Beim Scannen bereits eine leichte Zusammenfassung/Markierung der wichtigen Stellen je Seitенbereich
erzeugen („auf Seite 3–4 finden sich diese Themen …"), damit spätere Agenten (Exzerpt, Schreib)
schneller/gezielter arbeiten.

### Q-5 [BEHOBEN] `/scan-quellen` bricht durch Token-Wächter ab (Fehlalarm)
10 echte PDFs in `projekt/sources/` abgelegt, `/scan-quellen` gestartet → nach ~3 min Abbruch mit
Laienmeldung „lief ungewöhnlich lange … Endlosschleife". Zweiter Versuch identisch. `runs.json`
zeigt die wahre Ursache: **Token-Deckel `MAX_TOKENS_PRO_TURN` (4,0 Mio.) überschritten** — der
`neuerLoopWaechter()` in `gui/server/engine.mjs` summiert alle 10 parallelen `quellen-scanner` eines
Turns **plus `cache_read_input_tokens`** (stream.mjs zählt Cache-Lese-Token voll als input). Kein
inhaltlicher Fehler, keine Oszillation — legitimer paralleler Scan großer Sidecars trifft einen
Deckel, der für *einen* schleifenden Agenten gedacht ist. Blockiert den Durchlauf.

**Fix (beide empfohlenen Maßnahmen kombiniert):**
1. **Cache-Lese-Token aus dem Wächter-Budget herausgenommen.** `stream.mjs` liefert am usage-Ereignis
   jetzt zusätzlich `inputUncached` (uncached input + cache_creation, **ohne** cache_read) und
   `cacheRead`. Der Wächter zählt nur noch `inputUncached + output` als *reale Arbeit*. Die
   Kosten-/Token-**Anzeige** (Live-Zähler, `modelUsage`, Historie) bleibt unverändert cache-inklusiv
   (`input` unberührt) — die neuen Felder sind reine Wächter-Größen.
2. **Budget pro Subagent statt global pro Turn.** Das usage-Ereignis trägt jetzt `subagent`
   (= `parent_tool_use_id`, je Subagenten-Instanz eindeutig); `neuerLoopWaechter()` führt die
   Token-Summe pro Schlüssel (Haupt-Turn unter `__haupt__`). Ein 10-fach-Fanout hat 10 getrennte
   Budgets; ein echter Runaway *innerhalb eines* Agenten reißt den Deckel weiterhin.

`MAX_TOKENS_PRO_TURN` blieb bei 4,0 Mio. (nicht bloß hochgesetzt). Regressionstests in
`gui/server/engine.test.mjs` (Fanout mit 45 Mio. cache_read → kein Alarm; zwei Subagenten je 3 Mio.
real → kein Alarm; ein Subagent 6 Mio. real → Alarm) und `gui/server/stream.test.mjs` (neue Felder,
`input` bleibt cache-inklusiv). `cd gui && npm test` grün (347 Tests).
→ Ursprünglicher Fix-Prompt: `gui/FIX-PROMPT-scan-tokenwaechter.md`. NICHT Teil dieses Fixes (bleibt
Backlog Q-3): große Einzel-PDFs auf mehrere Scanner-Sessions splitten.

## Granularität / Struktur

### G-1 [ENTSCHIEDEN 2026-07-25 — Mittelweg C umgesetzt] Unterkapitel als eigene Schreib-/Bearbeitungs-Einheit?

**Entscheidung des Menschen: Weg C (Mittelweg).** Unterkapitel werden **Schreib- und
Tracking-Granularität**, das **Kapitel bleibt Freigabe- und Claim-Einheit**. Damit ist der Nutzerwunsch
(„granular schreiben") erfüllt, ohne die Tore zu vervielfachen oder den roten Faden zu zerreißen.
Verworfen: A (Status quo — Wunsch bliebe unerfüllt) und B (volle Unter-Einheit — Tor-Explosion, Risiko
für den roten Faden, tiefer Eingriff überall).

**Was gebaut wurde:**
- **Claim-Recht (CLAUDE.md §2, LEGENDE):** neue Spalte `unterkapitel` im `claim-register.csv`; der
  Claim-Namespace bleibt `KNN-Cxx` (einer pro Kapitel, **kein** `K02.1-…`). Die Unterkapitel-Zuordnung
  steht in der Spalte, nie in der ID.
- **Plan (TOR 3):** `argumentation` gliedert den Plan nach Unterkapiteln und trägt je Claim das
  `unterkapitel` ein (Plan-Vorlage um die Spalte erweitert). **Ein** TOR 3 pro Kapitel.
- **Schreiben:** `schreibagent`-**Unterkapitel-Modus** und `/kapitel NN 2.1` — schreibt genau einen
  `## 2.1`-Abschnitt in die bestehende Datei, ohne die anderen anzutasten; öffnet TOR 3 nicht neu, setzt
  TOR 4 nicht (das deckt später einmal das ganze Kapitel ab). Hilft zugleich gegen K-1 (kleinere Läufe).
- **Editieren:** `/ueberarbeiten` war schon anker-genau; der Wunsch darf jetzt ein Unterkapitel benennen.
- **Cockpit:** je Unterkapitel-Zeile ein **„Schreiben"** (○) bzw. **„Überarbeiten"** (✓)-Knopf (nur mit
  Gliederungsnummer und ohne aktiven Lauf). `readClaims` liest die neue Spalte mit.
- **Tests:** 8 neue (kapitelBefehl-Bereinigung, Register-Spaltenlage, vier Cockpit-Fälle) → **437/437**.

**Bewusst offen gelassen (Folge-Idee, kein Rest):** Das Cockpit bietet den „Schreiben"-Knopf nur für
Unterkapitel, die bereits als `##`-Überschrift in der Datei stehen (○ ohne Prosa). Ein noch gar nicht
angelegtes Unterkapitel aus `gliederung.md` heraus per Knopf zu starten, würde verlangen, die geplanten
Unterkapitel aus der Gliederungstabelle in den Baum zu spiegeln — ein größerer, separat zu scopender
Schritt. Über die CLI (`/kapitel NN 2.1`) geht es schon heute.

---

_Ursprüngliche Befundlage (zur Nachvollziehbarkeit belassen):_ **Ist-Stand (ehrlich eingeordnet):**
- **Geplant & vorhanden:** Unterkapitel stehen als **Struktur** in `gliederung.md` (Kapitelstruktur-
  Tabelle: 2.1/2.2/6.1–6.5/7.1–7.3 mit Budget „(in 2)", Datei „—") **plus Pflichtbausteine je
  Unterkapitel**. Das Cockpit zeigt sie als **einklappbaren Baum** (✓/○ „hat Text", Wortzahl) —
  aber **reine Anzeige** (Entscheidung 5. Sitzung, STATUS §6 Punkt 8).
- **So wird geschrieben:** Der `schreibagent` schreibt die **ganze Kapiteldatei** (`chapters/NN-*.md`)
  inkl. ihrer `##`/`###`-Unterabschnitte in einem `/kapitel`-Lauf. Unterkapitel bekommen **keine
  eigene Datei, keinen eigenen Lauf, keine eigene Claim-Namespace** (Claim-IDs sind `KNN` pro
  Kapitel; es gibt keine Claim-/Review-Granularität unterhalb des Kapitels).
- **Bearbeiten heute:** `/ueberarbeiten` ist **anker-genau** — man kann einen einzelnen Abschnitt/
  Absatz eines Unterkapitels gezielt überarbeiten (betroffene Claims fallen auf OFFEN). Ein
  Unterkapitel als **eigenständig freigegebene Einheit (eigenes TOR 4)** gibt es aber nicht.
- **Bewusst so entschieden**, weil Grundgesetz 1 (Struktur top-down) und das Claim-Register auf
  Kapitelebene ankern. Eine echte Unterkapitel-*Einheit* würde Claim-ID-Schema, Anker, `/kapitel`,
  `/ueberarbeiten`, den Tabellen-Guard und die Schreib-Einheit des `schreibagent` berühren.
~~**Offene Entscheidung:** (a) beim jetzigen Design bleiben (Kapitel = Einheit; Unterkapitel werden
mitgeschrieben, anker-genau editierbar, im Cockpit angezeigt), oder (b) Unterkapitel als echte
Schreib-/Bearbeitungs-Einheit als eigenes Feature scopen. Nicht im laufenden Durchlauf klären.~~
→ **Am 2026-07-25 als Mittelweg C entschieden und umgesetzt (siehe oben).**

## Kapazität / Modellzuweisung

### K-1 [BEOBACHTET] Abo-Kapazitätslimit sprengt schon einen einzelnen 10-Quellen-Scan
Nach dem Token-Wächter-Fix (Q-5) lief `/scan-quellen` real durch die Sidecars, wurde aber vom
**Anthropic-Abo-Kapazitätslimit** (5-Stunden-Fenster) gestoppt: `You've hit your session limit ·
resets 5:50pm`. ~3,41 $, 16 Schritte, noch nicht fertig. Bestätigt das in STATUS §4 als „nicht
getestet" markierte Risiko — mit einer Zahl: **ein 10-Quellen-Scan auf Opus reicht.**
**Nebenbefund:** das Read-Werkzeug kappt Sidecars bei **256 KB** — die großen Quellen (409/343/963 KB)
kann ein einzelner Scanner nicht am Stück lesen (verweist auf Q-3, große PDFs aufteilen).

### K-2 [ERLEDIGT] Modellzuweisung angewandt (Teil von STATUS §3)
Nach Messung (K-1) und Nutzer-Entscheidung auf **Sonnet 5** gesetzt (`model: claude-sonnet-5` im
Frontmatter, voller ID wegen Reproduzierbarkeit): `quellen-scanner`, `rechercheplaner`, `stil-agent`,
`authentizitaet`, `roter-faden`. **Auf Opus 4.8 belassen** (beleg-/textkritisch): `quellenpruefer`,
`exzerpt-agent`, `zitations-pruefer`, `argumentation`, `schreibagent`, `kritischer-gutachter`,
`final-qa`. **Nicht Haiku** für den Scanner (entscheidet mit; hat im XAI-Lauf aus dem Gedächtnis
„gescannt"). Senkt Kosten und Kapazitätsverbrauch des Scans ~2–2,5×.

### T-1 [BEHOBEN 2026-07-24] Token-Übersicht: Gesamt-Tokens ≫ Summe der Modell-Zeilen
**Fix (an der Quelle, nicht display-seitig):** `_trackKosten` schreibt über `mitRestgroesse(summe)` einen
Pseudo-Modellschlüssel `__ohne_zuordnung__` (exportiert als `OHNE_ZUORDNUNG`), der die Differenz zwischen
Gesamtsumme und zugeordneten Modellzeilen trägt. Die Restgröße ist die Subtraktion zweier **gemessener**
Zahlen, keine Schätzung, und wird ausdrücklich NICHT auf die bekannten Modelle verteilt — welches Modell
sie verbrannt hat, weiß niemand. Kein Rest → keine Zeile. Anzeige: „ohne Modell-Zuordnung", bewusst OHNE
den Zusatz „(abgebrochene Läufe)" aus der Idee unten, weil derselbe Posten auch bei einem SDK ohne
`modelUsage` entsteht.
**Bewusst umgeschriebener Bestandstest:** Der Test „Eintrag trägt gar kein `modelle`-Feld" war für sich
schlüssig (nichts erfinden, was das SDK nicht lieferte), hat aber genau diesen Befund erzeugt. Neue Regel:
nicht zuordenbarer Verbrauch wird BENANNT statt weggelassen. Ein bloß ergänzter Test hätte zwei
widersprüchliche Verträge in derselben Datei stehen lassen.
Beobachtet: „Insgesamt 14583k Token · 12,46 $", aber Modell-Zeilen nur Opus 4181k + Haiku 5k =
4186k. **Kosten-Seite stimmt** (12,45 + 0,01 = 12,46), **Token-Seite nicht** (Δ ≈ 10.400k). Ursache:
`engine.mjs::_trackKosten` schreibt bei `lauf_ende` **auch für fehlgeschlagene Läufe** einen
Historien-Eintrag mit den akkumulierten `inputTokens/outputTokens`, aber `kostenUsd`/`modelle`
bleiben leer, wenn der Lauf vor der SDK-`result`-Message abstürzte (die zwei abgestürzten Opus-Scans).
→ Fehlläufe blähen die Token-**Gesamtsumme** auf, tauchen aber weder in der Kosten- noch in der
Modell-Aufschlüsselung auf. Wirkt widersprüchlich und **verschleiert die real verbrannten Tokens**.
**Idee:** eine Rest-/„ohne Modell-Zuordnung (abgebrochene Läufe)"-Zeile zeigen, damit die
Modell-Aufschlüsselung sichtbar zur Gesamtsumme aufgeht.

### V-1 [BEHOBEN 2026-07-24] Quellen-Register-Ansicht ist rohe CSV
**Fix:** `rendereCsvTabelle(text)` in `render-markdown.mjs` mit eigenem RFC-4180-Parser (bewusst NICHT
der `parseCsv` aus projekt.mjs — das ist Server-Code, das Modul läuft im Browser). `zeigeDatei()` erkennt
`.csv` analog zu `.md`. Gequotete kommareiche Felder bleiben eine Zelle; fehlende Zellen werden auf
Kopfzeilenbreite aufgefüllt, damit krumme Zeilen die Spalten nicht verschieben.
„Quellen-Register ansehen" zeigt `quellen-register.csv` als **rohen Text** (keine Tabelle, keine
Struktur, kaum lesbar). CSV im „Ansehen"-Overlay als echte `<table>` rendern (analog zu den bereits
gerenderten Markdown-Tabellen).

### V-2 [BEHOBEN 2026-07-24] Inline-Code in Backticks nicht hervorgehoben (Landkarte etc.)
**Fix:** `inline()` zieht Backtick-Spannen zuerst über einen eigenen Platzhalter heraus (`\x01N\x01`,
kollisionsfrei zu den `\0`-Beleg-Platzhaltern), rendert dann Fett/Kursiv und setzt den Code zuletzt
zurück — Code-Inhalt wird dadurch nicht zusätzlich als Fett/Kursiv interpretiert. Styling als globale
`code`-Regel mit `rgba()`-Hintergrund, damit es auf allen Flächen (`.lese-inhalt` wie `.v-text`) trägt.
Die Quellen-Landkarte ist an sich gut, aber Text in `` `…` `` (Backticks) wird nicht als Code
hervorgehoben. Betrifft auch Suchstrings (vgl. Q-1). Inline-Code-Rendering im Markdown-Renderer
ergänzen/hervorheben.

### V-3 [BEHOBEN 2026-07-24] Live-Verlauf rendert keine Block-Elemente (Tabellen, Überschriften, HR)
**Fix:** Der Block-Kern von `rendereKapitel()` wurde in eine private Funktion extrahiert und als
`rendereBlockMarkdown(text)` exportiert (zustandslos, ohne Claim-/Zitat-Kontext); HR-Erkennung ergänzt —
die zog `rendereKapitel` gleich mit, wo `---` vorher fälschlich als `<p>---</p>` erschien. Der Live-Verlauf
nutzt ihn statt des zeilenweisen `inline()`.
**Wichtig für später:** Es gibt auf dieser Ebene KEIN Zeichen-Delta-Streaming — `stream.mjs` Z. 59-64 gibt
pro fertigem Text-Content-Block genau ein `text`-Ereignis mit vollständigem Text aus. Deshalb wird pro
Ereignis einzeln gerendert statt über Ereignisse hinweg zu akkumulieren; eine Akkumulation hätte den
Baseline-Test zur seq-Idempotenz (zwei Ereignisse → zwei Zeilen) gebrochen, ohne etwas zu gewinnen.
`.v-text` verlor dafür das pauschale `white-space: pre-wrap` (kollidierte mit echten Block-Tags) und hat
jetzt eigene kompakte Blockregeln — bewusst nicht `.lese-inhalt`, das ist auf volle Leseansicht ausgelegt.
Tabellen im Live-Ausgabefenster erscheinen als **rohes Markdown** (`|`-Zeichen). Der Live-Verlauf
nutzt nur den zeilenweisen `inline`-Renderer — Block-Elemente (Tabellen, `##`-Überschriften, `---`)
fehlen. Erweitert F-2.

### V-4 [BEHOBEN 2026-07-24] Sichtungs-Knöpfe „Bestätigen / Änderungen anfordern / Besprechen" — Unterschied unklar
**Fix:** „Änderungen anfordern" verlangt jetzt eine Beschreibung im Kommentarfeld; leer → Hinweis statt
Senden (keine blinde Ablehnung mehr). Ein Dauertext `.tor-hilfe` erklärt den Unterschied zu „Besprechen",
der Platzhalter des Kommentarfelds wurde angepasst.
Am Sichtungs-Halt: `tor-frei`=„Bestätigen" (freigeben, weiter), `tor-ablehnen`=„Änderungen anfordern"
(`torEntscheidung(false)` → Agent überarbeitet), `tor-besprechen`=„Besprechen" (öffnet das Chatfeld).
Nutzer-Befund: Unterschied zwischen „Änderungen anfordern" und „Besprechen" nicht erkennbar.
**Idee:** „Änderungen anfordern" sollte ein Textfeld öffnen (WAS ändern), sonst ist es eine blinde
Ablehnung; die Abgrenzung zum freien „Besprechen"-Chat sichtbar machen.

### V-5 [BEHOBEN 2026-07-24] Stehengebliebene Fehlerbox überlebt Reload UND späteren Erfolg
**Fix:** Ein `ueberholt`-Check wird rein aus `zustand.runs` abgeleitet (Liste ist newest-first): steht ein
neuerer Lauf gleicher `art` vor dem Fehllauf, gilt der Fehler als überholt — unabhängig von
`letzterFehlerRunId`, das reload-unsicher ist und bleibt. Deshalb überlebt die Box einen Reload nicht mehr.
**Zweite Ursache, im Katalog nicht erkannt:** Die Box hing als Deko-HTML in `#verlauf`, ohne je im
`verlaufPuffer` zu stecken — beim „Schließen" wurde sie nie wirklich aus dem DOM entfernt. Ein Tracker
`gescheitertBoxAktivFuer` räumt sie jetzt auf.
Ein FEHLER-Scan hinterlässt die „✕ Quellen sichten wurde nicht abgeschlossen"-Box; sie bleibt nach
Browser-Reload stehen und wird auch durch einen **späteren erfolgreichen** gleichartigen Lauf nicht
gelöscht (erst ein anderer Lauf-Typ ließ sie verschwinden). Bezug: der F5-Endscreen-Fix war laut
STATUS §2 nur per Regressionstest abgesichert, „noch nicht live nachgestellt" — hier live als noch
fehlerhaft reproduziert. `letzterFehlerRunId`/Fehlerbox beim Start bzw. Erfolg eines neueren Laufs
desselben Typs zurücksetzen.

### V-6 [OFFEN] `search-log.md` einforderbar, aber im Cockpit nicht befüllbar
Der Hinweis „trage deine bisherigen Suchen in `research/search-log.md` ein" erscheint korrekt, sobald
Quellen im Register stehen und das Log leer ist. Aber die Datei ist „vom Menschen gepflegt" und das
Cockpit bietet **nur „Datei ansehen" (read-only)** — kein Formular, kein Chat-Weg, um Suchen
(Datenbank, Suchstring, Treffer, übernommener `key`) einzutragen. Für eine Laiin (Zielnutzerin)
unbedienbar; beim systematischen Review ist dieses Protokoll aber Pflichtinhalt für Kap. 4 (Methodik).
**Idee:** ein einfaches „Suche protokollieren"-Formular (eine Zeile pro Suche) in der Quellen-Karte,
das an `search-log.md` anhängt.

### T-2 [BEHOBEN 2026-07-24 / war ernst] Agenten-Schreibweg ins Register kann still eine Zeile verlieren
Beim Re-Scan fiel auf: `quellen-register.csv` hatte nur **9 statt 10 Zeilen** — die Zeile
`janker2014` (human-bestätigt VERWORFEN, in `decisions.md`/Landkarte/status.md) war **still verloren**.
Eingegrenzt: der **serverseitige** Korrektur-Weg (`register-schreiben.mjs`) ist robust (RFC-4180-
Quoting, atomar, seriell, ersetzt nur die Zielzeile) — daher **nicht** die Ursache. Verursacher ist
der **Agenten-Schreibweg**: `/scan-quellen` (Schritt 4) und die Status-Änderungen von
`/pruefe-quellen` schreiben das Register **per rohem LLM-Write/Edit** (der `quellenpruefer` ist
read-only, der Orchestrator trägt ein) — ohne den sicheren `serialisiereCsv`-Apparat. Rohe
CSV-Edits über eine Datei mit vielen kommareichen Notiz-Feldern können still eine Zeile droppen.
**Warum ernst:** das Register ist die Wahrheit über Belegbarkeit; ein verlorener VERWORFEN-Eintrag
bricht `validate-citations.py` *nicht* (kein `[@key]` verweist darauf) → er bliebe unbemerkt.
**Positiv:** der Re-Scan hat die Drift selbst per Integritätscheck (PDF-Anzahl ↔ Registerzeilen)
erkannt und die Zeile faithful rekonstruiert. **Idee:** Agenten-Registerschreibungen über einen
validierten Weg (wie `serialisiereCsv`) leiten und/oder einen **deterministischen Integritäts-Guard**
(jede PDF ↔ genau eine Zeile) nach jedem Scan/Prüf-Lauf laufen lassen, statt auf das LLM-Auge zu bauen.

**Fix (2026-07-24) — anders gelöst als die Idee oben:**
Die **Verlust-Mechanik wurde reproduziert**, nicht nur vermutet: Ein rohes Write mit einem
**unterminierten Anführungszeichen** in einer kommareichen Notiz lässt `parseCsv` die FOLGENDE
Registerzeile ins Notizfeld hineinziehen. Die Datei bleibt syntaktisch lesbar, eine Quelle ist trotzdem
weg. Der Schutz in `projekt.mjs` Z. 104-118 greift nur bei einem Quote MITTEN im Feld, nicht bei einem
am Feldanfang. Genau das ist als Regressionstest festgehalten.

*Verworfen:* der PDF ↔ Zeile-Guard aus der Idee. `readQuellen().verwaisteDateien` meldet jede frisch
hochgeladene, noch nicht gescannte PDF — nach jedem Lauf, unabhängig von dessen Art. Das ist der Prototyp
einer Meldung, die man nach drei Tagen wegklickt, und fällt damit unter die eigene Regel „ein Gate, das
gute Läufe kaputtmacht, wird abgeschaltet statt repariert".

*Gebaut:* Der Motor liest in `starte()` einen **synchronen** Schnappschuss des Registers (synchron, weil
ein `await` zwischen `aktiv`-Check und Turn-Start ein Doppelklick-Fenster aufgerissen hätte) und vergleicht
ihn nach dem Lauf. Neuer Abschnitt „Integrität des Registers" in `register-schreiben.mjs`
(`registerSchnappschuss`, `liesRegisterSchnappschussSync`, `vergleicheRegister` (rein, ohne I/O),
`pruefeRegisterDrift`, `beschreibeBefunde`) mit fünf Befundarten: verschwundene Quelle (namentlich),
unerklärte Zeilenzahl, doppelter Schlüssel, Feld mit Umbruch, weggefallene Spalte. Auswertung in
`engine.mjs::_pruefeRegisterDrift()`. Das Cockpit rendert die Meldung als auffällige Warnbox
(`pruefung: 'register'`, `schwere`, strukturiertes `befunde`-Array).

*Grundgesetz 3 gewahrt:* Es wird **nichts** zurückgeschrieben, nur gemeldet — und der Vorher-Stand wird
**zitiert**, nicht rekonstruiert. Die tragende Unterscheidung: das ist ein Beleg über einen vergangenen
**Dateizustand**, keine Aussage über eine **Quelle**. Kein Autor, kein Jahr, kein Titel wird ergänzt oder
plausibel gemacht. Deshalb gibt es bewusst auch **keinen „Zeile wiederherstellen"-Knopf**, obwohl der
Vorher-Stand technisch vorliegt: der Stand vor dem Lauf ist nicht zwingend der Stand, den der Mensch
jetzt will. Melden ja, entscheiden nein.

*Invarianten:* Die Prüfung hängt in DERSELBEN seriellen Schreibkette wie `korrigiereQuelle` (jetzt
`inSchreibkette(fn)` benannt, Semantik unverändert), kann also nie in ein halbes Lesen-Prüfen-Schreiben
hineinsehen. Sie läuft an genau EINER der fünf `lauf_ende`-Stellen — dem sauberen Ende, nach
`runs.beenden(FERTIG)` und nur ohne `letzterFehler`. Ausgeschlossen damit: Tor-Pause, Fortsetzungs-Turn,
Wächter-Abbruch, Exception, `abbrechen()`. Der Lauf bleibt FERTIG, nichts wird blockiert.

*Falschalarm-Risiko gering:* gemeldet wird nur Verschwinden, nie Ändern oder Hinzufügen. Der häufigste
Lauf überhaupt (`/scan-quellen` hängt Zeilen an) und jeder Statuswechsel mit kommareicher Notiz lösen
nichts aus (je ein eigener Test hält das fest). `feld_mit_umbruch` ist auf `hinweis` heruntergestuft:
allein nur ein Verdacht, zusammen mit einem Verlust dessen Erklärung.

**Bewusst offengelassene Lücke:** Nach einem ABGESTÜRZTEN Lauf wird nicht geprüft (Invariante), und der
nächste Lauf nimmt seinen Schnappschuss vom bereits gedrifteten Stand — ein Verlust innerhalb eines
Fehllaufs bleibt unentdeckt. Den Schnappschuss über einen Fehllauf hinweg mitzuschleppen würde genau die
Halbfertig-Zustände melden, vor denen die Invariante warnt. Abwägung: Fehlalarm teurer als die Lücke.

## Neu gefunden während der Behebung

### N-1 [BEHOBEN 2026-07-24] `weiterPruefer()` in `engine.mjs` existierte nicht
Beim Arbeiten an T-1/T-2 aufgefallen: `engine.mjs::starte()` rief `torPruefer || weiterPruefer()` auf —
diese Funktion gab es im Modul nicht und sie war auch nicht importiert. Heute unerreichbar (der einzige
Aufrufer übergibt immer einen Prüfer), aber ein sofortiger `ReferenceError`, sobald `starte()` ohne dritten
Parameter aufgerufen wird. Der Kommentar darüber beschrieb den Fallback ausdrücklich als Netz nach
Serverneustart — es war also kein toter Code, sondern ein **kaputtes Sicherheitsnetz**.
**Fix:** `torPruefer || torPrueferFuer(run)` (Import war vorhanden), wie es `torEntscheidung()` bereits
richtig machte. Der Kommentar war selbst Teil des Fehlers und wurde mitkorrigiert: die
Neustart-Wiederherstellung läuft gar nicht über `starte()`, sondern über `_sichereTorPruefer()` in
`torEntscheidung()`/`nachricht()`.
**Warum der Test mehr prüft als „kein Absturz":** Die andere denkbare Lesart — ein wörtlicher
„weiter"-Prüfer, der immer `null` liefert — hätte den Lauf an KEINEM menschlichen Tor mehr anhalten lassen
und ihn still auf FERTIG enden lassen. Das wäre kein Komfortverlust, sondern eine Verletzung von
Grundgesetz 4. Der Regressionstest prüft deshalb, dass der rekonstruierte Prüfer wirklich TOR 1 stellt.
