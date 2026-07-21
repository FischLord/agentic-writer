/**
 * Regressionstest: GUI_EXTRA_ORIGIN mit Grossbuchstaben im Hostnamen (Befund aus dem Release-Review).
 *
 * Echte Browser normalisieren Origin-/Host-Header stets auf Kleinschreibung (WHATWG-URL-Spec). War der
 * rohe ENV-Wert nicht ebenso normalisiert, verglich erlaubteOrigins() (roh) gegen einen echten,
 * kleingeschriebenen Browser-Origin und schlug immer fehl — die Zusatz-Herkunft war faktisch
 * wirkungslos, sobald sie Grossbuchstaben enthielt. Eigene Datei, weil config.mjs GUI_EXTRA_ORIGIN nur
 * einmal beim Modul-Laden liest.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.GUI_EXTRA_ORIGIN = 'http://Host.Docker.Internal:4173'

const { istErlaubteHerkunft, erlaubteOrigins } = await import('./config.mjs')

test('GUI_EXTRA_ORIGIN mit Grossbuchstaben: erlaubteOrigins() enthaelt die normalisierte (kleingeschriebene) Form', () => {
  const o = erlaubteOrigins(4173)
  assert.ok(o.includes('http://host.docker.internal:4173'))
  assert.equal(o.includes('http://Host.Docker.Internal:4173'), false) // die rohe Schreibweise NICHT
})

test('GUI_EXTRA_ORIGIN mit Grossbuchstaben: ein echter (kleingeschriebener) Browser-Origin wird trotzdem akzeptiert', () => {
  assert.equal(
    istErlaubteHerkunft(
      { origin: 'http://host.docker.internal:4173', host: 'host.docker.internal:4173' },
      4173,
      { verlangeOrigin: true },
    ),
    true,
  )
})
