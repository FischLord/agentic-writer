#!/usr/bin/env python3
"""Prueft validate-citations.py — vor allem die Regeln 7 (Seitenangaben) und 8 (Pruefsummen).

Aufruf:  python .claude/hooks/test-validate-citations.py
Exit 0 = alles gruen, Exit 1 = mindestens ein Fall gescheitert.

Das Gate wird als echter Subprozess auf einem WEGWERF-Projektverzeichnis gefahren — das echte
projekt/ wird nie angefasst. Die Test-PDFs entstehen zur Laufzeit mit PyMuPDF, damit im Repo keine
Binaerdateien liegen muessen.

Geprueft wird der Kontrakt, der ueber den Build entscheidet:
  Exit 1 = blockiert (Meldung unter "FEHLER"), Exit 0 = laeuft durch (allenfalls "Hinweise").

Warum die Trennung so genau getestet wird: Ein falsch blockierendes Gate ist genauso schaedlich wie
ein durchwinkendes — es haelt einwandfreie Arbeiten auf, bis jemand es abschaltet.
"""
import csv
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "validate-citations.py")

# Fuelltext, der in KEINEM Zitat vorkommt — damit ein Treffer nie zufaellig zustande kommt.
FUELLER = "Belangloser Fuelltext ohne Bedeutung fuer die Pruefung."

QUELLEN_SPALTEN = ["key", "autor", "jahr", "auflage", "titel", "typ", "datei",
                   "relevanz", "status", "geprueft_von", "notiz"]
CLAIM_SPALTEN = ["claim_id", "kapitel", "claim", "quelle_key", "beleg_typ",
                 "seite", "zitat_kurz", "status"]


# --- Aufbau eines Wegwerf-Projekts ---------------------------------------------------------------

def schreibe_csv(pfad, spalten, zeilen):
    with open(pfad, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=spalten)
        w.writeheader()
        for z in zeilen:
            w.writerow({s: z.get(s, "") for s in spalten})


def schreibe_pdf(pfad, seiten):
    """seiten = Liste von Seiten, jede Seite eine Liste von Zeilen.

    insert_text() setzt jede Zeile einzeln — damit laesst sich auch ein am Zeilenende getrenntes
    Wort nachstellen. Die Standardschrift beherrscht nur einfache Zeichen; fuer typografische
    Zeichen und Ligaturen siehe schreibe_pdf_echt().
    """
    import fitz
    doc = fitz.open()
    for zeilen in seiten:
        seite = doc.new_page()
        seite.insert_text((60, 90), list(zeilen), fontsize=11)
    doc.save(pfad)
    doc.close()


def schreibe_pdf_echt(pfad, seiten):
    """Wie schreibe_pdf, aber ueber den Satz-Weg (insert_htmlbox).

    Der erzeugt eine PDF, wie sie aus einem echten Satzprogramm kommt: mit „ “ – und mit
    verschmolzenen Buchstaben (aus 'fi' wird das eine Zeichen ﬁ). Genau daran scheitert die
    woertliche Suche — der interessante Fall fuer die Normalisierung.
    """
    import fitz
    doc = fitz.open()
    for zeilen in seiten:
        seite = doc.new_page()
        seite.insert_htmlbox(fitz.Rect(50, 50, 540, 700), "<br>".join(zeilen))
    doc.save(pfad)
    doc.close()


