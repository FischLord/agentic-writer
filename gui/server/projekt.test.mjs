/**
 * Tests fuer die Zustandslesung — die Stelle, an der "status.md kann luegen" entschieden wird.
 * Diese Tests pruefen die kniffligen Parser gegen die realen Formate aus dem Repo.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCsv, leseUrteil, findeArgumentationsplanDatei } from './projekt.mjs'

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

// Regression (Finding 1): Ein verirrtes Einzel-Anfuehrungszeichen in einer sonst unquotierten Zelle
// darf NICHT in den Quote-Modus wechseln und den Rest der Datei verschlucken. Vor dem Fix wurde die
// CITABLE-Folgezeile stumm mit ins Notiz-Feld gezogen und verschwand aus dem Register.
test('parseCsv: verirrtes Einzel-Anfuehrungszeichen laesst Folgezeilen erhalten', () => {
  const csv =
    'key,titel,status,notiz\n' +
    'k1,Studie 5" Zoll Display,GEPRUEFT,vorlaeufig\n' +
    'k2,Zweite Quelle,CITABLE,ok\n' +
    'k3,Dritte Quelle,CITABLE,ok'
  const { rows } = parseCsv(csv)
  assert.equal(rows.length, 3)
  assert.equal(rows[0].titel, 'Studie 5" Zoll Display')
  assert.equal(rows[1].key, 'k2')
  assert.equal(rows[1].status, 'CITABLE')
  assert.equal(rows[2].key, 'k3')
  assert.equal(rows[2].status, 'CITABLE')
})

test('parseCsv: korrekt quotiertes Feld bleibt unveraendert (Quote als erstes Zeichen)', () => {
  const { rows } = parseCsv('key,titel\nk1,"Voll, quotiert"')
  assert.equal(rows[0].titel, 'Voll, quotiert')
})

// Regression (Finding 2): Das Urteil haengt an der Gesamturteil-Zeile, nicht am Gesamttext.
test('leseUrteil: OK-Bericht mit dem Wort BLOCKED in der Prosa bleibt OK', () => {
  const text =
    '# Pruefbericht\n' +
    'Es gibt hier keinen BLOCKED-Befund; alle Belege tragen.\n' +
    'Gesamturteil: OK\n'
  assert.equal(leseUrteil(text), 'OK')
})

test('leseUrteil: Gesamturteil BLOCKED wird als BLOCKED gelesen', () => {
  const text =
    '# Pruefbericht\n' +
    'Grundsaetzlich solide.\n' +
    'Gesamturteil: BLOCKED — zwei Claims ohne CITABLE-Quelle.\n'
  assert.equal(leseUrteil(text), 'BLOCKED')
})

test('leseUrteil: ohne Gesamturteil-Zeile Rueckfall auf Ganztext-Suche', () => {
  assert.equal(leseUrteil('Alles gut, Urteil: OK'), 'OK')
  assert.equal(leseUrteil('Hier steht BLOCKED irgendwo'), 'BLOCKED')
  assert.equal(leseUrteil('nichts entscheidbares'), null)
})

// Regression: mehrzeiliges Format ("## Gesamturteil" gefolgt vom Marker in eigener Zeile) darf
// nicht auf null fallen — sonst triggert TOR 4 verfrueht trotz BLOCKED-Review (Abnick-Gefahr).
test('leseUrteil: mehrzeiliges Gesamturteil-Format (Marker in eigener Zeile) wird erkannt', () => {
  assert.equal(leseUrteil('## Gesamturteil\n**BLOCKED**'), 'BLOCKED')
  assert.equal(leseUrteil('## Gesamturteil\n**OK**'), 'OK')
})

test('leseUrteil: mehrzeiliges Format bleibt vor Prosa-False-Positives geschuetzt', () => {
  const text =
    '# Pruefbericht\n' +
    'Es gibt hier keinen BLOCKED-Befund; alle Belege tragen.\n' +
    '## Gesamturteil\n' +
    'OK\n'
  assert.equal(leseUrteil(text), 'OK')
})

// Regression (Finding 3): Der Plan wird ueber die geparste Kapitelnummer aufgeloest, egal ob
// gepaddet oder nicht. Vor dem Fix warf die Detailansicht bei kapitel-1.md.
test('findeArgumentationsplanDatei: findet ungepaddeten Plan (kapitel-1.md)', () => {
  const dateien = ['VORLAGE-kapitel.md', 'kapitel-1.md', 'kapitel-2.md']
  assert.equal(findeArgumentationsplanDatei(dateien, 1), 'kapitel-1.md')
})

test('findeArgumentationsplanDatei: findet gepaddeten Plan (kapitel-01.md)', () => {
  const dateien = ['kapitel-01.md', 'kapitel-02.md']
  assert.equal(findeArgumentationsplanDatei(dateien, 1), 'kapitel-01.md')
})

test('findeArgumentationsplanDatei: VORLAGE wird ignoriert, fehlender Plan -> undefined', () => {
  assert.equal(findeArgumentationsplanDatei(['VORLAGE-kapitel-00.md'], 0), undefined)
  assert.equal(findeArgumentationsplanDatei(['kapitel-2.md'], 1), undefined)
})
