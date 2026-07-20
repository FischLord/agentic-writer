/**
 * Regressionstest fuer readGliederung() (Befund: Designfix — die Kapitel-Sidebar zeigte bei einer noch
 * unausgefuellten Gliederung rohe "`TBD`"-Platzhalter statt des vorgesehenen "Erscheint, sobald die
 * Gliederung freigegeben ist."-Hinweises).
 *
 * Ursache war eine ungezaehmte Regex, die JEDE nummerierte Zeile im gesamten Dokument traf statt nur
 * den Abschnitt "Argumentationslinie (roter Faden in einem Satz pro Kapitel)" — bei der Vorlage traf
 * sie zufaellig dessen zwei `TBD`-Platzhalterzeilen.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmp = path.join(os.tmpdir(), 'gui-gliederung-test-' + process.pid)
process.env.AGENTIC_WRITER_REPO = tmp
process.env.GUI_STATE_DIR = path.join(tmp, 'state')
fs.mkdirSync(path.join(tmp, 'projekt', 'outline'), { recursive: true })

const { readGliederung } = await import('./projekt.mjs')

function schreibeGliederung(inhalt) {
  fs.writeFileSync(path.join(tmp, 'projekt', 'outline', 'gliederung.md'), inhalt, 'utf8')
}

test('readGliederung: unausgefuellte Vorlage (TBD-Platzhalter) liefert KEINE Kapitel', async () => {
  schreibeGliederung(`# gliederung.md

## Kapitelstruktur

| Nr. | Kapitel (Arbeitstitel) | Funktion im Argument | Budget | Datei |
|-----|------------------------|----------------------|--------|-------|
| 1   | Einleitung             | führt zur Frage hin  | \`TBD\`  | \`chapters/01-einleitung.md\` |
| 2   | \`TBD\`                  | \`TBD\`                | \`TBD\`  | \`chapters/02-...md\` |

## Argumentationslinie (roter Faden in einem Satz pro Kapitel)

1. \`TBD\`
2. \`TBD\`
`)
  const g = await readGliederung()
  assert.equal(g.vorhanden, true)
  assert.deepEqual(g.kapitel, [])
})

test('readGliederung: ausgefuellte Argumentationslinie liefert die Kapitel in Reihenfolge, TBD-frei', async () => {
  schreibeGliederung(`# gliederung.md

## Kapitelstruktur

| Nr. | Kapitel (Arbeitstitel) | Funktion im Argument | Budget | Datei |
|-----|------------------------|----------------------|--------|-------|
| 1   | Einleitung             | führt zur Frage hin  | 1500 W. | \`chapters/01-einleitung.md\` |
| 2   | Grundlagen              | klärt die Begriffe    | 1400 W. | \`chapters/02-grundlagen.md\` |

## Argumentationslinie (roter Faden in einem Satz pro Kapitel)

1. NN sind wirkmächtig, aber undurchsichtig — deshalb braucht es Post-hoc-Erklärungen.
2. Wer Post-hoc-Erklärbarkeit ordnen will, muss zuerst die Begriffe klären.
`)
  const g = await readGliederung()
  assert.equal(g.vorhanden, true)
  assert.deepEqual(g.kapitel, [
    { nummer: 1, titel: 'NN sind wirkmächtig, aber undurchsichtig — deshalb braucht es Post-hoc-Erklärungen.' },
    { nummer: 2, titel: 'Wer Post-hoc-Erklärbarkeit ordnen will, muss zuerst die Begriffe klären.' },
  ])
})

test('readGliederung: Zeilen aus der Kapitelstruktur-Tabelle werden NICHT als Kapitel-Zeilen missverstanden', async () => {
  // Die Tabellenzeilen beginnen mit "|" und duerfen die Nummerierungs-Regex nicht faelschlich treffen
  // (sonst wuerden Kapitel doppelt oder mit dem falschen — zu kurzen — Titel auftauchen).
  schreibeGliederung(`# gliederung.md

## Kapitelstruktur

| Nr. | Kapitel (Arbeitstitel) | Funktion im Argument | Budget | Datei |
|-----|------------------------|----------------------|--------|-------|
| 1   | Einleitung             | führt zur Frage hin  | 1500 W. | \`chapters/01-einleitung.md\` |

## Argumentationslinie (roter Faden in einem Satz pro Kapitel)

1. Eine informative Argumentationszeile.
`)
  const g = await readGliederung()
  assert.deepEqual(g.kapitel, [{ nummer: 1, titel: 'Eine informative Argumentationszeile.' }])
})

test('readGliederung: fehlende Datei liefert vorhanden:false', async () => {
  fs.rmSync(path.join(tmp, 'projekt', 'outline', 'gliederung.md'), { force: true })
  const g = await readGliederung()
  assert.equal(g.vorhanden, false)
  assert.deepEqual(g.kapitel, [])
})
