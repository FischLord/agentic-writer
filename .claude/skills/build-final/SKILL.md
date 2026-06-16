---
name: build-final
description: Erzeugt das finale DOCX. Ruft ZUERST validate-citations.py als hartes Gate auf; nur bei Erfolg baut Pandoc mit citeproc, CSL und reference.docx das Abgabedokument. Markiert in status.md die Einbahn-Übergabe an die manuelle Word-Formatierung.
disable-model-invocation: true
allowed-tools: Bash, Read, Glob, Edit
---

# /build-final — Finales Dokument mit Zitations-Gate

Ziel: das abgabereife DOCX bauen — aber nur, wenn alle Belege sauber sind.

## Ablauf

1. **Pandoc prüfen.** `pandoc --version`. Fehlt es, freundlich abbrechen und Installationshinweis geben.
2. **Hard-Gate: Zitationen prüfen.** Führe aus:

   ```bash
   python "$CLAUDE_PROJECT_DIR/.claude/hooks/validate-citations.py"
   ```

   Exit-Code **≠ 0** → **Build sofort abbrechen.** Gib den Fehlerbericht unverändert an den Nutzer
   weiter (nicht belegte `[@key]`, nicht `CITABLE`-Quellen, Schlüssel ohne `BELEGT`-Claim, Platzhalter).
   Beachte auch die **Warnungen** des Validators (zitierte Schlüssel mit noch `OFFEN`/`UNCERTAIN`-Claims)
   und gib sie weiter — sie blockieren nicht, sind aber ein Auftrag an den `zitations-pruefer`. Erst nach
   Behebung erneut versuchen.
3. **Komponenten prüfen.** `projekt/build/literatur.bib`, `projekt/build/stil.csl` und möglichst
   `projekt/build/reference.docx` müssen vorhanden sein. Fehlt CSL oder `.bib`, abbrechen und darauf
   hinweisen (für die Abgabe sind sie nötig).
4. **Bauen.**

   ```bash
   pandoc projekt/chapters/*.md \
     --from=markdown --citeproc \
     --bibliography=projekt/build/literatur.bib \
     --csl=projekt/build/stil.csl \
     --reference-doc=projekt/build/reference.docx \
     -o projekt/build/out/arbeit.docx
   ```
5. **Übergabe markieren.** Trage in `projekt/status.md` ein, dass der finale Build erstellt wurde und
   ab hier die **manuelle Word-Formatierung** beginnt (Einbahn-Übergabe: Änderungen am DOCX werden
   nicht nach Markdown zurückgespielt). Nenne den Pfad `projekt/build/out/arbeit.docx`.

## Regeln

- **Reihenfolge ist Pflicht:** In diesem Ablauf wird ohne `exit 0` von `validate-citations.py` **nicht**
  gebaut. Ehrlich dazu: Das ist eine **Workflow-Regel dieses Skills**, kein technisch unumgehbares Tor —
  ein direkter `pandoc`-Aufruf außerhalb von `/build-final` würde das Gate überspringen. Wer eine harte,
  nicht umgehbare Schranke will, ergänzt den in `docs/SPEC.md` §9 genannten optionalen PreToolUse-Hook
  auf den finalen Pandoc-Befehl. Innerhalb von `/build-final` gilt: Gate zuerst, immer.
- Feinformatierung (Verzeichnisse, Deckblatt, Layout) macht der Mensch in Word.
- `final-qa` sollte vorher gelaufen sein; dieser Skill ersetzt die inhaltliche Abschlussprüfung nicht.
