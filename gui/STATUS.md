# STATUS — GUI-Cockpit: Stand, Ziel, nächste Schritte

> Übergabe-Dokument für die nächste Sitzung. Es hält fest, **wo wir stehen**, **was das Ziel ist**
> und **was als Nächstes zu tun ist**, damit niemand Kontext neu herleiten muss.
> Branch: `gui-cockpit`. Letzter Stand: siehe `git log`.

---

## 1. Das Ziel (in eigenen Worten)

Eine **lokale Web-App** für Menschen **ohne Programmierkenntnisse**, die den kompletten Ablauf des
agentischen Schreibsystems bedienbar macht — **ohne Terminal, ohne Dateisystem**. Claude Code läuft
unsichtbar im Hintergrund (über das **Claude Agent SDK** als Motor), das bestehende `.claude/`
(14 Agents, 9 Skills, Hooks) wird **unverändert** genutzt.

Drei Prüfsteine für „fertig":
1. **Tut es, was es soll** — echte Schreibunterstützung für eine wissenschaftliche Arbeit.
2. **Alles ohne Dateisystem steuerbar** — jeder Schritt per Klick/Upload.
3. **Fortschritt live sichtbar** — ohne Review/Terminal.

Zielnutzer/-arbeit: deutschsprachige **Bachelorarbeit als reine Literaturarbeit**. (Vom Nutzer
bestätigt: **reiner Fließtext, kaum/keine Abbildungen** — die Abbildungs-/Anhang-Lücke ist damit für
die aktuelle Arbeit unkritisch.)

---

## 2. Wo wir stehen — Kurzfassung

**Die GUI ist funktional weitgehend fertig, getestet und läuft.** Der komplette dokumentierte Workflow
ist per Klick bedienbar (alle 10 Aktionen + 5 Upload-Arten). 109 automatische GUI-Tests via `npm test`
(`server/*.test.mjs` **und** `web/*.test.mjs`) + 26 Hook-Sicherheitstests, alle grün. Der Agent-SDK-Ansatz
ist empirisch bewiesen (Spike): Abo-Login trägt (kein API-Key nötig), Tore halten, Session überlebt
harten Prozess-Kill. Diese Runde hat außerdem **sieben Nebenläufigkeits-/Korrektheitsfunde im Motor**
behoben **und den lokalen Server für den `bypassPermissions`-Betrieb vollständig gehärtet**
(Loopback-Bind, Origin+Host-Allowlist auf allen `/api`- und `/download`-Routen, fail-closed CSRF, kein
CORS, Anti-Clickjacking-Header, Upload-Härtung, geschützte Kern-Dateien, `ANTHROPIC_API_KEY`-Warnung).

**Update (2026-07-20, siehe `gui/TESTLAUF-BEFUNDE.md` für Details):** Der damals fehlende Beweis liegt
jetzt vor. Ein echter Thesis-Testlauf hat die GUI bis TOR 3 → Kapitel schreiben → Reviews real
durchlaufen (echter Browser, echter Agent-SDK-Lauf, 16 echte OA-Quellen) — die Annahmen über Plandatei-
Pfad und OK/BLOCKED-Marker bestätigten sich. TOR 4 wurde in diesem Lauf zunächst NICHT erreicht (ein
headless-Endlosschleifen-Bug, B-1, ~8,8 Mio. Token, sauber per GUI-Abbruch gestoppt). B-1 ist inzwischen
behoben (Token-/Wiederholungs-Wächter in `engine.mjs`) **und live nachverifiziert**: ein echter
`/ueberarbeiten`-Lauf durch die GUI (dieselbe Session) konvergierte danach sauber bis TOR 4, ohne den
Wächter auszulösen, ≈3,19 $, 20 Schritte. Eine anschließende adversariale Multi-Agent-Verifikation der
Fixes fand und behob zusätzlich mehrere reale Nebenläufigkeits-/Robustheitsfunde (u. a. brach der erste
Wächter-Entwurf legitime parallele Subagent-Fanouts und sequentielle Claim-Register-Edits fälschlich
ab — siehe Abschnitt 4).

