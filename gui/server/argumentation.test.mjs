/**
 * Tests fuer den Argumentationsplan-Parser (TOR 3 strukturiert). Prueft gegen einen realistisch
 * ausgefuellten Plan im echten Vorlagen-Format, dass Claims, Quellen und Beleglage korrekt
 * aufgeschluesselt und mit dem Register angereichert werden.
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmp = path.join(os.tmpdir(), 'arg-test-' + process.pid)
process.env.AGENTIC_WRITER_REPO = tmp
process.env.GUI_STATE_DIR = path.join(tmp, 'state')

const { readArgumentationsplan } = await import('./projekt.mjs')

before(() => {
  // Minimales Repo-Geruest
  fs.mkdirSync(path.join(tmp, 'projekt', 'planning', 'argumentation'), { recursive: true })
  fs.mkdirSync(path.join(tmp, 'projekt', 'research'), { recursive: true })
  fs.mkdirSync(path.join(tmp, 'projekt', 'sources'), { recursive: true })

  fs.writeFileSync(
    path.join(tmp, 'projekt', 'research', 'quellen-register.csv'),
    'key,autor,jahr,auflage,titel,typ,datei,relevanz,status,geprueft_von,notiz\n' +
      'dweck2017,Dweck,2017,1,Selbstbild,buch,dweck.pdf,hoch,CITABLE,quellenpruefer,-\n' +
      'mueller2020,Müller,2020,2,Motivation,artikel,m.pdf,mittel,GESCANNT,,-\n',
  )
  fs.writeFileSync(
    path.join(tmp, 'projekt', 'planning', 'argumentation', 'kapitel-03.md'),
    `# Claim-Evidence-Plan — Kapitel 03: «Growth Mindset»

## Status

\`VORSCHLAG\` <!-- VORSCHLAG | FREIGEGEBEN (Datum, TOR 3) -->

## Funktion des Kapitels im roten Faden

Dieses Kapitel klärt den Begriff Growth Mindset und seine Wirkung auf Leistung.

## Argumentationsschritte → Claims → Belege

| Schritt | Claim (eine Aussage) | claim_id | belegende Quelle(n) (\`key\`) | Beleglage |
|---------|----------------------|----------|-----------------------------|-----------|
| 1       | Growth Mindset erhöht die Leistung | \`K03-C01\` | \`dweck2017\` | belegt, S. 42 |
| 2       | Kritik am Konzept ist relevant | \`K03-C02\` | \`mueller2020\` | offen |

## Offene Belege / benötigte Exzerpte (→ Durchgang 2)

- Für K03-C02 fehlt noch die genaue Fundstelle

## Bekannte Lücken / fehlende Quellen (→ suchauftraege.md)

- TBD
`,
  )
})

after(() => {
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
})

test('Funktion im roten Faden wird gelesen', async () => {
  const plan = await readArgumentationsplan(3)
  assert.match(plan.funktion, /Growth Mindset/)
})

test('Claims werden aufgeschluesselt', async () => {
  const plan = await readArgumentationsplan(3)
  assert.equal(plan.schritte.length, 2)
  assert.equal(plan.schritte[0].claim, 'Growth Mindset erhöht die Leistung')
  assert.equal(plan.schritte[0].claimId, 'K03-C01')
  assert.equal(plan.schritte[0].beleglage, 'belegt, S. 42')
})

test('Quellen werden mit dem Register angereichert (CITABLE-Status)', async () => {
  const plan = await readArgumentationsplan(3)
  const q1 = plan.schritte[0].quellen[0]
  assert.equal(q1.key, 'dweck2017')
  assert.equal(q1.autor, 'Dweck')
  assert.equal(q1.jahr, '2017')
  assert.equal(q1.citable, true)
  // Zweiter Claim: Quelle nur GESCANNT -> NICHT citable (muss dem Menschen auffallen!)
  const q2 = plan.schritte[1].quellen[0]
  assert.equal(q2.key, 'mueller2020')
  assert.equal(q2.citable, false)
  assert.equal(q2.status, 'GESCANNT')
})

test('Offene Belege werden gelistet, TBD-Luecken nicht', async () => {
  const plan = await readArgumentationsplan(3)
  assert.equal(plan.offeneBelege.length, 1)
  assert.match(plan.offeneBelege[0], /K03-C02/)
  assert.equal(plan.luecken.length, 0) // nur TBD -> leer
})

test('Fehlender Plan wirft klaren Fehler', async () => {
  await assert.rejects(() => readArgumentationsplan(99), /kein Argumentationsplan/)
})
