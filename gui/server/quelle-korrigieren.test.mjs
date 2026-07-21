/**
 * Tests fuer die Route POST /api/quelle-korrigieren — den einzigen Weg, auf dem eine Aenderung am
 * Quellen-Register den Server passiert, ohne durch einen Agenten und damit durch den
 * PreToolUse-Hook zu laufen.
 *
 * Geprueft wird hier nicht die Fachregel (die liegt in register-schreiben.test.mjs), sondern genau
 * das, was die Route selbst beitraegt:
 *   - sie haengt im gemeinsamen Herkunfts-/CSRF-Zaun aller mutierenden Routen (fail-closed) und in
 *     der Content-Type-Pflicht — sonst koennte eine fremde Seite den Status einer Quelle setzen;
 *   - sie weist ab, solange ein Lauf arbeitet oder an einem Tor wartet, weil sonst Server und Agent
 *     dieselbe Datei beschreiben und eine der beiden Aenderungen still verschwindet;
 *   - sie reicht die Fehlermeldung des Moduls UNVERAENDERT durch (sie ist fuer Laien geschrieben);
 *   - eine gueltige Korrektur landet wirklich auf der Platte und wird an alle offenen Browser
 *     gesendet.
 *
 * Repo + State liegen in einem Wegwerf-Tempordner, gesetzt BEVOR die config-bindenden Module laden.
 * Das echte projekt/ dieses Repositories wird nie angefasst.
 */
import { test, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { WebSocket } from 'ws'

const tmp = path.join(os.tmpdir(), 'gui-quelle-korrigieren-test-' + process.pid)
const repo = path.join(tmp, 'repo')
process.env.AGENTIC_WRITER_REPO = repo
process.env.GUI_STATE_DIR = path.join(tmp, 'state')
// Eigener (leerer) CSL-Index statt eines evtl. auf dieser Maschine geklonten -- die Route-Tests
// sollen unabhaengig vom Host laufen.
process.env.CSL_STYLES_REPO = path.join(tmp, 'csl-styles')

const P = {
  research: path.join(repo, 'projekt', 'research'),
  register: path.join(repo, 'projekt', 'research', 'quellen-register.csv'),
  decisions: path.join(repo, 'projekt', 'decisions.md'),
}

fs.mkdirSync(P.research, { recursive: true })
fs.mkdirSync(process.env.GUI_STATE_DIR, { recursive: true })

const { PORT } = await import('./config.mjs')
const { erstelleServer } = await import('./index.mjs')
const { korrigiereQuelle } = await import('./register-schreiben.mjs')
const runs = await import('./runs.mjs')
const { parseCsv } = await import('./projekt.mjs')

const KOPF = 'key,autor,jahr,auflage,titel,typ,datei,relevanz,status,geprueft_von,notiz'
const REGISTER =
  KOPF + '\n' +
  'dweck2017,Dweck,2017,,Selbstbild,monografie,dweck.pdf,hoch,GEPRUEFT,quellenpruefer,vorlaeufig\n' +
  'mueller2021,Müller,2021,,Motivation im Unterricht,artikel,mueller.pdf,mittel,GESCANNT,,\n'

const DECISIONS =
  '# decisions.md — Menschliche Entscheidungen (Audit-Log)\n\n' +
  '> Neueste Einträge oben.\n\n' +
  '| Datum | Tor/Thema | Entscheidung | Begründung (kurz) |\n' +
  '|-------|-----------|--------------|-------------------|\n'

let server
let basis
let wsBasis
const eigenerOrigin = `http://127.0.0.1:${PORT}`

before(async () => {
  ;({ server } = erstelleServer())
  await new Promise((res) => server.listen(0, '127.0.0.1', res))
  const { port } = server.address()
  basis = `http://127.0.0.1:${port}`
  wsBasis = `ws://127.0.0.1:${port}`
})

beforeEach(() => {
  // Jeder Test faengt am selben Ausgangszustand an — die Route schreibt wirklich.
  fs.writeFileSync(P.register, REGISTER, 'utf8')
  fs.writeFileSync(P.decisions, DECISIONS, 'utf8')
})

after(async () => {
  if (server) await new Promise((res) => server.close(res))
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
})

function registerText() {
  return fs.readFileSync(P.register, 'utf8')
}

function zeileMit(key) {
  return parseCsv(registerText()).rows.find((r) => r.key === key)
}

/** Die Route so ansprechen, wie es die Oberflaeche tut (eigener Origin, JSON). */
function korrigiere(body, extraHeaders = {}) {
  return fetch(`${basis}/api/quelle-korrigieren`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: eigenerOrigin, ...extraHeaders },
    body: JSON.stringify(body),
  })
}

// ---------------------------------------------------------------- Herkunft / CSRF / Content-Type

test('POST ohne Origin -> 403 (fail-closed) und das Register bleibt unangetastet', async () => {
  // fetch/undici setzt selbst keinen Origin — genau der Fall, den der Zaun strikt ablehnen muss.
  const r = await fetch(`${basis}/api/quelle-korrigieren`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key: 'dweck2017', aenderungen: { status: 'CITABLE' }, grund: 'x' }),
  })
  assert.equal(r.status, 403)
  assert.equal(registerText(), REGISTER)
})

test('POST mit fremdem Origin -> 403 und das Register bleibt unangetastet', async () => {
  const r = await korrigiere(
    { key: 'dweck2017', aenderungen: { status: 'CITABLE' }, grund: 'x' },
    { origin: 'http://evil.example' },
  )
  assert.equal(r.status, 403)
  assert.equal(registerText(), REGISTER)
})

