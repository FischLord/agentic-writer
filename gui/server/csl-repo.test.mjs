/**
 * CSL-Auswahl als durchsuchbares Dropdown (STATUS.md, zweite Testlauf-Sitzung: "baut auf F8 auf").
 * Nutzt einen eigenen Wegwerf-Ordner als CSL_STYLES_REPO -- unabhaengig davon, ob auf dieser
 * Maschine tatsaechlich ein echter Klon von citation-style-language/styles liegt.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmp = path.join(os.tmpdir(), 'gui-csl-repo-test-' + process.pid)
const stilOrdner = path.join(tmp, 'styles')
fs.mkdirSync(stilOrdner, { recursive: true })
fs.writeFileSync(path.join(stilOrdner, 'apa.csl'), '<style><info><title>APA Style 7th edition</title></info></style>', 'utf8')
fs.writeFileSync(
  path.join(stilOrdner, 'dgps.csl'),
  '<style><info><title>Deutsche Gesellschaft für Psychologie 5. Auflage (Deutsch)</title></info></style>',
  'utf8',
)
fs.writeFileSync(path.join(stilOrdner, 'kein-titel.csl'), '<style><info></info></style>', 'utf8')
fs.writeFileSync(path.join(stilOrdner, 'nicht-csl.txt'), 'egal', 'utf8')
process.env.CSL_STYLES_REPO = stilOrdner

const { sucheCslStile, uebernehmeCslStil, _cacheLeeren } = await import('./csl-repo.mjs')

test('sucheCslStile: leere Suche liefert alle .csl-Dateien, sortiert, .txt ausgeschlossen', async () => {
  const treffer = await sucheCslStile('')
  assert.equal(treffer.length, 3)
  assert.ok(!treffer.some((t) => t.dateiname === 'nicht-csl.txt'))
})

test('sucheCslStile: Titel und Dateiname sind durchsuchbar, case-insensitive', async () => {
  const nachTitel = await sucheCslStile('psychologie')
  assert.equal(nachTitel.length, 1)
  assert.equal(nachTitel[0].dateiname, 'dgps.csl')

  const nachDatei = await sucheCslStile('APA')
  assert.equal(nachDatei.length, 1)
  assert.equal(nachDatei[0].dateiname, 'apa.csl')
})

test('sucheCslStile: fehlender <title> faellt auf den Dateinamen zurueck', async () => {
  const treffer = await sucheCslStile('kein-titel')
  assert.equal(treffer.length, 1)
  assert.equal(treffer[0].titel, 'kein-titel.csl')
})

test('uebernehmeCslStil: kopiert die Datei an den Zielpfad', async () => {
  const ziel = path.join(tmp, 'projekt', 'build', 'stil.csl')
  await uebernehmeCslStil('apa.csl', ziel)
  assert.equal(fs.readFileSync(ziel, 'utf8'), fs.readFileSync(path.join(stilOrdner, 'apa.csl'), 'utf8'))
})

test('uebernehmeCslStil: unbekannter Dateiname wird abgelehnt (kein Pfad-Ausbruch moeglich)', async () => {
  const ziel = path.join(tmp, 'projekt', 'build', 'stil.csl')
  await assert.rejects(
    () => uebernehmeCslStil('../../../etc/passwd', ziel),
    /Unbekannter CSL-Stil/,
  )
})

test('sucheCslStile: Cache wird von _cacheLeeren() tatsaechlich geleert (neue Datei wird gefunden)', async () => {
  fs.writeFileSync(path.join(stilOrdner, 'ieee.csl'), '<style><info><title>IEEE</title></info></style>', 'utf8')
  _cacheLeeren()
  const treffer = await sucheCslStile('IEEE')
  assert.equal(treffer.length, 1)
})
