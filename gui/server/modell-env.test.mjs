/**
 * Der Schalter GUI_MODEL muss bis in die SDK-Optionen durchschlagen — sonst waere das feste Modell
 * nicht mehr wechselbar (z. B. um eine Arbeit bewusst mit einem anderen Modell zu fahren oder ein
 * neues Modell zu erproben). Eigene Datei, weil config.mjs die ENV nur einmal beim Modul-Laden
 * liest (dasselbe Muster wie extra-origin-case.test.mjs).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.GUI_MODEL = 'claude-sonnet-5'

const { SDK_BASE_OPTIONS, STANDARD_MODEL } = await import('./config.mjs')

test('GUI_MODEL uebersteuert das fest gesetzte Modell in SDK_BASE_OPTIONS', () => {
  assert.equal(SDK_BASE_OPTIONS.model, 'claude-sonnet-5')
  assert.notEqual(SDK_BASE_OPTIONS.model, STANDARD_MODEL)
})
