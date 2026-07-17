/**
 * Der lokale Server: HTTP fuer Zustand/Aktionen/Uploads, WebSocket fuer den Live-Stream.
 *
 * Er haelt bewusst keine Fachlogik ueber Tore oder Zitate — die lebt in CLAUDE.md und den Skills.
 * Er ist Vermittler: liest den Projektzustand vom Dateisystem, startet Laeufe ueber den Motor,
 * schiebt Ereignisse an den Browser. Nur an einer Stelle ist er streng: er laesst hoechstens einen
 * Orchestrator zu (Sperre) und schreibt Nutzer-Dateien nur in die erlaubten Ablagen (Upload-Zaun).
 */
import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { WebSocketServer } from 'ws'
import busboy from 'busboy'
import { PORT, WEB, PATHS, UPLOAD_KINDS, REPO } from './config.mjs'
import * as P from './projekt.mjs'
import * as runs from './runs.mjs'
import * as A from './aktionen.mjs'
import { engine } from './engine.mjs'
import * as lock from './lock.mjs'

// ---------------------------------------------------------------- Sperre & Aufraeumen

const gesperrt = lock.erwerben()
if (!gesperrt.ok) {
  const i = gesperrt.inhaber || {}
  console.error(
    `\nEs laeuft bereits ein Server (PID ${i.pid ?? '?'}, seit ${i.seit ?? '?'}).\n` +
      `Zwei gleichzeitige Orchestratoren wuerden dieselben Register beschreiben.\n` +
      `Schliesse den anderen Server oder loesche im Notfall gui/state/orchestrator.lock.\n`,
  )
  process.exit(1)
}
await runs.bereinigeBeimStart()

function beenden() {
  lock.freigeben()
  process.exit(0)
}
process.on('SIGINT', beenden)
process.on('SIGTERM', beenden)
process.on('exit', () => lock.freigeben())

// Sicherheitsnetz: Der Motor startet Turns fire-and-forget. Eine unbehandelte Rejection oder
// Exception darf nicht den ganzen Server (und damit alle Laeufe) reissen. Loggen und weiterlaufen;
// die Sperre NICHT freigeben, damit kein zweiter Orchestrator hereinkommt.
process.on('unhandledRejection', (grund) => {
  console.error('[unhandledRejection]', grund)
})
process.on('uncaughtException', (fehler) => {
  console.error('[uncaughtException]', fehler)
})

// ---------------------------------------------------------------- WebSocket-Broadcast

const clients = new Set()
function broadcast(obj) {
  const s = JSON.stringify(obj)
  for (const ws of clients) {
    if (ws.readyState === 1) ws.send(s)
  }
}

engine.on('ereignis', async (runId, ev) => {
  broadcast({ kanal: 'lauf', runId, ...ev })
  // Bei relevanten Aenderungen den Projektzustand nachschieben, damit das Cockpit aktuell bleibt.
  if (['ende', 'tor', 'lauf_ende', 'abgebrochen'].includes(ev.art)) {
    try {
      broadcast({ kanal: 'zustand', ...(await zustandKompakt()) })
    } catch {}
  }
})

async function zustandKompakt() {
  const alles = await P.readAll()
  const runList = await runs.alleRuns()
  return { projekt: alles, runs: runList }
}

// ---------------------------------------------------------------- HTTP

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

function sendJson(res, code, obj) {
  const s = JSON.stringify(obj)
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' })
  res.end(s)
}

