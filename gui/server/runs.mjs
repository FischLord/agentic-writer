/**
 * Lauf-Registratur: die operative Wahrheit der Oberflaeche.
 *
 * Ein "Lauf" ist eine Aktion, die ueber das SDK gestartet wurde (ein Kapitel, ein Quellen-Scan,
 * ein Setup-Schritt). Wir persistieren pro Lauf nur das Noetige, um ihn nach einem Prozess-Neustart
 * fortzusetzen: die SDK-session_id, das cwd, und in welchem Tor-Zustand er wartet.
 *
 * Das loest zwei der vorab benannten Schwachpunkte strukturell:
 *   - Tore sind Fakten, keine Zusagen: Der Zustand (z.B. WARTET_AUF_TOR3) steht HIER, gesetzt vom
 *     Server, nicht im Vertrauen darauf, dass das Modell status.md pflegt. Der Fortsetzungs-Prompt
 *     geht erst raus, NACHDEM eine menschliche Freigabe hier gespeichert wurde.
 *   - Wiederaufnahme nach Tab-schliessen/Neustart: session_id genuegt, das SDK haelt den Kontext.
 *
 * Die Datei ist bewusst schlicht (JSON, atomar geschrieben). Sie ist Betriebszustand, kein Inhalt
 * der Arbeit — deshalb liegt sie unter gui/state/ und nicht in projekt/.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { RUNS_FILE, STATE_DIR } from './config.mjs'

/** Zustaende eines Laufs. Der Server ist die einzige Instanz, die sie setzt. */
export const ZUSTAND = {
  LAEUFT: 'LAEUFT', // Agenten arbeiten
  WARTET_AUF_TOR: 'WARTET_AUF_TOR', // haelt an einem menschlichen Tor
  FERTIG: 'FERTIG', // sauber beendet
  FEHLER: 'FEHLER', // abgebrochen/abgestuerzt
  ABGEBROCHEN: 'ABGEBROCHEN', // vom Menschen gestoppt
}

let cache = null

async function ensureDir() {
  await fs.mkdir(STATE_DIR, { recursive: true })
}

async function load() {
  if (cache) return cache
  try {
    const raw = await fs.readFile(RUNS_FILE, 'utf8')
    cache = JSON.parse(raw)
  } catch {
    cache = { runs: [] }
  }
  if (!Array.isArray(cache.runs)) cache.runs = []
  return cache
}

// Serielle Schreib-Kette: Alle persist()-Aufrufe haengen sich hier an, damit nie zwei writeFile/
// rename gleichzeitig laufen. Zusammen mit dem eindeutigen Temp-Namen (pid + Zaehler) kann sich so
// kein Schreibvorgang mit einem anderen ins Gehege kommen und runs.json korrumpieren.
let persistKette = Promise.resolve()
let persistZaehler = 0

/**
 * Atomar UND serialisiert schreiben: erst in eine EIGENE Temp-Datei, dann umbenennen. Kein halb
 * geschriebener Zustand, und ueberlappende Aufrufe verdraengen sich nicht gegenseitig (frueher teilten
 * sich alle denselben Temp-Namen -> zwei parallele rename() konnten die Datei zerreissen).
 */
function persist() {
  const lauf = persistKette.then(schreibeCache, schreibeCache)
  // Kette weiterfuehren, den Fehler dort aber schlucken, damit ein fehlgeschlagener Schreibvorgang die
  // Serialisierung nicht bricht. Der Aufrufer bekommt den echten Ausgang ueber `lauf`.
  persistKette = lauf.then(() => {}, () => {})
  return lauf
}

async function schreibeCache() {
  await ensureDir()
  const tmp = `${RUNS_FILE}.${process.pid}.${persistZaehler++}.tmp`
  await fs.writeFile(tmp, JSON.stringify(cache, null, 2), 'utf8')
  await fs.rename(tmp, RUNS_FILE)
}

function neueId() {
  // Zeit + Zufall reicht fuer eine lokale Ein-Nutzer-App und ist gut sortierbar.
  return 'run_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8)
}

export async function alleRuns() {
  return (await load()).runs
}

export async function findRun(id) {
  return (await load()).runs.find((r) => r.id === id) || null
}

