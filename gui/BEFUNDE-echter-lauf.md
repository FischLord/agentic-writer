# BEFUNDE — echter Durchlauf (Branch `test/echter-lauf`)

> Live gesammelte UX-/Funktions-Befunde aus dem echten Nachspiel-Durchlauf (Beispiel:
> Bachelorarbeit Grundschulpädagogik, systematisches Review zu kooperativem Lernen).
> Zweck: Backlog. Fixen erfolgt NACH dem Durchlauf, nicht mittendrin. Neue Befunde unten anhängen.

## Setup / Einrichtung

### E-1 [OFFEN] Upload gibt kein Feedback + keine Dateiübersicht + kein Entfernen
Beim Hochladen der Leitfaden-Dokumente (Schritt „Vorgaben"):
- Kein Feedback, ob der Upload erfolgreich war oder fehlschlug.
- Der Nutzer sieht nicht direkt, **welche** Dateien **wo** liegen.
- Es fehlt eine Möglichkeit, eine hochgeladene Datei wieder **zu entfernen**.
**Idee:** nach Upload eine kleine Liste der abgelegten Dateien (Name + Ort) mit Lösch-Knopf und
klarer Erfolgs-/Fehlermeldung.

### E-2 [OFFEN] „Einlesen" startet ohne sofortiges Start-Feedback
Nach dem Klick auf „Einlesen" ist nicht direkt sichtbar, dass etwas läuft — die Lauf-Anzeige oben
rechts ist dezent und leicht zu übersehen. Optik an sich gut, aber es braucht ein sofortiges
„die Agenten starten gerade"-Feedback am Ort der Aktion (nicht nur oben rechts).
(Verwandt mit dem früher gebauten `#lauf-anzeige`/`lokalerLauf`-Platzhalter — greift hier gefühlt zu leise.)

### E-3 [OFFEN / Design] Sessionunabhängiger Live-Zustand verunsichert Laien
Zwei offene Tabs zeigen denselben Lauf live (by design, korrekt). Aber: ein Laie (Zielnutzerin)
könnte dadurch verunsichert werden oder „aus Versehen etwas kaputt machen". Kein akuter Bug —
Frage ist, ob es einen Schutz/eine Beruhigung braucht (z. B. Hinweis „läuft bereits in einem anderen
Fenster", sekundäre Tabs nur-lesend, o. Ä.).

### E-4 [OFFEN] Klärungen einzeln statt gesammelt + fehlender Kontext je Feld
Mehrere offene Rückfragen aus `vorgaben.md` (hier: 3 Stück). Aktueller Ablauf: „Klären" öffnet ein
Chatfeld, der Lauf arbeitet (ok), danach verschwindet die Klär-Zeile **und der Live-Chat** wieder.
- **Idee 1:** alle Klärungen **gesammelt** beantworten (ein Formular, einmal absenden) statt je einen
  eigenen Lauf pro Frage, der die Ansicht wegräumt.
- **Idee 2:** falls einzeln per Dropdown lösbar, **über jedem Feld kurz anzeigen, was zu klären ist**
  (die konkrete Rückfrage als Label), damit man weiß, worauf man antwortet.

## Forschungsfrage (TOR 1) & Gliederung (TOR 2)

### F-1 [OFFEN] Kein Ladeindikator, bis die erste Antwort kommt
Nach „Vorschlag erarbeiten" (Themenfeld) UND nach „Gliederung entwerfen" ist wieder unklar, ob etwas
passiert, bis die erste Ausgabe eintrifft.
**Idee:** ein rotierender Ladekreis mittig in der Bühne, bis die erste Antwort da ist; zusätzlich die
Lauf-Anzeige direkt im Live-Ausgabefeld auf Höhe des „Bereit" auf der gegenüberliegenden Seite.

### F-2 [OFFEN] Live-Ausgabe zeigt halbfertiges Markdown
Im Live-Verlauf erscheint teils gerendertes, teils rohes Markdown — v. a. Überschriften (`###`,
`##`, `####`) und Trennlinien (`---`) werden nicht konvertiert. Tritt bei Forschungsfrage UND
Gliederung auf. (Der zeilenweise `inline`-Renderer deckt Block-Elemente wie Überschriften/HR nicht ab.)

### F-3 [OFFEN] „… ansehen"-Knopf zeigt TBD-Vorlage vor der Freigabe
In der TOR-1-Ansicht öffnet „Forschungsfrage ansehen" ein Dokument voller `TBD`. Grund: der
`forschungsfrage`-Agent ist read-only und schreibt nichts; `forschungsfrage.md` wird erst NACH der
Freigabe (durch die Engine) mit echtem Inhalt gefüllt — vorher steht die leere Vorlage drin. Gleiches
gilt für „Gliederung ansehen" bei TOR 2. Der Knopf ist damit vor der Freigabe sinnlos/irreführend.
**Idee:** Knopf vor der Freigabe ausblenden (oder die reale Antwort aus dem Live-Verlauf zeigen).

### F-4 [OFFEN / Idee] Zweiter Weg für bereits bekannte Forschungsfrage
Wenn die Forschungsfrage schon feststeht (wie in diesem Nachspiel), sollte man das „Frage finden"
überspringen können und die bekannte Frage direkt eingeben — der Agent philosophiert dann nur noch
das Drumherum (Unterfragen, Abgrenzung) aus.

### F-7 [OFFEN] TOR-2-Eingabefeld zu klein
Das Freitextfeld an TOR 2 zeigt nur ~2,5 Zeilen, danach muss man scrollen — für eine ganze Gliederung
zu klein. Höher/größer machen (bzw. auto-wachsend).

## Übergreifend / Dokumente / Token

### D-1 [OFFEN] „Ansehen"-Knöpfe im Dokumente-Reiter nicht rechtsbündig
Die „Ansehen"-Knöpfe hinter Vorgaben/Forschungsfrage (später mehr) sollten rechtsbündig sein, dann
stehen sie gleichauf.

### D-2 [OFFEN] Token-Anzeige: Einheitenwechsel k → M
Sehr große Token-Zahlen werden unhandlich. Ab einer Schwelle von `k` auf `M` umstellen.

### R-1 [OFFEN / Nutzer-Wunsch] Wichtige Zitierstile im Repo mitliefern
Der Nutzer hat das Repo nach `/home/repos` geklont; der CSL-Index zeigt per Default auf einen
Geschwisterordner, der so nicht existiert → man muss erst suchen/hochladen. Wunsch: einen kleinen
Vorrat gängiger CSL-Stile (APA 7, DGPs, Deutsche Zitierweise, Harvard, Chicago, MLA, DIN 1505-2) fest
im Repo ablegen und den Index standardmäßig dorthin zeigen lassen — nur wer einen exotischen Stil
braucht, muss dann noch manuell ran.

## Quellen / Recherche / Scan

### Q-1 [OFFEN] Suchstrings schwer kopierbar
Die Suchaufträge sind nur über den Dokumente-Reiter in der Markdown-Ansicht von `suchauftraege.md`
einsehbar. Die Suchstrings stehen zwar in Backticks, sind aber nicht hervorgehoben, nicht markiert,
nicht einzeln/freistehend → mühsam zu kopieren. **Idee:** Suchstrings einzeln, hervorgehoben, mit
Kopier-Knopf darstellen.

### Q-2 [OFFEN / Idee] Google-Scholar-Direktlinks generieren
Analog zur OpenAlex-Suche könnte das Cockpit aus den Suchstrings direkt Google-Scholar-Such-URLs
bauen (Scholar hat keine offizielle API, aber die Such-URL lässt sich zusammensetzen). Schema (vom
Nutzer geliefert): `https://scholar.google.com/scholar?hl=de&as_sdt=0%2C5&q=<url-encoded query>&btnG=`.
Reine Vorschlagsschicht (extern öffnen, nichts automatisch herunterladen — Grundgesetz 3).

### Q-3 [OFFEN / Idee] Große PDFs auf mehrere Scanner-Sessions aufteilen
Zur Qualitätssteigerung große Quellen nicht einem einzigen Scanner-Agenten geben, sondern aufteilen
(z. B. 25 Seiten pro Agent bei einem 100-Seiten-Dokument). (Berührt Q-5: der 963-KB-Sidecar allein
ist ~250k Token.)

### Q-4 [OFFEN / Idee] Vor-Entlastung für spätere Agenten
Beim Scannen bereits eine leichte Zusammenfassung/Markierung der wichtigen Stellen je Seitенbereich
erzeugen („auf Seite 3–4 finden sich diese Themen …"), damit spätere Agenten (Exzerpt, Schreib)
schneller/gezielter arbeiten.

### Q-5 [BEHOBEN] `/scan-quellen` bricht durch Token-Wächter ab (Fehlalarm)
10 echte PDFs in `projekt/sources/` abgelegt, `/scan-quellen` gestartet → nach ~3 min Abbruch mit
Laienmeldung „lief ungewöhnlich lange … Endlosschleife". Zweiter Versuch identisch. `runs.json`
zeigt die wahre Ursache: **Token-Deckel `MAX_TOKENS_PRO_TURN` (4,0 Mio.) überschritten** — der
`neuerLoopWaechter()` in `gui/server/engine.mjs` summiert alle 10 parallelen `quellen-scanner` eines
Turns **plus `cache_read_input_tokens`** (stream.mjs zählt Cache-Lese-Token voll als input). Kein
inhaltlicher Fehler, keine Oszillation — legitimer paralleler Scan großer Sidecars trifft einen
Deckel, der für *einen* schleifenden Agenten gedacht ist. Blockiert den Durchlauf.

**Fix (beide empfohlenen Maßnahmen kombiniert):**
1. **Cache-Lese-Token aus dem Wächter-Budget herausgenommen.** `stream.mjs` liefert am usage-Ereignis
   jetzt zusätzlich `inputUncached` (uncached input + cache_creation, **ohne** cache_read) und
   `cacheRead`. Der Wächter zählt nur noch `inputUncached + output` als *reale Arbeit*. Die
   Kosten-/Token-**Anzeige** (Live-Zähler, `modelUsage`, Historie) bleibt unverändert cache-inklusiv
   (`input` unberührt) — die neuen Felder sind reine Wächter-Größen.
2. **Budget pro Subagent statt global pro Turn.** Das usage-Ereignis trägt jetzt `subagent`
   (= `parent_tool_use_id`, je Subagenten-Instanz eindeutig); `neuerLoopWaechter()` führt die
   Token-Summe pro Schlüssel (Haupt-Turn unter `__haupt__`). Ein 10-fach-Fanout hat 10 getrennte
   Budgets; ein echter Runaway *innerhalb eines* Agenten reißt den Deckel weiterhin.

`MAX_TOKENS_PRO_TURN` blieb bei 4,0 Mio. (nicht bloß hochgesetzt). Regressionstests in
`gui/server/engine.test.mjs` (Fanout mit 45 Mio. cache_read → kein Alarm; zwei Subagenten je 3 Mio.
real → kein Alarm; ein Subagent 6 Mio. real → Alarm) und `gui/server/stream.test.mjs` (neue Felder,
`input` bleibt cache-inklusiv). `cd gui && npm test` grün (347 Tests).
→ Ursprünglicher Fix-Prompt: `gui/FIX-PROMPT-scan-tokenwaechter.md`. NICHT Teil dieses Fixes (bleibt
Backlog Q-3): große Einzel-PDFs auf mehrere Scanner-Sessions splitten.
