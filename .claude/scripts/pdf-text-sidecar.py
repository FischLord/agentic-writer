#!/usr/bin/env python3
"""pdf-text-sidecar.py — Volltext-Sidecars fuer PDF-Quellen erzeugen (Befund B-2).

Warum: Das Read-Werkzeug rendert PDF-Seiten ueber `pdftoppm` (poppler). Fehlt es auf dem Host, kann
KEIN Agent eine PDF-Quelle direkt lesen. Im Thesis-Testlauf (siehe gui/TESTLAUF-BEFUNDE.md, B-2) hat
ein Teil der Scanner-Agenten in dieser Lage stattdessen aus dem Modellgedaechtnis "gescannt" — ein
Verstoss gegen Grundgesetz 3 der CLAUDE.md: Quellen werden nie erfunden.

Was: legt fuer jede PDF in projekt/sources/, die noch keinen (nicht-leeren) Sidecar hat,
projekt/sources/_text/<name>.txt an — Volltext per `pdftotext` (bevorzugt) oder PyMuPDF/`fitz`
(Fallback, falls pdftotext auf dem Host fehlt).

Read-only-Agenten (quellen-scanner, exzerpt-agent, quellenpruefer) haben nur Read/Grep/Glob — kein
Bash. Sie koennen diesen Sidecar finden und lesen, aber nicht selbst erzeugen. Darum laeuft dieses
Skript in der Hauptsession bzw. in den Orchestrator-Skills /scan-quellen und /pruefe-quellen, BEVOR
die read-only-Subagenten gestartet werden.

Wiederholbar/idempotent: verarbeitet nur PDFs ohne (oder mit leerem) Sidecar. Eine fehlgeschlagene
Extraktion wird laut gemeldet (stderr + Zusammenfassung), nie still uebersprungen — der Aufrufer
(Skill oder Mensch) muss wissen, welche Quelle technisch ungelesen bleibt.

Aufruf:   python .claude/scripts/pdf-text-sidecar.py
Exit-Code ist immer 0 (auch bei einzelnen Fehlschlaegen) — die Zusammenfassung traegt die Information,
der Aufrufer entscheidet ueber die Konsequenz (z. B. keinen Scanner fuer diese Datei starten).
"""

import shutil
import subprocess
import sys
import threading
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SOURCES = REPO / "projekt" / "sources"
TEXT_DIR = SOURCES / "_text"

# MuPDF ist fuer gelegentliche Endlosschleifen bei kaputten Content-Streams bekannt und bietet keinen
# eingebauten Timeout. Ohne Deckel wuerde ein einziges pathologisches PDF das ganze Skript unbegrenzt
# haengen lassen (nur ein aeusserer Prozess-Timeout wuerde es beenden — dann OHNE jede der unten
# vorgesehenen Fehlermeldungen und ohne dass die noch nicht verarbeiteten PDFs ueberhaupt an die Reihe
# kommen).
PYMUPDF_TIMEOUT_SEKUNDEN = 120


def per_pdftotext(pdf):
    """Text via die pdftotext-CLI (poppler-utils) — bevorzugt, kein Python-Paket noetig."""
    if not shutil.which("pdftotext"):
        return None
    try:
        r = subprocess.run(
            ["pdftotext", "-layout", str(pdf), "-"],
            capture_output=True, timeout=120, check=False,
        )
        if r.returncode == 0 and r.stdout.strip():
            return r.stdout.decode("utf-8", errors="replace")
    except Exception:
        pass
    return None


def _pymupdf_extrahieren(pdf):
    """Der eigentliche, potenziell haengende Extraktionsschritt — nie direkt aufrufen, siehe
    per_pymupdf()."""
    import fitz  # PyMuPDF

    seiten = []
    with fitz.open(pdf) as doc:
        for seite in doc:
            seiten.append(seite.get_text())
    volltext = "\n".join(seiten)
    return volltext if volltext.strip() else None


