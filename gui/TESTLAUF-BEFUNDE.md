# TESTLAUF-BEFUNDE — Session-Übergabe (2026-07-19/20)

> Übergabe für die nächste Sitzung. Zwei Stränge in einer Session: **(A) Release-Härtung der GUI**
> und **(B) echter End-to-End-Test des Schreibsystems** (eine Bachelorarbeit zu Explainable AI).
> Beides mit Multi-Agent-Orchestrierung als Koordinator gefahren.
>
> **Stand 2026-07-21 (Branch-Konsolidierung):** Dieses Dokument lag ursprünglich auf
> `test/thesis-xai-lauf`. Der Branch wurde nach `gui-cockpit` gemergt und als Tag
> **`archiv/thesis-xai-lauf`** archiviert; die Thesis-Artefakte (Kapitel 2, Register, Reviews,
> `decisions.md`) liegen dort — `git show archiv/thesis-xai-lauf:projekt/chapters/02-grundlagen.md`.
> **B-1, B-2 und B-3 sind inzwischen behoben** (siehe Notizen an den jeweiligen Befunden);
> das Dokument bleibt als Beleg des realen Testlaufs und für die noch offenen Punkte erhalten.

---

## 1. Kurzfassung / Stand

- **GUI ist releasefertig gehärtet** und committet auf `gui-cockpit` (`25df6b8`). 115 GUI-Tests + 26
  Hook-Tests grün, Clean-Room (node:20) grün, Live-Server verifiziert.
- **Der echte End-to-End-Test lief durch die App** (echter Browser → GUI-Engine → SDK-Agenten):
  TOR 1 → TOR 2 → 16 echte OA-Quellen (scan/prüfe → CITABLE) → **TOR 3 durch die GUI freigegeben** →
  Kapitel 2 **geschrieben und geprüft** (alle Reviews OK). **TOR 4 wurde nicht erreicht** — der
  headless Lauf geriet in eine Endlosschleife und wurde sauber abgebrochen (siehe Befund B-1).
- Der Thesis-Test liegt im **Tag `archiv/thesis-xai-lauf`** (enthält den vollen Release-Stand + die
  Projekt-Artefakte). *Ursprünglich der Branch `test/thesis-xai-lauf`; am 2026-07-21 nach
  `gui-cockpit` gemergt und als Tag archiviert, siehe Abschnitt 6.*

---

## 2. Release-Härtung (Strang A) — erledigt

Aus einem koordinierten Multi-Agent-Assessment + Fix-/Härtungswellen, alle Befunde verifiziert:

- **Motor-Korrektheit:** abort-Race, TOR-3→4-Gate-Skip (Fortsetzungs-Turn statt still FERTIG),
  „busy"-Hänger (try/catch/finally), Doppelklick-Riegel, Lock-Stale-Erkennung, serielle runs-Persistenz,
  Reconnect-seq idempotent (inkl. Lauf-Wechsel).
- **Sicherheit (bypassPermissions-Cockpit):** Loopback-Bind, Host+Origin-Allowlist auf **allen**
  /api- und /download-Routen, fail-closed CSRF, Content-Type-Pflicht, WS-Herkunftsprüfung, kein CORS,
  **Anti-Clickjacking-Header**, Upload-Härtung, reservierte Kern-Dateien, ANTHROPIC_API_KEY-Warnung.
- **Parser/Web:** CSV-Parser robust, Review-Urteil an „Gesamturteil"-Zeile verankert (inkl. mehrzeilig),
  padding-tolerante Plan-Auflösung, Markdown-Beleg-Platzhalter kollidiert nicht mehr mit Zahlen, a11y.
- **Reproduzierbarkeit:** `npm test` bündelt server+web; **`linkedom` als devDependency deklariert**
  (war undeklariert → jede frische Installation hätte die Web-Tests gebrochen); SDK-Version gepinnt.
- **SDK-Annahmen** gegen aktuelle Doku verifiziert (bypassPermissions+allowDangerouslySkip ist
  korrekt UND erforderlich; settingSources:['project'] Pflicht; Hook-Denies nur als is_error;
  apiKeySource ist heute 'oauth', nicht 'none').

Details in Commit `25df6b8` und in `gui/STATUS.md` (aktualisiert).

---

## 3. Thesis-Test (Strang B) — was bewiesen ist

**Thema:** „Erklärbarkeit maschinellen Lernens (XAI): systematisierender Überblick über
Post-hoc-Erklärungsmethoden" — reine Literaturarbeit, Variante A, 7 Kapitel, ~11.000 W., APA 7.

**Pipeline (real, nicht simuliert):**
- **TOR 1/2** über die echten Agenten `forschungsfrage`/`gliederung`, festgeschrieben, committet.
- **16 echte OA-PDFs** (arXiv/PLOS) beschafft (web-verifizierte Links), PDF-validiert.
- **Durchgang 1/1b**: 16 `quellen-scanner` + 16 `quellenpruefer` parallel → alle 16 **CITABLE**,
  `literatur.bib` (16 Einträge), Register + Landkarte gefüllt.
