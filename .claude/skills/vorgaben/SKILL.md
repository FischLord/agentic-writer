---
name: vorgaben
description: Leitet aus dem Hochschul-Leitfaden die formalen Vorgaben der Arbeit ab und schreibt projekt/vorgaben.md (Zitiersystem→CSL-Wahl, Umfang→Kapitelbudget, Formvorgaben, Eigenständigkeitserklärung). Fragt bei Lücken nach, statt zu raten.
disable-model-invocation: true
---

# /vorgaben — Hochschulvorgaben ableiten

Ziel: `projekt/vorgaben.md` aus dem echten Leitfaden der Hochschule befüllen — die Grundlage für
Zitierstil, Umfangsbudget und Form der gesamten Arbeit.

## Ablauf

1. **Leitfaden finden.** Frage den Nutzer nach dem Hochschul-Leitfaden/der Prüfungsordnung (Datei oder
   Text). Liegt ein Dokument vor (z. B. in `projekt/` abgelegt), lies es vollständig. **Rate nichts** —
   was nicht im Leitfaden steht, wird erfragt.
2. **Extrahieren** und in `projekt/vorgaben.md` eintragen:
   - **Zitiersystem** (z. B. APA 7, Deutsche Zitierweise, Harvard) → leite die passende **CSL-Wahl** ab
     und notiere sie. Weise den Nutzer an, die CSL-Datei unter `projekt/build/stil.csl` abzulegen
     (Quelle: das offizielle CSL-Repository), falls noch nicht vorhanden.
   - **Umfang** (Seiten/Wörter, Zählweise) → als Grundlage für das **Kapitelbudget** in
     `gliederung.md`.
   - **Form** (Schrift, Zeilenabstand, Ränder, Seitenzahlen, geschlechtergerechte Sprache).
   - **Pflichtbestandteile** und **Eigenständigkeits-/KI-Erklärung** (Wortlaut).
   - **Regelung zum KI-Einsatz** und Dokumentationspflicht.
3. **Lücken klären.** Für jeden Punkt ohne klare Quelle: gezielt beim Nutzer nachfragen (nutze die
   AskUserQuestion-Funktionalität bzw. stelle die Fragen direkt), nichts erfinden.
4. **Schreiben & Status.** Aktualisiere `projekt/vorgaben.md`, hake in `projekt/status.md` die
   Setup-Punkte ab (`vorgaben.md erstellt`, ggf. `CSL gewählt`) und nenne offene Punkte.

## Hinweise

- Wird vom Menschen in der Hauptsession ausgeführt; das Schreiben von `vorgaben.md` ist erlaubt.
- Halte dich an die bestehende Struktur von `projekt/vorgaben.md`; ersetze nur Platzhalter.
