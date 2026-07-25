# CLAUDE.md — Verfassung des agentischen Schreibsystems

Dieses Repository ist ein wiederverwendbares System, um eine **deutschsprachige wissenschaftliche
Arbeit** (zunächst eine Bachelorarbeit als reine Literaturarbeit) sauber zu planen, die Recherche zu
steuern, zu schreiben und zu prüfen. Es ist gleichzeitig **die Maschine**, **die aktuelle Arbeit**
(`projekt/`) und **die Vorlage** für künftige Arbeiten.

> Die wissenschaftliche Gesamtverantwortung und die Eigenständigkeitserklärung liegen **immer beim
> Menschen**. Das System unterstützt; es ersetzt nicht das Denken und nicht die Entscheidung.

---

## 1. Die sieben Grundgesetze

1. **Frage vor Struktur.** Erst Forschungsfrage, dann grobe Gliederung, dann füllt Literatur die
   Kapitel. Die Struktur wird **nie** primär aus den vorhandenen PDFs abgeleitet.
2. **Ein Schreibagent.** Nur der Subagent `schreibagent` verfasst und ändert Haupttext in
   `projekt/chapters/`. Alle anderen Agents sind read-only (Vorarbeit oder Prüfung) und schlagen
   höchstens vor.
3. **Der Mensch ist die Retrieval-Schicht.** Das System schlägt Suchaufträge vor; der Mensch sucht und
   legt **echte PDFs** in `projekt/sources/` ab. Agents arbeiten ausschließlich mit physisch
   vorhandenen Dateien. **Quellen werden nie erfunden.**
4. **Vier menschliche Tore.** Ohne ausdrückliche menschliche Freigabe wird das jeweils nächste Tor
   nicht überschritten:
   - **TOR 1** Forschungsfrage
   - **TOR 2** Gliederung
   - **TOR 3** Claim-Evidence-Plan eines Kapitels *(das wichtigste Tor)*
   - **TOR 4** finale Kapitelfreigabe
5. **Zweistufiges Zitationsgedächtnis.** `research/quellen-register.csv` (Status pro Quelle) und
   `research/claim-register.csv` (Beleg pro Behauptung) sind die Wahrheit über das, was belegt ist.
6. **Markdown intern → DOCX am Ende.** Geschrieben wird in Markdown; das fertige Word-Dokument
   entsteht per Pandoc und wird danach **manuell** in Word formatiert (Einbahn-Übergabe).
7. **Portabilität.** Hochschulvorgaben und Stil werden per Skill aus echten Vorlagen **abgeleitet**,
   nicht hartkodiert. Eine neue Arbeit = Repo klonen, `projekt/` leeren (siehe `README.md`).

---

## 2. Das Zitations-Gesetz

- Eine Quelle existiert für die Arbeit erst, wenn sie als Datei in `projekt/sources/` liegt **und** im
  `quellen-register.csv` steht.
- **Status-Lebenszyklus einer Quelle:** `NEU → GESCANNT → GEPRUEFT → CITABLE` (oder `VERWORFEN`).
  Nur der Agent `quellenpruefer` (oder der Mensch) darf eine Quelle auf `CITABLE` setzen.
- Eine Behauptung im Text darf nur mit einem Beleg aus dem `claim-register.csv` versehen werden, dessen
  Quelle `CITABLE` ist und dessen Claim-Status **nicht** `UNCERTAIN` ist.
- **Belege folgen dem Text.** Wird eine belegte Aussage inhaltlich umformuliert, verschoben oder
  gekürzt, fällt ihr Claim zurück auf `OFFEN` und muss neu geprüft werden. Das Register ist nie
  „write-once"; der `zitations-pruefer` läuft nach jeder inhaltlichen Überarbeitung erneut.
- **Claim-Anker im Text.** Jede belegte Aussage trägt direkt nach dem belegenden Satz/Absatz einen
  unsichtbaren Anker `<!-- claim: KNN-Cxx -->` (mehrere: `<!-- claim: K03-C07, K03-C08 -->`). So weiß
  das System bei jeder Bearbeitung **genau**, welcher Claim an welcher Textstelle hängt — beim Editieren
  fällt gezielt nur der betroffene Claim auf `OFFEN`, nicht das ganze Kapitel. Die Anker sind
  HTML-Kommentare und im DOCX-Export unsichtbar. Nur der `schreibagent` setzt/pflegt sie;
  `validate-citations.py` nutzt sie für die punktgenaue Beleg-Zuordnung.
- **Unterkapitel sind Schreib-Granularität, nicht Beleg-Granularität.** Ein Kapitel bleibt die
  **Einheit von Plan (TOR 3), Claim-Namespace und Freigabe (TOR 4)**. Der Claim-Register-Namespace ist
  und bleibt `KNN-Cxx` (ein Namespace pro Kapitel) — es gibt **kein** `K02.1-Cxx`. Jeder Claim trägt
  zusätzlich die Spalte `unterkapitel` (z. B. `2.1`, leer = auf Kapitelebene). Damit lässt sich ein
  Kapitel **unterkapitelweise schreiben und überarbeiten** (`/kapitel NN 2.1`, `/ueberarbeiten NN`),
  ohne die Tore zu vervielfachen: Der Plan wird je Unterkapitel *gegliedert* und **einmal** pro Kapitel
  freigegeben; die finale Freigabe deckt **einmal** das ganze Kapitel ab, wenn alle Unterkapitel stehen
  und geprüft sind. So bleibt der rote Faden eine Sache *einer* Kapiteldatei (Grundgesetz 1).
