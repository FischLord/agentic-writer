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
  searchLog: path.join(PROJEKT, 'research', 'search-log.md'),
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
 * Das Modell, mit dem JEDER Lauf faehrt — fest gesetzt, per GUI_MODEL uebersteuerbar (leer/nicht
 * gesetzt -> der feste Standard, wie bei GUI_EXTRA_ORIGIN und CSL_STYLES_REPO).
 *
 * Warum ueberhaupt festgelegt: Ohne `model` waehlt das SDK, was in der aufrufenden Sitzung gerade
 * konfiguriert ist. Fuer eine wissenschaftliche Arbeit, deren KI-Nutzung erklaert und dokumentiert
 * werden muss, ist das nicht tragbar — dieselbe Pipeline liefe je nach Rechner und Tag mit einem
 * anderen Modell, und es waere hinterher nicht mehr nachvollziehbar, womit die Arbeit entstanden
 * ist. Der feste Wert macht den Lauf reproduzierbar und die Angabe in der Arbeit ueberpruefbar.
 *
 * Bewusst NICHT gesetzt: fallbackModel (SDK-Option fuer ein Ausweichmodell bei Ueberlastung). Ein
 * automatischer Wechsel auf ein anderes Modell mitten im Lauf wuerde genau die Reproduzierbarkeit
 * wieder aufweichen, die dieser Eintrag herstellt — das waere eine eigene Entscheidung.
 */
export const STANDARD_MODEL = 'claude-opus-4-8'

/** Rein (kein I/O), damit alle Zweige — nicht gesetzt / leer / nur Leerzeichen / echter Wert — in
 * einem Prozess pruefbar sind; config.mjs selbst liest die ENV nur einmal beim Modul-Laden. */
export function waehleModell(roh) {
  return (roh || '').trim() || STANDARD_MODEL
}

export const MODEL = waehleModell(process.env.GUI_MODEL)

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
 *
 * model: siehe MODEL oben — Reproduzierbarkeit des Laufs.
 */
