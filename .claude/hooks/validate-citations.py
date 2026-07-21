#!/usr/bin/env python3
"""validate-citations.py — Zitations-Gate vor dem finalen Build.

KEIN Hook, sondern ein Skript, das /build-final als ERSTEN Schritt aufruft. Exit-Code != 0
stoppt den Build. Prüft beidseitig die Integrität der Belege:

  1. Jeder im Text (projekt/chapters/**.md) verwendete Zitierschlüssel [@key] existiert im
     Quellen-Register mit Status CITABLE.
  2. Jeder verwendete Schlüssel steht in projekt/build/literatur.bib.
  3. Jeder Eintrag in literatur.bib hat eine Entsprechung im Register mit Status CITABLE.
  4. Jeder im Text verwendete Schlüssel hat im claim-register.csv mindestens EINEN Claim mit
     Status BELEGT (sonst wird unbelegt zitiert). Trägt der Schlüssel daneben noch OFFEN- oder
     UNCERTAIN-Claims, gibt es eine WARNUNG (der zitations-pruefer muss prüfen, dass die zitierte
     Aussage von einem BELEGT-Claim gedeckt ist — der Validator kann [@key] nicht der konkreten
     claim_id zuordnen, solange im Text keine Claim-IDs stehen).
  5. Keine Platzhalter/TODOs im Text (TBD, TODO, FIXME, XXX, [[…]]-Marker).
  6. Jeder Claim-Anker <!-- claim: KNN-Cxx --> verweist auf einen existierenden Claim mit Status
     BELEGT. Verwaiste Anker (claim_id fehlt im Register) und angekerte Claims mit OFFEN/UNCERTAIN
     blockieren den Build (punktgenaue Beleg-Zuordnung).
  7. Wörtliche Zitate (beleg_typ 'direkt') stehen wirklich auf der angegebenen Seite. Steht das
     Zitat nachweislich auf einer ANDEREN Seite, ist die Seitenangabe falsch → FEHLER. Ist es
     nirgends auffindbar, gibt es nur eine WARNUNG (Textextraktion ist unzuverlässig, siehe
     regel7_seitenpruefung). Braucht PyMuPDF; fehlt das Paket, entfällt die Prüfung mit Hinweis.
  8. Die PDF einer zitierten Quelle ist noch dieselbe wie beim Scan — Abgleich gegen die beim
     Sidecar-Lauf abgelegte Prüfsumme projekt/sources/_text/<name>.sha256. Weicht sie ab → FEHLER
     (alle daraus gewonnenen Seitenangaben sind dann unzuverlässig). Fehlt sie → WARNUNG.

Aufruf:  python .claude/hooks/validate-citations.py [PROJEKT_ROOT]
"""

import csv
import hashlib
import os
import re
import sys

# Robuste Ausgabe auch auf cp1252-Konsolen (Windows) — sonst kann ein '✗' das Gate
# mit UnicodeEncodeError aus dem falschen Grund abbrechen.
try:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
except Exception:
    pass

# Projekt-Root: Argument > CLAUDE_PROJECT_DIR > zwei Ebenen über diesem Skript.
SCRIPT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ROOT = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("CLAUDE_PROJECT_DIR", SCRIPT_ROOT)

CHAPTERS_DIR = os.path.join(ROOT, "projekt", "chapters")
QUELLEN_CSV = os.path.join(ROOT, "projekt", "research", "quellen-register.csv")
CLAIM_CSV = os.path.join(ROOT, "projekt", "research", "claim-register.csv")
BIB = os.path.join(ROOT, "projekt", "build", "literatur.bib")
SOURCES_DIR = os.path.join(ROOT, "projekt", "sources")
TEXT_DIR = os.path.join(SOURCES_DIR, "_text")

