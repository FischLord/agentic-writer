# Fix-Auftrag: `/scan-quellen` bricht durch Token-Wächter fälschlich ab

## Deine Aufgabe (Kurzfassung)
Der Schritt „Quellen sichten" (`/scan-quellen`) in dieser lokalen Web-App bricht reproduzierbar mit
einem **Fehlalarm** ab. Behebe **nur diesen einen Blocker**, sodass ein legitimer paralleler Scan
mehrerer (auch großer) Quellen sauber durchläuft. Kein Umbau darüber hinaus — es läuft parallel ein
echter End-to-End-Durchlauf, der danach hier weitergeht.

## Repo & Kontext
- Repo: `C:\home\repos\agentic-writer`, aktueller Branch: **`test/echter-lauf`** (hier arbeiten).
- Das ist ein agentisches Schreibsystem (Claude Agent SDK als Motor) mit einem lokalen GUI-Cockpit
  unter `gui/`. Server: `node gui/server/index.mjs` → http://localhost:4173 (`gui/` ist cwd-frei per
  absolutem Pfad startbar). Tests: `cd gui && npm test` (server + web, müssen grün bleiben).
- Lies zur Einordnung: `gui/STATUS.md` (Abschnitt zu B-1/Loop-Wächter) und `CLAUDE.md`.

## Symptom (zweimal reproduziert)
Nutzer legt 10 echte PDFs in `projekt/sources/` und startet „Quellen sichten". Nach ~3 min:
> „Der Schritt lief ungewöhnlich lange und wurde vorsorglich abgebrochen (vermutlich eine
> Endlosschleife, kein inhaltlicher Fehler). Du kannst es erneut versuchen."

Zweiter Versuch identisch. Der Scan kommt nie bis zum menschlichen Sichtungs-Halt.

## Belegte Ursache (nicht Hypothese)
`gui/state/runs.json` zeigt für beide `scan-quellen`-Läufe wörtlich:
> `"fehler": "Abgebrochen: Token-Budget fuer einen einzelnen Zug ueberschritten (4.0 Mio.).
> Vermutlich eine Oszillationsschleife (siehe B-1)."`

Es ist also der **Token-Deckel**, nicht die Wiederholungs-/Oszillationserkennung.

Warum das ein **Fehlalarm** ist:
1. `/scan-quellen` (`.claude/skills/scan-quellen/SKILL.md`, Schritt 3) startet **einen `quellen-scanner`
   je Datei, alle in EINER Nachricht = parallel** → bei 10 Quellen 10 Subagenten in **einem** query()-Turn.
2. Der Wächter `neuerLoopWaechter()` in **`gui/server/engine.mjs`** (ca. Z. 62–92) summiert die
   Token **aller** Events dieses einen Turns global (`tokenSumme += ev.input + ev.output`) und
   vergleicht gegen `MAX_TOKENS_PRO_TURN = 4_000_000`.
3. Die Usage-Events kommen aus **`gui/server/stream.mjs`** (ca. Z. 86–92). Dort wird `input`
   **inklusive `cache_read_input_tokens` und `cache_creation_input_tokens`** gezählt:
   ```js
   input: (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0),
   output: usage.output_tokens || 0,
   ```
4. Bei 10 parallelen Scannern über große Sidecars (in diesem Lauf u. a. 963 KB, 409 KB, 343 KB Text)
   liest jeder Subagent seinen Kontext bei jedem Schritt erneut → **`cache_read_input_tokens`
   summiert sich in die Millionen**, obwohl es billige Cache-Lesevorgänge sind und **keine**
   Oszillation vorliegt. Der Deckel, der EINEN schleifenden Agenten fangen soll (echtes B-1:
   ein Agent oszilliert auf `claim-register.csv`, 1,3→8,8 Mio.), trifft hier einen kerngesunden
   10-fach-Fanout.

Der frühere B-1-Fix hat nur das **Wiederholungs**-Signal inhaltsbewusst gemacht (content-Hash), das
**Token**-Signal blieb für große parallele Scans ein latenter Fehlalarm.

## Code-Stellen
- `gui/server/engine.mjs`
  - `neuerLoopWaechter()` — die `ev.art === 'usage'`-Verzweigung (Token-Deckel).
  - Einhängung in `_laufeTurn()` (Wächter wird pro Event aufgerufen; bei Grund → `abort.abort()`).
  - Konstanten `MAX_TOKENS_PRO_TURN`, `WIEDERHOLUNGS_FENSTER`, `WIEDERHOLUNGS_SCHWELLE`.
