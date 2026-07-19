# Claim-Evidence-Plan — Kapitel 2: «Begriffliche und motivierende Grundlagen»

> Ergebnis des `argumentation`-Agenten. **TOR 3** — der Mensch gibt diesen Plan frei, **bevor** der
> `schreibagent` schreibt. Dies ist das wichtigste Tor: Hier wird festgelegt, *was* mit *welchem Beleg*
> behauptet wird.

## Status

`FREIGEGEBEN` (2026-07-19, TOR 3) — durch den Menschen bestätigt.

## Funktion des Kapitels im roten Faden

Klärt die tragenden Begriffe (Interpretierbarkeit vs. Erklärbarkeit; post-hoc vs. intrinsisch) und
begründet über das Black-Box-Problem, **warum** neuronale Netze nachgelagerte Erklärungen brauchen — die
begrifflich-motivierende Basis (UF1), auf der die Systematisierung (Kap. 3) und Bewertung (Kap. 5)
überhaupt erst aufsetzen können.

## Argumentationsschritte → Claims → Belege

Beleglage-Legende: **gedeckt/D2** = passende CITABLE-Quelle vorhanden, gerichtetes Exzerpt in Durchgang 2
nötig · **Synthese** = eigene Überleitung/Roadmap, nicht belegpflichtig · **LÜCKE** = kein CITABLE-Beleg
→ darf nicht in den Text.

