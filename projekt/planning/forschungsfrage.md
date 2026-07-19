# forschungsfrage.md — Forschungsfrage und Abgrenzung

> Ergebnis des `forschungsfrage`-Agenten, **freigegeben durch den Menschen (TOR 1)**.
> Diese Datei darf **nur die Hauptsession (Mensch)** schreiben — kein Subagent (per Hook erzwungen).

## Status

`FREIGEGEBEN` (2026-07-19, TOR 1) — Testlauf des Systems (Bachelorarbeit als reine Literaturarbeit). Scope-Entscheidung: **Variante A** (modalitätsübergreifender Überblick).

## Thema

Erklärbarkeit maschinellen Lernens (Explainable AI / XAI): ein systematisierender Überblick über Post-hoc-Erklärungsmethoden für neuronale Netze.

## Forschungsfrage (Hauptfrage)

**Wie lassen sich etablierte Post-hoc-Erklärungsmethoden für neuronale Netze systematisch ordnen, und anhand welcher Kriterien beurteilt die Forschung ihre Erklärungsgüte?**

Zweigliedrig: (1) eine Systematisierung/Taxonomie der Methoden, (2) eine Bewertung anhand der in der Forschung verwendeten Gütekriterien. Reine Synthese vorhandener Forschung — keine eigene Empirie, kein eigenes Verfahren.

## Unterfragen

1. **Begriff und Motivation:** Was bedeuten „Erklärbarkeit"/„Interpretierbarkeit" und „post-hoc", und warum benötigen neuronale Netze nachgelagerte Erklärungen (Black-Box-Problem, Abgrenzung zu intrinsisch interpretierbaren Modellen)?
2. **Systematisierung:** Entlang welcher Dimensionen ordnet die Literatur Post-hoc-Methoden (lokal/global, modellagnostisch/-spezifisch, Feature-Attribution/beispielbasiert/Surrogat), und welche Methodenfamilien ergeben sich?
3. **Funktionsweise:** Wie arbeiten die zentralen Methodenfamilien im Kern (gradientenbasierte Saliency, perturbationsbasierte Verfahren wie LIME/SHAP, Surrogat- sowie beispiel-/konzeptbasierte Ansätze)?
4. **Bewertung der Erklärungsgüte:** An welchen Kriterien und mit welchen Ansätzen wird Erklärungsqualität beurteilt (Treue/Faithfulness, Robustheit/Stabilität, Plausibilität, Verständlichkeit)?
5. **Grenzen und Kritik:** Welche systematischen Grenzen, Risiken und offenen Probleme dokumentiert die Forschung (Disagreement-Problem, unfaithful/irreführende Erklärungen, Manipulierbarkeit, grundsätzliche Kritik am Post-hoc-Paradigma)?

## Abgrenzung (was die Arbeit NICHT behandelt)

- **Keine eigene Implementierung, kein eigener Benchmark, keine Reproduktion** — reine Literatursynthese; Vergleiche stützen sich ausschließlich auf berichtete Ergebnisse.
- **Kein Vollständigkeitsanspruch:** repräsentative, etablierte Methodenfamilien statt eines erschöpfenden Katalogs.
- **Kein Fokus auf intrinsisch interpretierbare Modelle** (Entscheidungsbäume, lineare/regelbasierte Modelle) — nur als Kontrastfolie.
- **Keine domänenspezifische Vertiefung** (Medizin, Kreditvergabe) über illustrative Beispiele hinaus.
- **Keine juristisch-regulatorische Analyse** (DSGVO, EU AI Act) über eine kurze Motivation hinaus.
- **Keine eigene Nutzer-/HCI-Studie** — Verständlichkeitsaspekte nur, soweit die Literatur sie berichtet.
- **Neuronale Netze im Zentrum**; klassische ML-Modelle nur, wo modellagnostische Methoden sie einschließen.

## Relevanz / Begründung

Neuronale Netze werden zunehmend in folgenreichen Bereichen eingesetzt; ihre Undurchsichtigkeit ist ein reales Problem, und mit dem EU AI Act (2024) steigt der regulatorische Druck auf Nachvollziehbarkeit. Seit ca. 2016 ist die Zahl der Post-hoc-Methoden stark gewachsen (LIME, SHAP, Grad-CAM, Integrated Gradients, LRP), zugleich ist die Terminologie uneinheitlich und die kritische Literatur zur Erklärungsgüte wächst. Die Arbeit leistet eine **Orientierungs- und Integrationsleistung**: die verstreuten Stränge „Funktionsweise" und „Bewertung" konsistent, deutschsprachig und mit klarer Taxonomie zusammenzuführen.

## Erwarteter Beitrag (bei einer Literaturarbeit: welche Synthese/Bewertung)

Ein integrativer, deutschsprachiger, systematisierender Überblick, der (1) eine konsistente Taxonomie der Post-hoc-Methoden bereitstellt, (2) die repräsentativen Familien in ihrer Funktionsweise vergleichbar darstellt und (3) sie mit den dokumentierten Bewertungskriterien und Grenzen verknüpft — als kritische Orientierung für Auswahl und vorsichtige Interpretation von Post-hoc-Erklärungen.
