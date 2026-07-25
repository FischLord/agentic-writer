---
name: kapitel
description: Orchestriert das Schreiben EINES Kapitels durch alle Tore — Claim-Evidence-Plan (TOR 3), gerichtete Exzerpte, Rohfassung durch den schreibagenten, parallele Prüfung, Stil/Authentizität, finale Freigabe (TOR 4). Kern-Workflow. Argument: die Kapitelnummer/-datei; optional ein Unterkapitel (z. B. `3 2.1`), um nur dieses zu schreiben.
disable-model-invocation: true
argument-hint: <kapitelnummer oder dateiname> [unterkapitel z. B. 2.1]
---

# /kapitel — ein Kapitel durch die Tore führen

Du bist der **Orchestrator** in der Hauptsession. Du rufst Subagenten auf, sammelst ihre Berichte,
schreibst sie nach `projekt/reviews/` und führst den Menschen durch die Tore. Den Haupttext schreibt
**nur** der `schreibagent`.

Ziel: `$ARGUMENTS` — die **Kapitelnummer/-datei**, optional gefolgt von einem **Unterkapitel**
(z. B. `3 2.1`). Fehlt das Kapitel, erfragen.

## Voraussetzungen prüfen

Lies `projekt/status.md`. **TOR 1 (Frage)** und **TOR 2 (Gliederung)** müssen freigegeben sein und es
sollten geprüfte (`CITABLE`) Quellen vorliegen. Sonst stoppe und nenne den fehlenden Schritt.

## Unterkapitel-Modus (`/kapitel NN 2.1`)

Wurde ein Unterkapitel mitgegeben, schreibst du **nur dieses** in die bestehende Kapiteldatei — für
große Kapitel, die man Stück für Stück schreibt. Dann gilt ein **verkürzter Ablauf**:

1. **Plan muss stehen.** Der Kapitel-Plan `kapitel-NN.md` muss bereits **freigegeben (TOR 3)** sein. Ist
   er es nicht, stoppe und verweise auf den vollen `/kapitel NN`-Lauf — der Unterkapitel-Modus öffnet
   **kein** TOR 3.
2. **Exzerpte** nur für die noch offenen Claims **dieses Unterkapitels** (Spalte `unterkapitel` im Plan).
3. **schreibagent im Unterkapitel-Modus**: schreibt/ersetzt genau den `## 2.1`-Abschnitt, lässt die
   übrigen Unterkapitel unangetastet, setzt Anker und trägt die Claims mit ihrem `unterkapitel` ein.
4. **Gezielte Prüfung** (`zitations-pruefer`, bei Bedarf `roter-faden`) über das geänderte Unterkapitel.
5. **Kein TOR 4.** Die finale Freigabe deckt später **einmal** das ganze Kapitel ab (Phase f), wenn alle
   Unterkapitel stehen. Aktualisiere `status.md` nur um den Schreibfortschritt, nicht die TOR-4-Spalte.

Ohne Unterkapitel-Argument läuft der vollständige Ablauf unten (das ganze Kapitel).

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
