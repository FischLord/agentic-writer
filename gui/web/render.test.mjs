/**
 * Render-Test der Oberflaeche ohne echten Browser. Laedt das echte index.html in eine
 * DOM-Umgebung (linkedom), stubbt die Browser-Globals, importiert app.js und speist einen
 * realistischen Zustand ein. Prueft, dass app.js fehlerfrei rendert und die richtigen Dinge zeigt.
 *
 * Deckt die Render-Pfade ab, die im echten Browser sonst nur per Augenschein geprueft wuerden:
 * Setup-Fuehrung, Tore, Kapitelzeilen, Quellen-Ampel, Tor-Wartezustand, Diskrepanz-Banner.
 */
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseHTML } from 'linkedom'

const here = path.dirname(fileURLToPath(import.meta.url))
let dom, letzterWS, gesendete

before(async () => {
  const html = fs.readFileSync(path.join(here, 'index.html'), 'utf8')
  const { document, window } = parseHTML(`<!DOCTYPE html><html><body>${extractBody(html)}</body></html>`)
  dom = document
  gesendete = []

  global.document = document
  global.window = window
  global.location = { host: 'localhost:4173' }
  global.alert = (m) => gesendete.push({ alert: m })
  global.localStorage = {
    _s: {},
    getItem(k) { return this._s[k] ?? null },
    setItem(k, v) { this._s[k] = v },
  }
  global.fetch = async () => ({ ok: true, json: async () => ({}) })
  global.FormData = class { append() {} }
  global.WebSocket = class {
    constructor() { letzterWS = this; this.readyState = 1 }
    send() {}
    close() {}
  }
  if (!document.documentElement.dataset) {
    Object.defineProperty(document.documentElement, 'dataset', { value: {}, writable: true })
  }

  await import('./app.js')
})

function extractBody(html) {
  const m = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html)
  return m ? m[1].replace(/<script[\s\S]*?<\/script>/gi, '') : html
}

function speise(zustand) {
  letzterWS.onmessage({ data: JSON.stringify({ kanal: 'zustand', ...zustand }) })
}

const leererProjekt = () => ({
  status: { vorhanden: true, phase: 'SETUP', tore: [1, 2, 3, 4].map((n) => ({ nummer: n, freigegeben: false, datum: null })), setup: [], kapitel: [], naechsterSchritt: null, warnungen: [] },
  quellen: { dateien: [], anzahlDateien: 0, register: [], anzahlRegister: 0, citable: 0, nachStatus: {}, verwaisteDateien: [], fehlendeDateien: [], citableOhneDatei: [] },
  claims: { claims: [], anzahl: 0, nachStatus: {} },
  kapitelDateien: [],
  gliederung: { vorhanden: false, kapitel: [], raw: null },
  reviews: [], plaene: [], builds: [], setup: { vorgaben: false, stilprofil: false, csl: false, referenceDocx: false, stilreferenzen: [], forschungsfrage: false, gliederung: false },
  abgleich: [], projektPfad: 'projekt',
})

test('leerer Zustand: fuehrt ins Setup, keine JS-Fehler', () => {
  speise({ projekt: leererProjekt(), runs: [] })
  assert.match(dom.getElementById('kopf-phase').textContent, /Einrichtung/)
  // Nächster Schritt empfiehlt Vorgaben einlesen
  assert.match(dom.getElementById('naechster-schritt-text').textContent, /Leitfaden|Vorgaben/i)
  // Vier Tore, alle offen
  assert.equal(dom.querySelectorAll('#tore li').length, 4)
  // Setup-Karte sichtbar
  assert.notEqual(dom.getElementById('setup-karte').style.display, 'none')
})

