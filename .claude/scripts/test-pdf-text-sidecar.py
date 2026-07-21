#!/usr/bin/env python3
"""Prueft pdf-text-sidecar.py — insbesondere die Pruefsummen-Erweiterung gegen stille Veralterung.

Aufruf:  python .claude/scripts/test-pdf-text-sidecar.py
Exit 0 = alles gruen, Exit 1 = mindestens ein Fall gescheitert.

Das Skript wird NICHT als Subprozess gefahren (anders als test-guard-writes.py): seine Modul-Konstanten
SOURCES/TEXT_DIR sind fest an projekt/sources im echten Repo gebunden. Stattdessen wird das Modul per
importlib geladen und SOURCES/TEXT_DIR anschliessend auf ein temporaeres Verzeichnis umgebogen, bevor
main() aufgerufen wird. So bleibt das echte projekt/ unangetastet, und main() laeuft trotzdem
unveraendert (kein Test-Sonderpfad im Produktionscode).

Test-PDFs werden mit PyMuPDF (fitz) selbst erzeugt statt eingecheckt -- die Datei bleibt so klein und
reproduzierbar, ohne Binaerdateien im Repo.
"""
import importlib.util
import io
import os
import shutil
import sys
import tempfile
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

import fitz  # PyMuPDF

HERE = Path(__file__).resolve().parent
MODUL_PFAD = HERE / "pdf-text-sidecar.py"

spec = importlib.util.spec_from_file_location("pdf_text_sidecar", MODUL_PFAD)
sidecar = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sidecar)


def baue_pdf(pfad, seiten_texte):
    """Erzeugt eine minimale PDF mit je einer Textzeile pro Seite."""
    doc = fitz.open()
    for text in seiten_texte:
        seite = doc.new_page()
        seite.insert_text((72, 72), text)
    doc.save(str(pfad))
    doc.close()


class Umgebung:
    """Ein frisches temporaeres sources/-Verzeichnis; biegt SOURCES/TEXT_DIR im Modul dorthin um und
    macht das beim Verlassen wieder rueckgaengig, damit Tests einander nicht beeinflussen."""

    def __enter__(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="pdf-sidecar-test-"))
        self.sources = self.tmp / "sources"
        self.sources.mkdir()
        self._alt_sources = sidecar.SOURCES
        self._alt_text = sidecar.TEXT_DIR
        sidecar.SOURCES = self.sources
        sidecar.TEXT_DIR = self.sources / "_text"
        return self

    def __exit__(self, *exc):
        sidecar.SOURCES = self._alt_sources
        sidecar.TEXT_DIR = self._alt_text
        shutil.rmtree(self.tmp, ignore_errors=True)

    def lauf(self):
        """Fuehrt main() aus und liefert (exit_code, stdout, stderr)."""
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = sidecar.main()
        return code, out.getvalue(), err.getvalue()

    def text_dir(self):
        return sidecar.TEXT_DIR


ERGEBNISSE = []


def pruefe(name, bedingung, detail=""):
    ERGEBNISSE.append((name, bool(bedingung), detail))


def test_sha256_format_und_inhalt():
    with Umgebung() as u:
        pdf = u.sources / "quelle-a.pdf"
        baue_pdf(pdf, ["Seite eins Text.", "Seite zwei Text."])
        code, out, err = u.lauf()

        sha_pfad = u.text_dir() / "quelle-a.sha256"
        pruefe("sha256: Datei wird angelegt", sha_pfad.exists())
        if not sha_pfad.exists():
            return

        zeile = sha_pfad.read_text(encoding="utf-8")
        pruefe("sha256: genau eine Zeile", zeile.count("\n") == 1, repr(zeile))
        teile = zeile.rstrip("\n").split("  ")
        pruefe("sha256: zwei Leerzeichen als Trenner, zwei Felder", len(teile) == 2, repr(zeile))
        if len(teile) == 2:
            digest, dateiname = teile
            pruefe("sha256: 64 Hex-Zeichen, kleingeschrieben",
                   len(digest) == 64 and digest == digest.lower()
                   and all(c in "0123456789abcdef" for c in digest), digest)
            pruefe("sha256: Dateiname stimmt", dateiname == "quelle-a.pdf", dateiname)
            erwartet = sidecar.berechne_sha256(pdf)
            pruefe("sha256: Wert stimmt mit direkter Berechnung ueberein", digest == erwartet)

        pruefe("Exit-Code 0", code == 0)
        pruefe("Zusammenfassung nennt 'erzeugt: 1'", "erzeugt: 1" in out, out)