def per_pymupdf(pdf):
    """Text via PyMuPDF (Paket `fitz`) — Fallback, falls pdftotext auf dem Host fehlt.

    Laeuft in einem eigenen DAEMON-Thread mit Timeout: ein haengender Extraktionsversuch blockiert so
    weder die naechsten PDFs in dieser Sitzung noch den Prozess-Exit am Ende (ein Daemon-Thread haelt
    den Interpreter nicht am Leben) — er wird schlicht als fehlgeschlagen gewertet und der Lauf geht
    weiter."""
    try:
        import fitz  # noqa: F401 -- nur um eine fehlende Installation frueh und sauber zu erkennen
    except ImportError:
        return None

    ergebnis = {}

    def arbeiten():
        try:
            ergebnis["text"] = _pymupdf_extrahieren(pdf)
        except Exception as e:
            ergebnis["fehler"] = e

    thread = threading.Thread(target=arbeiten, daemon=True)
    thread.start()
    thread.join(timeout=PYMUPDF_TIMEOUT_SEKUNDEN)
    if thread.is_alive() or "fehler" in ergebnis:
        return None
    return ergebnis.get("text")


def schreibe_sidecar(ziel, text):
    """Atomar UND tolerant schreiben.

    Tolerant (wie der pdftotext-Pfad, `errors='replace'`): PyMuPDF liefert bei kaputten CMap-/
    ToUnicode-Tabellen gelegentlich Lone-Surrogate-Codepoints, die `write_text(..., encoding='utf-8')`
    mit `errors='strict'` (Default) mit UnicodeEncodeError zum Absturz bringen wuerden — und damit den
    GANZEN Batch abbrechen liessen (alle alphabetisch folgenden PDFs blieben dann still ohne Sidecar
    UND ohne Eintrag in der Fehlgeschlagen-Liste zurueck).

    Atomar (Temp-Datei + Rename, wie gui/server/runs.mjs es fuer runs.json macht): verhindert, dass ein
    von aussen abgebrochener Schreibvorgang eine abgeschnittene, aber nicht-leere Datei hinterlaesst,
    die der Idempotenz-Check (`size > 0`) danach faelschlich fuer immer als vollstaendig haelt."""
    daten = text.encode("utf-8", errors="replace")
    tmp = ziel.with_name(ziel.name + ".tmp")
    tmp.write_bytes(daten)
    tmp.replace(ziel)


def main():
    if not SOURCES.is_dir():
        print(f"Kein Quellordner: {SOURCES}", file=sys.stderr)
        return 0
    TEXT_DIR.mkdir(exist_ok=True)
    pdfs = sorted(SOURCES.glob("*.pdf"))
    if not pdfs:
        print("Keine PDFs in projekt/sources/.")
        return 0

    erzeugt, vorhanden, fehlgeschlagen = [], [], []
    for pdf in pdfs:
        ziel = TEXT_DIR / (pdf.stem + ".txt")
        if ziel.exists() and ziel.stat().st_size > 0:
            vorhanden.append(pdf.name)
            continue
        try:
            text = per_pdftotext(pdf) or per_pymupdf(pdf)
            if text:
                schreibe_sidecar(ziel, text)
                erzeugt.append(pdf.name)
            else:
                fehlgeschlagen.append(pdf.name)
        except Exception as e:
            # Ein einzelnes pathologisches PDF darf nie den GESAMTEN Lauf mitreissen -- sonst blieben
            # alle alphabetisch folgenden Quellen kommentarlos ohne Sidecar zurueck (siehe Docstring-
            # Zusage "nie still uebersprungen").
            print(f"  ! Unerwarteter Fehler bei {pdf.name}: {e}", file=sys.stderr)
            fehlgeschlagen.append(pdf.name)

    print(
        f"Sidecars erzeugt: {len(erzeugt)}, bereits vorhanden: {len(vorhanden)}, "
        f"fehlgeschlagen: {len(fehlgeschlagen)}"
    )
    for n in erzeugt:
        print(f"  neu: {n}")
    if fehlgeschlagen:
        print(
            "FEHLGESCHLAGEN (weder pdftotext noch PyMuPDF/fitz verfuegbar, oder PDF nicht "
            "extrahierbar, z. B. reines Scan-Bild ohne Textebene):",
            file=sys.stderr,
        )
        for n in fehlgeschlagen:
            print(
                f"  ! {n} -- projekt/sources/_text/{Path(n).stem}.txt fehlt weiterhin. "
                f"Diese Quelle darf NICHT gescannt/exzerpiert werden (Grundgesetz 3, "
                f"keine erfundenen Quellen) -- dem Menschen melden.",
                file=sys.stderr,
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
