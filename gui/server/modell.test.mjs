/**
 * Das Modell des Laufs ist festgelegt (Reproduzierbarkeit): ohne feste Angabe haenge es davon ab,
 * wie die aufrufende Sitzung gerade konfiguriert ist — fuer eine Arbeit, deren KI-Nutzung
 * dokumentiert werden muss, waere hinterher nicht mehr nachvollziehbar, womit sie entstanden ist.
 *
 * Der ENV-Schalter GUI_MODEL wird von config.mjs nur EINMAL beim Modul-Laden gelesen; die
 * gesetzte Variante liegt deshalb in einer eigenen Datei (modell-env.test.mjs, eigener Prozess).
 * Hier: der Standardfall plus alle Zweige des reinen Helfers.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

delete process.env.GUI_MODEL // Standardfall erzwingen, unabhaengig von der Umgebung des Testlaufs

const { SDK_BASE_OPTIONS, STANDARD_MODEL, waehleModell } = await import('./config.mjs')

test('SDK_BASE_OPTIONS setzt das Modell fest (nicht der Sitzungs-Default)', () => {
  assert.equal(SDK_BASE_OPTIONS.model, 'claude-opus-4-8')
  assert.equal(STANDARD_MODEL, 'claude-opus-4-8')
})

test('fallbackModel bleibt bewusst ungesetzt (eigene Entscheidung, wuerde Reproduzierbarkeit aufweichen)', () => {
  assert.equal('fallbackModel' in SDK_BASE_OPTIONS, false)
})

test('waehleModell: nicht gesetzt / leer / nur Leerzeichen -> fester Standard', () => {
  assert.equal(waehleModell(undefined), 'claude-opus-4-8')
  assert.equal(waehleModell(''), 'claude-opus-4-8')
  assert.equal(waehleModell('   '), 'claude-opus-4-8')
})

test('waehleModell: gesetzter Wert uebersteuert (und wird getrimmt)', () => {
  assert.equal(waehleModell('claude-sonnet-5'), 'claude-sonnet-5')
  assert.equal(waehleModell('  claude-sonnet-5  '), 'claude-sonnet-5')
})