/** Der aktuell aktive Lauf (laeuft oder wartet an einem Tor). Es soll hoechstens einen geben. */
export async function aktiverRun() {
  const runs = (await load()).runs
  return (
    runs.find((r) => r.zustand === ZUSTAND.LAEUFT || r.zustand === ZUSTAND.WARTET_AUF_TOR) || null
  )
}

export async function erstelleRun({ art, titel, kapitel = null }) {
  await load()
  const run = {
    id: neueId(),
    art, // 'kapitel' | 'scan-quellen' | 'pruefe-quellen' | 'vorgaben' | ...
    titel,
    kapitel,
    zustand: ZUSTAND.LAEUFT,
    sessionId: null,
    tor: null, // z.B. 3 wenn WARTET_AUF_TOR
    torFrage: null, // was der Mensch entscheiden soll (Klartext)
    // Welche Tore hat der Mensch schon FREIGEGEBEN. Persistiert, damit der Tor-Pruefer nach einem
    // Serverneustart rekonstruierbar ist und eine Ablehnung dasselbe Tor erneut anhalten laesst
    // (ein abgelehntes Tor steht NICHT hier drin und triggert darum wieder).
    freigegebeneTore: [],
    erstellt: new Date().toISOString(),
    aktualisiert: new Date().toISOString(),
    fehler: null,
  }
  cache.runs.unshift(run)
  await persist()
  return run
}

export async function updateRun(id, patch) {
  await load()
  const run = cache.runs.find((r) => r.id === id)
  if (!run) return null
  Object.assign(run, patch, { aktualisiert: new Date().toISOString() })
  await persist()
  return run
}

/** Die SDK-session_id festhalten, sobald sie aus dem Stream kommt (fuer spaeteres resume). */
export async function setSession(id, sessionId) {
  return updateRun(id, { sessionId })
}

/**
 * Einen Lauf an einem Tor anhalten. Ab hier tut der Server nichts mehr, bis ein Mensch freigibt
 * oder ablehnt — das ist die strukturelle Umsetzung von "Tor = Fakt".
 */
export async function haltAnTor(id, { tor, frage }) {
  return updateRun(id, { zustand: ZUSTAND.WARTET_AUF_TOR, tor, torFrage: frage })
}

/** Ein Tor als vom Menschen freigegeben vermerken (persistiert). */
export async function markiereTorFrei(id, tor) {
  await load()
  const run = cache.runs.find((r) => r.id === id)
  if (!run) return null
  if (!Array.isArray(run.freigegebeneTore)) run.freigegebeneTore = []
  if (!run.freigegebeneTore.includes(tor)) run.freigegebeneTore.push(tor)
  run.aktualisiert = new Date().toISOString()
  await persist()
  return run
}

/**
 * fehlerAnzeige ist die laienverstaendliche Klartext-Variante von fehler (Befund 3,
 * Frontend-Review) -- fehler bleibt die technische Diagnose (Server-Logs/Debugging), die
 * Oberflaeche zeigt nur noch fehlerAnzeige.
 */
export async function beenden(id, zustand, fehler = null, fehlerAnzeige = null) {
  return updateRun(id, { zustand, fehler, fehlerAnzeige, tor: null, torFrage: null })
}

/**
 * Beim Serverstart: Laeufe, die als LAEUFT markiert sind, koennen nicht mehr laufen (der Prozess,
 * der sie trug, ist tot). Ehrlich als FEHLER markieren statt sie als aktiv auszugeben — sonst
 * blockierten sie den Orchestrator-Slot fuer immer. Laeufe, die an einem Tor warteten, bleiben:
 * ihr Zustand liegt im SDK-Transcript und ist per resume fortsetzbar.
 */
export async function bereinigeBeimStart() {
  await load()
  let geaendert = false
  for (const r of cache.runs) {
    if (r.zustand === ZUSTAND.LAEUFT) {
      r.zustand = ZUSTAND.FEHLER
      r.fehler = 'Der Server wurde beendet, waehrend dieser Lauf arbeitete. Bitte neu starten.'
      r.fehlerAnzeige = r.fehler // bereits klartextlich, siehe beenden()
      r.aktualisiert = new Date().toISOString()
      geaendert = true
    }
  }
  if (geaendert) await persist()
  return cache.runs
}
