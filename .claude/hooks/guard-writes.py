#!/usr/bin/env python3
"""guard-writes.py — PreToolUse-Hook (Matcher: Write|Edit).

Erzwingt die Schreibregeln des Systems hart, unabhängig vom Permission-Modus:

  0. Alles außerhalb des Projektverzeichnisses -> niemand, auch nicht die Hauptsession.
  1. projekt/chapters/**  -> nur `schreibagent` oder die Hauptsession (Mensch).
  2. planning/forschungsfrage.md und outline/gliederung.md
                          -> nur die Hauptsession (Mensch); kein Subagent.
  3. quellen-register.csv mit Status CITABLE im neuen Inhalt
                          -> nur `quellenpruefer` oder die Hauptsession (best effort).

Regel 0 ist der Zaun um alle anderen: Die Regeln 1–3 greifen über projektrelative Pfade und
liefen für Pfade außerhalb des Projekts sonst ins Leere — ein Write auf einen absoluten Pfad
irgendwo auf der Platte fiele aus jeder Regel heraus und wäre erlaubt. Das ist kein
theoretisches Loch: Ein Spike-Lauf hat genau das ausgelöst (das Modell konstruierte einen Pfad
außerhalb seines cwd und legte die Datei im echten Repository an). Der Zaun gilt darum für alle
Aufrufer, auch für die Hauptsession — er schützt nicht vor dem Menschen, sondern vor der
irrenden Maschine.

Einzige Ausnahme ist der Temp-Ordner des Betriebssystems: Dort liegen Wegwerf-Dateien (u. a. das
Scratchpad von Claude Code), nichts davon ist Bestandteil der Arbeit. Der Zaun schützt die echten
Dateien des Menschen, nicht den Papierkorb.

Erkennung der Hauptsession (= Mensch): das Hook-Input enthält dann KEIN `agent_id`.
Aus einem Subagent heraus liefert Claude Code `agent_id` und `agent_type`.

Ein- und Ausgabe folgen dem PreToolUse-Hook-Kontrakt:
  - Eingabe: JSON auf stdin.
  - Verweigern: JSON auf stdout mit hookSpecificOutput.permissionDecision == "deny", Exit 0.
  - Erlauben: keine Ausgabe, Exit 0 (Standardverhalten greift).

Der Hook ist bewusst fail-open bei eigenen Fehlern (z. B. kaputtes JSON): er blockiert dann nicht,
um die Sitzung nicht handlungsunfähig zu machen. Die inhaltliche Absicherung der Zitate übernimmt
zusätzlich validate-citations.py vor dem finalen Build.
"""

import json
import os
import sys
import tempfile


def deny(reason: str) -> None:
    """Verweigert den Tool-Aufruf mit Begründung und beendet den Hook."""
    print(json.dumps({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": reason,
        }
    }))
    sys.exit(0)


def allow() -> None:
    """Lässt den Tool-Aufruf zu (Standardverhalten) und beendet den Hook."""
    sys.exit(0)


def under(path: str, root: str) -> bool:
    """True, wenn der (absolute, normalisierte) path innerhalb von root liegt.

    Auf Windows vergleicht os.path.relpath case-insensitiv. Ein anderes Laufwerk löst
    ValueError aus und zählt als außerhalb.
    """
    if not root:
        return False
    try:
        rel = os.path.relpath(path, os.path.normpath(root))
    except ValueError:
        return False
    return not (rel == ".." or rel.startswith(".." + os.sep))


def rel_path(file_path: str, project_dir: str):
    """Normalisiert file_path und verortet ihn gegenüber dem Projektverzeichnis.

    Liefert (inside, path) mit '/'-Trennern:
      - inside=True  -> path ist projektrelativ (Grundlage der Regeln 1-3).
      - inside=False -> path liegt außerhalb; der normalisierte absolute Pfad wird
                        zurückgegeben (Regel 0 verweigert ihn, sofern er nicht im
                        Temp-Ordner liegt).
      - inside=None  -> nicht entscheidbar, weil kein Projektverzeichnis bekannt ist
                        (CLAUDE_PROJECT_DIR fehlt und der Hook-Input trägt kein cwd).
                        Dann greift wie bisher fail-open.
    """
    if not file_path:
        return None, ""
    p = os.path.normpath(file_path)
    if not project_dir:
        return None, p.replace(os.sep, "/")
    if not os.path.isabs(p):
        p = os.path.normpath(os.path.join(project_dir, p))
    if not under(p, project_dir):
        return False, p.replace(os.sep, "/")
    rel = os.path.relpath(p, os.path.normpath(project_dir))
    return True, rel.replace(os.sep, "/")


