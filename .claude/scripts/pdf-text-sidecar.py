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

Pruefsummen gegen stille Veralterung: "kein Sidecar vorhanden" ist nicht der einzige Weg, wie eine
Quelle ungeprueft bleiben kann. Wird eine PDF in projekt/sources/ AUSGETAUSCHT (andere Auflage,
korrigierte Fassung, versehentlich ueberschrieben), aendert sich ihr Dateiname nicht — der reine
Existenz-/Groessencheck oben wuerde den ALTEN Sidecar fuer immer weiterbenutzen. Nach dem
Zitations-Gesetz (CLAUDE.md, Abschnitt 2) sind Seitenzahlen an die konkrete Auflage gebunden; ein
stiller Auflagenwechsel macht dann alle daraus bereits gewonnenen Seitenangaben still falsch, ohne
dass irgendwer es merkt. Darum legt dieses Skript zu jedem Sidecar zusaetzlich eine SHA-256-Pruefsumme
der Quell-PDF ab (projekt/sources/_text/<name>.sha256) und vergleicht sie bei jedem Lauf neu:
gleich -> Sidecar bleibt wie er ist; abweichend -> Quelle wurde ausgetauscht, Sidecar wird neu erzeugt
UND laut gemeldet (die Kategorie "veraltet" unten), damit bereits genutzte Seitenangaben aus dieser
Quelle nachgeprueft werden. Fehlt die .sha256-Datei bei einem vorhandenen Sidecar (z. B. weil der
Sidecar noch aus einer Fassung dieses Skripts vor der Pruefsummen-Erweiterung stammt), wird sie
schlicht nachgetragen, OHNE den Sidecar neu zu erzeugen — das ist der normale, stille Uebergangsfall
und kein Alarm.

