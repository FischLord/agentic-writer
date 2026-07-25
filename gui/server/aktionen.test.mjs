/**
 * kapitelBefehl: reine Titel-/Slash-Command-Bildung fuer Kapitel-Laeufe, mit und ohne Unterkapitel
 * (G-1, Mittelweg C). Der Schwerpunkt liegt auf der Bereinigung des Unterkapitel-Arguments — es landet
 * ungequotet im Slash-Command, darf also nichts als eine reine Gliederungsnummer durchlassen.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { kapitelBefehl } from './aktionen.mjs'

test('kapitelBefehl: ohne Unterkapitel -> ganzes Kapitel', () => {
  assert.deepEqual(kapitelBefehl(3, ''), { unter: '', titel: 'Kapitel 3', prompt: '/kapitel 3' })
  assert.deepEqual(kapitelBefehl(3, undefined), { unter: '', titel: 'Kapitel 3', prompt: '/kapitel 3' })
})

test('kapitelBefehl: gueltige Gliederungsnummer -> Unterkapitel-Modus', () => {
  assert.deepEqual(kapitelBefehl(2, '2.1'), { unter: '2.1', titel: 'Kapitel 2 · 2.1', prompt: '/kapitel 2 2.1' })
  assert.equal(kapitelBefehl(6, '6.3.2').prompt, '/kapitel 6 6.3.2')
  assert.equal(kapitelBefehl(2, '  2.2  ').prompt, '/kapitel 2 2.2', 'umgebende Leerzeichen werden getrimmt')
})

test('kapitelBefehl: alles, was keine reine Nummer ist, faellt sicher auf das ganze Kapitel zurueck', () => {
  for (const boese of ['2.1 "; rm -rf', 'Begriffsklaerung', '2.1 und mehr', '..', '.', '2.', 'a2.1', '2,1']) {
    const b = kapitelBefehl(2, boese)
    assert.equal(b.unter, '', `"${boese}" darf nicht als Unterkapitel durchgehen`)
    assert.equal(b.prompt, '/kapitel 2', `"${boese}" -> ganzes Kapitel`)
  }
})
