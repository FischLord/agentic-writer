/**
 * Orchestrator-Sperre gegen zwei gleichzeitige Schreiber auf projekt/.
 *
 * Das SDK bietet keinerlei Schutz davor, dass jemand die GUI offen hat UND nebenher Claude Code
 * im Terminal startet — zwei Orchestratoren, dieselben CSV-Register, keine Sperre. Fuer den
 * gewuenschten Kreis (ein paar Leute, die man kennt) wird genau das passieren.
 *
 * Die Sperre ist eine Lockdatei mit PID und Zeitstempel. Sie schuetzt nicht kryptografisch, sie
 * verhindert das haeufige Versehen: Ein zweiter Serverstart sieht die Datei und weigert sich.
 * Stammt die PID von einem toten Prozess, wird die Datei uebernommen (stale-lock-Erkennung).
 */
import fs from 'node:fs'
import { LOCK_FILE, STATE_DIR } from './config.mjs'

function pidLebt(pid) {
  try {
    // Signal 0 sendet nichts, prueft nur Existenz/Rechte.
    process.kill(pid, 0)
    return true
  } catch (e) {
    // EPERM = Prozess existiert, gehoert aber jemand anderem -> lebt.
    return e.code === 'EPERM'
  }
}

/**
 * Versucht die Sperre zu nehmen. Liefert { ok: true } oder { ok: false, inhaber } mit Infos
 * ueber den bestehenden Halter, damit die Meldung dem Menschen etwas sagt.
 */
export function erwerben() {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  const eigene = { pid: process.pid, seit: new Date().toISOString(), host: hostname() }

  for (let versuch = 0; versuch < 2; versuch++) {
    try {
      // wx = exklusiv anlegen, schlaegt fehl wenn die Datei existiert.
      const fd = fs.openSync(LOCK_FILE, 'wx')
      fs.writeSync(fd, JSON.stringify(eigene, null, 2))
      fs.closeSync(fd)
      return { ok: true, eigene }
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      const inhaber = lesen()
      if (inhaber && inhaber.pid && !pidLebt(inhaber.pid)) {
        // Verwaiste Sperre eines abgestuerzten Prozesses -> entfernen und erneut versuchen.
        try {
          fs.unlinkSync(LOCK_FILE)
        } catch {}
        continue
      }
      return { ok: false, inhaber }
    }
  }
  return { ok: false, inhaber: lesen() }
}

export function freigeben() {
  try {
    const inhaber = lesen()
    if (inhaber && inhaber.pid === process.pid) fs.unlinkSync(LOCK_FILE)
  } catch {}
}

function lesen() {
  try {
    return JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'))
  } catch {
    return null
  }
}

function hostname() {
  try {
    return process.env.COMPUTERNAME || process.env.HOSTNAME || 'lokal'
  } catch {
    return 'lokal'
  }
}
