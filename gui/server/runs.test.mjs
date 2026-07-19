/**
 * Regressionstest fuer die Lauf-Registratur: ueberlappende persist()-Aufrufe duerfen runs.json nicht
 * korrumpieren.
 *
 * Finding: Frueher teilten sich ALLE Schreibvorgaenge denselben Temp-Dateinamen (RUNS_FILE + '.tmp').
 * Zwei parallele persist() konnten sich so ins Gehege kommen — das eine rename() fand die vom anderen
 * schon verschobene Temp-Datei nicht mehr (ENOENT) oder die Datei wurde zerrissen. Jetzt: serielle
 * Schreib-Kette + eindeutiger Temp-Name je Schreibvorgang.
 *
 * State isolieren, BEVOR das config-bindende Modul laedt.
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmp = path.join(os.tmpdir(), 'gui-runs-test-' + process.pid)
process.env.GUI_STATE_DIR = tmp
process.env.AGENTIC_WRITER_REPO = tmp

const runs = await import('./runs.mjs')
const RUNS_FILE = path.join(tmp, 'runs.json')

before(() => { fs.mkdirSync(tmp, { recursive: true }) })
after(() => { try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {} })

test('viele parallele persist() korrumpieren runs.json nicht', async () => {
  const N = 20
  const ids = []
  for (let i = 0; i < N; i++) ids.push((await runs.erstelleRun({ art: 'test', titel: 't' + i })).id)
  // Quasi-gleichzeitige Schreibvorgaenge auf dieselbe Datei.
  const ergebnisse = await Promise.allSettled(
    ids.map((id, i) => runs.updateRun(id, { titel: 'neu' + i })),
  )
  assert.equal(
    ergebnisse.filter((r) => r.status === 'rejected').length,
    0,
    'kein Schreibvorgang darf scheitern (frueher: ENOENT beim rename der geteilten Temp-Datei)',
  )
  // Datei muss valides JSON sein und alle Aenderungen tragen.
  const raw = fs.readFileSync(RUNS_FILE, 'utf8')
  const daten = JSON.parse(raw) // wirft bei korrupter Datei
  for (let i = 0; i < N; i++) {
    const r = daten.runs.find((x) => x.id === ids[i])
    assert.ok(r, `Lauf ${ids[i]} fehlt in runs.json`)
    assert.equal(r.titel, 'neu' + i)
  }
})
