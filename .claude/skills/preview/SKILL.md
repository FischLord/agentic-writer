---
name: preview
description: Erzeugt mit Pandoc ein DOCX des aktuellen Standes der Kapitel — ohne harte Zitations-Gates —, damit der Nutzer ein echtes Dokument statt rohes Markdown liest. Prüft, ob Pandoc installiert ist, und meldet fehlende Komponenten freundlich.
disable-model-invocation: true
allowed-tools: Bash, Read, Glob
---

# /preview — Vorschau-DOCX des aktuellen Standes

Ziel: schnell ein lesbares Word-Dokument aus dem aktuellen Kapitelstand bauen. **Ohne** harte Gates —
für Zwischenstände gedacht (auch unfertige Kapitel).

## Ablauf

1. **Pandoc prüfen.** Führe `pandoc --version` aus. Fehlt Pandoc, brich freundlich ab und weise auf die
   Installation hin (z. B. `winget install --id JohnMacFarlane.Pandoc`, `brew install pandoc`,
   `apt install pandoc`). Nichts weiter tun.
2. **Eingaben sammeln.** Kapitel in `projekt/chapters/` in numerischer Reihenfolge (`NN-*.md`).
   Optionale Komponenten: `projekt/build/literatur.bib`, `projekt/build/stil.csl`,
   `projekt/build/reference.docx`. Fehlt eine, weise darauf hin und baue ohne sie weiter.
3. **Bauen.** Beispielaufruf (vorhandene Optionen einsetzen, fehlende weglassen):

   ```bash
   pandoc projekt/chapters/*.md \
     --from=markdown --citeproc \
     --bibliography=projekt/build/literatur.bib \
     --csl=projekt/build/stil.csl \
     --reference-doc=projekt/build/reference.docx \
     -o projekt/build/out/vorschau.docx
   ```
4. **Melden.** Nenne den Pfad des erzeugten DOCX (`projekt/build/out/vorschau.docx`) und etwaige
   Warnungen (fehlende `.bib`/CSL, unaufgelöste `[@key]`). Ändere keine Quell- oder Registerdateien.

## Hinweise

- Dies ist **kein** Qualitätsnachweis. Der prüfende, blockierende Build ist `/build-final`.
- `projekt/build/out/` ist git-ignored — Vorschauen werden nicht eingecheckt.
