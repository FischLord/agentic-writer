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
  // navigator.clipboard existiert im Test-Setup nicht (Node kennt teils ein leeres globales
  // navigator ohne clipboard) -- Q-1 (Kopier-Knopf) braucht einen Stub. defineProperty statt direkter
  // Zuweisung, falls Node bereits ein nicht ueberschreibbares globales navigator mitbringt.
  if (typeof global.navigator === 'object' && global.navigator !== null) {
    Object.defineProperty(global.navigator, 'clipboard', {
      value: { writeText: async () => {} }, configurable: true, writable: true,
    })
  } else {
    global.navigator = { clipboard: { writeText: async () => {} } }
  }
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
  reviews: [], plaene: [], builds: [], setup: { vorgaben: false, stilprofil: false, csl: false, referenceDocx: false, stilreferenzen: [], forschungsfrage: false, gliederung: false, suchauftraege: false },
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
  p.setup = { vorgaben: true, stilprofil: true, csl: false, referenceDocx: false, stilreferenzen: ['a.md'], forschungsfrage: true, gliederung: true, suchauftraege: true }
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

// F-3 (Testlauf-Befund): "Forschungsfrage ansehen" (TOR 1) / "Gliederung ansehen" (TOR 2) oeffnete
// vor der Freigabe die leere TBD-Vorlage -- der jeweilige Agent ist read-only, die Engine befuellt
// die Datei erst NACH der Freigabe. p.setup.forschungsfrage/.gliederung sagt bereits verlaesslich
// (istAusgefuellt() serverseitig), ob echter Inhalt drinsteht -- der Knopf darf vorher gar nicht
// erst erscheinen.
test('F-3: "ansehen"-Knopf an TOR 1/TOR 2 erscheint erst, wenn die Datei echten Inhalt hat (kein TBD)', () => {
  const p = leererProjekt()
  p.setup = { ...p.setup, forschungsfrage: false, gliederung: false }
  const runTor1 = { id: 'r1', art: 'forschungsfrage', titel: 'Forschungsfrage', zustand: 'WARTET_AUF_TOR', tor: 1, torFrage: 'Bitte pruefen.' }
  speise({ projekt: p, runs: [runTor1] })
  assert.ok(
    !dom.getElementById('tor-dokumente').textContent.includes('Forschungsfrage ansehen'),
    'Knopf darf vor der Freigabe nicht erscheinen -- die Datei ist noch die leere TBD-Vorlage',
  )

  p.setup = { ...p.setup, forschungsfrage: true }
  speise({ projekt: p, runs: [runTor1] })
  assert.match(
    dom.getElementById('tor-dokumente').textContent,
    /Forschungsfrage ansehen/,
    'Knopf erscheint, sobald die Datei echten Inhalt hat (z.B. erneute Sichtung nach vorheriger Freigabe)',
  )

  const p2 = leererProjekt()
  p2.setup = { ...p2.setup, gliederung: false }
  const runTor2 = { id: 'r2', art: 'gliederung', titel: 'Gliederung', zustand: 'WARTET_AUF_TOR', tor: 2, torFrage: 'Bitte pruefen.' }
  speise({ projekt: p2, runs: [runTor2] })
  assert.ok(
    !dom.getElementById('tor-dokumente').textContent.includes('Gliederung ansehen'),
    'dasselbe gilt fuer TOR 2 / gliederung.md',
  )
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
  // Der "Schliessen"-Knopf muss tatsaechlich im DOM stehen (nicht nur erzeugt, aber nie angehaengt)
  // und beim Klick die Box entfernen -- sonst bleibt er ein funktionsloser Blindtext.
  const schliessen = [...dom.getElementById('verlauf').querySelectorAll('button')]
    .find((b) => b.textContent.includes('Schließen'))
  assert.ok(schliessen, 'Schliessen-Knopf muss im DOM erreichbar sein')
  schliessen.click()
  assert.equal(dom.getElementById('buehne-titel').textContent, 'Bereit', 'nach dem Klick gilt der Fehler als gesehen')
})

// Regression (Testlauf-Befund, 2026-07-20): ein Fehllauf, der DURCHGEHEND live mitverfolgt wurde
// (kein Reconnect dazwischen), darf den Buehnen-Titel nicht dauerhaft festhalten -- sonst
// ueberschreibt er noch den Titel eines VIEL SPAETEREN, erfolgreichen Laufs. Ursache war, dass die
// frischNachVerbindungsaufbau-Aenderung (Fix des "Endscreen blitzt nur kurz auf"-Befunds)
// verlaufPuffer im live-verfolgten Fall nicht mehr leerte -- die alte "!verlaufPuffer.length"-Pruefung
// der Fehlerbox griff dadurch nie mehr, letzterFehlerRunId wurde nie gesetzt.
test('Regression: live mitverfolgter Fehllauf haengt Buehnen-Titel nicht dauerhaft fest', () => {
  const p = leererProjekt()
  speise({ projekt: p, runs: [{ id: 'run_fehl', art: 'kapitel', titel: 'Kapitel 7', kapitel: 7, zustand: 'LAEUFT', tor: null }] })
  laufEreignis({ seq: 1, art: 'ende', runId: 'run_fehl', fehler: true, dauerMs: 500 })
  assert.match(dom.getElementById('verlauf').textContent, /Mit Fehler beendet/)

  // Server broadcastet 'zustand' nach 'lauf_ende' ohnehin -- OHNE Reconnect dazwischen.
  const runFehlerZustand = {
    id: 'run_fehl', art: 'kapitel', titel: 'Kapitel 7', kapitel: 7, zustand: 'FEHLER',
    fehler: 'roh', fehlerAnzeige: 'Es ist ein technischer Fehler aufgetreten.', tor: null,
  }
  speise({ projekt: p, runs: [runFehlerZustand] })
  assert.equal(dom.getElementById('buehne-titel').textContent, 'Bereit', 'live mitverfolgter Fehler gilt sofort als gesehen')

  // Ein spaeterer, ERFOLGREICHER Lauf startet und beendet ebenfalls live.
  speise({ projekt: p, runs: [{ id: 'run_ok', art: 'vorgaben', titel: 'Vorgaben einlesen', zustand: 'LAEUFT', tor: null }] })
  laufEreignis({ seq: 1, art: 'ende', runId: 'run_ok', kostenUsd: 0.01, turns: 1 })
  speise({
    projekt: p,
    runs: [runFehlerZustand, { id: 'run_ok', art: 'vorgaben', titel: 'Vorgaben einlesen', zustand: 'FERTIG', tor: null }],
  })
  assert.equal(
    dom.getElementById('buehne-titel').textContent,
    'Bereit',
    'darf nicht auf dem laengst erledigten Fehllauf haengen bleiben, nachdem ein spaeterer Lauf erfolgreich war',
  )
})

// V-5 (Testlauf-Befund): eine stehengebliebene Fehlerbox ueberlebte bisher einen Browser-Reload UND
// einen spaeteren erfolgreichen Lauf desselben Typs -- weil "gesehen" nur ueber letzterFehlerRunId
// (In-Memory, beim echten Reload weg) bzw. live-mitverfolgtes Ende erkannt wurde. Ein neuerer Lauf
// DESSELBEN Typs (unabhaengig vom Ausgang) muss die Box unabhaengig davon zuruecksetzen -- rein aus
// zustand.runs abgeleitet, nicht aus einem Session-Flag, damit es auch einen Reload uebersteht.
test('V-5: Fehlerbox verschwindet, sobald ein neuerer Lauf desselben Typs startet -- auch ohne Schliessen-Klick', () => {
  const p = leererProjekt()
  const fehlerRun = {
    id: 'run_v5_fehler', art: 'scan-quellen', titel: 'Quellen sichten', zustand: 'FEHLER',
    fehlerAnzeige: 'Es ist ein technischer Fehler aufgetreten.', tor: null,
  }
  speise({ projekt: p, runs: [fehlerRun] })
  assert.match(dom.getElementById('verlauf').textContent, /nicht abgeschlossen/, 'Fehlerbox erscheint zunaechst')

  // Ein neuerer Lauf DESSELBEN Typs erscheint (newest-first in zustand.runs, s. runs.mjs::unshift) --
  // noch waehrend er laeuft, ohne "Schliessen"-Klick und ohne dass letzterFehlerRunId je fuer diesen
  // Fehllauf gesetzt wurde (kein Reconnect-Fall, keine Session-Interaktion).
  const neuerLauf = { id: 'run_v5_neu', art: 'scan-quellen', titel: 'Quellen sichten', zustand: 'LAEUFT', tor: null }
  speise({ projekt: p, runs: [neuerLauf, fehlerRun] })
  assert.equal(dom.getElementById('buehne-titel').textContent, 'Quellen sichten', 'zeigt den neuen laufenden Vorgang')

  // Der neue Lauf ist ERFOLGREICH beendet (kein aktiver Lauf mehr) -- die alte Fehlerbox bleibt
  // verschwunden, sie ist durch den neueren Lauf ueberholt, unabhaengig vom Ausgang.
  speise({ projekt: p, runs: [{ ...neuerLauf, zustand: 'FERTIG' }, fehlerRun] })
  assert.equal(dom.getElementById('buehne-titel').textContent, 'Bereit')
  assert.ok(
    !dom.getElementById('verlauf').textContent.includes('nicht abgeschlossen'),
    'bleibt nach dem Erfolg verschwunden -- kein Wiederaufleben des alten Fehlers',
  )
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

  // Verbindung faellt tatsaechlich aus und wird neu aufgebaut (onopen), OHNE dass in der Zwischenzeit
  // ein Live-Ereignis fuer den (inzwischen beendeten) Lauf eintraf -- genau das unterscheidet diesen
  // Fall vom naechsten Test (normales Laufende bei durchgehender Verbindung).
  letzterWS.onopen()
  // Der naechste zustand-Broadcast (nach Reconnect) fuehrt "run_reconnect" nicht mehr als
  // LAEUFT/WARTET_AUF_TOR.
  speise({ projekt: leererProjekt(), runs: [] })
  assert.equal(dom.getElementById('buehne-titel').textContent, 'Bereit')
  assert.ok(
    !dom.getElementById('verlauf').textContent.includes('Zwischenstand-waehrend-verbunden'),
    'unvollstaendiger Alt-Verlauf darf nicht unter "Bereit" stehenbleiben',
  )
})

