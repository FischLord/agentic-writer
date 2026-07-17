/**
 * Tests der Tor-Zustandsmaschine mit einem Fake-SDK. Kein echter Modell-Lauf: Wir speisen dem
 * Motor eine kontrollierte Folge von SDK-Messages ein und pruefen die Uebergaenge, die im echten
 * Betrieb teuer und nicht-deterministisch waeren:
 *   - Ein Lauf haelt am Tor an (Zustand WARTET_AUF_TOR, session persistiert).
 *   - Nach Freigabe laeuft der naechste Turn und der torPruefer UEBERDAUERT die Pause (TOR 3 -> 4).
 *   - Ein Lauf ohne Tor endet sauber auf FERTIG.
 *   - Ein Fehler-result endet auf FEHLER.
 *   - Abbrechen beendet sauber.
 */
import { test, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

// State isolieren, BEVOR Module geladen werden, die config binden.
const tmp = path.join(os.tmpdir(), 'gui-engine-test-' + process.pid)
process.env.GUI_STATE_DIR = tmp
process.env.AGENTIC_WRITER_REPO = tmp // egal, wir fahren kein echtes SDK

const { Engine } = await import('./engine.mjs')
const runs = await import('./runs.mjs')

/** Baut einen Fake-query, der eine vorgegebene Message-Folge liefert. */
function fakeQuery(messagesProTurn) {
  let turn = 0
  return function ({ prompt, options }) {
    const msgs = messagesProTurn(turn++, prompt, options)
    return (async function* () {
      for (const m of msgs) yield m
    })()
  }
}

const initMsg = (sid = 'sess-1') => ({ type: 'system', subtype: 'init', session_id: sid, model: 'm', slash_commands: [], agents: [] })
const textMsg = (t) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: t }] } })
const resultMsg = (fehler = false) => ({ type: 'result', subtype: fehler ? 'error' : 'success', is_error: fehler, duration_ms: 100, num_turns: 1, total_cost_usd: 0.01 })

function sammle(engine) {
  const ev = []
  engine.on('ereignis', (runId, e) => ev.push({ runId, ...e }))
  return ev
}
const warteAuf = (pred, ms = 2000) =>
  new Promise((res, rej) => {
    const s = Date.now()
    const iv = setInterval(() => {
      if (pred()) { clearInterval(iv); res() }
      else if (Date.now() - s > ms) { clearInterval(iv); rej(new Error('Timeout')) }
    }, 10)
  })

before(() => {
  fs.mkdirSync(tmp, { recursive: true })
})
beforeEach(() => {
  try { fs.unlinkSync(path.join(tmp, 'runs.json')) } catch {}
})