Aufruf:   python .claude/scripts/pdf-text-sidecar.py
Exit-Code ist immer 0 (auch bei einzelnen Fehlschlaegen) — die Zusammenfassung traegt die Information,
der Aufrufer entscheidet ueber die Konsequenz (z. B. keinen Scanner fuer diese Datei starten).
"""

import hashlib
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


def mit_seitenmarken(seiten):
    """Setzt vor jede Seite eine eindeutige, greppbare Marke.

    Warum das kein Luxus ist: Nach dem Zitations-Gesetz (CLAUDE.md, Abschnitt 2) gehoert zu jedem
    Beleg eine Seitenangabe, und der exzerpt-agent liest NUR den Sidecar (das Read-Werkzeug kann die
    PDF ohne poppler nicht oeffnen). Steht die Seitenzahl nicht im Text, kann er sie nicht ermitteln
    — er muesste raten, und Raten ist hier genau das, was Grundgesetz 3 verbietet.

    Frueher trug nur der pdftotext-Pfad Seitengrenzen (Formfeeds, \\x0c); der PyMuPDF-Pfad fuegte die
    Seiten mit '\\n' zusammen und verlor sie ersatzlos. Welcher Pfad greift, haengt allein davon ab,
    ob `pdftotext` auf der PATH des aufrufenden Prozesses liegt — unter Git Bash ja, unter nativem
    Windows (und damit beim Start der GUI ueber Cockpit-starten.bat) nein. Dieselbe Quelle war also
    je nach Startweg belegbar oder nicht. Beide Pfade laufen darum jetzt durch diese Funktion.
    """
    teile = []
    for nr, text in enumerate(seiten, start=1):
        teile.append(f"[[ Seite {nr} ]]\n{text}")
    return "\f".join(teile)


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
            roh = r.stdout.decode("utf-8", errors="replace")
            # pdftotext trennt Seiten bereits mit Formfeed. Ein abschliessender Formfeed am Ende der
            # letzten Seite wuerde sonst eine leere Extraseite erzeugen und alle Zaehlungen um eins
            # verschieben, sobald jemand die Marken zaehlt statt sie zu lesen.
            seiten = roh.split("\f")
            if seiten and not seiten[-1].strip():
                seiten.pop()
            return mit_seitenmarken(seiten)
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
    # Seitenweise zusammensetzen (NICHT mit '\n' verketten): sonst geht die Seitengrenze verloren
    # und mit ihr die Grundlage jeder Seitenangabe im Beleg. Siehe mit_seitenmarken().
    volltext = mit_seitenmarken(seiten)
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


PRUEFSUMME_BLOCKGROESSE = 1024 * 1024  # 1 MiB je Lesevorgang


def berechne_sha256(pdf):
    """SHA-256 der Quell-PDF, blockweise gelesen.

    Blockweise, nicht `pdf.read_bytes()`: Quell-PDFs koennen mehrere hundert MB gross sein: die ganze
    Datei auf einmal in den Speicher zu lesen nur um eine Pruefsumme zu bilden, waere unnoetiger
    Speicherdruck fuer etwas, das `hashlib` inkrementell genauso gut kann.
    """
    h = hashlib.sha256()
    with open(pdf, "rb") as f:
        for block in iter(lambda: f.read(PRUEFSUMME_BLOCKGROESSE), b""):
            h.update(block)
    return h.hexdigest()


def sha256_pfad(pdf):
    return TEXT_DIR / (pdf.stem + ".sha256")


def lies_gespeicherte_pruefsumme(pdf):
    """Liest die zuletzt abgelegte Pruefsumme, oder None wenn keine (verwertbare) Datei existiert.

    Ein unerwartetes Format (z. B. von Hand angefasst) wird wie "fehlt" behandelt: lieber die
    Pruefsumme sauber neu ablegen, als auf kaputten Daten weiterzuentscheiden.
    """
    pfad = sha256_pfad(pdf)
    if not pfad.exists():
        return None
    try:
        kopf = pfad.read_text(encoding="utf-8").strip().split("  ", 1)[0]
    except Exception:
        return None
    return kopf if len(kopf) == 64 else None


def schreibe_pruefsumme(pdf, digest):
    """Legt die Pruefsumme im sha256sum-Format ab — EIN fester Vertrag, an den sich ein anderes
    Werkzeug haelt: eine Zeile `<64 Hex-Zeichen kleingeschrieben><zwei Leerzeichen><Dateiname>`. Atomar
    wie schreibe_sidecar(), aus demselben Grund (kein abgeschnittener Rest bei Abbruch)."""
    zeile = f"{digest}  {pdf.name}\n"
    ziel = sha256_pfad(pdf)
    tmp = ziel.with_name(ziel.name + ".tmp")
    tmp.write_text(zeile, encoding="utf-8")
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

    erzeugt, vorhanden, veraltet, nachgetragen, fehlgeschlagen = [], [], [], [], []
    for pdf in pdfs:
        ziel = TEXT_DIR / (pdf.stem + ".txt")
        hat_sidecar = ziel.exists() and ziel.stat().st_size > 0

        try:
            aktuelle_pruefsumme = berechne_sha256(pdf)
        except Exception as e:
            # Ohne Pruefsumme koennen wir Alt-gegen-Neu nicht beurteilen. Ein vorhandener Sidecar
            # bleibt dann einfach stehen (besser als ihn grundlos neu zu erzeugen); eine noch fehlende
            # PDF-Extraktion versuchen wir trotzdem -- das eine hat mit dem anderen nichts zu tun.
            print(f"  ! Pruefsumme fuer {pdf.name} nicht berechenbar: {e}", file=sys.stderr)
            aktuelle_pruefsumme = None

        if hat_sidecar:
            if aktuelle_pruefsumme is None:
                vorhanden.append(pdf.name)
                continue
            gespeicherte_pruefsumme = lies_gespeicherte_pruefsumme(pdf)
            if gespeicherte_pruefsumme is None:
                # Sidecar aus einer Fassung dieses Skripts vor der Pruefsummen-Erweiterung -- der
                # normale, stille Uebergangsfall. Sidecar bleibt unangetastet, nur die Pruefsumme
                # wird nachgetragen.
                schreibe_pruefsumme(pdf, aktuelle_pruefsumme)
                nachgetragen.append(pdf.name)
                continue
            if gespeicherte_pruefsumme == aktuelle_pruefsumme:
                vorhanden.append(pdf.name)
                continue
            # Pruefsumme weicht ab: die Quelldatei wurde ausgetauscht (andere Auflage, korrigierte
            # Fassung, versehentlich ueberschrieben). Der alte Sidecar gehoert nicht mehr zu dieser
            # Datei -- faellt unten in denselben Extraktionspfad wie eine neue PDF, landet aber in der
            # eigenen, laut gemeldeten Kategorie "veraltet" statt unter "erzeugt".
            ziel_kategorie = veraltet
        else:
            ziel_kategorie = erzeugt

        try:
            text = per_pdftotext(pdf) or per_pymupdf(pdf)
            if text:
                schreibe_sidecar(ziel, text)
                if aktuelle_pruefsumme is not None:
                    schreibe_pruefsumme(pdf, aktuelle_pruefsumme)
                ziel_kategorie.append(pdf.name)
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
        f"neu erzeugt wegen geaenderter Quelldatei: {len(veraltet)}, "
        f"Pruefsumme nachgetragen: {len(nachgetragen)}, fehlgeschlagen: {len(fehlgeschlagen)}"
    )
    for n in erzeugt:
        print(f"  neu: {n}")
    for n in nachgetragen:
        print(f"  Pruefsumme nachgetragen (Sidecar unveraendert): {n}")
    if veraltet:
        print(
            "QUELLDATEI GEAENDERT -- Sidecar wurde neu erzeugt, bereits genutzte Seitenangaben aus "
            "dieser Quelle muessen neu geprueft werden (Pruefsumme wich vom Sidecar ab):",
            file=sys.stderr,
        )
        for n in veraltet:
            print(f"  ! {n}", file=sys.stderr)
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
