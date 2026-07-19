# gliederung.md — Gliederung mit Umfangsbudget

> Ergebnis des `gliederung`-Agenten, **freigegeben durch den Menschen (TOR 2)**.
> Diese Datei darf **nur die Hauptsession (Mensch)** schreiben — kein Subagent.

## Status

`FREIGEGEBEN` (2026-07-19, TOR 2) — Variante A, reine Literaturarbeit, 7 Kapitel (getrennte Systematik/Funktionsweise).

## Gesamtbudget

- Zielumfang gesamt (aus `vorgaben.md`): ca. **40 Seiten Fließtext / ≈ 11.000 Wörter**, APA 7, nur Fließtext.
- Kalkulationsbasis ≈ 275 Wörter/Seite; Budgets ±10 %.

## Kapitelstruktur

| Nr. | Kapitel (Arbeitstitel) | Funktion im roten Faden | Budget | Datei |
|-----|------------------------|--------------------------|--------|-------|
| 1 | Einleitung | Führt zum Problem hin, macht die zweigliedrige Frage (Ordnung + Bewertung), Vorgehen und Grenzen explizit. | ~4 S. / ~1.100 W. | `chapters/01-einleitung.md` |
| 2 | Begriffliche und motivierende Grundlagen | Klärt „Erklärbarkeit/Interpretierbarkeit" und „post-hoc", begründet Erklärungsbedarf (Black-Box). *(UF1)* | ~6 S. / ~1.600 W. | `chapters/02-grundlagen.md` |
| 3 | Systematisierung der Post-hoc-Methoden | Entwickelt ein konsistentes Taxonomie-Raster aus den Ordnungsdimensionen der Literatur. *(UF2)* | ~6 S. / ~1.700 W. | `chapters/03-systematik.md` |
| 4 | Funktionsweise der Methodenfamilien | Erklärt die zentralen Familien im Kern vergleichbar, verortet sie in der Taxonomie. *(UF3)* | ~8–9 S. / ~2.400 W. | `chapters/04-funktionsweise.md` |
| 5 | Bewertung der Erklärungsgüte | Systematisiert Gütekriterien/Evaluationsansätze, trägt berichtete Befunde zusammen. *(UF4)* | ~6–7 S. / ~1.800 W. | `chapters/05-bewertung.md` |
| 6 | Grenzen, Risiken und Kritik | Bündelt die kritische Literatur und ordnet ein. *(UF5)* | ~5–6 S. / ~1.500 W. | `chapters/06-grenzen-kritik.md` |
| 7 | Fazit | Verdichtet die Antwort auf beide Frageteile, Limitationen, Ausblick — ohne neue Belege. | ~3–4 S. / ~900 W. | `chapters/07-fazit.md` |

Summe ≈ 11.000 Wörter. Einleitung und Fazit werden **zuletzt** geschrieben.

## Pflichtbausteine je Kapitel

- **Kap. 1 — Einleitung:** Hinführung/Relevanz (NN-Undurchsichtigkeit, EU AI Act als Motivation) · Problemstellung (uneinheitliche Terminologie, getrennte Stränge) · Forschungsfrage & Zielsetzung · Abgrenzung · methodisches Vorgehen (integrative Literatursynthese, Auswahllogik) · Aufbau der Arbeit.
- **Kap. 2 — Grundlagen:** Definition/Abgrenzung Erklärbarkeit vs. Interpretierbarkeit · „post-hoc" vs. „intrinsisch" · Black-Box-Problem · Kontrastfolie interpretierbare Modelle · Zwecke/Adressaten · Zwischenfazit.
- **Kap. 3 — Systematik:** Ordnungsdimensionen (lokal/global, modellagnostisch/-spezifisch, Erklärungsform) · Vergleich bestehender Taxonomien · abgeleitetes eigenes Ordnungsraster · Vorverortung der Familien · Zwischenfazit.
- **Kap. 4 — Funktionsweise:** einheitliches Analyseraster je Familie (Grundidee · Prinzip · Vertreter · Stärken/Schwächen); Familien: gradientenbasierte Saliency, perturbationsbasiert (LIME/SHAP), Surrogat, beispiel-/konzeptbasiert (kontrafaktisch, konzeptbasiert); vergleichende Zusammenschau mit Rückbindung an Kap. 3 · Zwischenfazit.
- **Kap. 5 — Bewertung:** Gütekriterien (Faithfulness, Robustheit, Plausibilität, Verständlichkeit) · Evaluationsansätze (funktional vs. menschzentriert) · berichtete Befunde je Familie · Trade-offs · Zwischenfazit.
- **Kap. 6 — Grenzen/Kritik:** Einordnung/Interpretation · Problemfelder (Disagreement, unfaithful/Sanity-Checks, Manipulierbarkeit, Grundsatzkritik) · Gegenpositionen/Repliken · Limitationen · Zwischenfazit.
- **Kap. 7 — Fazit:** Beantwortung beider Frageteile · Kernergebnisse je Unterfrage · Limitationen · Ausblick · **keine neuen Belege**.

## Argumentationslinie (roter Faden in einem Satz pro Kapitel)

1. NN sind wirkmächtig, aber undurchsichtig — deshalb braucht es Post-hoc-Erklärungen, und die Forschung dazu ist unübersichtlich; das motiviert die zweigliedrige Frage.
2. Wer Post-hoc-Erklärbarkeit ordnen und bewerten will, muss zuerst die Begriffe klären und das Black-Box-Problem verstehen.
3. Die verstreuten Methoden lassen sich entlang weniger Dimensionen zu einem konsistenten Raster ordnen.
4. In dieses Raster eingehängt, werden die zentralen Methodenfamilien in ihrer Funktionsweise vergleichbar.
5. Vergleichbare Methoden lassen sich an gemeinsamen Gütekriterien messen — mit ernüchternden Trade-offs.
6. Die kritische Literatur zeigt systematische Grenzen und stellt das Paradigma teils grundsätzlich infrage.
7. Damit ist beides beantwortet: eine tragfähige Ordnung und eine kritische Güteeinschätzung.

## Schreibreihenfolge

Kap. 2 → Kap. 3 → Kap. 4 (größter Block) → Kap. 5 → Kap. 6 → Kap. 1 Einleitung → Kap. 7 Fazit.

## Belegintensität & benötigte Quellen je Kapitel (Basis für Recherche)

| Kapitel | Belegintensität | Benötigte Quellenarten |
|---------|-----------------|-------------------------|
| 1 | niedrig | 1–2 Motivationsquellen (Relevanz/Regulierung). |
| 2 | mittel | Definitions-/Positions- und Überblicksliteratur (Interpretierbarkeit, Black-Box). |
| 3 | hoch | mehrere Survey-/Taxonomie-Arbeiten (Vergleich der Ordnungsschemata). |
| 4 | sehr hoch | Primärpapiere je Familie (Saliency/Grad-CAM/IG/LRP, LIME, SHAP, Surrogat, kontrafaktisch/konzeptbasiert). |
| 5 | hoch | Evaluations-/Metrik-Literatur (Faithfulness, Robustheit, Sanity-Checks, Evaluationsrahmen). |
| 6 | hoch | Kritik-/Failure-Studien (Disagreement, Manipulierbarkeit, Grundsatzkritik) + Gegenpositionen. |
| 7 | keine neuen Belege | — |

> Recherche-Priorität: Kap. 4 (Primärmethoden), Kap. 5 (Evaluation), Kap. 6 (Kritik); Survey-Literatur bedient Kap. 2/3.