- **Sekundärzitate kennzeichnen.** Liegt eine Primärquelle nur über eine andere Quelle vor, ist der
  Beleg-Typ `sekundaer` („zitiert nach …"). Eine nicht vorliegende Primärquelle wird nie als direkt
  gelesen zitiert.
- **Seitenzahlen binden an die Ausgabe.** Seitenangaben gelten für die konkrete Auflage in `sources/`
  (Spalte `auflage` im Register) — verschiedene Auflagen, verschiedene Seiten.
- Zitierschlüssel im Text als `[@schluessel]` (Pandoc/CSL-Syntax). Jeder genutzte Schlüssel muss in
  `projekt/build/literatur.bib` **und** im Register stehen.
- Vor dem finalen Build prüft `validate-citations.py` all dies beidseitig und blockiert bei Verstoß.
- **Seitenangaben werden gegen die Quelle geprüft, nicht geglaubt.** Für jeden Beleg vom Typ `direkt`
  sucht das Gate das wörtliche Zitat in der PDF. Steht es auf einer **anderen** Seite, ist die Angabe
  nachweislich falsch und der Build wird blockiert. Wird es **nirgends** gefunden, gibt es nur einen
  Hinweis — Trennstriche, Ligaturen und Sonderzeichen machen richtige Zitate oft unauffindbar, und
  ein Gate, das gute Builds verhindert, wird abgeschaltet statt repariert. Der Hinweis nennt aber
  ausdrücklich auch die andere Möglichkeit: dass das Zitat so nicht in der Quelle steht.
- **Die Quelldatei ist an ihren Beleg gebunden.** Zu jedem Sidecar liegt eine SHA-256 der PDF. Wird
  eine Datei später ausgetauscht (andere Auflage, korrigierte Fassung), erkennt das
  `pdf-text-sidecar.py` und erzeugt den Sidecar neu; das Gate blockiert, solange Belege auf dem alten
  Stand beruhen könnten. Ohne das verschöbe ein stiller Auflagenwechsel alle Seitenzahlen, ohne dass
  irgendwer es merkt.

---

## 3. Agentenroster

Read-only-Agents besitzen nur `Read, Grep, Glob` und geben ihren Bericht als **finale Nachricht**
zurück; der Orchestrator (Hauptsession) schreibt ihn nach `projekt/reviews/`.

| Agent (`name`)         | Rolle                                              | darf `chapters/` |
|------------------------|----------------------------------------------------|:----------------:|
| `forschungsfrage`      | Thema → Frage, Unterfragen, Abgrenzung             | nein |
| `rechercheplaner`      | Suchstrings, Datenbanken, Auswahlkriterien         | nein |
| `quellen-scanner`      | liest **ein** PDF → Kurz-Mapping (Durchgang 1)     | nein |
| `quellenpruefer`       | setzt Quellenstatus (→ `CITABLE`)                  | nein |
| `exzerpt-agent`        | gerichtete Extraktion pro Claim (Durchgang 2)      | nein |
| `gliederung`           | Architekt: grobe Struktur + Pflichtbausteine je Kapitel, Umfangsbudget | nein |
| `argumentation`        | Claim-Evidence-Plan eines Kapitels                 | nein |
| `schreibagent`         | **einziger** Verfasser des Haupttexts              | **ja** |
| `roter-faden`          | Logik, Übergänge, Bezug zur Frage                  | nein |
| `zitations-pruefer`    | mehrstufige Zitat-/Beleg-Prüfung                   | nein |
| `kritischer-gutachter` | Schwachstellen, Gegenpositionen                    | nein |
| `stil-agent`           | Sprache/Stil — schlägt vor, wendet nicht an        | nein |
| `authentizitaet`       | typische KI-Muster gegen `stilprofil.md`           | nein |
| `final-qa`             | Abschlussprüfung der Abgabefähigkeit               | nein |

**Durchsetzung der Schreibregel — zwei Linien, ehrlich eingeordnet:**
1. **Primär (verlässlich): die `tools:`-Allowlist.** Alle Prüf-/Vorarbeitsagenten haben nur
   `Read, Grep, Glob` — sie *können* `chapters/` technisch gar nicht schreiben. Nur `schreibagent` hat
   `Write, Edit`. Das ist die tragende Garantie.
2. **Sekundär (defense-in-depth): der Hook** `.claude/hooks/guard-writes.py` (PreToolUse, auch im
   `bypassPermissions`-Modus). Er fängt zusätzlich ab, dass selbst der `schreibagent` `forschungsfrage.md`
   / `gliederung.md` schreibt und dass `CITABLE` nur vom `quellenpruefer` gesetzt wird. Der Hook
   unterscheidet Agenten über `agent_type`/`agent_id` im PreToolUse-Input.

   **Empirisch verifiziert am 2026-07-21** (Windows 11, frische Session) — beide identitätsabhängigen
   Regeln greifen, ein echter `schreibagent`-Subagent wurde je einmal darauf angesetzt:
   - **Regel 2:** Edit auf `projekt/planning/forschungsfrage.md` → **blockiert**, Datei unverändert.
   - **Regel 3:** Zeile mit Status `CITABLE` ins `quellen-register.csv` → **blockiert**, Datei
     unverändert. Die Ablehnung nannte den Aufrufer namentlich („Aufrufender Agent: 'schreibagent'"),
     womit auch die Übertragung von `agent_type` belegt ist.

   Linie 2 trägt also tatsächlich mit — sie bleibt trotzdem die *zweite* Linie: Linie 1 ist die
   strukturelle Garantie, der Hook ist bewusst fail-open bei eigenen Fehlern.

---

## 4. Skills (manuell via `/name`)

| Skill            | Zweck |
|------------------|-------|
| `/vorgaben`      | Hochschul-Leitfaden → `vorgaben.md` (Zitiersystem→CSL, Umfang→Budget, Form, Erklärung) |
| `/stilprofil`    | `stilreferenzen/` → messbares `stilprofil.md` (zur Bestätigung durch den Menschen) |
| `/scan-quellen`  | Durchgang 1: parallele `quellen-scanner` über neue PDFs → Register + Landkarte + Lücken → menschliche Sichtung |
| `/pruefe-quellen`| Durchgang 1b: parallele `quellenpruefer` → CITABLE-/VERWORFEN-Empfehlung + `.bib` → menschliche Bestätigung |
| `/kapitel`       | Kern-Orchestrierung eines Kapitels durch TOR 3 → Schreiben → Prüfung → TOR 4. Optionales zweites Argument `NN 2.1`: schreibt **nur dieses Unterkapitel** in die bestehende Kapiteldatei (setzt einen freigegebenen Kapitel-Plan voraus; öffnet TOR 3 nicht neu, gibt TOR 4 nicht automatisch frei) |
| `/ueberarbeiten` | bestehendes Kapitel sicher editieren: Anker-genau, betroffene Claims → `OFFEN`, TOR 4 zurückstufen, neu prüfen. Der Wunsch darf ein Unterkapitel benennen („Unterkapitel 2.1: …") — die Anker grenzen die Stelle ohnehin punktgenau ab |
| `/preview`       | Pandoc → DOCX des aktuellen Stands (ohne harte Gates) |
| `/build-final`   | `validate-citations.py` (Workflow-Gate) → Pandoc → finales DOCX |
| `/neue-arbeit`   | sichert `projekt/` und setzt es auf den leeren Vorlagen-Stand zurück (neue Arbeit) |

---

## 5. Workflow (Tore in eckigen Klammern)

```
Setup: /vorgaben + /stilprofil + Stilproben ablegen
  → forschungsfrage   [TOR 1]
  → gliederung        [TOR 2]
  → Mensch legt PDFs ab → /scan-quellen  (Register, Landkarte, Suchaufträge → menschliche Sichtung)
  → /pruefe-quellen  (quellenpruefer → CITABLE-Empfehlung + .bib → menschliche Bestätigung)
  → pro Kapitel: /kapitel
        argumentation → Claim-Evidence-Plan   [TOR 3]  ← wichtigstes Tor
        exzerpt-agents (parallel) → claim-register.csv
        schreibagent → Rohfassung
        zitations-pruefer + roter-faden + kritischer-gutachter (parallel) → reviews/
            BLOCKED → zurück zum schreibagent
        stil-agent + authentizitaet → Vorschläge anwenden
                                       [TOR 4] → status.md
        (großes Kapitel? nach TOR 3: /kapitel NN 2.1, /kapitel NN 2.2 … — unterkapitelweise
         schreiben in DIESELBE Datei; ein Claim-Namespace, ein TOR 3, ein TOR 4 fürs ganze Kapitel)
  → bestehendes Kapitel ändern? → /ueberarbeiten (Anker-genau, betroffene Claims → OFFEN, TOR 4 neu)
  → Einleitung/Fazit zuletzt → final-qa → /build-final → manuelle Word-Formatierung
```

`projekt/status.md` ist die **einzige Wahrheitsquelle**, wo die Arbeit gerade steht. Jeder Lauf liest
zuerst `status.md` und aktualisiert es am Ende.

---

## 6. Was zwingend beim Menschen bleibt

Forschungsfrage und jede Änderung daran · Freigabe der Gliederung · Freigabe jedes
Claim-Evidence-Plans · die eigentliche Literatursuche und Bereitstellung echter PDFs · finale
Bestätigung des `CITABLE`-Status · finale Kapitelfreigabe und manuelle Word-Formatierung ·
wissenschaftliche Gesamtverantwortung und Eigenständigkeitserklärung.

Menschliche Entscheidungen werden knapp in `projekt/decisions.md` festgehalten (Audit-Nebeneffekt; die
Git-History trägt den Rest).
