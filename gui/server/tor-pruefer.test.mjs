/**
 * Regressionstest fuer die Plandatei-Aufloesung in kapitelPruefer (TOR 3).
 *
 * Vorher baute kapitelPruefer den erwarteten Dateinamen hart zweistellig gepaddet
 * (kapitel-01.md via String(nr).padStart(2,'0')). Legte der Orchestrator den Plan ungepaddet ab
 * (kapitel-1.md) — was die Listenansicht (readArgumentationsplaene/findeArgumentationsplanDatei in
 * projekt.mjs) laengst tolerant akzeptiert und anzeigt — erkannte der TOR-3-Pruefer die Datei NICHT:
 * TOR 3 triggerte nie, obwohl der Plan sichtbar in der Liste stand. Diese Datei stellt sicher, dass
 * kapitelPruefer dieselbe tolerante Aufloesung (P.findeArgumentationsplanDatei) nutzt wie die
 * Listenansicht, fuer BEIDE Schreibweisen (gepaddet und ungepaddet).
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'

// State/Repo isolieren, BEVOR config.mjs (transitiv ueber tor-pruefer.mjs) gebunden wird.
const tmp = path.join(os.tmpdir(), 'gui-tor-pruefer-test-' + process.pid)
process.env.GUI_STATE_DIR = path.join(tmp, 'state')
process.env.AGENTIC_WRITER_REPO = tmp

const { torPrueferFuer } = await import('./tor-pruefer.mjs')
const { PATHS } = await import('./config.mjs')

before(async () => {
  await fs.mkdir(PATHS.argumentation, { recursive: true })
})

after(async () => {
  await fs.rm(tmp, { recursive: true, force: true })
})

/** Leert das argumentation-Verzeichnis vor jedem Fall, damit Faelle sich nicht gegenseitig stoeren. */
async function leereArgumentationsverzeichnis() {
  const dateien = await fs.readdir(PATHS.argumentation)
  await Promise.all(dateien.map((d) => fs.rm(path.join(PATHS.argumentation, d))))
}

test('kapitelPruefer erkennt TOR 3 bei UNGEPADDETEM Plandateinamen (kapitel-1.md)', async () => {
  await leereArgumentationsverzeichnis()
  await fs.writeFile(path.join(PATHS.argumentation, 'kapitel-1.md'), '# Plan Kapitel 1\n')

  const run = { art: 'kapitel', kapitel: 1, freigegebeneTore: [] }
  const ergebnis = await torPrueferFuer(run)(run)

  assert.notEqual(ergebnis, null) // vor dem Fix: null, TOR 3 wurde uebersprungen
  assert.equal(ergebnis.tor, 3)
})

test('kapitelPruefer erkennt TOR 3 weiterhin bei GEPADDETEM Plandateinamen (kapitel-01.md)', async () => {
  await leereArgumentationsverzeichnis()
  await fs.writeFile(path.join(PATHS.argumentation, 'kapitel-01.md'), '# Plan Kapitel 1\n')

  const run = { art: 'kapitel', kapitel: 1, freigegebeneTore: [] }
  const ergebnis = await torPrueferFuer(run)(run)

  assert.notEqual(ergebnis, null)
  assert.equal(ergebnis.tor, 3)
})

test('kapitelPruefer haelt NICHT an TOR 3 an, wenn TOR 3 schon freigegeben ist (auch bei ungepaddetem Plan)', async () => {
  await leereArgumentationsverzeichnis()
  await fs.writeFile(path.join(PATHS.argumentation, 'kapitel-1.md'), '# Plan Kapitel 1\n')

  // TOR 3 freigegeben, aber Kapitel/Reviews fehlen -> Motor soll "fortsetzen", nicht TOR 3.
  const run = { art: 'kapitel', kapitel: 1, freigegebeneTore: [3] }
  const ergebnis = await torPrueferFuer(run)(run)

  assert.notEqual(ergebnis?.tor, 3)
})

test('kapitelPruefer findet KEINEN Plan fuer eine andere Kapitelnummer (kein Praefix-/Teilstring-Treffer)', async () => {
  await leereArgumentationsverzeichnis()
  await fs.writeFile(path.join(PATHS.argumentation, 'kapitel-1.md'), '# Plan Kapitel 1\n')

  const run = { art: 'kapitel', kapitel: 11, freigegebeneTore: [] }
  const ergebnis = await torPrueferFuer(run)(run)

  assert.notEqual(ergebnis?.tor, 3) // kapitel-1.md darf nicht als Plan fuer Kapitel 11 durchgehen
})

test('kapitelPruefer ignoriert VORLAGE-Dateien im argumentation-Verzeichnis (wie die Listenansicht)', async () => {
  await leereArgumentationsverzeichnis()
  await fs.writeFile(path.join(PATHS.argumentation, 'VORLAGE-kapitel-1.md'), '# Vorlage\n')

  const run = { art: 'kapitel', kapitel: 1, freigegebeneTore: [] }
  const ergebnis = await torPrueferFuer(run)(run)

  assert.notEqual(ergebnis?.tor, 3)
})