export const SDK_BASE_OPTIONS = {
  cwd: REPO,
  settingSources: ['project'],
  permissionMode: 'bypassPermissions',
  allowDangerouslySkipPermissions: true,
  model: MODEL,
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

/**
 * Lokaler Klon von github.com/citation-style-language/styles (fuer die durchsuchbare CSL-Auswahl,
 * s. csl-repo.mjs) -- rein optional, per ENV umlenkbar. Default ist ein Geschwisterordner neben
 * diesem Repo, wie er beim Autor tatsaechlich liegt; existiert er nicht, liefert csl-repo.mjs
 * einfach eine leere Trefferliste statt eines Fehlers (Portabilitaet, CLAUDE.md Grundgesetz 7 --
 * nicht jede Installation hat diesen Klon, und der manuelle CSL-Upload bleibt in jedem Fall nutzbar).
 */
export const CSL_STYLES_REPO = process.env.CSL_STYLES_REPO
  ? path.resolve(process.env.CSL_STYLES_REPO)
  : path.resolve(GUI, '..', '..', 'styles')

// ---------------------------------------------------------------- Herkunfts-/Pfad-Zaeune
//
// Der Server ist ein LOKALES Werkzeug: nur der eigene Browser auf demselben Rechner darf ihn
// bedienen. Diese Helfer sind bewusst rein (kein I/O), damit sie einzeln testbar sind und an
// genau einer Stelle definiert werden — index.mjs (HTTP + WebSocket) nutzt sie beidseitig.

// Optionaler, opt-in Test-/Deployment-Schalter: eine ZUSAETZLICHE erlaubte Herkunft (Origin+Host),
// z. B. fuer einen Reverse-Proxy oder einen Browser in einem Container (host.docker.internal). LEER
// im Standard -> die Loopback-Haertung bleibt unveraendert. Beispiel:
//   GUI_EXTRA_ORIGIN=http://host.docker.internal:4173
//
// Ueber new URL(...).origin normalisiert (nicht der rohe ENV-String): das gleicht Gross-/Klein-
// schreibung des Hostnamens an das an, was ein echter Browser im Origin-Header sendet (WHATWG-URLs
// senken ASCII-Hostnamen verbindlich). Ohne diese Normalisierung waere GUI_EXTRA_ORIGIN=http://Foo:4173
// fuer JEDEN echten Browser-Request wirkungslos, weil der exakte Stringvergleich in erlaubteOrigins()
// gegen den (immer kleingeschriebenen) Origin-Header nie traefe.
const EXTRA_ORIGIN = normalisiereOrigin((process.env.GUI_EXTRA_ORIGIN || '').trim())

function normalisiereOrigin(roh) {
  if (!roh) return ''
  try { return new URL(roh).origin } catch { return '' }
}

/** Entfernt eine evtl. umschliessende IPv6-Klammer ([::1] -> ::1), sonst unveraendert. Haelt
 * Hostnamen-Vergleiche unabhaengig davon konsistent, ob sie aus einer geparsten URL (behaelt Klammern)
 * oder aus einem rohen Host-Header (hostnameVon() unten, entfernt Klammern beim Parsen) stammen. */
function ohneKlammern(host) {
  return host && host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
}

/** Hostname UND Port der konfigurierten Zusatz-Herkunft, getrennt und klammerfrei — fuer den
 * Host-Vergleich auf Routen ohne Origin-Pflicht (siehe istErlaubteHerkunft). Ohne den Port wuerde der
 * konfigurierte Hostname auf JEDEM Port akzeptiert, nicht nur dem in GUI_EXTRA_ORIGIN genannten. */
function extraHostUndPort() {
  if (!EXTRA_ORIGIN) return null
  try {
    const u = new URL(EXTRA_ORIGIN)
    return { host: ohneKlammern(u.hostname), port: u.port || (u.protocol === 'https:' ? '443' : '80') }
  } catch {
    return null
  }
}

/** Die erlaubten Ursprünge zustandsaendernder Anfragen: nur der eigene lokale Server (plus optional
 * eine per GUI_EXTRA_ORIGIN freigegebene Zusatz-Herkunft). */
export function erlaubteOrigins(port = PORT) {
  const basis = [`http://localhost:${port}`, `http://127.0.0.1:${port}`, `http://[::1]:${port}`]
  if (EXTRA_ORIGIN) basis.push(EXTRA_ORIGIN)
  return basis
}

/** Extrahiert den reinen Hostnamen aus einem Host-Header (ggf. mit Port / IPv6 in Klammern). */
function hostnameVon(host) {
  if (!host) return null
  if (host.startsWith('[')) {
    // IPv6 in Klammern, z. B. [::1]:4173
    const zu = host.indexOf(']')
    return zu === -1 ? null : host.slice(1, zu)
  }
  if (host.includes(':')) return host.slice(0, host.lastIndexOf(':'))
  return host
}

/** Extrahiert den Port aus einem Host-Header (ggf. mit IPv6 in Klammern). Fehlt er, gilt per
 * HTTP-Konvention der Standardport der (hier stets Klartext-)Verbindung. */
function portVon(host) {
  if (!host) return null
  if (host.startsWith('[')) {
    const zu = host.indexOf(']')
    if (zu === -1) return null
    const rest = host.slice(zu + 1)
    return rest.startsWith(':') ? rest.slice(1) : '80'
  }
  const i = host.lastIndexOf(':')
  return i === -1 ? '80' : host.slice(i + 1)
}

/**
 * Ist `host` (Host-Header, ggf. mit Port) eine Loopback-Adresse? Der Hostname allein traegt den
 * Schutz gegen DNS-Rebinding (eine fremde Domain, die auf 127.0.0.1 zeigt, kommt hier durch das
 * Raster). Der Port wird bewusst NICHT auf einen festen Wert gebunden.
 */
function istLoopbackHost(host) {
  const name = hostnameVon(host)
  return name === 'localhost' || name === '127.0.0.1' || name === '::1'
}

/**
 * Darf eine Anfrage (HTTP-Route / WebSocket-Upgrade) mit diesen Headern laufen?
 *
 * Zwei Linien: (1) Ein gesetzter Origin muss der eigene lokale Ursprung sein — eine fremde Webseite
 * schickt im Browser stets ihren EIGENEN Origin mit und faellt hier durch (CSRF-Schutz). (2) Der
 * Host muss immer Loopback sein — das schuetzt zusaetzlich gegen DNS-Rebinding.
 *
 * Zwei Strenge-Grade ueber `verlangeOrigin`:
 *   - false (Standard, LESENDE Routen): fehlt der Origin (Browser senden ihn bei Top-Level-Navigation
 *     nicht immer, Nicht-Browser-Clients gar nicht), genuegt der Loopback-Host.
 *   - true (MUTIERENDE Routen): fail-closed — ein FEHLENDER Origin wird strikt abgelehnt. Kein
 *     Referer-Fallback, kein "null erlauben". So kann eine zustandsaendernde Anfrage nur laufen, wenn
 *     der Browser nachweislich den eigenen lokalen Origin mitgeschickt hat.
 */
export function istErlaubteHerkunft({ origin, host } = {}, port = PORT, { verlangeOrigin = false } = {}) {
  if (verlangeOrigin && !origin) return false
  if (origin && !erlaubteOrigins(port).includes(origin)) return false
  if (istLoopbackHost(host)) return true
  // Zusatz-Herkunft: Hostname UND Port muessen zur Konfiguration passen (Loopback bleibt bewusst
  // portoffen, siehe istLoopbackHost — hier nicht, weil GUI_EXTRA_ORIGIN gezielt genau EINEN externen
  // Endpunkt freigeben soll, keinen beliebigen Port auf diesem Hostnamen).
  const extra = extraHostUndPort()
  return !!extra && hostnameVon(host) === extra.host && portVon(host) === extra.port
}

/**
 * Liegt `zielAbs` innerhalb (oder genau auf) `wurzelAbs`? Beide muessen bereits absolut sein.
 * Vergleich MIT Separator: sonst zaehlte ein praefixgleicher Geschwisterordner (…/web-fremd zu
 * …/web) faelschlich als "innerhalb" und der Zaun waere loechrig.
 */
export function istUnterhalb(zielAbs, wurzelAbs) {
  return zielAbs === wurzelAbs || zielAbs.startsWith(wurzelAbs + path.sep)
}

/**
 * Kern-Steuerdateien in der Projektwurzel, die ein Upload NIE ueberschreiben darf. Der Upload-Typ
 * "leitfaden" schreibt mit nutzergesteuertem Basename direkt nach projekt/ und erlaubt .md — ohne
 * diese Sperre koennte ein Upload namens status.md die echte Steuerdatei ersetzen.
 */
export const RESERVIERTE_PROJEKTDATEIEN = [
  PATHS.status,
  PATHS.vorgaben,
  PATHS.decisions,
  PATHS.stilprofil,
].map((p) => path.resolve(p))

/** Zeigt `zielAbs` auf eine reservierte Kern-Steuerdatei? */
export function istReserviertesZiel(zielAbs) {
  return RESERVIERTE_PROJEKTDATEIEN.includes(path.resolve(zielAbs))
}