def test_unveraenderte_pdf_zweiter_lauf_passiert_nichts():
    with Umgebung() as u:
        pdf = u.sources / "quelle-b.pdf"
        baue_pdf(pdf, ["Nur eine Seite."])
        u.lauf()

        sidecar_pfad = u.text_dir() / "quelle-b.txt"
        sha_pfad = u.text_dir() / "quelle-b.sha256"
        inhalt_vorher = sidecar_pfad.read_text(encoding="utf-8")
        mtime_vorher = sidecar_pfad.stat().st_mtime_ns
        sha_vorher = sha_pfad.read_text(encoding="utf-8")

        code, out, err = u.lauf()

        pruefe("unveraendert: Sidecar-Inhalt bleibt gleich",
               sidecar_pfad.read_text(encoding="utf-8") == inhalt_vorher)
        pruefe("unveraendert: Sidecar wird nicht neu geschrieben (mtime gleich)",
               sidecar_pfad.stat().st_mtime_ns == mtime_vorher)
        pruefe("unveraendert: .sha256 bleibt gleich", sha_pfad.read_text(encoding="utf-8") == sha_vorher)
        pruefe("unveraendert: als 'bereits vorhanden' gezaehlt", "bereits vorhanden: 1" in out, out)
        pruefe("unveraendert: nicht als 'erzeugt' gezaehlt", "erzeugt: 0" in out, out)


def test_ausgetauschte_pdf_wird_neu_erzeugt_und_gemeldet():
    with Umgebung() as u:
        pdf = u.sources / "quelle-c.pdf"
        baue_pdf(pdf, ["Alte Auflage, Seite eins.", "Alte Auflage, Seite zwei."])
        u.lauf()

        sidecar_pfad = u.text_dir() / "quelle-c.txt"
        sha_pfad = u.text_dir() / "quelle-c.sha256"
        alte_pruefsumme = sha_pfad.read_text(encoding="utf-8")

        # PDF austauschen: andere Auflage, anderer Seiteninhalt.
        baue_pdf(pdf, ["Neue Auflage, komplett anderer Text.", "Und eine zusaetzliche dritte Seite.",
                       "Seite drei."])

        code, out, err = u.lauf()

        pruefe("ausgetauscht: Exit-Code bleibt 0", code == 0)
        pruefe("ausgetauscht: als 'neu erzeugt wegen geaenderter Quelldatei' gezaehlt",
               "geaenderter Quelldatei: 1" in out, out)
        pruefe("ausgetauscht: nicht als 'bereits vorhanden' gezaehlt", "bereits vorhanden: 0" in out, out)
        pruefe("ausgetauscht: laute Meldung auf stderr", "QUELLDATEI GEAENDERT" in err, err)
        pruefe("ausgetauscht: Dateiname in der stderr-Meldung genannt", "quelle-c.pdf" in err, err)
        pruefe("ausgetauscht: Sidecar enthaelt neuen Inhalt",
               "Neue Auflage" in sidecar_pfad.read_text(encoding="utf-8"))
        pruefe("ausgetauscht: Sidecar enthaelt drei Seitenmarken",
               sidecar_pfad.read_text(encoding="utf-8").count("[[ Seite") == 3)

        neue_pruefsumme = sha_pfad.read_text(encoding="utf-8")
        pruefe("ausgetauscht: .sha256 wurde aktualisiert", neue_pruefsumme != alte_pruefsumme)
        erwartet = sidecar.berechne_sha256(pdf)
        pruefe("ausgetauscht: neue .sha256 passt zur ausgetauschten PDF",
               neue_pruefsumme.split("  ")[0] == erwartet)


