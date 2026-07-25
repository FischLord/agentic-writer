---
name: ueberarbeiten
description: Editiert ein bereits geschriebenes Kapitel sicher — klassifiziert die Änderungstiefe, lässt nur den schreibagenten anker-genau ändern, setzt betroffene Claims auf OFFEN, stuft eine etwaige TOR-4-Freigabe zurück und prüft die geänderten Stellen neu. Für gezielte Änderungen an bestehendem Text (nicht für die Erstfassung — dafür /kapitel).
disable-model-invocation: true
argument-hint: <kapitelnummer> "<was geändert werden soll>"
---

# /ueberarbeiten — ein bestehendes Kapitel sicher ändern

Du bist der **Orchestrator** in der Hauptsession. Dieser Skill ändert Text, der schon existiert —
ohne die Beleg-Integrität zu verlieren. Den Haupttext schreibt **nur** der `schreibagent`. Die
Claim-Anker `<!-- claim: KNN-Cxx -->` sind dabei dein Kompass: Sie sagen, welcher Beleg an welcher
Stelle hängt.

Ziel: `$ARGUMENTS` (Kapitel + gewünschte Änderung; fehlt etwas, erfragen). Der Wunsch darf ein
**Unterkapitel** benennen („Unterkapitel 2.1: …"); die Claim-Anker grenzen die betroffene Stelle
ohnehin punktgenau ab — ein eigenes Unterkapitel-Tor gibt es nicht, TOR 4 bleibt auf Kapitelebene.

## Ablauf

1. **Stand lesen.** Lies `projekt/status.md` und das Zielkapitel in `projekt/chapters/`. Stelle fest,
   ob das Kapitel bereits **TOR 4** (freigegeben) ist — dann ist eine inhaltliche Änderung eine
   bewusste Wiedereröffnung.
2. **Änderungstiefe klassifizieren** (und dem Menschen kurz benennen):
   - **Kosmetik** (Tippfehler, Wortstellung ohne Bedeutungsänderung) → keine Claims betroffen.
   - **Inhaltlich** (Aussage wird umformuliert/verschoben/gekürzt) → die an der Stelle verankerten
     Claims müssen neu geprüft werden.
   - **Neue belegpflichtige Aussage** → braucht einen **neuen Claim** mit Beleg: erst Plan-Eintrag
     (Mini-TOR-3, vom Menschen freigeben), dann Exzerpt, dann Text. Kein Beleg wird erfunden.
3. **Bei inhaltlicher Änderung: TOR 4 zurückstufen.** Setze in der Kapiteltabelle von `status.md` die
   TOR-4-Spalte des Kapitels auf `↩ Überarbeitung` (mit Datum/Notiz). Die alte Freigabe gilt für die
   geänderten Stellen nicht mehr.
4. **schreibagent beauftragen (anker-genau).** Übergib ihm: das Kapitel, die konkrete Änderung, die
   betroffenen `claim_id`s (aus den Ankern der Textstelle). Er ändert **nur** das Verlangte, pflegt die
   Anker (setzen/entfernen) und setzt inhaltlich berührte Claims im `claim-register.csv` auf `OFFEN`.
   Bei einer neuen Aussage ohne freigegebenen Claim schreibt er sie **nicht**, sondern meldet sie zurück.
5. **Neue/zurückgesetzte Claims belegen (falls nötig).** Für `OFFEN`-Claims an den geänderten Stellen
   starte gerichtete `exzerpt-agent`-Subagenten gegen die `CITABLE`-Quelle und trage die Belege ins
   `claim-register.csv` (zurück auf `BELEGT`). Findet sich kein Beleg → Suchauftrag oder Aussage mit dem
   Menschen streichen/entschärfen.
6. **Neu prüfen (gezielt).** Starte den `zitations-pruefer` über das Kapitel (Anker-/Drift-Prüfung);
   bei Bedarf auch `roter-faden` (wenn sich Argumentation/Übergänge verschoben haben). Berichte nach
   `projekt/reviews/`. **BLOCKED** → zurück zu Schritt 4.
7. **Stil/Authentizität (optional).** Bei größeren inhaltlichen Änderungen `stil-agent`/`authentizitaet`
   wie in `/kapitel` Phase e — danach läuft der `zitations-pruefer` erneut (Belege können driften).
8. **Erneute Freigabe — TOR 4.** Lege dem Menschen die geänderten Stellen samt Prüfbericht vor. Nach
   Freigabe TOR 4 in `status.md` wieder setzen (Datum) und in `decisions.md` festhalten.

## Regeln

- **Nur der `schreibagent`** ändert `chapters/`. Du selbst (Mensch/Hauptsession) darfst auch direkt
  editieren — dann gilt dieselbe Sorgfalt: betroffene Claims auf `OFFEN`, neu prüfen.
- Eine inhaltliche Änderung **invalidiert** die bisherige TOR-4-Freigabe der Stelle. Nie stillschweigend
  „freigegeben" lassen.
- Kein erfundener Beleg, keine neue Quelle ohne `CITABLE`-Status. Neue Aussagen brauchen einen Claim.
- Vor dem nächsten `/build-final` muss jeder Anker wieder auf einem `BELEGT`-Claim sitzen — sonst
  blockiert `validate-citations.py`.
