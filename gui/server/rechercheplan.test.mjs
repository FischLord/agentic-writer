/**
 * Regressionstest: rechercheplaner war bisher weder als Skill noch als GUI-Aktion erreichbar
 * (Testlauf-Befund, zweite Sitzung: Recherche-Thema kaum sichtbar). readSetup() liest jetzt zusaetzlich
 * setup.suchauftraege -- dieselbe istAusgefuellt()-Pruefung wie fuer vorgaben/stilprofil/etc., damit die
 * unausgefuellte Vorlage (TBD-Platzhalter) nicht faelschlich als "erledigt" zaehlt.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmp = path.join(os.tmpdir(), 'gui-rechercheplan-test-' + process.pid)
process.env.AGENTIC_WRITER_REPO = tmp
process.env.GUI_STATE_DIR = path.join(tmp, 'state')
fs.mkdirSync(path.join(tmp, 'projekt', 'research'), { recursive: true })

const { readSetup } = await import('./projekt.mjs')

function schreibeSuchauftraege(inhalt) {
  fs.writeFileSync(path.join(tmp, 'projekt', 'research', 'suchauftraege.md'), inhalt, 'utf8')
}

test('readSetup: unausgefuellte suchauftraege.md-Vorlage (nur TBD-Platzhalter) -> suchauftraege:false', async () => {
  schreibeSuchauftraege(`# suchauftraege.md — Lebende Liste von Suchaufträgen für den Menschen

> Das System schlägt vor, **wonach** gesucht werden soll.

| # | Auftrag (was wird gesucht?) | Begründung / welche Lücke | Vorschlag Datenbank/Suchstring | Status |
|---|-----------------------------|---------------------------|--------------------------------|--------|
| 1 | \`TBD\`                       | \`TBD\`                     | \`TBD\`                          | offen  |
`)
  const setup = await readSetup()
  assert.equal(setup.suchauftraege, false)
})

test('readSetup: ausgefuellte suchauftraege.md -> suchauftraege:true', async () => {
  schreibeSuchauftraege(`# suchauftraege.md

| # | Auftrag | Begründung | Vorschlag | Status |
|---|---------|------------|-----------|--------|
| 1 | Emotionale Kompetenz UND Grundschule | Kernbegriff der Frage noch duenn belegt | Google Scholar: "emotional competence" AND "primary school" | offen |
`)
  const setup = await readSetup()
  assert.equal(setup.suchauftraege, true)
})
