/**
 * Haertung gegen Server-Neustart: der Live-Verlauf eines Laufs lebt normalerweise nur im Speicher
 * (engine.mjs, this.verlauf) und ist auf die letzten 500 Ereignisse EINES Laufs begrenzt. Stuerzt
 * der Server MITTEN in einem Lauf ab oder wird neugestartet, ist die "was ist gerade passiert"-
 * Ansicht dieses einen Turns sonst unwiederbringlich weg (bereits geschriebene Dateien bleiben
 * unberuehrt, `bereinigeBeimStart()` markiert den Lauf sauber als FEHLER -- nur die Live-Ansicht
 * faellt aus). Zusaetzlich append-only auf die Platte mitschreiben, je Lauf eine eigene Datei --
 * selten gebraucht, aber nachvollziehbar, wenn doch.
 *
 * Bewusst schlicht gehalten: kein Aufraeumen alter Dateien (eine lokale Ein-Nutzer-App waechst
 * langsam genug, dass das keinen echten Speicherdruck erzeugt) und kein Wiederaufnahme-Mechanismus
 * fuer die LIVE-Ansicht -- das Ziel ist Nachvollziehbarkeit im Nachhinein, nicht Fortsetzung.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { STATE_DIR } from './config.mjs'

const VERLAUF_DIR = path.join(STATE_DIR, 'verlauf')

function dateiFuer(runId) {
  // runId stammt aus runs.mjs (neueId(): 'run_' + Zeit/Zufall in Base36) -- keine Pfadtrennzeichen
  // moeglich, aber sicherheitshalber ueber path.basename fuer den Fall eines fremden Aufrufers.
  return path.join(VERLAUF_DIR, `${path.basename(String(runId))}.jsonl`)
}

// Serialisierte Schreib-Kette PRO LAUF: verhindert verwuerfelte/ueberholende Zeilen, wenn mehrere
// Ereignisse praktisch gleichzeitig eintreffen (Streaming kann das). Fehler sind best-effort und
// duerfen den Lauf selbst nie stoppen -- deshalb wird hier nichts geworfen, nur geschluckt.
const ketten = new Map() // runId -> Promise

export function schreibeEreignis(runId, ev) {
  if (!runId) return Promise.resolve()
  const zeile = JSON.stringify(ev) + '\n'
  const vorherige = ketten.get(runId) || Promise.resolve()
  const naechste = vorherige.then(
    async () => {
      await fs.mkdir(VERLAUF_DIR, { recursive: true })
      await fs.appendFile(dateiFuer(runId), zeile, 'utf8')
    },
    () => {}, // eine vorige Schreibung ist gescheitert -- die Kette trotzdem fortsetzen
  )
  ketten.set(runId, naechste.catch(() => {}))
  return naechste
}

/** Liest den persistierten Verlauf eines (auch laengst beendeten) Laufs zurueck, falls vorhanden. */
export async function leseVerlauf(runId) {
  if (!runId) return []
  try {
    const raw = await fs.readFile(dateiFuer(runId), 'utf8')
    return raw
      .split('\n')
      .filter(Boolean)
      .map((zeile) => {
        try {
          return JSON.parse(zeile)
        } catch {
          return null // eine beschaedigte Zeile (z.B. durch einen Absturz mitten im Schreiben) ueberspringen
        }
      })
      .filter(Boolean)
  } catch {
    return []
  }
}