- **GUI-Engine-Test (die STATUS §4-Kernlücke — geschlossen):** echtes Cockpit im echten Browser
  (Playwright), Klick „Beginnen" → Engine startet `/kapitel 2` via SDK → Live-Ansicht streamt →
  **Engine hält an TOR 3 als Fakt** → Cockpit zeigt Plan claim-für-claim → Klick „Freigeben" →
  **Freigabe persistiert** (`freigegebeneTore:[3]`) → Lauf resumt → schreibt Kapitel + Reviews.
- **Inhaltliche Qualität hoch:** `chapters/02-grundlagen.md` (1424 W.) ist echte wiss. Prosa, **jeder
  Claim mit `[@key, S. X]` belegt** und unsichtbarem Claim-Anker; alle 3 Prüfberichte OK.

**Das Schreibsystem trägt inhaltlich.** Bewiesen: die vier Tore, der Ein-Schreibagent, das
Zwei-Stufen-Register, die physische PDF-Pflicht, die Laien-GUI — alles greift real ineinander.

---

## 4. BEFUNDE (Handlungsbedarf, priorisiert)

### B-1 [BEHOBEN] Headless-Runaway im `/kapitel`-Schreibzyklus (Token-Explosion)

> **Gefixt** in `gui/server/engine.mjs`: `MAX_TOKENS_PRO_TURN = 4_000_000` plus Loop-Wächter
> (`neuerLoopWaechter()`), der bei Überschreitung abbricht und den Lauf auf FEHLER setzt.
> **Noch nicht am echten Fall verifiziert** — dafür ist der nächste `/kapitel`-Lauf gedacht.
Nach TOR-3-Freigabe schrieb der Lauf das Kapitel und alle 3 Reviews (OK), geriet dann aber in eine
**Endlosschleife auf `claim-register.csv`** (wiederholtes „ändert claim-register.csv") und **konvergierte
nie zu TOR 4**. Token-Verbrauch stieg von ~1,3 M auf **~8,8 M** und kletterte weiter, bis manuell
abgebrochen. Ursache-Hypothese: der autonome nested Claude-Code-Prozess oszilliert headless zwischen
zitations-pruefer ↔ schreibagent ↔ Register, ohne einen Menschen, der stoppt; die „Ein-Turn-pro-Query"-
Gate-Erkennung greift nicht, weil das Modell **innerhalb einer** query() weiterläuft und sie nie sauber
am Tor beendet. `MAX_FORTSETZUNGEN=6` schützt nur die Engine-Fortsetzungsschleife, **nicht** einen Loop
*innerhalb* eines Query-Turns.
**Fix-Empfehlung:**
- **Token-/Schritt-Budget-Guard pro query()** in `engine.mjs`: bei Überschreitung abort + FEHLER.
- **Loop-Detektor** (wiederholte identische Tool-Calls/File-Edits → eingreifen).
- `/kapitel`-Skill so umbauen, dass der schreibagent **nach dem Schreiben den Zug beendet** und die
  Reviews als eigener engine-getriebener Turn laufen — so bekommt die Engine ein sauberes Query-Ende,
  um an TOR 4 anzuhalten (statt dass das Modell autonom weiter revidiert).
- **Positiv verifiziert:** Der Abbruch über die GUI (`/api/abbrechen`) funktioniert sauber →
  `ABGEBROCHEN`, kein Doppel-Ende (Assessment-Finding #1-Fix bestätigt).

### B-2 [BEHOBEN — auf diesem Host verifiziert 2026-07-21] PDF-Lesen ohne poppler

> **Geschlossen.** Die Kette trägt, empirisch nachgemessen mit einer echten PDF:
> - `.claude/scripts/pdf-text-sidecar.py` erzeugt `projekt/sources/_text/<name>.txt`,
>   bevorzugt per `pdftotext`, sonst per PyMuPDF — **beide Pfade auf diesem Host getestet**:
>   aus Git Bash greift `pdftotext` (`/mingw64/bin`, 108 KB Text mit `-layout`), aus nativem
>   Windows/PowerShell ist `pdftotext` **nicht** auf der PATH und PyMuPDF übernimmt (61 KB).
>   Der Ausfall eines Pfades ist also kein Ausfall der Kette.
> - **Beide** Einstiegspunkte rufen das Skript vor den Subagenten auf: `/scan-quellen` (Schritt 2)
>   und `/pruefe-quellen` (Schritt 2).
> - Das harte Abbrechen bei unlesbarer Quelle steht in `quellen-scanner.md`, `exzerpt-agent.md`
>   und `quellenpruefer.md` (Letzterer: dann **niemals** `CITABLE`).
>
> **`poppler` ist damit KEINE Voraussetzung mehr** — die ursprüngliche Fix-Empfehlung
> („poppler als dokumentierte Abhängigkeit") ist durch den Sidecar-Weg überholt. `pdftoppm` fehlt
> auf diesem Host weiterhin; das Read-Tool kann PDFs weiterhin nicht direkt öffnen, was durch die
> Sidecars aber vollständig aufgefangen wird.
>
> **Bleibt in der Natur der Sache:** eine reine Scan-PDF ohne Textebene liefert keinen Sidecar.
> Das Skript meldet sie laut auf stderr, und die Quelle darf dann nicht gescannt werden.
Das Read-Tool rendert PDFs über `pdftoppm`, das hier **nicht installiert** ist → **kein** Agent kann
PDFs regulär lesen. Beim ersten Scan haben **11 von 16 Agenten aus dem Modellgedächtnis „gescannt"**
(die Papers sind bekannt), nur 5 brachen ehrlich ab — das verletzt Grundgesetz 3 (Anti-Halluzination).
**Workaround (angewandt):** Volltext-Sidecars via PyMuPDF/pdftotext in `projekt/sources/_text/*.txt`;
grounded Re-Scan. Erfreulich: die GUI-Agenten fanden die Sidecars **selbst** (`grep` über `_text/`).
**Fix-Empfehlung fürs System:**
- Text-Extraktion (`pdftotext`/PyMuPDF — beide hier vorhanden) als **primären oder Fallback-Reader**
  einbauen; read-only-Agenten müssen bei nicht lesbarer Quelle **hart abbrechen**, nie aus dem
  Gedächtnis füllen.
- Für den echten Betrieb: `poppler` als dokumentierte Abhängigkeit (`winget/scoop install poppler`),
  sonst scheitert auch der `/build-final` (Pandoc braucht es nicht, aber das PDF-Lesen schon).

### B-3 [ENTSCHIEDEN + BEHOBEN] `GUI_EXTRA_ORIGIN` — Test-Origin-Feature

> **Entschieden: behalten.** Auf `gui-cockpit` übernommen, dabei gehärtet (Origin-Normalisierung
> über `new URL().origin`, Hostname **und** Port müssen passen, IPv6-Klammern) und mit drei
> Regressionstests abgesichert (`extra-origin*.test.mjs`).
Um den (containerisierten) Playwright-Browser an den Loopback-Server zu lassen, wurde in `config.mjs`
ein **opt-in** Env-Schalter `GUI_EXTRA_ORIGIN` ergänzt: leer = Härtung unverändert (fremder Host weiter
403); gesetzt = eine zusätzliche erlaubte Herkunft (z. B. `host.docker.internal:4173` oder ein
Reverse-Proxy). 115 Tests weiter grün. **Offen:** (a) behalten (dann Regressionstest ergänzen und nach
`gui-cockpit` cherry-picken) oder (b) auf dem Test-Branch belassen/zurücknehmen. Empfehlung: **behalten**
— es ist ein legitimes Deployment-Feature (Container/Reverse-Proxy), sauber opt-in.

### B-4 [NIEDRIG] Restposten
- `stilprofil.md`/CSL sind Testlauf-Platzhalter — für einen echten Build nötig.
- `.bib`-Metadaten: die Quellen sind arXiv-Preprints; Seiten/Auflagen sind in `auflage` festgehalten,
  aber für APA-Rendering ggf. zu verfeinern (Prüfhinweis stand im zitations-pruefer-Bericht).

---

## 5. Nächste Schritte (empfohlene Reihenfolge)

1. **B-1 fixen** (Token-/Loop-Guard in der Engine) — sonst ist kein voller headless `/kapitel`-Lauf
   sicher fahrbar. Wichtigster Punkt.
2. **B-2**: Text-Extraktions-Fallback + hartes Abbrechen; poppler dokumentieren/installieren.
3. Kapitel 2 an **TOR 4** manuell abnehmen (Kapitel + Reviews liegen vor), dann Kap. 3→4→5→6→1→7.
4. **B-3** entscheiden und ggf. nach `gui-cockpit` übernehmen (+ Regressionstest).
5. `stilprofil`/CSL echt hinterlegen, dann `/build-final` real testen (braucht poppler-freie Kette
   prüfen).

---

## 6. Branch-/Datei-Lage

*(Stand 2026-07-21 konsolidiert — die ursprüngliche Aufstellung galt für vier Branches.)*

- `main` — **nur das Skill-/Agenten-System**, bewusst ohne `gui/`.
- `gui-cockpit` — **die GUI, neuester Stand mit allen Fixes.** Hier wird gearbeitet.
- `archiv/thesis-xai-lauf` (**Tag**, kein Branch) — der komplette XAI-Testlauf: Kapitel 2, 16 CITABLE
  Quellen, Register, Reviews, `decisions.md`.
- Entfallen: `test/thesis-xai-lauf` (→ Tag), `fix/hook-pfad-zaun` (in `gui-cockpit` enthalten),
  `claude/agentic-academic-writer-6iq2m7` (in `main` enthalten).
- **PDFs + Sidecars** (`projekt/sources/`, `projekt/sources/_text/`) sind **gitignored** (nicht im Repo).
  Zum Reproduzieren neu herunterladen — die Keys/Links stehen im `quellen-register.csv` bzw. der Historie.
- `gui/state/` (runs.json, lock) ist gitignored; Lock beim Sessionende entfernt.
