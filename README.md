# agentic-writer

Ein wiederverwendbares **Claude-Code-System zum Schreiben deutschsprachiger wissenschaftlicher
Arbeiten** (Bachelorarbeit, Hausarbeiten, …) als Literaturarbeit. Es strukturiert den Prozess in
klaren Schritten mit vier menschlichen Freigabe-Toren, hält ein zweistufiges Zitationsgedächtnis und
trennt strikt zwischen **einem** schreibenden Agenten und vielen prüfenden.

Die wissenschaftliche Verantwortung bleibt beim Menschen. Details siehe `CLAUDE.md` (Regeln) und
`docs/SPEC.md` (Begründung).

> **Neu hier und nicht technisch?** → Lies **`ANLEITUNG.md`**: eine Schritt-für-Schritt-Bedienung in
> Alltagssprache, ganz ohne Vorkenntnisse. Diese README ist die technische Kurzfassung.
>
> **Noch weniger technisch — lieber klicken statt tippen?** → `gui/` ist ein lokales Web-Cockpit über
> genau dasselbe System: Doppelklick auf `gui/Cockpit-starten.bat` öffnet eine Weboberfläche im Browser,
> kein Terminal, keine Dateisystem-Bedienung nötig. Details in `gui/LIESMICH.md`. (Nur auf Branches mit
> dem GUI-Feature vorhanden, nicht auf `main`.)

## Was ist was?

- `CLAUDE.md` — die Verfassung (Regeln, Tore, Roster, Zitations-Gesetz). Wird von Claude automatisch gelesen.
- `docs/SPEC.md` — das Warum.
- `.claude/agents/` — 14 Subagenten (ein Schreibagent, der Rest read-only).
- `.claude/skills/` — die Bedienoberfläche: `/vorgaben`, `/stilprofil`, `/scan-quellen`, `/pruefe-quellen`, `/kapitel`, `/ueberarbeiten`, `/preview`, `/build-final`, `/neue-arbeit`.
- `.claude/hooks/` — `guard-writes.py` (erzwingt Schreibregeln) und `validate-citations.py` (Build-Gate).
- `projekt/` — der Inhalt der **aktuellen** Arbeit. `status.md` zeigt jederzeit, wo es steht.
- `gui/` — optionales Web-Cockpit über dasselbe System, für Laien ohne Terminal (siehe oben).

## Voraussetzungen

- [Claude Code](https://code.claude.com/docs).
- Python 3 (für die Hooks) — **als `python` im PATH** (nicht nur `python3`; unter Windows ist `python3`
  oft der Microsoft-Store-Stub, der die Hooks nicht ausführt). Test: `python --version`.
- **`poppler` (liefert `pdftotext`/`pdftoppm`) ODER das Python-Paket `PyMuPDF`** — mindestens eines von
  beiden, damit Agenten PDF-Quellen tatsächlich lesen können (`/scan-quellen`, `/pruefe-quellen`). Ohne
  beides bricht das System bei jeder Quelle sauber mit „technisch nicht lesbar" ab (siehe
  `.claude/scripts/pdf-text-sidecar.py`), statt zu raten — aber es kommt dann nicht voran. Installation
  z. B. `winget install poppler` (Windows) / `brew install poppler` / `apt install poppler-utils`, oder
  `pip install pymupdf`.
- **Pandoc** (für `/preview` und `/build-final`) — separat installieren, z. B.
  `winget install --id JohnMacFarlane.Pandoc` (Windows) bzw. `brew install pandoc` / `apt install
  pandoc`. Die Skills melden freundlich, falls Pandoc fehlt.
- Eine **CSL-Datei** zum geforderten Zitierstil (von `/vorgaben` bestimmt) unter `projekt/build/stil.csl`.
- Optional eine **`reference.docx`** im Hochschul-Look unter `projekt/build/`.

## Loslegen (aktuelle Arbeit)

1. `/vorgaben` ausführen und den Hochschul-Leitfaden bereitstellen → `projekt/vorgaben.md`.
2. Eigene frühere Texte in `projekt/stilreferenzen/` ablegen, dann `/stilprofil` → `projekt/stilprofil.md`.
3. Forschungsfrage erarbeiten lassen → **TOR 1** freigeben.
4. Gliederung erarbeiten lassen → **TOR 2** freigeben.
5. Echte PDFs in `projekt/sources/` legen, dann `/scan-quellen` (mit menschlicher Sichtung am Ende).
6. `/pruefe-quellen` → gescannte Quellen prüfen, nach Bestätigung `CITABLE` setzen und `.bib` füllen.
7. Je Kapitel `/kapitel` ausführen (führt durch **TOR 3** und **TOR 4**).
8. Ein fertiges Kapitel ändern? `/ueberarbeiten <nr> "<was>"` — ändert anker-genau, setzt betroffene Belege auf `OFFEN`, stuft TOR 4 zurück und prüft neu.
9. `/preview` für Zwischenstände, am Ende `/build-final` → DOCX in `projekt/build/out/`, dann manuell in Word feinformatieren.

## Eine neue Arbeit beginnen

Das Repo ist zugleich Vorlage. Für eine frische Arbeit die **Maschine behalten** und nur `projekt/`
zurücksetzen — dafür gibt es den Skill **`/neue-arbeit`**: Er sichert den aktuellen Stand nach
`projekt-archiv-<datum>/` (git-ignored), fragt vor dem Löschen nach und stellt die leeren
Vorlagen-Stände wieder her (Register-Header, `.bib`-Template, `TBD`-Planungsdateien) und entfernt die
personengebundenen Setup-Dateien (`vorgaben.md`, `stilprofil.md`), damit nichts aus der vorherigen
Arbeit mitwandert.

Danach `/vorgaben` und `/stilprofil` für die neue Arbeit erneut ausführen. `sources/`, `build/out/`
und die Archivordner sind in `.gitignore`.

## Sicherheits-/Integritätsmechanik (kurz)

- Nur `schreibagent` darf `projekt/chapters/` schreiben — hart erzwungen per PreToolUse-Hook.
- Forschungsfrage und Gliederung dürfen Subagenten nicht schreiben (nur der Mensch).
- Vor dem finalen Build verhindert `validate-citations.py`, dass nicht belegte Behauptungen oder
  nicht zitierfähige Quellen ins Dokument gelangen.
- Parallele Arbeit (PDF-Scan, Prüfer) nutzt normale **parallele Subagents** — **kein „Agent Teams"**
  nötig, nichts zu aktivieren. (Agent Teams wäre nur für die optionale „konkurrierende
  Gutachter"-Erweiterung und müsste separat per `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` aktiviert werden.)
