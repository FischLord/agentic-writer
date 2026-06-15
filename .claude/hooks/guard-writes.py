#!/usr/bin/env python3
"""guard-writes.py — PreToolUse-Hook (Matcher: Write|Edit).

Erzwingt die Schreibregeln des Systems hart, unabhängig vom Permission-Modus:

  1. projekt/chapters/**  -> nur `schreibagent` oder die Hauptsession (Mensch).
  2. planning/forschungsfrage.md und outline/gliederung.md
                          -> nur die Hauptsession (Mensch); kein Subagent.
  3. quellen-register.csv mit Status CITABLE im neuen Inhalt
                          -> nur `quellenpruefer` oder die Hauptsession (best effort).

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


def rel_path(file_path: str, project_dir: str) -> str:
    """Normalisiert file_path zu einem projektrelativen POSIX-Pfad.

    Liefert den Pfad mit '/'-Trennern. Liegt der Pfad außerhalb des Projektverzeichnisses,
    wird der normalisierte absolute Pfad zurückgegeben (dann greift keine projekt/-Regel).
    """
    if not file_path:
        return ""
    p = os.path.normpath(file_path)
    if not os.path.isabs(p) and project_dir:
        p = os.path.normpath(os.path.join(project_dir, p))
    if project_dir:
        project_dir = os.path.normpath(project_dir)
        try:
            rel = os.path.relpath(p, project_dir)
        except ValueError:
            rel = p
        # Innerhalb des Projekts? (kein '..'-Aufstieg)
        if not rel.startswith(".."):
            return rel.replace(os.sep, "/")
    return p.replace(os.sep, "/")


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
    rel = rel_path(file_path, project_dir)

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
