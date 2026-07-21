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

const { readGliederung, readAll } = await import('./projekt.mjs')

function schreibeGliederung(inhalt) {
  fs.writeFileSync(path.join(tmp, 'projekt', 'outline', 'gliederung.md'), inhalt, 'utf8')
}

function schreibeStatus(inhalt) {
  fs.writeFileSync(path.join(tmp, 'projekt', 'status.md'), inhalt, 'utf8')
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
    { nummer: 1, titel: 'NN sind wirkmächtig, aber undurchsichtig — deshalb braucht es Post-hoc-Erklärungen.', titelKurz: 'Einleitung' },
    { nummer: 2, titel: 'Wer Post-hoc-Erklärbarkeit ordnen will, muss zuerst die Begriffe klären.', titelKurz: 'Grundlagen' },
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
  assert.deepEqual(g.kapitel, [{ nummer: 1, titel: 'Eine informative Argumentationszeile.', titelKurz: 'Einleitung' }])
})

// Regressionstest zu Befund 5 (Frontend-Review): der kurze Arbeitstitel aus der Spalte "Kapitel
// (Arbeitstitel)" der Kapitelstruktur-Tabelle wird zusaetzlich als titelKurz angehaengt (primaere
// Bezeichnung in der Oberflaeche statt des vollen Roter-Faden-Satzes) -- eine unausgefuellte
// TBD-Zelle darf dabei nie den rohen String durchreichen, sondern muss null bleiben.
test('readGliederung: titelKurz aus der Kapitelstruktur-Tabelle je Kapitelnummer, TBD-Zelle bleibt null', async () => {
  schreibeGliederung(`# gliederung.md

## Kapitelstruktur

| Nr. | Kapitel (Arbeitstitel) | Funktion im Argument | Budget | Datei |
|-----|------------------------|----------------------|--------|-------|
| 1   | Grundlagen             | klärt die Begriffe   | 1500 W. | \`chapters/01-grundlagen.md\` |
| 2   | \`TBD\`                  | \`TBD\`                | \`TBD\`  | \`chapters/02-...md\` |

## Argumentationslinie (roter Faden in einem Satz pro Kapitel)

1. Wer die Frage beantworten will, muss zuerst die Begriffe klären.
2. Darauf aufbauend wird das Verfahren bewertet.
`)
  const g = await readGliederung()
  assert.deepEqual(g.kapitel, [
    { nummer: 1, titel: 'Wer die Frage beantworten will, muss zuerst die Begriffe klären.', titelKurz: 'Grundlagen' },
    { nummer: 2, titel: 'Darauf aufbauend wird das Verfahren bewertet.', titelKurz: null },
  ])
})

// Regressionstest zu Befund 7 (Frontend-Review): eine Inline-Fettung mitten im Titeltext (ein
// voellig natuerlicher Schreibstil, "1. **Grundlagen** — Wer …") liess die Kapitel-Erkennung
// zuvor KOMPLETT leer laufen, obwohl TOR 2 freigegeben war -- die Titel-Erfassungsgruppe schloss
// Sternchen ganz aus. Jetzt werden sie im Titeltext toleriert und von klartext() entfernt.
test('readGliederung: Inline-Fettung im Roter-Faden-Satz wird toleriert statt die Erkennung zu leeren', async () => {
  schreibeGliederung(`# gliederung.md

## Argumentationslinie (roter Faden in einem Satz pro Kapitel)

1. **Grundlagen** — Wer die Frage beantworten will, muss zuerst die Begriffe klären.
2. **Diskussion** — Darauf aufbauend wird das Verfahren bewertet.
`)
  const g = await readGliederung()
  assert.deepEqual(g.kapitel, [
    { nummer: 1, titel: 'Grundlagen — Wer die Frage beantworten will, muss zuerst die Begriffe klären.', titelKurz: null },
    { nummer: 2, titel: 'Diskussion — Darauf aufbauend wird das Verfahren bewertet.', titelKurz: null },
  ])
})

// Regressionstest zu Befund 7 (Frontend-Review): TOR 2 freigegeben, aber 0 erkannte Kapitel ist
// ein Widerspruch, der bisher NICHT als Abgleich-Hinweis auftauchte -- die Kapitel-Uebersicht
// zeigte still "Erscheint, sobald die Gliederung freigegeben ist.", obwohl TOR 2 direkt daneben
// als freigegeben erschien. readAll() muss diesen Widerspruch jetzt als Warnung melden.
test('readAll: TOR 2 freigegeben aber 0 Kapitel erkannt -> Abgleich-Warnung', async () => {
  schreibeGliederung(`# gliederung.md

## Argumentationslinie (roter Faden in einem Satz pro Kapitel)

1. \`TBD\`
`)
  schreibeStatus(`# status.md

## Tore

- [ ] **TOR 1 — Forschungsfrage** freigegeben am: —
- [x] **TOR 2 — Gliederung** freigegeben am: 2026-07-16
- [ ] **TOR 3 — Claim-Evidence-Pläne** (pro Kapitel, siehe Tabelle)
- [ ] **TOR 4 — Kapitelfreigaben** (pro Kapitel, siehe Tabelle)
`)
  const alles = await readAll()
  assert.equal(alles.gliederung.kapitel.length, 0)
  const treffer = alles.abgleich.find((a) => a.art === 'warnung' && /TOR 2/.test(a.text) && /Kapitel/.test(a.text))
  assert.ok(treffer, 'muss einen Abgleich-Hinweis zu TOR 2 ohne erkannte Kapitel liefern')
})

test('readGliederung: fehlende Datei liefert vorhanden:false', async () => {
  fs.rmSync(path.join(tmp, 'projekt', 'outline', 'gliederung.md'), { force: true })
  const g = await readGliederung()
  assert.equal(g.vorhanden, false)
  assert.deepEqual(g.kapitel, [])
})
