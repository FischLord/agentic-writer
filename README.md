# agentic-writer

Ein wiederverwendbares **Claude-Code-System zum Schreiben deutschsprachiger wissenschaftlicher
Arbeiten** (Bachelorarbeit, Hausarbeiten, …) als Literaturarbeit. Es strukturiert den Prozess in
klaren Schritten mit vier menschlichen Freigabe-Toren, hält ein zweistufiges Zitationsgedächtnis und
trennt strikt zwischen **einem** schreibenden Agenten und vielen prüfenden.

Die wissenschaftliche Verantwortung bleibt beim Menschen. Details siehe `CLAUDE.md` (Regeln) und
`docs/SPEC.md` (Begründung).

> **Neu hier und nicht technisch?** → Lies **`ANLEITUNG.md`**: eine Schritt-für-Schritt-Bedienung in
> Alltagssprache, ganz ohne Vorkenntnisse. Diese README ist die technische Kurzfassung.

## Was ist was?

- `CLAUDE.md` — die Verfassung (Regeln, Tore, Roster, Zitations-Gesetz). Wird von Claude automatisch gelesen.
- `docs/SPEC.md` — das Warum.
- `.claude/agents/` — 14 Subagenten (ein Schreibagent, der Rest read-only).
- `.claude/skills/` — die Bedienoberfläche: `/vorgaben`, `/stilprofil`, `/scan-quellen`, `/kapitel`, `/preview`, `/build-final`.
- `.claude/hooks/` — `guard-writes.py` (erzwingt Schreibregeln) und `validate-citations.py` (Build-Gate).
- `projekt/` — der Inhalt der **aktuellen** Arbeit. `status.md` zeigt jederzeit, wo es steht.

## Voraussetzungen

- [Claude Code](https://code.claude.com/docs).
- Python 3 (für die Hooks) — vorhanden.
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
5. Echte PDFs in `projekt/sources/` legen, dann `/scan-quellen`.
6. Je Kapitel `/kapitel` ausführen (führt durch **TOR 3** und **TOR 4**).
7. `/preview` für Zwischenstände, am Ende `/build-final` → DOCX in `projekt/build/out/`, dann manuell in Word feinformatieren.

## Eine neue Arbeit beginnen

Das Repo ist zugleich Vorlage. Für eine frische Arbeit die **Maschine behalten** und nur `projekt/`
zurücksetzen:

```bash
# im geklonten Repo
git rm -r --cached projekt            # optional: Inhalte aus Tracking nehmen
rm -rf projekt/research/exzerpte/* projekt/chapters/* projekt/reviews/* \
       projekt/sources/* projekt/build/out/* projekt/stilreferenzen/*
# Register und Planungsdateien auf die Vorlagen-Stände zurücksetzen
#   (leeren Inhalt der Templates wiederherstellen — siehe Git-History des ersten Commits)
```

Danach `/vorgaben` und `/stilprofil` für die neue Arbeit erneut ausführen. `sources/` und
`build/out/` sind ohnehin in `.gitignore`.

## Sicherheits-/Integritätsmechanik (kurz)

- Nur `schreibagent` darf `projekt/chapters/` schreiben — hart erzwungen per PreToolUse-Hook.
- Forschungsfrage und Gliederung dürfen Subagenten nicht schreiben (nur der Mensch).
- Vor dem finalen Build verhindert `validate-citations.py`, dass nicht belegte Behauptungen oder
  nicht zitierfähige Quellen ins Dokument gelangen.
- Parallele Arbeit (PDF-Scan, Prüfer) nutzt normale **parallele Subagents** — **kein „Agent Teams"**
  nötig, nichts zu aktivieren. (Agent Teams wäre nur für die optionale „konkurrierende
  Gutachter"-Erweiterung und müsste separat per `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` aktiviert werden.)
