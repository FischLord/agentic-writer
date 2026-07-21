/**
 * Regressionstest (Testlauf-Befund): research/search-log.md ist das Protokoll der tatsaechlich
 * durchgefuehrten Literatursuchen -- im echten Testlauf wurden 16 Quellen beschafft, gescannt und
 * als zitierfaehig freigegeben, waehrend die Datei vollstaendig leer blieb. Kein Skill fordert sie
 * ein, kein Gate prueft sie. readAll() zeigt jetzt einen ruhigen Hinweis GENAU in dieser Diskrepanz
 * (Quellen im Register, aber Suchprotokoll leer) -- kein Hinweis, wenn es noch keine Quellen gibt
 * (dann ist ein leeres Protokoll richtig), keiner, sobald Eintraege dastehen.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmp = path.join(os.tmpdir(), 'gui-search-log-test-' + process.pid)
process.env.AGENTIC_WRITER_REPO = tmp
process.env.GUI_STATE_DIR = path.join(tmp, 'state')
fs.mkdirSync(path.join(tmp, 'projekt', 'research'), { recursive: true })

const { readAll } = await import('./projekt.mjs')

const REGISTER_HEADER = 'key,autor,jahr,auflage,titel,typ,datei,relevanz,status,geprueft_von,notiz\n'
const LEER_VORLAGE =
  '# search-log.md — Reproduzierbarkeit der Recherche\n\n' +
  '| Datum | Datenbank/Quelle | Suchstring | Filter | Treffer | übernommen (`key`) |\n' +
  '|-------|------------------|------------|--------|---------|--------------------|\n' +
  '|       |                  |            |        |         |                    |\n'

function schreibeRegister(inhalt) {
  fs.writeFileSync(path.join(tmp, 'projekt', 'research', 'quellen-register.csv'), inhalt, 'utf8')
}
function schreibeSearchLog(inhalt) {
  fs.writeFileSync(path.join(tmp, 'projekt', 'research', 'search-log.md'), inhalt, 'utf8')
}
function loescheSearchLog() {
  fs.rmSync(path.join(tmp, 'projekt', 'research', 'search-log.md'), { force: true })
}

test('readAll: Quellen im Register + leeres Suchprotokoll -> Hinweis erscheint', async () => {
  schreibeRegister(REGISTER_HEADER + 'k1,Mueller,2023,1,Titel,Artikel,k1.pdf,hoch,CITABLE,quellenpruefer,\n')
  schreibeSearchLog(LEER_VORLAGE)
  const alles = await readAll()
  assert.equal(alles.searchLog.anzahl, 0)
  const hinweis = alles.abgleich.find((a) => a.pfad === 'projekt/research/search-log.md')
  assert.ok(hinweis, 'Hinweis muss im Abgleich-Banner erscheinen')
  assert.equal(hinweis.art, 'hinweis')
  assert.match(hinweis.text, /search-log\.md/)
})

test('readAll: Suchprotokoll hat Eintraege -> kein Hinweis mehr', async () => {
  schreibeRegister(REGISTER_HEADER + 'k1,Mueller,2023,1,Titel,Artikel,k1.pdf,hoch,CITABLE,quellenpruefer,\n')
  schreibeSearchLog(
    '| Datum | Datenbank/Quelle | Suchstring | Filter | Treffer | übernommen (`key`) |\n' +
    '|-------|------------------|------------|--------|---------|--------------------|\n' +
    '| 2026-05-02 | Google Scholar | "XAI" | 2020-2025 | 120 | k1 |\n',
  )
  const alles = await readAll()
  assert.equal(alles.searchLog.anzahl, 1)
  assert.ok(!alles.abgleich.some((a) => a.pfad === 'projekt/research/search-log.md'))
})

test('readAll: noch keine Quellen im Register -> kein Hinweis, auch wenn das Protokoll leer ist', async () => {
  schreibeRegister(REGISTER_HEADER)
  schreibeSearchLog(LEER_VORLAGE)
  const alles = await readAll()
  assert.equal(alles.quellen.anzahlRegister, 0)
  assert.ok(!alles.abgleich.some((a) => a.pfad === 'projekt/research/search-log.md'))
})

test('readAll: fehlende search-log.md -> 0 Eintraege, kein Absturz, Hinweis erscheint wenn Quellen da sind', async () => {
  schreibeRegister(REGISTER_HEADER + 'k1,Mueller,2023,1,Titel,Artikel,k1.pdf,hoch,CITABLE,quellenpruefer,\n')
  loescheSearchLog()
  const alles = await readAll()
  assert.equal(alles.searchLog.vorhanden, false)
  assert.equal(alles.searchLog.anzahl, 0)
  assert.ok(alles.abgleich.some((a) => a.pfad === 'projekt/research/search-log.md'))
})