async function leseBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? JSON.parse(raw) : {}
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`)
    const p = url.pathname

    // --- API ---
    if (p.startsWith('/api/')) return await api(req, res, url)

    // --- Downloads (fertige Word-Dokumente) ---
    if (p.startsWith('/download/')) {
      const name = path.basename(decodeURIComponent(p.slice('/download/'.length)))
      const datei = path.join(PATHS.buildOut, name)
      if (!fs.existsSync(datei)) return sendJson(res, 404, { fehler: 'Datei nicht gefunden.' })
      res.writeHead(200, {
        'content-type': MIME['.docx'],
        'content-disposition': `attachment; filename="${name}"`,
      })
      return fs.createReadStream(datei).pipe(res)
    }

    // --- Statische Web-Dateien ---
    return await statisch(res, p)
  } catch (e) {
    sendJson(res, 500, { fehler: String(e?.message || e) })
  }
})

async function statisch(res, p) {
  let datei = p === '/' ? 'index.html' : p.replace(/^\/+/, '')
  const ziel = path.join(WEB, datei)
  // Zaun: nichts ausserhalb von web/ ausliefern.
  if (!path.resolve(ziel).startsWith(path.resolve(WEB))) {
    res.writeHead(403)
    return res.end('verboten')
  }
  try {
    const data = await fsp.readFile(ziel)
    res.writeHead(200, { 'content-type': MIME[path.extname(ziel)] || 'application/octet-stream' })
    res.end(data)
  } catch {
    res.writeHead(404)
    res.end('nicht gefunden')
  }
}

// ---------------------------------------------------------------- API-Routen

async function api(req, res, url) {
  const p = url.pathname

  if (req.method === 'GET' && p === '/api/zustand') {
    return sendJson(res, 200, await zustandKompakt())
  }

  if (req.method === 'GET' && p === '/api/datei') {
    const rel = url.searchParams.get('pfad') || ''
    try {
      const text = await P.readProjektDatei(rel)
      return sendJson(res, 200, { pfad: rel, text })
    } catch (e) {
      return sendJson(res, 400, { fehler: String(e?.message || e) })
    }
  }

  if (req.method === 'GET' && p === '/api/kapitel-ansicht') {
    const nummer = url.searchParams.get('nummer')
    try {
      return sendJson(res, 200, await P.readKapitelAnsicht(nummer))
    } catch (e) {
      return sendJson(res, 400, { fehler: String(e?.message || e) })
    }
  }

  if (req.method === 'GET' && p === '/api/argumentationsplan') {
    const nummer = url.searchParams.get('nummer')
    try {
      return sendJson(res, 200, await P.readArgumentationsplan(nummer))
    } catch (e) {
      return sendJson(res, 400, { fehler: String(e?.message || e) })
    }
  }

  if (req.method === 'POST' && p === '/api/upload') {
    return upload(req, res, url)
  }

  if (req.method === 'POST' && p === '/api/aktion') {
    const body = await leseBody(req)
    return aktion(res, body)
  }

  if (req.method === 'POST' && p === '/api/tor') {
    const { runId, freigegeben, kommentar } = await leseBody(req)
    try {
      await engine.torEntscheidung(runId, { freigegeben: !!freigegeben, kommentar: kommentar || '' })
      return sendJson(res, 200, { ok: true })
    } catch (e) {
      return sendJson(res, 400, { fehler: String(e?.message || e) })
    }
  }

  if (req.method === 'POST' && p === '/api/nachricht') {
    const { runId, text } = await leseBody(req)
    try {
      await engine.nachricht(runId, text)
      return sendJson(res, 200, { ok: true })
    } catch (e) {
      return sendJson(res, 400, { fehler: String(e?.message || e) })
    }
  }

  if (req.method === 'POST' && p === '/api/abbrechen') {
    const { runId } = await leseBody(req)
    await engine.abbrechen(runId)
    return sendJson(res, 200, { ok: true })
  }

  return sendJson(res, 404, { fehler: 'unbekannte Route' })
}

/** Startet die zur Aktion gehoerende Funktion. Ein Aktions-Lauf zugleich (Motor ist Singleton). */
async function aktion(res, body) {
  const { was } = body
  // Beschaeftigt = ein Turn laeuft ODER ein Lauf wartet an einem Tor. Der zweite Fall steht nur in
  // der persistierten Wahrheit (der Motor ist zwischen Turns nicht "aktiv"). Beides pruefen, sonst
  // liesse sich ein zweiter Lauf starten, waehrend einer am Tor wartet -> zwei Schreiber auf projekt/.
  const wartend = await runs.aktiverRun()
  if ((engine.istBeschaeftigt() || wartend) && was !== 'abbrechen') {
    const hinweis = wartend && wartend.zustand === 'WARTET_AUF_TOR'
      ? `„${wartend.titel}" wartet gerade auf deine Entscheidung. Bitte erst dort freigeben oder ablehnen.`
      : 'Es laeuft gerade ein anderer Vorgang. Bitte warte, bis er fertig ist oder ein Tor erreicht.'
    return sendJson(res, 409, { fehler: hinweis })
  }
  try {
    let run
    switch (was) {
      case 'vorgaben': run = await A.starteVorgaben(); break
      case 'stilprofil': run = await A.starteStilprofil(); break
      case 'forschungsfrage': run = await A.starteForschungsfrage(body.thema || ''); break
      case 'gliederung': run = await A.starteGliederung(); break
      case 'scan-quellen': run = await A.starteScanQuellen(); break
      case 'pruefe-quellen': run = await A.startePruefeQuellen(); break
      case 'kapitel': run = await A.starteKapitel(body.nummer); break
      case 'ueberarbeiten': run = await A.starteUeberarbeiten(body.nummer, body.wunsch || ''); break
      case 'preview': run = await A.startePreview(); break
      case 'build-final': run = await A.starteBuildFinal(); break
      default:
        return sendJson(res, 400, { fehler: `unbekannte Aktion: ${was}` })
    }
    return sendJson(res, 200, { ok: true, run })
  } catch (e) {
    return sendJson(res, 400, { fehler: String(e?.message || e) })
  }
}