def is_disposable(file_path: str, project_dir: str) -> bool:
    """True, wenn der Pfad im Temp-Ordner des Betriebssystems liegt (Wegwerf-Bereich)."""
    if not file_path:
        return False
    p = os.path.normpath(file_path)
    if not os.path.isabs(p) and project_dir:
        p = os.path.normpath(os.path.join(project_dir, p))
    try:
        return under(p, tempfile.gettempdir())
    except Exception:
        return False


def new_content(tool_name: str, tool_input: dict) -> str:
    """Der Text, der durch diesen Write/Edit in die Datei gelangt (best effort)."""
    if tool_name == "Write":
        return tool_input.get("content", "") or ""
    if tool_name == "Edit":
        return tool_input.get("new_string", "") or ""
    return ""


def main() -> None:
    raw = sys.stdin.read()
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        # Eingabe unlesbar -> nicht blockieren.
        allow()
        return

    tool_name = data.get("tool_name", "")
    tool_input = data.get("tool_input", {}) or {}
    agent_id = data.get("agent_id")          # fehlt in der Hauptsession (Mensch)
    agent_type = data.get("agent_type", "")
    project_dir = os.environ.get("CLAUDE_PROJECT_DIR", "") or data.get("cwd", "")

    is_main_session = not agent_id           # Mensch steuert direkt

    file_path = tool_input.get("file_path", "")
    inside, rel = rel_path(file_path, project_dir)

    # --- Regel 0: Zaun um das Projektverzeichnis ------------------------------
    # Gilt für alle, auch für die Hauptsession: Ohne diesen Zaun fällt ein Write auf einen
    # Pfad außerhalb des Projekts aus den Regeln 1-3 heraus und wäre erlaubt.
    # Ausgenommen ist nur der Temp-Ordner (Wegwerf-Dateien, u. a. das Scratchpad).
    if inside is False and not is_disposable(file_path, project_dir):
        deny(
            f"Schreibzugriff außerhalb des Projektverzeichnisses ist nicht erlaubt. "
            f"Ziel: '{rel}'. Projekt: '{project_dir}'. Dieses System schreibt ausschließlich "
            f"innerhalb des Repositories — vor allem nach 'projekt/'. Ist der Pfad wirklich "
            f"gewollt, prüfe ihn: häufig steckt ein falsch zusammengesetzter absoluter Pfad "
            f"dahinter, nicht die Absicht, außerhalb zu schreiben."
        )

    # --- Regel 1: Haupttext ---------------------------------------------------
    if rel.startswith("projekt/chapters/"):
        if is_main_session or agent_type == "schreibagent":
            allow()
        deny(
            f"Schreibzugriff auf projekt/chapters/ ist nur dem Agenten 'schreibagent' "
            f"oder der menschlichen Hauptsession erlaubt. Aufrufender Agent: "
            f"'{agent_type or 'unbekannt'}'. Prüf-/Vorarbeitsagenten geben Vorschläge "
            f"als Bericht zurück und ändern den Haupttext nicht."
        )

    # --- Regel 2: Frage und Gliederung nur durch den Menschen -----------------
    protected_human_only = (
        "projekt/planning/forschungsfrage.md",
        "projekt/outline/gliederung.md",
    )
    if rel in protected_human_only:
        if is_main_session:
            allow()
        deny(
            f"'{rel}' darf nur die menschliche Hauptsession schreiben (TOR 1 / TOR 2). "
            f"Der Agent '{agent_type or 'unbekannt'}' macht Vorschläge in seiner Antwort; "
            f"die Freigabe und das Festschreiben erfolgen durch den Menschen."
        )

    # --- Regel 3: CITABLE nur durch quellenpruefer (best effort) --------------
    if rel.endswith("research/quellen-register.csv"):
        if "CITABLE" in new_content(tool_name, tool_input):
            if not (is_main_session or agent_type == "quellenpruefer"):
                deny(
                    f"Den Status 'CITABLE' im Quellen-Register darf nur der Agent "
                    f"'quellenpruefer' oder der Mensch setzen. Aufrufender Agent: "
                    f"'{agent_type or 'unbekannt'}'."
                )
        allow()

    # --- Standard: erlauben ---------------------------------------------------
    allow()


if __name__ == "__main__":
    main()
