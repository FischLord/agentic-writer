---
name: pruefe-quellen
description: Durchgang 1b der Quellenarbeit. Startet parallele quellenpruefer-Subagenten über die gescannten Quellen, sammelt CITABLE-/VERWORFEN-Empfehlungen samt BibTeX-Einträgen, legt sie dem Menschen zur Bestätigung vor und schreibt erst danach den Status ins Register und die Einträge nach literatur.bib. Brücke zwischen /scan-quellen und /kapitel.
disable-model-invocation: true
---

# /pruefe-quellen — Quellen zitierfähig machen (Durchgang 1b)

Ziel: gescannte Quellen auf wissenschaftliche Zitierfähigkeit prüfen und — nach menschlicher
Bestätigung — auf `CITABLE` setzen. Ohne diesen Schritt hat `/kapitel` keine belegfähigen Quellen und
`/build-final` blockiert. Dieser Skill ist das Gegenstück zu `/scan-quellen`.

## Ablauf

1. **Bestandsaufnahme.** Lies `projekt/research/quellen-register.csv`. Sammle alle Quellen mit Status
   `GESCANNT` (und auf Wunsch des Menschen erneut `GEPRUEFT`, die noch nicht freigegeben sind). Gibt es
   keine, melde das und verweise auf `/scan-quellen`.
2. **Volltext-Sidecars sicherstellen.** Führe aus:

   ```bash
   python "$CLAUDE_PROJECT_DIR/.claude/scripts/pdf-text-sidecar.py"
   ```

   (idempotent — legt fehlende `projekt/sources/_text/<name>.txt` an, Fallback für Hosts ohne `pdftoppm`).
   Für PDFs, die laut Ausgabe fehlgeschlagen sind: keinen `quellenpruefer` dafür starten, sondern dem
   Menschen die technische Unlesbarkeit melden.
3. **Parallel prüfen.** Starte für jede zu prüfende, lesbare Quelle **einen** `quellenpruefer`-Subagenten (über
   das Agent/Task-Tool, mehrere Aufrufe in **einer** Nachricht = parallel). Gib jedem genau eine Quelle
   vor. Erwarte je: Empfehlung **`CITABLE`** oder **`VERWORFEN`** mit Begründung, die aktualisierte
   Registerzeile (inkl. `auflage`, `geprueft_von=quellenpruefer`) und bei `CITABLE` den passenden
   **BibTeX-Eintrag**.
4. **Sichtung durch den Menschen (Pflicht-Halt).** Lege die gesammelten Empfehlungen kompakt vor —
   pro Quelle: `key`, Autor/Jahr/Auflage, Empfehlung, Kurzbegründung, fehlende/`TBD`-BibTeX-Felder.
   Frage ausdrücklich: *„Diese Quellen auf `CITABLE` setzen, diese verwerfen — einverstanden?"*
   Der Mensch ist die finale Instanz für den `CITABLE`-Status (CLAUDE.md §2). **Erst nach Bestätigung
   weiter.**
5. **Register schreiben.** Trage die bestätigten Status (`CITABLE` / `VERWORFEN`) in
   `quellen-register.csv` ein (Hauptsession darf schreiben). Verworfene Quellen mit Begründung in
   `projekt/decisions.md`.
6. **`literatur.bib` füllen.** Übernimm für jede `CITABLE`-Quelle den BibTeX-Eintrag nach
   `projekt/build/literatur.bib` (gleicher `key` wie im Register). Felder, die der `quellenpruefer` als
   `TBD` markiert hat, vom Menschen ergänzen lassen — `TBD` blockiert später den Build.
7. **Status.** Aktualisiere die `CITABLE`-Zähler in `projekt/status.md`.

## Hinweise

- **Nur der `quellenpruefer` oder der Mensch** dürfen `CITABLE` setzen (per Hook abgesichert). Dieser
  Skill bündelt das, ersetzt aber die menschliche Bestätigung nicht.
- Im Zweifel lässt der `quellenpruefer` eine Quelle auf `GESCANNT`/`GEPRUEFT` mit einer Rückfrage —
  dann hier nicht erzwingen, sondern die Rückfrage an den Menschen weitergeben.
- Wiederholbar: nach jedem `/scan-quellen`-Lauf erneut ausführen, sobald neue Quellen `GESCANNT` sind.
- Nächster Schritt: pro Kapitel `/kapitel`.