// Regressionstest zu einem Testlauf-Befund (2026-07-20, "Endscreen blitzt nur kurz auf"): geht ein
// Lauf bei DURCHGEHENDER Verbindung normal zu Ende (kein Connect-Abbruch dazwischen), darf der
// fertige Verlauf NICHT sofort wieder verschwinden. Der Server schickt nach jedem Laufende ohnehin
// einen 'zustand'-Broadcast (engine.on('ereignis') in index.mjs) -- die alte Cleanup-Regel im
// 'zustand'-Handler konnte "durchgehend verbunden, live mitverfolgt" nicht von "waehrend einer
// Verbindungstrennung beendet" unterscheiden und raeumte in BEIDEN Faellen auf.
test('normales Laufende bei durchgehender Verbindung: der fertige Verlauf bleibt sichtbar', () => {
  const p = leererProjekt()
  const runs = [{ id: 'run_normal', art: 'vorgaben', titel: 'Vorgaben einlesen', zustand: 'LAEUFT', tor: null }]
  speise({ projekt: p, runs })
  laufEreignis({ seq: 1, art: 'ende', runId: 'run_normal', kostenUsd: 0.02, turns: 3 })
  assert.match(dom.getElementById('verlauf').textContent, /Schritt fertig/)

  // Derselbe Broadcast, den der Server bei jedem Laufende ohnehin verschickt -- OHNE dass die
  // Verbindung zwischendurch abgebrochen war (kein onopen dazwischen).
  speise({ projekt: p, runs: [] })
  assert.match(
    dom.getElementById('verlauf').textContent,
    /Schritt fertig/,
    'der live mitverfolgte Abschluss darf nicht sofort wieder verschwinden',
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

// V-4 (Testlauf-Befund): "Aenderungen anfordern" und "Ich will das besprechen" waren nicht
// unterscheidbar -- "Aenderungen anfordern" liess sich bisher OHNE jede Beschreibung abschicken
// (blinde Ablehnung). Jetzt verlangt der Knopf eine Beschreibung im Kommentarfeld, sonst erscheint
// ein Hinweis statt zu senden.
test('V-4: "Änderungen anfordern" verlangt eine Beschreibung, statt blind abzulehnen', async () => {
  const urspruenglichesFetch = global.fetch
  let torBody = null
  global.fetch = async (pfad, opt) => {
    if (String(pfad).includes('/api/tor')) {
      torBody = JSON.parse(opt.body)
      return { ok: true, json: async () => ({}) }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    const runs = [{ id: 'run_ablehnen', art: 'kapitel', titel: 'Kapitel 4', kapitel: 4, zustand: 'WARTET_AUF_TOR', tor: 4, torFrage: 'Bitte freigeben.' }]
    speise({ projekt: p, runs })

    dom.getElementById('tor-kommentar').value = ''
    dom.getElementById('tor-ablehnen').click()
    assert.equal(torBody, null, 'ohne Beschreibung darf keine Ablehnung gesendet werden')
    assert.equal(dom.getElementById('tor-ablehnen-hinweis').hidden, false, 'Hinweis muss erscheinen')
    assert.equal(dom.getElementById('tor-box').hidden, false, 'Box bleibt offen, es ist keine blinde Ablehnung')

    dom.getElementById('tor-kommentar').value = 'Bitte den Absatz zu XY praezisieren.'
    dom.getElementById('tor-ablehnen').click()
    await new Promise((r) => setTimeout(r, 0))

    assert.ok(torBody, 'mit Beschreibung wird gesendet')
    assert.equal(torBody.freigegeben, false)
    assert.equal(torBody.kommentar, 'Bitte den Absatz zu XY praezisieren.')
    assert.equal(dom.getElementById('tor-ablehnen-hinweis').hidden, true, 'Hinweis verschwindet wieder')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('V-4: Tor-Box erklärt den Unterschied zwischen "Änderungen anfordern" und "Besprechen"', () => {
  const p = leererProjekt()
  const runs = [{ id: 'run_hilfe', art: 'kapitel', titel: 'Kapitel 4', kapitel: 4, zustand: 'WARTET_AUF_TOR', tor: 4, torFrage: 'Bitte freigeben.' }]
  speise({ projekt: p, runs })
  const text = dom.getElementById('tor-box').textContent
  assert.match(text, /Änderungen anfordern.*Agenten/s, 'erklaert, dass Aenderungen anfordern an den Agenten geht')
  assert.match(text, /Besprechen|offenes Gespräch/i, 'grenzt sich vom freien Besprechen-Chat ab')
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

// Regressionstest zu einem Testlauf-Befund: der Leitfaden-Upload liess nur eine Datei zu (fehlendes
// multiple:true), obwohl /vorgaben typischerweise mehrere Leitfaden-Dokumente derselben Hochschule
// braucht (im Testlauf: Anforderungen/Richtlinien + Zitierregeln + FAQ als getrennte PDFs).
test('Leitfaden-Upload erlaubt mehrere Dateien (Einrichtung-Checkliste und Naechster-Schritt)', () => {
  const p = leererProjekt() // setup.vorgaben ist false -> beide Stellen zeigen den Leitfaden-Upload
  speise({ projekt: p, runs: [] })

  const checklisteInput = dom.querySelector('#setup input[type="file"]')
  assert.ok(checklisteInput, 'Leitfaden-Upload-Feld in der Einrichtung-Checkliste muss existieren')
  assert.equal(checklisteInput.multiple, true)

  const naechsterSchrittInput = dom.querySelector('#naechster-schritt-knopf input[type="file"]')
  assert.ok(naechsterSchrittInput, 'Leitfaden-Upload-Feld in der Naechster-Schritt-Karte muss existieren')
  assert.equal(naechsterSchrittInput.multiple, true)
})

// E-1 (Testlauf-Befund): Upload gab kein Feedback, ob er erfolgreich war oder fehlschlug. Ein
// erfolgreicher Upload muss jetzt einen sichtbaren Hinweis direkt am Knopf zeigen (nicht stillschweigend
// gelingen), ein fehlgeschlagener einen Klartext-Hinweis statt eines generischen alert()-Popups.
test('E-1: Upload zeigt einen sichtbaren Erfolgshinweis direkt am Knopf, kein stilles Gelingen', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad, opt) => {
    const s = String(pfad)
    if (s.includes('/api/upload?')) return { ok: true, json: async () => ({ ok: true }) }
    if (s.includes('/api/uploads')) return { ok: true, json: async () => ({ ok: true, kind: 'leitfaden', dateien: [] }) }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    speise({ projekt: p, runs: [] })

    const label = dom.querySelector('#setup input[type="file"]').closest('label')
    const inp = label.querySelector('input[type="file"]')
    inp.files = [{ name: 'leitfaden.pdf' }]
    inp.dispatchEvent(new window.Event('change'))
    await new Promise((r) => setTimeout(r, 0))

    const hinweis = label.nextElementSibling
    assert.ok(hinweis && hinweis.classList.contains('upload-hinweis-erfolg'), 'Erfolgshinweis muss direkt neben dem Knopf stehen')
    assert.match(hinweis.textContent, /Hochgeladen/)
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('E-1: fehlgeschlagener Upload zeigt Klartext direkt am Knopf statt eines generischen alert()', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    const s = String(pfad)
    if (s.includes('/api/upload?')) return { ok: false, json: async () => ({ fehler: 'Datei ist zu groß (max. 20 MB).' }) }
    if (s.includes('/api/uploads')) return { ok: true, json: async () => ({ ok: true, kind: 'leitfaden', dateien: [] }) }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    speise({ projekt: p, runs: [] })

    const label = dom.querySelector('#setup input[type="file"]').closest('label')
    const inp = label.querySelector('input[type="file"]')
    const alertsVorher = gesendete.length // gesendete ist modulweiter Zustand ueber alle Tests hinweg
    inp.files = [{ name: 'riesig.pdf' }]
    inp.dispatchEvent(new window.Event('change'))
    await new Promise((r) => setTimeout(r, 0))

    const hinweis = label.nextElementSibling
    assert.ok(hinweis && hinweis.classList.contains('upload-hinweis-fehler'))
    assert.match(hinweis.textContent, /Datei ist zu groß/, 'die konkrete Server-Fehlermeldung muss im Klartext erscheinen')
    assert.equal(gesendete.length, alertsVorher, 'kein zusaetzliches alert() bei vorhandenem Ankerpunkt')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// E-1: "der Nutzer sieht nicht direkt, welche Dateien wo liegen" + "es fehlt eine Moeglichkeit, eine
// hochgeladene Datei wieder zu entfernen". Die Einrichtung-Checkliste zeigt jetzt je Upload-Kategorie
// die abgelegten Dateien mit Groesse und einem Loeschen-Knopf (GET /api/uploads?kind=...).
test('E-1: Einrichtung-Checkliste zeigt abgelegte Dateien mit Groesse und Loeschen-Knopf', async () => {
  const urspruenglichesFetch = global.fetch
  let geloescht = null
  global.fetch = async (pfad, opt) => {
    const s = String(pfad)
    if (s.includes('/api/uploads?kind=leitfaden')) {
      return { ok: true, json: async () => ({ ok: true, kind: 'leitfaden', dateien: [{ name: 'leitfaden.pdf', groesse: 234_000 }] }) }
    }
    if (s.includes('/api/upload-loeschen')) {
      geloescht = JSON.parse(opt.body)
      return { ok: true, json: async () => ({ ok: true }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  const urspruenglichesConfirm = global.confirm
  global.confirm = () => true
  try {
    const p = leererProjekt()
    speise({ projekt: p, runs: [] })
    await new Promise((r) => setTimeout(r, 0)) // renderUploadListe laedt asynchron

    const zeile = dom.querySelector('.upload-liste-zeile')
    assert.ok(zeile, 'Dateizeile muss erscheinen')
    assert.match(zeile.textContent, /leitfaden\.pdf/)
    assert.match(zeile.textContent, /228\.5 KB|0\.2 MB/, 'Dateigroesse muss menschenlesbar erscheinen')

    const delBtn = zeile.querySelector('.upload-loeschen-knopf')
    assert.ok(delBtn, 'Loeschen-Knopf muss existieren')
    delBtn.click()
    await new Promise((r) => setTimeout(r, 0))

    assert.deepEqual(geloescht, { kind: 'leitfaden', name: 'leitfaden.pdf' })
  } finally {
    global.fetch = urspruenglichesFetch
    global.confirm = urspruenglichesConfirm
  }
})

// E-1: leere Kategorie darf nicht wie eine kaputte/leere Flaeche wirken.
test('E-1: leere Datei-Liste zeigt "Noch keine Datei abgelegt."', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/uploads')) return { ok: true, json: async () => ({ ok: true, kind: 'csl', dateien: [] }) }
    return { ok: true, json: async () => ({}) }
  }
  try {
    speise({ projekt: leererProjekt(), runs: [] })
    await new Promise((r) => setTimeout(r, 0))
    const zeile = [...dom.querySelectorAll('#setup li')].find((z) => z.textContent.includes('Zitierstil'))
    assert.match(zeile.querySelector('.upload-dateien').textContent, /Noch keine Datei abgelegt/)
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// E-1 (WICHTIG, s. Team-Auftrag): alle vier Fehlerfaelle beim Loeschen (400/403/404/409) muessen im
// Klartext ankommen. Der 409-Fall (ein Lauf laeuft/wartet) ist der haeufigste im Alltag und darf
// nicht wie ein Defekt wirken.
test('E-1: Loeschen-Fehler (409, "laeuft/wartet gerade") erscheint im Klartext, nicht als Defekt', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    const s = String(pfad)
    if (s.includes('/api/uploads?kind=quelle')) {
      return { ok: true, json: async () => ({ ok: true, kind: 'quelle', dateien: [{ name: 'mueller2020.pdf', groesse: 500 }] }) }
    }
    if (s.includes('/api/upload-loeschen')) {
      return { ok: false, json: async () => ({ fehler: '„Quellen sichten" wartet gerade auf deine Entscheidung. Bitte erst dort freigeben oder ablehnen — danach laesst sich wieder loeschen.' }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  const urspruenglichesConfirm = global.confirm
  global.confirm = () => true
  try {
    speise({ projekt: leererProjekt(), runs: [] })
    await new Promise((r) => setTimeout(r, 0))

    const delBtn = dom.querySelector('#quelle-upload-dateien .upload-loeschen-knopf')
    assert.ok(delBtn, 'Loeschen-Knopf fuer Quelle-Uploads muss existieren')
    delBtn.click()
    await new Promise((r) => setTimeout(r, 0))

    const alertNachricht = gesendete.find((g) => g.alert && g.alert.includes('wartet gerade auf deine Entscheidung'))
    assert.ok(alertNachricht, 'die konkrete 409-Meldung des Servers muss im Klartext erscheinen')
  } finally {
    global.fetch = urspruenglichesFetch
    global.confirm = urspruenglichesConfirm
  }
})

// Regressionstest zu einem Testlauf-Befund: es gab keine dauerhafte Stelle, um vorgaben.md/
// forschungsfrage.md & Co. spaeter wieder einzusehen -- die "ansehen"-Links standen nur innerhalb
// der Tor-Box, die nach der Tor-Entscheidung sofort verschwindet, und "Vorgaben einlesen" ist gar
// kein Tor und bekam nie so einen Link.
test('Dokumente-Karte zeigt dauerhafte Ansehen-Links fuer Grunddokumente', async () => {
  const urspruenglichesFetch = global.fetch
  let angefragterPfad = null
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/datei')) angefragterPfad = String(pfad)
    return { ok: true, json: async () => ({ text: 'Inhalt' }) }
  }
  try {
    const p = leererProjekt()
    p.setup = { ...p.setup, vorgaben: true, forschungsfrage: true }
    speise({ projekt: p, runs: [] })

    const zeilen = [...dom.querySelectorAll('#dokumente-liste .dok-zeile')]
    assert.ok(zeilen.some((z) => z.textContent.includes('Vorgaben')), 'Vorgaben-Link muss dauerhaft erscheinen')
    assert.ok(zeilen.some((z) => z.textContent.includes('Forschungsfrage')), 'Forschungsfrage-Link muss dauerhaft erscheinen')
    assert.ok(!zeilen.some((z) => z.textContent.includes('Stilprofil')), 'Stilprofil-Link erscheint nur, wenn setup.stilprofil erledigt ist')

    const btn = zeilen.find((z) => z.textContent.includes('Vorgaben')).querySelector('.tat')
    btn.click()
    await new Promise((r) => setTimeout(r, 0))
    assert.match(angefragterPfad, /vorgaben\.md/)
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// D-1 (Testlauf-Befund): die "Ansehen"-Knoepfe im Dokumente-Reiter klebten am Label, waehrend die
// Build-"Oeffnen"-Links (.dok-zeile a) bereits rechtsbuendig standen (margin-left:auto). Beide sollen
// gleichauf rechtsbuendig stehen. linkedom berechnet kein echtes CSS-Layout (kein <link>-Fetch, keine
// Kaskade) -- computed style laesst sich hier also nicht sinnvoll pruefen; stattdessen wird die
// tatsaechliche CSS-Regel im Quelltext verifiziert, analog zum bestehenden a-Selektor.
//
// ACHTUNG, falls dieser Test spaeter als Vorlage dient: das ist bewusst KEIN Layout-/Rendering-Test
// (kein getComputedStyle, keine echte Darstellung) -- er prueft nur, dass die passende CSS-Regel im
// Quelltext STEHT. Er waere z.B. gruen, wenn ein Tippfehler in einer ganz anderen, nie geladenen
// Klasse die Zeichenkette zufaellig erzeugte. Fuer echtes Layout braeuchte es einen echten Browser
// (z.B. Chrome DevTools MCP / Playwright), was fuer diesen Test-Rahmen bewusst nicht betrieben wird.
test('D-1: "Ansehen"-Knopf im Dokumente-Reiter ist per CSS rechtsbuendig wie die Build-"Oeffnen"-Links', () => {
  const css = fs.readFileSync(path.join(here, 'app.css'), 'utf8')
  assert.match(
    css,
    /\.dok-zeile\s+\.tat\s*\{[^}]*margin-left:\s*auto/,
    'CSS muss den .tat-Knopf in .dok-zeile rechtsbuendig ausrichten, analog zu .dok-zeile a',
  )
})

// Regressionstest zu einem strukturell wichtigen Testlauf-Befund: "OFFEN — bitte bestätigen"-
// Markierungen aus generierten Dokumenten (vorgaben.md) wurden nirgends im Cockpit angezeigt. Der
// Server liefert sie als eigene Abgleich-Art "entscheidung" (s. findeOffenePunkte in projekt.mjs);
// der Knopf muss die Datei zeigen, nicht (wie bei echten Diskrepanzen) eine Server-Aktion ausloesen.
test('Diskrepanz-Banner: Entscheidung aus einem Dokument zeigt "Datei ansehen" statt Server-Aktion', async () => {
  const urspruenglichesFetch = global.fetch
  let angefragterPfad = null
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/datei')) angefragterPfad = String(pfad)
    return { ok: true, json: async () => ({ text: 'Inhalt' }) }
  }
  try {
    const p = leererProjekt()
    p.abgleich = [{ art: 'entscheidung', text: 'Zitierstil final: DGPs oder APA 7?', pfad: 'projekt/vorgaben.md' }]
    speise({ projekt: p, runs: [] })

    const zeile = dom.querySelector('.abgleich-zeile.entscheidung')
    assert.ok(zeile, 'Entscheidungs-Zeile muss im Banner erscheinen')
    const btn = [...zeile.querySelectorAll('.tat')].find((b) => b.textContent === 'Datei ansehen')
    assert.ok(btn)
    btn.click()
    await new Promise((r) => setTimeout(r, 0))
    assert.match(angefragterPfad, /vorgaben\.md/)
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// Regressionstest (Testlauf-Befund): research/search-log.md blieb leer, obwohl 16 Quellen bereits
// im Register standen -- niemand forderte die Datei ein. Der Server meldet diese Diskrepanz jetzt als
// gewoehnlichen Abgleich-Hinweis mit pfad (s. readAll() in projekt.mjs); die Oberflaeche braucht dafuer
// KEINEN neuen Mechanismus -- derselbe generische "Datei ansehen"-Zweig wie bei anderen Befunden mit
// pfad muss greifen (kein Klären-Formular, das ist nur der 'entscheidung'-Art vorbehalten).
test('Diskrepanz-Banner: Hinweis mit pfad (z.B. leeres Suchprotokoll) zeigt "Datei ansehen" ohne Klären-Formular', async () => {
  const urspruenglichesFetch = global.fetch
  let angefragterPfad = null
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/datei')) angefragterPfad = String(pfad)
    return { ok: true, json: async () => ({ text: 'Inhalt' }) }
  }
  try {
    const p = leererProjekt()
    p.abgleich = [{
      art: 'hinweis',
      text: 'Es stehen Quellen im Register, aber research/search-log.md ist noch leer — trage deine bisherigen Suchen dort ein, das dient der Nachvollziehbarkeit der Recherche und einem etwaigen Methodenteil.',
      pfad: 'projekt/research/search-log.md',
    }]
    speise({ projekt: p, runs: [] })

    const zeile = dom.querySelector('.abgleich-zeile.hinweis')
    assert.ok(zeile, 'Hinweis-Zeile muss im Banner erscheinen')
    assert.ok(!zeile.querySelector('.klaerung-form'), 'kein Klären-Formular fuer einen blossen Hinweis')
    const knoepfe = [...zeile.querySelectorAll('.tat')]
    assert.ok(!knoepfe.some((b) => b.textContent === 'Klären'), 'kein Klären-Knopf ausserhalb der Art "entscheidung"')
    const btn = knoepfe.find((b) => b.textContent === 'Datei ansehen')
    assert.ok(btn, 'Datei-ansehen-Knopf muss ueber den generischen pfad-Zweig erscheinen')
    btn.click()
    await new Promise((r) => setTimeout(r, 0))
    assert.match(angefragterPfad, /search-log\.md/)
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// Regressionstest (Nutzer-Befund): "sehr viele Entscheidung-noetig-Fenster, keine Ahnung wo ich was
// entscheiden kann" -- bisher gab es fuer eine offene Rueckfrage nur "Datei ansehen" (read-only).
test('Diskrepanz-Banner: "Klären" beantwortet eine offene Rückfrage direkt im Banner', async () => {
  const urspruenglichesFetch = global.fetch
  let gesendeterBody = null
  global.fetch = async (pfad, opt) => {
    if (String(pfad).includes('/api/aktion')) {
      gesendeterBody = JSON.parse(opt.body)
      return { ok: true, json: async () => ({ ok: true, run: { id: 'r', titel: 'Vorgaben-Frage klären' } }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    p.abgleich = [{ art: 'entscheidung', text: 'Zitierstil final: DGPs oder APA 7?', pfad: 'projekt/vorgaben.md' }]
    speise({ projekt: p, runs: [] })

    const zeile = dom.querySelector('.abgleich-zeile.entscheidung')
    const klaerenBtn = [...zeile.querySelectorAll('.tat')].find((b) => b.textContent === 'Klären')
    assert.ok(klaerenBtn, 'Klären-Knopf muss neben Datei ansehen erscheinen')
    klaerenBtn.click()

    const feld = zeile.querySelector('.klaerung-eingabe')
    assert.ok(feld, 'Antwortformular muss aufklappen')
    feld.value = 'APA 7, bitte.'
    const absenden = [...zeile.querySelectorAll('.klaerung-knoepfe button')].find((b) => b.textContent === 'Absenden')
    absenden.click()
    await new Promise((r) => setTimeout(r, 0))

    assert.equal(gesendeterBody.was, 'vorgaben-klaeren')
    assert.equal(gesendeterBody.frage, 'Zitierstil final: DGPs oder APA 7?')
    assert.equal(gesendeterBody.antwort, 'APA 7, bitte.')
    assert.equal(zeile.querySelector('.klaerung-form'), null, 'Formular schliesst nach dem Absenden')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('Diskrepanz-Banner: "Abbrechen" schliesst das Antwortformular ohne zu senden', () => {
  const p = leererProjekt()
  p.abgleich = [{ art: 'entscheidung', text: 'Offene Frage X', pfad: 'projekt/vorgaben.md' }]
  speise({ projekt: p, runs: [] })

  const zeile = dom.querySelector('.abgleich-zeile.entscheidung')
  const klaerenBtn = [...zeile.querySelectorAll('.tat')].find((b) => b.textContent === 'Klären')
  klaerenBtn.click()
  assert.ok(zeile.querySelector('.klaerung-form'))
  const abbrechen = [...zeile.querySelectorAll('.klaerung-knoepfe button')].find((b) => b.textContent === 'Abbrechen')
  abbrechen.click()
  assert.equal(zeile.querySelector('.klaerung-form'), null)
})

// E-4 (Testlauf-Befund): mehrere offene Rueckfragen aus vorgaben.md wurden bisher einzeln beantwortet
// -- "Klären" oeffnete je Frage einen eigenen Chat und startete je einen eigenen Lauf, der die Ansicht
// wegraeumte. Ab der zweiten offenen Frage muss ein Sammel-Weg erscheinen: EIN Formular mit einem
// Feld je Frage (samt der konkreten Rueckfrage als Kontext), EINMAL absenden -> EIN Lauf. Die
// Server-Aktion (aktion({was:'vorgaben-klaeren', frage, antwort})) bleibt unveraendert (Entscheidung
// des Leads) -- die Antworten werden hier zu einer kombinierten, klar lesbaren Nachricht zusammengefasst.
test('E-4: mehrere offene Rueckfragen erscheinen gesammelt mit einem Formular, Kontext pro Feld', async () => {
  const urspruenglichesFetch = global.fetch
  let gesendeterBody = null
  global.fetch = async (pfad, opt) => {
    if (String(pfad).includes('/api/aktion')) {
      gesendeterBody = JSON.parse(opt.body)
      return { ok: true, json: async () => ({ ok: true, run: { id: 'r', titel: 'Vorgaben-Fragen klären' } }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    p.abgleich = [
      { art: 'entscheidung', text: 'Zitierstil final: DGPs oder APA 7?', pfad: 'projekt/vorgaben.md' },
      { art: 'entscheidung', text: 'Deckblatt nach Vorlage X oder Y?', pfad: 'projekt/vorgaben.md' },
      { art: 'entscheidung', text: 'Anhang mit oder ohne Rohdaten?', pfad: 'projekt/vorgaben.md' },
    ]
    speise({ projekt: p, runs: [] })

    const sammelBtn = dom.querySelector('.abgleich-sammel .tat')
    assert.ok(sammelBtn, 'Sammel-Knopf muss ab der zweiten offenen Frage erscheinen')
    assert.match(dom.querySelector('.abgleich-sammel').textContent, /3.*offene/i)
    sammelBtn.click()
    assert.equal(dom.getElementById('sammel-klaerung-overlay').hidden, false)

    const felder = [...dom.querySelectorAll('#sammel-klaerung-felder .sammel-klaerung-feld')]
    assert.equal(felder.length, 3, 'ein Feld je offener Frage')
    assert.match(felder[0].textContent, /Zitierstil final/, 'die konkrete Rueckfrage steht ueber dem Feld')
    assert.match(felder[1].textContent, /Deckblatt/)
    assert.match(felder[2].textContent, /Rohdaten/)

    felder[0].querySelector('textarea').value = 'APA 7'
    felder[1].querySelector('textarea').value = 'Vorlage X'
    felder[2].querySelector('textarea').value = 'Ohne Rohdaten'
    dom.getElementById('sammel-klaerung-absenden').click()
    await new Promise((r) => setTimeout(r, 0))

    assert.equal(gesendeterBody.was, 'vorgaben-klaeren', 'ein einziger Lauf, dieselbe Server-Aktion wie beim Einzel-Weg')
    assert.match(gesendeterBody.antwort, /Zitierstil final[\s\S]*APA 7/, 'Antwort ist erkennbar der richtigen Frage zugeordnet')
    assert.match(gesendeterBody.antwort, /Deckblatt[\s\S]*Vorlage X/)
    assert.match(gesendeterBody.antwort, /Rohdaten[\s\S]*Ohne Rohdaten/)
    assert.equal(dom.getElementById('sammel-klaerung-overlay').hidden, true, 'Overlay schliesst nach dem Absenden')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('E-4: Sammel-Knopf erscheint NICHT bei nur einer offenen Rueckfrage (Einzel-Weg bleibt unveraendert)', () => {
  const p = leererProjekt()
  p.abgleich = [{ art: 'entscheidung', text: 'Nur eine Frage?', pfad: 'projekt/vorgaben.md' }]
  speise({ projekt: p, runs: [] })
  assert.equal(dom.querySelector('.abgleich-sammel'), null, 'bei genau einer Frage bleibt es beim Einzel-Weg')
  // Der bestehende Einzel-Weg ("Klären" direkt in der Zeile) muss unveraendert funktionieren.
  const zeile = dom.querySelector('.abgleich-zeile.entscheidung')
  assert.ok([...zeile.querySelectorAll('.tat')].some((b) => b.textContent === 'Klären'))
})

test('E-4: Sammelformular verlangt alle Antworten, bevor abgesendet wird', async () => {
  const urspruenglichesFetch = global.fetch
  let aufgerufen = false
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/aktion')) aufgerufen = true
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    p.abgleich = [
      { art: 'entscheidung', text: 'Frage A', pfad: 'projekt/vorgaben.md' },
      { art: 'entscheidung', text: 'Frage B', pfad: 'projekt/vorgaben.md' },
    ]
    speise({ projekt: p, runs: [] })
    dom.querySelector('.abgleich-sammel .tat').click()

    // Nur die erste Frage beantwortet, die zweite bleibt leer.
    dom.querySelectorAll('#sammel-klaerung-felder textarea')[0].value = 'Antwort A'
    dom.getElementById('sammel-klaerung-absenden').click()
    await new Promise((r) => setTimeout(r, 0))

    assert.equal(aufgerufen, false, 'ohne vollstaendige Antworten darf kein Lauf gestartet werden')
    assert.equal(dom.getElementById('sammel-klaerung-overlay').hidden, false, 'Overlay bleibt offen')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('E-4: Sammelformular "Abbrechen" schliesst ohne zu senden', () => {
  const p = leererProjekt()
  p.abgleich = [
    { art: 'entscheidung', text: 'Frage A', pfad: 'projekt/vorgaben.md' },
    { art: 'entscheidung', text: 'Frage B', pfad: 'projekt/vorgaben.md' },
  ]
  speise({ projekt: p, runs: [] })
  dom.querySelector('.abgleich-sammel .tat').click()
  assert.equal(dom.getElementById('sammel-klaerung-overlay').hidden, false)
  dom.getElementById('sammel-klaerung-abbrechen').click()
  assert.equal(dom.getElementById('sammel-klaerung-overlay').hidden, true)
})

// Regressionstest zu einem Testlauf-Befund: Stilprofil ist laut CLAUDE.md kein Tor
// (starteForschungsfrage() haengt serverseitig nicht davon ab), war im Cockpit aber faktisch
// erzwungen -- die einzige Stelle, die das Forschungsfrage-Overlay oeffnet, stand hinter Vorgaben
// -> Stilreferenzen -> Stilprofil. Wer keine eigenen Textproben verfuegbar hat, haengt sonst fest.
test('Naechster Schritt: "Ueberspringen, später nachholen" führt trotz fehlendem Stilprofil zur Forschungsfrage', () => {
  const p = leererProjekt()
  p.setup = { ...p.setup, vorgaben: true, stilprofil: false, stilreferenzen: [] }
  speise({ projekt: p, runs: [] })

  const knoepfe = [...dom.querySelectorAll('#naechster-schritt-knopf button')]
  const skip = knoepfe.find((b) => b.textContent.includes('Überspringen'))
  assert.ok(skip, 'Ueberspringen-Knopf muss erscheinen, solange Stilprofil/-referenzen offen sind')

  skip.click()
  assert.equal(dom.getElementById('thema-overlay').hidden, false, 'Klick muss das Forschungsfrage-Overlay öffnen')
})

// Regression: derselbe "Ueberspringen"-Knopf darf NICHT mehr erscheinen, sobald TOR 1
// (Forschungsfrage) bereits freigegeben ist -- sonst reisst ein Klick die genehmigte
// Forschungsfrage wieder auf (neuer Lauf, neue Tor-Entscheidung noetig), obwohl der eigentlich
// naechste Schritt die Gliederung waere. Die alte if-else-Kette pruefte "kein Stilprofil" VOR
// "TOR 1 offen" und blieb dadurch unabhaengig vom Tor-Status auf dem Stilprofil-Zweig haengen.
test('Regression: "Ueberspringen"-Knopf verschwindet nach TOR-1-Freigabe (reisst Forschungsfrage nicht wieder auf)', () => {
  const p = leererProjekt()
  p.setup = { ...p.setup, vorgaben: true, stilprofil: false, stilreferenzen: [] }
  p.status.tore = [
    { nummer: 1, freigegeben: true, datum: '2026-07-18' },
    { nummer: 2, freigegeben: false, datum: null },
    { nummer: 3, freigegeben: false, datum: null },
    { nummer: 4, freigegeben: false, datum: null },
  ]
  speise({ projekt: p, runs: [] })

  assert.match(
    dom.getElementById('naechster-schritt-text').textContent,
    /Gliederung/,
    'muss trotz fehlendem Stilprofil zur Gliederung weitergehen, TOR 1 ist schon durch',
  )
  const knoepfe = [...dom.querySelectorAll('#naechster-schritt-knopf button')]
  const skip = knoepfe.find((b) => b.textContent.includes('Überspringen'))
  assert.equal(skip, undefined, 'Skip-Knopf darf nach TOR 1 nicht mehr erscheinen')
})

// Regressionstest zu einem Testlauf-Befund: der CSL-Setup-Punkt hatte weder Hinweis noch
// Aktions-Knopf, obwohl /vorgaben die Empfehlung (Zitierstil -> CSL-Datei) bereits kennt und in
// vorgaben.md konkret benennt. Der Nutzer musste sie selbst wiederfinden.
test('CSL-Setup-Punkt zeigt die aus vorgaben.md ausgelesene Empfehlung', () => {
  const p = leererProjekt()
  p.cslEmpfehlung = 'deutsche-gesellschaft-fur-psychologie.csl'
  speise({ projekt: p, runs: [] })

  const zeile = [...dom.querySelectorAll('#setup li')].find((z) => z.textContent.includes('Zitierstil'))
  assert.ok(zeile, 'CSL-Setup-Punkt muss existieren')
  assert.match(zeile.textContent, /Empfehlung aus vorgaben\.md: deutsche-gesellschaft-fur-psychologie\.csl/)
})

// Regression (Testlauf-Befund, 2026-07-20): renderLaufAnzeige() haengte fuer den aktiven Zweig
// vollstaendig an einem WS-'zustand'-Broadcast, den der Server aber nur bei 'ende'/'tor'/
// 'lauf_ende'/'abgebrochen' verschickt -- NIE beim Start. Der Start-POST loest sich (fire-and-
// forget serverseitig) fast sofort auf, aktionLaeuft faellt dadurch schon zurueck, bevor je ein
// 'zustand'-Broadcast kam -- die Anzeige verschwand fuer die GESAMTE tatsaechliche Laufzeit, statt
// wie beworben "durchgaengig sichtbar" zu bleiben.
test('Regression: Lauf-Anzeige bleibt waehrend der gesamten Laufzeit sichtbar, nicht nur beim Klick', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/aktion')) {
      return { ok: true, json: async () => ({ ok: true, run: { id: 'run_glied', titel: 'Gliederung entwerfen' } }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    p.setup = { vorgaben: true, stilprofil: true, csl: true, referenceDocx: false, stilreferenzen: ['a.md'], forschungsfrage: true, gliederung: false }
    p.status.tore = [
      { nummer: 1, freigegeben: true, datum: '2026-07-01' },
      { nummer: 2, freigegeben: false, datum: null },
      { nummer: 3, freigegeben: false, datum: null },
      { nummer: 4, freigegeben: false, datum: null },
    ]
    speise({ projekt: p, runs: [] })

    const btn = dom.querySelector('#naechster-schritt-knopf button')
    assert.ok(btn, 'Aktions-Knopf fuer Gliederung muss existieren')
    btn.click()
    await new Promise((r) => setTimeout(r, 0))

    // Der Start-POST ist bereits aufgeloest, kein 'zustand'-Broadcast ist in der Zwischenzeit
    // eingetroffen -- genau das Fenster, in dem die Anzeige vorher schon wieder verschwand.
    assert.equal(dom.getElementById('lauf-anzeige').hidden, false, 'Lauf-Anzeige muss waehrend der Laufzeit sichtbar bleiben')
    assert.match(dom.getElementById('lauf-anzeige-text').textContent, /Gliederung entwerfen/)

    // Terminal-Ereignis trifft ein, weiterhin ohne 'zustand'-Broadcast.
    laufEreignis({ art: 'lauf_ende', runId: 'run_glied', zustand: 'FERTIG' })
    assert.equal(dom.getElementById('lauf-anzeige').hidden, true, 'Anzeige muss nach Laufende wieder verschwinden')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// F-1 (Testlauf-Befund): nach "Vorschlag erarbeiten"/"Gliederung entwerfen" war unklar, ob ueberhaupt
// etwas passiert, bis die erste echte Ausgabe eintraf -- die Buehne blieb bis zum naechsten
// 'zustand'-Broadcast auf "Bereit" stehen. Ein Ladeindikator muss ab dem Klick (noch vor der
// Server-Antwort) sowohl mittig in der Buehne als auch im Live-Ausgabefeld erscheinen und erst
// verschwinden, sobald echte Ausgabe im Verlauf steht.
test('F-1: Ladeindikator in Buehne und Live-Ausgabefeld erscheint sofort und verschwindet bei der ersten echten Ausgabe', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/aktion')) {
      return { ok: true, json: async () => ({ ok: true, run: { id: 'run_lade', titel: 'Gliederung entwerfen' } }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    p.setup = { vorgaben: true, stilprofil: true, csl: true, referenceDocx: false, stilreferenzen: ['a.md'], forschungsfrage: true, gliederung: false }
    p.status.tore = [
      { nummer: 1, freigegeben: true, datum: '2026-07-01' },
      { nummer: 2, freigegeben: false, datum: null },
      { nummer: 3, freigegeben: false, datum: null },
      { nummer: 4, freigegeben: false, datum: null },
    ]
    speise({ projekt: p, runs: [] })

    const btn = dom.querySelector('#naechster-schritt-knopf button')
    btn.click() // noch VOR der Server-Antwort

    assert.equal(dom.getElementById('buehne-lade').hidden, false, 'Ladeindikator muss sofort in der Buehne erscheinen')
    assert.equal(dom.getElementById('verlauf-lade').hidden, false, 'Ladeindikator muss sofort im Live-Ausgabefeld erscheinen')

    await new Promise((r) => setTimeout(r, 0)) // Server-Antwort trifft ein (lokalerLauf gesetzt)
    assert.equal(dom.getElementById('buehne-lade').hidden, false, 'bleibt sichtbar, solange noch keine echte Ausgabe da ist')

    // Der naechste autoritative 'zustand'-Broadcast bestaetigt den Lauf -- der Indikator bleibt.
    speise({ projekt: p, runs: [{ id: 'run_lade', art: 'gliederung', titel: 'Gliederung entwerfen', zustand: 'LAEUFT', tor: null }] })
    assert.equal(dom.getElementById('buehne-lade').hidden, false, 'bleibt auch nach dem autoritativen zustand-Broadcast sichtbar')
    assert.equal(dom.getElementById('verlauf-lade').hidden, false)

    // Erste echte Ausgabe trifft ein -> Indikator verschwindet an beiden Stellen.
    laufEreignis({ seq: 1, art: 'text', runId: 'run_lade', text: 'Erste echte Ausgabe.' })
    assert.equal(dom.getElementById('buehne-lade').hidden, true, 'verschwindet in der Buehne, sobald echte Ausgabe da ist')
    assert.equal(dom.getElementById('verlauf-lade').hidden, true, 'verschwindet auch im Live-Ausgabefeld')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// E-2 (Testlauf-Befund): nach einem Klick auf "Einlesen" war nicht direkt sichtbar, dass etwas
// laeuft -- die #lauf-anzeige oben rechts ist dezent und leicht zu uebersehen. Das sofortige
// Feedback muss DIREKT AM Aktionsknopf erscheinen (Sperre + Text), fuer jeden Aktionsknopf
// gleichermassen -- hier exemplarisch am "Einlesen"-Knopf der Einrichtung-Checkliste geprueft.
test('E-2: "Einlesen"-Knopf zeigt sofortiges Feedback direkt an sich selbst, nicht nur oben rechts', async () => {
  const urspruenglichesFetch = global.fetch
  let weitermachen
  const wartend = new Promise((r) => { weitermachen = r })
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/aktion')) {
      await wartend // haelt die Server-Antwort an, damit der Zwischenzustand pruefbar ist
      return { ok: true, json: async () => ({ ok: true, run: { id: 'r', titel: 'Vorgaben einlesen' } }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt() // setup.vorgaben ist false -> die Zeile ist "offen" und zeigt den Knopf
    speise({ projekt: p, runs: [] })

    const zeile = [...dom.querySelectorAll('#setup li')].find((z) => z.textContent.includes('Hochschul-Vorgaben'))
    const btn = [...zeile.querySelectorAll('button')].find((b) => b.textContent === 'Einlesen')
    assert.ok(btn, 'Einlesen-Knopf muss existieren')
    const urspruenglicherText = btn.textContent

    btn.click()
    assert.equal(btn.disabled, true, 'Knopf muss sofort gesperrt werden, noch vor der Server-Antwort')
    assert.notEqual(btn.textContent, urspruenglicherText, 'Knopf muss sofortiges Feedback direkt an sich selbst zeigen')
    assert.ok(btn.classList.contains('laedt'), 'Knopf traegt eine erkennbare Lade-Klasse')

    weitermachen()
    await new Promise((r) => setTimeout(r, 0))
    // Der Knopf ist zu diesem Zeitpunkt evtl. schon aus dem DOM verschwunden (kein Re-Render dieser
    // Liste ausgeloest) -- falls noch vorhanden, muss er seinen Ausgangszustand zurueckbekommen haben.
    if (dom.body.contains(btn)) {
      assert.equal(btn.disabled, false)
      assert.equal(btn.textContent, urspruenglicherText)
      assert.ok(!btn.classList.contains('laedt'))
    }
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// Regressionstest (Testlauf-Befund, zweite Sitzung): eine Chat-Nachricht am Tor liess die Tor-Box
// verschwinden und zeigte nur das generische "arbeitet ..." -- ohne jeden Bezug zur gerade
// gesendeten Nachricht. Der Nutzer hielt das faelschlich fuer einen Bug ("Fenster schliesst sich").
test('Chat-Nachricht am Tor: sofortiges Echo im Verlauf + Uebergangstext bis zum ersten Fortschritt', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/nachricht')) return { ok: true, json: async () => ({ ok: true }) }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    const run = { id: 'run_chat', titel: 'Forschungsfrage (TOR 1)', zustand: 'WARTET_AUF_TOR', tor: 1, torFrage: 'Bitte pruefen.' }
    speise({ projekt: p, runs: [run] })

    dom.getElementById('chat-eingabe').value = 'Bitte auch X beruecksichtigen'
    dom.getElementById('chat-senden').click()
    await new Promise((r) => setTimeout(r, 0))

    const echo = dom.querySelector('.v-eigene')
    assert.ok(echo, 'gesendete Nachricht muss sofort im Verlauf erscheinen')
    assert.match(echo.textContent, /Bitte auch X beruecksichtigen/)

    // Server bestaetigt: Lauf faellt auf LAEUFT zurueck (kein Tor mehr), noch kein Fortschritt.
    speise({ projekt: p, runs: [{ ...run, zustand: 'LAEUFT', tor: null, torFrage: null }] })
    assert.match(dom.getElementById('buehne-status').innerHTML, /verarbeitet deine Nachricht/)

    // Erstes echtes Fortschritts-Ereignis trifft ein -> der Uebergangstext hat ausgedient.
    laufEreignis({ art: 'fortschritt', runId: 'run_chat', text: 'liest projekt/planning/forschungsfrage.md' })
    speise({ projekt: p, runs: [{ ...run, zustand: 'LAEUFT', tor: null, torFrage: null }] })
    const statusHtml = dom.getElementById('buehne-status').innerHTML
    assert.doesNotMatch(statusHtml, /verarbeitet deine Nachricht/)
    assert.match(statusHtml, /arbeitet …/)
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// Regressionstest: Agententext im Live-Verlauf enthielt oft Markdown (**fett**), das bisher als
// Rohtext mit sichtbaren Sternchen erschien.
test('Live-Verlauf: Markdown in Agententext wird gerendert statt als Rohtext gezeigt', () => {
  const p = leererProjekt()
  const run = { id: 'run_md', titel: 'Kapitel 3', zustand: 'LAEUFT', tor: null, torFrage: null }
  speise({ projekt: p, runs: [run] })
  laufEreignis({ art: 'text', runId: 'run_md', text: 'Quelle **Mueller (2020)** gefunden.' })
  const zeile = [...dom.querySelectorAll('.v-text')].find((z) => z.textContent.includes('Mueller'))
  assert.ok(zeile, 'Text-Zeile muss erscheinen')
  assert.ok(zeile.innerHTML.includes('<strong>Mueller (2020)</strong>'), 'Markdown-Fett muss gerendert werden')
  assert.ok(!zeile.textContent.includes('**'), 'keine rohen Markdown-Sternchen mehr im sichtbaren Text')
})

test('Live-Verlauf: Gedankenstriche im Agententext werden aus der Anzeige entfernt', () => {
  const p = leererProjekt()
  const run = { id: 'run_dash', titel: 'Kapitel 3', zustand: 'LAEUFT', tor: null, torFrage: null }
  speise({ projekt: p, runs: [run] })
  laufEreignis({ art: 'text', runId: 'run_dash', text: 'Ergebnis — wie erwartet — vollstaendig.' })
  const zeile = [...dom.querySelectorAll('.v-text')].find((z) => z.textContent.includes('vollstaendig'))
  assert.ok(zeile)
  assert.ok(!zeile.textContent.includes('—'), 'kein Gedankenstrich mehr im sichtbaren Live-Verlauf')
})

// F-2/V-3 (Testlauf-Befund): der Live-Verlauf rendert bisher nur zeilenweises Inline-Markdown --
// Ueberschriften (##/###), Trennlinien (---) und GFM-Tabellen kamen als rohes Markdown mit
// sichtbaren |/#/--Zeichen an. Jetzt nutzt der Live-Verlauf denselben Block-Renderer wie die
// Kapitel-Leseansicht/das Ansehen-Overlay (rendereBlockMarkdown aus render-markdown.mjs).
test('F-2/V-3: Live-Verlauf rendert Block-Markdown (Tabelle, Ueberschrift, Trennlinie), nicht roh', () => {
  const p = leererProjekt()
  const run = { id: 'run_block', titel: 'Kapitel 3', zustand: 'LAEUFT', tor: null, torFrage: null }
  speise({ projekt: p, runs: [run] })
  const text = [
    '## Zwischenergebnis',
    '',
    '| Quelle | Jahr |',
    '| --- | --- |',
    '| Mueller | 2020 |',
    '',
    '---',
    '',
    'Weiter geht es.',
  ].join('\n')
  laufEreignis({ art: 'text', runId: 'run_block', text })
  const zeile = [...dom.querySelectorAll('.v-text')].find((z) => z.textContent.includes('Zwischenergebnis'))
  assert.ok(zeile, 'Text-Zeile muss erscheinen')
  assert.match(zeile.innerHTML, /<h3>Zwischenergebnis<\/h3>/, 'Ueberschrift muss als echtes h3 gerendert werden')
  assert.match(zeile.innerHTML, /<table>/, 'GFM-Tabelle muss als echte <table> gerendert werden')
  assert.match(zeile.innerHTML, /<hr>/, 'Trennlinie muss als echtes <hr> gerendert werden')
  assert.ok(!zeile.textContent.includes('|'), 'keine rohen Pipe-Zeichen mehr im sichtbaren Text')
  assert.ok(!zeile.textContent.includes('##'), 'keine rohe Markdown-Raute mehr im sichtbaren Text')
})

// Register-Drift-Warnung (T-2, von "engine-register" ergaenzt): ein stiller Zeilenverlust im
// Quellen-Register bricht keine Validierung und bliebe sonst unbemerkt -- verdient eine auffaellige
// Warnbox (Richtung v-verstoss) statt einer gewoehnlichen Verlaufszeile, die wegscrollt. Das
// Ereignis kommt als art:'text' MIT zusaetzlichem `pruefung: 'register'`.
test('Register-Drift-Warnung: eigener auffaelliger Zweig statt gewoehnlicher Agententext-Zeile', () => {
  const p = leererProjekt()
  const run = { id: 'run_drift', titel: 'Quellen sichten', zustand: 'LAEUFT', tor: null, torFrage: null }
  speise({ projekt: p, runs: [run] })
  laufEreignis({
    art: 'text',
    runId: 'run_drift',
    pruefung: 'register',
    schwere: 'ernst',
    befunde: [{ art: 'zeile_fehlt', schwere: 'ernst', text: 'Eintrag janker2014 fehlt.', key: 'janker2014' }],
    text: '**⚠ Automatische Prüfung des Quellen-Registers: dabei ist etwas verloren gegangen.**\n- Eintrag janker2014 fehlt.\nNichts wurde automatisch geändert oder wiederhergestellt.',
  })
  const zeile = [...dom.querySelectorAll('.v-register-warnung')]
  assert.equal(zeile.length, 1, 'Warnbox muss erscheinen')
  assert.ok(zeile[0].classList.contains('v-verstoss'), 'nutzt die v-verstoss-Warnrichtung')
  assert.ok(zeile[0].classList.contains('ernst'), 'schwere ernst wird sichtbar markiert')
  assert.match(zeile[0].innerHTML, /<strong>/, 'Markdown (fett) im Meldungstext wird gerendert')
  assert.match(zeile[0].textContent, /janker2014/)
  // KEIN "Wiederherstellen"-Knopf -- die Meldung repariert nichts (bewusste Entscheidung, nicht nachruesten).
  assert.equal(zeile[0].querySelectorAll('button').length, 0, 'darf keinen Reparieren-/Wiederherstellen-Knopf haben')
  // Erscheint NICHT zusaetzlich als gewoehnliche .v-text-Zeile (kein doppeltes Rendern).
  assert.equal([...dom.querySelectorAll('.v-text')].filter((z) => z.textContent.includes('janker2014')).length, 0)
})

// Regressionstest (Testlauf-Befund): die "Ansehen"-Dokumentenansicht zeigte .md-Dateien 1:1 als
// Rohtext -- schwer lesbar bei vorgaben.md/forschungsfrage.md/gliederung.md mit viel Formatierung.
test('Dokumente-Ansehen: Markdown-Dateien werden gerendert, nicht als Rohtext gezeigt', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/datei')) {
      return { ok: true, json: async () => ({ text: '# Vorgaben\n\nZitiersystem: **APA 7**.' }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    p.setup = { ...p.setup, vorgaben: true }
    speise({ projekt: p, runs: [] })

    const zeile = [...dom.querySelectorAll('#dokumente-liste .dok-zeile')].find((z) => z.textContent.includes('Vorgaben'))
    zeile.querySelector('.tat').click()
    await new Promise((r) => setTimeout(r, 0))

    const inhalt = dom.getElementById('datei-inhalt')
    assert.ok(inhalt.classList.contains('lese-inhalt'), 'Markdown-Datei muss die Lese-Typografie bekommen')
    assert.ok(inhalt.innerHTML.includes('<h2>Vorgaben</h2>'), 'Ueberschrift muss gerendert werden')
    assert.ok(inhalt.innerHTML.includes('<strong>APA 7</strong>'), 'Fett muss gerendert werden')
    assert.ok(!inhalt.textContent.includes('# Vorgaben'), 'keine rohe Markdown-Raute mehr im sichtbaren Text')

    const box = dom.getElementById('datei-overlay').querySelector('.overlay-box')
    assert.ok(box.classList.contains('gross'), 'Overlay muss die breitere gross-Klasse nutzen')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// V-1 (Testlauf-Befund): "Quellen-Register ansehen" zeigte quellen-register.csv bisher als rohen,
// kommareichen Text -- kaum lesbar. CSV rendert jetzt als echte <table> (rendereCsvTabelle aus
// render-markdown.mjs), auch mit gequoteten, kommareichen Feldern.
test('V-1: CSV im Ansehen-Overlay rendert als lesbare Tabelle, auch mit gequoteten Feldern', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/datei')) {
      return {
        ok: true,
        json: async () => ({ text: 'key,autor,notiz\nmueller2020,Müller,"Enthält, ein Komma"\n' }),
      }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    const runs = [{ id: 'run_sicht', art: 'scan-quellen', titel: 'Quellen sichten', zustand: 'WARTET_AUF_TOR', tor: 'sichtung', torFrage: 'Bitte pruefen.' }]
    speise({ projekt: p, runs })

    const btn = [...dom.querySelectorAll('.tor-doc')].find((b) => b.textContent === 'Quellen-Register ansehen')
    assert.ok(btn, 'Knopf muss existieren')
    btn.click()
    await new Promise((r) => setTimeout(r, 0))

    const inhalt = dom.getElementById('datei-inhalt')
    assert.match(inhalt.innerHTML, /<table>/, 'CSV muss als echte <table> gerendert werden')
    assert.match(inhalt.innerHTML, /<th>key<\/th>/, 'Kopfzeile muss als <th> gerendert werden')
    assert.match(inhalt.textContent, /Enthält, ein Komma/, 'gequotetes Feld mit eingebettetem Komma bleibt EIN Zellwert')
    assert.ok(!inhalt.textContent.includes('mueller2020,Müller'), 'kein roher CSV-Text mehr sichtbar')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// Regressionstest (Testlauf-Befund, zweite Sitzung): rechercheplaner war weder Skill noch
// GUI-Aktion -- das Cockpit sprang nach TOR 2 direkt zum PDF-Hochladen, ohne je Suchstrings oder
// Datenbanken/Plattformen (Google Scholar etc.) vorzuschlagen.
test('Naechster Schritt empfiehlt Sucheaufträge nach TOR 2, bevor PDFs hochgeladen werden', async () => {
  const urspruenglichesFetch = global.fetch
  let gesendeterBody = null
  global.fetch = async (pfad, opt) => {
    if (String(pfad).includes('/api/aktion')) {
      gesendeterBody = JSON.parse(opt.body)
      return { ok: true, json: async () => ({ ok: true, run: { id: 'run_r', titel: 'Sucheaufträge erstellen' } }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    p.setup = { ...p.setup, vorgaben: true, forschungsfrage: true, gliederung: true, suchauftraege: false }
    p.status.tore = [
      { nummer: 1, freigegeben: true, datum: '2026-07-01' },
      { nummer: 2, freigegeben: true, datum: '2026-07-02' },
      { nummer: 3, freigegeben: false, datum: null },
      { nummer: 4, freigegeben: false, datum: null },
    ]
    speise({ projekt: p, runs: [] })

    assert.match(dom.getElementById('naechster-schritt-text').textContent, /Sucheaufträge|Google Scholar/)
    const btn = dom.querySelector('#naechster-schritt-knopf button')
    btn.click()
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(gesendeterBody.was, 'rechercheplan')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('Dokumente-Karte zeigt Sucheaufträge-Link, sobald suchauftraege.md ausgefuellt ist', () => {
  const p = leererProjekt()
  p.setup = { ...p.setup, suchauftraege: true }
  speise({ projekt: p, runs: [] })
  const zeilen = [...dom.querySelectorAll('#dokumente-liste .dok-zeile')]
  assert.ok(zeilen.some((z) => z.textContent.includes('Sucheaufträge')))
})

// Q-1 (Testlauf-Befund): Suchstrings in suchauftraege.md stehen in Backticks, waren aber weder
// hervorgehoben noch einzeln kopierbar. inline() rendert Backticks jetzt als <code> (V-2, "renderer"),
// hier kommt der Kopier-Knopf direkt daneben dazu -- gilt allgemein fuer jede <code>-Spanne im
// Ansehen-Overlay (nicht nur suchauftraege.md, das deckt auch die Quellen-Landkarte mit ab).
test('Q-1: Suchstrings (Code-Spannen) im Ansehen-Overlay bekommen einen Kopier-Knopf', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/datei')) {
      return { ok: true, json: async () => ({ text: 'Suchstring: `"cooperative learning" AND "primary school"`' }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  const kopiert = []
  global.navigator.clipboard.writeText = async (t) => { kopiert.push(t) }
  try {
    const p = leererProjekt()
    p.setup = { ...p.setup, suchauftraege: true }
    speise({ projekt: p, runs: [] })

    const zeile = [...dom.querySelectorAll('#dokumente-liste .dok-zeile')].find((z) => z.textContent.includes('Sucheaufträge'))
    zeile.querySelector('.tat').click()
    await new Promise((r) => setTimeout(r, 0))

    const inhalt = dom.getElementById('datei-inhalt')
    const code = inhalt.querySelector('code')
    assert.ok(code, 'Suchstring muss als <code> erscheinen')
    assert.equal(code.textContent, '"cooperative learning" AND "primary school"')
    const btn = code.nextElementSibling
    assert.ok(btn && btn.classList.contains('code-kopieren'), 'Kopier-Knopf muss direkt neben dem Code stehen')

    btn.click()
    await new Promise((r) => setTimeout(r, 0))
    assert.deepEqual(kopiert, ['"cooperative learning" AND "primary school"'])
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// Regressionstest: "Quellen sichten"/"pruefen" hatten bisher nur den einen ephemeren Platz in der
// Naechster-Schritt-Karte -- kein dauerhaft sichtbarer Knopf, sobald eine andere Empfehlung Vorrang
// hatte (Nutzer-Befund: "ich sehe auch noch kein Quellen-Scan-Button oder so").
test('Quellen-Karte: dauerhafte Aktions-Knoepfe statt nur ephemerer Naechster-Schritt-Empfehlung', async () => {
  const urspruenglichesFetch = global.fetch
  let gesendeterBody = null
  global.fetch = async (pfad, opt) => {
    if (String(pfad).includes('/api/aktion')) {
      gesendeterBody = JSON.parse(opt.body)
      return { ok: true, json: async () => ({ ok: true, run: { id: 'r', titel: 't' } }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    p.setup = { ...p.setup, suchauftraege: true }
    p.status.tore = [
      { nummer: 1, freigegeben: true, datum: '2026-07-01' },
      { nummer: 2, freigegeben: true, datum: '2026-07-02' },
      { nummer: 3, freigegeben: false, datum: null },
      { nummer: 4, freigegeben: false, datum: null },
    ]
    p.quellen = {
      dateien: ['a.pdf', 'b.pdf'], anzahlDateien: 2,
      register: [{ key: 'x2020', autor: 'X', jahr: '2020', titel: 'T', status: 'GESCANNT', datei: 'a.pdf', dateiVorhanden: true }],
      anzahlRegister: 1, citable: 0, nachStatus: { GESCANNT: 1 },
      verwaisteDateien: ['b.pdf'], fehlendeDateien: [], citableOhneDatei: [],
    }
    speise({ projekt: p, runs: [] })

    const knoepfe = [...dom.querySelectorAll('#quellen-aktionen button')]
    const namen = knoepfe.map((b) => b.textContent)
    assert.ok(namen.some((n) => n.includes('Sucheaufträge aktualisieren')), 'Sucheauftraege-Aktion muss erscheinen')
    assert.ok(namen.some((n) => n.includes('Neue PDFs sichten (1)')), 'Sicht-Aktion muss die Anzahl zeigen')
    assert.ok(namen.some((n) => n.includes('Auf Zitierfähigkeit prüfen (1)')), 'Pruef-Aktion muss die Anzahl zeigen')

    knoepfe.find((b) => b.textContent.includes('Neue PDFs sichten')).click()
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(gesendeterBody.was, 'scan-quellen')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('Quellen-Aktionen bleiben waehrend eines laufenden Vorgangs verborgen', () => {
  const p = leererProjekt()
  p.setup = { ...p.setup, suchauftraege: false }
  p.status.tore = [
    { nummer: 1, freigegeben: true, datum: '2026-07-01' },
    { nummer: 2, freigegeben: true, datum: '2026-07-02' },
    { nummer: 3, freigegeben: false, datum: null },
    { nummer: 4, freigegeben: false, datum: null },
  ]
  p.quellen.verwaisteDateien = ['a.pdf']
  const run = { id: 'r1', titel: 'Kapitel 1', zustand: 'LAEUFT', tor: null, torFrage: null }
  speise({ projekt: p, runs: [run] })
  assert.equal(dom.querySelectorAll('#quellen-aktionen button').length, 0)
})

// Regressionstest: der Live-Verlauf eines gescheiterten Laufs war nach einem Server-Neustart
// unwiederbringlich weg (nur im Speicher gehalten). engine.mjs schreibt jedes Ereignis jetzt
// zusaetzlich auf die Platte mit (verlauf-persistenz.mjs, GET /api/verlauf liest es zurueck).
test('Gescheiterter Lauf: "Verlauf dieses Laufs ansehen" laedt den persistierten Verlauf nach', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/verlauf')) {
      return {
        ok: true,
        json: async () => ({
          ereignisse: [
            { art: 'text', text: 'liest projekt/planning/forschungsfrage.md' },
            { art: 'ende', fehler: true },
          ],
        }),
      }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    // Eigener, im Rest der Datei unbenutzter Lauf-Id -- letzterFehlerRunId/verlaufPufferRunId sind
    // App-weiter Zustand, der ueber Tests hinweg im selben DOM-Modul erhalten bleibt (ein
    // wiederverwendetes 'run_fehl' aus einem frueheren Test wuerde die Box hier faelschlich
    // unterdruecken, weil sie dort schon als "gesehen" markiert wurde).
    speise({
      projekt: p,
      runs: [{ id: 'run_fehl_persistenz', titel: 'Kapitel 5', zustand: 'FEHLER', fehlerAnzeige: 'Es ist ein technischer Fehler aufgetreten.' }],
    })

    const knopf = [...dom.querySelectorAll('#verlauf button')].find((b) => b.textContent.includes('Verlauf dieses Laufs ansehen'))
    assert.ok(knopf, 'Knopf muss bei einem gescheiterten Lauf erscheinen')
    knopf.click()
    await new Promise((r) => setTimeout(r, 0))

    assert.match(dom.getElementById('verlauf').textContent, /forschungsfrage\.md/)
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// Regressionstest: CSL-Auswahl als durchsuchbares Dropdown (baut auf F8 auf, "nur Stufe 1" laut
// STATUS.md) -- der "Suchen"-Knopf oeffnet eine Trefferliste, ein Klick uebernimmt den Stil.
test('CSL-Suche: Knopf oeffnet Overlay, Eingabe sucht (debounced), Klick uebernimmt den Stil', async () => {
  const urspruenglichesFetch = global.fetch
  const angefragt = []
  global.fetch = async (pfad, opt) => {
    const s = String(pfad)
    if (s.includes('/api/csl-suche')) {
      angefragt.push(s)
      return { ok: true, json: async () => ({ treffer: [{ dateiname: 'dgps.csl', titel: 'Deutsche Gesellschaft für Psychologie' }] }) }
    }
    if (s.includes('/api/csl-uebernehmen')) {
      angefragt.push({ pfad: s, body: JSON.parse(opt.body) })
      return { ok: true, json: async () => ({ ok: true }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = leererProjekt()
    speise({ projekt: p, runs: [] })

    const zeile = [...dom.querySelectorAll('#setup li')].find((z) => z.textContent.includes('Zitierstil'))
    const suchBtn = [...zeile.querySelectorAll('button')].find((b) => b.textContent === 'Suchen')
    assert.ok(suchBtn, 'CSL-Suchen-Knopf muss neben dem Upload existieren')
    suchBtn.click()
    assert.equal(dom.getElementById('csl-overlay').hidden, false)
    await new Promise((r) => setTimeout(r, 0)) // initiale Suche mit leerer Eingabe (kein Debounce)

    dom.getElementById('csl-suche').value = 'psychologie'
    dom.getElementById('csl-suche').dispatchEvent(new window.Event('input'))
    await new Promise((r) => setTimeout(r, 250)) // Debounce (200ms) abwarten

    const treffer = [...dom.querySelectorAll('#csl-treffer .csl-treffer-knopf')]
    assert.equal(treffer.length, 1)
    assert.match(treffer[0].textContent, /Psychologie/)

    treffer[0].click()
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(dom.getElementById('csl-overlay').hidden, true, 'Overlay muss nach Uebernahme schliessen')
    const uebernahme = angefragt.find((a) => a && a.pfad && a.pfad.includes('csl-uebernehmen'))
    assert.equal(uebernahme.body.dateiname, 'dgps.csl')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// Regressionstest: die Kopfzeilen-Anzeige zeigte bisher nur eine einzelne Zahl fuer die laufende
// (per Reload verlorene) Browser-Sitzung -- keine Historie ueber Sitzungen/Tage hinweg.
// Regression: der Knopf war vor dem ersten Token-Ereignis textlos und schrumpfte damit auf wenige
// Pixel -- die Kostenuebersicht war beim Laden (und nach jedem Reload) faktisch unsichtbar, weil
// renderKosten() ausschliesslich im Token-Handler lief.
test('Token-Statistik: Knopf ist schon vor dem ersten Lauf beschriftet', () => {
  const knopf = dom.getElementById('kosten')
  assert.ok(knopf, 'Kosten-Knopf muss existieren')
  assert.ok(
    knopf.textContent.trim().length > 0,
    'Der Knopf braucht beim Laden eine Beschriftung — ohne Text ist er auf dem Bildschirm nicht auffindbar',
  )
})

// D-2 (Testlauf-Befund): "Insgesamt 14583k Token", Modell-Zeilen aber nur "4181k" -- ausserdem rundete
// die alte Formel ((n/1000).toFixed(0)) jede Zahl unter 500 zu "0k Token", obwohl tatsaechlich Token
// verbraucht wurden ("keine Tokens" fuer eine Nutzerin ohne Systemkenntnis). formatiereTokens() aus
// token-historie.mjs zeigt kleine Zahlen exakt und wechselt erst ab 1000/1_000_000 auf k/M.
test('D-2: Kleine Token-Zahlen zeigen die exakte Zahl statt "0k Token" (Kopfzeilen-Knopf)', () => {
  const p = leererProjekt()
  speise({ projekt: p, runs: [] })
  laufEreignis({ art: 'usage', input: 250, output: 40 })
  const text = dom.getElementById('kosten').textContent
  assert.match(text, /290 Token/, 'kleine Summen muessen exakt angezeigt werden')
  assert.ok(!text.includes('0k Token'), 'darf nicht faelschlich auf "0k Token" runden')
})

test('D-2: Token-Statistik-Popover nutzt denselben Formatter (k/M-Einheitenwechsel)', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/token-historie')) {
      return {
        ok: true,
        json: async () => ({
          eintraege: [
            { runId: 'r1', datum: '2026-07-20T09:00:00.000Z', inputTokens: 2_500_000, outputTokens: 0, kostenUsd: 3 },
          ],
        }),
      }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    speise({ projekt: leererProjekt(), runs: [] })
    dom.getElementById('kosten').click()
    await new Promise((r) => setTimeout(r, 0))
    const text = dom.getElementById('kosten-popover').textContent
    assert.match(text, /2\.5M Token/, 'grosse Zahlen wechseln auf M statt immer nur k')
    dom.getElementById('kopf-phase').dispatchEvent(new window.Event('click', { bubbles: true }))
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('Token-Statistik-Popover: Klick oeffnet Historie-Aufschluesselung, Klick ausserhalb schliesst', async () => {
  const urspruenglichesFetch = global.fetch
  const heute = new Date().toISOString().slice(0, 10)
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/token-historie')) {
      return {
        ok: true,
        json: async () => ({
          eintraege: [
            { runId: 'r1', datum: `${heute}T09:00:00.000Z`, inputTokens: 1000, outputTokens: 0, kostenUsd: 0.1 },
            { runId: 'r2', datum: '2020-01-01T09:00:00.000Z', inputTokens: 2000, outputTokens: 0, kostenUsd: 0.2 },
          ],
        }),
      }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    speise({ projekt: leererProjekt(), runs: [] })
    dom.getElementById('kosten').click()
    await new Promise((r) => setTimeout(r, 0))

    const pop = dom.getElementById('kosten-popover')
    assert.equal(pop.hidden, false, 'Popover muss nach Klick sichtbar sein')
    assert.match(pop.textContent, /Diese Sitzung/)
    assert.match(pop.textContent, /Heute/)
    assert.match(pop.textContent, /Insgesamt/)
    assert.match(pop.textContent, /0\.30 \$/, 'Gesamtkosten muessen ueber beide Eintraege summiert sein')

    // Klick ausserhalb schliesst das Popover wieder.
    dom.getElementById('kopf-phase').dispatchEvent(new window.Event('click', { bubbles: true }))
    assert.equal(pop.hidden, true)
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// Neu: Modell-Aufschluesselung im Popover (GUI-Auftrag "Modell-Aufschluesselung in der Anzeige").
// `modelle` ist am Eintrag optional -- Server liefert es erst ab dieser Erweiterung.
test('Token-Statistik-Popover: Modell-Aufschluesselung erscheint sortiert nach Kosten absteigend', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/token-historie')) {
      return {
        ok: true,
        json: async () => ({
          eintraege: [
            {
              runId: 'r1', datum: '2026-07-20T09:00:00.000Z', inputTokens: 1000, outputTokens: 0, kostenUsd: 0.15,
              modelle: {
                'claude-sonnet-5': { inputTokens: 200, outputTokens: 0, kostenUsd: 0.02 },
                'claude-opus-4-8': { inputTokens: 800, outputTokens: 0, kostenUsd: 0.13 },
              },
            },
          ],
        }),
      }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    speise({ projekt: leererProjekt(), runs: [] })
    dom.getElementById('kosten').click()
    await new Promise((r) => setTimeout(r, 0))

    const pop = dom.getElementById('kosten-popover')
    const zeilen = [...pop.querySelectorAll('.kosten-zeile')].map((z) => z.textContent)
    const opusIndex = zeilen.findIndex((t) => t.includes('Opus 4.8'))
    const sonnetIndex = zeilen.findIndex((t) => t.includes('Sonnet 5'))
    assert.ok(opusIndex !== -1, 'freundlicher Name "Opus 4.8" muss erscheinen, nicht der Rohname')
    assert.ok(sonnetIndex !== -1, 'freundlicher Name "Sonnet 5" muss erscheinen')
    assert.ok(opusIndex < sonnetIndex, 'teuerstes Modell (Opus, 0.13 $) muss vor dem billigeren (Sonnet, 0.02 $) stehen')

    // Popover wieder schliessen, sonst toggelt der naechste Test-Klick es nur zu, statt frische
    // Daten zu laden (Klick am Knopf toggelt, oeffnet nicht bedingungslos neu).
    dom.getElementById('kopf-phase').dispatchEvent(new window.Event('click', { bubbles: true }))
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('Token-Statistik-Popover: unbekannter Modellname faellt auf den Rohnamen zurueck', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/token-historie')) {
      return {
        ok: true,
        json: async () => ({
          eintraege: [{
            runId: 'r1', datum: '2026-07-20T09:00:00.000Z', inputTokens: 100, outputTokens: 0, kostenUsd: 0.01,
            modelle: { 'claude-zukunft-99': { inputTokens: 100, outputTokens: 0, kostenUsd: 0.01 } },
          }],
        }),
      }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    speise({ projekt: leererProjekt(), runs: [] })
    dom.getElementById('kosten').click()
    await new Promise((r) => setTimeout(r, 0))

    const pop = dom.getElementById('kosten-popover')
    assert.match(pop.textContent, /claude-zukunft-99/, 'unbekanntes Modell darf nicht spurlos verschwinden')

    dom.getElementById('kopf-phase').dispatchEvent(new window.Event('click', { bubbles: true }))
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// T-1 (Testlauf-Befund): "Insgesamt 14583k Token", Modell-Zeilen summierten sich aber nur zu 4186k --
// Fehllaeufe (abgestuerzt vor der SDK-result-Message) blaehen die Gesamtsumme auf, tauchen aber in
// keiner Modell-Zeile auf. engine-register liefert dafuer den Pseudo-Modellschluessel
// '__ohne_zuordnung__' (aggregiereHistorie summiert ihn bereits korrekt mit); hier braucht es nur den
// laienverstaendlichen Anzeigenamen in MODELL_NAMEN, damit die Zeilen sichtbar zur Gesamtsumme aufgehen.
test('T-1: Token-Zeile "ohne Modell-Zuordnung" bekommt einen laienverstaendlichen Namen', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/token-historie')) {
      return {
        ok: true,
        json: async () => ({
          eintraege: [{
            runId: 'r1', datum: '2026-07-20T09:00:00.000Z', inputTokens: 1000, outputTokens: 0, kostenUsd: 0.1,
            modelle: { '__ohne_zuordnung__': { inputTokens: 1000, outputTokens: 0, kostenUsd: 0.1 } },
          }],
        }),
      }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    speise({ projekt: leererProjekt(), runs: [] })
    dom.getElementById('kosten').click()
    await new Promise((r) => setTimeout(r, 0))

    const pop = dom.getElementById('kosten-popover')
    assert.match(pop.textContent, /ohne Modell-Zuordnung/, 'laienverstaendlicher Name statt des rohen Schluessels')
    assert.ok(!pop.textContent.includes('__ohne_zuordnung__'), 'der rohe Systemschluessel darf nicht sichtbar sein')

    dom.getElementById('kopf-phase').dispatchEvent(new window.Event('click', { bubbles: true }))
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('Token-Statistik-Popover: ohne Modelldaten (nur alte Eintraege) bleibt die Aufschluesselung ganz weg', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/token-historie')) {
      return {
        ok: true,
        json: async () => ({
          eintraege: [
            { runId: 'r1', datum: '2026-07-20T09:00:00.000Z', inputTokens: 1000, outputTokens: 0, kostenUsd: 0.1 },
          ],
        }),
      }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    speise({ projekt: leererProjekt(), runs: [] })
    dom.getElementById('kosten').click()
    await new Promise((r) => setTimeout(r, 0))

    const pop = dom.getElementById('kosten-popover')
    assert.equal(pop.querySelector('.kosten-trenner'), null, 'kein Trenner ohne Modelldaten -- keine leere Aufschluesselung zeigen')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// Regressionstest: OpenAlex-Quellenvorschläge (reine Vorschlagsschicht, Grundgesetz 3 bleibt
// unangetastet -- kein "Übernehmen"-Knopf, nur externe Links zum manuellen Sichten/Herunterladen).
test('Quellen-Vorschläge: Knopf öffnet Overlay, Suche (debounced) zeigt Treffer mit externen Links', async () => {
  const urspruenglichesFetch = global.fetch
  let angefragt = null
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/quellen-vorschlaege')) {
      angefragt = String(pfad)
      return {
        ok: true,
        json: async () => ({
          treffer: [
            {
              titel: 'Klassenrat in der Grundschule',
              autoren: ['A. Müller'],
              jahr: 2019,
              abstract: 'Ein Abstract zur Wirkung des Klassenrats.',
              oaPdfUrl: 'https://example.org/x.pdf',
              landingUrl: 'https://openalex.org/W123',
            },
          ],
        }),
      }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    speise({ projekt: leererProjekt(), runs: [] })
    dom.getElementById('vorschlaege-oeffnen').click()
    assert.equal(dom.getElementById('vorschlaege-overlay').hidden, false)

    dom.getElementById('vorschlaege-suche').value = 'Klassenrat'
    dom.getElementById('vorschlaege-suche').dispatchEvent(new window.Event('input'))
    await new Promise((r) => setTimeout(r, 350)) // Debounce (300ms) abwarten

    assert.match(angefragt, /q=Klassenrat/)
    const zeile = dom.querySelector('.vorschlaege-zeile')
    assert.ok(zeile, 'Treffer-Zeile muss erscheinen')
    assert.match(zeile.textContent, /Klassenrat in der Grundschule/)
    assert.match(zeile.textContent, /A\. Müller/)

    const links = [...zeile.querySelectorAll('a')]
    assert.ok(!zeile.querySelector('button:not(.icon-knopf)'), 'kein Uebernehmen-Knopf -- reine Vorschlagsschicht')
    const pdfLink = links.find((a) => a.textContent === 'PDF öffnen')
    assert.ok(pdfLink)
    assert.equal(pdfLink.target, '_blank')
    assert.match(pdfLink.rel, /noopener/)
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

// --- Unterkapitel-Anzeige (aus den ##/###-Ueberschriften, Variante B: "hat Text") ---

test('Unterkapitel: Baum wird gerendert, Marken und "mit Text"-Zaehler stimmen', () => {
  const p = leererProjekt()
  p.gliederung = { vorhanden: true, kapitel: [{ nummer: 2, titel: 'Grundlagen' }], raw: '' }
  p.kapitelDateien = [{
    datei: '02-grundlagen.md', pfad: 'projekt/chapters/02-grundlagen.md', nummer: 2, titel: 'Grundlagen',
    woerter: 1240, anker: ['K02-C01'], zitate: [],
    unterkapitel: [
      { nummer: '2.1', titel: 'Begriffsklaerung', ebene: 2, woerter: 320, hatText: true },
      { nummer: '2.2', titel: 'Emotionale Kompetenz', ebene: 2, woerter: 0, hatText: false },
      { nummer: '2.2.1', titel: 'Teilaspekt', ebene: 3, woerter: 90, hatText: true },
    ],
  }]
  speise({ projekt: p, runs: [] })
  const zeilen = [...dom.querySelectorAll('.unterkapitel-zeile')]
  assert.equal(zeilen.length, 3, 'drei Unterkapitel-Zeilen')
  assert.ok(dom.querySelector('.unterkapitel-zeile.unter-ebene-3'), 'Ebene-3-Unterkapitel wird eingerueckt')
  assert.ok(zeilen[0].querySelector('.unterkapitel-marke.an'), '2.1 hat Text -> aktive Marke')
  assert.ok(!zeilen[1].querySelector('.unterkapitel-marke.an'), '2.2 leer -> keine aktive Marke')
  assert.match(dom.querySelector('.kapitel-zeile .kapitel-meta').textContent, /2\/3 mit Text/)
  assert.match(zeilen[0].textContent, /320 W/)
  assert.match(zeilen[0].textContent, /2\.1 Begriffsklaerung/)
})

test('Unterkapitel: Einklapp-Dreieck blendet die Liste aus und wechselt das Symbol (und zurueck)', () => {
  const p = leererProjekt()
  p.gliederung = { vorhanden: true, kapitel: [{ nummer: 2, titel: 'Grundlagen' }], raw: '' }
  p.kapitelDateien = [{
    datei: '02-grundlagen.md', pfad: 'projekt/chapters/02-grundlagen.md', nummer: 2, titel: 'Grundlagen',
    woerter: 500, anker: [], zitate: [],
    unterkapitel: [{ nummer: '2.1', titel: 'Eins', ebene: 2, woerter: 100, hatText: true }],
  }]
  speise({ projekt: p, runs: [] })
  const einklapp = dom.querySelector('.kapitel-einklapp')
  const unterliste = dom.querySelector('.kapitel-unterliste')
  assert.ok(einklapp && unterliste)
  assert.equal(einklapp.textContent, '▾', 'ausgeklappt zu Beginn')
  assert.notEqual(unterliste.style.display, 'none')
  einklapp.click()
  assert.equal(unterliste.style.display, 'none', 'nach Klick eingeklappt')
  assert.equal(einklapp.textContent, '▸', 'Symbol wechselt zu eingeklappt')
  // Zweiter Klick klappt wieder aus -- und stellt zugleich den modul-globalen Klappzustand wieder her,
  // damit dieser Test keinen Folgetest beeinflusst.
  einklapp.click()
  assert.notEqual(unterliste.style.display, 'none', 'nach zweitem Klick wieder ausgeklappt')
  assert.equal(einklapp.textContent, '▾')
})

test('Unterkapitel: Kapitel ohne Unterueberschriften -> leerer Platzhalter, keine Liste, kein Zaehler', () => {
  const p = leererProjekt()
  p.gliederung = { vorhanden: true, kapitel: [{ nummer: 1, titel: 'Einleitung' }], raw: '' }
  p.kapitelDateien = [{
    datei: '01-einleitung.md', pfad: 'projekt/chapters/01-einleitung.md', nummer: 1, titel: 'Einleitung',
    woerter: 200, anker: [], zitate: [], unterkapitel: [],
  }]
  speise({ projekt: p, runs: [] })
  assert.equal(dom.querySelectorAll('.kapitel-unterliste').length, 0, 'keine Unterliste ohne Unterkapitel')
  assert.ok(dom.querySelector('.kapitel-einklapp.leer'), 'leerer Platzhalter statt interaktivem Dreieck')
  assert.ok(!dom.querySelector('.kapitel-zeile .kapitel-meta').textContent.includes('mit Text'), 'kein Zaehler ohne Unterkapitel')
})

// Regression (adversarielle Nachpruefung): der eingeklappte Zustand MUSS einen erneuten Render
// ueberleben -- genau der Daseinszweck des modul-globalen Sets eingeklappteKapitel. Ohne diesen Test
// bliebe eine "pro Render geleerte Menge"-Regression unsichtbar (Liste klappt bei jedem WS-Update auf).
test('Unterkapitel: eingeklappter Zustand ueberlebt einen erneuten Render (zweites speise)', () => {
  const p = leererProjekt()
  p.gliederung = { vorhanden: true, kapitel: [{ nummer: 2, titel: 'Grundlagen' }], raw: '' }
  p.kapitelDateien = [{
    datei: '02-grundlagen.md', pfad: 'projekt/chapters/02-grundlagen.md', nummer: 2, titel: 'Grundlagen',
    woerter: 500, anker: [], zitate: [],
    unterkapitel: [{ nummer: '2.1', titel: 'Eins', ebene: 2, woerter: 100, hatText: true }],
  }]
  speise({ projekt: p, runs: [] })
  dom.querySelector('.kapitel-einklapp:not(.leer)').click()
  assert.equal(dom.querySelector('.kapitel-unterliste').style.display, 'none', 'nach Klick eingeklappt')
  // Zweiter Render wie ein WS-'zustand'-Broadcast: der Klappzustand muss erhalten bleiben.
  speise({ projekt: p, runs: [] })
  assert.equal(dom.querySelector('.kapitel-unterliste').style.display, 'none', 'bleibt nach Re-Render eingeklappt')
  assert.equal(dom.querySelector('.kapitel-einklapp:not(.leer)').textContent, '▸', 'Dreieck bleibt eingeklappt nach Re-Render')
  // Aufraeumen: wieder ausklappen, damit das modul-globale Set keinen Folgetest beeinflusst.
  dom.querySelector('.kapitel-einklapp:not(.leer)').click()
})

// Regression (adversarielle Nachpruefung): Einklappen eines Kapitels darf NUR dessen eigene Liste
// betreffen. Faengt die Closure-Falle ab (wuerde `unterliste` aus der Schleife gezogen, klappte ein
// Klick auf Kapitel A die Liste des zuletzt gerenderten Kapitels ein).
test('Unterkapitel: Einklappen eines Kapitels laesst die Liste eines anderen unangetastet', () => {
  const p = leererProjekt()
  p.gliederung = { vorhanden: true, kapitel: [{ nummer: 2, titel: 'Zwei' }, { nummer: 3, titel: 'Drei' }], raw: '' }
  p.kapitelDateien = [
    { datei: '02-zwei.md', pfad: 'projekt/chapters/02-zwei.md', nummer: 2, titel: 'Zwei', woerter: 300, anker: [], zitate: [], unterkapitel: [{ nummer: '2.1', titel: 'A', ebene: 2, woerter: 50, hatText: true }] },
    { datei: '03-drei.md', pfad: 'projekt/chapters/03-drei.md', nummer: 3, titel: 'Drei', woerter: 300, anker: [], zitate: [], unterkapitel: [{ nummer: '3.1', titel: 'B', ebene: 2, woerter: 50, hatText: true }] },
  ]
  speise({ projekt: p, runs: [] })
  const toggles = [...dom.querySelectorAll('.kapitel-einklapp:not(.leer)')]
  const listen = [...dom.querySelectorAll('.kapitel-unterliste')]
  assert.equal(toggles.length, 2)
  assert.equal(listen.length, 2)
  toggles[0].click() // nur Kapitel 2 einklappen
  assert.equal(listen[0].style.display, 'none', 'Kapitel 2 ist eingeklappt')
  assert.notEqual(listen[1].style.display, 'none', 'Kapitel 3 bleibt ausgeklappt')
  toggles[0].click() // aufraeumen (Set wieder leeren)
})

// --- G-1: unterkapitelweise schreiben/ueberarbeiten (Mittelweg C) ---

function projektMitUnterkapiteln(unterkapitel) {
  const p = leererProjekt()
  p.gliederung = { vorhanden: true, kapitel: [{ nummer: 2, titel: 'Grundlagen' }], raw: '' }
  p.kapitelDateien = [{
    datei: '02-grundlagen.md', pfad: 'projekt/chapters/02-grundlagen.md', nummer: 2, titel: 'Grundlagen',
    woerter: 500, anker: [], zitate: [], unterkapitel,
  }]
  return p
}

test('G-1: leeres Unterkapitel (○) mit Nummer bekommt einen "Schreiben"-Knopf, der /kapitel NN 2.2 anstoesst', async () => {
  const urspruenglichesFetch = global.fetch
  let body = null
  global.fetch = async (pfad, opt) => {
    if (String(pfad).includes('/api/aktion')) body = JSON.parse(opt.body)
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = projektMitUnterkapiteln([
      { nummer: '2.1', titel: 'Voll', ebene: 2, woerter: 200, hatText: true },
      { nummer: '2.2', titel: 'Leer', ebene: 2, woerter: 0, hatText: false },
    ])
    speise({ projekt: p, runs: [] })
    const zeilen = [...dom.querySelectorAll('.unterkapitel-zeile')]
    const schreiben = zeilen[1].querySelector('.unter-knopf')
    assert.ok(schreiben, 'leeres Unterkapitel hat einen Aktions-Knopf')
    assert.equal(schreiben.textContent, 'Schreiben')
    schreiben.click()
    await new Promise((r) => setTimeout(r, 0))
    assert.deepEqual(body, { was: 'kapitel', nummer: 2, unterkapitel: '2.2' })
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('G-1: gefuelltes Unterkapitel (✓) bekommt "Überarbeiten"; das Absenden stellt "Unterkapitel 2.1:" voran', async () => {
  const urspruenglichesFetch = global.fetch
  let body = null
  global.fetch = async (pfad, opt) => {
    if (String(pfad).includes('/api/aktion')) body = JSON.parse(opt.body)
    return { ok: true, json: async () => ({}) }
  }
  try {
    const p = projektMitUnterkapiteln([{ nummer: '2.1', titel: 'Voll', ebene: 2, woerter: 200, hatText: true }])
    speise({ projekt: p, runs: [] })
    const knopf = dom.querySelector('.unterkapitel-zeile .unter-knopf')
    assert.equal(knopf.textContent, 'Überarbeiten')
    knopf.click()
    // Overlay ist offen und auf das Unterkapitel bezogen.
    assert.equal(dom.getElementById('ueberarbeiten-overlay').hidden, false)
    assert.match(dom.getElementById('ueberarbeiten-titel').textContent, /Unterkapitel 2\.1/)
    dom.getElementById('ueberarbeiten-wunsch').value = 'Den ersten Absatz kürzen.'
    dom.getElementById('ueberarbeiten-start').click()
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(body.was, 'ueberarbeiten')
    assert.equal(body.nummer, 2)
    assert.equal(body.wunsch, 'Unterkapitel 2.1: Den ersten Absatz kürzen.')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('G-1: laeuft bereits ein Lauf, erscheint KEIN Unterkapitel-Aktionsknopf', () => {
  const p = projektMitUnterkapiteln([{ nummer: '2.1', titel: 'Voll', ebene: 2, woerter: 200, hatText: true }])
  const runs = [{ id: 'run_aktiv', art: 'kapitel', titel: 'Kapitel 2', kapitel: 2, zustand: 'LAEUFT', tor: null }]
  speise({ projekt: p, runs })
  assert.equal(dom.querySelectorAll('.unterkapitel-zeile .unter-knopf').length, 0, 'kein Unterkapitel-Knopf bei aktivem Lauf')
})

test('G-1: Unterkapitel ohne Gliederungsnummer bekommt keinen Knopf (nicht verlustfrei an /kapitel uebergebbar)', () => {
  const p = projektMitUnterkapiteln([{ nummer: null, titel: 'Ohne Nummer', ebene: 2, woerter: 0, hatText: false }])
  speise({ projekt: p, runs: [] })
  assert.equal(dom.querySelectorAll('.unterkapitel-zeile').length, 1, 'die Zeile wird gerendert')
  assert.equal(dom.querySelectorAll('.unterkapitel-zeile .unter-knopf').length, 0, 'aber ohne Nummer kein Aktions-Knopf')
})

// ---------------------------------------------------------------- Quelle korrigieren

function projektMitQuelle(zusatz = {}) {
  const p = leererProjekt()
  p.quellen = {
    dateien: ['mueller2020.pdf'], anzahlDateien: 1,
    register: [{
      key: 'mueller2020', autor: 'Müller', jahr: '2020', auflage: '', titel: 'Growth Mindset',
      typ: 'artikel', datei: 'mueller2020.pdf', dateiVorhanden: true, relevanz: 'hoch',
      status: 'GEPRUEFT', notiz: '', ...zusatz,
    }],
    anzahlRegister: 1, citable: 0, nachStatus: { GEPRUEFT: 1 }, verwaisteDateien: [], fehlendeDateien: [], citableOhneDatei: [],
  }
  return p
}

test('Quelle korrigieren: Knopf oeffnet das Overlay mit vorausgefuellten Werten', () => {
  speise({ projekt: projektMitQuelle(), runs: [] })
  const btn = dom.querySelector('.quelle-korrigieren-knopf')
  assert.ok(btn, 'Korrigieren-Knopf muss an der Quellen-Zeile stehen')
  btn.click()
  assert.equal(dom.getElementById('quelle-korrigieren-overlay').hidden, false)
  assert.equal(dom.getElementById('qk-key').value, 'mueller2020')
  assert.equal(dom.getElementById('qk-autor').value, 'Müller')
  assert.equal(dom.getElementById('qk-status').value, 'GEPRUEFT')
})

test('Quelle korrigieren: Schliessen-Knopf schliesst das Overlay wieder', () => {
  speise({ projekt: projektMitQuelle(), runs: [] })
  dom.querySelector('.quelle-korrigieren-knopf').click()
  dom.getElementById('qk-schliessen').click()
  assert.equal(dom.getElementById('quelle-korrigieren-overlay').hidden, true)
})

// linkedom's <select>.value hat keinen Setter (nur einen Getter ueber option[selected], s.
// select-element.js) -- die Auswahl muss deshalb wie im echten Browser ueber die Option selbst
// gesetzt werden. Nur die Zieloption anfassen: linkedom raeumt beim Setzen von selected=true die
// vorige Auswahl schon selbst ab (ein zusaetzliches selected=false auf den anderen Optionen wuerde
// dieselbe Zieloption gleich wieder abwaehlen, s. option-element.js).
function waehleOption(selectEl, wert) {
  const treffer = [...selectEl.options].find((opt) => opt.value === wert)
  if (treffer) treffer.selected = true
  selectEl.dispatchEvent(new window.Event('change'))
}

test('Quelle korrigieren: Begruendungsfeld erscheint nur bei CITABLE/VERWORFEN', () => {
  speise({ projekt: projektMitQuelle(), runs: [] })
  dom.querySelector('.quelle-korrigieren-knopf').click()
  assert.equal(dom.getElementById('qk-begruendung-feld').hidden, true, 'bei GEPRUEFT kein Begruendungsfeld')

  waehleOption(dom.getElementById('qk-status'), 'CITABLE')
  assert.equal(dom.getElementById('qk-begruendung-feld').hidden, false, 'bei CITABLE erscheint das Begruendungsfeld')

  waehleOption(dom.getElementById('qk-status'), 'VERWORFEN')
  assert.equal(dom.getElementById('qk-begruendung-feld').hidden, false, 'bei VERWORFEN erscheint das Begruendungsfeld')

  waehleOption(dom.getElementById('qk-status'), 'GESCANNT')
  assert.equal(dom.getElementById('qk-begruendung-feld').hidden, true, 'bei GESCANNT verschwindet es wieder')
})

test('Quelle korrigieren: Speichern bleibt ohne Begruendung gesperrt, wenn CITABLE/VERWORFEN gewaehlt ist', () => {
  speise({ projekt: projektMitQuelle(), runs: [] })
  dom.querySelector('.quelle-korrigieren-knopf').click()
  assert.equal(dom.getElementById('qk-speichern').disabled, false, 'ohne Statuswechsel ist Speichern nicht gesperrt')

  waehleOption(dom.getElementById('qk-status'), 'CITABLE')
  assert.equal(dom.getElementById('qk-speichern').disabled, true, 'ohne Begruendung gesperrt')

  dom.getElementById('qk-begruendung').value = 'Peer-Review-Zeitschrift, Methodik geprueft.'
  dom.getElementById('qk-begruendung').dispatchEvent(new window.Event('input'))
  assert.equal(dom.getElementById('qk-speichern').disabled, false, 'mit Begruendung wieder frei')
})

// Regression: Im echten Browser gefunden. Die Begruendungspflicht haengt am WECHSEL des Status, nicht
// an seinem Wert. Sonst liesse sich an einer bereits zitierfaehigen Quelle kein Tippfehler mehr
// richtigstellen -- das Feld stuende beim Oeffnen auf CITABLE, Speichern waere gesperrt, und der
// Mensch muesste eine Begruendung fuer eine Entscheidung erfinden, die er gar nicht trifft. Der
// Server verlangt den Grund ebenfalls nur bei einer Aenderung (register-schreiben.mjs).
test('Quelle korrigieren: bereits CITABLE — Korrektur ohne Statuswechsel braucht keine Begruendung', () => {
  speise({ projekt: projektMitQuelle({ status: 'CITABLE' }), runs: [] })
  dom.querySelector('.quelle-korrigieren-knopf').click()

  assert.equal(dom.getElementById('qk-begruendung-feld').hidden, true,
    'ohne Statuswechsel darf das Begruendungsfeld gar nicht erst erscheinen')
  assert.equal(dom.getElementById('qk-speichern').disabled, false,
    'eine reine Metadaten-Korrektur an einer zitierfaehigen Quelle muss speicherbar sein')

  // Umgekehrt: WEG von CITABLE ist wieder eine Entscheidung und verlangt den Grund.
  waehleOption(dom.getElementById('qk-status'), 'VERWORFEN')
  assert.equal(dom.getElementById('qk-speichern').disabled, true,
    'der Wechsel nach VERWORFEN braucht weiterhin eine Begruendung')

  // Und zurueck auf den Ausgangswert loest die Sperre wieder.
  waehleOption(dom.getElementById('qk-status'), 'CITABLE')
  assert.equal(dom.getElementById('qk-speichern').disabled, false,
    'zurueck auf den urspruenglichen Status ist kein Wechsel mehr')
})

test('Quelle korrigieren: Fehlerantwort erscheint im Klartext, Overlay bleibt offen, Eingaben bleiben erhalten', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (pfad) => {
    if (String(pfad).includes('/api/quelle-korrigieren')) {
      return { ok: false, status: 400, json: async () => ({ fehler: 'Der Zitierschluessel darf nicht leer sein.' }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    speise({ projekt: projektMitQuelle(), runs: [] })
    dom.querySelector('.quelle-korrigieren-knopf').click()
    dom.getElementById('qk-autor').value = 'Mueller'
    dom.getElementById('qk-speichern').click()
    await new Promise((r) => setTimeout(r, 0))

    assert.equal(dom.getElementById('quelle-korrigieren-overlay').hidden, false, 'Overlay bleibt bei Fehler offen')
    assert.equal(dom.getElementById('qk-fehler').hidden, false)
    assert.match(dom.getElementById('qk-fehler').textContent, /Zitierschluessel darf nicht leer sein/)
    assert.equal(dom.getElementById('qk-autor').value, 'Mueller', 'Eingabe bleibt erhalten')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('Quelle korrigieren: nur geaenderte Felder werden gesendet', async () => {
  const urspruenglichesFetch = global.fetch
  let gesendeterBody = null
  global.fetch = async (pfad, opt) => {
    if (String(pfad).includes('/api/quelle-korrigieren')) {
      gesendeterBody = JSON.parse(opt.body)
      return { ok: true, json: async () => ({ ok: true, quelle: {} }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  try {
    speise({ projekt: projektMitQuelle(), runs: [] })
    dom.querySelector('.quelle-korrigieren-knopf').click()
    dom.getElementById('qk-jahr').value = '2021' // einzige tatsaechliche Aenderung
    dom.getElementById('qk-speichern').click()
    await new Promise((r) => setTimeout(r, 0))

    assert.ok(gesendeterBody, 'Anfrage muss gesendet worden sein')
    assert.equal(gesendeterBody.key, 'mueller2020')
    assert.deepEqual(gesendeterBody.aenderungen, { jahr: '2021' }, 'nur das geaenderte Feld darf in aenderungen stehen')
    assert.equal(dom.getElementById('quelle-korrigieren-overlay').hidden, true, 'Overlay schliesst bei Erfolg')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('Quelle korrigieren: verwaiste PDFs (noch nicht im Register) bekommen keinen Korrigieren-Knopf', () => {
  const p = leererProjekt()
  p.quellen = { dateien: ['neu.pdf'], anzahlDateien: 1, register: [], anzahlRegister: 0, citable: 0, nachStatus: {}, verwaisteDateien: ['neu.pdf'], fehlendeDateien: [], citableOhneDatei: [] }
  speise({ projekt: p, runs: [] })
  assert.equal(dom.querySelectorAll('.quelle-korrigieren-knopf').length, 0)
})
