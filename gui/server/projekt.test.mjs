/**
 * Tests fuer die Zustandslesung — die Stelle, an der "status.md kann luegen" entschieden wird.
 * Diese Tests pruefen die kniffligen Parser gegen die realen Formate aus dem Repo.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCsv } from './projekt.mjs'

test('parseCsv: einfache Zeile', () => {
  const { header, rows } = parseCsv('a,b,c\n1,2,3')
  assert.deepEqual(header, ['a', 'b', 'c'])
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0], { a: '1', b: '2', c: '3' })
})

test('parseCsv: Komma im Anfuehrungszeichen-Feld wird nicht gespalten', () => {
  const { rows } = parseCsv('key,titel\nk1,"Bildung, Erziehung und Schule"')
  assert.equal(rows[0].titel, 'Bildung, Erziehung und Schule')
})

test('parseCsv: verdoppelte Anfuehrungszeichen', () => {
  const { rows } = parseCsv('key,titel\nk1,"Der ""Growth Mindset"" Ansatz"')
  assert.equal(rows[0].titel, 'Der "Growth Mindset" Ansatz')
})

test('parseCsv: Zeilenumbruch im Feld', () => {
  const { rows } = parseCsv('key,notiz\nk1,"Zeile 1\nZeile 2"')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].notiz, 'Zeile 1\nZeile 2')
})

test('parseCsv: leere Datei', () => {
  const { header, rows } = parseCsv('')
  assert.deepEqual(header, [])
  assert.deepEqual(rows, [])
})

test('parseCsv: nur Kopfzeile', () => {
  const { header, rows } = parseCsv('key,autor,jahr,status')
  assert.equal(header.length, 4)
  assert.equal(rows.length, 0)
})

test('parseCsv: echter Registerkopf des Repos', () => {
  const kopf =
    'key,autor,jahr,auflage,titel,typ,datei,relevanz,status,geprueft_von,notiz'
  const { header } = parseCsv(kopf + '\n')
  assert.deepEqual(header, [
    'key', 'autor', 'jahr', 'auflage', 'titel', 'typ',
    'datei', 'relevanz', 'status', 'geprueft_von', 'notiz',
  ])
})

test('parseCsv: fehlende Spalten am Ende werden leer', () => {
  const { rows } = parseCsv('a,b,c\nx,y')
  assert.equal(rows[0].c, '')
})
