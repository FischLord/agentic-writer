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

## Granularität / Struktur

### G-1 [OFFEN / Design-Entscheidung] Unterkapitel als eigene Schreib-/Bearbeitungs-Einheit?
Nutzer-Wunsch: „so granular wie möglich" — Frage, ob man Unterkapitel (2.1, 2.2, …) einzeln
schreiben und bearbeiten lassen kann. **Ist-Stand (ehrlich eingeordnet):**
- **Geplant & vorhanden:** Unterkapitel stehen als **Struktur** in `gliederung.md` (Kapitelstruktur-
  Tabelle: 2.1/2.2/6.1–6.5/7.1–7.3 mit Budget „(in 2)", Datei „—") **plus Pflichtbausteine je
  Unterkapitel**. Das Cockpit zeigt sie als **einklappbaren Baum** (✓/○ „hat Text", Wortzahl) —
  aber **reine Anzeige** (Entscheidung 5. Sitzung, STATUS §6 Punkt 8).
- **So wird geschrieben:** Der `schreibagent` schreibt die **ganze Kapiteldatei** (`chapters/NN-*.md`)
  inkl. ihrer `##`/`###`-Unterabschnitte in einem `/kapitel`-Lauf. Unterkapitel bekommen **keine
  eigene Datei, keinen eigenen Lauf, keine eigene Claim-Namespace** (Claim-IDs sind `KNN` pro
  Kapitel; es gibt keine Claim-/Review-Granularität unterhalb des Kapitels).
- **Bearbeiten heute:** `/ueberarbeiten` ist **anker-genau** — man kann einen einzelnen Abschnitt/
  Absatz eines Unterkapitels gezielt überarbeiten (betroffene Claims fallen auf OFFEN). Ein
  Unterkapitel als **eigenständig freigegebene Einheit (eigenes TOR 4)** gibt es aber nicht.
- **Bewusst so entschieden**, weil Grundgesetz 1 (Struktur top-down) und das Claim-Register auf
  Kapitelebene ankern. Eine echte Unterkapitel-*Einheit* würde Claim-ID-Schema, Anker, `/kapitel`,
  `/ueberarbeiten`, den Tabellen-Guard und die Schreib-Einheit des `schreibagent` berühren.
**Offene Entscheidung:** (a) beim jetzigen Design bleiben (Kapitel = Einheit; Unterkapitel werden
mitgeschrieben, anker-genau editierbar, im Cockpit angezeigt), oder (b) Unterkapitel als echte
Schreib-/Bearbeitungs-Einheit als eigenes Feature scopen. Nicht im laufenden Durchlauf klären.

## Kapazität / Modellzuweisung

### K-1 [BEOBACHTET] Abo-Kapazitätslimit sprengt schon einen einzelnen 10-Quellen-Scan
Nach dem Token-Wächter-Fix (Q-5) lief `/scan-quellen` real durch die Sidecars, wurde aber vom
**Anthropic-Abo-Kapazitätslimit** (5-Stunden-Fenster) gestoppt: `You've hit your session limit ·
resets 5:50pm`. ~3,41 $, 16 Schritte, noch nicht fertig. Bestätigt das in STATUS §4 als „nicht
getestet" markierte Risiko — mit einer Zahl: **ein 10-Quellen-Scan auf Opus reicht.**
**Nebenbefund:** das Read-Werkzeug kappt Sidecars bei **256 KB** — die großen Quellen (409/343/963 KB)
kann ein einzelner Scanner nicht am Stück lesen (verweist auf Q-3, große PDFs aufteilen).

### K-2 [ERLEDIGT] Modellzuweisung angewandt (Teil von STATUS §3)
Nach Messung (K-1) und Nutzer-Entscheidung auf **Sonnet 5** gesetzt (`model: claude-sonnet-5` im
Frontmatter, voller ID wegen Reproduzierbarkeit): `quellen-scanner`, `rechercheplaner`, `stil-agent`,
`authentizitaet`, `roter-faden`. **Auf Opus 4.8 belassen** (beleg-/textkritisch): `quellenpruefer`,
`exzerpt-agent`, `zitations-pruefer`, `argumentation`, `schreibagent`, `kritischer-gutachter`,
`final-qa`. **Nicht Haiku** für den Scanner (entscheidet mit; hat im XAI-Lauf aus dem Gedächtnis
„gescannt"). Senkt Kosten und Kapazitätsverbrauch des Scans ~2–2,5×.

### T-1 [OFFEN] Token-Übersicht: Gesamt-Tokens ≫ Summe der Modell-Zeilen
Beobachtet: „Insgesamt 14583k Token · 12,46 $", aber Modell-Zeilen nur Opus 4181k + Haiku 5k =
4186k. **Kosten-Seite stimmt** (12,45 + 0,01 = 12,46), **Token-Seite nicht** (Δ ≈ 10.400k). Ursache:
`engine.mjs::_trackKosten` schreibt bei `lauf_ende` **auch für fehlgeschlagene Läufe** einen
Historien-Eintrag mit den akkumulierten `inputTokens/outputTokens`, aber `kostenUsd`/`modelle`
bleiben leer, wenn der Lauf vor der SDK-`result`-Message abstürzte (die zwei abgestürzten Opus-Scans).
→ Fehlläufe blähen die Token-**Gesamtsumme** auf, tauchen aber weder in der Kosten- noch in der
Modell-Aufschlüsselung auf. Wirkt widersprüchlich und **verschleiert die real verbrannten Tokens**.
**Idee:** eine Rest-/„ohne Modell-Zuordnung (abgebrochene Läufe)"-Zeile zeigen, damit die
Modell-Aufschlüsselung sichtbar zur Gesamtsumme aufgeht.

### V-1 [OFFEN] Quellen-Register-Ansicht ist rohe CSV
„Quellen-Register ansehen" zeigt `quellen-register.csv` als **rohen Text** (keine Tabelle, keine
Struktur, kaum lesbar). CSV im „Ansehen"-Overlay als echte `<table>` rendern (analog zu den bereits
gerenderten Markdown-Tabellen).

