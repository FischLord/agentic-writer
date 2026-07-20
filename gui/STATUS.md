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
| `config.mjs` | Pfade, SDK-Optionen. `AGENTIC_WRITER_REPO` lenkt das bearbeitete Repo um (für Tests/mehrere Arbeiten), `GUI_STATE_DIR` den Betriebszustand. |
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
Projektverzeichnisses ging durch) → Pfad-Zaun (Regel 0), auf eigenem Branch `fix/hook-pfad-zaun`.

Zusätzlich in dieser Runde behoben: sieben Nebenläufigkeits-/Korrektheitsfunde im Motor (siehe
Abschnitt 4) sowie vollständige Sicherheitshärtung des lokalen Servers für den `bypassPermissions`-Betrieb.

---

## 6. Nächste Schritte (priorisiert)

1. **Nutzer-Wunsch für die nächste Sitzung: einen echten Durchlauf anhand eines realen Beispiels
   durchspielen.** Kompletter Weg durch die GUI mit einem konkreten Thema (Forschungsfrage →
   Gliederung → Quellen hochladen/sichten/prüfen → mind. ein Kapitel bis TOR 4) — deckt zugleich den
   noch offenen Punkt „echter `/kapitel`-Lauf (nicht nur `/ueberarbeiten`) nach dem B-1-Fix" ab (s.
   Abschnitt 4) und zeigt die Politur-Fixes dieser Sitzung im echten Gebrauch statt nur an
   Kunstzuständen. Das echte Projekt (`projekt/`) steht aktuell auf frischer `SETUP`-Phase, 0 Quellen
   — entweder darauf aufsetzen oder ein neues Beispielthema wählen, Nutzer entscheidet zu Sitzungsbeginn.
2. **Register-Korrektur nach dem Kombi-Prinzip des Nutzers**: Gespräch am Tor als Normalweg + eine
   **strukturierte Bedienung als Sicherheitsnetz**, wenn das Gespräch nicht greift (falsch erkannte
   Quelle korrigieren, Claim sichtbar verwalten/streichen).
3. **Live-Ansicht-Ebene** entscheiden (Nutzer schaut sie sich erst an): technische Werkzeug-Ebene
   lassen oder in Klartext übersetzen („prüft gerade deine Quellen…").
4. **`/neue-arbeit` anbinden** — hängt an der Multi-Projekt-Entscheidung (unten).
5. **Optional, noch nicht angefasst:** Schriftgrößen-Skala vereinheitlichen — die App nutzt aktuell
   ~10 knapp benachbarte Größen (0.72rem–0.95rem) ohne klare Stufen; im Design-Review aufgefallen,
   aber bewusst nicht selbst entschieden (kein konkretes Nutzer-Feedback dazu, anders als bei der
   Einrichtung-Symmetrie).
6. ~~Aus dem laufenden realen Testlauf (2026-07-20), noch offen — Nutzer bewusst auf „später"
   verschoben~~ — **erledigt, siehe Abschnitt 2, „Update (2026-07-20, die 8 zurückgestellten
   Testlauf-Befunde behoben)".** Die Detailbeschreibungen der einzelnen 8 Befunde (Leitfaden-Upload,
   fehlendes Klick-Feedback, fehlender Lauf-Indikator, fehlende Dokumenten-Ansicht, Endscreen-Flash,
   unsichtbare OFFEN-Markierungen, erzwungenes Stilprofil, fehlender CSL-Schritt) stehen weiterhin in
   der Git-Historie dieser Datei, falls die Herleitung nochmal gebraucht wird. Offen bleibt aus dieser
   Liste nur: der Endscreen-Flash-Fix ist per Regressionstest abgesichert, aber noch nicht live im
   echten Browser nachgestellt (s. Abschnitt 2).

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
- **Register-Korrektur: Kombi** aus Chat (primär) + strukturierter Bedienung (Netz) — offen.
- **Arbeit ist reiner Fließtext** — Abbildungen/Anhang unkritisch.
- **Echten `/kapitel`-Lauf verifizieren: ja** — offen.
- Live-Ansicht-Ebene: **nach eigenem Ansehen entscheiden** — offen.
- **Keine Gedankenstriche („—") im sichtbaren UI-Text** — Nutzer-Vorgabe, umgesetzt.
- **Listen-/Widget-Zeilen (Einrichtung, Kapitel) brauchen konsistente Breite/Symmetrie** —
  Nutzer-Feedback, für Einrichtung + Kapitel-Knöpfe umgesetzt; gilt als Leitlinie für künftige
  ähnliche Widgets.
- **Nächste Sitzung: echten Durchlauf anhand eines realen Beispiels durchspielen** — offen.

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

- `gui-cockpit` — die komplette GUI (enthält den Hook-Fix). **Hier liegt die Arbeit.** Diese
  Release-Runde (B-1/B-2/B-3-Fixes + die adversariale Multi-Agent-Verifikation samt Folgefixes:
  Wächter-Signatur, `abbrechen()`-Race, Zombie-Lauf-Lücke, PDF-Sidecar-Robustheit,
  `GUI_EXTRA_ORIGIN`-Normalisierung, Doku) wurde selektiv von `test/thesis-xai-lauf` hierher übernommen
  — die dortigen Thesis-Inhalte (`projekt/`-Artefakte, Kapitel-Reviews, `decisions.md`) bewusst NICHT,
  die gehören nicht in den Feature-Branch. Die einzige Ausnahme ist `gui/TESTLAUF-BEFUNDE.md`, das
  bewusst auf `test/thesis-xai-lauf` bleibt (es ist der Testlauf-Log, kein Cockpit-Dokument) — Details
  zum Live-Beweis dort nachlesen.
- `test/thesis-xai-lauf` — von `gui-cockpit` abgezweigt; **die Quelle dieser Runde** und zugleich der
  reale End-to-End-Beweis (echter Thesis-Testlauf, echte Live-Läufe gegen genau diesen Fixstand).
  Enthält zusätzlich die kompletten Thesis-Artefakte in `projekt/`.
- `fix/hook-pfad-zaun` — nur der Sicherheits-Bugfix am Hook, weiterhin **nicht** in `main` gemerged.
- `main` — unverändert, kein `gui/`-Ordner.
