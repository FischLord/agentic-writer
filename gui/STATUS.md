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

**Der eine fehlende Beweis:** Ein **echter `/kapitel`-Lauf** durch die GUI (TOR 3 → schreiben →
prüfen → TOR 4) wurde noch **nicht** gefahren. Die Tor-Erkennung ist mit Attrappen getestet, aber die
Annahmen über das echte Skill-Verhalten (wo landet die Plandatei, in welchem Format die Prüfberichte)
sind unverifiziert. **Das ist der wichtigste nächste Schritt** (Nutzer hat zugestimmt).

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

**NICHT getestet (Risiken):** Nach dieser Runde sind der echte `/kapitel`-Lauf und die visuelle Prüfung
im echten Browser (Chrome-Erweiterung nicht verbunden) die **einzigen verbleibenden Lücken**.
- ⚠️ **Echter `/kapitel`-Lauf** (TOR 3 mit echtem argumentation-Agent, TOR 4 mit echten Reviews).
  Die Annahmen: Plandatei landet in `planning/argumentation/kapitel-NN.md`; Prüfberichte enthalten
  „BLOCKED"/„OK" so, wie `readReviews` es liest. **Beides unverifiziert.**
- ⚠️ **Visuelle Prüfung im echten Browser** — die Claude-Chrome-Erweiterung war nicht verbunden.
  Ein sichtbarer Bug wurde nur durch den Nutzer gefunden (`.mjs`-MIME, Seite war blank). DOM-Render-
  Tests decken Struktur ab, nicht das gerenderte Bild.
- Mehrere parallele Subagents im Stream (der echte `/scan-quellen`-Fall mit vielen PDFs).
- Abo-Kapazität: reicht das 5-Stunden-Limit für einen vollen `/kapitel`-Lauf?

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

1. **[WICHTIGSTE] Echten `/kapitel`-Lauf verifizieren** (Nutzer hat zugestimmt).
   Teilweise entschärft: die statische Verifikation dieser Runde bestätigte, dass die
   Tor-Erkennungs-Annahmen (Plandatei-Pfad, OK/BLOCKED-Marker) mit den echten `.claude/`-Skills
   übereinstimmen — noch offen ist der **LIVE-Lauf mit echten Agenten/PDF**.
   Vorgehen: Demo-Kopie mit gültigen Voraussetzungen ausstatten (freigegebene Frage + Gliederung +
   mind. eine CITABLE-Quelle mit echter PDF), dann `/kapitel N` durch die GUI fahren und beobachten,
   ob der Motor sauber an TOR 3 (Plandatei da) und TOR 4 (Kapitel + Reviews, kein BLOCKED) anhält.
   Falls die Annahmen nicht stimmen: `tor-pruefer.mjs` an das echte Skill-Verhalten anpassen.
   *Hürde:* Braucht eine echte lesbare PDF als Quelle (der Mensch ist die Retrieval-Schicht — Quellen
   dürfen nie erfunden werden). Für den reinen Integrationstest ist eine kleine echte Fixture-PDF ok.
2. **Register-Korrektur nach dem Kombi-Prinzip des Nutzers**: Gespräch am Tor als Normalweg + eine
   **strukturierte Bedienung als Sicherheitsnetz**, wenn das Gespräch nicht greift (falsch erkannte
   Quelle korrigieren, Claim sichtbar verwalten/streichen).
3. **Live-Ansicht-Ebene** entscheiden (Nutzer schaut sie sich erst an): technische Werkzeug-Ebene
   lassen oder in Klartext übersetzen („prüft gerade deine Quellen…").
4. **`/neue-arbeit` anbinden** — hängt an der Multi-Projekt-Entscheidung (unten).
5. **Visuelle Politur** nach dem echten Browser-Durchgang des Nutzers.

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

- `gui-cockpit` — die komplette GUI (enthält den Hook-Fix). **Hier liegt die Arbeit.** Der aktuelle
  Diff (Engine-Fixes, Security-Härtung inkl. Anti-Clickjacking, Doku, package-lock/linkedom) bildet
  den nächsten Commit auf diesem Branch.
- `fix/hook-pfad-zaun` — nur der Sicherheits-Bugfix am Hook, weiterhin **nicht** in `main` gemerged.
- `main` — unverändert.