### V-2 [OFFEN] Inline-Code in Backticks nicht hervorgehoben (Landkarte etc.)
Die Quellen-Landkarte ist an sich gut, aber Text in `` `…` `` (Backticks) wird nicht als Code
hervorgehoben. Betrifft auch Suchstrings (vgl. Q-1). Inline-Code-Rendering im Markdown-Renderer
ergänzen/hervorheben.

### V-3 [OFFEN] Live-Verlauf rendert keine Block-Elemente (Tabellen, Überschriften, HR)
Tabellen im Live-Ausgabefenster erscheinen als **rohes Markdown** (`|`-Zeichen). Der Live-Verlauf
nutzt nur den zeilenweisen `inline`-Renderer — Block-Elemente (Tabellen, `##`-Überschriften, `---`)
fehlen. Erweitert F-2.

### V-4 [OFFEN] Sichtungs-Knöpfe „Bestätigen / Änderungen anfordern / Besprechen" — Unterschied unklar
Am Sichtungs-Halt: `tor-frei`=„Bestätigen" (freigeben, weiter), `tor-ablehnen`=„Änderungen anfordern"
(`torEntscheidung(false)` → Agent überarbeitet), `tor-besprechen`=„Besprechen" (öffnet das Chatfeld).
Nutzer-Befund: Unterschied zwischen „Änderungen anfordern" und „Besprechen" nicht erkennbar.
**Idee:** „Änderungen anfordern" sollte ein Textfeld öffnen (WAS ändern), sonst ist es eine blinde
Ablehnung; die Abgrenzung zum freien „Besprechen"-Chat sichtbar machen.

### V-5 [OFFEN] Stehengebliebene Fehlerbox überlebt Reload UND späteren Erfolg
Ein FEHLER-Scan hinterlässt die „✕ Quellen sichten wurde nicht abgeschlossen"-Box; sie bleibt nach
Browser-Reload stehen und wird auch durch einen **späteren erfolgreichen** gleichartigen Lauf nicht
gelöscht (erst ein anderer Lauf-Typ ließ sie verschwinden). Bezug: der F5-Endscreen-Fix war laut
STATUS §2 nur per Regressionstest abgesichert, „noch nicht live nachgestellt" — hier live als noch
fehlerhaft reproduziert. `letzterFehlerRunId`/Fehlerbox beim Start bzw. Erfolg eines neueren Laufs
desselben Typs zurücksetzen.

### V-6 [OFFEN] `search-log.md` einforderbar, aber im Cockpit nicht befüllbar
Der Hinweis „trage deine bisherigen Suchen in `research/search-log.md` ein" erscheint korrekt, sobald
Quellen im Register stehen und das Log leer ist. Aber die Datei ist „vom Menschen gepflegt" und das
Cockpit bietet **nur „Datei ansehen" (read-only)** — kein Formular, kein Chat-Weg, um Suchen
(Datenbank, Suchstring, Treffer, übernommener `key`) einzutragen. Für eine Laiin (Zielnutzerin)
unbedienbar; beim systematischen Review ist dieses Protokoll aber Pflichtinhalt für Kap. 4 (Methodik).
**Idee:** ein einfaches „Suche protokollieren"-Formular (eine Zeile pro Suche) in der Quellen-Karte,
das an `search-log.md` anhängt.

### T-2 [OFFEN / ernst] Agenten-Schreibweg ins Register kann still eine Zeile verlieren
Beim Re-Scan fiel auf: `quellen-register.csv` hatte nur **9 statt 10 Zeilen** — die Zeile
`janker2014` (human-bestätigt VERWORFEN, in `decisions.md`/Landkarte/status.md) war **still verloren**.
Eingegrenzt: der **serverseitige** Korrektur-Weg (`register-schreiben.mjs`) ist robust (RFC-4180-
Quoting, atomar, seriell, ersetzt nur die Zielzeile) — daher **nicht** die Ursache. Verursacher ist
der **Agenten-Schreibweg**: `/scan-quellen` (Schritt 4) und die Status-Änderungen von
`/pruefe-quellen` schreiben das Register **per rohem LLM-Write/Edit** (der `quellenpruefer` ist
read-only, der Orchestrator trägt ein) — ohne den sicheren `serialisiereCsv`-Apparat. Rohe
CSV-Edits über eine Datei mit vielen kommareichen Notiz-Feldern können still eine Zeile droppen.
**Warum ernst:** das Register ist die Wahrheit über Belegbarkeit; ein verlorener VERWORFEN-Eintrag
bricht `validate-citations.py` *nicht* (kein `[@key]` verweist darauf) → er bliebe unbemerkt.
**Positiv:** der Re-Scan hat die Drift selbst per Integritätscheck (PDF-Anzahl ↔ Registerzeilen)
erkannt und die Zeile faithful rekonstruiert. **Idee:** Agenten-Registerschreibungen über einen
validierten Weg (wie `serialisiereCsv`) leiten und/oder einen **deterministischen Integritäts-Guard**
(jede PDF ↔ genau eine Zeile) nach jedem Scan/Prüf-Lauf laufen lassen, statt auf das LLM-Auge zu bauen.