test('reicher Zustand: Kapitel, Quellen, freigegebene Tore', () => {
  const p = leererProjekt()
  p.status.phase = 'KAPITEL'
  p.status.tore = [
    { nummer: 1, freigegeben: true, datum: '2026-07-17' },
    { nummer: 2, freigegeben: true, datum: '2026-07-17' },
    { nummer: 3, freigegeben: false, datum: null },
    { nummer: 4, freigegeben: false, datum: null },
  ]
  p.setup = { vorgaben: true, stilprofil: true, csl: true, referenceDocx: false, stilreferenzen: ['alt.pdf'], forschungsfrage: true, gliederung: true }
  p.gliederung = { vorhanden: true, kapitel: [{ nummer: 1, titel: 'Einleitung' }, { nummer: 2, titel: 'Theorie' }, { nummer: 3, titel: 'Diskussion' }], raw: '' }
  p.kapitelDateien = [{ datei: '02-theorie.md', pfad: 'projekt/chapters/02-theorie.md', nummer: 2, titel: 'Theorie', woerter: 1200, anker: ['K02-C01', 'K02-C02'], zitate: ['mueller2020'] }]
  p.status.kapitel = [{ kapitel: '2', claimPlan: 'ok', geschrieben: 'ok', geprueft: 'ok', freigegeben: '—' }]
  p.quellen = { dateien: ['a.pdf', 'b.pdf'], anzahlDateien: 2, register: [{ key: 'mueller2020', autor: 'Müller', jahr: '2020', titel: 'Growth Mindset', status: 'CITABLE', datei: 'a.pdf', dateiVorhanden: true }], anzahlRegister: 1, citable: 1, nachStatus: { CITABLE: 1 }, verwaisteDateien: ['b.pdf'], fehlendeDateien: [], citableOhneDatei: [] }
  speise({ projekt: p, runs: [] })

  assert.match(dom.getElementById('kopf-phase').textContent, /Kapitel/)
  // Zwei freigegebene Tore zeigen Haken
  assert.equal(dom.querySelectorAll('#tore li.frei').length, 2)
  // Kapitelzeilen: 3 aus Gliederung
  assert.equal(dom.querySelectorAll('.kapitel-zeile').length, 3)
  // Quellen-Ampel zeigt 1 zitierfähig
  assert.match(dom.getElementById('quellen-ampel').textContent, /1.*zitierfähig/s)
  // Verwaiste PDF wird gelistet
  assert.match(dom.getElementById('quellen-liste').textContent, /b\.pdf/)
})

test('Diskrepanz-Banner erscheint bei Abgleich-Befunden', () => {
  const p = leererProjekt()
  p.abgleich = [
    { art: 'fehler', text: 'CITABLE ohne Datei: mueller2020' },
    { art: 'hinweis', text: '2 PDFs noch nicht gesichtet', aktion: 'scan-quellen' },
  ]
  speise({ projekt: p, runs: [] })
  const box = dom.getElementById('abgleich')
  assert.equal(box.hidden, false)
  assert.match(box.textContent, /CITABLE ohne Datei/)
  assert.equal(dom.querySelectorAll('.abgleich-zeile').length, 2)
})

test('Lauf am Tor: Tor-Box erscheint mit Frage und Knoepfen', () => {
  const p = leererProjekt()
  p.plaene = [{ datei: 'kapitel-03.md', pfad: 'projekt/planning/argumentation/kapitel-03.md', kapitel: 3 }]
  const runs = [{ id: 'run_1', art: 'kapitel', titel: 'Kapitel 3', kapitel: 3, zustand: 'WARTET_AUF_TOR', tor: 3, torFrage: 'Bitte den Argumentationsplan freigeben.', sessionId: 's1' }]
  speise({ projekt: p, runs })
  const torBox = dom.getElementById('tor-box')
  assert.equal(torBox.hidden, false)
  assert.match(dom.getElementById('tor-frage').textContent, /Argumentationsplan/)
  assert.equal(dom.getElementById('tor-marke').textContent, 'TOR 3')
  // Alle drei Knöpfe da (freigeben / ablehnen / besprechen)
  assert.ok(dom.getElementById('tor-frei'))
  assert.ok(dom.getElementById('tor-ablehnen'))
  assert.ok(dom.getElementById('tor-besprechen'))
  // Dokument-Knopf zum Plan
  assert.match(dom.getElementById('tor-dokumente').textContent, /Argumentationsplan ansehen/)
})

test('laufender Zustand: Puls-Status, keine Tor-Box', () => {
  const p = leererProjekt()
  const runs = [{ id: 'run_2', art: 'scan-quellen', titel: 'Quellen sichten', zustand: 'LAEUFT', tor: null }]
  speise({ projekt: p, runs })
  assert.equal(dom.getElementById('tor-box').hidden, true)
  assert.match(dom.getElementById('buehne-status').textContent, /arbeitet/)
})

test('gescheiterter Lauf wird sichtbar (nicht spurlos verschwunden)', () => {
  const p = leererProjekt()
  const runs = [{ id: 'run_f', art: 'kapitel', titel: 'Kapitel 3', kapitel: 3, zustand: 'FEHLER', fehler: 'Der Server wurde beendet, waehrend dieser Lauf arbeitete.', tor: null }]
  speise({ projekt: p, runs })
  // Kein aktiver Lauf, aber der Fehler muss in der Buehne erscheinen
  assert.match(dom.getElementById('buehne-titel').textContent, /Kapitel 3/)
  assert.match(dom.getElementById('verlauf').textContent, /nicht abgeschlossen|beendet/)
})

test('unlesbares status.md: Phase "unklar" statt geraten', () => {
  const p = leererProjekt()
  p.status.phase = null
  p.status.warnungen = ['Die aktuelle Phase liess sich aus status.md nicht lesen.']
  p.abgleich = [{ art: 'lesefehler', text: p.status.warnungen[0] }]
  speise({ projekt: p, runs: [] })
  assert.match(dom.getElementById('kopf-phase').textContent, /unklar/)
})
