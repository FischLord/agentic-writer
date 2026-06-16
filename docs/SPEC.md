# SPEC — Spezifikation des agentischen Schreibsystems

Diese Datei beschreibt das **Warum** hinter den Regeln in `CLAUDE.md`. `CLAUDE.md` ist das Gesetz; hier
steht die Begründung, damit das System auch nach Monaten oder von einer anderen Person verstanden und
angepasst werden kann.

## 1. Problem

Eine wissenschaftliche Arbeit mit KI zu schreiben birgt drei konkrete Gefahren:

1. **Quellenhalluzination** — das Modell erfindet plausible, aber nicht existierende Quellen oder legt
   echten Quellen Aussagen in den Mund, die sie nicht treffen.
2. **Struktur aus dem Material statt aus der Frage** — wer zuerst PDFs sammelt und dann gliedert,
   schreibt eine Literaturschau ohne Argument. Wissenschaft beginnt mit einer Frage.
3. **Verlust der Eigenständigkeit** — Stil und Gedankenführung werden generisch; die geforderte
   Eigenständigkeitserklärung wird zur Fiktion.

Das System ist so gebaut, dass jede dieser Gefahren strukturell — nicht nur durch guten Willen —
eingedämmt wird.

## 2. Lösungsidee

| Gefahr | Strukturelle Gegenmaßnahme |
|--------|----------------------------|
| Halluzination | Mensch ist die Retrieval-Schicht; Agents lesen nur echte Dateien in `sources/`; zweistufiges Zitations-Ledger; Build-Gate `validate-citations.py`. |
| Struktur aus Material | Reihenfolge Frage → Gliederung → Literatur, durch TOR 1/2 und den `guard-writes.py`-Hook (Subagents dürfen `forschungsfrage.md`/`gliederung.md` nicht schreiben) erzwungen. |
| Verlust der Eigenständigkeit | Vier menschliche Tore; `stilprofil.md` aus echten Texten des Nutzers; `authentizitaet`-Agent; nur ein Schreibagent, der aus freigegebenem Plan arbeitet. |

## 3. Rollentrennung (warum nur ein Schreibagent)

Wenn mehrere Agents in denselben Text schreiben dürften, wäre nicht mehr nachvollziehbar, **wer**
welche Behauptung mit welchem Beleg eingefügt hat — und Prüfagenten könnten ihre eigenen Fehler
überschreiben. Deshalb:

- **Genau ein** Verfasser (`schreibagent`).
- Prüf- und Vorarbeitsagenten sind technisch read-only (`tools: Read, Grep, Glob`). **Das ist die
  tragende Garantie:** ohne `Write`/`Edit` kann ein Prüfagent `chapters/` physisch nicht ändern —
  unabhängig von jedem Hook.
- Ihre Befunde sind **Vorschläge**; angewandt werden sie nur über den `schreibagent` oder den Menschen.
- Der Hook ist die **zweite** Verteidigungslinie (defense-in-depth): Der PreToolUse-Hook liest
  `agent_type`/`agent_id` und verweigert (`deny`) Writes unter `chapters/`, die nicht vom
  `schreibagent`/Menschen kommen, sowie Writes des `schreibagent` auf `forschungsfrage.md`/
  `gliederung.md`. **Einschränkung:** Ob Claude Code diese Felder im PreToolUse-Input unter Windows
  zuverlässig befüllt, ist versionsabhängig und **vor Produktiveinsatz empirisch zu verifizieren**
  (Negativtest). Solange das nicht bestätigt ist, ruht die Sicherheit auf der `tools:`-Allowlist, nicht
  auf dem Hook.

## 4. Das zweistufige Zitationsgedächtnis

- **Ebene 1 — `quellen-register.csv` (pro Quelle):** Existiert die Quelle? Wurde sie gelesen, geprüft,
  als zitierfähig (`CITABLE`) bestätigt? Eine Quelle ohne Datei in `sources/` darf nie `CITABLE` sein.
- **Ebene 2 — `claim-register.csv` (pro Behauptung):** Welche konkrete Aussage im Text wird durch
  welche Stelle (Seite/Abschnitt) welcher Quelle belegt? Ein Claim mit Status `UNCERTAIN` darf nicht in
  den finalen Text.

Beide Register sind versioniert (Git). Damit ist jederzeit reproduzierbar, **woher** jede Aussage
stammt — das ist zugleich die KI-Nutzungsdokumentation als Nebeneffekt.