def test_fehlende_sha256_wird_nachgetragen_sidecar_bleibt():
    with Umgebung() as u:
        pdf = u.sources / "quelle-d.pdf"
        baue_pdf(pdf, ["Text ohne Pruefsumme, Seite eins."])
        u.lauf()

        sidecar_pfad = u.text_dir() / "quelle-d.txt"
        sha_pfad = u.text_dir() / "quelle-d.sha256"
        inhalt_vorher = sidecar_pfad.read_text(encoding="utf-8")
        mtime_vorher = sidecar_pfad.stat().st_mtime_ns

        # Simuliert einen Sidecar aus einer Fassung vor der Pruefsummen-Erweiterung.
        sha_pfad.unlink()

        code, out, err = u.lauf()

        pruefe("fehlende sha256: wird nachgetragen", sha_pfad.exists())
        if sha_pfad.exists():
            digest = sha_pfad.read_text(encoding="utf-8").split("  ")[0]
            pruefe("fehlende sha256: Wert korrekt", digest == sidecar.berechne_sha256(pdf))
        pruefe("fehlende sha256: Sidecar-Inhalt unveraendert",
               sidecar_pfad.read_text(encoding="utf-8") == inhalt_vorher)
        pruefe("fehlende sha256: Sidecar wird nicht neu geschrieben (mtime gleich)",
               sidecar_pfad.stat().st_mtime_ns == mtime_vorher)
        pruefe("fehlende sha256: als 'Pruefsumme nachgetragen' gezaehlt",
               "Pruefsumme nachgetragen: 1" in out, out)
        pruefe("fehlende sha256: kein Alarm auf stderr", "QUELLDATEI GEAENDERT" not in err, err)
        pruefe("fehlende sha256: nicht als 'erzeugt' oder 'veraendert' gezaehlt",
               "erzeugt: 0" in out and "geaenderter Quelldatei: 0" in out, out)


def test_seitenmarken_bleiben_in_beiden_pfaden_korrekt():
    # Deckt mit_seitenmarken() ab, wie es ueber den bestehenden PyMuPDF-Pfad genutzt wird -- die
    # Pruefsummen-Erweiterung darf diesen Weg nicht veraendern.
    with Umgebung() as u:
        pdf = u.sources / "quelle-e.pdf"
        baue_pdf(pdf, ["Erste Seite.", "Zweite Seite.", "Dritte Seite."])
        u.lauf()

        inhalt = (u.text_dir() / "quelle-e.txt").read_text(encoding="utf-8")
        pruefe("Seitenmarken: alle drei vorhanden",
               all(f"[[ Seite {n} ]]" in inhalt for n in (1, 2, 3)), inhalt[:200])
        pruefe("Seitenmarken: in aufsteigender Reihenfolge",
               inhalt.index("[[ Seite 1 ]]") < inhalt.index("[[ Seite 2 ]]")
               < inhalt.index("[[ Seite 3 ]]"))

    # Direkter Test der Funktion selbst (Formfeed-Trenner, wie pdftotext ihn erzeugen wuerde).
    ergebnis = sidecar.mit_seitenmarken(["A", "B"])
    pruefe("mit_seitenmarken: Formfeed trennt Seiten", ergebnis == "[[ Seite 1 ]]\nA\f[[ Seite 2 ]]\nB",
           repr(ergebnis))


def test_kaputte_pdf_reisst_lauf_nicht_mit():
    with Umgebung() as u:
        kaputt = u.sources / "kaputt.pdf"
        kaputt.write_bytes(b"Das ist keine echte PDF-Datei.")
        gut = u.sources / "quelle-f.pdf"
        baue_pdf(gut, ["Funktioniert."])

        code, out, err = u.lauf()

        pruefe("kaputte PDF: Exit-Code bleibt 0", code == 0)
        pruefe("kaputte PDF: als fehlgeschlagen gezaehlt", "fehlgeschlagen: 1" in out, out)
        pruefe("kaputte PDF: gute PDF trotzdem erzeugt", (u.text_dir() / "quelle-f.txt").exists())
        pruefe("kaputte PDF: FEHLGESCHLAGEN-Meldung auf stderr", "FEHLGESCHLAGEN" in err, err)


def main():
    tests = [
        test_sha256_format_und_inhalt,
        test_unveraenderte_pdf_zweiter_lauf_passiert_nichts,
        test_ausgetauschte_pdf_wird_neu_erzeugt_und_gemeldet,
        test_fehlende_sha256_wird_nachgetragen_sidecar_bleibt,
        test_seitenmarken_bleiben_in_beiden_pfaden_korrekt,
        test_kaputte_pdf_reisst_lauf_nicht_mit,
    ]
    for t in tests:
        t()

    print(f"pdf-text-sidecar.py  |  Modul: {MODUL_PFAD}")
    print("-" * 88)
    fails = [name for name, ok, _ in ERGEBNISSE if not ok]
    for name, ok, detail in ERGEBNISSE:
        print(f"{'ok   ' if ok else 'FAIL '}{name}")
        if not ok and detail:
            print(f"       -> {detail}")
    print("-" * 88)
    print(f"{len(ERGEBNISSE) - len(fails)}/{len(ERGEBNISSE)} bestanden")
    if fails:
        print("\nGescheitert:")
        for f in fails:
            print(f"  - {f}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
