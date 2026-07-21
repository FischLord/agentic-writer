/**
 * Sitzungsuebergreifende Token-/Kosten-Historie (STATUS.md, zweite Testlauf-Sitzung: die Kopfzeilen-
 * Anzeige kannte bisher nur die Tokenzahl der laufenden Browser-Sitzung, verloren bei jedem Reload,
 * keine Historie ueber Sitzungen/Tage hinweg).
 *
 * Ein Eintrag PRO ABGESCHLOSSENEM LAUF, nicht pro Turn/Usage-Ereignis: ein Lauf kann mehrere
 * SDK-Turns umfassen (Tor-Pausen, Chat-Nachrichten, Fortsetzungen), Token-Deltas und total_cost_usd
 * werden ueber alle Turns eines Laufs aufsummiert (s. engine.mjs) und erst beim Laufende als EIN
 * Eintrag geschrieben.
 *
 * Format eines Eintrags:
 *   {
 *     runId, art, titel, datum,
 *     inputTokens, outputTokens, kostenUsd,   // Gesamtsumme des Laufs
 *     modelle?: {                             // OPTIONAL: Aufschluesselung nach Modell
 *       "claude-opus-4-8": { inputTokens, outputTokens, kostenUsd },
 *       ...
 *     }
 *   }
 *
 * `modelle` ist bewusst optional und darf von Lesern nie vorausgesetzt werden: Eintraege aus
 * Laeufen vor dieser Erweiterung haben es nicht, und ein SDK ohne modelUsage liefert es auch
 * kuenftig nicht. Die Datei wird nie migriert — sie ist reine Historie, ein nachtraegliches
 * Umschreiben alter Eintraege wuerde nur Zahlen erfinden, die damals nicht erhoben wurden.
 * `inputTokens` schliesst je Modell die Cache-Token ein, genau wie die Gesamtsumme (s. stream.mjs).
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { STATE_DIR } from './config.mjs'

const DATEI = path.join(STATE_DIR, 'token-historie.json')

// Serielle Schreib-Kette (analog runs.mjs): verhindert, dass zwei fast gleichzeitige Laufenden
// einander beim Lesen-Aendern-Schreiben ueberholen und einen Eintrag verlieren.
let kette = Promise.resolve()
function seriell(fn) {
  const naechste = kette.then(fn, fn)
  kette = naechste.then(() => {}, () => {})
  return naechste
}

async function lade() {
  try {
    const raw = await fs.readFile(DATEI, 'utf8')
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

async function schreibe(arr) {
  await fs.mkdir(STATE_DIR, { recursive: true })
  const tmp = `${DATEI}.${process.pid}.tmp`
  await fs.writeFile(tmp, JSON.stringify(arr, null, 2), 'utf8')
  await fs.rename(tmp, DATEI)
}

/** Einen abgeschlossenen Lauf vermerken (best effort -- ein Schreibfehler darf den Lauf selbst nie stoppen). */
export function vermerkeLauf(eintrag) {
  return seriell(async () => {
    const arr = await lade()
    arr.push(eintrag)
    // Deckel: eine lokale Ein-Nutzer-App braucht keine unbegrenzte Historie -- die juengsten 2000
    // Laeufe reichen fuer jede sinnvolle Tages-/Gesamtauswertung bei weitem.
    if (arr.length > 2000) arr.splice(0, arr.length - 2000)
    await schreibe(arr)
  }).catch(() => {})
}

export async function leseHistorie() {
  return lade()
}
