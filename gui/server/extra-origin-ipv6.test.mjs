/**
 * Regressionstest: GUI_EXTRA_ORIGIN mit einem IPv6-Literal (Befund aus dem Release-Review).
 *
 * new URL(...).hostname behaelt bei IPv6 die eckigen Klammern ('[fd00::1]'), waehrend hostnameVon()
 * beim Parsen eines eingehenden Host-Headers genau diese Klammern entfernt ('fd00::1'). Ohne
 * Angleichung war der Host-Vergleich fuer IPv6-Zusatz-Herkuenfte strukturell nie erfuellbar. Eigene
 * Datei, weil config.mjs GUI_EXTRA_ORIGIN nur einmal beim Modul-Laden liest.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.GUI_EXTRA_ORIGIN = 'http://[fd00::1]:4173'

const { istErlaubteHerkunft, erlaubteOrigins } = await import('./config.mjs')

test('GUI_EXTRA_ORIGIN mit IPv6: taucht korrekt in erlaubteOrigins() auf', () => {
  assert.ok(erlaubteOrigins(4173).includes('http://[fd00::1]:4173'))
})

test('GUI_EXTRA_ORIGIN mit IPv6: Origin UND Host werden akzeptiert (Klammern konsistent behandelt)', () => {
  assert.equal(
    istErlaubteHerkunft(
      { origin: 'http://[fd00::1]:4173', host: '[fd00::1]:4173' },
      4173,
      { verlangeOrigin: true },
    ),
    true,
  )
  assert.equal(istErlaubteHerkunft({ host: '[fd00::1]:4173' }, 4173), true)
})

test('GUI_EXTRA_ORIGIN mit IPv6: falscher Port auf derselben Adresse faellt weiterhin durch', () => {
  assert.equal(istErlaubteHerkunft({ host: '[fd00::1]:9999' }, 4173), false)
})

test('GUI_EXTRA_ORIGIN mit IPv6: echtes ::1-Loopback bleibt unabhaengig davon erlaubt', () => {
  assert.equal(istErlaubteHerkunft({ host: '[::1]:4173' }, 4173), true)
})