- `gui/server/stream.mjs` — Erzeugung des `usage`-Events (cache-inklusiver `input`, **kein**
  `subagent`-Feld am usage-Event; andere Events tragen `subagent`/`subagentType` bereits).

## Fix-Richtung (empfohlen — du entscheidest die konkrete Umsetzung)
Ziel: der Wächter soll **echte Oszillation/Kostenexplosion** weiter fangen, aber **legitime parallele
Fanouts mit vielen billigen Cache-Reads** nicht mehr fälschlich killen.

Empfohlen (idealerweise beides kombiniert):
1. **Cache-Lese-Token aus dem Wächter-Budget herausnehmen.** Für die Loop-/Kosten-Erkennung zählen
   nur *reale* Arbeit: `input_tokens` (uncached) + `output_tokens` (ggf. plus
   `cache_creation_input_tokens`, aber **nicht** `cache_read_input_tokens`). Wichtig: die
   **Kosten-/Token-ANZEIGE** (Live-Zähler, `modelUsage`, Token-Historie) soll unverändert bleiben —
   das cache-inklusive `input` dort ist Absicht. Führe die für den Wächter nötige Größe sauber ein
   (z. B. zusätzliche Felder am usage-Event wie `inputUncached`/`cacheRead`), statt die Bedeutung des
   bestehenden `input` global zu ändern.
2. **Budget pro Subagent statt global pro Turn.** Hänge `subagent` (bzw. `parent_tool_use_id`) auch
   an das usage-Event in `stream.mjs` und führe die `tokenSumme` **je Subagent** (keyed) — Oszillation
   ist ein Einzelagenten-Phänomen; ein 10-fach-Fanout hätte dann 10 getrennte Budgets, ein echter
   Runaway innerhalb eines Agenten triggert weiter.

Nicht empfohlen als alleinige Lösung: `MAX_TOKENS_PRO_TURN` bloß hochsetzen — verschiebt den
Fehlalarm nur zu einem etwas größeren Korpus.

**Ausdrücklich NICHT Teil dieses Fixes** (separates Backlog, `gui/BEFUNDE-echter-lauf.md` Q-3): das
Aufteilen sehr großer Einzel-PDFs auf mehrere Scanner-Sessions. Hier geht es nur darum, dass der
legitime Scan überhaupt durchläuft.

## Verifikation
1. **Deterministischer Regressionstest (primär, ohne SDK/Abo):** simuliere eine Folge von
   usage-Events, die einen parallelen Fanout nachbildet — viele Cache-Read-Token über mehrere
   Subagenten, geringe reale input/output-Token → Wächter darf **NICHT** auslösen. Halte zugleich
   einen Fall, der eine echte Einzelagenten-Oszillation nachbildet (reale input/output wachsen
   unbegrenzt / dieselbe Schreib-Signatur wiederholt sich) → Wächter **MUSS** auslösen. Passende
   Testdateien liegen unter `gui/server/*.test.mjs` (Wächter/Engine) bzw. `gui/*.test.mjs`.
2. `cd gui && npm test` — alles grün (server + web).
3. **Echter Lauf (falls möglich auf diesem Host):** Server starten (`node gui/server/index.mjs`), im
   Cockpit „Quellen sichten" auf den bereits vorhandenen 10 PDFs in `projekt/sources/` starten (die
   Dateien liegen lokal, sind aber gitignored). Erwartung: läuft bis zum menschlichen
   Sichtungs-Halt durch, **ohne** Token-Abbruch. Vor dem Test ggf. die zwei alten FEHLER-Läufe
   ignorieren (der Scan überspringt bereits gescannte Dateien anhand `quellen-register.csv`; ist noch
   nichts eingetragen, scannt er alle 10 erneut).

## Randbedingungen
- Nur `gui/`-Servercode anfassen; `projekt/`-Inhalte (Quellen, Register) sind Lauf-Artefakte, nicht
  bearbeiten. Laufzustand liegt in `gui/state/`.
- Die Laien-Fehlermeldung `WAECHTER_ANZEIGE` bleibt, sie ist nur die Anzeige-Variante.
- Commit auf `test/echter-lauf`. Ein späteres Cherry-Pick nach `gui-cockpit` ist vorgesehen — halte
  den Commit fokussiert (nur dieser Fix + Test).
- Dokumentiere den Fix kurz in `gui/BEFUNDE-echter-lauf.md` bei **Q-5** (Status → behoben) und, wenn
  sinnvoll, in `gui/STATUS.md`.
