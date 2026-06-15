#!/usr/bin/env python3
"""validate-citations.py — Zitations-Gate vor dem finalen Build.

KEIN Hook, sondern ein Skript, das /build-final als ERSTEN Schritt aufruft. Exit-Code != 0
stoppt den Build. Prüft beidseitig die Integrität der Belege:

  1. Jeder im Text (projekt/chapters/**.md) verwendete Zitierschlüssel [@key] existiert im
     Quellen-Register mit Status CITABLE.
  2. Jeder verwendete Schlüssel steht in projekt/build/literatur.bib.
  3. Jeder Eintrag in literatur.bib hat eine Entsprechung im Register mit Status CITABLE.
  4. Kein im Text verwendeter Schlüssel gehört zu einem Claim mit Status UNCERTAIN
     (claim-register.csv).
  5. Keine Platzhalter/TODOs im Text (TBD, TODO, FIXME, XXX, «…», unausgefüllte Marker).

Aufruf:  python3 .claude/hooks/validate-citations.py [PROJEKT_ROOT]
"""

import csv
import os
import re
import sys

# Projekt-Root: Argument > CLAUDE_PROJECT_DIR > zwei Ebenen über diesem Skript.
SCRIPT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ROOT = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("CLAUDE_PROJECT_DIR", SCRIPT_ROOT)

CHAPTERS_DIR = os.path.join(ROOT, "projekt", "chapters")
QUELLEN_CSV = os.path.join(ROOT, "projekt", "research", "quellen-register.csv")
CLAIM_CSV = os.path.join(ROOT, "projekt", "research", "claim-register.csv")
BIB = os.path.join(ROOT, "projekt", "build", "literatur.bib")

CITE_RE = re.compile(r"(?<![A-Za-z0-9_])@([A-Za-z0-9_][\w:.\-]*)")
BIB_KEY_RE = re.compile(r"^\s*@\w+\s*\{\s*([^,\s]+)\s*,", re.MULTILINE)
PLACEHOLDER_RE = re.compile(r"\bTBD\b|\bTODO\b|\bFIXME\b|\bXXX\b|«[^»]*»")

errors: list[str] = []
warnings: list[str] = []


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
        for m in PLACEHOLDER_RE.finditer(text):
            errors.append(f"Platzhalter/TODO im Text: '{m.group(0)}' in chapters/{name}")
    return found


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

    # 4: kein verwendeter Schlüssel hängt an einem UNCERTAIN-Claim
    uncertain_keys: dict[str, list[str]] = {}
    for r in claims:
        if r.get("status", "").strip().upper() == "UNCERTAIN":
            k = r.get("quelle_key", "").strip()
            cid = r.get("claim_id", "").strip() or "?"
            if k:
                uncertain_keys.setdefault(k, []).append(cid)
    for key, files in sorted(cited.items()):
        if key in uncertain_keys:
            errors.append(
                f"Zitierschlüssel [@{key}] (in {', '.join(files)}) belegt Claim(s) mit Status "
                f"UNCERTAIN: {', '.join(uncertain_keys[key])}. Erst klären oder entfernen."
            )

    # Bericht
    print("== validate-citations.py ==")
    print(f"Projekt-Root : {ROOT}")
    print(f"Kapitel zitiert {len(cited)} Schlüssel | Register: {len(status_by_key)} "
          f"({len(citable)} CITABLE) | literatur.bib: {len(bib_keys)} Einträge")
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
