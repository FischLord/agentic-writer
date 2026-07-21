/**
 * Tests fuer die Sicherheits-Haerte des lokalen Servers. Der Server ist ein LOKALES Werkzeug: nur
 * der eigene Browser darf ihn bedienen und mitlesen. Diese Tests sind Regressionstests zu genau den
 * Loechern, die vorher offen waren — jeder war VOR dem Fix rot:
 *   - Loopback-Bindung (nicht 0.0.0.0)
 *   - CSRF/Origin-Schutz auf zustandsaendernden POSTs + WebSocket-Handshake
 *   - Herkunfts-Zaun auch auf LESENDEN /api/-Routen und /download/* (DNS-Rebinding via Host-Header)
 *   - fail-closed: mutierende Route ohne Origin -> 403 (kein Referer-Fallback)
 *   - keine CORS-Aufweichung (nie Access-Control-Allow-*; OPTIONS-Preflight laeuft ins Leere)
 *   - Warnung bei gesetztem ANTHROPIC_API_KEY (ueberschattet Abo-OAuth, still auf API-Billing)
 *   - Upload-Robustheit (fileSize-Limit -> Fehler statt stumm abgeschnittenem "ok")
 *   - reservierte Kern-Steuerdateien nicht ueberschreibbar (leitfaden-Upload)
 *   - Body-Groessenlimit
 *   - Pfad-Zaeune mit Separator (praefixgleiche Geschwisterordner)
 *   - robustes decodeURIComponent im Download-Pfad
 *
 * State + Repo werden isoliert (Wegwerf-Tempordner), BEVOR die config-bindenden Module laden; die
 * Integrationstests lauschen auf einem Ephemeral-Port (listen(0)) — kein Zugriff auf Betriebssperre
 * oder Betriebsport.
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import http from 'node:http'
import { WebSocket } from 'ws'

const tmp = path.join(os.tmpdir(), 'gui-index-test-' + process.pid)
const repo = path.join(tmp, 'repo')
process.env.GUI_STATE_DIR = path.join(tmp, 'state')
process.env.AGENTIC_WRITER_REPO = repo
process.env.GUI_MAX_UPLOAD = '2000' // 2 KB: der Limit-Pfad ist ohne 100-MB-Datei testbar
// Eigener, isolierter CSL-Stil-Index statt des echten (evtl. auf dieser Maschine geklonten)
// citation-style-language/styles-Ordners -- die Route-Tests sollen unabhaengig vom Host lauffaehig
// und deterministisch sein.
const cslOrdner = path.join(tmp, 'csl-styles')
process.env.CSL_STYLES_REPO = cslOrdner

fs.mkdirSync(path.join(repo, 'projekt'), { recursive: true })
fs.mkdirSync(process.env.GUI_STATE_DIR, { recursive: true })
fs.mkdirSync(cslOrdner, { recursive: true })
fs.writeFileSync(path.join(cslOrdner, 'apa.csl'), '<style><info><title>APA Style 7th edition</title></info></style>', 'utf8')

const config = await import('./config.mjs')
const { istErlaubteHerkunft, erlaubteOrigins, istUnterhalb, istReserviertesZiel, PORT } = config
const { erstelleServer, leseBody, warneBeiApiKey } = await import('./index.mjs')
const { engine } = await import('./engine.mjs')
const runs = await import('./runs.mjs')

// ---------------------------------------------------------------- reine Helfer (Unit)

test('istErlaubteHerkunft: fremder Origin faellt durch (CSRF)', () => {
  assert.equal(
    istErlaubteHerkunft({ origin: 'http://evil.example', host: `127.0.0.1:${PORT}` }, PORT),
    false,
  )
})

test('istErlaubteHerkunft: eigener localhost/127.0.0.1-Origin ist erlaubt', () => {
  assert.equal(istErlaubteHerkunft({ origin: `http://localhost:${PORT}`, host: `localhost:${PORT}` }, PORT), true)
  assert.equal(istErlaubteHerkunft({ origin: `http://127.0.0.1:${PORT}`, host: `127.0.0.1:${PORT}` }, PORT), true)
})

test('istErlaubteHerkunft: fremder Host (DNS-Rebinding) faellt durch, auch ohne Origin', () => {
  assert.equal(istErlaubteHerkunft({ host: 'evil.example:1234' }, PORT), false)
  assert.equal(istErlaubteHerkunft({ origin: undefined, host: undefined }, PORT), false)
})

test('istErlaubteHerkunft: Loopback-Host mit Ephemeral-Port ist erlaubt (Port nicht erzwungen)', () => {
  assert.equal(istErlaubteHerkunft({ host: '127.0.0.1:54321' }, PORT), true)
  assert.equal(istErlaubteHerkunft({ host: '[::1]:9' }, PORT), true)
})

test('istErlaubteHerkunft: verlangeOrigin lehnt fehlenden Origin strikt ab (fail-closed)', () => {
  // Ohne verlangeOrigin genuegt der Loopback-Host (lesende Route).
  assert.equal(istErlaubteHerkunft({ host: `127.0.0.1:${PORT}` }, PORT), true)
  // Mit verlangeOrigin (mutierende Route) ist ein FEHLENDER Origin ein Ablehnungsgrund.
  assert.equal(istErlaubteHerkunft({ host: `127.0.0.1:${PORT}` }, PORT, { verlangeOrigin: true }), false)
  // Mit gueltigem eigenem Origin kommt dieselbe Anfrage durch.
  assert.equal(
    istErlaubteHerkunft({ origin: `http://127.0.0.1:${PORT}`, host: `127.0.0.1:${PORT}` }, PORT, { verlangeOrigin: true }),
    true,
  )
})

test('istErlaubteHerkunft: warneBeiApiKey meldet gesetzten Schluessel', () => {
  const still = console.warn
  console.warn = () => {}
  try {
    assert.equal(warneBeiApiKey({}), false)
    assert.equal(warneBeiApiKey({ ANTHROPIC_API_KEY: 'sk-ant-xxx' }), true)
    assert.equal(warneBeiApiKey({ ANTHROPIC_API_KEY: '' }), false)
  } finally {
    console.warn = still
  }
})

test('erlaubteOrigins enthaelt beide Loopback-Schreibweisen am Port', () => {
  const o = erlaubteOrigins(4173)
  assert.ok(o.includes('http://localhost:4173'))
  assert.ok(o.includes('http://127.0.0.1:4173'))
})

test('istUnterhalb: praefixgleicher Geschwisterordner zaehlt NICHT als innerhalb', () => {
  const base = path.resolve('/srv/web')
  assert.equal(istUnterhalb(path.resolve('/srv/web-fremd/x'), base), false)
  assert.equal(istUnterhalb(base, base), true)
  assert.equal(istUnterhalb(path.resolve('/srv/web/app.js'), base), true)
})

test('istReserviertesZiel: Kern-Steuerdateien sind gesperrt, andere nicht', () => {
  assert.equal(istReserviertesZiel(config.PATHS.status), true)
  assert.equal(istReserviertesZiel(config.PATHS.vorgaben), true)
  assert.equal(istReserviertesZiel(path.join(config.PROJEKT, 'leitfaden.md')), false)
})

// ---------------------------------------------------------------- leseBody-Limit (Unit)

async function* fakeReq(chunks) {
  for (const c of chunks) yield Buffer.from(c)
}

test('leseBody: gueltiger JSON-Body wird geparst', async () => {
  const body = await leseBody(fakeReq(['{"a":1}']))
  assert.deepEqual(body, { a: 1 })
})

test('leseBody: ueberschreitet die Obergrenze -> BODY_ZU_GROSS', async () => {
  await assert.rejects(
    () => leseBody(fakeReq(['x'.repeat(600), 'y'.repeat(600)]), 1000),
    (e) => e.code === 'BODY_ZU_GROSS',
  )
})

// ---------------------------------------------------------------- Integration (Ephemeral-Port)

let server
let basis
let wsBasis
let serverPort

before(async () => {
  ;({ server } = erstelleServer())
  await new Promise((res) => server.listen(0, '127.0.0.1', res))
  const { port, address } = server.address()
  serverPort = port
  basis = `http://127.0.0.1:${port}`
  wsBasis = `ws://127.0.0.1:${port}`
  // Finding 1: an Loopback gebunden, nicht an 0.0.0.0/alle Interfaces.
  assert.equal(address, '127.0.0.1')
})

/**
 * Roh-HTTP-Anfrage ueber node:http — noetig, weil undici/fetch den Host-Header nicht frei setzen
 * laesst. So laesst sich ein FREMDER Host-Header (DNS-Rebinding-Simulation) an den Loopback-Server
 * schicken, obwohl die Verbindung real auf 127.0.0.1 geht.
 */
