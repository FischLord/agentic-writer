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
import { finished } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'
import { WebSocketServer } from 'ws'
import busboy from 'busboy'
import {
  PORT,
  WEB,
  PATHS,
  UPLOAD_KINDS,
  REPO,
  istErlaubteHerkunft,
  istUnterhalb,
  istReserviertesZiel,
} from './config.mjs'
import * as P from './projekt.mjs'
import * as runs from './runs.mjs'
import * as A from './aktionen.mjs'
import { engine } from './engine.mjs'
import * as lock from './lock.mjs'
import { leseVerlauf } from './verlauf-persistenz.mjs'
import * as CSL from './csl-repo.mjs'
import { leseHistorie } from './token-historie.mjs'
import { sucheQuellenVorschlaege } from './openalex.mjs'
import { korrigiereQuelle } from './register-schreiben.mjs'

// Sperre, Aufraeumen und das eigentliche server.listen() passieren erst in starteServer() am
// Dateiende — und nur, wenn diese Datei direkt gestartet wird (npm start). Beim Import aus einem
// Test bleiben diese Nebenwirkungen aus: dann sind nur die reinen Funktionen und der Server-Bau
// (erstelleServer) verfuegbar, ohne echte Sperre und ohne Bindung an den Betriebsport.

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
    if (ev.art === 'lauf_ende' && ev.zustand !== 'FEHLER') {
      await versucheCslAutomatik(runId).catch(() => {})
    }
    try {
      broadcast({ kanal: 'zustand', ...(await zustandKompakt()) })
    } catch {}
  }
})

/**
 * Nutzer-Wunsch: nach einem erfolgreich abgeschlossenen /vorgaben-Lauf soll build/stil.csl
 * automatisch befuellt werden, wenn vorgaben.md eindeutig einen CSL-Stil nennt -- manuelles Aendern
 * (Suchen-Knopf, Upload) bleibt jederzeit moeglich, s. renderSetup(). Best effort und konservativ:
 * eine bereits vorhandene stil.csl (manuell gewaehlt oder eine fruehere Automatik) wird NIE
 * ueberschrieben, ein nicht eindeutiger/fehlender Treffer im lokalen CSL-Styles-Index bleibt einfach
 * unautomatisiert (kein CSL_STYLES_REPO auf dieser Maschine ist der Normalfall, s. csl-repo.mjs).
 */
async function versucheCslAutomatik(runId) {
  const run = await runs.findRun(runId)
  if (!run || run.art !== 'vorgaben') return
  const alles = await P.readAll()
  if (alles.setup.csl) return
  if (!alles.cslEmpfehlung) return
  try {
    await CSL.uebernehmeCslStil(alles.cslEmpfehlung, PATHS.csl)
  } catch {
    // kein eindeutiger Treffer im lokalen Index -- keine Automatik, Nutzer sucht/laedt manuell.
  }
}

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

/**
 * Anti-Framing-Header auf JEDE Antwort. Der Server ist ein lokales Werkzeug; er darf nie in ein
 * fremdes iframe eingebettet werden. Sonst koennte eine boesartige Seite das Cockpit rahmen — die
 * darin geladene echte app.js besteht die CSRF-Pruefung (echter Origin), und ein entfuehrter Klick
 * (Clickjacking) traefe die TOR-Freigabe-Knoepfe (Angriff auf Grundgesetz 4). Zentral hier gesetzt,
 * per res.setHeader ganz frueh im Request-Pfad, damit es auch fuer statische Assets, Downloads und
 * Fehlerantworten gilt (writeHead ueberschreibt diese Werte nicht, da niemand dieselben Keys setzt).
 */
function setzeSicherheitsHeader(res) {
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'")
}

function sendJson(res, code, obj) {
  const s = JSON.stringify(obj)
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' })
  res.end(s)
}

// Obergrenze fuer JSON-Anfragekoerper. Die Routen tragen kleine Steuernachrichten; ein Megabyte ist
// grosszuegig und deckelt zugleich einen Speicher-Erschoepfungs-Versuch ueber einen Riesen-Body.
const MAX_BODY = 1 * 1024 * 1024

