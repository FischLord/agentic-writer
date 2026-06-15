---
name: scan-quellen
description: Durchgang 1 der Quellenarbeit. Startet parallele quellen-scanner-Subagenten über die noch nicht gescannten PDFs in projekt/sources/, schreibt die Ergebnisse ins Quellen-Register und die Landkarte und meldet Abdeckungslücken als Suchaufträge. Jederzeit wiederholbar.
disable-model-invocation: true
---

# /scan-quellen — Quellen sichten (Durchgang 1)

Ziel: alle neuen, echten PDFs in `projekt/sources/` erfassen, kartieren und Lücken sichtbar machen.

## Ablauf

1. **Bestandsaufnahme.** Liste die Dateien in `projekt/sources/`. Lies `quellen-register.csv` und
   bestimme, welche Dateien noch **nicht** (oder nur als `NEU`) erfasst sind.
2. **Parallel scannen.** Starte für jede noch nicht gescannte Datei **einen** `quellen-scanner`-Subagenten
   (über das Agent/Task-Tool, mehrere Aufrufe in **einer** Nachricht = parallele Ausführung). Gib jedem
   Agenten genau eine Datei vor. Erwarte je eine Registerzeile (Status `GESCANNT`) plus Kurz-Mapping.
3. **Register schreiben.** Trage die gesammelten Zeilen in `projekt/research/quellen-register.csv` ein
   (Hauptsession darf schreiben; achte auf eindeutige `key`s, vergib bei Kollision Suffixe a/b).
4. **Landkarte aktualisieren.** Pflege `projekt/research/quellen-landkarte.md`: welche Quelle deckt
   welchen Aspekt/welche Unterfrage ab, wo sind Über-/Unterrepräsentationen.
5. **Lücken → Suchaufträge.** Trage erkannte Abdeckungslücken in `projekt/research/suchauftraege.md`
   ein (ggf. den `rechercheplaner`-Agenten für gute Suchstrings hinzuziehen).
6. **Status.** Aktualisiere die Quellen-Zähler in `projekt/status.md`.

## Hinweise

- Setze **niemals** `CITABLE` — das ist Sache von `/`-Aufrufen mit dem `quellenpruefer`-Agenten bzw.
  des Menschen. Scanner liefern höchstens Status `GESCANNT`.
- Wiederhole `/scan-quellen`, sobald der Mensch neue PDFs nachgelegt hat — bereits gescannte Dateien
  werden übersprungen.
- Nächster Schritt nach dem Scan: gescannte, relevante Quellen mit dem `quellenpruefer`-Agenten prüfen
  und (bei Eignung) auf `CITABLE` setzen.