def baue_projekt(*, claims, seiten=None, quellen=None, kapitel=None, sha256=None, echt=False):
    """Legt ein vollstaendiges Mini-Projekt an und liefert seinen Wurzelpfad.

    Voreinstellung: eine Quelle 'q1' (Datei q1.pdf, CITABLE), ein Kapitel, das [@q1] zitiert.
    seiten=None  -> gar keine PDF anlegen (Fall 'frischer Klon ohne PDFs').
    sha256='auto'-> Pruefsumme passend zur PDF; ein String -> genau dieser Inhalt; None -> keine.
    """
    root = tempfile.mkdtemp(prefix="vc-test-")
    for teil in (("chapters",), ("research",), ("build",), ("sources", "_text")):
        os.makedirs(os.path.join(root, "projekt", *teil), exist_ok=True)

    quellen = quellen if quellen is not None else [
        {"key": "q1", "autor": "Muster", "jahr": "2024", "auflage": "1", "titel": "Testquelle",
         "typ": "Buch", "datei": "q1.pdf", "relevanz": "hoch", "status": "CITABLE",
         "geprueft_von": "quellenpruefer", "notiz": ""},
    ]
    schreibe_csv(os.path.join(root, "projekt", "research", "quellen-register.csv"),
                 QUELLEN_SPALTEN, quellen)
    schreibe_csv(os.path.join(root, "projekt", "research", "claim-register.csv"),
                 CLAIM_SPALTEN, claims)

    text = kapitel if kapitel is not None else "Eine Aussage mit Beleg [@q1] im Text.\n"
    with open(os.path.join(root, "projekt", "chapters", "01-kapitel.md"), "w",
              encoding="utf-8") as fh:
        fh.write(text)

    with open(os.path.join(root, "projekt", "build", "literatur.bib"), "w",
              encoding="utf-8") as fh:
        for q in quellen:
            fh.write("@book{%s,\n  title = {%s},\n  year = {%s}\n}\n"
                     % (q["key"], q.get("titel", "T"), q.get("jahr", "2024")))

    pdf = os.path.join(root, "projekt", "sources", "q1.pdf")
    if seiten is not None:
        (schreibe_pdf_echt if echt else schreibe_pdf)(pdf, seiten)
    sha_pfad = os.path.join(root, "projekt", "sources", "_text", "q1.sha256")
    if sha256 == "auto":
        import hashlib
        h = hashlib.sha256(open(pdf, "rb").read()).hexdigest()
        open(sha_pfad, "w", encoding="utf-8").write(f"{h}  q1.pdf\n")
    elif sha256:
        open(sha_pfad, "w", encoding="utf-8").write(sha256)
    return root


def claim(cid="K01-C01", *, key="q1", typ="direkt", seite="S. 1", zitat="", status="BELEGT"):
    return {"claim_id": cid, "kapitel": "01", "claim": "Behauptung", "quelle_key": key,
            "beleg_typ": typ, "seite": seite, "zitat_kurz": zitat, "status": status}


def lauf(root, pythonpath=None):
    env = os.environ.copy()
    env.pop("CLAUDE_PROJECT_DIR", None)
    env["PYTHONIOENCODING"] = "utf-8"
    if pythonpath:
        env["PYTHONPATH"] = pythonpath
    p = subprocess.run([sys.executable, SCRIPT, root], capture_output=True, text=True,
                       encoding="utf-8", errors="replace", env=env)
    return p.returncode, (p.stdout or "") + (p.stderr or "")


def bewerte(code, out, *, exit_soll, enthaelt=(), enthaelt_nicht=()):
    """Liefert die Liste der Abweichungen (leer = bestanden)."""
    fehler = []
    if code != exit_soll:
        fehler.append(f"Exit {code}, erwartet {exit_soll}")
    for s in enthaelt:
        if s not in out:
            fehler.append(f"Ausgabe enthaelt nicht: {s!r}")
    for s in enthaelt_nicht:
        if s in out:
            fehler.append(f"Ausgabe enthaelt faelschlich: {s!r}")
    return fehler


# --- Die Faelle ----------------------------------------------------------------------------------

ZITAT = "Die Erklaerbarkeit eines Modells entscheidet ueber sein Vertrauen."
LANG = ("Modelle des maschinellen Lernens gelten dann als erklaerbar, wenn ihre Entscheidungen "
        "fuer Fachleute nachvollziehbar begruendet werden koennen.")


