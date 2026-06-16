---
name: neue-arbeit
description: Setzt projekt/ auf den leeren Vorlagen-Stand zurück, um mit derselben Maschine eine neue Arbeit (z. B. eine Hausarbeit) zu beginnen. Sichert den alten Stand vorher, fragt vor dem Löschen nach und stellt die Template-Dateien wieder her, damit nichts aus der vorherigen Arbeit (Stilprofil, Vorgaben, Register) mitwandert.
disable-model-invocation: true
allowed-tools: Bash, Read, Write, Glob
---

# /neue-arbeit — projekt/ für eine neue Arbeit zurücksetzen

Ziel: die **Maschine** (`.claude/`, Docs) behalten, den **Inhalt** (`projekt/`) leeren — deterministisch
und ohne Reste der vorherigen Arbeit. Dieser Skill ist destruktiv, darum: erst sichern, dann fragen,
dann zurücksetzen.

## Ablauf

1. **Lage prüfen & warnen.** Lies `projekt/status.md`. Fasse zusammen, was vorhanden ist (Phase,
   Kapitel, Quellenzahl). Weise klar darauf hin, dass `/neue-arbeit` den gesamten `projekt/`-Inhalt
   zurücksetzt.
2. **Bestätigung einholen (Pflicht-Halt).** Frage ausdrücklich: *„Soll ich den aktuellen Stand sichern
   und `projekt/` für eine neue Arbeit leeren?"* **Erst nach klarem Ja weiter.**
3. **Sicherung.** Kopiere den kompletten Ordner `projekt/` nach `projekt-archiv-<JJJJ-MM-TT>/` (bei
   bestehendem Namen Suffix `-2` usw.). Dieser Archivordner ist über `.gitignore` ausgenommen bzw. wird
   nicht eingecheckt — die alten PDFs in `sources/` bleiben so lokal erhalten.

   ```bash
   cp -r projekt "projekt-archiv-$(date +%F)"
   ```
4. **Inhalts-Ordner leeren** (Dateien entfernen, Ordner und etwaige `.gitkeep` behalten):
   - `projekt/sources/` · `projekt/chapters/` · `projekt/reviews/` ·
     `projekt/research/exzerpte/` · `projekt/build/out/` · `projekt/stilreferenzen/`
   - in `projekt/planning/argumentation/` **nur** `kapitel-*.md` (die `VORLAGE-kapitel-XX.md` behalten)
5. **Tracked Template-Dateien zurücksetzen.** Stelle den leeren Vorlagen-Stand wieder her. Robust und
   deterministisch über Git (die pristinen Vorlagen liegen in der History):

   ```bash
   git checkout -- projekt/status.md projekt/planning/forschungsfrage.md \
     projekt/outline/gliederung.md projekt/research/quellen-register.csv \
     projekt/research/claim-register.csv projekt/research/suchauftraege.md \
     projekt/research/quellen-landkarte.md projekt/build/literatur.bib
   ```

   Greift `git checkout` nicht (Datei wurde nie committet oder History fehlt), schreibe den
   Vorlagen-Stand direkt:
   - `quellen-register.csv` → nur die Kopfzeile
     `key,autor,jahr,auflage,titel,typ,datei,relevanz,status,geprueft_von,notiz`
   - `claim-register.csv` → nur die Kopfzeile
     `claim_id,kapitel,claim,quelle_key,beleg_typ,seite,zitat_kurz,status`
   - `literatur.bib` → den Kommentar-Header (kein echter Eintrag)
   - `forschungsfrage.md` / `gliederung.md` / `status.md` → ihre Struktur mit `TBD`-Platzhaltern
     (Werte zurück auf `TBD`, keine Inhalte der alten Arbeit)
6. **Generierte Setup-Dateien entfernen.** Lösche `projekt/vorgaben.md` und `projekt/stilprofil.md`,
   falls vorhanden — sie gehören zur **alten** Person/Hochschule und werden für die neue Arbeit per
   `/vorgaben` und `/stilprofil` neu erzeugt. (Im Archiv bleiben sie erhalten.) `projekt/decisions.md`
   ebenfalls auf einen leeren Stand bringen.
7. **Optionale Build-Reste.** `projekt/build/stil.csl` und `projekt/build/reference.docx` stammen aus
   den Hochschulvorgaben — frage den Menschen, ob sie für die neue Arbeit weiterverwendet oder ersetzt
   werden.
8. **Melden.** Bestätige: Sicherung unter `projekt-archiv-<datum>/`, `projekt/` ist im Vorlagen-Stand.
   Nenne den nächsten Schritt: `/vorgaben` mit dem Leitfaden der neuen Arbeit (Schritt 1 des Workflows).

## Hinweise

- **Nichts geht verloren:** Der alte Stand liegt vollständig im Archivordner. Erst wenn der Mensch ihn
  nicht mehr braucht, kann er ihn manuell löschen.
- Dieser Skill ändert **nie** die Maschine (`.claude/`, `CLAUDE.md`, `docs/`) — nur `projekt/`.