function rohAnfrage({ method = 'GET', pfad, headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: serverPort, method, path: pfad, headers },
      (res) => {
        let data = ''
        res.on('data', (c) => (data += c))
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }))
      },
    )
    req.on('error', reject)
    req.end()
  })
}

after(async () => {
  if (server) await new Promise((res) => server.close(res))
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
})

const eigenerOrigin = `http://127.0.0.1:${PORT}`

test('POST mit fremdem Origin -> 403 (CSRF geblockt)', async () => {
  const r = await fetch(`${basis}/api/aktion`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://evil.example' },
    body: JSON.stringify({ was: 'preview' }),
  })
  assert.equal(r.status, 403)
})

test('POST mit eigenem Origin kommt durch die Herkunftspruefung (nicht 403/415)', async () => {
  const r = await fetch(`${basis}/api/aktion`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: eigenerOrigin },
    body: JSON.stringify({ was: 'gibtsnicht' }),
  })
  // Unbekannte Aktion -> 400 aus der Fachlogik, aber eben NICHT an Herkunft/Content-Type gescheitert.
  assert.notEqual(r.status, 403)
  assert.notEqual(r.status, 415)
})

test('POST ohne application/json -> 415', async () => {
  const r = await fetch(`${basis}/api/aktion`, {
    method: 'POST',
    headers: { 'content-type': 'text/plain', origin: eigenerOrigin },
    body: 'was=preview',
  })
  assert.equal(r.status, 415)
})

