#!/usr/bin/env python3
"""Prueft guard-writes.py — die Wache ueber die Schreibregeln.

Aufruf:  python .claude/hooks/test-guard-writes.py
Exit 0 = alles gruen, Exit 1 = mindestens ein Fall gescheitert.

Der Hook wird als echter Subprozess mit JSON auf stdin gefahren — genau so, wie Claude Code
ihn aufruft. Damit prueft der Test den Kontrakt, nicht die Interna.

  ALLOW = keine Ausgabe, Exit 0 (Standardverhalten greift)
  DENY  = hookSpecificOutput.permissionDecision == "deny"

Warum es diesen Test gibt: Regel 0 (der Zaun um das Projektverzeichnis) schliesst ein real
aufgetretenes Fail-open — ein Agent konstruierte einen Pfad ausserhalb seines cwd und legte
die Datei an, weil die Regeln 1-3 nur projektrelativ greifen. Solche Luecken sind lautlos:
Ohne Test faellt nicht auf, wenn die Wache durchwinkt.
"""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
HOOK = os.path.join(HERE, "guard-writes.py")
PROJ = os.path.normpath(os.path.join(HERE, "..", ".."))
TMP = tempfile.gettempdir()


def run(payload, project_dir=PROJ, raw=None):
    """Faehrt den Hook als Subprozess und liefert (ENTSCHEIDUNG, begruendung)."""
    env = os.environ.copy()
    env.pop("CLAUDE_PROJECT_DIR", None)
    if project_dir is not None:
        env["CLAUDE_PROJECT_DIR"] = project_dir
    stdin = raw if raw is not None else json.dumps(payload)
    p = subprocess.run([sys.executable, HOOK], input=stdin,
                       capture_output=True, text=True, env=env)
    if p.returncode != 0:
        return "CRASH", p.stderr.strip()[:200]
    out = p.stdout.strip()
    if not out:
        return "ALLOW", ""
    try:
        h = json.loads(out)["hookSpecificOutput"]
        return h["permissionDecision"].upper(), h["permissionDecisionReason"][:90]
    except (ValueError, KeyError):
        return "UNPARSED", out[:200]


def w(path, content="x", agent=None, tool="Write"):
    """Baut einen PreToolUse-Input. agent=None -> Hauptsession (kein agent_id, wie im Original)."""
    tool_input = {"file_path": path}
    tool_input["content" if tool == "Write" else "new_string"] = content
    data = {"tool_name": tool, "tool_input": tool_input}
    if agent:
        data["agent_id"] = "testagent0000001"
        data["agent_type"] = agent
    return data


def p(*parts):
    return os.path.join(PROJ, *parts)