| Schritt | Claim (eine Aussage) | claim_id | belegende Quelle(n) (`key`) | Beleglage |
|---------|----------------------|----------|-----------------------------|-----------|
| 1 (Aufbau) | Das Kapitel klärt zuerst die Begriffe, dann das Black-Box-Problem und die Zwecke von Erklärungen; es bereitet die anschließende Systematisierung vor. | — | — | Synthese (Roadmap, kein Beleg) |
| 2 (Def./Abgrenzung) | „Interpretierbarkeit" besitzt in der ML-Forschung keine allgemein akzeptierte formale Definition und wird uneinheitlich verwendet. | `K02-C01` | `lipton2016mythos`, `doshivelez2017rigorous` | gedeckt/D2 (Lipton: „no formal technical meaning"; Doshi-Velez: fehlende Rigorosität) |
| 3 (Def./Abgrenzung) | Die Literatur unterscheidet Interpretierbarkeit (Eigenschaft des Modells selbst) von Erklärbarkeit als nachgelagerter Erklärung; jüngere Systematiken definieren Erklärbarkeit ausdrücklich relativ zu einer Adressatengruppe. | `K02-C02` | `arrieta2020xai`, `lipton2016mythos` | gedeckt/D2 (Arrieta: Definition mit „audience" als Schlüssel; Lipton: Transparenz vs. post-hoc als konkurrierende Notionen) |
| 4 (post-hoc/intrinsisch) | Interpretierbarkeit kann auf zwei konkurrierenden Wegen entstehen: durch Transparenz des Modells selbst (Simulierbarkeit, Zerlegbarkeit, algorithmische Transparenz) oder durch post-hoc erzeugte Erklärungen. | `K02-C03` | `lipton2016mythos` | gedeckt/D2 (Lipton §3.1/§3.2 explizit) |
| 5 (post-hoc/intrinsisch) | Post-hoc-Erklärungen setzen an einem bereits trainierten Modell an, ohne dessen Struktur zu verändern — anders als intrinsisch interpretierbare Modelle, die ihre Erklärung selbst liefern. | `K02-C04` | `lipton2016mythos`, `rudin2019stop`, `arrieta2020xai` | gedeckt/D2 (Rudin: „a second (posthoc) model" vs. „inherently interpretable … faithful"; Arrieta: Unterscheidung transparent/post-hoc) |
| 6 (post-hoc/intrinsisch) | Post-hoc-Erklärungen treten in verschiedenen Formen auf (u. a. verbale Erklärungen, Saliency-/Visualisierungen, beispielbasierte Erklärungen), die spätere Kapitel systematisieren. | `K02-C05` | `lipton2016mythos`, `guidotti2018survey` | gedeckt/D2 (Lipton §3.2 zählt gängige Ansätze auf; Guidotti: Kategorien) — Vorverweis auf Kap. 3/4 |
| 7 (Black-Box) | Neuronale Netze bzw. komplexe ML-Modelle sind Black Boxes: als Funktionen zu komplex, um von Menschen unmittelbar nachvollzogen zu werden. | `K02-C06` | `guidotti2018survey`, `rudin2019stop` | gedeckt/D2 (Rudin: „too complicated for any human to comprehend"; Guidotti: „hide their internals") |
| 8 (Black-Box) | Solche Black-Box-Modelle werden zunehmend in folgenreichen Entscheidungen eingesetzt; ohne Nachvollziehbarkeit drohen unerkannte Verzerrungen und fehlendes Vertrauen. | `K02-C07` | `guidotti2018survey`, `rudin2019stop` | gedeckt/D2 (beide: high-stakes/Bias/Trust; Guidotti: „right to explanation") |
| 9 (Kontrastfolie) | Als Kontrastfolie gelten inhärent interpretierbare Modellklassen (lineare/logistische Modelle, Entscheidungsbäume, regelbasierte Modelle) traditionell als transparent bzw. selbst-erklärend. | `K02-C08` | `lipton2016mythos`, `rudin2019stop`, `guidotti2018survey` | gedeckt/D2 (Lipton: Entscheidungsbäume/lineare Modelle als transparent; Rudin: Beispiele interpretierbarer Modelle) |
| 10 (Kontrastfolie) | Der oft unterstellte Accuracy-Interpretability-Trade-off ist laut kritischer Literatur häufig ein Mythos; für High-Stakes-Entscheidungen wird die Verwendung inhärent interpretierbarer Modelle statt post-hoc erklärter Black Boxes gefordert. | `K02-C09` | `rudin2019stop` | gedeckt/D2 (Rudin Kernthese; als Gegenposition kennzeichnen, greift Kap. 6 vor) |
| 11 (Zwecke/Adressaten) | Erklärbarkeit dient mehreren Zwecken zugleich — u. a. Vertrauen, Fairness-/Bias-Kontrolle, Robustheit sowie Kausalität/Wissensentdeckung und regulatorische Nachvollziehbarkeit. | `K02-C10` | `arrieta2020xai`, `doshivelez2017rigorous`, `guidotti2018survey` | gedeckt/D2 (Arrieta: Impartiality/Robustness/Causality; Doshi-Velez: trust/causality/fairness; Guidotti: right to explanation) |
| 12 (Zwecke/Adressaten) | Der Erklärungsbedarf entsteht dort, wo die Problemformalisierung unvollständig ist; bei vollständig spezifizierten und validierten Aufgaben ist er gering. | `K02-C11` | `doshivelez2017rigorous` | gedeckt/D2 (Doshi-Velez: „incompleteness" als Kernbegründung) |
| 13 (Zwecke/Adressaten) | Was als gute Erklärung gilt, hängt von der Adressatengruppe und dem Anwendungskontext ab (z. B. Entwickler, Endnutzer, Regulierer). | `K02-C12` | `arrieta2020xai`, `doshivelez2017rigorous` | gedeckt/D2 (Arrieta: audience-zentriert; Doshi-Velez: unterschiedliche interpretability needs je Anwendung) |
| 14 (Zwischenfazit) | Zwischenfazit: Begriffe und Motivation sind geklärt; die Vielfalt der post-hoc Erklärungen verlangt nun eine systematische Ordnung (Überleitung zu Kap. 3, UF2). | — | — | Synthese (Überleitung, kein Beleg) |

## Abdeckung der Pflichtbausteine (Kap. 2)

- **Definition/Abgrenzung Erklärbarkeit vs. Interpretierbarkeit** → C01, C02
- **„post-hoc" vs. „intrinsisch"** → C03, C04, C05
- **Black-Box-Problem** → C06, C07
- **Kontrastfolie interpretierbare Modelle** → C08, C09
- **Zwecke/Adressaten** → C10, C11, C12
- **Zwischenfazit** → Schritt 14 (Synthese)
- **Aufbau/Roadmap** → Schritt 1 (Synthese, nicht belegpflichtig)

Alle sechs Pflichtbausteine sind abgedeckt.

## Offene Belege / benötigte Exzerpte (→ Durchgang 2)

Alle belegten Claims (C01–C12) benötigen gerichtete Exzerpte. Empfohlene Zielquellen je Claim:

- `K02-C01`: `lipton2016mythos` (§1/§2: keine formale Definition), `doshivelez2017rigorous` (Motivation/Definitionsproblem).
- `K02-C02`: `arrieta2020xai` (§2.1/§2.2: audience-basierte Definition), `lipton2016mythos` (Transparenz vs. post-hoc).
- `K02-C03`: `lipton2016mythos` (§3.1 Transparenz-Subtypen; §3.2 post-hoc).
- `K02-C04`: `rudin2019stop` (Einleitung: post-hoc-Modell vs. inhärent), `arrieta2020xai`, `lipton2016mythos`.
- `K02-C05`: `lipton2016mythos` (§3.2 Aufzählung), `guidotti2018survey` (Erklärungsformen/Kategorien).
- `K02-C06`: `rudin2019stop` (Black-Box-Definition), `guidotti2018survey` (opaque systems).
- `K02-C07`: `rudin2019stop` (high-stakes), `guidotti2018survey` (Gefahren/Bias/Trust, right to explanation).
- `K02-C08`: `lipton2016mythos` (transparente Modellklassen), `rudin2019stop`, `guidotti2018survey`.
- `K02-C09`: `rudin2019stop` (Trade-off-Mythos; als Gegenposition markieren).
- `K02-C10`: `arrieta2020xai` (Zweckliste), `doshivelez2017rigorous`, `guidotti2018survey`.
- `K02-C11`: `doshivelez2017rigorous` (Incompleteness-Argument).
- `K02-C12`: `arrieta2020xai` (audience), `doshivelez2017rigorous` (application-abhängige Bedürfnisse).

## Bekannte Lücken / fehlende Quellen (→ suchauftraege.md)

- **Keine echten Lücken.** Alle belegpflichtigen Claims sind durch mindestens eine CITABLE-Quelle
  plausibel gedeckt; die Deckung wurde stichprobenartig gegen die Volltexte in `projekt/sources/_text/`
  geprüft (Lipton, Rudin, Guidotti, Doshi-Velez, Arrieta).
- **Hinweise für den `schreibagent`:**
  - C05 und C09 sind bewusste **Vorverweise** auf Kap. 3/4 bzw. Kap. 6 — kurz halten, nicht
    ausargumentieren, um Doppelungen zu vermeiden.
  - Der regulatorische Aspekt (EU AI Act) gehört schwerpunktmäßig in Kap. 1; in C10 nur knapp als einer
    von mehreren Zwecken, gestützt auf `guidotti2018survey`/`arrieta2020xai` (kein separater
    Rechtsquellen-Beleg vorhanden — daher keine eigenständige juristische Aussage).
  - Schritte 1 und 14 sind **ohne Beleg** (Roadmap/Überleitung) — kein Claim-Anker.

**Budget-Check:** 12 belegte Claims + 2 Synthese-Schritte, angemessen für ~1.600 Wörter (~130 Wörter/Claim
inkl. Überleitungen).
