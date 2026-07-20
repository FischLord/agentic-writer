/**
 * Reine Aggregations-Tests (kein DOM), analog render-md.test.mjs. Deckt das neue Token-Statistik-
 * Popover ab (STATUS.md, zweite Testlauf-Sitzung: bisher nur eine einzelne Zahl fuer die laufende
 * Sitzung, keine Historie ueber Sitzungen/Tage hinweg).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aggregiereHistorie } from './token-historie.mjs'

test('leere Historie -> alle Werte 0', () => {
  const agg = aggregiereHistorie([], '2026-07-20')
  assert.deepEqual(agg, {
    anzahlLaeufe: 0, gesamtTokens: 0, gesamtKosten: 0,
    heuteTokens: 0, heuteKosten: 0, proTagTokens: 0, proLaufTokens: 0,
  })
})

test('summiert Tokens/Kosten ueber mehrere Laeufe, trennt heute von der Gesamthistorie', () => {
  const eintraege = [
    { datum: '2026-07-18T10:00:00.000Z', inputTokens: 1000, outputTokens: 500, kostenUsd: 0.1 },
    { datum: '2026-07-19T10:00:00.000Z', inputTokens: 2000, outputTokens: 1000, kostenUsd: 0.2 },
    { datum: '2026-07-20T10:00:00.000Z', inputTokens: 3000, outputTokens: 1000, kostenUsd: 0.3 },
  ]
  const agg = aggregiereHistorie(eintraege, '2026-07-20')
  assert.equal(agg.anzahlLaeufe, 3)
  assert.equal(agg.gesamtTokens, 1500 + 3000 + 4000)
  assert.equal(Math.round(agg.gesamtKosten * 100), 60)
  assert.equal(agg.heuteTokens, 4000)
  assert.equal(Math.round(agg.heuteKosten * 100), 30)
})

test('Ø pro Tag zaehlt eindeutige Kalendertage, nicht Laeufe', () => {
  const eintraege = [
    { datum: '2026-07-20T08:00:00.000Z', inputTokens: 1000, outputTokens: 0, kostenUsd: 0.1 },
    { datum: '2026-07-20T18:00:00.000Z', inputTokens: 1000, outputTokens: 0, kostenUsd: 0.1 },
  ]
  const agg = aggregiereHistorie(eintraege, '2026-07-20')
  assert.equal(agg.anzahlLaeufe, 2)
  assert.equal(agg.gesamtTokens, 2000)
  assert.equal(agg.proTagTokens, 2000, 'beide Laeufe fallen auf denselben Kalendertag -> ein Tag')
  assert.equal(agg.proLaufTokens, 1000)
})

test('fehlendes/leeres datum-Feld wirft nicht und zaehlt nicht als eigener Tag', () => {
  const agg = aggregiereHistorie([{ inputTokens: 500, outputTokens: 0, kostenUsd: 0.05 }], '2026-07-20')
  assert.equal(agg.gesamtTokens, 500)
  assert.equal(agg.proTagTokens, 0, 'ohne gueltiges Datum kein Tag zum Mitteln')
})

test('fehlende inputTokens/outputTokens/kostenUsd zaehlen als 0, nicht NaN', () => {
  const agg = aggregiereHistorie([{ datum: '2026-07-20T00:00:00.000Z' }], '2026-07-20')
  assert.equal(agg.gesamtTokens, 0)
  assert.equal(agg.gesamtKosten, 0)
  assert.ok(!Number.isNaN(agg.proLaufTokens))
})