test('GET /api/zustand bleibt ohne Origin erreichbar (kein CSRF-Zaun auf Lesezugriffen)', async () => {
  const r = await fetch(`${basis}/api/zustand`)
  assert.equal(r.status, 200)
})

test('Download mit fehlerhaftem Prozent-Encoding -> 400 statt 500', async () => {
  const r = await fetch(`${basis}/download/%E0%A4%A`)
  assert.equal(r.status, 400)
})

test('Upload ueber Limit -> Fehlerantwort, keine korrupte Teildatei als ok', async () => {
  const zuGross = 'A'.repeat(5000) // > GUI_MAX_UPLOAD (2000)
  const fd = new FormData()
  fd.append('datei', new Blob([zuGross]), 'gross.pdf')
  const r = await fetch(`${basis}/api/upload?kind=quelle`, {
    method: 'POST',
    headers: { origin: eigenerOrigin },
    body: fd,
  })
  assert.notEqual(r.status, 200)
  const j = await r.json().catch(() => ({}))
  assert.ok(!j.ok, 'darf nicht als ok gemeldet werden')
  // Keine abgeschnittene Teildatei zuruecklassen.
  assert.equal(fs.existsSync(path.join(repo, 'projekt', 'sources', 'gross.pdf')), false)
})

test('Upload namens status.md als leitfaden ueberschreibt die echte status.md NICHT', async () => {
  const echt = path.join(repo, 'projekt', 'status.md')
  fs.writeFileSync(echt, 'ECHTER STATUS — nicht anfassen')
  const fd = new FormData()
  fd.append('datei', new Blob(['# boese Ueberschreibung']), 'status.md')
  const r = await fetch(`${basis}/api/upload?kind=leitfaden`, {
    method: 'POST',
    headers: { origin: eigenerOrigin },
    body: fd,
  })
  assert.equal(r.status, 400)
  assert.equal(fs.readFileSync(echt, 'utf8'), 'ECHTER STATUS — nicht anfassen')
})

test('Mehrfach-Leitfaden-Upload mit zwei gleichnamigen Dateien: kein stiller Schreib-Race, sauberer Fehler', async () => {
  // Vorher: zwei unabhaengige createWriteStream auf denselben Zielpfad liefen um dieselbe Datei
  // wettlaufen und ueberschrieben sich still (200 ok, verstuemmelter/falscher Inhalt).
  const fd = new FormData()
  fd.append('datei', new Blob(['A'.repeat(500)]), 'Leitfaden.pdf')
  fd.append('datei', new Blob(['B'.repeat(500)]), 'Leitfaden.pdf')
  const r = await fetch(`${basis}/api/upload?kind=leitfaden`, {
    method: 'POST',
    headers: { origin: eigenerOrigin },
    body: fd,
  })
  assert.equal(r.status, 400)
  const j = await r.json()
  assert.match(j.fehler, /Leitfaden\.pdf/)
  // Keine der beiden Versionen darf undokumentiert auf der Platte liegen.
  assert.equal(fs.existsSync(path.join(repo, 'projekt', 'Leitfaden.pdf')), false)
})

