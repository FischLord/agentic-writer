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

const { Engine, OHNE_ZUORDNUNG } = await import('./engine.mjs')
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
/** Eine Assistant-Message mit einem Werkzeugaufruf und optional Token-Verbrauch — fuer die
 * Waechter-Tests (Token-Deckel / Wiederholungs-Erkennung), die uebersetze() genauso durchlaufen wie
 * echte SDK-Messages. */
const toolMsg = (name, input, usage = null) => ({
  type: 'assistant',
  message: { role: 'assistant', content: [{ type: 'tool_use', name, input }], usage },
})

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

// ---------------------------------------------------------------- Regressionstests zu den Findings

test('Finding 1: Abbrechen waehrend der Nachbearbeitung gewinnt (kein faelschliches FERTIG)', async () => {
  // Der Pruefer haengt in der ASYNCHRONEN Nachbearbeitung; wuerde OHNE Abbruch (Rueckgabe null) auf
  // FERTIG fuehren. Ein paralleles abbrechen() muss EINDEUTIG gewinnen und die Nachbearbeitung darf
  // den Lauf danach nicht mehr auf FERTIG kippen (zweites lauf_ende).
  let loesePruefer
  const prueferWartet = new Promise((res) => { loesePruefer = res })
  const engine = new Engine(fakeQuery(() => [initMsg('sess-nb'), textMsg('t'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await engine.starte(run, 'los', async () => { await prueferWartet; return null })
  await warteAuf(() => ev.some((e) => e.art === 'ende')) // Turn-Schleife durch, Pruefer haengt
  await engine.abbrechen(run.id)
  loesePruefer() // Nachbearbeitung laeuft jetzt weiter -> darf nichts mehr kippen
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  await new Promise((r) => setTimeout(r, 30)) // etwaige Nachzuegler-Microtasks abwarten
  const enden = ev.filter((e) => e.art === 'lauf_ende')
  assert.equal(enden.length, 1) // genau EIN Lauf-Ende
  assert.equal(enden[0].zustand, 'ABGEBROCHEN')
  assert.equal((await runs.findRun(run.id)).zustand, 'ABGEBROCHEN')
  assert.equal(engine.istBeschaeftigt(), false)
})

test('Finding 3: wirft der Pruefer in der Nachbearbeitung, wird der Motor frei und der Lauf FEHLER', async () => {
  const engine = new Engine(fakeQuery(() => [initMsg('sess-w'), textMsg('t'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await engine.starte(run, 'los', async () => { throw new Error('Pruefer kaputt') })
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal((await runs.findRun(run.id)).zustand, 'FEHLER')
  assert.equal(engine.istBeschaeftigt(), false) // Motor NICHT dauerhaft busy
  assert.ok(ev.some((e) => e.art === 'fehler'))
})

test('Finding 2: kapitelPruefer beendet nach TOR-3-Freigabe NICHT still, wenn Kapitel/Reviews fehlen', async () => {
  const { torPrueferFuer } = await import('./tor-pruefer.mjs')
  // TOR 3 freigegeben, aber Kapitel 99 hat weder Datei noch Pruefberichte (REPO ist der leere Tempordner).
  const run = { art: 'kapitel', kapitel: 99, freigegebeneTore: [3] }
  const pruefer = torPrueferFuer(run)
  const ergebnis = await pruefer(run)
  assert.notEqual(ergebnis, null) // frueher: null -> Motor haette FERTIG gemeldet (TOR 4 uebersprungen)
  assert.equal(ergebnis.fortsetzen, true)
})

test('Finding 2: fortsetzen-Signal beendet den Lauf NICHT als FERTIG (begrenzt, dann FEHLER)', async () => {
  const engine = new Engine(fakeQuery(() => [initMsg('sess-f'), textMsg('x'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'K', kapitel: 7 })
  let turns = 0
  // Pruefer, der den Schritt IMMER als unfertig meldet -> Motor setzt begrenzt fort statt FERTIG.
  await engine.starte(run, '/kapitel 7', async () => { turns++; return { fortsetzen: true } })
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'), 5000)
  const ende = ev.find((e) => e.art === 'lauf_ende')
  assert.notEqual(ende.zustand, 'FERTIG') // niemals still als Erfolg
  assert.equal(ende.zustand, 'FEHLER') // nach dem Deckel ehrlich FEHLER
  assert.ok(turns > 1, 'der Lauf wurde mehrfach fortgesetzt statt sofort beendet')
  assert.equal((await runs.findRun(run.id)).zustand, 'FEHLER')
  assert.equal(engine.istBeschaeftigt(), false)
})

test('Finding 5: Doppelklick am Tor startet nur EINEN Turn', async () => {
  const engine = new Engine(fakeQuery(() => [initMsg('sess-dk'), textMsg('x'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'K', kapitel: 1 })
  await runs.haltAnTor(run.id, { tor: 3, frage: 'f' })
  engine.torPruefer.set(run.id, async () => null) // nach dem Turn sauber beenden
  // Zwei quasi-gleichzeitige Freigaben — nur eine darf einen Turn ausloesen.
  const res = await Promise.allSettled([
    engine.torEntscheidung(run.id, { freigegeben: true, kommentar: '' }),
    engine.torEntscheidung(run.id, { freigegeben: true, kommentar: '' }),
  ])
  assert.equal(res.filter((r) => r.status === 'rejected').length, 1) // genau eine wird abgeriegelt
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal(ev.filter((e) => e.art === 'init').length, 1) // nur EIN Turn -> ein init
  assert.equal(ev.filter((e) => e.art === 'lauf_ende').length, 1) // und ein Lauf-Ende
})

test('Finding 5: zwei gleichzeitige nachricht() starten nur EINEN Turn', async () => {
  const engine = new Engine(fakeQuery(() => [initMsg('sess-nm'), textMsg('x'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await runs.haltAnTor(run.id, { tor: 'sichtung', frage: 'f' })
  engine.torPruefer.set(run.id, async () => null)
  const res = await Promise.allSettled([
    engine.nachricht(run.id, 'a'),
    engine.nachricht(run.id, 'b'),
  ])
  assert.equal(res.filter((r) => r.status === 'rejected').length, 1)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal(ev.filter((e) => e.art === 'init').length, 1)
})

test('Finding: abbrechen() im await-Fenster von torEntscheidung gewinnt (kein neuer Turn, bleibt ABGEBROCHEN)', async () => {
  // torEntscheidung() reserviert synchron und awaitet dann runs.findRun(). Genau in dieses Fenster
  // faellt hier abbrechen(): es setzt aktiv=null und persistiert ABGEBROCHEN. OHNE Fix wuerde
  // torEntscheidung fortfahren, updateRun(LAEUFT) den Abbruch ueberschreiben und _laufeTurn() eine
  // echte query() starten -> der Abbruch waere verloren. Der Fix steigt nach dem await sauber aus.
  let queries = 0
  const engine = new Engine(function () {
    queries++
    return (async function* () {
      yield initMsg('sess-abbr')
      yield textMsg('x')
      yield resultMsg(false)
    })()
  })
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'K', kapitel: 1 })
  await runs.haltAnTor(run.id, { tor: 3, frage: 'f' })
  engine.torPruefer.set(run.id, async () => null)
  // torEntscheidung startet und parkt am ersten await (findRun); abbrechen() faellt in dieses Fenster.
  const p = engine.torEntscheidung(run.id, { freigegeben: true, kommentar: '' })
  await engine.abbrechen(run.id)
  await p
  await new Promise((r) => setTimeout(r, 50)) // etwaige faelschliche Turn-Anstoesse abwarten
  assert.equal(queries, 0) // KEIN neuer Turn -> keine query() gestartet
  assert.equal((await runs.findRun(run.id)).zustand, 'ABGEBROCHEN') // Abbruch nicht ueberschrieben
  assert.equal(engine.istBeschaeftigt(), false)
  const enden = ev.filter((e) => e.art === 'lauf_ende')
  assert.equal(enden.length, 1) // genau EIN Lauf-Ende ...
  assert.equal(enden[0].zustand, 'ABGEBROCHEN') // ... und zwar ABGEBROCHEN
})

// ---------------------------------------------------------------- B-1: Waechter gegen Oszillation INNERHALB eines Turns

test('Waechter: Token-Deckel bricht eine Schleife INNERHALB eines Turns ab (FEHLER, nicht FERTIG)', async () => {
  // Der Fake-Turn wuerde OHNE Waechter regulaer mit resultMsg(false) -> FERTIG enden. Der kumulierte
  // Verbrauch (2x 3 Mio.) reisst den 4-Mio.-Deckel VOR dem dritten Tool-Aufruf/result -> die Schleife
  // wird per break verlassen, der Fake-Generator liefert die restlichen Messages nie.
  const engine = new Engine(
    fakeQuery(() => [
      initMsg('sess-budget'),
      toolMsg('Read', { file_path: 'quelle.pdf' }, { output_tokens: 3_000_000 }),
      toolMsg('Read', { file_path: 'quelle.pdf' }, { output_tokens: 3_000_000 }),
      resultMsg(false),
    ]),
  )
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  const ende = ev.find((e) => e.art === 'lauf_ende')
  assert.equal(ende.zustand, 'FEHLER')
  assert.ok(ev.some((e) => e.art === 'fehler' && /Token-Budget/.test(e.text)))
  assert.equal(ev.some((e) => e.art === 'ende'), false) // result-Message wurde nie erreicht
  assert.equal((await runs.findRun(run.id)).zustand, 'FEHLER')
  assert.equal(engine.istBeschaeftigt(), false)
  // Regressionstest zu Befund 3 (Frontend-Review): die Oberflaeche zeigt "anzeige"/"fehlerAnzeige",
  // niemals das technische "text"/"fehler"-Feld, das die interne Bug-ID "siehe B-1" traegt.
  const fehlerEv = ev.find((e) => e.art === 'fehler')
  assert.ok(fehlerEv.anzeige, 'jedes fehler-Ereignis muss eine Klartext-Anzeige mitliefern')
  assert.ok(!/B-1|Token-Budget|Oszillationsschleife/.test(fehlerEv.anzeige), 'anzeige darf keinen internen Jargon/keine Bug-ID enthalten')
  const persistiert = await runs.findRun(run.id)
  assert.ok(persistiert.fehlerAnzeige, 'der persistierte Lauf muss fehlerAnzeige tragen')
  assert.ok(!/B-1|Token-Budget|Oszillationsschleife/.test(persistiert.fehlerAnzeige))
})

test('Waechter: Wiederholungs-Erkennung bricht eine Oszillationsschleife ab (FEHLER, nicht FERTIG)', async () => {
  // Nachbildung von B-1 aus TESTLAUF-BEFUNDE.md: derselbe Edit auf claim-register.csv wiederholt sich.
  const editAufRegister = () => toolMsg('Edit', { file_path: 'projekt/research/claim-register.csv' })
  const engine = new Engine(
    fakeQuery(() => [initMsg('sess-loop'), ...Array.from({ length: 6 }, editAufRegister), resultMsg(false)]),
  )
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'K2', kapitel: 2 })
  await engine.starte(run, '/kapitel 2', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  const ende = ev.find((e) => e.art === 'lauf_ende')
  assert.equal(ende.zustand, 'FEHLER')
  assert.ok(ev.some((e) => e.art === 'fehler' && /claim-register\.csv/.test(e.text)))
  assert.equal(ev.some((e) => e.art === 'ende'), false) // result-Message wurde nie erreicht
  assert.equal((await runs.findRun(run.id)).zustand, 'FEHLER')
  assert.equal(engine.istBeschaeftigt(), false)
  // Regressionstest zu Befund 3: dieselbe Klartext-Pflicht wie beim Token-Deckel-Waechter.
  const fehlerEv = ev.find((e) => e.art === 'fehler')
  assert.ok(fehlerEv.anzeige)
  assert.ok(!/Werkzeugaufrufen|claim-register/.test(fehlerEv.anzeige), 'anzeige darf keinen internen Jargon oder Dateipfad enthalten')
})

// Regressionstest zu Befund 3 (Frontend-Review): eine unerwartete Exception (z.B. ein Netzwerk-
// fehler des SDK) landete zuvor unuebersetzt ("String(e?.message || e)") in der Oberflaeche. Die
// rohe Meldung darf weiterhin im technischen "text"/"fehler"-Feld stehen (Server-Logs/Debugging),
// aber niemals in "anzeige"/"fehlerAnzeige".
test('Katch-all-Fehler (unerwartete Exception): anzeige zeigt Klartext, nie die rohe Exception-Message', async () => {
  const technischeMeldung = 'ECONNRESET: socket hang up at TLSSocket.onerror (node:internal/tls)'
  const engine = new Engine(() => {
    return (async function* () {
      yield initMsg('sess-exception')
      throw new Error(technischeMeldung)
    })()
  })
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  const fehlerEv = ev.find((e) => e.art === 'fehler')
  assert.ok(fehlerEv)
  assert.match(fehlerEv.text, /ECONNRESET/, 'die rohe Diagnose bleibt im technischen Feld erhalten')
  assert.ok(!fehlerEv.anzeige.includes('ECONNRESET'), 'die Klartext-Anzeige darf die rohe Exception-Message nicht enthalten')
  const persistiert = await runs.findRun(run.id)
  assert.equal(persistiert.zustand, 'FEHLER')
  assert.match(persistiert.fehler, /ECONNRESET/)
  assert.ok(!persistiert.fehlerAnzeige.includes('ECONNRESET'))
})

test('Waechter: normale Arbeit (verschiedene Dateien, moderater Verbrauch) loest NICHTS aus', async () => {
  const engine = new Engine(
    fakeQuery(() => [
      initMsg('sess-normal'),
      toolMsg('Edit', { file_path: 'projekt/chapters/02-grundlagen.md' }, { output_tokens: 5_000 }),
      toolMsg('Write', { file_path: 'projekt/reviews/kapitel-02-stil.md' }, { output_tokens: 5_000 }),
      toolMsg('Edit', { file_path: 'projekt/research/claim-register.csv' }, { output_tokens: 5_000 }),
      textMsg('fertig'),
      resultMsg(false),
    ]),
  )
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'K2', kapitel: 2 })
  await engine.starte(run, '/kapitel 2', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  const ende = ev.find((e) => e.art === 'lauf_ende')
  assert.equal(ende.zustand, 'FERTIG')
  assert.equal(ev.some((e) => e.art === 'fehler'), false)
})

test('Waechter: 16 parallele Task-Aufrufe an denselben Subagenten-Typ mit verschiedenem Ziel loesen NICHTS aus', async () => {
  // Genau das dokumentierte /scan-quellen-Muster (SKILL.md: "mehrere Aufrufe in einer Nachricht =
  // parallele Ausfuehrung"). Vor der Content-Signatur brach das beim 6. Aufruf faelschlich ab.
  const scan = (i) => toolMsg('Task', { subagent_type: 'quellen-scanner', description: `Scanne quelle-${i}.pdf` })
  const engine = new Engine(
    fakeQuery(() => [initMsg('sess-fanout'), ...Array.from({ length: 16 }, (_, i) => scan(i)), resultMsg(false)]),
  )
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'scan-quellen', titel: 'Quellen sichten' })
  await engine.starte(run, '/scan-quellen', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  const ende = ev.find((e) => e.art === 'lauf_ende')
  assert.equal(ende.zustand, 'FERTIG')
  assert.equal(ev.some((e) => e.art === 'fehler'), false)
  assert.equal(ev.filter((e) => e.art === 'werkzeug').length, 16) // alle 16 kamen durch, keiner abgebrochen
})

test('Waechter: 24 sequentielle, inhaltlich verschiedene Edits derselben Datei loesen NICHTS aus', async () => {
  // Genau das dokumentierte /kapitel-Muster: eine Claim-Zeile nach der anderen in dieselbe Datei
  // (claim-register.csv — ironischerweise dieselbe Datei wie die echte B-1-Oszillation). Vor der
  // Content-Signatur brach das beim 6. Eintrag faelschlich ab.
  const claimEintrag = (i) =>
    toolMsg('Edit', {
      file_path: 'projekt/research/claim-register.csv',
      old_string: `Ende der Tabelle Zeile ${i}`,
      new_string: `K02-C${i},2,"Claim Nr. ${i}",quelle${i},direkt,"S. ${i}","Zitat ${i}",BELEGT`,
    })
  const engine = new Engine(
    fakeQuery(() => [initMsg('sess-claims'), ...Array.from({ length: 24 }, (_, i) => claimEintrag(i)), resultMsg(false)]),
  )
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'K2', kapitel: 2 })
  await engine.starte(run, '/kapitel 2', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  const ende = ev.find((e) => e.art === 'lauf_ende')
  assert.equal(ende.zustand, 'FERTIG')
  assert.equal(ev.some((e) => e.art === 'fehler'), false)
  assert.equal(ev.filter((e) => e.art === 'werkzeug').length, 24)
})

// ---------------------------------------------------------------- Q-5: Token-Waechter je Subagent, ohne Cache-Reads

/** Eine usage-Message EINES Subagenten: parent_tool_use_id (der Task-tool_use, der ihn startete)
 * trennt parallele Subagenten voneinander; usage traegt die Token dieses Schritts. */
const subUsageMsg = (parentToolUseId, usage) => ({
  type: 'assistant',
  parent_tool_use_id: parentToolUseId,
  message: { role: 'assistant', content: [], usage },
})

test('Q-5: paralleler Fanout mit Millionen Cache-Read-Token loest den Waechter NICHT aus', async () => {
  // Reproduktion des Fehlalarms: 10 Subagenten (quellen-scanner) lesen grosse Sidecars, jeder liest
  // seinen Kontext bei jedem Schritt neu aus dem Cache -> cache_read summiert sich in die Millionen,
  // obwohl es billig ist und KEINE Oszillation vorliegt. Reale Arbeit je Subagent bleibt winzig.
  const msgs = [initMsg('sess-fanout-token')]
  for (let i = 0; i < 10; i++) {
    for (let step = 0; step < 5; step++) {
      // input_tokens/output klein (reale Arbeit), cache_read riesig (billiger Re-Read grosser Sidecars).
      msgs.push(subUsageMsg(`toolu_scan_${i}`, { input_tokens: 2_000, cache_read_input_tokens: 900_000, output_tokens: 3_000 }))
    }
  }
  msgs.push(resultMsg(false))
  const engine = new Engine(fakeQuery(() => msgs))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'scan-quellen', titel: 'Quellen sichten' })
  await engine.starte(run, '/scan-quellen', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  const ende = ev.find((e) => e.art === 'lauf_ende')
  // Kumulierter cache_read = 10*5*900k = 45 Mio. -> haette den 4-Mio.-Deckel global 11x gerissen.
  assert.equal(ende.zustand, 'FERTIG')
  assert.equal(ev.some((e) => e.art === 'fehler'), false)
})

test('Q-5: Budget je Subagent — zwei Subagenten je knapp unter dem Deckel loesen NICHTS aus', async () => {
  // Beide Subagenten leisten je 3 Mio. REALE Token (uncached). Global summiert waeren das 6 Mio. und
  // der 4-Mio.-Deckel risse faelschlich. Je Subagent gebudgetet bleibt jeder unter 4 Mio. -> kein Alarm.
  const msgs = [
    initMsg('sess-zwei-sub'),
    subUsageMsg('toolu_a', { input_tokens: 3_000_000, output_tokens: 0 }),
    subUsageMsg('toolu_b', { input_tokens: 3_000_000, output_tokens: 0 }),
    resultMsg(false),
  ]
  const engine = new Engine(fakeQuery(() => msgs))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'scan-quellen', titel: 'Quellen sichten' })
  await engine.starte(run, '/scan-quellen', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal(ev.find((e) => e.art === 'lauf_ende').zustand, 'FERTIG')
  assert.equal(ev.some((e) => e.art === 'fehler'), false)
})

test('Q-5: echte Einzelagenten-Oszillation (reale Token, EIN Subagent) loest den Waechter weiter aus', async () => {
  // Gegenprobe: EIN Subagent verbraucht real (uncached input) unbegrenzt Token — genau das Muster,
  // das der Deckel fangen soll. Cache-Reads sind hier NICHT im Spiel; die 2x3 Mio. sind echte Arbeit
  // desselben Subagenten -> derselbe Budget-Schluessel -> 6 Mio. > 4 Mio. -> Abbruch.
  const msgs = [
    initMsg('sess-runaway'),
    subUsageMsg('toolu_loop', { input_tokens: 3_000_000, output_tokens: 0 }),
    subUsageMsg('toolu_loop', { input_tokens: 3_000_000, output_tokens: 0 }),
    resultMsg(false),
  ]
  const engine = new Engine(fakeQuery(() => msgs))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'K', kapitel: 3 })
  await engine.starte(run, '/kapitel 3', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  const ende = ev.find((e) => e.art === 'lauf_ende')
  assert.equal(ende.zustand, 'FEHLER')
  assert.ok(ev.some((e) => e.art === 'fehler' && /Token-Budget/.test(e.text)))
  assert.equal(ev.some((e) => e.art === 'ende'), false) // Abbruch VOR dem result
})

test('Q-5: cache_read allein sprengt den Deckel nicht, auch am Haupt-Turn (nur reale Arbeit zaehlt)', async () => {
  // Selbst am Haupt-Turn (ohne parent_tool_use_id) duerfen reine Cache-Reads den Waechter nicht reissen.
  const msgs = [
    initMsg('sess-haupt-cache'),
    toolMsg('Read', { file_path: 'grosse-quelle.pdf' }, { input_tokens: 1_000, cache_read_input_tokens: 5_000_000, output_tokens: 500 }),
    textMsg('fertig'),
    resultMsg(false),
  ]
  const engine = new Engine(fakeQuery(() => msgs))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal(ev.find((e) => e.art === 'lauf_ende').zustand, 'FERTIG')
  assert.equal(ev.some((e) => e.art === 'fehler'), false)
})

// ---------------------------------------------------------------- Release-Review: Race/Zombie-Funde

test('abbrechen() auf einen bereits FERTIG beendeten Lauf ueberschreibt den Zustand NICHT und erzeugt kein zweites lauf_ende', async () => {
  const engine = new Engine(fakeQuery(() => [initMsg(), textMsg('fertig'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal((await runs.findRun(run.id)).zustand, 'FERTIG')

  await engine.abbrechen(run.id) // verspaeteter/doppelter Abbrechen-Request auf einen laengst fertigen Lauf
  await new Promise((r) => setTimeout(r, 30))
  assert.equal((await runs.findRun(run.id)).zustand, 'FERTIG') // NICHT auf ABGEBROCHEN ueberschrieben
  assert.equal(ev.filter((e) => e.art === 'lauf_ende').length, 1) // weiterhin genau EIN lauf_ende
})

test('torEntscheidung() auf einen bereits FERTIG beendeten Lauf startet KEINEN neuen Turn (wirft stattdessen)', async () => {
  let queries = 0
  const engine = new Engine(function () {
    queries++
    return (async function* () {
      yield initMsg()
      yield textMsg('fertig')
      yield resultMsg(false)
    })()
  })
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal(queries, 1)

  await assert.rejects(() => engine.torEntscheidung(run.id, { freigegeben: true, kommentar: '' }))
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(queries, 1) // kein zweiter, echter SDK-Turn fuer einen laengst beendeten Lauf
  assert.equal((await runs.findRun(run.id)).zustand, 'FERTIG')
  assert.equal(engine.istBeschaeftigt(), false)
})

test('nachricht() auf einen bereits FEHLER beendeten Lauf startet KEINEN neuen Turn (wirft stattdessen)', async () => {
  let queries = 0
  const engine = new Engine(function () {
    queries++
    return (async function* () {
      yield initMsg()
      yield resultMsg(true)
    })()
  })
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal((await runs.findRun(run.id)).zustand, 'FEHLER')
  assert.equal(queries, 1)

  await assert.rejects(() => engine.nachricht(run.id, 'weiter bitte'))
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(queries, 1)
  assert.equal((await runs.findRun(run.id)).zustand, 'FEHLER')
})

test('fortsetzungen-Map leakt nicht, wenn ein fortgesetzter Turn mit einer echten Exception endet', async () => {
  // Turn 1 meldet {fortsetzen:true} -> fortsetzungen.set(run.id, 1). Turn 2 wirft eine echte Exception
  // (kein Waechter-Fall) -> muss die Map trotzdem leeren, nicht nur bei Waechter-/Nachbearbeitungs-Enden.
  let turn = 0
  const engine = new Engine(function () {
    turn++
    if (turn === 1) return (async function* () { yield initMsg(); yield textMsg('x'); yield resultMsg(false) })()
    return (async function* () { yield initMsg(); throw new Error('SDK-Netzwerkfehler') })()
  })
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'K', kapitel: 9 })
  await engine.starte(run, '/kapitel 9', async () => (turn === 1 ? { fortsetzen: true } : null))
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal((await runs.findRun(run.id)).zustand, 'FEHLER')
  assert.equal(engine.fortsetzungen.has(run.id), false)
})

test('Finding 7 (Reconnect): Ereignisse tragen monoton steigende seq; verlaufFuer liefert eine Kopie', async () => {
  const engine = new Engine(fakeQuery(() => [initMsg('sess-seq'), textMsg('a'), textMsg('b'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test', titel: 'x' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  const verlauf = engine.verlaufFuer(run.id)
  assert.ok(verlauf.length >= 3)
  verlauf.forEach((e, i) => assert.equal(e.seq, i + 1)) // pro Lauf ab 1, luecklos, monoton
  const live = ev.find((e) => e.art === 'lauf_ende')
  assert.equal(typeof live.seq, 'number') // dasselbe Objekt wurde live gebroadcastet -> traegt seq
  // KOPIE: eine Mutation der Rueckgabe darf den internen Puffer nicht veraendern.
  const vorher = engine.verlaufFuer(run.id).length
  verlauf.push({ art: 'fremd' })
  assert.equal(engine.verlaufFuer(run.id).length, vorher)
})

test('abgeschlossener Lauf vermerkt Tokens/Kosten (ueber alle Turns aufsummiert) in der Historie', async () => {
  // Zwei Turns (Tor-Pause dazwischen): Token-Deltas und total_cost_usd muessen ueber BEIDE aufsummiert
  // werden, nicht nur den letzten Turn widerspiegeln.
  let turn = 0
  const engine = new Engine(function () {
    const istErsterTurn = turn++ === 0
    const msgs = istErsterTurn
      ? [initMsg(), toolMsg('Read', { file_path: 'a' }, { input_tokens: 100, output_tokens: 50 }), resultMsg(false)]
      : [toolMsg('Read', { file_path: 'b' }, { input_tokens: 30, output_tokens: 20 }), resultMsg(false)]
    return (async function* () { for (const m of msgs) yield m })()
  })
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test-historie', titel: 'Token-Test' })
  // Erster Turn haelt an einem Fake-Tor an, zweiter Turn (per Freigabe) laeuft bis zum echten Ende.
  await engine.starte(run, 'los', async (frisch) => (frisch.freigegebeneTore.includes(1) ? null : { tor: 1, frage: 'x' }))
  await warteAuf(() => ev.some((e) => e.art === 'tor'))
  await runs.markiereTorFrei(run.id, 1)
  await engine.torEntscheidung(run.id, { freigegeben: true, kommentar: '' })
  await warteAuf(() => ev.filter((e) => e.art === 'lauf_ende').length === 1)

  const { leseHistorie } = await import('./token-historie.mjs')
  let eintrag = null
  for (let i = 0; i < 100 && !eintrag; i++) {
    eintrag = (await leseHistorie()).find((e) => e.runId === run.id)
    if (!eintrag) await new Promise((r) => setTimeout(r, 10))
  }
  assert.ok(eintrag, 'Eintrag muss in der Historie erscheinen (Schreiben ist asynchron nach lauf_ende)')
  assert.equal(eintrag.art, 'test-historie')
  assert.equal(eintrag.titel, 'Token-Test')
  assert.equal(eintrag.inputTokens, 130) // 100 + 30
  assert.equal(eintrag.outputTokens, 70) // 50 + 20
  assert.ok(Math.abs(eintrag.kostenUsd - 0.02) < 1e-9) // 0.01 + 0.01 (resultMsg-Default)
  assert.equal(engine.tokenSummen.has(run.id), false, 'Akkumulator muss nach lauf_ende geleert werden')
})

/** Holt den Historien-Eintrag eines Laufs (das Schreiben passiert asynchron nach lauf_ende). */
async function warteAufHistorie(runId) {
  const { leseHistorie } = await import('./token-historie.mjs')
  for (let i = 0; i < 100; i++) {
    const eintrag = (await leseHistorie()).find((e) => e.runId === runId)
    if (eintrag) return eintrag
    await new Promise((r) => setTimeout(r, 10))
  }
  return null
}

/** Ein Lauf ueber zwei Turns mit Tor-Pause dazwischen; jeder Turn liefert seine eigenen Messages. */
async function laufMitZweiTurns(engineFactory, titel) {
  const engine = engineFactory()
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test-modelle', titel })
  await engine.starte(run, 'los', async (frisch) => (frisch.freigegebeneTore.includes(1) ? null : { tor: 1, frage: 'x' }))
  await warteAuf(() => ev.some((e) => e.art === 'tor'))
  await runs.markiereTorFrei(run.id, 1)
  await engine.torEntscheidung(run.id, { freigegeben: true, kommentar: '' })
  await warteAuf(() => ev.filter((e) => e.art === 'lauf_ende').length === 1)
  return { engine, run }
}

test('modelUsage aus zwei Turns desselben Laufs wird je Modell ADDIERT, nicht ueberschrieben', async () => {
  // Die gefaehrlichste Stelle der Aufschluesselung: ein Lauf umfasst mehrere Turns (Tor-Pause hier),
  // und jedes result bringt die Zahlen NUR seines Turns. Ein Object.assign statt einer Addition
  // waere unauffaellig — der Eintrag saehe plausibel aus, zeigte aber nur den letzten Turn.
  const { engine, run } = await laufMitZweiTurns(
    () => {
      let turn = 0
      return new Engine(function () {
        const msgs =
          turn++ === 0
            ? [
                initMsg(),
                toolMsg('Read', { file_path: 'a' }, { input_tokens: 100, output_tokens: 50 }),
                {
                  type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.01,
                  modelUsage: {
                    'claude-opus-4-8': { inputTokens: 100, outputTokens: 50, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 0.01 },
                  },
                },
              ]
            : [
                // Zweiter Turn: dasselbe Modell nochmal (muss addiert werden) PLUS ein zweites,
                // bisher unbekanntes Modell (muss hinzukommen).
                toolMsg('Read', { file_path: 'b' }, { input_tokens: 30, cache_read_input_tokens: 60, cache_creation_input_tokens: 10, output_tokens: 20 }),
                {
                  type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.025,
                  modelUsage: {
                    'claude-opus-4-8': { inputTokens: 30, outputTokens: 15, cacheReadInputTokens: 60, cacheCreationInputTokens: 10, costUSD: 0.02 },
                    'claude-haiku-4-5': { inputTokens: 0, outputTokens: 5, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 0.005 },
                  },
                },
              ]
        return (async function* () { for (const m of msgs) yield m })()
      })
    },
    'Modelle-Test',
  )

  const eintrag = await warteAufHistorie(run.id)
  assert.ok(eintrag, 'Eintrag muss in der Historie erscheinen')
  assert.ok(eintrag.modelle, 'Aufschluesselung muss im Eintrag stehen')

  // Addition ueber beide Turns — bei Ueberschreiben stuende hier 100/15/0.02 (nur Turn 2).
  // inputTokens je Modell schliesst Cache-Token ein: Turn 2 sind 30 + 60 + 10 = 100.
  assert.deepEqual(eintrag.modelle['claude-opus-4-8'], { inputTokens: 200, outputTokens: 65, kostenUsd: 0.03 })
  assert.deepEqual(eintrag.modelle['claude-haiku-4-5'], { inputTokens: 0, outputTokens: 5, kostenUsd: 0.005 })

  // Die Aufschluesselung muss die Gesamtsumme des Laufs genau ausschoepfen — sonst widerspraechen
  // sich Kopfzeile und Detailansicht.
  const werte = Object.values(eintrag.modelle)
  assert.equal(werte.reduce((s, m) => s + m.inputTokens, 0), eintrag.inputTokens)
  assert.equal(werte.reduce((s, m) => s + m.outputTokens, 0), eintrag.outputTokens)
  assert.ok(Math.abs(werte.reduce((s, m) => s + m.kostenUsd, 0) - eintrag.kostenUsd) < 1e-9)
  assert.equal(eintrag.inputTokens, 200) // 100 + (30+60+10)
  assert.equal(eintrag.outputTokens, 70) // 50 + 20
  assert.equal(engine.tokenSummen.has(run.id), false)
})

test('Lauf ohne modelUsage vom SDK: die Tokens stehen unter `ohne Zuordnung` statt aus der Aufschluesselung zu verschwinden', async () => {
  // BEFUND T-1, und zugleich die bewusste Umkehrung der frueheren Erwartung an dieser Stelle:
  // Bisher hiess es hier "ohne modelUsage traegt der Eintrag GAR KEIN modelle-Feld". Das war fuer
  // sich schluessig (nichts erfinden, was das SDK nicht geliefert hat), hat aber genau den Fehler
  // erzeugt, der im echten Lauf sichtbar wurde: Die Kopfzeile summierte 14583k Token, die
  // Modellzeilen darunter nur 4186k. Die Differenz waren abgestuerzte Laeufe, deren Tokens gezaehlt,
  // aber nirgends aufgeschluesselt wurden — der teuerste Teil des Verbrauchs war unsichtbar.
  // Neue Regel: Was sich keinem Modell zuordnen laesst, wird als solches BENANNT, nicht
  // weggelassen. Erfunden wird dabei nichts — die Restgroesse ist eine Subtraktion aus zwei
  // gemessenen Zahlen.
  const engine = new Engine(fakeQuery(() => [initMsg('sess-ohne-modelle'), toolMsg('Read', { file_path: 'a' }, { input_tokens: 10, output_tokens: 5 }), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test-modelle', titel: 'Ohne Aufschluesselung' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))

  const eintrag = await warteAufHistorie(run.id)
  assert.ok(eintrag, 'Eintrag muss trotzdem geschrieben werden')
  assert.equal(eintrag.inputTokens, 10)
  assert.equal(eintrag.outputTokens, 5)
  assert.deepEqual(Object.keys(eintrag.modelle), [OHNE_ZUORDNUNG])
  assert.deepEqual(eintrag.modelle[OHNE_ZUORDNUNG], { inputTokens: 10, outputTokens: 5, kostenUsd: 0.01 })
})

test('teilweise zugeordneter Lauf: die Restgroesse schliesst die Luecke zur Gesamtsumme genau', async () => {
  // Der echte Fall aus BEFUND T-1: Turn 1 endet regulaer und liefert modelUsage, Turn 2 verbrennt
  // weitere Tokens und stuerzt VOR der result-Message ab (hier: der Message-Strom endet einfach).
  // Ohne Restgroesse zaehlten diese Tokens nur in die Gesamtsumme und in keine Modellzeile.
  let turn = 0
  const engine = new Engine(function () {
    const msgs = turn++ === 0
      ? [
          initMsg('sess-rest'),
          toolMsg('Read', { file_path: 'a' }, { input_tokens: 100, output_tokens: 50 }),
          {
            type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.02,
            modelUsage: { 'claude-opus-4-8': { inputTokens: 100, outputTokens: 50, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 0.02 } },
          },
        ]
      : [toolMsg('Read', { file_path: 'b' }, { input_tokens: 30, output_tokens: 20 })] // Absturz vor dem result
    return (async function* () { for (const m of msgs) yield m })()
  })
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test-modelle', titel: 'Rest' })
  await engine.starte(run, 'los', async (frisch) => (frisch.freigegebeneTore.includes(1) ? null : { tor: 1, frage: 'x' }))
  await warteAuf(() => ev.some((e) => e.art === 'tor'))
  await engine.torEntscheidung(run.id, { freigegeben: true, kommentar: '' })
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))

  const eintrag = await warteAufHistorie(run.id)
  assert.equal(eintrag.inputTokens, 130)
  assert.equal(eintrag.outputTokens, 70)
  assert.deepEqual(eintrag.modelle[OHNE_ZUORDNUNG], { inputTokens: 30, outputTokens: 20, kostenUsd: 0 })
  // Die Abnahme des Befundes: die Aufschluesselung geht sichtbar zur Gesamtsumme auf.
  const werte = Object.values(eintrag.modelle)
  assert.equal(werte.reduce((s, m) => s + m.inputTokens, 0), eintrag.inputTokens)
  assert.equal(werte.reduce((s, m) => s + m.outputTokens, 0), eintrag.outputTokens)
})

test('vollstaendig zugeordneter Lauf bekommt KEINE Restzeile', async () => {
  // Gegenprobe: Die Restzeile darf nicht bei jedem gesunden Lauf als raetselhafter Posten auftauchen.
  const engine = new Engine(fakeQuery(() => [
    initMsg('sess-voll'),
    toolMsg('Read', { file_path: 'a' }, { input_tokens: 40, cache_read_input_tokens: 60, output_tokens: 20 }),
    {
      type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.03,
      modelUsage: { 'claude-sonnet-5': { inputTokens: 40, outputTokens: 20, cacheReadInputTokens: 60, cacheCreationInputTokens: 0, costUSD: 0.03 } },
    },
  ]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'test-modelle', titel: 'Vollstaendig' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))

  const eintrag = await warteAufHistorie(run.id)
  assert.deepEqual(Object.keys(eintrag.modelle), ['claude-sonnet-5'])
  assert.equal(OHNE_ZUORDNUNG in eintrag.modelle, false)
})

// ---------------------------------------------------------------- Register-Drift (BEFUND T-2)
//
// Der Agenten-Schreibweg ins quellen-register.csv (roher Write/Edit aus /scan-quellen bzw.
// /pruefe-quellen) kann eine Zeile verlieren, ohne dass irgendetwas Alarm schlaegt. Der Motor
// nimmt darum beim Start einen Schnappschuss und vergleicht ihn nach dem Lauf. Diese Tests
// pruefen die drei Bedingungen, unter denen das ueberhaupt vertretbar ist: es meldet den Verlust,
// es meldet NICHTS im Normalfall, und es laeuft NIE, solange der Lauf noch laeuft.

const REGISTER_DATEI = path.join(tmp, 'projekt', 'research', 'quellen-register.csv')
const REG_KOPF = 'key,autor,jahr,auflage,titel,typ,datei,relevanz,status,geprueft_von,notiz'
const REG_DWECK = 'dweck2017,Dweck,2017,,"Selbstbild, oder: Mindset",monografie,dweck.pdf,hoch,CITABLE,quellenpruefer,einschlaegig'
const REG_JANKER = 'janker2014,Janker,2014,,Praxisratgeber,monografie,janker.pdf,niedrig,VERWORFEN,mensch,"kein Peer-Review, populaerwissenschaftlich, vgl. decisions.md"'

function schreibeRegister(zeilen) {
  fs.mkdirSync(path.dirname(REGISTER_DATEI), { recursive: true })
  fs.writeFileSync(REGISTER_DATEI, [REG_KOPF, ...zeilen].join('\n') + '\n', 'utf8')
}

/** Ein Fake-Lauf, der als Seiteneffekt am Register schreibt — so wie es ein Agent roh tut. */
function fakeQueryMitRegisterEdit(zeilenProTurn, msgsProTurn) {
  let turn = 0
  return function () {
    const t = turn++
    return (async function* () {
      const zeilen = zeilenProTurn(t)
      if (zeilen) schreibeRegister(zeilen)
      for (const m of msgsProTurn(t)) yield m
    })()
  }
}

const driftEreignisse = (ev) => ev.filter((e) => e.pruefung === 'register')

test('Register verliert waehrend des Laufs eine Zeile: der Verlust wird nach dem sauberen Ende laut gemeldet', async () => {
  schreibeRegister([REG_DWECK, REG_JANKER])
  const engine = new Engine(fakeQueryMitRegisterEdit(
    () => [REG_DWECK], // der Agent schreibt die Datei neu und laesst janker2014 weg
    () => [initMsg('sess-drift'), textMsg('fertig'), resultMsg(false)],
  ))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'scan-quellen', titel: 'Quellen einlesen' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))

  const drift = driftEreignisse(ev)
  assert.equal(drift.length, 1, 'genau eine Meldung')
  assert.equal(drift[0].schwere, 'ernst')
  assert.match(drift[0].text, /janker2014/)
  assert.match(drift[0].text, /VERWORFEN/, 'der Vorher-Stand wird zitiert, damit der Mensch entscheiden kann')
  assert.equal(drift[0].befunde[0].art, 'zeile_verschwunden')
  // Vor dem lauf_ende, damit die Meldung noch zum Lauf gehoert und nicht ins Leere faellt.
  assert.ok(ev.indexOf(drift[0]) < ev.findIndex((e) => e.art === 'lauf_ende'))
  // Harte Grenze: der Motor stellt nichts wieder her.
  assert.equal(fs.readFileSync(REGISTER_DATEI, 'utf8').includes('janker2014'), false)
  // Und der Lauf selbst bleibt erfolgreich — die Pruefung ist kein Gate.
  assert.equal((await runs.findRun(run.id)).zustand, 'FERTIG')
})

test('Ein Scan, der nur Quellen HINZUFUEGT, meldet nichts', async () => {
  schreibeRegister([REG_DWECK])
  const engine = new Engine(fakeQueryMitRegisterEdit(
    () => [REG_DWECK, REG_JANKER],
    () => [initMsg('sess-add'), textMsg('fertig'), resultMsg(false)],
  ))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'scan-quellen', titel: 'Quellen einlesen' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.deepEqual(driftEreignisse(ev), [])
})

test('Abgestuerzter Lauf: KEINE Registerpruefung (der Stand ist unfertig, jede Meldung waere geraten)', async () => {
  schreibeRegister([REG_DWECK, REG_JANKER])
  const engine = new Engine(fakeQueryMitRegisterEdit(
    () => [REG_DWECK],
    () => [initMsg('sess-fehler'), resultMsg(true)],
  ))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'scan-quellen', titel: 'Quellen einlesen' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.equal(ev.find((e) => e.art === 'lauf_ende').zustand, 'FEHLER')
  assert.deepEqual(driftEreignisse(ev), [])
})

test('Tor-Pause ist kein Lauf-Ende: waehrend der Lauf noch laeuft, wird nicht geprueft', async () => {
  // Die heikelste Invariante: eine runId ueberspannt mehrere Turns. Wuerde nach dem ERSTEN Turn
  // geprueft, meldete das System einen Zwischenstand (der Agent traegt die Quellen ja erst nach der
  // Freigabe fertig ein) — ein Fehlalarm mitten im laufenden Auftrag.
  schreibeRegister([REG_DWECK, REG_JANKER])
  const engine = new Engine(fakeQueryMitRegisterEdit(
    (t) => (t === 0 ? [REG_DWECK] : null), // Turn 1 verliert die Zeile, Turn 2 aendert nichts mehr
    (t) => (t === 0 ? [initMsg('sess-tor'), textMsg('Vorschlag')] : [textMsg('erledigt'), resultMsg(false)]),
  ))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'pruefe-quellen', titel: 'Quellen pruefen' })
  await engine.starte(run, 'los', async (frisch) => (frisch.freigegebeneTore.includes(1) ? null : { tor: 1, frage: 'Passt das?' }))
  await warteAuf(() => ev.some((e) => e.art === 'tor'))
  assert.deepEqual(driftEreignisse(ev), [], 'am Tor darf noch nichts gemeldet werden')
  assert.equal((await runs.findRun(run.id)).zustand, 'WARTET_AUF_TOR')

  await engine.torEntscheidung(run.id, { freigegeben: true, kommentar: '' })
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  const drift = driftEreignisse(ev)
  assert.equal(drift.length, 1, 'erst am Ende des GANZEN Laufs genau einmal')
  assert.match(drift[0].text, /janker2014/)
})

test('starte() ohne Tor-Pruefer: der Fallback rekonstruiert ihn aus dem Lauf, statt zu stuerzen', async () => {
  // Der dritte Parameter ist optional, und der Fallback ist kein Luxus: Ein Pruefer ist eine
  // Closure im Speicher, ein Lauf ueberdauert einen Serverneustart. Wer `starte()` ohne Pruefer
  // aufruft, bekommt sonst einen Lauf, der an KEINEM menschlichen Tor mehr anhaelt — und das waere
  // eine Verletzung von Grundgesetz 4, nicht bloss ein Komfortverlust. Geprueft wird deshalb nicht
  // nur "stuerzt nicht ab", sondern dass der rekonstruierte Pruefer wirklich TOR 1 stellt.
  const engine = new Engine(fakeQuery(() => [initMsg('sess-fallback'), textMsg('Vorschlag fuer die Frage'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'forschungsfrage', titel: 'Frage' })
  await engine.starte(run, 'los') // KEIN dritter Parameter
  await warteAuf(() => ev.some((e) => e.art === 'tor'))
  assert.equal(ev.find((e) => e.art === 'tor').tor, 1)
  assert.equal((await runs.findRun(run.id)).zustand, 'WARTET_AUF_TOR')
  await engine.abbrechen(run.id)
})

test('Ohne Register (neues Projekt) laeuft alles wie bisher', async () => {
  fs.rmSync(REGISTER_DATEI, { force: true })
  const engine = new Engine(fakeQuery(() => [initMsg('sess-ohne-register'), textMsg('fertig'), resultMsg(false)]))
  const ev = sammle(engine)
  const run = await runs.erstelleRun({ art: 'scan-quellen', titel: 'Quellen einlesen' })
  await engine.starte(run, 'los', async () => null)
  await warteAuf(() => ev.some((e) => e.art === 'lauf_ende'))
  assert.deepEqual(driftEreignisse(ev), [])
  assert.equal(ev.find((e) => e.art === 'lauf_ende').zustand, 'FERTIG')
})
