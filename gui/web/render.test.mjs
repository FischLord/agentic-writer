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

/** Simuliert ein Live-Verlaufs-Ereignis auf dem 'lauf'-Kanal (optional mit seq). */
function laufEreignis(ev) {
  letzterWS.onmessage({ data: JSON.stringify({ kanal: 'lauf', ...ev }) })
}

/** Simuliert die Verlauf-Historie-Nachricht nach (Re)Connect. */
function verlaufHistorie(runId, ereignisse) {
  letzterWS.onmessage({ data: JSON.stringify({ kanal: 'verlauf-historie', runId, ereignisse }) })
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

// Regressionstest (Nutzer-Feedback): die Einrichtung-Zeilen wirkten "unstrukturiert" -- jedes
// Upload-Feld/jeder Aktions-Knopf war nur so breit wie sein eigener Text, keine gemeinsame Spalte.
// Label/Hinweis und Aktionen muessen in zwei getrennten, konsistent benannten Bloecken stehen, und
// jede Zeile mit Aktionen muss dieselbe Aktions-Klasse tragen (Grundlage der festen CSS-Breite).
test('Einrichtung-Zeilen: Label/Hinweis und Aktionen sind getrennte Bloecke mit konsistenter Struktur', () => {
  speise({ projekt: leererProjekt(), runs: [] })
  const zeilen = [...dom.querySelectorAll('#setup li')]
  assert.ok(zeilen.length >= 4)
  for (const zeile of zeilen) {
    const info = zeile.querySelector('.checkliste-info')
    assert.ok(info, 'jede Zeile braucht einen .checkliste-info-Block fuer Label/Hinweis')
    if (zeile.classList.contains('offen')) {
      const aktionen = zeile.querySelector('.checkliste-aktionen')
      assert.ok(aktionen, 'jede offene Zeile braucht einen .checkliste-aktionen-Block (feste Breite via CSS)')
      assert.ok(!info.contains(aktionen), 'Aktionen duerfen nicht innerhalb von info liegen')
    }
  }
})

// Regressionstest (Nutzer-Feedback): Gedankenstriche ("—") in der Oberflaeche stoeren extrem und
// sollen ueberall verschwinden. Stichprobe ueber mehrere Zustaende/Bildschirme hinweg.
test('Kein Gedankenstrich (—) im sichtbaren Text ueber mehrere Zustaende hinweg', () => {
  const p = leererProjekt()
  p.status.tore = [
    { nummer: 1, freigegeben: true, datum: '2026-07-15' },
    { nummer: 2, freigegeben: true, datum: '2026-07-16' },
    { nummer: 3, freigegeben: false, datum: null },
    { nummer: 4, freigegeben: false, datum: null },
  ]
  p.gliederung = { vorhanden: true, kapitel: [{ nummer: 1, titel: 'Ein langer Roter-Faden-Satz', titelKurz: 'Grundlagen' }], raw: '' }
  p.kapitelDateien = [{ datei: '01-grundlagen.md', pfad: 'projekt/chapters/01-grundlagen.md', nummer: 1, titel: 'Grundlagen', woerter: 10, anker: [], zitate: [] }]
  const runs = [{ id: 'run_x', art: 'kapitel', titel: 'Kapitel 3', kapitel: 3, zustand: 'WARTET_AUF_TOR', tor: 3, torFrage: 'Bitte pruefen.' }]
  p.plaene = [{ datei: 'kapitel-03.md', pfad: 'projekt/planning/argumentation/kapitel-03.md', kapitel: 3 }]
  speise({ projekt: p, runs })
  assert.ok(!dom.body.textContent.includes('—'), 'kein Gedankenstrich im sichtbaren Text')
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

// Regressionstest zu Befund 2 (Frontend-Review): Text und Knopf der "Naechster Schritt"-Karte
// kamen frueher aus zwei unabhaengigen Quellen (status.md-Freitext bevorzugt fuer den Text, immer
// die berechnete Empfehlung fuer den Knopf) -- sie konnten auseinanderlaufen, ohne dass irgendwas
// das prueft. Jetzt kommen beide IMMER aus derselben berechneten Empfehlung.
test('Naechster-Schritt-Karte: Text und Knopf stammen aus derselben Empfehlung, nicht aus widersprechendem status.md-Text', () => {
  const p = leererProjekt()
  p.status.naechsterSchritt = 'Kapitel 3: Argumentationsplan liegt vor und wartet auf TOR 3.' // widerspricht der berechneten Empfehlung unten
  p.status.tore = [
    { nummer: 1, freigegeben: true, datum: '2026-07-15' },
    { nummer: 2, freigegeben: true, datum: '2026-07-16' },
    { nummer: 3, freigegeben: false, datum: null },
    { nummer: 4, freigegeben: false, datum: null },
  ]
  p.setup = { vorgaben: true, stilprofil: true, csl: false, referenceDocx: false, stilreferenzen: ['a.md'], forschungsfrage: true, gliederung: true }
  p.quellen = { dateien: ['a.pdf'], anzahlDateien: 1, register: [], anzahlRegister: 0, citable: 0, nachStatus: {}, verwaisteDateien: ['a.pdf'], fehlendeDateien: [], citableOhneDatei: [] }
  speise({ projekt: p, runs: [] })

  const text = dom.getElementById('naechster-schritt-text').textContent
  assert.ok(!text.includes('TOR 3'), 'darf nicht den widersprechenden status.md-Text zeigen')
  assert.match(text, /Sichtung/i, 'muss die tatsaechlich berechnete Empfehlung zeigen (verwaiste PDF wartet auf Sichtung)')
  assert.match(dom.getElementById('naechster-schritt-knopf').textContent, /Quellen sichten/, 'der Knopf muss zur angezeigten Empfehlung passen')
})

// Regressionstest zu Befund 1 (Frontend-Review): eine Kapitelzeile mit BEIDEN Knoepfen
// ("Lesen" und "Ueberarbeiten", nur sichtbar wenn kein Lauf aktiv ist) quetschte Titel und
// Wortzahl auf 1-2 Zeichen zusammen, weil Punkte und Knoepfe als lose Geschwister direkt in
// .kapitel-zeile standen. Titel/Meta und die Aktions-Gruppe muessen getrennte Layout-Bloecke
// sein (.kapitel-info vs. .kapitel-aktionen), damit die Aktionen bei Platzmangel gemeinsam
// umbrechen koennen, statt den Titel zu verdraengen.
// Regressionstest zu Befund 5 (Frontend-Review): die Sidebar zeigte ueberall den vollen
// Roter-Faden-Satz statt eines kurzen Titels. Ist ein titelKurz vorhanden, muss er die primaere
// Bezeichnung sein (der volle Satz bleibt nur noch als Tooltip erreichbar).
test('Kapitel-Zeile zeigt titelKurz als primaere Bezeichnung, vollen Satz nur als Tooltip', () => {
  const p = leererProjekt()
  p.gliederung = { vorhanden: true, kapitel: [{ nummer: 1, titel: 'Ein sehr langer Roter-Faden-Satz als Kapitelname', titelKurz: 'Grundlagen' }], raw: '' }
  speise({ projekt: p, runs: [] })

  const titelEl = dom.querySelector('.kapitel-titel')
  assert.equal(titelEl.textContent, 'Grundlagen', 'der kurze Arbeitstitel muss angezeigt werden, nicht der volle Satz')
  assert.equal(titelEl.title, 'Ein sehr langer Roter-Faden-Satz als Kapitelname', 'der volle Satz bleibt als Tooltip abrufbar')
})

test('Kapitel-Zeile mit Lesen+Ueberarbeiten: Titel/Meta und Aktions-Gruppe sind getrennte Bloecke', () => {
  const p = leererProjekt()
  p.gliederung = { vorhanden: true, kapitel: [{ nummer: 1, titel: 'Ein sehr langer Roter-Faden-Satz als Kapitelname' }], raw: '' }
  p.kapitelDateien = [{ datei: '01-kap.md', pfad: 'projekt/chapters/01-kap.md', nummer: 1, titel: 'Kap', woerter: 83, anker: ['K01-C01'], zitate: [] }]
  p.status.kapitel = [{ kapitel: '1', claimPlan: 'ok', geschrieben: 'ok', geprueft: 'ok', freigegeben: '—' }]
  speise({ projekt: p, runs: [] }) // kein aktiver Lauf -> "Ueberarbeiten" ist sichtbar

  const zeile = dom.querySelector('.kapitel-zeile')
  const info = zeile.querySelector('.kapitel-info')
  const aktionen = zeile.querySelector('.kapitel-aktionen')
  assert.ok(info, '.kapitel-info muss existieren')
  assert.ok(aktionen, '.kapitel-aktionen muss existieren')
  // Titel/Wortzahl duerfen NICHT in derselben Gruppe wie die Knoepfe liegen.
  assert.notEqual(info, aktionen, 'info und aktionen sind unterschiedliche Elemente')
  assert.ok(!info.contains(aktionen), 'aktionen liegt nicht innerhalb von info')
  assert.equal(aktionen.querySelectorAll('.kapitel-knopf').length, 2, 'beide Knoepfe (Lesen, Ueberarbeiten) stecken in der Aktions-Gruppe, nicht lose in der Zeile')
  assert.ok(aktionen.querySelector('.kapitel-punkte'), 'die Fortschrittspunkte stecken in derselben Aktions-Gruppe wie die Knoepfe')
  assert.ok(!aktionen.contains(info), 'Titel/Meta duerfen nicht innerhalb der Aktions-Gruppe liegen')
})

// Regressionstest zu Befund 4 (Frontend-Review): der "geprueft"-Punkt zeigte frueher fuer JEDEN
// nicht-leeren status.md-Text denselben gruenen Punkt -- ein BLOCKED-Pruefbericht sah optisch
// identisch aus wie ein bestandener. Jetzt wird er aus den echten Pruefberichten (p.reviews)
// berechnet, derselben Datenquelle, die der Server fuer die TOR-4-Entscheidung nutzt.
test('Kapitel-Punkte: BLOCKED-Pruefbericht zeigt Warnfarbe, nicht denselben gruenen Punkt wie ein bestandener', () => {
  const p = leererProjekt()
  p.gliederung = { vorhanden: true, kapitel: [{ nummer: 1, titel: 'Eins' }, { nummer: 2, titel: 'Zwei' }], raw: '' }
  p.kapitelDateien = [
    { datei: '01-eins.md', pfad: 'projekt/chapters/01-eins.md', nummer: 1, titel: 'Eins', woerter: 10, anker: [], zitate: [] },
    { datei: '02-zwei.md', pfad: 'projekt/chapters/02-zwei.md', nummer: 2, titel: 'Zwei', woerter: 10, anker: [], zitate: [] },
  ]
  p.status.kapitel = [
    { kapitel: '1', claimPlan: 'ok', geschrieben: 'ok', geprueft: 'BLOCKED (kritischer-gutachter)', freigegeben: '—' },
    { kapitel: '2', claimPlan: 'ok', geschrieben: 'ok', geprueft: 'ok', freigegeben: '—' },
  ]
  p.reviews = [
    { kapitel: 1, urteil: 'BLOCKED', rolle: 'kritischer-gutachter' },
    { kapitel: 2, urteil: 'OK', rolle: 'zitations-pruefer' },
  ]
  speise({ projekt: p, runs: [] })

  const zeilen = [...dom.querySelectorAll('.kapitel-zeile')]
  const punkteEins = zeilen[0].querySelectorAll('.kapitel-punkte .punkt')
  const punkteZwei = zeilen[1].querySelectorAll('.kapitel-punkte .punkt')
  assert.ok(punkteEins[2].classList.contains('blockiert'), 'Kapitel 1 (BLOCKED) muss den Warn-Punkt zeigen')
  assert.ok(!punkteEins[2].classList.contains('an'), 'der Warn-Punkt darf nicht zusaetzlich als "an" (bestanden) gelten')
  assert.ok(punkteZwei[2].classList.contains('an'), 'Kapitel 2 (OK) zeigt weiterhin den bestandenen gruenen Punkt')
  assert.ok(!punkteZwei[2].classList.contains('blockiert'))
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

// Regressionstest zu Befund 3 (Frontend-Review): die Fehlerkarte darf nur noch die
// Klartext-Anzeige (fehlerAnzeige) zeigen, nie das rohe fehler-Feld (kann interne Bug-IDs wie
// "siehe B-1" oder Systembegriffe wie "Token-Budget" tragen).
test('gescheiterter Lauf zeigt fehlerAnzeige, nie das rohe fehler-Feld', () => {
  const p = leererProjekt()
  const runs = [{
    id: 'run_jargon', art: 'kapitel', titel: 'Kapitel 5', kapitel: 5, zustand: 'FEHLER',
    fehler: 'Abgebrochen: Token-Budget fuer einen einzelnen Zug ueberschritten (5.2 Mio.). Vermutlich eine Oszillationsschleife (siehe B-1).',
    fehlerAnzeige: 'Der Schritt lief ungewöhnlich lange und wurde vorsorglich abgebrochen (vermutlich eine Endlosschleife, kein inhaltlicher Fehler). Du kannst es erneut versuchen.',
    tor: null,
  }]
  speise({ projekt: p, runs })
  const text = dom.getElementById('verlauf').textContent
  assert.match(text, /ungewöhnlich lange/)
  assert.ok(!text.includes('B-1'), 'die interne Bug-ID darf nicht in der Oberflaeche erscheinen')
  assert.ok(!text.includes('Token-Budget'), 'der Systembegriff darf nicht in der Oberflaeche erscheinen')
})

// Regressionstest zu Befund 3: dieselbe Klartext-Pflicht gilt schon, waehrend der Lauf noch aktiv
// ist -- die "v-verstoss"-Live-Zeile zeigte zuvor m.text (roh) statt einer Klartext-Variante.
test('Live-Fehlerereignis waehrend des Laufs zeigt anzeige, nie m.text', () => {
  const p = leererProjekt()
  const runsAktiv = [{ id: 'run_live', art: 'kapitel', titel: 'Kapitel 6', kapitel: 6, zustand: 'LAEUFT', tor: null }]
  speise({ projekt: p, runs: runsAktiv })
  laufEreignis({
    seq: 1, art: 'fehler', runId: 'run_live',
    text: 'dieselbe Aktion (Edit:projekt/research/claim-register.csv) wiederholte sich 6x in den letzten 24 Werkzeugaufrufen',
    anzeige: 'Der Schritt lief ungewöhnlich lange und wurde vorsorglich abgebrochen (vermutlich eine Endlosschleife, kein inhaltlicher Fehler). Du kannst es erneut versuchen.',
  })
  const text = dom.getElementById('verlauf').textContent
  assert.match(text, /ungewöhnlich lange/)
  assert.ok(!text.includes('Werkzeugaufrufen'), 'der Systembegriff darf nicht in der Oberflaeche erscheinen')
  assert.ok(!text.includes('claim-register.csv'), 'der rohe Dateipfad darf nicht in der Oberflaeche erscheinen')
})

test('unlesbares status.md: Phase "unklar" statt geraten', () => {
  const p = leererProjekt()
  p.status.phase = null
  p.status.warnungen = ['Die aktuelle Phase liess sich aus status.md nicht lesen.']
  p.abgleich = [{ art: 'lesefehler', text: p.status.warnungen[0] }]
  speise({ projekt: p, runs: [] })
  assert.match(dom.getElementById('kopf-phase').textContent, /unklar/)
})

// Regressionstest zu Finding 2: ein Lauf, der WAEHREND einer Verbindungstrennung zu Ende geht,
// darf seinen unvollstaendigen Live-Verlauf nicht als Rest unter "Bereit" stehenlassen.
test('Reconnect: unvollstaendiger Verlauf eines zwischenzeitlich beendeten Laufs wird zurueckgesetzt', () => {
  const p = leererProjekt()
  const runs = [{ id: 'run_reconnect', art: 'kapitel', titel: 'Kapitel 9', kapitel: 9, zustand: 'LAEUFT', tor: null }]
  speise({ projekt: p, runs })
  laufEreignis({ seq: 1, art: 'text', text: 'Zwischenstand-waehrend-verbunden', runId: 'run_reconnect' })
  assert.match(dom.getElementById('verlauf').textContent, /Zwischenstand-waehrend-verbunden/)

  // Verbindung faellt aus, der Lauf wird in der Zwischenzeit fertig. Der naechste zustand-Broadcast
  // (nach Reconnect) fuehrt "run_reconnect" nicht mehr als LAEUFT/WARTET_AUF_TOR.
  speise({ projekt: leererProjekt(), runs: [] })
  assert.equal(dom.getElementById('buehne-titel').textContent, 'Bereit')
  assert.ok(
    !dom.getElementById('verlauf').textContent.includes('Zwischenstand-waehrend-verbunden'),
    'unvollstaendiger Alt-Verlauf darf nicht unter "Bereit" stehenbleiben',
  )
})

// Regressionstest zu Finding 7 (Reconnect-Protokoll): verlauf-historie plus nachfolgende
// Live-Ereignisse sind per seq idempotent -- ein per Historie bereits nachgespieltes Ereignis darf
// nicht ein zweites Mal erscheinen, ein neueres schon.
test('Reconnect-Dedupe: verlauf-historie plus Live-Ereignisse sind per seq idempotent', () => {
  const p = leererProjekt()
  const runs = [{ id: 'run_seq', art: 'kapitel', titel: 'Kapitel 5', kapitel: 5, zustand: 'LAEUFT', tor: null }]
  speise({ projekt: p, runs })
  verlaufHistorie('run_seq', [
    { seq: 1, art: 'text', text: 'ErstesEreignis' },
    { seq: 2, art: 'text', text: 'ZweitesEreignis' },
  ])
  const verlauf = dom.getElementById('verlauf')
  assert.equal(verlauf.querySelectorAll('.v-zeile').length, 2)

  // Duplikat (seq 2 kam schon per Historie nachgespielt) -- darf nicht zusaetzlich erscheinen.
  laufEreignis({ seq: 2, art: 'text', text: 'DUPLIKAT-DARF-NICHT-ERSCHEINEN', runId: 'run_seq' })
  assert.equal(verlauf.querySelectorAll('.v-zeile').length, 2)
  assert.ok(!verlauf.textContent.includes('DUPLIKAT-DARF-NICHT-ERSCHEINEN'))

  // Neues Live-Ereignis (seq 3) wird angewendet.
  laufEreignis({ seq: 3, art: 'text', text: 'DrittesEreignis', runId: 'run_seq' })
  assert.equal(verlauf.querySelectorAll('.v-zeile').length, 3)
  assert.match(verlauf.textContent, /DrittesEreignis/)
})

// Regressionstest (HIGH): letzteSeq wurde bisher NUR global per seq dedupliziert, ohne Bezug zur
// runId. engine.mjs vergibt seq pro Lauf ab 1 neu -- beim 2. Lauf einer Sitzung traegt das erste
// Live-Ereignis seq=1, was <= dem Hochwasserstand des vorigen Laufs liegt und STUMM verworfen wurde.
// Fix: letzteSeq wird an letzteSeqRunId gebunden und bei runId-Wechsel zuerst zurueckgesetzt.
test('Lauf-Wechsel: seq=1 des NEUEN Laufs wird angezeigt, nicht als Duplikat des alten Laufs verworfen', async () => {
  const p = leererProjekt()
  // Zwei offene Kapitel, damit fuer Kapitel 2 nach Lauf A ein echter "Beginnen"-Knopf erscheint,
  // ueber den aktion() (modulintern, nicht exportiert) wie im echten Cockpit ausgeloest wird.
  p.gliederung = { vorhanden: true, kapitel: [{ nummer: 1, titel: 'Eins' }, { nummer: 2, titel: 'Zwei' }], raw: '' }

  // Lauf A: seq bis 5 inkl. lauf_ende, damit letzteSeq auf einen hohen Wert des ALTEN Laufs steht.
  const runsA = [{ id: 'run_A', art: 'kapitel', titel: 'Kapitel 1', kapitel: 1, zustand: 'LAEUFT', tor: null }]
  speise({ projekt: p, runs: runsA })
  for (let seq = 1; seq <= 4; seq++) {
    laufEreignis({ seq, art: 'text', text: `LaufA-${seq}`, runId: 'run_A' })
  }
  laufEreignis({ seq: 5, art: 'lauf_ende', runId: 'run_A' })
  assert.match(dom.getElementById('verlauf').textContent, /LaufA-4/)

  // Lauf A ist zu Ende (nicht mehr LAEUFT/WARTET_AUF_TOR) -- kein aktiver Lauf mehr.
  speise({ projekt: p, runs: [] })
  // Neuer Lauf B wird ueber den echten "Beginnen"-Knopf von Kapitel 2 gestartet (ruft intern
  // aktion({was:'kapitel', nummer:2}) auf) -- so wie im Browser, ohne app.js-Interna zu exportieren.
  const beginnenKnopf = [...dom.querySelectorAll('.kapitel-zeile')]
    .find((z) => z.textContent.includes('Zwei'))
    .querySelector('.kapitel-knopf')
  beginnenKnopf.click()
  await new Promise((r) => setTimeout(r, 0))

  const runsB = [{ id: 'run_B', art: 'kapitel', titel: 'Kapitel 2', kapitel: 2, zustand: 'LAEUFT', tor: null }]
  speise({ projekt: p, runs: runsB })

  // Erstes Live-Ereignis von Lauf B traegt wieder seq=1 (Reset pro Lauf in engine.mjs).
  laufEreignis({ seq: 1, art: 'text', text: 'LaufB-ErstesEreignis', runId: 'run_B' })
  assert.match(
    dom.getElementById('verlauf').textContent,
    /LaufB-ErstesEreignis/,
    'seq=1 eines NEUEN Laufs (andere runId) darf nicht als Duplikat des alten Laufs verworfen werden',
  )

  // Gegenprobe: ein echtes Duplikat INNERHALB desselben Laufs B (seq <= letzteSeq, gleiche runId)
  // wird weiterhin verworfen -- die Dedup-Wirkung innerhalb eines Laufs darf nicht verlorengehen.
  const anzahlVorher = dom.getElementById('verlauf').querySelectorAll('.v-zeile').length
  laufEreignis({ seq: 1, art: 'text', text: 'LaufB-DUPLIKAT-DARF-NICHT-ERSCHEINEN', runId: 'run_B' })
  assert.equal(
    dom.getElementById('verlauf').querySelectorAll('.v-zeile').length,
    anzahlVorher,
    'ein echtes Duplikat (gleiche runId, seq <= letzteSeq) muss weiterhin verworfen werden',
  )
  assert.ok(!dom.getElementById('verlauf').textContent.includes('LaufB-DUPLIKAT-DARF-NICHT-ERSCHEINEN'))
})

// Regressionstest zu Finding 3: "lese-overlay" fehlte in der Escape-Liste -- Escape schloss die
// Kapitel-Leseansicht nicht.
test('Escape schliesst die Kapitel-Leseansicht (lese-overlay)', () => {
  for (const id of ['datei-overlay', 'thema-overlay', 'ueberarbeiten-overlay']) dom.getElementById(id).hidden = true
  const overlay = dom.getElementById('lese-overlay')
  overlay.hidden = false

  const evt = new window.Event('keydown', { cancelable: true })
  evt.key = 'Escape'
  dom.dispatchEvent(evt)

  assert.equal(overlay.hidden, true, 'Escape muss die offene Kapitel-Leseansicht schliessen')
})

// Regressionstest zu Finding 3: "lese-overlay" fehlte auch in der Fokus-Falle -- Tab konnte aus
// der offenen Kapitel-Leseansicht herausspringen.
test('Fokus-Falle haelt Tab-Navigation innerhalb der offenen Kapitel-Leseansicht (lese-overlay)', () => {
  for (const id of ['datei-overlay', 'thema-overlay', 'ueberarbeiten-overlay']) dom.getElementById(id).hidden = true
  const overlay = dom.getElementById('lese-overlay')
  overlay.hidden = false

  const erster = dom.getElementById('lese-belege') // erstes fokussierbare Element im Overlay
  const letzter = dom.getElementById('lese-ueberarbeiten') // letztes fokussierbare Element

  let sprungZiel = null
  erster.focus = () => { sprungZiel = 'erster' }
  letzter.focus = () => { sprungZiel = 'letzter' }
  Object.defineProperty(dom, 'activeElement', { value: erster, configurable: true })

  const evt = new window.Event('keydown', { cancelable: true })
  evt.key = 'Tab'
  evt.shiftKey = true
  dom.dispatchEvent(evt)

  assert.equal(sprungZiel, 'letzter', 'Shift+Tab am ersten Element muss innerhalb des Overlays zum letzten springen')
  overlay.hidden = true
})

// Regressionstest zu Finding 4: der TOR-3-Argumentationsplan darf bei unveraendertem Lauf/Kapitel
// nicht bei jedem zustand-Broadcast neu geladen werden (Flackern, doppelte Fetches).
test('TOR 3: Argumentationsplan wird nur bei Aenderung von Lauf/Kapitel neu geladen', async () => {
  const urspruenglichesFetch = global.fetch
  let planAufrufe = 0
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/argumentationsplan')) planAufrufe++
    return { ok: true, json: async () => ({ funktion: '', schritte: [], offeneBelege: [], luecken: [] }) }
  }
  try {
    const p = leererProjekt()
    p.plaene = [{ datei: 'kapitel-07.md', pfad: 'projekt/planning/argumentation/kapitel-07.md', kapitel: 7 }]
    const runs = [{ id: 'run_plan', art: 'kapitel', titel: 'Kapitel 7', kapitel: 7, zustand: 'WARTET_AUF_TOR', tor: 3, torFrage: 'Bitte pruefen.' }]

    speise({ projekt: p, runs })
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(planAufrufe, 1)

    // Erneuter Broadcast desselben Laufs/Kapitels (z. B. ein Token-Kosten-Update) -- kein Neuladen.
    speise({ projekt: p, runs })
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(planAufrufe, 1, 'Plan darf bei unveraendertem Lauf/Kapitel nicht neu geladen werden')

    // Anderes Kapitel am selben Lauf -> muss neu laden.
    const runs2 = [{ ...runs[0], kapitel: 8 }]
    speise({ projekt: p, runs: runs2 })
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(planAufrufe, 2, 'bei geaendertem Kapitel muss der Plan neu geladen werden')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// Regressionstest zu Finding 5: torEntscheidung() darf Kommentar/Box erst nach bestaetigtem Erfolg
// leeren bzw. verstecken -- bei einem Netzwerkfehler bleibt beides erhalten.
test('TOR-Entscheidung: Kommentar und Box bleiben bei Netzwerkfehler erhalten', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/tor')) return { ok: false, json: async () => ({ fehler: 'Server nicht erreichbar' }) }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    const runs = [{ id: 'run_torfehler', art: 'kapitel', titel: 'Kapitel 4', kapitel: 4, zustand: 'WARTET_AUF_TOR', tor: 4, torFrage: 'Bitte freigeben.' }]
    speise({ projekt: p, runs })

    dom.getElementById('tor-kommentar').value = 'Mein wichtiger Kommentar'
    dom.getElementById('tor-frei').click()
    await new Promise((r) => setTimeout(r, 0))

    assert.equal(dom.getElementById('tor-kommentar').value, 'Mein wichtiger Kommentar', 'Kommentar darf bei Fehler nicht verloren gehen')
    assert.equal(dom.getElementById('tor-box').hidden, false, 'Tor-Box muss bei Fehler sichtbar bleiben')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// Regressionstest zu Finding 6: der "Jetzt sichten"-Knopf im Diskrepanz-Banner muss die vom Server
// vorgeschlagene Aktion (a.aktion) ausloesen, nicht hartkodiert "scan-quellen".
test('Diskrepanz-Banner: Aktions-Knopf nutzt die vorgeschlagene Aktion statt hartkodiert scan-quellen', async () => {
  const urspruenglichesFetch = global.fetch
  let letzterAktionBody = null
  global.fetch = async (pfad, opt) => {
    if (String(pfad).includes('/api/aktion')) letzterAktionBody = JSON.parse(opt.body)
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    p.abgleich = [{ art: 'hinweis', text: 'CITABLE-Quellen warten auf Pruefung', aktion: 'pruefe-quellen' }]
    speise({ projekt: p, runs: [] })

    const btn = dom.querySelector('#abgleich .tat')
    assert.ok(btn, 'Aktions-Knopf im Abgleich-Banner muss existieren')
    btn.click()
    await new Promise((r) => setTimeout(r, 0))

    assert.deepEqual(letzterAktionBody, { was: 'pruefe-quellen' })
  } finally {
    global.fetch = urspruenglichesFetch
  }
})