test('Mehrfach-Upload mit einer ungueltigen Datei im Batch: gueltige Dateien werden NICHT trotzdem behalten', async () => {
  // Vorher: die gueltige Datei wurde bereits auf die Platte geschrieben, bevor die 400-Antwort mit
  // "fehlgeschlagen" kam -- der Client meldete einen Totalausfall, obwohl schon etwas gespeichert war.
  const fd = new FormData()
  fd.append('datei', new Blob(['# Leitfaden A']), 'hochschule-a.md')
  fd.append('datei', new Blob(['nicht erlaubt']), 'bild.png')
  const r = await fetch(`${basis}/api/upload?kind=leitfaden`, {
    method: 'POST',
    headers: { origin: eigenerOrigin },
    body: fd,
  })
  assert.equal(r.status, 400)
  assert.equal(fs.existsSync(path.join(repo, 'projekt', 'hochschule-a.md')), false)
})

test('WebSocket-Handshake mit fremdem Origin wird abgewiesen', async () => {
  const ws = new WebSocket(`${wsBasis}/ws`, { origin: 'http://evil.example' })
  const ergebnis = await new Promise((res) => {
    ws.on('open', () => res('open'))
    ws.on('error', () => res('error'))
    ws.on('unexpected-response', (_req, r) => res(r.statusCode))
  })
  assert.notEqual(ergebnis, 'open')
  try { ws.terminate() } catch {}
})

test('WebSocket-Handshake vom eigenen Origin wird angenommen und liefert Zustand', async () => {
  const ws = new WebSocket(`${wsBasis}/ws`, { origin: eigenerOrigin })
  const nachricht = await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('Timeout')), 3000)
    ws.on('message', (d) => { clearTimeout(t); res(JSON.parse(d.toString())) })
    ws.on('error', (e) => { clearTimeout(t); rej(e) })
  })
  assert.equal(nachricht.kanal, 'zustand')
  try { ws.terminate() } catch {}
})

// ---------------------------------------------------------------- Herkunfts-Zaun auf LESENDEN Routen

test('GET /api/zustand mit fremdem Host (DNS-Rebinding) -> 403', async () => {
  // Loopback-Host: kommt durch (Kontrolle).
  const ok = await rohAnfrage({ pfad: '/api/zustand', headers: { host: `127.0.0.1:${serverPort}` } })
  assert.equal(ok.status, 200)
  // Fremder Host (Domain zeigt per DNS-Rebinding auf 127.0.0.1): abgewiesen.
  const boese = await rohAnfrage({ pfad: '/api/zustand', headers: { host: 'evil.example:1234' } })
  assert.equal(boese.status, 403)
})

test('GET /api/datei mit fremdem Host -> 403 (auch andere Leserouten sind gezaeunt)', async () => {
  const r = await rohAnfrage({ pfad: '/api/datei?pfad=status.md', headers: { host: 'evil.example' } })
  assert.equal(r.status, 403)
})

test('GET /download/* mit fremdem Host -> 403', async () => {
  const r = await rohAnfrage({ pfad: '/download/egal.docx', headers: { host: 'evil.example' } })
  // Fremder Host wird abgewiesen, BEVOR ueberhaupt auf Existenz der Datei geprueft wird (nicht 404).
  assert.equal(r.status, 403)
})

test('Statische App-Shell bleibt trotz fremdem Host erreichbar (Assets nicht gezaeunt)', async () => {
  // Der Herkunfts-Zaun gilt nur fuer /api/ und /download/, nicht fuer statische Dateien — sonst
  // liefe die App-Shell (index.html) gegen den eigenen Zaun. Existiert index.html nicht, ist 404 ok;
  // entscheidend ist: NICHT 403.
  const r = await rohAnfrage({ pfad: '/', headers: { host: 'evil.example' } })
  assert.notEqual(r.status, 403)
})

// ---------------------------------------------------------------- Fail-closed auf MUTIERENDEN Routen

test('POST /api/aktion ohne Origin -> 403 (fail-closed, kein Referer-Fallback)', async () => {
  // fetch/undici setzt selbst keinen Origin — ideal, um den fehlenden-Origin-Fall zu treffen.
  const r = await fetch(`${basis}/api/aktion`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ was: 'preview' }),
  })
  assert.equal(r.status, 403)
})

// ---------------------------------------------------------------- Anti-Framing (Clickjacking)

