# Legende der Register

CSV-Dateien tragen keine Kommentare — hier stehen die Spalten- und Statusbedeutungen.

## `quellen-register.csv` (Ebene 1 — pro Quelle)

| Spalte        | Bedeutung |
|---------------|-----------|
| `key`         | Zitierschlüssel (BibTeX-Key), z. B. `mueller2021`. Muss mit `literatur.bib` übereinstimmen. |
| `autor`       | Nachname(n) bzw. Körperschaft |
| `jahr`        | Erscheinungsjahr |
| `titel`       | Kurztitel |
| `typ`         | `monografie` / `artikel` / `sammelband` / `bericht` / `online` / … |
| `datei`       | Dateiname in `sources/` (oder leer, falls noch nicht vorhanden) |
| `relevanz`    | `hoch` / `mittel` / `niedrig` (Einschätzung des Scanners) |
| `status`      | Lebenszyklus, siehe unten |
| `geprueft_von`| Wer den Status zuletzt gesetzt hat (`quellenpruefer` / `mensch`) |
| `notiz`       | Freitext |

**Status-Lebenszyklus:** `NEU → GESCANNT → GEPRUEFT → CITABLE` oder `VERWORFEN`.
Nur `quellenpruefer` oder der Mensch dürfen `CITABLE` setzen. Nur `CITABLE`-Quellen dürfen im Text
zitiert werden.

## `claim-register.csv` (Ebene 2 — pro Behauptung)

| Spalte       | Bedeutung |
|--------------|-----------|
| `claim_id`   | eindeutige ID, z. B. `K02-C03` (Kapitel 2, Claim 3) |
| `kapitel`    | Kapitelnummer/-datei |
| `claim`      | die Behauptung in einem Satz |
| `quelle_key` | belegende Quelle (`key` aus dem Quellen-Register) |
| `beleg_typ`  | `direkt` (wörtl. Zitat) / `indirekt` (Paraphrase) / `daten` |
| `seite`      | Seiten-/Abschnittsangabe der Belegstelle |
| `zitat_kurz` | kurzer Originalbeleg/Paraphrase-Stütze |
| `status`     | `OFFEN` / `BELEGT` / `UNCERTAIN` |

Ein Claim mit `UNCERTAIN` darf **nicht** in den finalen Text. `validate-citations.py` prüft das.