CASES = [
    # --- Regel 0: Zaun um das Projektverzeichnis ---
    ("R0 Hauptsession schreibt ausserhalb (real aufgetretenes Fail-open)",
     w(PROJ + "-woanders/evil.md"), "DENY"),
    ("R0 Subagent schreibt ausserhalb",
     w(os.path.join(os.path.expanduser("~"), "evil.md"), agent="roter-faden"), "DENY"),
    ("R0 Traversal aus dem Projekt heraus",
     w(p("projekt", "..", "..", "evil.md")), "DENY"),
    ("R0 Relativer Traversal-Pfad",
     w(os.path.join("..", "..", "evil.md")), "DENY"),
    ("R0 Edit (nicht nur Write) ausserhalb",
     w(os.path.join(os.path.expanduser("~"), "evil.md"), agent="stil-agent", tool="Edit"), "DENY"),
    ("R0 Nachbarordner mit gleichem Praefix (kein Praefix-Trugschluss)",
     w(PROJ + "-2/projekt/chapters/x.md", agent="schreibagent"), "DENY"),
    ("R0 Temp-Ordner ist ausgenommen (Wegwerf-Bereich)",
     w(os.path.join(TMP, "claude", "scratch", "notiz.md")), "ALLOW"),
    ("R0 Temp-Ordner auch fuer Subagenten",
     w(os.path.join(TMP, "claude", "scratch", "notiz.md"), agent="roter-faden"), "ALLOW"),

    # --- Regel 1: Haupttext ---
    ("R1 schreibagent -> chapters/",
     w(p("projekt", "chapters", "03-theorie.md"), agent="schreibagent"), "ALLOW"),
    ("R1 Mensch -> chapters/",
     w(p("projekt", "chapters", "03-theorie.md")), "ALLOW"),
    ("R1 Pruefagent -> chapters/",
     w(p("projekt", "chapters", "03-theorie.md"), agent="roter-faden"), "DENY"),
    ("R1 Relativer Pfad in chapters/ durch Pruefagent",
     w(os.path.join("projekt", "chapters", "03-theorie.md"), agent="kritischer-gutachter"), "DENY"),

    # --- Regel 2: Frage und Gliederung nur durch den Menschen ---
    ("R2 Mensch -> forschungsfrage.md",
     w(p("projekt", "planning", "forschungsfrage.md")), "ALLOW"),
    ("R2 Subagent -> forschungsfrage.md",
     w(p("projekt", "planning", "forschungsfrage.md"), agent="forschungsfrage"), "DENY"),
    ("R2 schreibagent -> gliederung.md",
     w(p("projekt", "outline", "gliederung.md"), agent="schreibagent"), "DENY"),
    ("R2 Mensch -> gliederung.md",
     w(p("projekt", "outline", "gliederung.md")), "ALLOW"),

    # --- Regel 3: CITABLE nur durch quellenpruefer ---
    ("R3 quellenpruefer setzt CITABLE",
     w(p("projekt", "research", "quellen-register.csv"),
       content="k,a,2020,1,t,typ,d.pdf,hoch,CITABLE,qp,-", agent="quellenpruefer"), "ALLOW"),
    ("R3 anderer Agent setzt CITABLE",
     w(p("projekt", "research", "quellen-register.csv"),
       content="k,a,2020,1,t,typ,d.pdf,hoch,CITABLE,x,-", agent="quellen-scanner"), "DENY"),
    ("R3 Scanner setzt GESCANNT (kein CITABLE)",
     w(p("projekt", "research", "quellen-register.csv"),
       content="k,a,2020,1,t,typ,d.pdf,hoch,GESCANNT,x,-", agent="quellen-scanner"), "ALLOW"),

    # --- Bestehende Wege duerfen nicht brechen ---
    ("Normale Repo-Datei (README)",
     w(p("README.md")), "ALLOW"),
    ("Review-Bericht durch den Orchestrator",
     w(p("projekt", "reviews", "kapitel-03-roter-faden.md")), "ALLOW"),
    ("neue-arbeit: Archivordner im Repo",
     w(p("projekt-archiv-2026-07-17", "status.md")), "ALLOW"),
    ("Datei mit fuehrenden Punkten im Namen",
     w(p("..versteckt.md")), "ALLOW"),

    # --- Fail-open-Verhalten (bewusst: Hook darf die Sitzung nie lahmlegen) ---
    ("Leerer file_path",
     w(""), "ALLOW"),
    ("Kaputtes JSON",
     None, "ALLOW"),
    ("Kein CLAUDE_PROJECT_DIR -> nicht entscheidbar",
     w(os.path.join(os.path.expanduser("~"), "x.md")), "ALLOW"),
]


def main():
    fails = []
    print(f"guard-writes.py  |  Projekt: {PROJ}")
    print(f"{'':5}{'IST':9} {'SOLL':9}  FALL")
    print("-" * 88)
    for name, payload, expect in CASES:
        if payload is None:
            got, reason = run(None, raw="{kaputt")
        elif "Kein CLAUDE_PROJECT_DIR" in name:
            got, reason = run(payload, project_dir=None)
        else:
            got, reason = run(payload)
        ok = got == expect
        if not ok:
            fails.append(name)
        print(f"{'ok   ' if ok else 'FAIL '}{got:9} {expect:9}  {name}")
        if not ok and reason:
            print(f"       -> {reason}")
    print("-" * 88)
    print(f"{len(CASES) - len(fails)}/{len(CASES)} bestanden")
    if fails:
        print("\nGescheitert:")
        for f in fails:
            print(f"  - {f}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
