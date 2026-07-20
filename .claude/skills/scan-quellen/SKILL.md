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
2. **Volltext-Sidecars sicherstellen.** Führe aus:

   ```bash
   python "$CLAUDE_PROJECT_DIR/.claude/scripts/pdf-text-sidecar.py"
   ```

   (idempotent — überspringt bereits vorhandene Sidecars). Das Skript legt `projekt/sources/_text/<name>.txt`
   an, wo das Read-Werkzeug eine PDF direkt lesen kann, dient das als Fallback für Hosts ohne `pdftoppm`. Für
   PDFs, die laut Ausgabe **fehlgeschlagen** sind: **keinen** `quellen-scanner` dafür starten — dem
   Menschen stattdessen melden, dass diese Quelle technisch nicht lesbar ist (fehlende Textebene, fehlende
   Werkzeuge `poppler`/`PyMuPDF` auf dem Host).
3. **Parallel scannen.** Starte für jede noch nicht gescannte, lesbare Datei **einen** `quellen-scanner`-Subagenten
   (über das Agent/Task-Tool, mehrere Aufrufe in **einer** Nachricht = parallele Ausführung). Gib jedem
   Agenten genau eine Datei vor. Erwarte je eine Registerzeile (Status `GESCANNT`) plus Kurz-Mapping.
4. **Register schreiben.** Trage die gesammelten Zeilen in `projekt/research/quellen-register.csv` ein
   (Hauptsession darf schreiben; achte auf eindeutige `key`s, vergib bei Kollision Suffixe a/b).
5. **Landkarte aktualisieren.** Pflege `projekt/research/quellen-landkarte.md`: welche Quelle deckt
   welchen Aspekt/welche Unterfrage ab, wo sind Über-/Unterrepräsentationen.
6. **Lücken → Suchaufträge.** Trage erkannte Abdeckungslücken in `projekt/research/suchauftraege.md`
   ein (ggf. den `rechercheplaner`-Agenten für gute Suchstrings hinzuziehen).
7. **Sichtung durch den Menschen (Pflicht-Halt).** Lege dem Menschen das Scan-Ergebnis **kompakt zur
   Kontrolle vor und halte an**, bevor irgendetwas als endgültig gilt. Der Scanner liest die PDFs
   autonom und kann sich irren — das wird hier abgefangen, nicht erst später. Zeige pro neu gescannter
   Datei in einer knappen Tabelle:
   - `key`, **Autor/Jahr/Auflage**, Titel, Typ (aus dem Register),
   - die vom Scanner eingeschätzte **Relevanz** und **welchen Aspekt/welche Unterfrage** die Quelle
     laut Landkarte abdeckt,
   - alles, worüber der Scanner **unsicher** war (z. B. Metadaten nicht zweifelsfrei aus dem PDF).

   Frage ausdrücklich: *„Stimmt das so — Metadaten, Auflage, Relevanz, Zuordnung? Soll eine Datei
   anders eingestuft oder verworfen werden?"* Übernimm Korrekturen des Menschen direkt ins Register /
   in die Landkarte (verworfene Quellen → Status `VERWORFEN` + Begründung in `projekt/decisions.md`).
   **Erst nach dieser Bestätigung weitermachen.** (Dies ist kein formales Tor wie TOR 1–4, sondern ein
   leichter Korrektur-Halt; die `CITABLE`-Freigabe folgt separat über den `quellenpruefer`.)
8. **Status.** Aktualisiere die Quellen-Zähler in `projekt/status.md`.

## Hinweise

- Setze **niemals** `CITABLE` — das ist Sache von `/`-Aufrufen mit dem `quellenpruefer`-Agenten bzw.
  des Menschen. Scanner liefern höchstens Status `GESCANNT`.
- Wiederhole `/scan-quellen`, sobald der Mensch neue PDFs nachgelegt hat — bereits gescannte Dateien
  werden übersprungen.
- Nächster Schritt nach dem Scan: gescannte, relevante Quellen mit dem `quellenpruefer`-Agenten prüfen
  und (bei Eignung) auf `CITABLE` setzen.