def t_zitat_auf_richtiger_seite():
    root = baue_projekt(
        claims=[claim(seite="S. 2", zitat=ZITAT)],
        seiten=[[FUELLER], [ZITAT], [FUELLER]], sha256="auto")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt=["Seitengenau geprüfte wörtliche Zitate: 1", "Ergebnis: OK"],
                         enthaelt_nicht=["Seitenangabe falsch", "an keiner Stelle gefunden"])


def t_zitat_auf_anderer_seite():
    root = baue_projekt(
        claims=[claim(seite="S. 1", zitat=ZITAT)],
        seiten=[[FUELLER], [FUELLER], [ZITAT]], sha256="auto")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=1,
                         enthaelt=["Seitenangabe falsch", "K01-C01", "gefunden auf Seite 3"])


def t_zitat_nirgends():
    root = baue_projekt(
        claims=[claim(seite="S. 1", zitat="Dieser Satz steht nirgendwo in der Datei.")],
        seiten=[[FUELLER], [FUELLER]], sha256="auto")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt=["an keiner Stelle gefunden", "Hinweise:"],
                         enthaelt_nicht=["FEHLER", "Seitenangabe falsch"])


def t_seite_ausserhalb():
    root = baue_projekt(
        claims=[claim(seite="S. 9", zitat=ZITAT)],
        seiten=[[ZITAT], [FUELLER], [FUELLER]], sha256="auto")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=1,
                         enthaelt=["Seitenangabe unmöglich", "nur 3 Seiten"])


def t_einsbasiert_erste_seite():
    """Der Off-by-one-Test: Seite 1 im Register MUSS die erste Seite der PDF sein.

    Waere der Index um eins verschoben, wuerde dieser Fall als Fehler gemeldet (bzw. der naechste
    Fall durchgehen) — beide zusammen fangen die Verschiebung in beide Richtungen ab.
    """
    root = baue_projekt(
        claims=[claim("K01-C01", seite="S. 1", zitat=ZITAT),
                claim("K01-C02", seite="S. 2", zitat=LANG)],
        seiten=[[ZITAT], [LANG]], sha256="auto")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt=["Seitengenau geprüfte wörtliche Zitate: 2"],
                         enthaelt_nicht=["Seitenangabe falsch", "an keiner Stelle gefunden"])


def t_einsbasiert_verschiebung_faellt_auf():
    """Zitat steht auf Blatt 1; das Register sagt Seite 2 -> Fehler, der Seite 1 nennt."""
    root = baue_projekt(
        claims=[claim(seite="S. 2", zitat=ZITAT)],
        seiten=[[ZITAT], [FUELLER]], sha256="auto")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=1,
                         enthaelt=["Seitenangabe falsch", "gefunden auf Seite 1"])


def t_indirekt_wird_uebersprungen():
    root = baue_projekt(
        claims=[claim(typ="indirekt", seite="S. 1", zitat=ZITAT)],
        seiten=[[FUELLER], [ZITAT]], sha256="auto")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt=["Seitengenau geprüfte wörtliche Zitate: 0"],
                         enthaelt_nicht=["Seitenangabe falsch", "an keiner Stelle gefunden"])


def t_seite_ohne_zahl_wird_uebersprungen():
    root = baue_projekt(
        claims=[claim(seite="o. S.", zitat=ZITAT)],
        seiten=[[FUELLER], [ZITAT]], sha256="auto")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt=["Seitengenau geprüfte wörtliche Zitate: 0"],
                         enthaelt_nicht=["Seitenangabe"])


def t_seitenbereich_erste_zahl():
    """'S. 2-3' -> die erste Zahl zaehlt."""
    root = baue_projekt(
        claims=[claim(seite="S. 2-3", zitat=ZITAT)],
        seiten=[[FUELLER], [ZITAT], [FUELLER]], sha256="auto")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0, enthaelt_nicht=["Seitenangabe falsch"])