CITE_RE = re.compile(r"(?<![A-Za-z0-9_])@([A-Za-z0-9_][\w:.\-]*)")
BIB_KEY_RE = re.compile(r"^\s*@\w+\s*\{\s*([^,\s]+)\s*,", re.MULTILINE)
# Reservierter Platzhalter-Marker des Systems: [[ … ]]. Die deutsche/Schweizer
# Anführung « … » ist KEIN Platzhalter und darf in wörtlichen Zitaten stehen.
PLACEHOLDER_RE = re.compile(r"\bTBD\b|\bTODO\b|\bFIXME\b|\bXXX\b|\[\[[^\]]*\]\]")
# Claim-Anker: <!-- claim: K03-C07 --> oder <!-- claim: K03-C07, K03-C08 -->
MARKER_RE = re.compile(r"<!--\s*claim:\s*([^>]*?)\s*-->")
CLAIM_ID_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]*")

errors: list[str] = []
warnings: list[str] = []
marked_claims: dict[str, list[str]] = {}  # claim_id -> Kapiteldateien mit Anker


def read_csv_rows(path: str) -> list[dict]:
    if not os.path.exists(path):
        warnings.append(f"Datei fehlt: {os.path.relpath(path, ROOT)}")
        return []
    with open(path, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def collect_citations() -> dict[str, list[str]]:
    """key -> Liste der Kapiteldateien, in denen er vorkommt."""
    found: dict[str, list[str]] = {}
    if not os.path.isdir(CHAPTERS_DIR):
        warnings.append("Kein chapters/-Verzeichnis gefunden.")
        return found
    for name in sorted(os.listdir(CHAPTERS_DIR)):
        if not name.endswith(".md"):
            continue
        path = os.path.join(CHAPTERS_DIR, name)
        with open(path, encoding="utf-8") as fh:
            text = fh.read()
        for key in CITE_RE.findall(text):
            found.setdefault(key, [])
            if name not in found[key]:
                found[key].append(name)
        for marker in MARKER_RE.findall(text):
            for cid in CLAIM_ID_RE.findall(marker):
                marked_claims.setdefault(cid, [])
                if name not in marked_claims[cid]:
                    marked_claims[cid].append(name)
        for m in PLACEHOLDER_RE.finditer(text):
            errors.append(f"Platzhalter/TODO im Text: '{m.group(0)}' in chapters/{name}")
    return found


# --- Regel 7: Hilfsmittel für den Seitenabgleich -------------------------------------------------
#
# Aus einer PDF gewonnener Text ist nie zeichengleich mit dem, was ein Mensch als Zitat notiert:
# Wörter werden am Zeilenende getrennt, 'fi'/'fl' stehen oft als EIN verschmolzenes Zeichen in der
# Datei, und Anführungszeichen/Gedankenstriche gibt es in einem halben Dutzend Varianten. Darum wird
# vor dem Vergleich beides auf eine einfache Form gebracht.

_ZEICHEN_ERSATZ = {
    # verschmolzene Buchstaben (Ligaturen)
    "ﬁ": "fi", "ﬂ": "fl", "ﬀ": "ff", "ﬃ": "ffi", "ﬄ": "ffl",
    "ﬅ": "st", "ﬆ": "st",
    # Anführungszeichen aller Bauarten
    "«": '"', "»": '"', "„": '"', "“": '"', "”": '"', "‟": '"',
    "‘": "'", "’": "'", "‚": "'", "‹": "'", "›": "'",
    # Striche
    "‐": "-", "‑": "-", "‒": "-", "–": "-", "—": "-", "−": "-",
    # unsichtbares: weiches Trennzeichen, geschütztes Leerzeichen
    "­": "", " ": " ",
}


def normalisiere(text: str) -> str:
    """Bringt Zitat und Seitentext auf eine vergleichbare Form (siehe Kommentar oben)."""
    for alt, neu in _ZEICHEN_ERSATZ.items():
        text = text.replace(alt, neu)
    text = re.sub(r"-\s*\n\s*", "", text)   # am Zeilenende getrenntes Wort wieder zusammensetzen
    text = re.sub(r"\s+", " ", text)        # Zeilenumbrüche und Mehrfach-Leerzeichen → ein Leerzeichen
    # Kleinschreibung: der Sinn dieser Prüfung ist die SEITE, nicht die Groß-/Kleinschreibung. Sie
    # zu ignorieren macht den Abgleich unempfindlicher gegen Extraktionsfehler (z. B. Kapitälchen).
    return text.strip().casefold()


def erste_zahl(text: str) -> int | None:
    """'S. 42', '42', 'S. 42-43', 'S. 42 f.' → 42. Ohne Zahl: None."""
    treffer = re.search(r"\d+", text or "")
    return int(treffer.group(0)) if treffer else None


def markanter_teil(norm_zitat: str, laenge: int = 60, minimum: int = 40) -> str | None:
    """Ein Anfangsstück des Zitats als Rückfallebene.

    Ein einziges abweichend extrahiertes Zeichen lässt die Suche nach dem ganzen Zitat scheitern.
    Ein kürzeres Stück vom Anfang (an einer Wortgrenze abgeschnitten) ist deutlich robuster und
    bei 40+ Zeichen immer noch eindeutig genug, um nicht zufällig irgendwo zu treffen.
    """
    start = re.search(r"\w", norm_zitat)
    if not start:
        return None
    kern = norm_zitat[start.start():start.start() + laenge]
    if len(kern) < minimum:
        return None
    schnitt = kern.rfind(" ")
    if schnitt >= minimum:
        kern = kern[:schnitt]
    return kern


def fundstellen(doc, seiten_norm: list[str], zitat: str) -> list[int]:
    """Alle Seiten (1-BASIERT), auf denen das Zitat gefunden wird.

    Auf JEDER Seite wird dieselbe Suchstrategie angewandt — nur so ist die Aussage 'steht auf
    Seite X statt auf Seite Y' überhaupt belastbar.
    """
    norm = normalisiere(zitat)
    teil = markanter_teil(norm) if len(norm) > 60 else None
    treffer: list[int] = []
    for i in range(doc.page_count):
        gefunden = False
        try:
            # zuerst wörtlich — PyMuPDF gleicht dabei schon Silbentrennung aus
            gefunden = bool(doc[i].search_for(zitat))
        except Exception:
            pass
        if not gefunden:
            seite = seiten_norm[i]
            gefunden = bool(norm and norm in seite) or bool(teil and teil in seite)
        if gefunden:
            treffer.append(i + 1)   # Register zählt ab 1, PyMuPDF ab 0
    return treffer


def regel7_seitenpruefung(claims: list[dict], datei_by_key: dict[str, str]) -> int:
    """Prüft wörtliche Zitate gegen die Seite, die im claim-register.csv steht.

    Liefert die Zahl der tatsächlich geprüften Zitate (für den Bericht).
    """
    try:
        import fitz  # PyMuPDF
    except ImportError:
        warnings.append(
            "Die seitengenaue Zitatprüfung (Regel 7) ist nicht gelaufen: das Paket PyMuPDF "
            "('fitz') ist auf diesem Rechner nicht installiert. Mit 'pip install pymupdf' "
            "nachinstallieren, dann prüft das Gate wörtliche Zitate auch auf die richtige Seite."
        )
        return 0

    # Claims nach PDF bündeln: jede Datei wird nur EINMAL geöffnet und ihr Text nur einmal gelesen.
    nach_datei: dict[str, list[dict]] = {}
    for r in claims:
        if (r.get("beleg_typ") or "").strip().lower() != "direkt":
            continue                       # nur wörtliche Zitate haben eine prüfbare Fundstelle
        zitat = (r.get("zitat_kurz") or "").strip()
        if not zitat:
            continue
        if erste_zahl(r.get("seite", "")) is None:
            continue                       # keine Seitenangabe → nichts zu prüfen, kein Fehler
        datei = datei_by_key.get((r.get("quelle_key") or "").strip(), "")
        if not datei or not os.path.isfile(os.path.join(SOURCES_DIR, datei)):
            continue                       # PDF liegt nicht vor (normal: sources/ ist gitignored)
        nach_datei.setdefault(datei, []).append(r)

    geprueft = 0
    for datei in sorted(nach_datei):
        pfad = os.path.join(SOURCES_DIR, datei)
        try:
            doc = fitz.open(pfad)
        except Exception as e:
            warnings.append(
                f"Die Datei {datei} lässt sich nicht öffnen ({e}) — die Seitenangaben ihrer "
                f"wörtlichen Zitate konnten nicht geprüft werden."
            )
            continue
        try:
            seiten_norm = [normalisiere(doc[i].get_text()) for i in range(doc.page_count)]
            for r in nach_datei[datei]:
                cid = (r.get("claim_id") or "?").strip()
                key = (r.get("quelle_key") or "").strip()
                roh_seite = (r.get("seite") or "").strip()
                nr = erste_zahl(roh_seite)
                zitat = (r.get("zitat_kurz") or "").strip()
                geprueft += 1

                if not 1 <= nr <= doc.page_count:
                    errors.append(
                        f"Seitenangabe unmöglich: Claim {cid} nennt Seite {nr} von [@{key}], "
                        f"die Datei {datei} hat aber nur {doc.page_count} Seiten."
                    )
                    continue

                treffer = fundstellen(doc, seiten_norm, zitat)
                if nr in treffer:
                    continue
                if treffer:
                    # Eindeutiger Fall: das Zitat steht nachweislich im Dokument, nur woanders.
                    errors.append(
                        f"Seitenangabe falsch: Claim {cid} belegt mit '{roh_seite}' aus [@{key}], "
                        f"das wörtliche Zitat steht dort aber nicht — gefunden auf Seite "
                        f"{', '.join(str(s) for s in treffer)}. Bitte die Seitenangabe im "
                        f"claim-register.csv korrigieren."
                    )
                else:
                    # BEWUSST nur eine Warnung: Aus PDFs gewonnener Text weicht regelmäßig vom
                    # Original ab — Wörter werden am Zeilenende getrennt, 'fi'/'fl' stehen als ein
                    # einziges verschmolzenes Zeichen in der Datei, Sonderzeichen und
                    # Spaltensatz verschieben die Reihenfolge. Ein korrekt abgeschriebenes Zitat
                    # ist deshalb oft maschinell nicht auffindbar. Würde dieser Fall blockieren,
                    # stoppte das Gate laufend einwandfreie Arbeiten — es wäre unbrauchbar.
                    warnings.append(
                        f"Wörtliches Zitat zu Claim {cid} ([@{key}], {roh_seite}) wurde in {datei} "
                        f"an keiner Stelle gefunden. Das blockiert den Build absichtlich nicht, "
                        f"weil Trennstriche am Zeilenende, verschmolzene Buchstaben (fi/fl) und "
                        f"Sonderzeichen ein richtiges Zitat oft unauffindbar machen. Es kann aber "
                        f"auch heißen, dass das Zitat SO NICHT in der Quelle steht — bitte von "
                        f"Hand in der Quelle nachsehen."
                    )
        finally:
            doc.close()
    return geprueft


def sha256_der_datei(pfad: str) -> str:
    h = hashlib.sha256()
    with open(pfad, "rb") as fh:
        for block in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def regel8_pruefsummen(cited: dict[str, list[str]], datei_by_key: dict[str, str]) -> None:
    """Prüft, ob die PDFs der zitierten Quellen seit dem Scan unverändert sind."""
    fehlende_pdfs: list[str] = []
    for key in sorted(cited):
        datei = datei_by_key.get(key, "")
        if not datei:
            continue
        pfad = os.path.join(SOURCES_DIR, datei)
        if not os.path.isfile(pfad):
            fehlende_pdfs.append(datei)
            continue
        sha_pfad = os.path.join(TEXT_DIR, os.path.splitext(datei)[0] + ".sha256")
        if not os.path.isfile(sha_pfad):
            warnings.append(
                f"Für {datei} (Quelle [@{key}]) gibt es keine Prüfsumme "
                f"(projekt/sources/_text/{os.path.splitext(datei)[0]}.sha256 fehlt). Ältere "
                f"Projekte haben sie noch nicht; beim nächsten Lauf von pdf-text-sidecar.py "
                f"entsteht sie."
            )
            continue
        try:
            with open(sha_pfad, encoding="utf-8") as fh:
                zeile = fh.read().strip()
        except OSError as e:
            warnings.append(f"Prüfsumme für {datei} nicht lesbar ({e}).")
            continue
        notiert = zeile.split()[0].lower() if zeile.split() else ""
        if not re.fullmatch(r"[0-9a-f]{64}", notiert):
            warnings.append(
                f"Die Prüfsummen-Datei zu {datei} ist nicht lesbar (erwartet wird eine Zeile "
                f"'<64 Zeichen>  {datei}'). Neu erzeugen mit pdf-text-sidecar.py."
            )
            continue
        if sha256_der_datei(pfad) != notiert:
            errors.append(
                f"Prüfsumme stimmt nicht: die Datei {datei} (Quelle [@{key}]) ist nicht mehr "
                f"dieselbe wie beim Scan — sie wurde ausgetauscht oder verändert. Damit können "
                f"ALLE Seitenangaben, die aus dieser Quelle stammen, auf die falsche Stelle "
                f"zeigen. Deshalb blockiert das den Build. Bitte den Text-Sidecar neu erzeugen "
                f"(python .claude/scripts/pdf-text-sidecar.py) und die Belege dieser Quelle "
                f"erneut prüfen."
            )
    if fehlende_pdfs:
        # Gesammelt, nicht einzeln: in einem frischen Klon fehlen ALLE PDFs (sources/ ist
        # gitignored). Das ist kein Fehler, nur der Hinweis, dass Regel 7 und 8 hier nichts prüfen.
        warnings.append(
            f"{len(fehlende_pdfs)} zitierte Quelle(n) liegen nicht als Datei in projekt/sources/ "
            f"({', '.join(sorted(set(fehlende_pdfs)))}). Für sie entfallen die Seitenprüfung und "
            f"der Prüfsummen-Abgleich. In einem frischen Klon ist das normal — PDFs werden nie "
            f"eingecheckt."
        )


def main() -> int:
    quellen = read_csv_rows(QUELLEN_CSV)
    claims = read_csv_rows(CLAIM_CSV)

    status_by_key = {r.get("key", "").strip(): r.get("status", "").strip().upper()
                     for r in quellen if r.get("key", "").strip()}
    citable = {k for k, s in status_by_key.items() if s == "CITABLE"}

    # bib-Schlüssel
    bib_keys: set[str] = set()
    if os.path.exists(BIB):
        with open(BIB, encoding="utf-8") as fh:
            bib_keys = set(BIB_KEY_RE.findall(fh.read()))
    else:
        warnings.append("Datei fehlt: projekt/build/literatur.bib")

    cited = collect_citations()

    # 1 + 2: jeder verwendete Schlüssel CITABLE und in der .bib
    for key, files in sorted(cited.items()):
        loc = ", ".join(files)
        if key not in status_by_key:
            errors.append(f"Zitierschlüssel [@{key}] (in {loc}) fehlt im Quellen-Register.")
        elif key not in citable:
            errors.append(
                f"Zitierschlüssel [@{key}] (in {loc}) hat Status "
                f"'{status_by_key[key] or 'leer'}', nicht 'CITABLE'."
            )
        if key not in bib_keys:
            errors.append(f"Zitierschlüssel [@{key}] (in {loc}) fehlt in literatur.bib.")

    # 3: jeder .bib-Eintrag muss im Register CITABLE sein
    for key in sorted(bib_keys):
        if key not in citable:
            errors.append(
                f"literatur.bib enthält '{key}', der im Register nicht 'CITABLE' ist "
                f"(Status: '{status_by_key.get(key, 'fehlt')}')."
            )

    # 4: Belege im claim-register zu jedem zitierten Schlüssel.
    #    Granularität ist die Quelle (key), nicht der einzelne Claim — im Text steht keine
    #    claim_id. Darum:
    #      FEHLER : ein zitierter Schlüssel hat KEINEN BELEGT-Claim (unbelegt zitiert / Beleg
    #               noch OFFEN oder UNCERTAIN).
    #      WARNUNG: ein zitierter Schlüssel trägt zusätzlich noch OFFEN-/UNCERTAIN-Claims — der
    #               zitations-pruefer muss inhaltlich prüfen, dass die Aussage von einem BELEGT-
    #               Claim gedeckt ist (nicht von einem offenen/unsicheren).
    belegt_keys: set[str] = set()
    offen_by_key: dict[str, list[str]] = {}
    for r in claims:
        k = r.get("quelle_key", "").strip()
        st = r.get("status", "").strip().upper()
        cid = r.get("claim_id", "").strip() or "?"
        if not k:
            continue
        if st == "BELEGT":
            belegt_keys.add(k)
        elif st in ("OFFEN", "UNCERTAIN"):
            offen_by_key.setdefault(k, []).append(f"{cid}:{st}")
    for key, files in sorted(cited.items()):
        loc = ", ".join(files)
        if key not in belegt_keys:
            errors.append(
                f"Zitierschlüssel [@{key}] (in {loc}) hat im claim-register.csv keinen Claim mit "
                f"Status BELEGT — unbelegt zitiert oder Beleg noch OFFEN/UNCERTAIN."
            )
        if key in offen_by_key:
            warnings.append(
                f"Zitierschlüssel [@{key}] (in {loc}) trägt noch ungeklärte Claims "
                f"({', '.join(offen_by_key[key])}). Der zitations-pruefer muss prüfen, dass die "
                f"zitierte Aussage von einem BELEGT-Claim gedeckt ist."
            )

    # 6: Claim-Anker im Text — punktgenaue Beleg-Zuordnung.
    status_by_claim = {r.get("claim_id", "").strip(): r.get("status", "").strip().upper()
                       for r in claims if r.get("claim_id", "").strip()}
    for cid, files in sorted(marked_claims.items()):
        loc = ", ".join(files)
        if cid not in status_by_claim:
            errors.append(
                f"Verwaister Claim-Anker <!-- claim: {cid} --> (in {loc}): keine solche claim_id im "
                f"claim-register.csv."
            )
        elif status_by_claim[cid] != "BELEGT":
            errors.append(
                f"Claim-Anker <!-- claim: {cid} --> (in {loc}) hängt an einem Claim mit Status "
                f"'{status_by_claim[cid] or 'leer'}', nicht 'BELEGT'. Erst belegen/klären."
            )

    # 7 + 8: Abgleich gegen die tatsächlichen PDFs in projekt/sources/.
    datei_by_key = {r.get("key", "").strip(): (r.get("datei") or "").strip()
                    for r in quellen if r.get("key", "").strip()}
    gepruefte_zitate = regel7_seitenpruefung(claims, datei_by_key)
    regel8_pruefsummen(cited, datei_by_key)

    # Bericht
    print("== validate-citations.py ==")
    print(f"Projekt-Root : {ROOT}")
    print(f"Kapitel zitiert {len(cited)} Schlüssel | Anker: {len(marked_claims)} Claims | "
          f"Register: {len(status_by_key)} ({len(citable)} CITABLE) | "
          f"literatur.bib: {len(bib_keys)} Einträge")
    print(f"Seitengenau geprüfte wörtliche Zitate: {gepruefte_zitate}")
    if warnings:
        print("\nHinweise:")
        for w in warnings:
            print(f"  - {w}")
    if errors:
        print(f"\nFEHLER ({len(errors)}) — Build wird blockiert:")
        for e in errors:
            print(f"  ✗ {e}")
        print("\nErgebnis: BLOCKIERT.")
        return 1
    print("\nErgebnis: OK — keine Zitations-/Beleg-Fehler gefunden.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
