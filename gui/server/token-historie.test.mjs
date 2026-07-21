/**
 * Sitzungsuebergreifende Token-/Kosten-Historie (STATUS.md, zweite Testlauf-Sitzung). Deckt das
 * Modul isoliert ab (kein echter Server/Motor, s. engine.test.mjs fuer die Integration).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmp = path.join(os.tmpdir(), 'gui-token-historie-test-' + process.pid)
process.env.GUI_STATE_DIR = tmp
fs.mkdirSync(tmp, { recursive: true })

const { vermerkeLauf, leseHistorie } = await import('./token-historie.mjs')

test('leseHistorie: kein gespeicherter Stand -> leere Liste, kein Fehler', async () => {
  assert.deepEqual(await leseHistorie(), [])
})

test('vermerkeLauf + leseHistorie: Roundtrip, mehrere Eintraege in Reihenfolge', async () => {
  await vermerkeLauf({ runId: 'r1', art: 'kapitel', titel: 'K1', datum: '2026-07-20T10:00:00.000Z', inputTokens: 100, outputTokens: 50, kostenUsd: 0.1 })
  await vermerkeLauf({ runId: 'r2', art: 'gliederung', titel: 'G', datum: '2026-07-20T11:00:00.000Z', inputTokens: 200, outputTokens: 80, kostenUsd: 0.2 })
  const eintraege = await leseHistorie()
  assert.equal(eintraege.length, 2)
  assert.equal(eintraege[0].runId, 'r1')
  assert.equal(eintraege[1].runId, 'r2')
})

test('vermerkeLauf: viele parallele Aufrufe verlieren keinen Eintrag (serialisierte Schreib-Kette)', async () => {
  const vorher = (await leseHistorie()).length
  await Promise.all(
    Array.from({ length: 30 }, (_, i) =>
      vermerkeLauf({ runId: `parallel-${i}`, art: 'test', titel: 't', datum: '2026-07-20T12:00:00.000Z', inputTokens: 1, outputTokens: 1, kostenUsd: 0 }),
    ),
  )
  const eintraege = await leseHistorie()
  assert.equal(eintraege.length, vorher + 30)
})

test('vermerkeLauf: Aufschluesselung nach Modell ueberlebt den Roundtrip unveraendert', async () => {
  await vermerkeLauf({
    runId: 'r-modelle', art: 'kapitel', titel: 'K2', datum: '2026-07-21T10:00:00.000Z',
    inputTokens: 801, outputTokens: 135, kostenUsd: 0.15,
    modelle: {
      'claude-opus-4-8': { inputTokens: 800, outputTokens: 130, kostenUsd: 0.12 },
      'claude-haiku-4-5': { inputTokens: 1, outputTokens: 5, kostenUsd: 0.03 },
    },
  })
  const eintrag = (await leseHistorie()).find((e) => e.runId === 'r-modelle')
  assert.deepEqual(eintrag.modelle, {
    'claude-opus-4-8': { inputTokens: 800, outputTokens: 130, kostenUsd: 0.12 },
    'claude-haiku-4-5': { inputTokens: 1, outputTokens: 5, kostenUsd: 0.03 },
  })
})

test('alter Eintrag ohne `modelle` bleibt lesbar (Rueckwaertskompatibilitaet, keine Migration)', async () => {
  // Die Historie wird nie migriert: fuer Laeufe von vor dieser Erweiterung wurde die
  // Aufschluesselung schlicht nicht erhoben, ein Nachtragen wuerde nur Zahlen erfinden.
  const datei = path.join(tmp, 'token-historie.json')
  fs.writeFileSync(datei, JSON.stringify([
    { runId: 'alt-ohne-modelle', art: 'kapitel', titel: 'K1', datum: '2026-07-01T10:00:00.000Z', inputTokens: 50, outputTokens: 20, kostenUsd: 0.05 },
  ]), 'utf8')
  await vermerkeLauf({
    runId: 'neu-mit-modellen', art: 'kapitel', titel: 'K2', datum: '2026-07-21T10:00:00.000Z',
    inputTokens: 10, outputTokens: 5, kostenUsd: 0.01,
    modelle: { 'claude-opus-4-8': { inputTokens: 10, outputTokens: 5, kostenUsd: 0.01 } },
  })
  const eintraege = await leseHistorie()
  const alt = eintraege.find((e) => e.runId === 'alt-ohne-modelle')
  const neu = eintraege.find((e) => e.runId === 'neu-mit-modellen')
  assert.ok(alt, 'der alte Eintrag darf beim Anhaengen nicht verlorengehen')
  assert.equal(alt.modelle, undefined)
  assert.equal(alt.inputTokens, 50) // unveraendert, nicht "repariert"
  assert.equal(neu.modelle['claude-opus-4-8'].inputTokens, 10)
})

test('vermerkeLauf: Deckel bei 2000 Eintraegen, aeltere fallen zuerst raus', async () => {
  // Bulk-Vorbelegung direkt per fs statt ueber vermerkeLauf: das Modul cached nichts (liest bei
  // jedem Aufruf frisch von der Platte), 2000 serialisierte Einzel-Schreibvorgaenge waeren hier nur
  // unnoetig langsam (jeder Aufruf liest+schreibt die GESAMTE, wachsende Datei).
  const datei = path.join(tmp, 'token-historie.json')
  const alt = Array.from({ length: 1996 }, (_, i) => ({
    runId: `alt-${i}`, art: 'test', titel: 't', datum: '2020-01-01T00:00:00.000Z', inputTokens: 0, outputTokens: 0, kostenUsd: 0,
  }))
  fs.writeFileSync(datei, JSON.stringify(alt), 'utf8')
  for (let i = 0; i < 6; i++) {
    await vermerkeLauf({ runId: `neu-${i}`, art: 'test', titel: 't', datum: '2026-07-20T13:00:00.000Z', inputTokens: 0, outputTokens: 0, kostenUsd: 0 })
  }
  const eintraege = await leseHistorie()
  assert.equal(eintraege.length, 2000) // 1996 + 6 = 2002 -> die 2 aeltesten fallen raus
  assert.equal(eintraege[eintraege.length - 1].runId, 'neu-5')
  assert.ok(!eintraege.some((e) => e.runId === 'alt-0'), 'aelteste Eintraege muessen zuerst rausfallen')
  assert.ok(!eintraege.some((e) => e.runId === 'alt-1'), 'aelteste Eintraege muessen zuerst rausfallen')
})