test('GET / traegt X-Frame-Options: DENY und CSP frame-ancestors none (statisches Asset)', async () => {
  const r = await rohAnfrage({ pfad: '/', headers: { host: `127.0.0.1:${serverPort}` } })
  // Statische App-Shell darf nie in ein fremdes iframe eingebettet werden (Clickjacking auf TOR-Knoepfe).
  assert.equal(r.headers['x-frame-options'], 'DENY')
  assert.equal(r.headers['content-security-policy'], "frame-ancestors 'none'")
})

test('GET /api/zustand traegt X-Frame-Options: DENY und CSP frame-ancestors none (JSON-Antwort)', async () => {
  const r = await rohAnfrage({ pfad: '/api/zustand', headers: { host: `127.0.0.1:${serverPort}` } })
  assert.equal(r.status, 200)
  assert.equal(r.headers['x-frame-options'], 'DENY')
  assert.equal(r.headers['content-security-policy'], "frame-ancestors 'none'")
})

// ---------------------------------------------------------------- Keine CORS-Aufweichung

test('Antworten tragen niemals Access-Control-Allow-* Header', async () => {
  const r = await fetch(`${basis}/api/zustand`)
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('access-control-allow-origin'), null)
  assert.equal(r.headers.get('access-control-allow-credentials'), null)
})

test('OPTIONS-Preflight wird NICHT CORS-freundlich beantwortet (403, keine ACAO-Header)', async () => {
  const r = await fetch(`${basis}/api/aktion`, {
    method: 'OPTIONS',
    headers: {
      origin: 'http://evil.example',
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type',
    },
  })
  // OPTIONS ist Nicht-GET -> mutierender Zweig -> fremder Origin faellt durch. Kein 2xx/204, keine
  // CORS-Zusage — ein kuenftiger "CORS-Komfort-Fix" wuerde diesen Test rot faerben.
  assert.equal(r.status, 403)
  assert.equal(r.headers.get('access-control-allow-origin'), null)
  assert.equal(r.headers.get('access-control-allow-methods'), null)
})

// ---------------------------------------------------------------- /api/verlauf (Neustart-Haertung)

test('GET /api/verlauf: unbekannte runId liefert leere Liste, kein Fehler', async () => {
  const r = await fetch(`${basis}/api/verlauf?runId=run_gibtsnicht`, { headers: { origin: eigenerOrigin } })
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.deepEqual(j.ereignisse, [])
})

test('GET /api/verlauf mit fremdem Host -> 403 (auch diese Leseroute ist gezaeunt)', async () => {
  const r = await rohAnfrage({ pfad: '/api/verlauf?runId=egal', headers: { host: 'evil.example' } })
  assert.equal(r.status, 403)
})

// ---------------------------------------------------------------- Token-Historie

test('GET /api/token-historie: leere Historie liefert leere Liste, kein Fehler', async () => {
  const r = await fetch(`${basis}/api/token-historie`, { headers: { origin: eigenerOrigin } })
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.deepEqual(j.eintraege, [])
})

test('GET /api/token-historie mit fremdem Host -> 403 (auch diese Leseroute ist gezaeunt)', async () => {
  const r = await rohAnfrage({ pfad: '/api/token-historie', headers: { host: 'evil.example' } })
  assert.equal(r.status, 403)
})

// ---------------------------------------------------------------- Quellen-Vorschläge (OpenAlex)

test('GET /api/quellen-vorschlaege: leerer Suchtext liefert leere Liste', async () => {
  const r = await fetch(`${basis}/api/quellen-vorschlaege?q=`, { headers: { origin: eigenerOrigin } })
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.deepEqual(j.treffer, [])
})