def t_typografie_wird_ausgeglichen():
    """Echte Satz-PDF: „ “ – und verschmolzene Buchstaben; im Register die einfachen Zeichen.

    Ohne Normalisierung faende die woertliche Suche hier nichts (nachgeprueft: search_for schlaegt
    auf dieser PDF fehl) — der Fall gaebe dann falschen Alarm statt Ruhe.
    """
    satz = "Der Begriff „Blackbox“ – so die Kritik – verschleiert die finale Logik."
    im_register = 'Der Begriff "Blackbox" - so die Kritik - verschleiert die finale Logik.'
    root = baue_projekt(
        claims=[claim(seite="S. 1", zitat=im_register)],
        seiten=[[satz], [FUELLER]], sha256="auto", echt=True)
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt_nicht=["an keiner Stelle gefunden", "Seitenangabe falsch"])


def t_silbentrennung():
    """Im PDF am Zeilenende getrennt, im Register am Stueck — muss trotzdem zusammenfinden."""
    root = baue_projekt(
        claims=[claim(seite="S. 2", zitat="Die Erklaerbarkeit des Modells bleibt entscheidend.")],
        seiten=[[FUELLER], ["Die Erklaerbar-", "keit des Modells bleibt entscheidend."]],
        sha256="auto")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt_nicht=["an keiner Stelle gefunden", "Seitenangabe falsch"])


def t_langes_zitat_mit_abweichung():
    """Ein langes Zitat, das ab Zeichen ~90 abweicht, wird ueber den Anfang trotzdem gefunden."""
    abweichend = LANG[:95] + "nachvollzogen werden koennen."
    root = baue_projekt(
        claims=[claim(seite="S. 2", zitat=abweichend)],
        seiten=[[FUELLER], [LANG]], sha256="auto")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt_nicht=["an keiner Stelle gefunden", "Seitenangabe falsch"])


def t_pdf_fehlt():
    """Frischer Klon: projekt/sources/** ist gitignored — das darf nie blockieren."""
    root = baue_projekt(claims=[claim(seite="S. 1", zitat=ZITAT)], seiten=None)
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt=["liegen nicht als Datei", "q1.pdf"],
                         enthaelt_nicht=["FEHLER"])


def t_hash_stimmt():
    root = baue_projekt(claims=[claim(seite="S. 1", zitat=ZITAT)],
                        seiten=[[ZITAT]], sha256="auto")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt_nicht=["Prüfsumme stimmt nicht", "keine Prüfsumme"])


def t_hash_weicht_ab():
    root = baue_projekt(claims=[claim(seite="S. 1", zitat=ZITAT)],
                        seiten=[[ZITAT]], sha256="%s  q1.pdf\n" % ("a" * 64))
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=1,
                         enthaelt=["Prüfsumme stimmt nicht", "ausgetauscht oder verändert"])


def t_hash_datei_fehlt():
    root = baue_projekt(claims=[claim(seite="S. 1", zitat=ZITAT)],
                        seiten=[[ZITAT]], sha256=None)
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt=["keine Prüfsumme", "q1.sha256"],
                         enthaelt_nicht=["FEHLER"])


def t_hash_datei_unlesbar():
    root = baue_projekt(claims=[claim(seite="S. 1", zitat=ZITAT)],
                        seiten=[[ZITAT]], sha256="kaputt\n")
    code, out = lauf(root)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt=["nicht lesbar"], enthaelt_nicht=["FEHLER"])


def t_ohne_pymupdf_nur_hinweis():
    """Fehlt PyMuPDF, entfaellt Regel 7 mit EINEM Hinweis — kein Absturz, keine Blockade.

    Simuliert durch ein Modul 'fitz' auf dem PYTHONPATH, das beim Import ImportError wirft; der
    Suchpfad aus PYTHONPATH liegt vor site-packages, verdeckt also ein echt installiertes PyMuPDF.
    Der Fall enthaelt bewusst eine FALSCHE Seitenangabe: liefe Regel 7 doch, gaebe es einen Fehler.
    """
    root = baue_projekt(claims=[claim(seite="S. 1", zitat=ZITAT)],
                        seiten=[[FUELLER], [ZITAT]], sha256="auto")
    shim = tempfile.mkdtemp(prefix="vc-noshim-")
    with open(os.path.join(shim, "fitz.py"), "w", encoding="utf-8") as fh:
        fh.write("raise ImportError('PyMuPDF fuer den Test nicht verfuegbar')\n")
    try:
        code, out = lauf(root, pythonpath=shim)
    finally:
        shutil.rmtree(shim, ignore_errors=True)
    return root, bewerte(code, out, exit_soll=0,
                         enthaelt=["PyMuPDF", "Regel 7"],
                         enthaelt_nicht=["FEHLER", "Seitenangabe falsch"])


