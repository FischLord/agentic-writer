---
name: kapitel
description: Orchestriert das Schreiben EINES Kapitels durch alle Tore — Claim-Evidence-Plan (TOR 3), gerichtete Exzerpte, Rohfassung durch den schreibagenten, parallele Prüfung, Stil/Authentizität, finale Freigabe (TOR 4). Kern-Workflow. Argument: die Kapitelnummer/-datei.
disable-model-invocation: true
argument-hint: <kapitelnummer oder dateiname>
---

# /kapitel — ein Kapitel durch die Tore führen

Du bist der **Orchestrator** in der Hauptsession. Du rufst Subagenten auf, sammelst ihre Berichte,
schreibst sie nach `projekt/reviews/` und führst den Menschen durch die Tore. Den Haupttext schreibt
**nur** der `schreibagent`.

Zielkapitel: `$ARGUMENTS` (Nummer oder Dateiname; sonst erfragen).

## Voraussetzungen prüfen

Lies `projekt/status.md`. **TOR 1 (Frage)** und **TOR 2 (Gliederung)** müssen freigegeben sein und es
sollten geprüfte (`CITABLE`) Quellen vorliegen. Sonst stoppe und nenne den fehlenden Schritt.

## Phasen

### a) Claim-Evidence-Plan — TOR 3 (wichtigstes Tor)
1. Starte den `argumentation`-Agenten für das Kapitel.
2. Schreibe seinen Vorschlag nach `projekt/planning/argumentation/kapitel-NN.md` (aus der Vorlage).
3. **Lege ihn dem Menschen zur Freigabe vor.** Erst nach ausdrücklicher Freigabe weiter. Halte die
   Freigabe in `projekt/decisions.md` und `status.md` fest.

### b) Gerichtete Exzerpte (Durchgang 2)
Für jeden Claim ohne ausreichenden Beleg: starte **parallel** `exzerpt-agent`-Subagenten (je Claim/Quelle
einen, mehrere in einer Nachricht). Trage ihre Zeilen in `projekt/research/claim-register.csv` ein.
Claims, die `UNCERTAIN` oder ohne Beleg bleiben, **dürfen nicht** in den Text → Suchauftrag anlegen
oder Claim mit dem Menschen streichen.

### c) Rohfassung
Starte den `schreibagent` mit Verweis auf den freigegebenen Plan, die `BELEGT`-Claims, die Exzerpte,
`stilprofil.md` und `vorgaben.md`. Er schreibt `projekt/chapters/NN-titel.md` (nur er darf das) — inkl.
der Claim-Anker `<!-- claim: KNN-Cxx -->` nach jeder belegten Aussage (Grundlage für spätere
`/ueberarbeiten`-Läufe und die punktgenaue Build-Prüfung).

### d) Prüfung (parallel)
Starte in **einer** Nachricht `zitations-pruefer`, `roter-faden` und `kritischer-gutachter`. Schreibe
jeden Bericht nach `projekt/reviews/kapitel-NN-<rolle>.md`. Ist ein Urteil **BLOCKED**, gib die Befunde
an den `schreibagent` zur Überarbeitung (zurück zu c), bis alle **OK**.

### e) Stil & Authentizität
Starte `stil-agent` und `authentizitaet`. Lass den `schreibagent` (oder den Menschen) die
angenommenen Vorschläge einarbeiten. Normverstöße sind verpflichtend, Stilempfehlungen optional.
Da inhaltliche Umformulierungen Belege verschieben können: Nach dem Einarbeiten läuft der
`zitations-pruefer` **erneut** über die geänderten Stellen. Driftet ein Beleg (Claim ≠ Textaussage),
fällt der Claim auf `OFFEN` zurück → zurück zu (c). Erst wenn alle Belege wieder sitzen, weiter zu TOR 4.

### f) Finale Kapitelfreigabe — TOR 4
Lege dem Menschen das fertige Kapitel samt Prüfberichten vor. Nach Freigabe: `status.md` (Kapiteltabelle,
TOR 4) und `decisions.md` aktualisieren.

## Regeln

- Überspringe kein Tor. Bei jedem menschlichen Tor anhalten und ausdrücklich freigeben lassen.
- Prüf-/Vorarbeitsagenten ändern den Haupttext nicht; nur der `schreibagent` schreibt in `chapters/`.
- Zitiere ausschließlich `CITABLE`-Quellen; keine erfundenen Belege.
