# decisions.md — Menschliche Entscheidungen (Audit-Log)

> Knapper, chronologischer Mitschnitt der wichtigen **menschlichen** Entscheidungen (Tor-Freigaben,
> Richtungswechsel, verworfene Quellen mit Begründung). Nebeneffekt für die KI-Nutzungsdokumentation;
> die Git-History trägt den Rest. Neueste Einträge oben.

| Datum | Tor/Thema | Entscheidung | Begründung (kurz) |
|-------|-----------|--------------|-------------------|
| 2026-07-20 | Kap. 2 — Lauf abgebrochen | Headless GUI-`/kapitel`-Lauf nach den Reviews wegen Endlosschleife (claim-register, ~8,8 M Token) über die GUI abgebrochen | Kapitel + 3 Reviews (alle OK) lagen bereits vor; Engine konvergierte headless nicht zu TOR 4 → Guard nötig |
| 2026-07-19 | TOR 3 — Claim-Evidence-Plan Kap. 2 | Freigegeben (über die GUI, „Freigeben und weiter"); 12 belegte Claims (C01–C12) + 2 Synthese-Überleitungen, alle Pflichtbausteine abgedeckt, keine Beleg-Lücken | Grundlagen-Kapitel (UF1); Beleglage stichprobenartig gegen Volltexte geprüft |
| 2026-07-19 | TOR 1 — Forschungsfrage | Freigegeben; Variante A (modalitätsübergreifender XAI-Überblick) | Testlauf; direkteste Themenentsprechung, sauber in 5 Kapitel zerlegbar, mit Kritik-Kapitel |
| 2026-07-19 | Setup — Vorgaben | Testlauf-Defaults gesetzt (APA 7, ~40 S.) statt echtem Leitfaden | End-to-End-Test ohne reale Hochschulvorgaben |
| 2026-07-19 | TOR 2 — Gliederung | Freigegeben; 7 Kapitel (Systematik/Funktionsweise getrennt) | Empfehlung des Architekten; klarerer roter Faden „erst Ordnung, dann Detail" |
| 2026-07-19 | Quellen — CITABLE | 16 echte OA-PDFs geprüft, alle CITABLE (mit Versions-/Auflagenhinweisen) | grounded gegen Volltext-Extrakte; kanonische XAI-Literatur, alle Kapitel belegt |
| 2026-07-19 | Umgebung — PDF-Lesen | Volltext-Sidecars (`sources/_text/`) als Workaround, da poppler `pdftoppm` fehlt | Read-Tool kann PDFs nicht rendern; Agenten arbeiten am extrahierten Text |
