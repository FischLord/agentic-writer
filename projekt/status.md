# status.md — Wo steht die Arbeit?

> **Einzige Wahrheitsquelle** über den Fortschritt. Jeder Skill-/Agent-Lauf liest diese Datei zuerst
> und aktualisiert sie am Ende. Tore werden hier abgehakt.
>
> **TESTLAUF** (2026-07-19): End-to-End-Test des Systems mit einer Bachelorarbeit als reiner
> Literaturarbeit, Thema Explainable AI / Post-hoc-Erklärungsmethoden. Branch `test/thesis-xai-lauf`.

## Aktuelle Phase

`KAPITEL` <!-- SETUP | FRAGE | GLIEDERUNG | RECHERCHE | KAPITEL | ABSCHLUSS -->

## Tore

- [x] **TOR 1 — Forschungsfrage** freigegeben am: 2026-07-19 (Variante A, modalitätsübergreifender Überblick)
- [x] **TOR 2 — Gliederung** freigegeben am: 2026-07-19 (7 Kapitel, ~11.000 W.)
- [ ] **TOR 3 — Claim-Evidence-Pläne** (pro Kapitel, siehe Tabelle)
- [ ] **TOR 4 — Kapitelfreigaben** (pro Kapitel, siehe Tabelle)

## Setup-Checkliste

- [x] `vorgaben.md` erstellt (Testlauf-Defaults, nicht aus echtem Leitfaden)
- [ ] CSL-Stil gewählt und unter `build/stil.csl` abgelegt (APA 7 vorgesehen)
- [ ] `stilprofil.md` erstellt und bestätigt (`/stilprofil`)
- [ ] `reference.docx` unter `build/` (optional, Hochschul-Look)

## Quellen

- PDFs in `sources/`: 16 (echte OA-PDFs, arXiv/PLOS; Volltext-Extrakte in `sources/_text/`)
- Im Register (`quellen-register.csv`): 16
- Davon `CITABLE`: 16 (alle geprüft, Versions-/Auflagenhinweise in `auflage`)
- Offene Suchaufträge (`suchauftraege.md`): abgedeckt (Kap. 2–6 belegt)

## Kapitel

| Kapitel | Claim-Plan (TOR 3) | geschrieben | geprüft | freigegeben (TOR 4) |
|---------|--------------------|-------------|---------|---------------------|
| 2 — Grundlagen | ✅ 2026-07-19 | ✅ 1424 W., 12 Belege | ✅ 3 Reviews, alle OK | ⏳ TOR 4 offen (Lauf abgebrochen, siehe unten) |

## Nächster Schritt

Kapitel 2 ist **inhaltlich fertig und geprüft** (`chapters/02-grundlagen.md`; alle 3 Prüfberichte OK), TOR 4 wurde aber **nicht erreicht**: Der headless GUI-`/kapitel`-Lauf geriet nach den Reviews in eine **Endlosschleife** auf `claim-register.csv` (Token-Runaway ~8,8 M) und wurde sauber über die GUI abgebrochen (`ABGEBROCHEN`). **Nächster Schritt:** Kapitel 2 manuell an TOR 4 abnehmen (Kapitel + Reviews liegen vor); dann Kap. 3→4→5→6→1→7. **Vor weiteren headless Läufen**: Token-/Schleifen-Budget-Guard in die GUI-Engine (siehe Handoff `gui/TESTLAUF-BEFUNDE.md`).