test('POST ohne application/json -> 415 und das Register bleibt unangetastet', async () => {
  const r = await fetch(`${basis}/api/quelle-korrigieren`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain', origin: eigenerOrigin },
    body: JSON.stringify({ key: 'dweck2017', aenderungen: { relevanz: 'hoch' } }),
  })
  assert.equal(r.status, 415)
  assert.equal(registerText(), REGISTER)
})

// ---------------------------------------------------------------- Busy-Riegel

test('laufender Vorgang -> 409, das Register wird nicht angefasst', async () => {
  const run = await runs.erstelleRun({ art: 'scan-quellen', titel: 'Quellen scannen' })
  try {
    const r = await korrigiere({ key: 'dweck2017', aenderungen: { relevanz: 'niedrig' } })
    assert.equal(r.status, 409)
    const j = await r.json()
    assert.match(j.fehler, /Vorgang/)
    // Der Kern des Riegels: kein zweiter Schreiber auf derselben Datei.
    assert.equal(registerText(), REGISTER)
  } finally {
    await runs.beenden(run.id, runs.ZUSTAND.FERTIG)
  }
})

test('Lauf wartet an einem Tor -> 409 mit Verweis auf die offene Entscheidung', async () => {
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'Kapitel 3 schreiben', kapitel: 3 })
  await runs.haltAnTor(run.id, { tor: 3, frage: 'Claim-Evidence-Plan freigeben?' })
  try {
    const r = await korrigiere({ key: 'dweck2017', aenderungen: { relevanz: 'niedrig' } })
    assert.equal(r.status, 409)
    const j = await r.json()
    assert.match(j.fehler, /Kapitel 3 schreiben/)
    assert.equal(registerText(), REGISTER)
  } finally {
    await runs.beenden(run.id, runs.ZUSTAND.FERTIG)
  }
})

// ---------------------------------------------------------------- Erfolgsfall

test('gueltige Korrektur -> 200 und die Datei aendert sich wirklich', async () => {
  const r = await korrigiere({
    key: 'dweck2017',
    aenderungen: { status: 'CITABLE' },
    grund: 'Volltext geprueft, Metadaten stimmen.',
  })
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.equal(j.ok, true)
  assert.equal(j.quelle.status, 'CITABLE')

  const zeile = zeileMit('dweck2017')
  assert.equal(zeile.status, 'CITABLE')
  assert.equal(zeile.geprueft_von, 'mensch', 'die Signatur setzt das System, nicht der Client')
  assert.equal(zeile.notiz, 'Volltext geprueft, Metadaten stimmen.')
  // Die zweite Zeile darf die Korrektur unbeschadet ueberstehen.
  assert.equal(zeileMit('mueller2021').autor, 'Müller')
  // Statuswechsel nach CITABLE ist protokollpflichtig.
  assert.match(fs.readFileSync(P.decisions, 'utf8'), /dweck2017/)
})

test('Erfolgreiche Korrektur wird als Zustand an alle offenen Browser gesendet', async () => {
  const ws = new WebSocket(`${wsBasis}/ws`, { origin: eigenerOrigin })
  try {
    // Beim Verbinden kommt bereits ein Zustand — den erst abwarten, sonst zaehlten wir ihn mit.
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('Timeout beim ersten Zustand')), 3000)
      ws.once('message', () => { clearTimeout(t); res() })
      ws.once('error', (e) => { clearTimeout(t); rej(e) })
    })
    const naechste = new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('Kein Zustand nach der Korrektur')), 3000)
      ws.on('message', (d) => {
        const n = JSON.parse(d.toString())
        if (n.kanal === 'zustand') { clearTimeout(t); res(n) }
      })
    })
    const r = await korrigiere({ key: 'mueller2021', aenderungen: { relevanz: 'hoch' } })
    assert.equal(r.status, 200)
    const n = await naechste
    assert.ok(n.projekt, 'der gesendete Zustand traegt den Projektstand')
  } finally {
    try { ws.terminate() } catch {}
  }
})

// ---------------------------------------------------------------- Fehler des Moduls

test('Modulfehler -> 400 mit exakt der Meldung des Moduls (nichts angehaengt, nichts gekuerzt)', async () => {
  // Erwartung nicht abschreiben, sondern beim Modul selbst holen: So faellt dieser Test auf, sobald
  // die Route die Meldung auch nur um ein Wort veraendert — und bleibt gruen, wenn das Modul seinen
  // Wortlaut fuer den Menschen verbessert.
  for (const eingabe of [
    { key: 'gibtsnicht', aenderungen: { autor: 'X' } },
    { key: 'mueller2021', aenderungen: { status: 'CITABLE' } }, // CITABLE ohne Grund
    { key: 'dweck2017', aenderungen: { geprueft_von: 'quellenpruefer' } },
  ]) {
    let erwartet = null
    try {
      await korrigiereQuelle(eingabe)
    } catch (e) {
      erwartet = e.message
    }
    assert.ok(erwartet, `diese Eingabe muss im Modul scheitern: ${JSON.stringify(eingabe)}`)
    fs.writeFileSync(P.register, REGISTER, 'utf8') // Ausgangszustand fuer den Routenaufruf

    const r = await korrigiere(eingabe)
    assert.equal(r.status, 400)
    const j = await r.json()
    assert.equal(j.fehler, erwartet)
    assert.equal(registerText(), REGISTER, 'ein abgelehnter Versuch schreibt nichts')
  }
})
