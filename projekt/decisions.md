# decisions.md — Menschliche Entscheidungen (Audit-Log)

> Knapper, chronologischer Mitschnitt der wichtigen **menschlichen** Entscheidungen (Tor-Freigaben,
> Richtungswechsel, verworfene Quellen mit Begründung). Nebeneffekt für die KI-Nutzungsdokumentation;
> die Git-History trägt den Rest. Neueste Einträge oben.

| Datum | Tor/Thema | Entscheidung | Begründung (kurz) |
|-------|-----------|--------------|-------------------|
| 2026-07-19 | TOR 1 — Forschungsfrage | Freigegeben; Variante A (modalitätsübergreifender XAI-Überblick) | Testlauf; direkteste Themenentsprechung, sauber in 5 Kapitel zerlegbar, mit Kritik-Kapitel |
| 2026-07-19 | Setup — Vorgaben | Testlauf-Defaults gesetzt (APA 7, ~40 S.) statt echtem Leitfaden | End-to-End-Test ohne reale Hochschulvorgaben |
| 2026-07-19 | TOR 2 — Gliederung | Freigegeben; 7 Kapitel (Systematik/Funktionsweise getrennt) | Empfehlung des Architekten; klarerer roter Faden „erst Ordnung, dann Detail" |
| 2026-07-19 | Quellen — CITABLE | 16 echte OA-PDFs geprüft, alle CITABLE (mit Versions-/Auflagenhinweisen) | grounded gegen Volltext-Extrakte; kanonische XAI-Literatur, alle Kapitel belegt |
| 2026-07-19 | Umgebung — PDF-Lesen | Volltext-Sidecars (`sources/_text/`) als Workaround, da poppler `pdftoppm` fehlt | Read-Tool kann PDFs nicht rendern; Agenten arbeiten am extrahierten Text |