/** Datei-Upload mit Whitelist: nur erlaubte Zwecke, nur erlaubte Endungen, nur in erlaubte Ordner. */
function upload(req, res, url) {
  const kind = url.searchParams.get('kind')
  const conf = UPLOAD_KINDS[kind]
  if (!conf) return sendJson(res, 400, { fehler: `unbekannter Upload-Typ: ${kind}` })

  const bb = busboy({ headers: req.headers, limits: { fileSize: 100 * 1024 * 1024 } })
  const gespeichert = []
  let fehler = null

  bb.on('file', (_name, stream, info) => {
    const ext = path.extname(info.filename || '').toLowerCase()
    if (!conf.ext.includes(ext)) {
      fehler = `Endung ${ext || '(keine)'} ist fuer "${conf.label}" nicht erlaubt (erlaubt: ${conf.ext.join(', ')}).`
      stream.resume()
      return
    }
    const zielName = conf.fixedName || path.basename(info.filename)
    const ziel = path.join(conf.dir, zielName)
    // Zaun: Zielordner muss unter dem Repo liegen.
    if (!path.resolve(ziel).startsWith(path.resolve(REPO))) {
      fehler = 'Ungueltiges Ziel.'
      stream.resume()
      return
    }
    fs.mkdirSync(conf.dir, { recursive: true })
    const out = fs.createWriteStream(ziel)
    stream.pipe(out)
    gespeichert.push(P.rel(ziel))
  })

  bb.on('close', async () => {
    if (fehler) return sendJson(res, 400, { fehler })
    broadcast({ kanal: 'zustand', ...(await zustandKompakt()) })
    sendJson(res, 200, { ok: true, gespeichert })
  })
  bb.on('error', (e) => sendJson(res, 500, { fehler: String(e?.message || e) }))
  req.pipe(bb)
}

// ---------------------------------------------------------------- WebSocket

const wss = new WebSocketServer({ server, path: '/ws' })
wss.on('connection', async (ws) => {
  clients.add(ws)
  ws.on('close', () => clients.delete(ws))
  ws.on('error', () => clients.delete(ws))
  // Beim Verbinden: aktueller Zustand + der bisherige Live-Verlauf des aktiven Laufs, damit ein
  // Reload mitten im Lauf den Verlauf nicht verliert.
  try {
    ws.send(JSON.stringify({ kanal: 'zustand', ...(await zustandKompakt()) }))
    const aktiv = await runs.aktiverRun()
    if (aktiv) {
      const verlauf = engine.verlaufFuer(aktiv.id)
      if (verlauf.length) {
        ws.send(JSON.stringify({ kanal: 'verlauf-historie', runId: aktiv.id, ereignisse: verlauf }))
      }
    }
  } catch {}
})

server.on('error', (e) => {
  lock.freigeben()
  if (e.code === 'EADDRINUSE') {
    console.error(
      `\nDer Port ${PORT} ist schon belegt — vermutlich laeuft das Cockpit bereits.\n` +
        `Oeffne im Browser einfach  http://localhost:${PORT}\n` +
        `Oder starte mit einem anderen Port:  set PORT=4180 && npm start\n`,
    )
  } else {
    console.error(`\nDer Server konnte nicht starten: ${e.message}\n`)
  }
  process.exit(1)
})

server.listen(PORT, () => {
  console.log(`\n  Schreibsystem-Cockpit laeuft.`)
  console.log(`  Oeffne im Browser:  http://localhost:${PORT}\n`)
})
