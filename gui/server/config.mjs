/**
 * Pfade und Konstanten. Eine Stelle, an der steht, wo was liegt.
 *
 * Die GUI ist ein Aufsatz auf das Repository, keine zweite Wahrheit: Sie liest und schreibt
 * ausschliesslich unterhalb von REPO. Ihren eigenen Betriebszustand (welcher Lauf gehoert zu
 * welcher SDK-Session) haelt sie in gui/state/ — das ist Betrieb, nicht Inhalt der Arbeit.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

/**
 * Zwei getrennte Orte:
 *   GUI_HOME  — wo der Server-Code, die Web-Assets und der Betriebszustand liegen (fest am Code-Ort).
 *   REPO      — das bearbeitete Repository (projekt/, .claude/). Per AGENTIC_WRITER_REPO umlenkbar,
 *               damit dieselbe GUI-Installation verschiedene Arbeiten fahren kann und Tests gegen
 *               eine Wegwerf-Kopie laufen koennen, ohne die echte Arbeit anzufassen.
 * Im Normalfall sind beide dasselbe Repo (GUI liegt im Repo).
 */
export const GUI = path.resolve(here, '..')
export const GUI_HOME = GUI
export const WEB = path.join(GUI_HOME, 'web')
// STATE_DIR ist per ENV umlenkbar — Tests isolieren so ihren Lauf-Zustand vom echten Betrieb.
export const STATE_DIR = process.env.GUI_STATE_DIR
  ? path.resolve(process.env.GUI_STATE_DIR)
  : path.join(GUI_HOME, 'state')
export const RUNS_FILE = path.join(STATE_DIR, 'runs.json')
export const LOCK_FILE = path.join(STATE_DIR, 'orchestrator.lock')

/** Wurzel des bearbeiteten Repositories. */
export const REPO = process.env.AGENTIC_WRITER_REPO
  ? path.resolve(process.env.AGENTIC_WRITER_REPO)
  : path.resolve(GUI, '..')

export const PROJEKT = path.join(REPO, 'projekt')

export const PATHS = {
  status: path.join(PROJEKT, 'status.md'),
  decisions: path.join(PROJEKT, 'decisions.md'),
  vorgaben: path.join(PROJEKT, 'vorgaben.md'),
  stilprofil: path.join(PROJEKT, 'stilprofil.md'),
  forschungsfrage: path.join(PROJEKT, 'planning', 'forschungsfrage.md'),
  gliederung: path.join(PROJEKT, 'outline', 'gliederung.md'),
  quellenRegister: path.join(PROJEKT, 'research', 'quellen-register.csv'),
  claimRegister: path.join(PROJEKT, 'research', 'claim-register.csv'),
  suchauftraege: path.join(PROJEKT, 'research', 'suchauftraege.md'),
  landkarte: path.join(PROJEKT, 'research', 'quellen-landkarte.md'),
  sources: path.join(PROJEKT, 'sources'),
  chapters: path.join(PROJEKT, 'chapters'),
  reviews: path.join(PROJEKT, 'reviews'),
  argumentation: path.join(PROJEKT, 'planning', 'argumentation'),
  exzerpte: path.join(PROJEKT, 'research', 'exzerpte'),
  stilreferenzen: path.join(PROJEKT, 'stilreferenzen'),
  build: path.join(PROJEKT, 'build'),
  buildOut: path.join(PROJEKT, 'build', 'out'),
  literatur: path.join(PROJEKT, 'build', 'literatur.bib'),
  csl: path.join(PROJEKT, 'build', 'stil.csl'),
  referenceDocx: path.join(PROJEKT, 'build', 'reference.docx'),
}

/**
 * Optionen fuer JEDEN query()-Aufruf.
 *
 * settingSources: ['project'] ist Pflicht, nicht Kuer. Ohne die Angabe laedt das SDK per Default
 * *alle* Quellen — im Spike zogen dabei private Nutzer-Plugins mit ein, deren SessionStart-Hook
 * ~6000 Zeichen Fremdanweisungen vor die Sitzung schob. Das Verhalten der Pipeline haenge sonst
 * an der privaten ~/.claude-Konfiguration des jeweiligen Nutzers statt am Repository.
 *
 * bypassPermissions: Der Mensch soll Tore freigeben, keine Werkzeug-Dialoge wegklicken. Tragfaehig
 * ist das nur, weil die Schreibregeln unabhaengig vom Permission-Modus greifen: die tools-Allowlist
 * der Agents (Linie 1) und der PreToolUse-Hook guard-writes.py (Linie 2, inkl. Pfad-Zaun um das
 * Projektverzeichnis). Beides wurde unter dem SDK empirisch geprueft.
 */
export const SDK_BASE_OPTIONS = {
  cwd: REPO,
  settingSources: ['project'],
  permissionMode: 'bypassPermissions',
  allowDangerouslySkipPermissions: true,
}

/** Erlaubte Endungen je Ablage-Zweck (Upload-Whitelist). */
export const UPLOAD_KINDS = {
  quelle: { dir: PATHS.sources, ext: ['.pdf'], label: 'Quelle (PDF)' },
  stilreferenz: {
    dir: PATHS.stilreferenzen,
    ext: ['.pdf', '.docx', '.md', '.txt', '.odt'],
    label: 'Eigener frueherer Text',
  },
  leitfaden: {
    dir: PROJEKT,
    ext: ['.pdf', '.docx', '.md', '.txt', '.odt'],
    label: 'Hochschul-Leitfaden',
  },
  csl: { dir: PATHS.build, ext: ['.csl'], label: 'Zitierstil (CSL)', fixedName: 'stil.csl' },
  referenz: {
    dir: PATHS.build,
    ext: ['.docx'],
    label: 'Word-Vorlage',
    fixedName: 'reference.docx',
  },
}

export const PORT = Number(process.env.PORT || 4173)