**Claim-Anker (Brücke zwischen Text und Beleg).** Im Kapiteltext steht nach jeder belegten Aussage ein
unsichtbarer Anker `<!-- claim: KNN-Cxx -->`. Er löst ein sonst hartnäckiges Problem: Ohne ihn kann ein
Werkzeug ein `[@key]` im Fließtext nicht der konkreten Behauptung im Register zuordnen (ein `[@key]`
ohne Claim-ID ist mehrdeutig, sobald eine Quelle mehrere Aussagen stützt). Der Anker macht die Zuordnung
**punktgenau** — und damit erst das **verlässliche Editieren** möglich: Ändert sich ein Absatz, weiß das
System exakt, welcher Claim betroffen ist, setzt nur diesen auf `OFFEN` und prüft gezielt nach, statt
das ganze Kapitel pauschal neu zu prüfen oder Drift zu übersehen. `validate-citations.py` nutzt die
Anker als hartes Kriterium (jeder Anker → existierender `BELEGT`-Claim). Anker sind HTML-Kommentare und
im DOCX unsichtbar.

**Editieren statt Neuschreiben.** Reale Arbeiten entstehen iterativ; man geht zu fertigen Kapiteln
zurück. `/ueberarbeiten` macht das sicher: Es klassifiziert die Änderungstiefe (Kosmetik / inhaltlich /
neue Aussage), stuft bei inhaltlicher Änderung die **TOR-4-Freigabe der Stelle zurück** (eine geänderte
Aussage ist nicht mehr „freigegeben"), lässt nur den `schreibagent` anker-genau ändern und prüft die
betroffenen Stellen neu. So bleibt die Beleg-Integrität auch nach Überarbeitungen erhalten.

## 5. Zwei Durchgänge über die Quellen

- **Durchgang 1 (breit, `quellen-scanner`):** Was ist das für eine Quelle, was deckt sie ab? → Mapping
  in Register und `quellen-landkarte.md`. Findet Lücken → `suchauftraege.md`.
- **Durchgang 2 (gerichtet, `exzerpt-agent`):** Erst wenn ein Claim-Evidence-Plan freigegeben ist
  (TOR 3), wird **zielgerichtet** nach Belegstellen für die konkreten Claims gesucht. So wird nicht
  alles vorab exzerpiert, sondern nur das, was die Argumentation tatsächlich braucht.

## 6. Ausgabe-Pipeline

Markdown ist das Arbeitsformat (diff-bar, agent-freundlich). `/build-final` ruft als **ersten Schritt
zwingend** `validate-citations.py`; nur bei `exit 0` baut Pandoc. Ehrlich eingeordnet ist das ein
**Workflow-Gate** (die Reihenfolge im Skill), kein OS-Zwang — ein direkter `pandoc`-Aufruf außerhalb des
Skills überginge es. Wer eine unumgehbare Schranke braucht, ergänzt den in §9 genannten PreToolUse-Hook
auf den finalen Pandoc-Befehl. Pandoc erzeugt mit `--citeproc`, der
gewählten CSL-Datei und einer `reference.docx` ein Word-Dokument. Danach endet die Automatisierung:
Feinformatierung (Verzeichnisse, Layout, Deckblatt) macht der Mensch in Word. Diese **Einbahn-Übergabe**
ist bewusst — zurück nach Markdown wird nicht synchronisiert.

## 7. Portabilität / neue Arbeit

Das Repo ist Vorlage. Für eine neue Arbeit: klonen, `projekt/` auf die Template-Stände zurücksetzen
(siehe `README.md`), `/vorgaben` und `/stilprofil` neu ausführen. Maschine (`.claude/`, Docs) bleibt
unverändert und profitiert von Verbesserungen über alle Arbeiten hinweg.

## 8. Bewusste Nicht-Ziele

- Kein automatisches Web-Retrieval von Quellen (Halluzinations- und Rechtsrisiko; Mensch sucht).
- Kein automatisches Überschreiben des Haupttexts durch Prüfagenten.
- Keine automatische Word-Feinformatierung.
- Keine eigene KI-Nutzungs-Doku-Pflicht für die Agents — sie entsteht aus Git-History und
  `decisions.md`.

## 9. Spätere Erweiterungen (optional)

- Optionaler PreToolUse-Hook auf den finalen Pandoc-Befehl als unumgehbares Hard-Gate.
- `SubagentStop`-Hook, der neu eingeführte Nicht-`CITABLE`-Schlüssel meldet.
- Konkurrierende Gutachter via **Agent Teams** — *aktuell nicht verwendet*. Das System nutzt **parallele
  Subagents** (laufen ohne Aktivierung). „Agent Teams" ist ein separates, experimentelles Feature und
  müsste erst per `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` (settings.json/Umgebung) eingeschaltet werden.
- Methodik-Mini-Modul für empirische Arbeiten.
