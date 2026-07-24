/**
 * Reine Aggregations-Tests (kein DOM), analog render-md.test.mjs. Deckt das neue Token-Statistik-
 * Popover ab (STATUS.md, zweite Testlauf-Sitzung: bisher nur eine einzelne Zahl fuer die laufende
 * Sitzung, keine Historie ueber Sitzungen/Tage hinweg).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aggregiereHistorie, formatiereTokens } from './token-historie.mjs'

test('leere Historie -> alle Werte 0', () => {
  const agg = aggregiereHistorie([], '2026-07-20')
  assert.deepEqual(agg, {
    anzahlLaeufe: 0, gesamtTokens: 0, gesamtKosten: 0,
    heuteTokens: 0, heuteKosten: 0, proTagTokens: 0, proLaufTokens: 0, proModell: [],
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

// Neu: Kosten-Aufschluesselung pro Modell (Server liefert `modelle` optional pro Eintrag, siehe
// STATUS.md/GUI-Auftrag). Alte Eintraege ohne `modelle` duerfen die Summe nicht verfaelschen.
test('Aggregation pro Modell ueber mehrere Eintraege', () => {
  const eintraege = [
    {
      datum: '2026-07-19T10:00:00.000Z', inputTokens: 1000, outputTokens: 500, kostenUsd: 0.15,
      modelle: {
        'claude-opus-4-8': { inputTokens: 800, outputTokens: 400, kostenUsd: 0.12 },
        'claude-sonnet-5': { inputTokens: 200, outputTokens: 100, kostenUsd: 0.03 },
      },
    },
    {
      datum: '2026-07-20T10:00:00.000Z', inputTokens: 500, outputTokens: 100, kostenUsd: 0.05,
      modelle: { 'claude-opus-4-8': { inputTokens: 500, outputTokens: 100, kostenUsd: 0.05 } },
    },
  ]
  const agg = aggregiereHistorie(eintraege, '2026-07-20')
  assert.equal(agg.proModell.length, 2)
  // absteigend nach Kosten -- Opus (0.12 + 0.05 = 0.17) vor Sonnet (0.03)
  assert.equal(agg.proModell[0].modell, 'claude-opus-4-8')
  assert.equal(agg.proModell[0].inputTokens, 1300)
  assert.equal(agg.proModell[0].outputTokens, 500)
  assert.equal(Math.round(agg.proModell[0].kostenUsd * 100), 17)
  assert.equal(agg.proModell[1].modell, 'claude-sonnet-5')
  assert.equal(Math.round(agg.proModell[1].kostenUsd * 100), 3)
})

test('Eintraege ohne `modelle` (alte Laeufe) erzeugen keine Modellzeile und verfaelschen die Summe nicht', () => {
  const eintraege = [
    { datum: '2026-07-20T10:00:00.000Z', inputTokens: 1000, outputTokens: 500, kostenUsd: 0.1 },
  ]
  const agg = aggregiereHistorie(eintraege, '2026-07-20')
  assert.deepEqual(agg.proModell, [])
  assert.equal(agg.gesamtTokens, 1500)
  assert.equal(Math.round(agg.gesamtKosten * 100), 10)
})

test('gemischte Historie (alte Eintraege ohne modelle + neue mit modelle) rechnet korrekt', () => {
  const eintraege = [
    { datum: '2026-07-18T10:00:00.000Z', inputTokens: 1000, outputTokens: 0, kostenUsd: 0.1 }, // alt
    {
      datum: '2026-07-19T10:00:00.000Z', inputTokens: 2000, outputTokens: 0, kostenUsd: 0.2,
      modelle: { 'claude-haiku-4-5': { inputTokens: 2000, outputTokens: 0, kostenUsd: 0.2 } },
    },
  ]
  const agg = aggregiereHistorie(eintraege, '2026-07-20')
  assert.equal(agg.gesamtTokens, 3000, 'der alte Eintrag zaehlt weiter zur Gesamtsumme')
  assert.equal(agg.proModell.length, 1, 'nur der neue Eintrag traegt eine Modellzeile bei')
  assert.equal(agg.proModell[0].modell, 'claude-haiku-4-5')
  assert.equal(agg.proModell[0].inputTokens, 2000)
})

test('unbekannter Modellname bleibt als Rohname in der Aggregation erhalten', () => {
  const eintraege = [
    {
      datum: '2026-07-20T10:00:00.000Z', inputTokens: 100, outputTokens: 0, kostenUsd: 0.01,
      modelle: { 'claude-irgendwas-9': { inputTokens: 100, outputTokens: 0, kostenUsd: 0.01 } },
    },
  ]
  const agg = aggregiereHistorie(eintraege, '2026-07-20')
  assert.equal(agg.proModell.length, 1)
  assert.equal(agg.proModell[0].modell, 'claude-irgendwas-9')
})

// ---------------------------------------------------------------------------------------------
// Befund D-2: sehr grosse Token-Zahlen sind unhandlich ("14583k Token"). formatiereTokens() soll ab
// einer Schwelle von k auf M umstellen. Deckt zugleich einen Nebenfehler der bisherigen rohen
// Formatierung in app.js ((n/1000).toFixed(0)) mit ab: alles unter 500 Token wurde faelschlich als
// "0k Token" angezeigt, obwohl echte Tokens verbraucht wurden.
// ---------------------------------------------------------------------------------------------

test('formatiereTokens: 0 -> "0 Token"', () => {
  assert.equal(formatiereTokens(0), '0 Token')
})

test('formatiereTokens: kleine Zahlen (< 1000) werden als exakte Zahl gezeigt, nicht als "0k"', () => {
  // Regressionstest zum Nebenfehler: (42/1000).toFixed(0) === "0" -> fruehere Anzeige "0k Token"
  // fuer 42 tatsaechlich verbrauchte Tokens war irrefuehrend (sah aus wie "keine Tokens").
  assert.equal(formatiereTokens(42), '42 Token')
  assert.equal(formatiereTokens(499), '499 Token')
  assert.equal(formatiereTokens(999), '999 Token')
})

test('formatiereTokens: ab 1000 wird in k mit einer Nachkommastelle angezeigt', () => {
  assert.equal(formatiereTokens(1000), '1.0k Token')
  assert.equal(formatiereTokens(1500), '1.5k Token')
  assert.equal(formatiereTokens(999499), '999.5k Token')
})

test('formatiereTokens: ab 1 Mio. wird auf M umgestellt', () => {
  assert.equal(formatiereTokens(1_000_000), '1.0M Token')
  assert.equal(formatiereTokens(14_583_000), '14.6M Token')
})

test('formatiereTokens: Grenzfall knapp unter 1 Mio. rundet nicht faelschlich zu "1000.0k"', () => {
  // 999999 / 1000 = 999.999 -> auf eine Nachkommastelle gerundet waere das "1000.0k", was wie ein
  // Einheitenfehler aussieht. Muss stattdessen als 1.0M erscheinen.
  assert.equal(formatiereTokens(999_999), '1.0M Token')
})

test('formatiereTokens: negative/undefined/NaN werfen nicht und ergeben "0 Token"', () => {
  assert.equal(formatiereTokens(undefined), '0 Token')
  assert.equal(formatiereTokens(null), '0 Token')
  assert.equal(formatiereTokens(NaN), '0 Token')
  assert.equal(formatiereTokens(-5), '0 Token')
})
