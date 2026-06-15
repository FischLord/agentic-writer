---
name: stilprofil
description: Leitet aus den Texten in projekt/stilreferenzen/ ein messbares Stilprofil ab (Satzrhythmus, Fachwortdichte, Person, Konnektoren) und schreibt projekt/stilprofil.md. Legt das Profil dem Nutzer zur Bestätigung/Korrektur vor — keine blinde Imitation.
disable-model-invocation: true
---

# /stilprofil — Stilprofil des Autors ableiten

Ziel: ein **messbares, bestätigtes** Profil des Schreibstils des Autors in `projekt/stilprofil.md` —
Zielvorgabe für den `schreibagent` und Maßstab für den `authentizitaet`-Agent.

## Ablauf

1. **Referenzen prüfen.** Lies die Texte in `projekt/stilreferenzen/`. Fehlen sie, bitte den Nutzer, 2–3
   eigene frühere Texte (möglichst wissenschaftlich) dort abzulegen. Ohne Referenzen kein Profil.
2. **Messen** (objektiv, nicht raten): durchschnittliche Satzlänge und Spannweite, Satzrhythmus
   (Parataxe/Hypotaxe, Passivanteil), Fachwortdichte, Person/Perspektive, Tempus, häufige Konnektoren/
   Überleitungen, Absatzlänge, wiederkehrende Formulierungen.
3. **Anti-Muster** ableiten: Konstruktionen, die der Autor **nicht** verwendet (Basis für den
   `authentizitaet`-Agent).
4. **Eintragen** in `projekt/stilprofil.md` (Status `ENTWURF`).
5. **Bestätigen lassen.** Lege das Profil dem Nutzer vor und bitte um Korrektur/Bestätigung. Trage
   Korrekturen ein und setze den Status auf `BESTÄTIGT (Datum)`. Halte fest, was angepasst wurde.

## Hinweise

- Es geht um **dem Autor näherkommen**, nicht um Imitation einzelner Sätze. Keine Inhalte der
  Referenztexte übernehmen — nur ihre Form.
- Wird in der Hauptsession ausgeführt; Schreiben von `stilprofil.md` ist erlaubt.
