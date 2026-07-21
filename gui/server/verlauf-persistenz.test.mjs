/**
 * Haertung gegen Server-Neustart (STATUS.md, zweite Testlauf-Sitzung): der Live-Verlauf lebt sonst
 * nur im Speicher von engine.mjs. Diese Tests decken das neue Modul isoliert ab (kein echter Server).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmp = path.join(os.tmpdir(), 'gui-verlauf-persistenz-test-' + process.pid)
process.env.GUI_STATE_DIR = tmp
fs.mkdirSync(tmp, { recursive: true })

const { schreibeEreignis, leseVerlauf } = await import('./verlauf-persistenz.mjs')

test('schreibeEreignis + leseVerlauf: Roundtrip in Reihenfolge, auch bei schneller Folge', async () => {
  const runId = 'run_test_a'
  await Promise.all([
    schreibeEreignis(runId, { art: 'text', text: 'eins', seq: 1 }),
    schreibeEreignis(runId, { art: 'text', text: 'zwei', seq: 2 }),
    schreibeEreignis(runId, { art: 'text', text: 'drei', seq: 3 }),
  ])
  const eintraege = await leseVerlauf(runId)
  assert.deepEqual(eintraege.map((e) => e.seq), [1, 2, 3])
  assert.equal(eintraege[0].text, 'eins')
})

test('leseVerlauf: unbekannte/nie geschriebene runId liefert leere Liste, kein Fehler', async () => {
  const eintraege = await leseVerlauf('run_niemals_geschrieben')
  assert.deepEqual(eintraege, [])
})

test('leseVerlauf: leere/fehlende runId wirft nicht', async () => {
  assert.deepEqual(await leseVerlauf(''), [])
  assert.deepEqual(await leseVerlauf(undefined), [])
})

test('leseVerlauf: eine beschaedigte Zeile wird uebersprungen, der Rest bleibt lesbar', async () => {
  const runId = 'run_test_kaputt'
  await schreibeEreignis(runId, { art: 'text', text: 'gut' })
  // Von aussen eine kaputte Zeile anhaengen (simuliert einen Absturz mitten im Schreiben).
  const datei = path.join(tmp, 'verlauf', `${runId}.jsonl`)
  fs.appendFileSync(datei, 'DAS IST KEIN JSON\n', 'utf8')
  await schreibeEreignis(runId, { art: 'text', text: 'auch gut' })
  const eintraege = await leseVerlauf(runId)
  assert.deepEqual(eintraege.map((e) => e.text), ['gut', 'auch gut'])
})

test('runId mit Pfadtrennzeichen kann nicht aus dem Verlaufsordner ausbrechen', async () => {
  // path.basename() entschaerft einen Trennzeichen-tragenden runId-Wert -- rein defensiv, echte
  // runIds kommen ausschliesslich aus runs.mjs (neueId()), nie von aussen.
  await schreibeEreignis('../../ausserhalb', { art: 'text', text: 'x' })
  assert.ok(!fs.existsSync(path.join(tmp, '..', '..', 'ausserhalb.jsonl')))
})