FAELLE = [
    ("R7 Zitat steht auf der angegebenen Seite", t_zitat_auf_richtiger_seite),
    ("R7 Zitat steht auf einer anderen Seite -> BLOCKIERT", t_zitat_auf_anderer_seite),
    ("R7 Zitat nirgends auffindbar -> nur Hinweis", t_zitat_nirgends),
    ("R7 Seite ausserhalb des Dokuments -> BLOCKIERT", t_seite_ausserhalb),
    ("R7 1-basiert: Seite 1 ist das erste Blatt", t_einsbasiert_erste_seite),
    ("R7 1-basiert: Verschiebung um eins faellt auf", t_einsbasiert_verschiebung_faellt_auf),
    ("R7 beleg_typ indirekt wird uebersprungen", t_indirekt_wird_uebersprungen),
    ("R7 Seitenangabe ohne Zahl wird uebersprungen", t_seite_ohne_zahl_wird_uebersprungen),
    ("R7 Seitenbereich 'S. 2-3' nimmt die erste Zahl", t_seitenbereich_erste_zahl),
    ("R7 Typografie/Ligaturen werden ausgeglichen", t_typografie_wird_ausgeglichen),
    ("R7 Silbentrennung am Zeilenumbruch", t_silbentrennung),
    ("R7 langes Zitat mit Abweichung am Ende", t_langes_zitat_mit_abweichung),
    ("R7/R8 PDF fehlt (frischer Klon) -> nur Hinweis", t_pdf_fehlt),
    ("R8 Pruefsumme stimmt", t_hash_stimmt),
    ("R8 Pruefsumme weicht ab -> BLOCKIERT", t_hash_weicht_ab),
    ("R8 .sha256 fehlt -> nur Hinweis", t_hash_datei_fehlt),
    ("R8 .sha256 unlesbar -> nur Hinweis", t_hash_datei_unlesbar),
    ("Ohne PyMuPDF: Hinweis statt Absturz", t_ohne_pymupdf_nur_hinweis),
]


def main():
    try:
        import fitz  # noqa: F401
    except ImportError:
        print("PyMuPDF ('fitz') fehlt — ohne das Paket koennen keine Test-PDFs entstehen.")
        print("Installieren mit: pip install pymupdf")
        return 1

    gescheitert = []
    print(f"validate-citations.py  |  {SCRIPT}")
    print(f"{'':5}FALL")
    print("-" * 88)
    for name, fn in FAELLE:
        root = None
        try:
            root, probleme = fn()
        except Exception as e:                      # ein kaputter Test ist auch ein Fehlschlag
            probleme = [f"Test selbst abgestuerzt: {type(e).__name__}: {e}"]
        finally:
            if root:
                shutil.rmtree(root, ignore_errors=True)
        print(f"{'ok   ' if not probleme else 'FAIL '}{name}")
        for p in probleme:
            print(f"       -> {p}")
        if probleme:
            gescheitert.append(name)
    print("-" * 88)
    print(f"{len(FAELLE) - len(gescheitert)}/{len(FAELLE)} bestanden")
    if gescheitert:
        print("\nGescheitert:")
        for f in gescheitert:
            print(f"  - {f}")
    return 1 if gescheitert else 0


if __name__ == "__main__":
    sys.exit(main())