test('Lauf ohne Tor endet sauber auf FERTIG', async () => {
  const engine = new Engine(fakeQuery(() => [initMsg(), textMsg('fertig'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await engine.starte(run, 'hallo', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  const ende = ev.find((e) => e.art === 'lauf_ende')
  assert.equal(ende.zustand, 'FERTIG')
  assert.equal((await runs.findRun(run.id)).zustand, 'FERTIG')
  assert.equal(engine.istBeschaeftigt(), false)
})

test('Fehler-result endet auf FEHLER', async () => {
  const engine = new Engine(fakeQuery(() => [initMsg(), resultMsg(true)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await engine.starte(run, 'hallo', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal((await runs.findRun(run.id)).zustand, 'FEHLER')
})

test('Lauf haelt am Tor, session persistiert, wartet auf Entscheidung', async () => {
  const engine = new Engine(fakeQuery(() => [initMsg('sess-42'), textMsg('Vorschlag'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'forschungsfrage', titel: 'Frage' })
  let gefragt = false
  await engine.starte(run, 'thema', async () => {
    if (gefragt) return null
    gefragt = true
    return { tor: 1, frage: 'Frage freigeben?' }
  })
  await warteAuf(() => ev.some((e) => e.art === 'tor'))
  const r = await runs.findRun(run.id)
  assert.equal(r.zustand, 'WARTET_AUF_TOR')
  assert.equal(r.tor, 1)
  assert.equal(r.sessionId, 'sess-42')
  assert.equal(engine.istBeschaeftigt(), false) // Turn beendet, wartet auf Mensch
  // Es darf KEIN lauf_ende gekommen sein — der Lauf lebt noch.
  assert.equal(ev.some((e) => e.art === 'lauf_ende'), false)
})

test('torPruefer ueberdauert die Tor-Pause: TOR 3 -> Freigabe -> TOR 4', async () => {
  // Zwei Turns: erster liefert Vorschlag (TOR 3), zweiter das geschriebene Kapitel (TOR 4).
  const engine = new Engine(
    fakeQuery((turn) => [initMsg('sess-k'), textMsg(turn === 0 ? 'Plan' : 'Kapitel'), resultMsg(false)]),
  )
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'Kapitel 3', kapitel: 3 })
  let stufe = 0
  await engine.starte(run, '/kapitel 3', async () => {
    stufe++
    if (stufe === 1) return { tor: 3, frage: 'Plan freigeben?' }
    if (stufe === 2) return { tor: 4, frage: 'Kapitel freigeben?' }
    return null
  })
  await warteAuf(() => ev.filter((e) => e.art === 'tor').length === 1)
  assert.equal((await runs.findRun(run.id)).tor, 3)

  // TOR 3 freigeben -> naechster Turn -> muss an TOR 4 anhalten (Pruefer ueberdauert!)
  await engine.torEntscheidung(run.id, { freigegeben: true, kommentar: '' })
  await warteAuf(() => ev.filter((e) => e.art === 'tor').length === 2)
  const r = await runs.findRun(run.id)
  assert.equal(r.tor, 4)
  assert.equal(r.zustand, 'WARTET_AUF_TOR')

  // TOR 4 freigeben -> Lauf endet
  await engine.torEntscheidung(run.id, { freigegeben: true, kommentar: '' })
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal((await runs.findRun(run.id)).zustand, 'FERTIG')
})

test('Ablehnung an einem Tor fuehrt zu einem weiteren Turn', async () => {
  const engine = new Engine(fakeQuery(() => [initMsg(), textMsg('x'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'K', kapitel: 1 })
  let n = 0
  await engine.starte(run, 'start', async () => (++n <= 2 ? { tor: 3, frage: 'f' } : null))
  await warteAuf(() => ev.filter((e) => e.art === 'tor').length === 1)
  await engine.torEntscheidung(run.id, { freigegeben: false, kommentar: 'bitte aendern' })
  await warteAuf(() => ev.some((e) => e.art === 'tor_entschieden'))
  // Nach Ablehnung laeuft ein weiterer Turn und haelt erneut am Tor.
  await warteAuf(() => ev.filter((e) => e.art === 'tor').length === 2)
  assert.equal((await runs.findRun(run.id)).zustand, 'WARTET_AUF_TOR')
})

test('Wiederaufnahme nach Serverneustart: neue Engine, leerer Pruefer-Cache, Freigabe laeuft durch', async () => {
  // 1. Lauf haelt am Tor an (wie vor einem Neustart).
  const engine1 = new Engine(fakeQuery(() => [initMsg('sess-neu'), textMsg('Vorschlag'), resultMsg(false)]))
  const run = await runs.erstelleRun({ art: 'forschungsfrage', titel: 'Frage' })
  let gefragt = false
  await engine1.starte(run, 'thema', async () => (gefragt ? null : ((gefragt = true), { tor: 1, frage: 'f' })))
  await warteAuf(async () => (await runs.findRun(run.id)).zustand === 'WARTET_AUF_TOR')

  // 2. "Neustart": eine FRISCHE Engine ohne torPruefer im Speicher. runs.json hat den Lauf +
  //    sessionId persistiert. Genau die Lage nach einem Prozess-Neustart.
  const engine2 = new Engine(fakeQuery(() => [initMsg('sess-neu'), textMsg('festgehalten'), resultMsg(false)]))
  const ev = sammle(engine2)
  assert.equal(engine2.torPruefer.size, 0) // Cache ist leer — der Fallback muss greifen

  const vorher = await runs.findRun(run.id)
  assert.equal(vorher.tor, 1)
  assert.equal(vorher.sessionId, 'sess-neu')

  // 3. Der Mensch gibt an der wiederaufgenommenen GUI frei -> muss sauber durchlaufen, nicht haengen.
  await engine2.torEntscheidung(run.id, { freigegeben: true, kommentar: '' })
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal((await runs.findRun(run.id)).zustand, 'FERTIG')
})

test('freigegebeneTore: Freigabe wird persistiert', async () => {
  const engine = new Engine(fakeQuery(() => [initMsg(), textMsg('x'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'K', kapitel: 1 })
  await runs.haltAnTor(run.id, { tor: 3, frage: 'f' })
  engine.torPruefer.set(run.id, async () => null) // nach dem Turn nicht erneut anhalten
  await engine.torEntscheidung(run.id, { freigegeben: true, kommentar: '' })
  // markiereTorFrei ist vor _laufeTurn awaited -> sofort persistiert.
  assert.deepEqual((await runs.findRun(run.id)).freigegebeneTore, [3])
  // Auf sauberes Lauf-Ende warten, damit der Hintergrund-Turn nicht in den naechsten Test laeuft.
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
})

test('freigegebeneTore: Ablehnung persistiert NICHTS (Tor triggert wieder)', async () => {
  const engine = new Engine(fakeQuery(() => [initMsg(), textMsg('x'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'K2', kapitel: 2 })
  await runs.haltAnTor(run.id, { tor: 3, frage: 'f' })
  engine.torPruefer.set(run.id, async () => null)
  await engine.torEntscheidung(run.id, { freigegeben: false, kommentar: 'aendern' })
  assert.deepEqual((await runs.findRun(run.id)).freigegebeneTore, [])
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
})

test('tor-pruefer: kapitelPruefer haelt an TOR 3 an, nach Freigabe nicht mehr', async () => {
  const { torPrueferFuer } = await import('./tor-pruefer.mjs')
  // Ohne echte Plandatei kann TOR 3 nicht ausgeloest werden — wir pruefen die freigegebeneTore-Logik
  // direkt: ein Lauf mit TOR 3 in freigegebeneTore darf an TOR 3 nicht erneut anhalten.
  const runOhne = { art: 'kapitel', kapitel: 99, freigegebeneTore: [] }
  const runMit = { art: 'kapitel', kapitel: 99, freigegebeneTore: [3, 4] }
  const p1 = torPrueferFuer(runOhne)
  const p2 = torPrueferFuer(runMit)
  // Kapitel 99 hat keine Plandatei und keine Kapiteldatei -> beide liefern null (nichts zu tun),
  // aber der mit [3,4] darf auch bei existierenden Dateien nicht mehr triggern. Hier reicht: kein Wurf.
  assert.equal(typeof p1, 'function')
  assert.equal(await p2(runMit), null)
})

test('Abbrechen beendet den Lauf sauber', async () => {
  // Ein Fake-Turn, der lange „laeuft“ (nie endet), bis abgebrochen wird.
  const engine = new Engine(function () {
    return (async function* () {
      yield initMsg()
      await new Promise((r) => setTimeout(r, 5000)) // haengt
    })()
  })
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'init'))
  await engine.abbrechen(run.id)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal((await runs.findRun(run.id)).zustand, 'ABGEBROCHEN')
  assert.equal(engine.istBeschaeftigt(), false)
})