**Update (2026-07-20, Frontend-Review-Runde):** Ein visuelles Review (Recherche-Subagenten + echter
Playwright-Browser gegen eine präparierte Projekt-Kopie) fand 7 weitere, im Code verifizierte
UI-Befunde — von einem Layout, das bei normalem Zustand kollabiert (Kapitel-Zeile mit zwei
Aktions-Knöpfen quetschte sich), über eine Karte, deren Text und Knopf auseinanderlaufen konnten
(„Nächster Schritt"), bis zu internen Bug-IDs/rohen Fehlermeldungen, die ungefiltert in der
Fehleranzeige einer Laiin landeten. Alle 7 behoben, inkl. eines neuen `titelKurz`-Felds (kurzer
Arbeitstitel aus der Kapitelstruktur-Tabelle statt des vollen Roter-Faden-Satzes als Sidebar-Titel)
und eines durchgängigen Klartext/`anzeige`-Feldes für alle vier Fehlerpfade in `engine.mjs`
(technische Diagnose bleibt in `run.fehler`/Server-Logs, die Oberfläche zeigt nur noch die
laienverständliche Variante). 151 GUI-Tests + 26 Hook-Tests grün, Testsuite um 11 neue Fälle
gewachsen. Details/Reihenfolge der Einzelbefunde standen in `gui/PLAN-review-fixes.md` (nach
Abschluss entfernt, wie dort selbst vorgesehen).

**Update (2026-07-20, Politur-Runde nach Nutzer-Feedback):** Zwei konkrete Beschwerden zum
Ersteindruck plus eine Durchsicht mit dem `frontend-design`-Skill. (1) Die Einrichtung-Zeilen
wirkten „unstrukturiert" — jedes Upload-Feld/jeder Knopf war nur so breit wie sein eigener Text
(„+ Leitfaden" ≠ „Einlesen" ≠ „+ Eigener Text" …), keine gemeinsame Spalte. Jetzt zwei feste
Blöcke pro Zeile (`.checkliste-info` / `.checkliste-aktionen`), Aktionen immer gleich breit;
dieselbe feste Mindestbreite jetzt auch für die Kapitel-Knöpfe (`.kapitel-knopf`). (2) Alle
Gedankenstriche im sichtbaren Text („—") entfernt (13 Stellen in `index.html`, `app.js`,
`tor-pruefer.mjs`, `render-markdown.mjs`, `projekt.mjs`), je nach Kontext durch Doppelpunkt,
Komma, Punkt oder das im Design bereits etablierte „·" ersetzt — bewusst NICHT angefasst:
Code-Kommentare und die Prompt-Texte an den Agenten (nie sichtbar). Nebenbefund dabei: der
„Jetzt sichten"-Knopf im Diskrepanz-Banner war nie eigenständig gestylt (nur `.checkliste .tat`)
und erschien im Dunkel-Theme als unformatierter Browser-Standardknopf — mitbehoben (`.tat` jetzt
eine Basis-Regel, `.checkliste .tat` liefert nur noch die feste Breite obendrauf). 2 neue Tests
(Struktur-Check der Einrichtung-Zeilen, Gedankenstrich-Sperre über mehrere Zustände), Testsuite
jetzt bei **153 GUI-Tests** grün. Alles visuell mit echtem Playwright-Chromium verifiziert (Live-
Server **und** eine Wegwerf-Fixture-Kopie, hell **und** dunkel) — siehe Abschnitt 4, der Punkt
„Visuelle Prüfung im echten Browser" ist damit nicht mehr offen.

**Update (2026-07-20, die 8 zurückgestellten Testlauf-Befunde behoben):** Die in Abschnitt 6 (alte
Fassung) gesammelten, bewusst auf „später" verschobenen Befunde aus dem echten Testlauf sind jetzt
umgesetzt — Details siehe Git-Historie/Diff dieser Runde, hier nur die Kurzfassung:
- **Leitfaden-Upload erlaubt mehrere Dateien** (`multiple: true` an beiden Stellen, die ihn rendern).
- **Sofortiges Klick-Feedback + durchgängiger „läuft gerade"-Indikator**: neue Kopfzeilen-Anzeige
  (`#lauf-anzeige`), die optimistisch schon beim Klick erscheint (noch vor der Server-/WS-Antwort)
  und solange sichtbar bleibt, wie ein Lauf aktiv ist; der Kopf ist jetzt `position: sticky`, damit
  sie auch bei langen Seiten (viele Kapitel) nicht wegscrollt.
- **Dauerhafte Ansicht der Grunddokumente**: die Dokumente-Karte zeigt jetzt zusätzlich
  Vorgaben/Stilprofil/Forschungsfrage/Gliederung mit „Ansehen"-Knopf, unabhängig von einer
  Tor-Entscheidung (vorher nur innerhalb der kurzlebigen Tor-Box erreichbar).
- **Root-Cause-Fix „Endscreen blitzt nur kurz auf"**: Ursache gefunden — der `zustand`-WS-Handler
  räumte den Live-Verlauf bei JEDEM Laufende weg, nicht nur bei einem echten Verbindungsabbruch,
  weil der Server nach jedem Laufende ohnehin einen `zustand`-Broadcast schickt. Neue Unterscheidung
  „seit dem letzten (Re-)Connect schon ein Live-Signal gesehen?" behebt das. Per Regressionstest
  (simulierter WS-Reconnect vs. simulierter Normalabschluss) verifiziert — **noch nicht live im
  echten Browser nachgestellt** (der ursprüngliche Befund war ebenfalls nur live beobachtet, nicht
  reproduziert; das steht bei Gelegenheit noch aus).
- **„OFFEN — bitte bestätigen"-Markierungen jetzt sichtbar** (strukturell wichtigster Punkt): der
  Server liest generierte Dokumente (aktuell `vorgaben.md`) auf `**OFFEN...**`-Markierungen aus und
  zeigt sie als eigene Zeilen im Diskrepanz-Banner, mit Knopf zur Datei — nicht mehr nur per
  Dateisystem-Ausflug sichtbar.
- **Stilprofil-Zwang gelockert**: ein „Überspringen, später nachholen"-Knopf an der
  Naechster-Schritt-Karte führt trotz fehlendem Stilprofil direkt zur Forschungsfrage (die serverseitig
  ohnehin nie davon abhing).
- **CSL-Empfehlung aus vorgaben.md wiederverwendet**: der CSL-Setup-Punkt zeigt jetzt die im Dokument
  zuerst genannte `.csl`-Datei als Hinweis, statt dass der Nutzer sie selbst wiederfinden muss (nur
  Stufe 1 der Nutzer-Idee umgesetzt; automatischer Download aus dem CSL-Repository bleibt offen).

11 neue Tests (5 serverseitig für die neuen Parser, 6 clientseitig), Suite jetzt bei **164 GUI-Tests**
grün.

**Update (2026-07-20, adversarielle Nachprüfung der 8 Fixes — 7 echte Regressionen behoben):** Ein
14-Agenten-Workflow hat die obigen 8 Fixes gegenprüfen lassen (Review + unabhängige Verifikation je
Befund, mit Code-Nachweis und teils empirischer Reproduktion). Ergebnis: 7 von 7 gemeldeten Verdachtsfällen
bestätigt real, alle behoben:
- **Upload-Race bei gleichnamigen Dateien**: der neue Mehrfach-Leitfaden-Upload (F1) ließ zwei
  gleichnamige Dateien in einem Batch unabhängig auf denselben Pfad schreiben (`createWriteStream`
  zweimal auf dasselbe Ziel) — stiller Datenverlust, empirisch reproduziert (8-MB-Datei komplett vom
  zweiten Stream überschrieben, Server meldete `ok`). Jetzt: Namenskollision innerhalb eines Batches
  wird wie jeder andere Validierungsfehler behandelt (klare Fehlermeldung, kein Schreibversuch).
- **Kein Alles-oder-nichts bei Mehrfach-Upload**: eine ungültige Datei im selben Batch ließ den
  Client „Upload fehlgeschlagen" für den gesamten Batch melden, obwohl gültige Dateien vorher bereits
  auf die Platte geschrieben worden waren (kein Rollback). Jetzt: bereits geschriebene Dateien werden
  bei jedem Batch-Fehler zurückgerollt (`rollback()`), die Fehlermeldung stimmt wieder mit dem
  tatsächlichen Zustand überein.
- **Root-Cause-Fix des F5-Fixes selbst**: die `frischNachVerbindungsaufbau`-Unterscheidung (oben)
  behielt bei einem live mitverfolgten Fehllauf den Verlaufspuffer bei — dadurch griff die alte
  „Verlauf schon leer?"-Prüfung der Fehlerbox nie mehr, `letzterFehlerRunId` wurde nie gesetzt, und
  der Bühnen-Titel blieb dauerhaft auf dem längst erledigten Fehllauf hängen (überschrieb sogar den
  Titel späterer, erfolgreicher Läufe). Neue `verlaufPufferRunId`-Zuordnung unterscheidet „live
  mitverfolgt, gilt sofort als gesehen" von „nicht live gesehen, Box mit funktionierendem
  Schließen-Knopf zeigen" (dabei nebenbei einen zweiten, unabhängigen Altbug behoben: der
  Schließen-Knopf wurde erzeugt, aber nie ins DOM gehängt).
- **Lauf-Anzeige war während der eigentlichen Laufzeit unsichtbar**: das genaue Gegenteil der
  beworbenen Eigenschaft „bleibt sichtbar, solange ein Lauf aktiv ist" — der Server broadcastet
  `zustand` nur bei `ende`/`tor`/`lauf_ende`/`abgebrochen`, nie beim Start; der Start-POST läuft
  serverseitig fire-and-forget und löst sich fast sofort auf, wodurch die Anzeige schon vor dem
  ersten inhaltlichen Fortschritt wieder verschwand. Neuer lokaler `lokalerLauf`-Platzhalter
  überbrückt die Lücke zwischen erfolgreichem Start-POST und dem nächsten autoritativen Signal.
- **Sticky-Kopf wurde vom Verbindungsbanner verdeckt**: zwei unabhängige `position: sticky; top: 0`-
  Geschwister (`.verbindung`, `.kopf`) konkurrierten um dieselbe Viewport-Position, sobald beide
  sichtbar waren (z. B. WS-Reconnect während eines langen Laufs) — per Playwright-Screenshot
  reproduziert. Jetzt in einem gemeinsamen `.kopf-bereich`-Container, der als Ganzes sticky ist; die
  Kinder stapeln sich im normalen Fluss. Mit echtem Playwright-Browser nachgestellt und verifiziert
  (kein Overlap mehr, `.kopf` beginnt exakt dort, wo `.verbindung` endet).
- **„Überspringen"-Knopf ignorierte eine bereits freigegebene TOR 1**: die Empfehlungs-Kette prüfte
  „kein Stilprofil" vor „TOR 1 offen" — war TOR 1 längst freigegeben, aber nie ein Stilprofil erstellt
  worden, blieb die Karte für immer auf „Stilprofil erstellen" hängen, und der Skip-Knopf öffnete bei
  Klick erneut das Forschungsfrage-Overlay (ermöglichte einen unnötigen zweiten Forschungsfrage-Lauf
  trotz bereits genehmigtem TOR 1). Jetzt sind alle Stilprofil-Zweige an `!tore[1]` gebunden.
- **CSL-Empfehlung-Fehlalarm im Standardzustand**: `findeCslEmpfehlung()` fand in der UNAUSGEFÜLLTEN
  vorgaben.md-Vorlage bereits die generische Zielpfad-Angabe „→ abzulegen unter `build/stil.csl`" und
  zeigte sie als „Empfehlung" — sichtbar in JEDEM frisch geklonten Projekt, noch bevor `/vorgaben` je
  gelaufen ist. Jetzt an `setup.vorgaben` (dieselbe `istAusgefuellt()`-Prüfung wie der Checklistenpunkt)
  gegated.

7 neue Regressionstests (2 serverseitig für die Upload-Fixes, 1 serverseitig für die CSL-Gating, 4
clientseitig), Suite jetzt bei **171 GUI-Tests** grün.

**Update (2026-07-20, dritte Sitzung — die 7 zurückgestellten Punkte aus Abschnitt 6 + Rechercheplaner-
Anbindung):** Auf ausdrücklichen Wunsch des Nutzers ("plane die fragen bis zum ende … am ende commit")
alle sechs zugesagten Punkte umgesetzt, plus ein zusätzlicher, während der Sitzung gemeldeter Befund
(Recherche-Thema kaum sichtbar). Die Gliederungstiefe-Design-Frage blieb bewusst offen (Nutzer:
"diesmal auslassen") — siehe Abschnitt 6, Punkt 8.
- **Lauf-Status im Hauptwidget**: eine Chat-Nachricht am Tor liess die Tor-Box verschwinden und
  zeigte nur "arbeitet …" ohne jeden Bezug zur Nachricht — wirkte wie ein Abbruch. Jetzt wird die
  gesendete Nachricht sofort im Live-Verlauf echot und der Status zeigt "verarbeitet deine
  Nachricht …", bis das erste echte Fortschrittsereignis eintrifft.
- **Live-Verlauf gerendert statt Rohtext**: Agententext im Live-Verlauf enthält oft Markdown
  (`**fett**`), das bisher als Rohtext mit sichtbaren Sternchen erschien. Zeilenweise mit denselben
  reinen Helfern (`escapeHtml`/`inline`) gerendert, die `render-markdown.mjs` für die Kapitel-
  Leseansicht nutzt — kein neues Konzept, kein Block-Markdown nötig (kurze Statuszeilen, keine Kapitel).
- **Live-Verlauf-Persistenz gegen Server-Neustart**: neues Modul `verlauf-persistenz.mjs` schreibt
  jedes Ereignis zusätzlich (best effort) als JSONL je Lauf nach `gui/state/verlauf/`. Neue Route
  `GET /api/verlauf?runId=` liest zurück; ein gescheiterter Lauf bekommt einen "Verlauf dieses Laufs
  ansehen"-Knopf, der den persistierten Verlauf nachträglich in die Bühne rendert.
- **"Ansehen"-Overlay rendert Markdown**: `.md`-Dateien (vorgaben.md, forschungsfrage.md, …) werden
  jetzt mit demselben Renderer wie die Kapitel-Leseansicht gezeigt (leere claims/quellen, keine
  Belege), `.csv` bleibt Rohtext. Overlay auf die breitere `gross`-Klasse gestellt.
- **Token-Statistik: sitzungsübergreifende Historie + Popover**: neues Modul `token-historie.mjs`
  persistiert einen Eintrag pro abgeschlossenem Lauf (Tokens/Kosten über alle Turns des Laufs
  aufsummiert, s. `engine.mjs`) in `gui/state/token-historie.json`. Die Kopfzeilen-Anzeige ist jetzt
  ein Knopf, der ein Popover mit Sitzung/Heute/Insgesamt/Ø pro Lauf/Ø pro Tag öffnet (reine
  Aggregations-Funktion in `gui/web/token-historie.mjs`, ohne DOM testbar, analog
  `render-markdown.mjs`).
- **CSL-Auswahl als durchsuchbares Dropdown**: neues Modul `csl-repo.mjs` indiziert `.csl`-Dateien in
  `CSL_STYLES_REPO` (per ENV umlenkbar, Default ein Geschwisterordner neben diesem Repo — leere Liste
  statt Fehler, falls nicht vorhanden, Portabilität). Ein "Suchen"-Knopf neben dem bestehenden
  "+ CSL-Datei"-Upload öffnet eine Trefferliste; Übernahme kopiert die Datei nach
  `projekt/build/stil.csl` (Whitelist über den geladenen Index, kein Pfad-Ausbruch möglich).
- **Rechercheplaner an die GUI angebunden** (Nutzer-Befund während dieser Sitzung: "ich sehe auch
  noch kein Quellen-Scan-Button oder so … generell ist das Thema Quellen etwas wenig präsent"): der
  `rechercheplaner`-Agent hatte bisher weder Skill noch GUI-Aktion — komplett unerreichbar. Neue
  Aktion `starteRechercheplan()` (trägt sein Ergebnis in `projekt/research/suchauftraege.md` ein,
  kein Tor), als Empfehlung direkt nach TOR 2 eingehängt (vor dem PDF-Hochladen, nicht blockierend),
  `suchauftraege.md` in die Dokumente-Karte aufgenommen. Zusätzlich: "Quellen sichten"/"prüfen"
  hatten nur den einen ephemeren Platz in der Naechster-Schritt-Karte — jetzt ein dauerhafter
  "Quellen-Aktionen"-Block in der Quellen-Karte (Sucheaufträge, neue PDFs sichten, auf
  Zitierfähigkeit prüfen), sichtbar unabhängig von der gerade aktuellen Empfehlung.

41 neue Tests, Suite jetzt bei **212 GUI-Tests** grün.

**Update (2026-07-20, vierte Sitzung — Nutzung der neuen Recherche-Anbindung, Nachbesserungen):** Der
Nutzer hat die dritte-Sitzung-Features benutzt und direktes Feedback gegeben (Tabellen-Darstellung,
Umfang des Rechercheplaners, echte Quellen-Suche). Unterkapitel-Modellierung erneut auf Nutzer-Wunsch
ausgelassen (siehe Abschnitt 6, Punkt 8).
- **Markdown-Tabellen werden jetzt gerendert**: `suchauftraege.md`/`quellen-landkarte.md` sind
  GFM-Tabellen — landeten bisher als ein einziger, kaum lesbarer Fliesstext-Absatz mit sichtbaren
  `|`-Zeichen und rohem `<br>`. `render-markdown.mjs` erkennt jetzt Kopf-/Trennzeile/Body und rendert
  eine echte `<table>`, `<br>` in Zellen (Konvention für Mehrzeiligkeit, z. B. Suchstrings je Sprache)
  wird gezielt zurückübersetzt. Overlay dafür breiter gestellt (`min(1200px, 92vw)` statt 900px),
  Tabellen selbst scrollbar (`display:block; overflow-x:auto`) statt die Seite zu sprengen; die
  Kapitel-Leseansicht bleibt unabhängig davon auf ihrer lesbaren 72ch-Breite.
- **Rechercheplaner gestrafft**: Agent-Definition + GUI-Prompt verlangen jetzt höchstens 6–8
  priorisierte, gebündelte Suchaufträge statt einer Zeile pro Unterfrage, plus einen neuen Abschnitt
  „## Empfohlener Quellenumfang" (Spanne, aus dem Umfangsbudget der Arbeit begründet).
- **OpenAlex-Quellenvorschläge** (Nutzer: „vielleicht gibt es ja eine API … research subagent
  losschicken"): ein Recherche-Agent verglich OpenAlex, Semantic Scholar, CrossRef, CORE, Europe PMC,
  BASE — Google Scholar hat keine offizielle API (Scraping verstößt gegen ToS), SerpApi wäre eine
  kostenpflichtige Drittanbieter-Lösung dafür (Nutzer-Entscheidung: vorerst nicht). **OpenAlex**
  gewinnt: kein API-Key nötig, kostenlos, direkte Open-Access-PDF-Links, beste deutschsprachige
  Geistes-/Sozialwissenschafts-Abdeckung. Neues Modul `openalex.mjs` + Such-Overlay im Cockpit (Titel/
  Autor:innen/Jahr/Abstract/PDF-Link/OpenAlex-Landingpage). **Reine Vorschlagsschicht** — kein
  „Übernehmen"-Knopf, alle Links öffnen extern (`target=_blank`), nichts wird automatisch
  heruntergeladen oder ins Register eingetragen. Grundgesetz 3 („Der Mensch ist die Retrieval-
  Schicht") bleibt damit unangetastet.
- **CSL-Automatik nach `/vorgaben`**: erkennt `/vorgaben` eine eindeutige CSL-Empfehlung und liegt
  noch keine `build/stil.csl`, wird sie jetzt automatisch aus dem lokalen CSL-Styles-Index übernommen
  — eine bereits vorhandene Datei (manuell gewählt oder aus einer früheren Automatik) wird nie
  überschrieben, manuelles Ändern (Suchen-Knopf, Upload) bleibt jederzeit möglich.
- **„Entscheidung klären"-Mechanismus**: offene Rückfragen aus `vorgaben.md` (Diskrepanz-Banner,
  Art „entscheidung") hatten bisher nur „Datei ansehen" (read-only) — keinen Weg, die Frage
  tatsächlich zu beantworten (`/vorgaben` hat kein Tor, kein Chat-Ausweg für beendete Läufe).
  Nutzer-Befund: „sehr viele Entscheidung-nötig-Fenster, keine Ahnung wo ich was entscheiden kann".
  Jetzt klappt „Klären" ein Antwortformular direkt in der Banner-Zeile auf; die Antwort startet einen
  neuen `vorgaben`-Lauf, der gezielt nur die betroffene Zeile aktualisiert.
- **Gedankenstriche auch aus Dokument-Inhalten entfernt** (Nutzer: „gehen mir auf den Keks"): der
  ältere Fix deckte nur statische UI-Texte ab, nicht agentengenerierte Dokumentinhalte (`vorgaben.md`,
  Kapiteltext, Live-Verlauf-Agententext) — dort sind Gedankenstriche typische Modell-Prosa. Neue reine
  Funktion `entferneGedankenstriche()` in `render-markdown.mjs`, angewendet in der Kapitel-Leseansicht,
  dem „Ansehen"-Overlay und dem Live-Verlauf. **Betrifft nur die Anzeige**, nicht die gespeicherte
  Datei/den DOCX-Export — das wäre ein Eingriff in Arbeitsinhalt, der nur schreibagent/Stil-Agenten
  zusteht. Der Bis-Strich (–, U+2013, z. B. Seitenspannen) bleibt bewusst unangetastet.

21 neue Tests, Suite jetzt bei **233 GUI-Tests** grün.

**Update (2026-07-20, fünfte Sitzung — Unterkapitel-Anzeige gebaut, Gliederungstiefe-Frage geklärt):**
Die lange offene Design-Frage aus Abschnitt 6, Punkt 8 ist entschieden und umgesetzt. In einer
vorgeschalteten Klärung wählte der Nutzer: „fertig = hat Text unter der Überschrift" (Variante B) und
den Tabellen-Guard mitnehmen. Umgesetzt als **reine Anzeige**, kein neues Konzept unterhalb der
Kapitelebene (Grundgesetz 1 bleibt unangetastet):
- **Server** (`projekt.mjs`): neue pure Funktion `parseUnterkapitel(text)` (Idiom wie
  `parseCsv`/`leseUrteil`, ohne Dateisystem testbar) liest die `##`/`###`-Überschriften einer
  geschriebenen Kapiteldatei, trennt optionale Gliederungsnummer vom Titel, zählt die Prosa *direkt*
  unter der Überschrift (Claim-Anker/HTML-Kommentare zählen nicht), `hatText = woerter > 0`. In
  `readKapitel()` eingebunden (`unterkapitel`-Feld). **Tabellen-Guard** in
  `leseKapitelstrukturArbeitstitel()` (jetzt exportiert): eine `2.1`-Zeile in der Kapitelstruktur-
  Tabelle wird übersprungen statt still den `titelKurz` von Kapitel 2 zu überschreiben (die in
  Punkt 8 genannte latente Parsing-Kollision).
- **Client** (`app.js`/`app.css`): einklappbares Dreieck je Kapitelzeile (Klappzustand in einem
  modul-globalen `Set`, überlebt die häufigen WS-Re-Renders), eingerückte Unterkapitel-Liste mit
  ✓ (hat Text) / ○ (leer), Wortzahl je Unterkapitel und ein „X/Y mit Text"-Zähler am Oberkapitel.
  Bewusst als „mit Text" beschriftet, nicht „fertig": Text heißt nicht TOR-4-geprüft (die „zählen
  statt Haken"-Linie aus Abschnitt 3, `readKapitel()`-Doku). Theme-tauglich (nur `var()`-Farben).
- **Adversarielle Nachprüfung** (12-Agenten-Workflow, 5 Prüf-Linsen + Gegenprüfung je Fund): 6 reale
  Befunde, alle behoben — eingerückte Überschriften werden jetzt wie in der Leseansicht erkannt
  (Zeile getrimmt); eine reine Nummern-Überschrift („## 2.1" ohne Titel) legt die Nummer korrekt ins
  `nummer`-Feld; die ○-Leer-Marke nutzt `--text-leise` statt des kontrastarmen `--rand` (~1,3:1, in
  beiden Themes praktisch unsichtbar); drei Testlücken geschlossen (Persistenz über Re-Render,
  Mehr-Kapitel-Isolation, „reiner Container"-Fall `##` mit nur `###`-Kindern). 1 Befund (führende
  Inhaltszahl im Titel) als inert **widerlegt** (Anzeige setzt `nummer`+`titel` wieder zusammen,
  Schachtelung nutzt `ebene`). **End-to-End im echten Browser** gegen eine Wegwerf-Fixture verifiziert:
  Baum, Ein-/Ausklappen, Persistenz über einen echten Server-`zustand`-Broadcast, ○-Kontrast-Fix
  (berechnete Farbe geprüft) und der Tabellen-Guard live bewiesen (Kapitel 2 zeigt „Grundlagen", nicht
  die „2.1"-Zeile).
- **Zwischenfall (behoben):** Eine parallele Verifikations-Session setzte beim Aufräumen ihrer
  temporären Teständerungen `web/app.js` und `web/render.test.mjs` versehentlich per `git checkout` auf
  HEAD zurück — das Feature war zu dem Zeitpunkt uncommitted. Beide Dateien wurden originalgetreu
  wiederhergestellt und per `git diff` gegen den Ausgangsstand gegengeprüft (keine Duplikate, exakt der
  Feature-Delta). Lehre: solche Feature-Arbeit zeitnah committen; uncommitted Änderungen im gemeinsamen
  Working Tree sind gegen ein `git checkout` einer Parallel-Session ungeschützt.

18 neue Tests (13 in der ersten Runde + 5 Regressionsguards aus der Nachprüfung), Suite jetzt bei
**251 GUI-Tests** grün.

### Update (2026-07-21, Aufräumen + Belegkette härten + Modellwahl)

Sitzung ohne Testlauf: Branches konsolidiert, offene Punkte abgearbeitet, das Quellensystem
recherchiert — und dabei mehr echte Fehler gefunden als geplante Arbeit erledigt.

**Branches: fünf → zwei.** `main` (nur Skills, kein `gui/`) und `gui-cockpit` (die GUI). Der
Thesis-Testlauf liegt als Tag `archiv/thesis-xai-lauf`; `fix/hook-pfad-zaun` und
`claude/agentic-academic-writer-…` sind entfallen (beide vollständig enthalten, vor dem Löschen
geprüft). Details in Abschnitt 10.

**Sechs echte Fehler — keiner davon von Tests gefunden:**

1. **Seitenzahlen gingen verloren.** Der Sidecar trug nur auf dem `pdftotext`-Pfad Seitengrenzen; der
   PyMuPDF-Pfad fügte die Seiten mit `\n` zusammen und verlor sie ersatzlos. Welcher Pfad greift,
   hängt allein an der PATH des aufrufenden Prozesses — beim GUI-Start über `Cockpit-starten.bat`
   griff ausgerechnet der kaputte. Da der `exzerpt-agent` ohne poppler NUR den Sidecar liest, konnte
   er dort keine Seitenzahl ermitteln, während das Zitations-Gesetz eine verlangt. Beide Pfade
   schreiben jetzt `[[ Seite N ]]`, 30/30 nachgemessen.
2. **Korrekturformular zu streng.** Die Begründungspflicht hing am *Wert* des Status statt an seinem
   *Wechsel* — an einer bereits zitierfähigen Quelle ließ sich kein Tippfehler mehr beheben. Im
   echten Browser gefunden, kein Test deckte es ab.
3. **Kostenübersicht unsichtbar.** Vom Nutzer gemeldet. `renderKosten()` lief nur im Token-Handler,
   also war der Knopf vor dem ersten Lauf (und nach jedem Reload) textlos und damit 13 × 6 px groß.
   Im Zugänglichkeitsbaum sah er korrekt aus — eine Prüfung allein über den a11y-Baum hätte ihn nie
   gefunden.
4. **`stream.mjs` war für Git binär.** Ein rohes NUL-Byte im Quelltext (Trennzeichen beim Hashen der
   Edit-Signatur) ließ Git die Datei als Binärdatei behandeln: keine Diffs, keine Code-Review — bei
   der Datei, die den Loop-Wächter füttert. Durch die Escape-Sequenz ersetzt.
5. **`search-log.md` wurde ignoriert.** Im XAI-Lauf wurden 16 Quellen beschafft und das Protokoll
   blieb komplett leer. Die Datei existierte, nur forderte sie niemand ein.
6. **`modelUsage` wurde weggeworfen.** Das SDK liefert die Kosten längst nach Modell aufgeschlüsselt;
   `stream.mjs` las nur die Gesamtsumme.

**Gebaut:** Register-Korrektur für Quellen (serverseitiger Schreibweg mit eigener Invariantenprüfung,
weil er den Hook bewusst umgeht) · Build-Gate-Regeln 7+8 (seitengenaue Belegprüfung, Prüfsummen-
Abgleich) · Sidecar-Prüfsummen gegen stille Veralterung · Suchprotokoll-Hinweis · Typo-Skala (18
Größen → 6 Tokens) · Modell fest auf `claude-opus-4-8` (per `GUI_MODEL` übersteuerbar) · Kosten pro
Modell im Popover.

**Verifikation, die über Tests hinausging:** Hook-Regeln 2 und 3 mit einem echten `schreibagent`-
Subagenten geprüft (beide blockiert — damit ist die als „empirisch zu verifizieren" markierte Annahme
in `CLAUDE.md` §3 geschlossen) · Seitencheck an einem echten 30-Seiten-Paper gegen beide Nachbarseiten
geprüft (Off-by-one ausgeschlossen) · PDF-Austausch unter gleichem Dateinamen live nachgestellt ·
Modell-Aufschlüsselung gegen die Gesamtsumme gegengerechnet.

**Recherche zum Quellensystem** (sechs parallele Subagenten, Ergebnis in
`gui/RECHERCHE-QUELLENSYSTEM.md`): kein Werkzeugwechsel nötig, aber vier ausdrückliche
Nicht-Empfehlungen festgehalten, damit sie nicht erneut erwogen werden.

Suite jetzt bei **341 GUI-Tests** grün, dazu 18 Gate-, 36 Sidecar- und 26 Hook-Tests.

**Update (2026-07-24, Behebungsdurchgang zum echten Durchlauf — Branch `fix/befunde-echter-lauf`,
Details je Befund in `gui/BEFUNDE-echter-lauf.md`):** 16 Befunde des echten Nachspiel-Durchlaufs behoben
plus ein dabei neu gefundener Defekt. Suite von 347 auf **429 GUI-Tests** gewachsen, alle grün, kein
Regress. Vier parallele Teammates mit disjunktem Datei-Eigentum (Renderer, Oberfläche, Motor+Register,
Upload-Server); jedes durfte einen Befund begründet anders lösen oder verwerfen.

Die zwei inhaltlich schwersten Punkte:
1. **Das Wahrheits-Register kann keine Zeile mehr still verlieren (T-2).** Der Agenten-Schreibweg
   (`/scan-quellen`, `/pruefe-quellen`) schreibt roh per LLM-Edit am `serialisiereCsv`-Apparat vorbei;
   die Verlust-Mechanik wurde **reproduziert** (ein unterminiertes Anführungszeichen in einer
   kommareichen Notiz zieht die Folgezeile ins Notizfeld — die Datei bleibt lesbar, eine Quelle ist weg;
   der Schutz in `projekt.mjs` greift nur bei einem Quote *mitten* im Feld). Gebaut: Schnappschuss des
   Registers beim Laufstart, Vergleich nach dem **sauberen** Lauf-Ende, laute Meldung im Cockpit.
   Verworfen wurde der im Katalog vorgeschlagene PDF↔Zeile-Guard (hätte nach jedem Lauf jede frisch
   hochgeladene PDF gemeldet). **Grundgesetz 3 gewahrt:** es wird nichts zurückgeschrieben und der
   Vorher-Stand nur *zitiert* — ein Beleg über einen Dateizustand, keine Aussage über eine Quelle.
   Bewusst **kein** „Zeile wiederherstellen"-Knopf.
2. **Die Token-Übersicht geht wieder auf (T-1).** Fehlgeschlagene Läufe trugen Tokens bei, aber ohne
   Modell/Kosten. Gelöst an der Quelle über einen Restposten `__ohne_zuordnung__` („ohne
   Modell-Zuordnung"): Differenz zweier gemessener Zahlen, ausdrücklich nicht auf die bekannten Modelle
   verteilt. Ein Bestandstest wurde dafür bewusst umgeschrieben statt ergänzt.

Neu gefunden und behoben: `engine.mjs::starte()` rief ein nicht existierendes `weiterPruefer()` — heute
unerreichbar, aber ein kaputtes Sicherheitsnetz (der Kommentar beschrieb es als Fallback nach
Serverneustart). Ebenfalls neu: die eigentliche zweite Ursache hinter der stehengebliebenen Fehlerbox
(V-5) — sie hing als Deko-HTML im Verlauf und wurde beim „Schließen" nie aus dem DOM entfernt.

Nicht angefasst (bewusst außerhalb des Auftrags): G-1, Q-2, Q-3, Q-4, R-1, V-6, F-4, F-7, E-3.
**Noch offen an diesem Durchgang:** keine Live-Verifikation im echten Browser — abgesichert ist alles
über Regressionstests, die Oberflächenänderungen sind noch nicht am laufenden Cockpit angesehen worden.

---

## 3. Architektur (wie es funktioniert)

```
Browser (web/)  ──HTTP/WebSocket──>  Node-Server (server/)  ──Agent SDK──>  Claude Code + .claude/
   Cockpit                              Motor + Zustand                        (unverändert)
```

- **Motor:** `@anthropic-ai/claude-agent-sdk@0.3.212` spawnt die gebündelte CLI als Kindprozess.
  Jeder Prompt = eine `query()` bis zum `result` (Ein-Turn-pro-Query); Folge-Turns hängen per
  `options.resume` an dieselbe `session_id` an. `settingSources: ['project']` (Pflicht!),
  `permissionMode: 'bypassPermissions'` + `allowDangerouslySkipPermissions: true`.
- **Zustand:** Der Server liest `projekt/` vom Dateisystem und **zählt statt zu glauben** — Quellen,
  Kapitel, Belege werden am Dateisystem verifiziert; `status.md` wird nur für das genutzt, was nirgends
  sonst steht (Phase, „nächster Schritt"). Diskrepanzen werden als Banner gezeigt, nicht stillschweigend
  übernommen.
- **Tore als Fakten:** Der Server hält an, wenn ein `torPruefer` am Dateisystem einen Meilenstein
  feststellt — nicht im Vertrauen darauf, dass das Modell anhält. Freigabe wird persistiert
  (`run.freigegebeneTore`), erst danach geht der Fortsetzungs-Prompt raus.

### Dateien (server/)
| Datei | Zweck |
|-------|-------|
| `config.mjs` | Pfade, SDK-Optionen. `AGENTIC_WRITER_REPO` lenkt das bearbeitete Repo um (für Tests/mehrere Arbeiten), `GUI_STATE_DIR` den Betriebszustand, **`GUI_MODEL`** das Modell (Standard `claude-opus-4-8` — fest gesetzt, damit ein Lauf reproduzierbar ist und nicht von der aufrufenden Sitzung abhängt), `GUI_EXTRA_ORIGIN` eine zusätzliche erlaubte Herkunft (opt-in, Standard leer). |
| `register-schreiben.mjs` | Der **menschliche** Schreibweg ins Quellen-Register (umgeht den `guard-writes.py`-Hook bewusst und setzt die Invarianten darum selbst durch). |
| `index.mjs` | HTTP/WS-Server, API-Routen, Upload (Whitelist), statische Auslieferung. |
| `engine.mjs` | SDK-Motor, Tor-Zustandsmaschine, Ein-Turn-pro-Query mit resume, Verlaufs-Puffer. |
| `tor-pruefer.mjs` | Tor-Erkennung als **reine Funktion des Lauf-Zustands** (rekonstruierbar nach Neustart). |
| `aktionen.mjs` | Die Aktionen hinter den Knöpfen (starten Läufe mit passendem Tor-Prüfer). |
| `runs.mjs` | Lauf-Registratur (session_id, Zustand, freigegebeneTore) — persistiert in `gui/state/runs.json`. |
| `projekt.mjs` | Zustandslesung: CSV-Parser, status.md tolerant, Kapitel/Claims/Quellen, Argumentationsplan, Kapitel-Ansicht. |
| `stream.mjs` | SDK-Message-Stream → wenige Cockpit-Ereignisse. |
| `lock.mjs` | Orchestrator-Sperre (PID-Lockfile, stale-Erkennung) gegen zwei gleichzeitige Schreiber. |

### Dateien (web/)
| Datei | Zweck |
|-------|-------|
| `index.html` | Drei-Spalten-Cockpit (Fortschritt / Bühne / Quellen) + Overlays. |
| `app.js` | Client-Logik: WS, Zustand rendern, Aktionen, Live-Verlauf, Tor-Freigabe, Leseansicht, TOR-3-Aufschlüsselung. |
| `app.css` | Stil, hell/dunkel, Farbsemantik (rot nur destruktiv). |
| `render-markdown.mjs` | Sicherer Markdown→HTML-Renderer für die Kapitel-Leseansicht (XSS-fest, Beleg-Badges). |

### Start
- Für Laien: Doppelklick `gui/Cockpit-starten.bat` (prüft Node, installiert beim ersten Mal, öffnet Browser).
- Für Entwickler: `cd gui && npm start` → http://localhost:4173
- Gegen eine Wegwerf-Kopie testen: `AGENTIC_WRITER_REPO=<pfad> PORT=4173 node server/index.mjs`

---

## 4. Was getestet ist — und was nicht

**Bewiesen (empirisch, teils adversarial verifiziert):**
- Agent-SDK fährt das bestehende `.claude/` unverändert; Abo-Login trägt (`apiKeySource: 'oauth'`,
  siehe Abschnitt 8 — nicht auf `'none'` verlassen).
- Der Schutz-Hook `guard-writes.py` feuert unter dem SDK (bekommt `agent_id`/`agent_type`), blockt
  auch unter `bypassPermissions`. Die `tools:`-Allowlist greift davor.
- Session überlebt **harten Prozess-Kill** mitten im Tool-Call → resume funktioniert.
- Forschungsfrage-Lauf (TOR 1) end-to-end durch die GUI: hält an TOR 1, Freigabe per resume, Agent
  hält die Frage fest.
- Tor-Zustandsmaschine (Fake-SDK): Halt am Tor, Freigabe, Ablehnung hält erneut an, TOR 3→4,
  Neustart-Wiederaufnahme, Abbruch. (39 Tests grün.)
- Upload-Whitelist, Pfad-Zäune, MIME, alle API-Routen (HTTP-Durchtest).
- Ganze Seite lädt und rendert Inhalt (Browser-Simulation mit linkedom).
- **Sicherheitshärtung regressionsgetestet** in `gui/server/index.test.mjs`: Loopback-Bind,
  CSRF/Origin-Allowlist inkl. DNS-Rebinding-Simulation, fail-closed ohne Origin, Content-Type-Pflicht,
  WS-Herkunftsprüfung, kein CORS, Anti-Clickjacking-Header, Upload-Limit ohne stumme Teildatei,
  reservierte Kern-Dateien.
- **Sieben Nebenläufigkeits-/Korrektheitsfunde** in `engine.mjs`/`projekt.mjs` behoben und
  regressionsgetestet: Doppelklick-/Race-Schutz an Toren und bei `nachricht()`, Abbrechen während
  Turn-Nachbearbeitung, TOR 3→4 endet nicht mehr still auf FERTIG, CSV-Parser, Gesamturteil-Verankerung
  inkl. mehrzeilig, padding-tolerante Argumentationsplan-Auflösung, Reconnect-seq idempotent inkl.
  Lauf-Wechsel.
- `npm test` deckt jetzt **server+web** ab, `linkedom` als devDependency in `package.json`/
  `package-lock.json` verankert (Clean-Room `node:20 npm ci` verifiziert); der laufende Server wurde per
  HTTP gegen die Härtungstests verifiziert (MIME korrekt, fremder Host/Origin → 403).

**Seither zusätzlich bewiesen (2026-07-20):**
- ✅ **Echter `/kapitel`/`/ueberarbeiten`-Lauf** durch die GUI, zweifach: der ursprüngliche Thesis-Testlauf
  (TOR 3 → Kapitel schreiben → Reviews) und danach ein echter `/ueberarbeiten`-Lauf nach dem B-1-Fix
  (konvergierte sauber bis TOR 4). Die Plandatei-/Review-Format-Annahmen waren korrekt.
- ✅ **Paralleler Subagent-Fanout im Stream** (Task-Ereignisse mit `subagent_type`) — allerdings dabei
  auch ein echter Bug gefunden: der erste Wächter-Entwurf (B-1-Fix) brach 16 parallele
  `quellen-scanner`-Aufrufe und 24 sequentielle `claim-register.csv`-Edits fälschlich als Endlosschleife
  ab (Signatur war nicht inhaltsbewusst). Behoben (`stream.mjs`/`engine.mjs`, content-Hash-Signatur) und
  regressionsgetestet.
- ✅ **Token-Deckel des Wächters entschärft (Q-5, 2026-07-24).** Der erste B-1-Fix machte nur das
  *Wiederholungs*-Signal inhaltsbewusst; das *Token*-Signal blieb ein latenter Fehlalarm und killte im
  echten Lauf `/scan-quellen` mit 10 großen PDFs (kumulierte `cache_read`-Token rissen den 4-Mio.-Deckel,
  obwohl billig und ohne Oszillation). Zwei kombinierte Maßnahmen: (1) Cache-Lese-Token aus dem
  Wächter-Budget herausgenommen — der Wächter zählt nur noch reale Arbeit (`inputUncached + output`),
  die Kosten-/Token-**Anzeige** bleibt cache-inklusiv unverändert; (2) Budget **pro Subagent**
  (`parent_tool_use_id`) statt global pro Turn. Deckel unverändert bei 4,0 Mio. Regressionsgetestet
  (`engine.test.mjs`/`stream.test.mjs`). Details: `gui/BEFUNDE-echter-lauf.md` Q-5.

**Seither zusätzlich bewiesen (2026-07-20, zwei Politur-Runden):**
- ✅ **Visuelle Prüfung im echten Browser** — war lange die einzige offene „harte" Lücke (s. u.,
  historisch), ist es nicht mehr. Nicht über die Claude-Chrome-Erweiterung (weiterhin nicht
  verbunden), sondern über echtes Playwright-Chromium: Live-Server **und** eine eigens präparierte
  Wegwerf-Projekt-Kopie (Playwright läuft dagegen, nie gegen echte Nutzerdaten) durchgesehen, hell
  **und** dunkel, mehrere Bildschirmbreiten, mehrere Zustände (TOR-3-Entscheidung, blockiertes
  Kapitel, abgebrochener Lauf). So wurden 7 UI-Befunde plus die Einrichtung-Symmetrie/Gedankenstrich-
  Runde überhaupt erst sichtbar — reine DOM-Render-Tests hätten keinen davon gefunden.

**NICHT getestet (verbleibende Risiken):**
- Abo-Kapazität: reicht das 5-Stunden-Limit für einen vollen Mehrkapitel-Lauf (alle 7 Kapitel am Stück)?
- Ein zweiter, echter `/kapitel`-Lauf (nicht nur `/ueberarbeiten`) NACH dem B-1-Fix — verifiziert wurde
  bislang nur der `/ueberarbeiten`-Pfad live; `/kapitel` durchläuft dieselbe `_laufeTurn`-Maschine, ist
  aber noch nicht eigens live nachgefahren.

---

## 5. Die vier ursprünglichen Schwachpunkte — gelöst

1. **`/kapitel` nicht wiederaufnehmbar** → Ein-Turn-pro-Query mit resume; Session überlebt sogar Kill.
2. **Tore sind Zusagen statt Fakten** → Server-Zustandsmaschine; Freigabe persistiert, erst dann weiter.
3. **Kein Schutz gegen zwei Orchestratoren** → Lockfile mit PID + stale-Erkennung; Busy-Check stützt
   sich zusätzlich auf die persistierte Wahrheit.
4. **`status.md` kann lügen** → Server zählt am Dateisystem, zeigt Diskrepanzen als Banner.

Zusätzlich gefunden & behoben: ein **echtes Fail-open im Hook** (Schreibzugriff außerhalb des
Projektverzeichnisses ging durch) → Pfad-Zaun (Regel 0), damals auf eigenem Branch
`fix/hook-pfad-zaun` — dieser Branch ist seit der Konsolidierung am 2026-07-21 entfallen, der Fix
steckt in `gui-cockpit` (siehe Abschnitt 10).

Zusätzlich in dieser Runde behoben: sieben Nebenläufigkeits-/Korrektheitsfunde im Motor (siehe
Abschnitt 4) sowie vollständige Sicherheitshärtung des lokalen Servers für den `bypassPermissions`-Betrieb.

---

## 6. Nächste Schritte (priorisiert)

1. **Nutzer-Wunsch für die nächste Sitzung: einen echten Durchlauf anhand eines realen Beispiels
   durchspielen.** Kompletter Weg durch die GUI mit einem konkreten Thema (Forschungsfrage →
   Gliederung → Quellen hochladen/sichten/prüfen → mind. ein Kapitel bis TOR 4) — deckt zugleich den
   noch offenen Punkt „echter `/kapitel`-Lauf (nicht nur `/ueberarbeiten`) nach dem B-1-Fix" ab (s.
   Abschnitt 4) und zeigt die Politur-Fixes dieser Sitzung im echten Gebrauch statt nur an
   Kunstzuständen. Das echte Projekt (`projekt/`) steht aktuell auf frischer `SETUP`-Phase, 0 Quellen.
   **Entschieden (2026-07-21): neues Beispielthema, komplett von vorn** — also inklusive `/vorgaben`,
   `/stilprofil`, Leitfaden-Upload und CSL-Auswahl, die im XAI-Lauf nur Platzhalter waren. Der alte
   Lauf liegt zum Nachschlagen im Tag `archiv/thesis-xai-lauf`.
2. ~~**Register-Korrektur nach dem Kombi-Prinzip des Nutzers**~~ — **für Quellen erledigt
   (2026-07-21).** `register-schreiben.mjs` + `POST /api/quelle-korrigieren` + Overlay in der
   Quellen-Karte. Der Server schreibt die Registerzeile direkt (kein Lauf, keine Tokens) und setzt
   die Invarianten selbst durch, weil dieser Weg den `guard-writes.py`-Hook bewusst umgeht:
   Spalten-Allowlist, `geprueft_von` nur vom System, `CITABLE`/`VERWORFEN` nur mit Begründung
   (→ Notiz + `decisions.md`), Schlüsselwechsel gesperrt solange etwas darauf verweist, kein
   Schreiben während ein Lauf arbeitet oder am Tor wartet.
   **Offen geblieben (Nutzer-Entscheidung):** Claims verwalten/streichen. Bewusst zurückgestellt —
   ein gestrichener Claim, dessen Anker `<!-- claim: KNN-Cxx -->` im Kapitel stehen bleibt, bricht
   `validate-citations.py`; die saubere Variante wäre „entwerten statt löschen" (Claim auf `OFFEN`/
   `UNCERTAIN` zurückstufen, Anker bleibt gültig).
3. **Modellverteilung über die Agenten festlegen** — Vorarbeit steht seit 2026-07-21: das Modell ist
   fest (`claude-opus-4-8`, per `GUI_MODEL` übersteuerbar) und die Kosten sind **pro Modell** im
   Popover sichtbar. Die Zuweisung selbst wurde **bewusst auf nach den ersten echten Lauf verschoben**
   (Nutzer-Entscheidung), damit sie auf gemessenen Zahlen beruht statt auf Schätzung. Vorgeschlagene
   Richtung: `quellen-scanner` (läuft 16× parallel, macht nur grobe Kartierung), `rechercheplaner`,
   `stil-agent`, `authentizitaet` und `roter-faden` auf Sonnet; alles Beleg- und Textkritische
   (`quellenpruefer`, `exzerpt-agent`, `zitations-pruefer`, `argumentation`, `schreibagent`,
   `kritischer-gutachter`, `final-qa`) bleibt auf Opus. Gesetzt wird das über `model:` im Frontmatter
   der jeweiligen Agentendatei (heute überall `inherit`). **Ausdrücklich nicht empfohlen:** Haiku für
   den Scanner — er entscheidet mit, welche Quelle weiterverfolgt wird, und ist derselbe Agententyp,
   der im Testlauf bei unlesbaren PDFs aus dem Modellgedächtnis „gescannt" hat.
4. **Live-Ansicht-Ebene** entscheiden (Nutzer schaut sie sich erst an): technische Werkzeug-Ebene
   lassen oder in Klartext übersetzen („prüft gerade deine Quellen…").
5. **`/neue-arbeit` anbinden** — hängt an der Multi-Projekt-Entscheidung (unten).
6. ~~**Optional, noch nicht angefasst:** Schriftgrößen-Skala vereinheitlichen~~ — **erledigt
   (2026-07-21).** Es waren tatsächlich 18 verschiedene Größen in 68 Deklarationen (0.7rem–1.4rem),
   nicht ~10. Jetzt sechs Stufen als Tokens in `:root` (`--fs-xs` … `--fs-xxl`), bei 16px Wurzel alle
   ganzzahlig in Pixeln: 12/13/14/16/18/22. **Regel für neuen Code:** `font-size` immer über diese
   Tokens, nie als roher rem-Wert.
7. ~~Aus dem laufenden realen Testlauf (2026-07-20), noch offen — Nutzer bewusst auf „später"
   verschoben~~ — **erledigt, siehe Abschnitt 2, „Update (2026-07-20, die 8 zurückgestellten
   Testlauf-Befunde behoben)".** Die Detailbeschreibungen der einzelnen 8 Befunde (Leitfaden-Upload,
   fehlendes Klick-Feedback, fehlender Lauf-Indikator, fehlende Dokumenten-Ansicht, Endscreen-Flash,
   unsichtbare OFFEN-Markierungen, erzwungenes Stilprofil, fehlender CSL-Schritt) stehen weiterhin in
   der Git-Historie dieser Datei, falls die Herleitung nochmal gebraucht wird. Offen bleibt aus dieser
   Liste nur: der Endscreen-Flash-Fix ist per Regressionstest abgesichert, aber noch nicht live im
   echten Browser nachgestellt (s. Abschnitt 2).
8. ~~Aus dem laufenden realen Testlauf (2026-07-20, zweite Sitzung), noch offen — Nutzer bewusst auf
   „später" verschoben~~ — **6 von 7 Punkten erledigt, siehe Abschnitt 2, „Update (2026-07-20, dritte
   Sitzung — die 7 zurückgestellten Punkte aus Abschnitt 6 + Rechercheplaner-Anbindung)".** Lauf-
   Status im Hauptwidget, Live-Verlauf-Rendering, Live-Verlauf-Persistenz, Markdown im Ansehen-
   Overlay, Token-Historie + Popover, CSL-Auswahl als Dropdown — plus zusätzlich, als eigener
   Nutzer-Befund während dieser Sitzung gemeldet: die Rechercheplaner-Anbindung (das Recherche-/
   Quellen-Thema war im Cockpit kaum sichtbar; `rechercheplaner` hatte weder Skill noch GUI-Aktion).
   Nur die Gliederungstiefe-Design-Frage blieb bewusst offen (Nutzer: „diesmal auslassen") — siehe
   Punkt 8.
9. **Gliederungstiefe (1.1, 1.1.1) ist im System nirgends als eigenes Konzept modelliert** —
     recherchiert, siehe Begruendung unten. `gliederung.md`s "Kapitelstruktur"-Tabelle kennt nur eine
     flache `Nr.` (1, 2, …, n), ebenso `chapters/NN-titel.md` und der `claim_id`-Präfix `KNN` im
     Claim-Evidence-Plan (`argumentation`-Agent). Alles unterhalb eines Kapitels (Unterkapitel wie
     2.1/2.3.2, `##`/`###`-Überschriften) ist vollstaendig der freien Textstrukturierung des
     `schreibagent` ueberlassen — kein Agent/Skill/Template adressiert das. Die Argumentationslinie im
     Template erlaubt zwar `\d+\.\d+`-Nummern, `readGliederung()` in `gui/server/projekt.mjs` filtert
     sie dort aber bewusst als "zu fein für den Überblick" heraus (Kommentar im Code). Würde jemand
     eine `2.1`-Zeile in die "Kapitelstruktur"-Tabelle selbst schreiben, parst `leseKapitelstrukturArbeitstitel()`
     nur die führende Ziffer (`Number(/^\d+/.exec(...))`) — das würde still mit der Kapitel-2-Zeile
     kollidieren (`titelKurz` wird überschrieben), kein Fehler, aber falsches Ergebnis. Offene Frage
     fuer spaeter: braucht es eine dokumentierte/erzwungene Unterkapitel-Ebene, oder reicht "bewusst
     nicht modelliert, schreibagent entscheidet frei" als Design — und falls Ersteres, muss die
     GUI-Tabellen-Parsing-Kollision zuerst behoben werden. **Erneut auf Nutzer-Wunsch ausgelassen**
     (dritte UND vierte Sitzung, 2026-07-20) — diesmal mit einer konkreten UI-Idee des Nutzers fuer
     spaeter: Unterkapitel im Cockpit einklappbar zeigen (aus den bereits geschriebenen `##`/`###`-
     Ueberschriften der Kapiteldateien gelesen, kein neues Agenten-/Template-Konzept noetig) und am
     Oberkapitel anzeigen, wie viele Unterkapitel "fertig" sind — Fertigkeitsstatus pro Unterkapitel
     gibt es serverseitig aber noch nirgends, muesste zuerst definiert werden (was heisst "ein
     Unterkapitel ist fertig"? Es gibt keine Claim-/Review-Granularitaet unterhalb des Kapitels).

     **ERLEDIGT (2026-07-20, fünfte Sitzung):** entschieden und gebaut. „fertig" = „hat Text unter
     der Überschrift" (Variante B, bewusst als „mit Text" beschriftet statt „fertig", um die fehlende
     TOR-4-Granularität nicht zu überzeichnen), Unterkapitel aus den `##`/`###`-Überschriften gelesen
     (kein neues Konzept), Tabellen-Parsing-Kollision per Guard abgesichert, adversariell nachgeprüft
     und end-to-end im Browser verifiziert. Details siehe Abschnitt 2, „Update (2026-07-20, fünfte
     Sitzung …)".

     **NACHTRAG (2026-07-25) — die „offene Frage für später" ist beantwortet (Befund G-1, Mittelweg C):**
     Die fünfte Sitzung baute die reine **Anzeige**; die eigentliche Design-Frage („braucht es eine
     dokumentierte Unterkapitel-Ebene?") wurde am 2026-07-25 mit **Weg C** entschieden: Unterkapitel
     sind jetzt eine **Schreib-/Tracking-Granularität** (nicht nur Anzeige), das Kapitel bleibt aber
     Freigabe-/Claim-Einheit. Neu: Spalte `unterkapitel` im `claim-register.csv` (Namespace bleibt
     `KNN-Cxx`), `schreibagent`-Unterkapitel-Modus + `/kapitel NN 2.1`, und im Cockpit pro
     Unterkapitel-Zeile ein „Schreiben"/„Überarbeiten"-Knopf. Damit ist die frühere Einschränkung „es
     gibt keine Claim-/Review-Granularität unterhalb des Kapitels" bewusst **so belassen** (kein eigenes
     TOR pro Unterkapitel) — aber das *Schreiben* ist jetzt unterkapitelweise möglich. Siehe
     `BEFUNDE-echter-lauf.md` → G-1 und `decisions.md` (2026-07-25).

**Zurückgestellt (Nutzer-Entscheidung nötig):**
- **Mehrere Arbeiten parallel** — Konzept steht: getrennte Repo-Klone, die die GUI verwaltet (NICHT
  mehrere Ordner in einem Repo!). `/neue-arbeit` würde vom destruktiven Reset zum harmlosen „Projekt
  anlegen". `config.mjs` hat den Umschalt-Hebel (`AGENTIC_WRITER_REPO`) schon.
- **Abbildungen/Tabellen/Anhang/Verzeichnisse** — für die aktuelle Arbeit unkritisch (reiner
  Fließtext). Konzept liegt vor, falls später gebraucht.

---

## 7. Entscheidungen des Nutzers (festgehalten)

- Ansatz: **lokale Web-App** (nicht Desktop/Electron), für **ein paar Leute im eigenen Umfeld**.
- An den Toren: **Formulare mit Chat-Ausweg** (nicht reine Formulare, nicht nur Chat).
- `status.md` + `status.json`-Idee: separater zweiter Branch — **noch nicht umgesetzt** (die GUI liest
  `status.md` tolerant und gleicht am Dateisystem ab; ein `status.json` wurde bewusst nicht gebaut).
- **TOR 3 strukturiert aufschlüsseln: ja** (umgesetzt).
- **Register-Korrektur: Kombi** aus Chat (primär) + strukturierter Bedienung (Netz) — **für Quellen
  umgesetzt (2026-07-21)**; für Claims bewusst offen gelassen (Anker-Problem, siehe Abschnitt 6).
- **Arbeit ist reiner Fließtext** — Abbildungen/Anhang unkritisch.
- **Echten `/kapitel`-Lauf verifizieren: ja** — offen.
- Live-Ansicht-Ebene: **nach eigenem Ansehen entscheiden** — offen.
- **Keine Gedankenstriche („—") im sichtbaren UI-Text** — Nutzer-Vorgabe, umgesetzt; in der vierten
  Sitzung auf agentengenerierte Dokumentinhalte (Kapiteltext, Live-Verlauf) ausgeweitet, s. Abschnitt 2.
- **Listen-/Widget-Zeilen (Einrichtung, Kapitel) brauchen konsistente Breite/Symmetrie** —
  Nutzer-Feedback, für Einrichtung + Kapitel-Knöpfe umgesetzt; gilt als Leitlinie für künftige
  ähnliche Widgets.
- **Nächste Sitzung: echten Durchlauf anhand eines realen Beispiels durchspielen** — offen.
- **Live-Verlauf-Zeilen: leichtgewichtig gerendert statt eigener HUD-Bau** — Nutzer-Entscheidung
  (2026-07-20, dritte Sitzung): `escapeHtml`/`inline` aus `render-markdown.mjs` wiederverwenden statt
  eine eigene HUD-Darstellung zu bauen, umgesetzt.
- **Token-Statistik: echte sitzungsübergreifende Historie statt nur aktueller Sitzung** —
  Nutzer-Entscheidung (2026-07-20, dritte Sitzung), umgesetzt (`token-historie.mjs`, ein Eintrag pro
  abgeschlossenem Lauf).
- **Gliederungstiefe (1.1, 1.1.1): Variante B („fertig = hat Text") + Tabellen-Guard, als reine
  Anzeige umgesetzt** — Nutzer-Entscheidung (2026-07-20, fünfte Sitzung), gebaut, adversariell
  nachgeprüft und im Browser verifiziert. Löst die zuvor (dritte/vierte Sitzung) ausgelassene
  Design-Frage ab; siehe Abschnitt 6, Punkt 8 und Abschnitt 2.
- **Automatische Quellen-Vorschläge: nur OpenAlex, kein SerpApi** — Nutzer-Entscheidung
  (2026-07-20, vierte Sitzung): SerpApi (Google-Scholar-Ergebnisse über einen kostenpflichtigen
  Drittanbieter) wurde nach Recherche und Kosten-/Aufwandsabwägung vorerst nicht integriert; OpenAlex
  (kostenlos, kein Key) umgesetzt.
- **CSL-Automatik nach `/vorgaben`: ja, mit manuellem Override** — Nutzer-Entscheidung
  (2026-07-20, vierte Sitzung), umgesetzt (überschreibt nie eine bereits vorhandene `stil.csl`).

---

## 8. Wichtige Fakten, die nicht neu hergeleitet werden müssen

- **Kein API-Key nötig** — der Abo-Login der `claude`-CLI trägt; jeder Nutzer loggt sich einmal ein.
  Die `system/init`-Message meldet dafür `apiKeySource: 'oauth'` (in 0.3.212 verifiziert) — **nicht**
  auf das Literal `'none'` verlassen, falls das in anderen SDK-Versionen abweicht.
- **`settingSources: ['project']` ist Pflicht** — sonst laden private `~/.claude`-Plugins mit und
  injizieren Fremdanweisungen.
- **Kosten:** jeder `query()`-Start baut ~34k Kontext-Tokens neu auf (~0,34 USD Gegenwert für ein
  „PONG"). Design auf **wenige lange Sessions**, nicht viele kurze Calls.
- **Zwei Deny-Kanäle im Stream, beide werden ausgewertet:**
  1. **Hook-Denies** (PreToolUse, z. B. `guard-writes.py`) erscheinen als `tool_result` mit
     `is_error: true`, **nicht** in `result.permission_denials`.
  2. **Nicht-Hook-Denies** (deny-Regel, `dontAsk`, Classifier) kommen als eigene Message
     `system`/`subtype: 'permission_denied'` (kein `tool_result`) — `stream.mjs` wertet auch diese aus.
  Verstoß-Monitoring muss beide Kanäle abdecken, keiner ersetzt den anderen.
- **Betriebs-Hinweis:** kein `ANTHROPIC_API_KEY` in der Umgebung setzen — er überschattet den
  Abo-OAuth-Login und die Nutzung würde dann über die kostenpflichtige API statt über das
  Abo-Guthaben laufen. Abo-SDK-Nutzung zehrt vom monatlichen Guthaben; `SDKRateLimit`-Ereignisse im
  Stream im Blick behalten (Kapazitätsgrenze).
- **Skill-Discovery** nur über `slash_commands` in der init-Message, nie über `skills[]` (`kapitel`
  fehlt dort reproduzierbar).

---

## 9. Marktvergleich (Recherche-Fazit)

Jeder einzelne Baustein existiert irgendwo, die **Kombination in keinem der 42 gefundenen Systeme**:
vier blockierende Tore + technisch erzwungener Ein-Schreibagent + anker-basiertes Zwei-Stufen-Register
mit Rückstufung + physische PDF-Pflicht + Laien-Web-GUI. Anthropic listet „Laien-Web-GUI über das
Agent-SDK mit Freigabe-Gates" selbst als offene Nachfrage (Issue #24608). Nächste Verwandte (alle CLI,
nicht für Laien): `academic-research-skills`, `ccam80/thesis-writer`, `AlessandroCaforio/Academic-Writing`.

**Lernpunkte zum Übernehmen (später):**
- Automatische Grounding-Prüfung als zweite Linie vor TOR 4 (z. B. MiniCheck-Stil): jeden Claim
  maschinell gegen die PDF-Stelle prüfen, Mensch prüft nur Geflaggtes.
- `/ki-erklaerung`-Skill: aus `decisions.md` + Agent-Logs die von deutschen Hochschulen geforderte
  KI-Anhang-Tabelle erzeugen — billig, echtes Alleinstellungsmerkmal.
- Claim-Anker um das wörtliche Originalzitat ergänzen (Quote + Seite) — schnellere TOR-4-Prüfung.
- Metadaten-Existenzcheck gegen Crossref/OpenAlex fängt Tippfehler-Zitate.

**Bestätigt richtig entschieden:** nie aus Datenbank-Metadaten zitieren (Jenni AI: 22–25 %
halluzinierte Zitate trotz „reliable sources"); harte Gates statt beratender Prüfung; prozessbegleitend
statt Final-Check; kein CLI für Laien.

---

## 10. Branch-Lage

**Konsolidiert am 2026-07-21 auf bewusst genau zwei Branches** (Nutzer-Entscheidung):

- `main` — **nur das Skill-/Agenten-System**, bewusst **ohne** `gui/`-Ordner. Wer die Maschine ohne
  Cockpit will, klont `main`.
- `gui-cockpit` — **die GUI, neuester Stand mit allen Fixes.** Hier wird gearbeitet. Enthält den
  Hook-Fix aus dem früheren `fix/hook-pfad-zaun`, alle B-1/B-2/B-3-Fixes, die adversariale
  Multi-Agent-Verifikation samt Folgefixes (Wächter-Signatur, `abbrechen()`-Race, Zombie-Lauf-Lücke,
  PDF-Sidecar-Robustheit, `GUI_EXTRA_ORIGIN`-Normalisierung) und `gui/TESTLAUF-BEFUNDE.md`.
  `projekt/` steht hier bewusst auf dem **leeren Vorlagen-Stand** — Thesis-Inhalte gehören nicht in
  den Feature-Branch.

**Archiviert als Tag, nicht als Branch:**

- `archiv/thesis-xai-lauf` — der reale End-to-End-Beweis (XAI-Testlauf 2026-07-19/20): kompletter
  GUI-Stand plus alle Thesis-Artefakte in `projekt/` (Kapitel 2, 16 CITABLE Quellen, Register,
  Reviews, `decisions.md`). Zugriff ohne Auschecken z. B. mit
  `git show archiv/thesis-xai-lauf:projekt/chapters/02-grundlagen.md`.

**Entfallen:** `test/thesis-xai-lauf` (→ Tag), `fix/hook-pfad-zaun` (vollständig in `gui-cockpit`),
`claude/agentic-academic-writer-6iq2m7` (vollständig in `main`).