export async function leseBody(req, max = MAX_BODY) {
  const chunks = []
  let gesamt = 0
  for await (const c of req) {
    gesamt += c.length
    if (gesamt > max) {
      const e = new Error('Die Anfrage ist zu gross.')
      e.code = 'BODY_ZU_GROSS'
      throw e
    }
    chunks.push(c)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? JSON.parse(raw) : {}
}

async function handhabeAnfrage(req, res) {
  // Ganz frueh, vor jeder Verzweigung: Anti-Framing-Header auf JEDE Antwort dieses Servers.
  setzeSicherheitsHeader(res)
  try {
    const url = new URL(req.url, `http://localhost:${PORT}`)
    const p = url.pathname

    // --- API ---
    if (p.startsWith('/api/')) return await api(req, res, url)

    // --- Downloads (fertige Word-Dokumente) ---
    if (p.startsWith('/download/')) {
      // Auch der Datei-Download traegt den Herkunfts-Zaun (Loopback-Host) — sonst liesse sich das
      // fertige DOCX per DNS-Rebinding von einer fremden Seite ziehen. Wie bei GET-API-Routen genuegt
      // der Loopback-Host (Top-Level-Navigation/Klick sendet nicht zwingend einen Origin).
      if (!istErlaubteHerkunft({ origin: req.headers.origin, host: req.headers.host }, PORT)) {
        return sendJson(res, 403, { fehler: 'Anfrage von fremdem Ursprung abgelehnt.' })
      }
      let name
      try {
        name = path.basename(decodeURIComponent(p.slice('/download/'.length)))
      } catch {
        // Fehlerhaftes Prozent-Encoding wirft in decodeURIComponent -> sauber als 400, nicht 500.
        return sendJson(res, 400, { fehler: 'Ungueltiger Dateiname.' })
      }
      const datei = path.join(PATHS.buildOut, name)
      if (!fs.existsSync(datei)) return sendJson(res, 404, { fehler: 'Datei nicht gefunden.' })
      // Der Dateiname geht in einen HTTP-Header: Anfuehrungszeichen/Zeilenumbrueche entschaerfen und
      // per filename* zusaetzlich UTF-8-kodiert anbieten (robuste content-disposition).
      const sicher = name.replace(/["\\\r\n]/g, '_')
      res.writeHead(200, {
        'content-type': MIME['.docx'],
        'content-disposition': `attachment; filename="${sicher}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      })
      return fs.createReadStream(datei).pipe(res)
    }

    // --- Statische Web-Dateien ---
    return await statisch(res, p)
  } catch (e) {
    if (e?.code === 'BODY_ZU_GROSS') {
      if (!res.headersSent) sendJson(res, 413, { fehler: e.message })
      req.destroy()
      return
    }
    if (!res.headersSent) sendJson(res, 500, { fehler: String(e?.message || e) })
  }
}

async function statisch(res, p) {
  let datei = p === '/' ? 'index.html' : p.replace(/^\/+/, '')
  const ziel = path.join(WEB, datei)
  // Zaun: nichts ausserhalb von web/ ausliefern (Vergleich mit Separator, s. istUnterhalb).
  if (!istUnterhalb(path.resolve(ziel), path.resolve(WEB))) {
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

  // Herkunfts-/CSRF-Schutz auf ALLEN /api/-Routen — auch lesenden. Ohne das blieben Projektzustand,
  // Kapitelentwuerfe und Quellen-Register per DNS-Rebinding von einer fremden Domain auslesbar, die
  // auf 127.0.0.1 zeigt. Es werden nie CORS-Header gesetzt: eine fremde Seite bekommt die Antwort so
  // oder so nicht zu Gesicht — dieser Zaun weist sie schon vor der Verarbeitung ab.
  const herkunft = { origin: req.headers.origin, host: req.headers.host }
  if (req.method === 'GET') {
    // Lesende Routen: der Loopback-Host genuegt (Browser senden bei Top-Level-Navigation nicht immer
    // einen Origin). Ein fremder Host — auch bei DNS-Rebinding — wird hier abgewiesen.
    if (!istErlaubteHerkunft(herkunft, PORT)) {
      return sendJson(res, 403, { fehler: 'Anfrage von fremdem Ursprung abgelehnt.' })
    }
  } else {
    // Mutierende Routen: zusaetzlich strenge Origin-Pflicht (fail-closed) — ein FEHLENDER Origin wird
    // strikt abgelehnt. Eine fremde Webseite kann sonst per fetch Tore fernsteuern oder Uploads
    // ausloesen; sie schickt im Browser stets ihren eigenen Origin und faellt so durch.
    if (!istErlaubteHerkunft(herkunft, PORT, { verlangeOrigin: true })) {
      return sendJson(res, 403, { fehler: 'Anfrage von fremdem Ursprung abgelehnt.' })
    }
    // JSON-Routen verlangen zusaetzlich den passenden Content-Type (leseBody parst sonst blind jeden
    // Koerper). Der Upload nutzt multipart/form-data und ist davon ausgenommen.
    if (p !== '/api/upload') {
      const ct = String(req.headers['content-type'] || '').toLowerCase()
      if (!ct.includes('application/json')) {
        return sendJson(res, 415, { fehler: 'Erwartet content-type: application/json.' })
      }
    }
  }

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

  if (req.method === 'GET' && p === '/api/verlauf') {
    // Liest den auf die Platte mitgeschriebenen Verlauf eines (auch laengst beendeten) Laufs
    // zurueck -- Haertung gegen Server-Neustart mitten in einem Lauf (der In-Memory-Puffer in
    // engine.mjs ist dann weg). Unbekannte/nie geschriebene runId liefert einfach eine leere Liste.
    const runId = url.searchParams.get('runId') || ''
    return sendJson(res, 200, { ereignisse: await leseVerlauf(runId) })
  }

  if (req.method === 'GET' && p === '/api/quellen-vorschlaege') {
    const q = url.searchParams.get('q') || ''
    return sendJson(res, 200, { treffer: await sucheQuellenVorschlaege(q) })
  }

  if (req.method === 'GET' && p === '/api/token-historie') {
    return sendJson(res, 200, { eintraege: await leseHistorie() })
  }

  if (req.method === 'GET' && p === '/api/csl-suche') {
    const q = url.searchParams.get('q') || ''
    return sendJson(res, 200, { treffer: await CSL.sucheCslStile(q) })
  }

  if (req.method === 'POST' && p === '/api/csl-uebernehmen') {
    const { dateiname } = await leseBody(req)
    try {
      await CSL.uebernehmeCslStil(dateiname, PATHS.csl)
      broadcast({ kanal: 'zustand', ...(await zustandKompakt()) })
      return sendJson(res, 200, { ok: true })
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

  /**
   * Datei-Uebersicht je Upload-Art (Befund E-1): der Mensch soll sehen, WELCHE Dateien WO liegen,
   * ohne dafuer das Dateisystem selbst durchsuchen zu muessen. Rein lesend, kein Riegel noetig.
   */
  if (req.method === 'GET' && p === '/api/uploads') {
    const kind = url.searchParams.get('kind') || ''
    const dateien = await listeUploads(kind)
    if (dateien === null) return sendJson(res, 400, { fehler: `unbekannter Upload-Typ: ${kind}` })
    return sendJson(res, 200, { ok: true, kind, dateien })
  }

  /**
   * Gegenstueck zum Upload (Befund E-1): eine zuvor hochgeladene Datei wieder entfernen.
   */
  if (req.method === 'POST' && p === '/api/upload-loeschen') {
    // Derselbe Riegel wie bei /api/quelle-korrigieren: Waehrend ein Lauf arbeitet oder an einem Tor
    // wartet, koennte ein Agent genau diese Datei gerade lesen (z.B. quellen-scanner ein PDF aus
    // sources/, oder ein Kapitel-Lauf eine Stilreferenz). Ein Loeschen mitten drin bricht den Lauf
    // mit einer verwirrenden Fehlermeldung ab, statt sauber um Geduld zu bitten.
    const wartend = await runs.aktiverRun()
    if (engine.istBeschaeftigt() || wartend) {
      const hinweis = wartend && wartend.zustand === 'WARTET_AUF_TOR'
        ? `„${wartend.titel}" wartet gerade auf deine Entscheidung. Bitte erst dort freigeben oder ablehnen — danach laesst sich wieder loeschen.`
        : 'Es laeuft gerade ein anderer Vorgang. Bitte warte, bis er fertig ist oder ein Tor erreicht.'
      return sendJson(res, 409, { fehler: hinweis })
    }
    const { kind, name } = await leseBody(req)
    const ergebnis = await loescheUpload({ kind, name })
    if (ergebnis.code === 200) {
      // Die Datei-Uebersicht und alles, was von der Quellenlage abhaengt, haengt in jedem offenen
      // Browser am Zustand -- ohne diesen Anstoss zeigte ein zweiter Tab weiter die geloeschte
      // Datei als vorhanden.
      broadcast({ kanal: 'zustand', ...(await zustandKompakt()) })
    }
    return sendJson(res, ergebnis.code, ergebnis.body)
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

  /**
   * Der menschliche Schreibweg ins Quellen-Register (s. register-schreiben.mjs). Herkunft, CSRF und
   * Content-Type traegt bereits der gemeinsame Zaun oben in dieser Funktion — hier steht nur noch,
   * was diese Route zusaetzlich braucht.
   */
  if (req.method === 'POST' && p === '/api/quelle-korrigieren') {
    // Derselbe Riegel wie in aktion(): Waehrend ein Lauf arbeitet ODER an einem Tor wartet, greift
    // ein Agent auf dasselbe quellen-register.csv zu. Kaeme die Korrektur des Menschen zeitgleich
    // dazu, laesen beide dieselbe alte Fassung und die spaeter geschriebene ueberdeckte die andere
    // still — eine Statusvergabe waere spurlos weg. Darum nicht mischen, sondern abweisen.
    const wartend = await runs.aktiverRun()
    if (engine.istBeschaeftigt() || wartend) {
      const hinweis = wartend && wartend.zustand === 'WARTET_AUF_TOR'
        ? `„${wartend.titel}" wartet gerade auf deine Entscheidung. Bitte erst dort freigeben oder ablehnen — danach laesst sich die Quelle wieder aendern.`
        : 'Es laeuft gerade ein anderer Vorgang, der ebenfalls am Quellen-Register arbeitet. Bitte warte, bis er fertig ist oder ein Tor erreicht.'
      return sendJson(res, 409, { fehler: hinweis })
    }
    const { key, aenderungen, grund } = await leseBody(req)
    try {
      const { quelle, hinweis } = await korrigiereQuelle({ key, aenderungen, grund })
      // Die Quellenliste haengt in jedem offenen Browser am Zustand — ohne diesen Anstoss zeigte ein
      // zweiter Tab weiter den alten Status und der Mensch entschiede auf veralteter Grundlage.
      broadcast({ kanal: 'zustand', ...(await zustandKompakt()) })
      return sendJson(res, 200, { ok: true, quelle, hinweis })
    } catch (e) {
      // Die Meldung geht UNVERAENDERT durch: register-schreiben.mjs formuliert sie bereits fuer den
      // Menschen vor der Oberflaeche. Jede Ergaenzung hier machte sie nur unschaerfer.
      return sendJson(res, 400, { fehler: String(e?.message || e) })
    }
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
      case 'vorgaben-klaeren': run = await A.starteVorgabenKlaerung(body.frage || '', body.antwort || ''); break
      case 'stilprofil': run = await A.starteStilprofil(); break
      case 'forschungsfrage': run = await A.starteForschungsfrage(body.thema || ''); break
      case 'gliederung': run = await A.starteGliederung(); break
      case 'rechercheplan': run = await A.starteRechercheplan(); break
      case 'scan-quellen': run = await A.starteScanQuellen(); break
      case 'pruefe-quellen': run = await A.startePruefeQuellen(); break
      case 'kapitel': run = await A.starteKapitel(body.nummer, body.unterkapitel || ''); break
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

  // Obergrenze je Datei. Per ENV umlenkbar, damit Tests den Limit-Pfad ohne echte 100-MB-Datei
  // ausloesen koennen; im Betrieb bleibt es bei 100 MB.
  const MAX_DATEI = Number(process.env.GUI_MAX_UPLOAD || 100 * 1024 * 1024)
  let bb
  try {
    // busboy wirft synchron, wenn kein/kein passender multipart-Content-Type anliegt.
    bb = busboy({ headers: req.headers, limits: { fileSize: MAX_DATEI, files: 20 } })
  } catch {
    return sendJson(res, 400, { fehler: 'Upload erwartet multipart/form-data.' })
  }

  const gespeichert = [] // repo-relative Pfade, fuer die Erfolgsantwort
  const geschriebenAbs = [] // dieselben Dateien als Absolutpfad, fuer den Rollback bei Fehler
  const zielPfade = new Set() // bereits in diesem Batch vergebene Zielpfade (Kollisions-Schutz)
  const schreibvorgaenge = [] // je Datei ein Promise, dessen Ende wir vor der Antwort abwarten
  let fehler = null
  let beantwortet = false
  const antworte = (code, obj) => {
    if (beantwortet) return
    beantwortet = true
    sendJson(res, code, obj)
  }
  // Ein Mehrfach-Upload ist alles-oder-nichts: schlaegt eine Datei im Batch fehl, waeren bereits
  // geschriebene Dateien sonst still auf der Platte, obwohl der Client "fehlgeschlagen" meldet.
  const rollback = () =>
    Promise.all(geschriebenAbs.map((abs) => fsp.rm(abs, { force: true }).catch(() => {})))

  bb.on('file', (_name, stream, info) => {
    const ext = path.extname(info.filename || '').toLowerCase()
    if (!conf.ext.includes(ext)) {
      fehler = `Endung ${ext || '(keine)'} ist fuer "${conf.label}" nicht erlaubt (erlaubt: ${conf.ext.join(', ')}).`
      stream.resume()
      return
    }
    const zielName = conf.fixedName || path.basename(info.filename || '')
    const ziel = path.join(conf.dir, zielName)
    const zielAbs = path.resolve(ziel)
    // Zaun: Zielordner muss unter dem Repo liegen (Vergleich mit Separator, s. istUnterhalb).
    if (!istUnterhalb(zielAbs, path.resolve(REPO))) {
      fehler = 'Ungueltiges Ziel.'
      stream.resume()
      return
    }
    // Kern-Steuerdateien (status.md, vorgaben.md, decisions.md, stilprofil.md) nie ueberschreiben:
    // der leitfaden-Upload schreibt mit freiem Basename direkt nach projekt/.
    if (istReserviertesZiel(zielAbs)) {
      fehler = `Der Dateiname "${zielName}" ist reserviert und kann nicht hochgeladen werden.`
      stream.resume()
      return
    }
    // Zwei Teile desselben Batches auf denselben Zielpfad wuerden mit zwei unabhaengigen
    // createWriteStream um dieselbe Datei wettlaufen und sie still gegenseitig ueberschreiben.
    if (zielPfade.has(zielAbs)) {
      fehler = `Mehrere ausgewaehlte Dateien heissen "${zielName}" — bitte eindeutige Dateinamen verwenden.`
      stream.resume()
      return
    }
    zielPfade.add(zielAbs)
    fs.mkdirSync(conf.dir, { recursive: true })
    const out = fs.createWriteStream(ziel)
    // Ein Schreibvorgang: auf sein Ende (Flush) warten, damit wir nie Erfolg melden, bevor die Datei
    // vollstaendig auf der Platte liegt. fileSize-Limit und Schreibfehler brechen ihn sauber ab.
    const vorgang = (async () => {
      let ueberLimit = false
      stream.on('limit', () => {
        ueberLimit = true
      })
      stream.pipe(out)
      await finished(out) // wirft bei Schreibfehler (out.on('error'))
      if (ueberLimit) {
        // Teildatei verwerfen — sie waere stumm abgeschnitten und duerfte nie als "ok" gelten.
        await fsp.rm(ziel, { force: true }).catch(() => {})
        throw new Error(
          `Datei "${zielName}" ueberschreitet das Limit von ${Math.round(MAX_DATEI / 1024 / 1024)} MB.`,
        )
      }
      gespeichert.push(P.rel(ziel))
      geschriebenAbs.push(ziel)
    })()
    schreibvorgaenge.push(vorgang)
  })

  bb.on('close', async () => {
    try {
      await Promise.all(schreibvorgaenge)
    } catch (e) {
      await rollback()
      return antworte(400, { fehler: String(e?.message || e) })
    }
    if (fehler) {
      await rollback()
      return antworte(400, { fehler })
    }
    broadcast({ kanal: 'zustand', ...(await zustandKompakt()) })
    antworte(200, { ok: true, gespeichert })
  })
  bb.on('error', (e) => antworte(500, { fehler: String(e?.message || e) }))
  req.pipe(bb)
}

/**
 * Liefert die aktuell abgelegten Dateien EINER Upload-Art (Name + Groesse) -- Grundlage der
 * Datei-Uebersicht (Befund E-1: der Upload warf seine Erfolgsantwort bislang weg, der Mensch sah nie,
 * WELCHE Dateien WO liegen). `null`, wenn `kind` unbekannt ist.
 *
 * "leitfaden" zeigt auf die Projektwurzel, in der auch die Kern-Steuerdateien (status.md, vorgaben.md,
 * decisions.md, stilprofil.md) und etliche Unterordner (chapters/, research/, sources/, ...) liegen.
 * Diese Liste zeigt darum bewusst NUR Dateien DIREKT in diesem Ordner (keine Rekursion -- Unterordner
 * gehoeren anderen Upload-Arten oder dem Schreibsystem selbst) und schliesst reservierte
 * Kern-Steuerdateien ueber denselben Zaun aus, den auch der Upload selbst nutzt (istReserviertesZiel)
 * -- sonst boete die Liste an, eine Kern-Steuerdatei zu "loeschen", obwohl sie nie ein Upload war.
 */
async function listeUploads(kind) {
  const conf = UPLOAD_KINDS[kind]
  if (!conf) return null

  if (conf.fixedName) {
    // csl/referenz: hoechstens EINE feste Datei je Art.
    const ziel = path.join(conf.dir, conf.fixedName)
    try {
      const s = await fsp.stat(ziel)
      return s.isFile() ? [{ name: conf.fixedName, groesse: s.size }] : []
    } catch {
      return []
    }
  }

  let eintraege
  try {
    eintraege = await fsp.readdir(conf.dir, { withFileTypes: true })
  } catch {
    return [] // Ordner existiert noch nicht -- schlicht noch keine Uploads, kein Fehler.
  }
  const out = []
  for (const e of eintraege) {
    if (!e.isFile()) continue // keine Unterordner (bei "leitfaden" u.a. chapters/, research/, ...)
    if (e.name.startsWith('.')) continue
    if (!conf.ext.includes(path.extname(e.name).toLowerCase())) continue
    const zielAbs = path.resolve(path.join(conf.dir, e.name))
    if (istReserviertesZiel(zielAbs)) continue // Kern-Steuerdatei nie als Upload zeigen
    const s = await fsp.stat(zielAbs).catch(() => null)
    if (!s) continue
    out.push({ name: e.name, groesse: s.size })
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'de'))
  return out
}

/**
 * Loescht eine zuvor hochgeladene Datei einer Upload-Art wieder. Reine Entscheidungsfunktion (kein
 * Response-Objekt): liefert `{ code, body }`, die aufrufende Route reicht das unveraendert durch.
 *
 * Traegt dieselben Zaeune wie der Upload selbst (istUnterhalb/istReserviertesZiel) und zusaetzlich
 * eine eigene, strengere Regel: `name` wird NIE als Pfad-Fragment interpretiert. Ein echter,
 * hochgeladener Dateiname traegt nie einen Verzeichnistrenner (busboy speichert oben immer unter
 * path.basename()) -- ein Name mit "/" oder "\" (auch erst nach Prozent-Dekodierung sichtbar, wie bei
 * "..%2f") ist darum niemals ein legitimer Loeschwunsch, sondern immer ein Ausbruchsversuch. Ohne
 * dieses striktere "kein Trenner erlaubt" koennte z.B. "sources/wichtige-quelle.pdf" ueber die
 * "leitfaden"-Art (deren Ziel die Projektwurzel ist, also sources/ mit einschliesst) eine Quelle
 * loeschen, OHNE durch die CITABLE-Sperre unten zu laufen -- die pruefte nur beim `kind: "quelle"`.
 */
async function loescheUpload({ kind, name }) {
  const conf = UPLOAD_KINDS[kind]
  if (!conf) return { code: 400, body: { fehler: `unbekannter Upload-Typ: ${kind}` } }

  if (typeof name !== 'string' || !name.trim()) {
    return { code: 400, body: { fehler: 'Es wurde kein Dateiname angegeben.' } }
  }
  const roh = name.trim()

  let dekodiert
  try {
    dekodiert = decodeURIComponent(roh)
  } catch {
    dekodiert = roh // fehlerhaftes Prozent-Encoding -> als literalen Text weiterbehandeln
  }

  if (
    path.isAbsolute(roh) ||
    path.isAbsolute(dekodiert) ||
    /[\\/]/.test(roh) ||
    /[\\/]/.test(dekodiert) ||
    dekodiert === '.' ||
    dekodiert === '..'
  ) {
    return { code: 403, body: { fehler: 'Ungueltiges Ziel.' } }
  }

  if (conf.fixedName && dekodiert !== conf.fixedName) {
    return {
      code: 400,
      body: { fehler: `Fuer "${conf.label}" gibt es nur die Datei "${conf.fixedName}" zum Loeschen.` },
    }
  }
  const zielName = conf.fixedName || dekodiert
  const zielAbs = path.resolve(path.join(conf.dir, zielName))
  // Zaun: Ziel muss unter dem Repo liegen -- wie beim Upload (Vergleich mit Separator, s. istUnterhalb).
  if (!istUnterhalb(zielAbs, path.resolve(REPO))) {
    return { code: 403, body: { fehler: 'Ungueltiges Ziel.' } }
  }
  if (istReserviertesZiel(zielAbs)) {
    return {
      code: 403,
      body: { fehler: `Der Dateiname "${zielName}" ist reserviert und kann nicht geloescht werden.` },
    }
  }
  if (!conf.ext.includes(path.extname(zielName).toLowerCase())) {
    return {
      code: 400,
      body: { fehler: `Diese Datei-Endung ist fuer "${conf.label}" nicht vorgesehen.` },
    }
  }

  let stat
  try {
    stat = await fsp.stat(zielAbs)
  } catch {
    stat = null
  }
  if (!stat || !stat.isFile()) {
    return { code: 404, body: { fehler: 'Diese Datei existiert nicht (mehr).' } }
  }

  // Zitations-Gesetz: eine Quelle, die im Register als zitierfaehig steht, darf nicht verschwinden,
  // solange sie zitierfaehig ist -- sonst haengen Belege ploetzlich an einer nicht mehr vorhandenen
  // Datei. Nur lesend geprueft (P.readQuellen()); das Register selbst wird hier nie geschrieben.
  if (kind === 'quelle') {
    const { register } = await P.readQuellen()
    const citable = register.find((r) => r.datei === zielName && r.status === 'CITABLE')
    if (citable) {
      return {
        code: 409,
        body: {
          fehler:
            `Diese Datei ist im Quellen-Register als zitierfaehig (CITABLE) eingetragen ` +
            `(Schluessel "${citable.key || zielName}"). Sie darf nach dem Zitations-Gesetz nicht ` +
            `geloescht werden, solange sie zitierfaehig ist -- sonst haengen Belege an einer Datei, ` +
            `die es nicht mehr gibt. Setze den Status im Quellen-Register erst zurueck, falls du ` +
            `diese Quelle wirklich entfernen willst.`,
        },
      }
    }
  }

  await fsp.rm(zielAbs, { force: true })
  return { code: 200, body: { ok: true } }
}

// ---------------------------------------------------------------- Server-Bau

/**
 * Baut HTTP-Server + WebSocket-Server, ohne zu lauschen. So kann ein Test die Anfrage-Behandlung
 * gegen einen Ephemeral-Port fahren, ohne die echte Orchestrator-Sperre oder den Betriebsport
 * anzufassen. Der WebSocket-Server prueft die Herkunft schon beim Handshake.
 */
export function erstelleServer() {
  const server = http.createServer(handhabeAnfrage)
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    // Nur der eigene lokale Ursprung darf den Live-Stream (voller Projektzustand) empfangen —
    // sonst koennte eine fremde Webseite mitlesen. Fremde Origins mit 403 abweisen.
    verifyClient: (info, cb) => {
      if (istErlaubteHerkunft({ origin: info.origin, host: info.req.headers.host }, PORT)) cb(true)
      else cb(false, 403, 'Anfrage von fremdem Ursprung abgelehnt.')
    },
  })
  wss.on('connection', async (ws) => {
    clients.add(ws)
    ws.on('close', () => clients.delete(ws))
    ws.on('error', () => clients.delete(ws))
    // Beim Verbinden: aktueller Zustand + der bisherige Live-Verlauf des aktiven Laufs als KOPIE aus
    // dem Motor (jedes Ereignis traegt sein seq). So verliert ein Reload mitten im Lauf den Verlauf
    // nicht, und der Client kann Historie- und Live-Ereignisse anhand von seq deduplizieren.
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
  return { server, wss }
}

// ---------------------------------------------------------------- Start (nur als Hauptmodul)

/**
 * Warnt, falls ANTHROPIC_API_KEY in der Umgebung liegt. Ein gesetzter Schluessel ueberschattet den
 * Abo-OAuth-Login des SDK und stellt still auf API-Billing um — der Nutzer bezahlt dann pro Token,
 * ohne es zu merken. Wir loeschen die Variable NICHT (das waere uebergriffig und koennte einen
 * bewusst gewaehlten API-Betrieb sabotieren), sondern machen nur laut darauf aufmerksam.
 * Rueckgabe: true, wenn ein Schluessel gesetzt war (fuer Test/Assertion).
 */
export function warneBeiApiKey(env = process.env) {
  if (!env.ANTHROPIC_API_KEY) return false
  console.warn(
    `\n  WARNUNG: ANTHROPIC_API_KEY ist gesetzt.\n` +
      `  Das ueberschattet den Abo-OAuth-Login und stellt still auf API-Billing um (Abrechnung pro Token).\n` +
      `  Willst du ueber dein Abo arbeiten, entferne die Variable aus der Umgebung und starte neu.\n`,
  )
  return true
}

/** Erwirbt die Sperre, raeumt auf und lauscht — die vollen Betriebs-Nebenwirkungen. */
async function starteServer() {
  warneBeiApiKey()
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

  const { server } = erstelleServer()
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

  // Nur an Loopback (127.0.0.1) binden: der Server ist ein lokales Werkzeug und darf nicht auf allen
  // Netzwerk-Interfaces (0.0.0.0) erreichbar sein. Der WebSocket-Server haengt am selben http.Server.
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`\n  Schreibsystem-Cockpit laeuft.`)
    console.log(`  Oeffne im Browser:  http://localhost:${PORT}\n`)
  })
}

// Nur beim direkten Start (npm start) hochfahren; beim Import aus einem Test nicht.
const istHauptmodul = import.meta.url === pathToFileURL(process.argv[1] || '').href
if (istHauptmodul) {
  await starteServer()
}
