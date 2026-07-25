# Legende der Register

CSV-Dateien tragen keine Kommentare — hier stehen die Spalten- und Statusbedeutungen.

## `quellen-register.csv` (Ebene 1 — pro Quelle)

| Spalte        | Bedeutung |
|---------------|-----------|
| `key`         | Zitierschlüssel (BibTeX-Key), z. B. `mueller2021`. Muss mit `literatur.bib` übereinstimmen. |
| `autor`       | Nachname(n) bzw. Körperschaft |
| `jahr`        | Erscheinungsjahr |
| `auflage`     | Auflage/Ausgabe, auf die sich die Seitenzahlen beziehen (z. B. `3. Aufl. 2019`). **Verschiedene Auflagen → verschiedene Seiten.** Leer lassen, wenn nur eine Ausgabe existiert. |
| `titel`       | Kurztitel |
| `typ`         | `monografie` / `artikel` / `sammelband` / `bericht` / `online` / … |
| `datei`       | Dateiname in `sources/` (oder leer, falls noch nicht vorhanden) |
| `relevanz`    | `hoch` / `mittel` / `niedrig` (Einschätzung des Scanners) |
| `status`      | Lebenszyklus, siehe unten |
| `geprueft_von`| Wer den Status zuletzt gesetzt hat (`quellenpruefer` / `mensch`) |
| `notiz`       | Freitext |

**Status-Lebenszyklus:** `NEU → GESCANNT → GEPRUEFT → CITABLE` oder `VERWORFEN`.
- `NEU` — im Register vermerkt, noch nicht gelesen.
- `GESCANNT` — Durchgang 1: überflogen und kartiert (`quellen-scanner`).
- `GEPRUEFT` — Metadaten stimmen, **Volltext liegt vor und wurde inhaltlich geprüft** (`quellenpruefer`).
- `CITABLE` — als zitierfähig freigegeben. Nur `quellenpruefer` oder der Mensch dürfen das setzen; nur
  `CITABLE`-Quellen dürfen im Text zitiert werden.
- `VERWORFEN` — ungeeignet (Begründung in `decisions.md`).

## `claim-register.csv` (Ebene 2 — pro Behauptung)

| Spalte       | Bedeutung |
|--------------|-----------|
| `claim_id`   | eindeutige ID, z. B. `K02-C03` (Kapitel 2, Claim 3). **Ein Namespace pro Kapitel** — es gibt kein `K02.1-…`; die Unterkapitel-Zuordnung steht in der Spalte `unterkapitel`. |
| `kapitel`    | Kapitelnummer/-datei |
| `unterkapitel` | optionales Unterkapitel, in dem der Claim sitzt (z. B. `2.1`). Leer = auf Kapitelebene. Erlaubt unterkapitelweises Schreiben/Prüfen, ohne den Claim-Namespace aufzuspalten (siehe CLAUDE.md §2). |
| `claim`      | die Behauptung in einem Satz |
| `quelle_key` | belegende Quelle (`key` aus dem Quellen-Register) |
| `beleg_typ`  | `direkt` (wörtl. Zitat) / `indirekt` (Paraphrase) / `daten` / `sekundaer` (zitiert nach einer anderen Quelle) |
| `seite`      | Seiten-/Abschnittsangabe der Belegstelle (bezogen auf die `auflage` im Quellen-Register) |
| `zitat_kurz` | kurzer Originalbeleg/Paraphrase-Stütze |
| `status`     | `OFFEN` / `BELEGT` / `UNCERTAIN` |

- Ein Claim mit `UNCERTAIN` darf **nicht** in den finalen Text. `validate-citations.py` arbeitet auf
  Quellen-Granularität (im Text steht keine `claim_id`): Ein zitierter Schlüssel **muss mindestens
  einen `BELEGT`-Claim** haben (sonst Build-Fehler „unbelegt zitiert"); trägt er daneben noch `OFFEN`-
  oder `UNCERTAIN`-Claims, gibt es eine **Warnung** mit Prüfauftrag an den `zitations-pruefer`. Die
  inhaltliche Zuordnung „diese Textstelle ↔ dieser Claim" leistet der `zitations-pruefer`, nicht das
  Skript.
- **Belege sind nie „write-once":** Wird die zugehörige Textstelle inhaltlich umformuliert, verschoben
  oder gekürzt, fällt der Claim zurück auf `OFFEN` und wird neu geprüft (der `zitations-pruefer` läuft
  nach jeder Überarbeitung erneut).
- `sekundaer` heißt: Die Primärquelle liegt **nicht** als Datei vor; belegt wird „zitiert nach" der
  tatsächlich vorliegenden Quelle. Eine nicht vorliegende Primärquelle wird nie als direkt gelesen
  ausgegeben.

## Claim-Anker im Kapiteltext

Im Kapitel-Markdown steht direkt nach jeder belegten Aussage ein unsichtbarer Anker, der die
Textstelle mit ihrem Claim verbindet:

```markdown
Die Maßnahme senkt die Quote deutlich [@mueller2021, S. 12].
<!-- claim: K03-C07 -->
```

- Mehrere Claims an einer Stelle: `<!-- claim: K03-C07, K03-C08 -->`.
- Es ist ein **HTML-Kommentar** → im DOCX-Export unsichtbar, stört das Lesen nicht.
- **Nur der `schreibagent`** setzt und pflegt die Anker. Beim Editieren erkennt das System am Anker,
  welcher Claim betroffen ist, setzt ihn auf `OFFEN` und prüft gezielt nur diesen neu.
- `validate-citations.py` liest die Anker: Jeder angekerte `claim_id` muss im Register existieren und
  Status `BELEGT` haben (sonst Build-Fehler), und ein verwaister Anker (claim_id nicht im Register)
  wird gemeldet.