test('GET /api/quellen-vorschlaege gibt aufbereitete Treffer der (gemockten) OpenAlex-Antwort zurueck', async () => {
  const urspruenglichesFetch = global.fetch
  // NUR den ausgehenden Aufruf an OpenAlex mocken -- fetch ist ein einziges globales Objekt, auch
  // der eigene Testaufruf gegen den lokalen Server laeuft darueber und muss unangetastet bleiben.
  global.fetch = async (url, ...rest) => {
    if (String(url).includes('api.openalex.org')) {
      return { ok: true, json: async () => ({ results: [{ title: 'Testtreffer', publication_year: 2021 }] }) }
    }
    return urspruenglichesFetch(url, ...rest)
  }
  try {
    const r = await fetch(`${basis}/api/quellen-vorschlaege?q=Klassenrat`, { headers: { origin: eigenerOrigin } })
    assert.equal(r.status, 200)
    const j = await r.json()
    assert.equal(j.treffer.length, 1)
    assert.equal(j.treffer[0].titel, 'Testtreffer')
    assert.equal(j.treffer[0].jahr, 2021)
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('GET /api/quellen-vorschlaege mit fremdem Host -> 403 (auch diese Leseroute ist gezaeunt)', async () => {
  const r = await rohAnfrage({ pfad: '/api/quellen-vorschlaege?q=egal', headers: { host: 'evil.example' } })
  assert.equal(r.status, 403)
})

// ---------------------------------------------------------------- CSL-Stil suchen/uebernehmen

test('GET /api/csl-suche findet die Fixture-Datei ueber den Titel', async () => {
  const r = await fetch(`${basis}/api/csl-suche?q=APA`, { headers: { origin: eigenerOrigin } })
  assert.equal(r.status, 200)
  const j = await r.json()
  assert.equal(j.treffer.length, 1)
  assert.equal(j.treffer[0].dateiname, 'apa.csl')
})

test('POST /api/csl-uebernehmen kopiert die Datei nach projekt/build/stil.csl', async () => {
  const r = await fetch(`${basis}/api/csl-uebernehmen`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: eigenerOrigin },
    body: JSON.stringify({ dateiname: 'apa.csl' }),
  })
  assert.equal(r.status, 200)
  assert.ok(fs.existsSync(path.join(repo, 'projekt', 'build', 'stil.csl')))
})

test('POST /api/csl-uebernehmen mit unbekanntem Dateinamen -> 400, kein Pfad-Ausbruch', async () => {
  const r = await fetch(`${basis}/api/csl-uebernehmen`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: eigenerOrigin },
    body: JSON.stringify({ dateiname: '../../../etc/passwd' }),
  })
  assert.equal(r.status, 400)
})

// ---------------------------------------------------------------- CSL-Automatik nach /vorgaben

const stilPfad = path.join(repo, 'projekt', 'build', 'stil.csl')

test('CSL-Automatik: erfolgreicher vorgaben-Lauf mit eindeutiger Empfehlung befuellt stil.csl automatisch', async () => {
  fs.rmSync(stilPfad, { force: true })
  fs.writeFileSync(
    path.join(repo, 'projekt', 'vorgaben.md'),
    `# vorgaben.md\n\n## Zitation\n\n- Zitiersystem: **APA 7**.\n- Gewählte CSL-Datei: \`apa.csl\`\n\n## Umfang\n\n- Gesamtumfang: 30 Seiten Fliesstext, genug Substanz fuer istAusgefuellt().\n`,
    'utf8',
  )
  const run = await runs.erstelleRun({ art: 'vorgaben', titel: 'Hochschul-Vorgaben einlesen' })
  engine.emit('ereignis', run.id, { art: 'lauf_ende', zustand: 'FERTIG' })
  await new Promise((r) => setTimeout(r, 50)) // Listener ist async

  assert.ok(fs.existsSync(stilPfad), 'stil.csl muss automatisch angelegt werden')
  assert.equal(fs.readFileSync(stilPfad, 'utf8'), fs.readFileSync(path.join(cslOrdner, 'apa.csl'), 'utf8'))
})

test('CSL-Automatik: eine bereits vorhandene stil.csl wird nie ueberschrieben', async () => {
  fs.mkdirSync(path.dirname(stilPfad), { recursive: true })
  fs.writeFileSync(stilPfad, 'MANUELL GEWAEHLTER INHALT', 'utf8')
  const run = await runs.erstelleRun({ art: 'vorgaben', titel: 'x' })
  engine.emit('ereignis', run.id, { art: 'lauf_ende', zustand: 'FERTIG' })
  await new Promise((r) => setTimeout(r, 50))

  assert.equal(fs.readFileSync(stilPfad, 'utf8'), 'MANUELL GEWAEHLTER INHALT')
})

test('CSL-Automatik: laeuft nur fuer art:"vorgaben", nicht fuer andere Lauf-Arten', async () => {
  fs.rmSync(stilPfad, { force: true })
  const run = await runs.erstelleRun({ art: 'kapitel', titel: 'x', kapitel: 1 })
  engine.emit('ereignis', run.id, { art: 'lauf_ende', zustand: 'FERTIG' })
  await new Promise((r) => setTimeout(r, 50))

  assert.equal(fs.existsSync(stilPfad), false)
})
