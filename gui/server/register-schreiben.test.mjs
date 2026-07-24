/**
 * Tests fuer den menschlichen Schreibweg ins Quellen-Register.
 *
 * Dieses Modul umgeht den PreToolUse-Hook bewusst (der Mensch DARF den Status setzen) und ist damit
 * die einzige Instanz, die die Invarianten des Zitations-Gesetzes noch durchsetzt. Entsprechend
 * pruefen diese Tests nicht die Sonnenseite, sondern jede Regel in ihrer VERLETZUNG — plus den
 * verlustfreien Round-Trip mit parseCsv(), an dem sonst still ein Titel mit Komma zerbraeche.
 */
import { test, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmp = path.join(os.tmpdir(), 'register-schreiben-test-' + process.pid)
process.env.AGENTIC_WRITER_REPO = tmp
process.env.GUI_STATE_DIR = path.join(tmp, 'state')

const { parseCsv } = await import('./projekt.mjs')
const {
  QUELLEN_STATUS,
  serialisiereCsv,
  pruefeQuellenAenderung,
  findeSchluesselReferenzen,
  korrigiereQuelle,
  registerSchnappschuss,
  liesRegisterSchnappschussSync,
  vergleicheRegister,
  pruefeRegisterDrift,
  beschreibeBefunde,
} = await import('./register-schreiben.mjs')

const P = {
  research: path.join(tmp, 'projekt', 'research'),
  chapters: path.join(tmp, 'projekt', 'chapters'),
  build: path.join(tmp, 'projekt', 'build'),
  register: path.join(tmp, 'projekt', 'research', 'quellen-register.csv'),
  claims: path.join(tmp, 'projekt', 'research', 'claim-register.csv'),
  bib: path.join(tmp, 'projekt', 'build', 'literatur.bib'),
  kapitel: path.join(tmp, 'projekt', 'chapters', '03-mindset.md'),
  decisions: path.join(tmp, 'projekt', 'decisions.md'),
}

const KOPF = 'key,autor,jahr,auflage,titel,typ,datei,relevanz,status,geprueft_von,notiz'

// Der Titel traegt absichtlich Komma UND Anfuehrungszeichen UND Umlaute — genau die Kombination,
// an der ein naiver Serialisierer die Datei zerlegt.
const REGISTER =
  KOPF + '\n' +
  'dweck2017,Dweck,2017,2. Aufl. 2017,"Selbstbild, oder: Wie ""Mindset"" wirkt",monografie,dweck.pdf,hoch,GEPRUEFT,quellenpruefer,vorlaeufig\n' +
  'mueller2021,Müller,2021,,Motivation im Unterricht,artikel,mueller.pdf,mittel,GESCANNT,,\n' +
  'frei2019,Frei,2019,,Völlig unreferenziert,artikel,frei.pdf,niedrig,GEPRUEFT,quellenpruefer,\n'

const CLAIMS =
  'claim_id,kapitel,claim,quelle_key,beleg_typ,seite,zitat_kurz,status\n' +
  'K03-C01,3,Growth Mindset erhoeht die Leistung,dweck2017,indirekt,42,Zitatstuetze,BELEGT\n'

// Der auskommentierte Beispieleintrag nennt frei2019 — er darf NICHT als Fundstelle zaehlen.
const BIB =
  '% literatur.bib\n' +
  '% @book{frei2019,\n' +
  '%   title = {Beispiel}\n' +
  '% }\n' +
  '@book{dweck2017,\n' +
  '  author = {Dweck, Carol},\n' +
  '  year   = {2017}\n' +
  '}\n'

const KAPITEL = '# Mindset\n\nDie Wirkung ist belegt [@mueller2021, S. 12].\n<!-- claim: K03-C02 -->\n'

const DECISIONS =
  '# decisions.md — Menschliche Entscheidungen (Audit-Log)\n\n' +
  '> Neueste Einträge oben.\n\n' +
  '| Datum | Tor/Thema | Entscheidung | Begründung (kurz) |\n' +
  '|-------|-----------|--------------|-------------------|\n' +
  '|       |           |              |                   |\n'

before(() => {
  fs.mkdirSync(P.research, { recursive: true })
  fs.mkdirSync(P.chapters, { recursive: true })
  fs.mkdirSync(P.build, { recursive: true })
})

beforeEach(() => {
  // Jeder Test faengt am selben Ausgangszustand an — korrigiereQuelle schreibt wirklich.
  fs.writeFileSync(P.register, REGISTER, 'utf8')
  fs.writeFileSync(P.claims, CLAIMS, 'utf8')
  fs.writeFileSync(P.bib, BIB, 'utf8')
  fs.writeFileSync(P.kapitel, KAPITEL, 'utf8')
  fs.writeFileSync(P.decisions, DECISIONS, 'utf8')
})

after(() => {
  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {}
})

/** Registerzeilen so lesen, wie der Rest des Servers sie liest. */
function liesRegister() {
  return parseCsv(fs.readFileSync(P.register, 'utf8'))
}

function zeileMit(key) {
  return liesRegister().rows.find((r) => r.key === key)
}

// ---------------------------------------------------------------- Round-Trip

test('QUELLEN_STATUS entspricht dem Lebenszyklus der LEGENDE', () => {
  assert.deepEqual(QUELLEN_STATUS, ['NEU', 'GESCANNT', 'GEPRUEFT', 'CITABLE', 'VERWORFEN'])
})

test('serialisiereCsv: Round-Trip mit Komma, Anfuehrungszeichen und Umlauten', () => {
  const kopf = ['key', 'titel', 'notiz']
  const zeilen = [
    { key: 'k1', titel: 'Selbstbild, oder: Wie "Mindset" wirkt', notiz: 'Prüfung offen' },
    { key: 'k2', titel: 'Ohne Sonderzeichen', notiz: '' },
  ]
  const { header, rows } = parseCsv(serialisiereCsv(kopf, zeilen))
  assert.deepEqual(header, kopf)
  assert.deepEqual(rows, zeilen)
})

test('serialisiereCsv: quotet nur, wo es noetig ist', () => {
  const text = serialisiereCsv(['a', 'b'], [{ a: 'schlicht', b: 'mit, Komma' }])
  assert.equal(text, 'a,b\nschlicht,"mit, Komma"\n')
})

test('serialisiereCsv: Zeilenumbruch im Feld ueberlebt den Round-Trip', () => {
  const zeilen = [{ key: 'k1', notiz: 'Zeile 1\nZeile 2' }]
  const { rows } = parseCsv(serialisiereCsv(['key', 'notiz'], zeilen))
  assert.equal(rows[0].notiz, 'Zeile 1\nZeile 2')
})

test('serialisiereCsv: fehlende Spalte einer Zeile wird leer geschrieben, nicht verschoben', () => {
  const text = serialisiereCsv(['a', 'b', 'c'], [{ a: '1', c: '3' }])
  assert.equal(text, 'a,b,c\n1,,3\n')
  assert.equal(parseCsv(text).rows[0].c, '3')
})

test('serialisiereCsv: ohne Zeilen bleibt die Kopfzeile', () => {
  assert.equal(serialisiereCsv(['a', 'b'], []), 'a,b\n')
})

test('serialisiereCsv: das echte Register ueberlebt Lesen und Zurueckschreiben unveraendert', () => {
  const { header, rows } = parseCsv(REGISTER)
  const nochmal = parseCsv(serialisiereCsv(header, rows))
  assert.deepEqual(nochmal.header, header)
  assert.deepEqual(nochmal.rows, rows)
  assert.equal(nochmal.rows[0].titel, 'Selbstbild, oder: Wie "Mindset" wirkt')
})

// ---------------------------------------------------------------- Pruefung: Verletzungen

const ZEILEN = parseCsv(REGISTER).rows
const OHNE_REFS = { claims: [], kapitel: [], bib: false }

test('pruefe: unbekannter Schluessel wird abgelehnt', () => {
  const r = pruefeQuellenAenderung({ zeilen: ZEILEN, key: 'gibtsnicht', aenderungen: { autor: 'X' } })
  assert.match(r.fehler, /keine Quelle mit dem Schluessel "gibtsnicht"/)
})

test('pruefe: fehlender Schluessel wird abgelehnt', () => {
  assert.match(pruefeQuellenAenderung({ zeilen: ZEILEN, key: '  ' }).fehler, /nicht angegeben/)
})

test('pruefe: doppelter Schluessel im Register wird abgelehnt statt geraten', () => {
  const doppelt = [...ZEILEN, { ...ZEILEN[0] }]
  const r = pruefeQuellenAenderung({ zeilen: doppelt, key: 'dweck2017', aenderungen: { autor: 'X' } })
  assert.match(r.fehler, /2-mal/)
})

test('pruefe: unbekannte Spalte wird beim Namen genannt', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN,
    key: 'dweck2017',
    aenderungen: { autor: 'Dweck', erfundeneSpalte: 'x' },
  })
  assert.match(r.fehler, /"erfundeneSpalte"/)
})

test('pruefe: geprueft_von vom Client wird abgelehnt', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN,
    key: 'dweck2017',
    aenderungen: { geprueft_von: 'quellenpruefer' },
  })
  assert.match(r.fehler, /geprueft_von/)
  assert.match(r.fehler, /mensch/)
})

test('pruefe: unbekannter Status wird abgelehnt', () => {
  const r = pruefeQuellenAenderung({ zeilen: ZEILEN, key: 'dweck2017', aenderungen: { status: 'FERTIG' } })
  assert.match(r.fehler, /kein gueltiger Status/)
})

test('pruefe: CITABLE ohne Grund wird abgelehnt', () => {
  const r = pruefeQuellenAenderung({ zeilen: ZEILEN, key: 'dweck2017', aenderungen: { status: 'CITABLE' } })
  assert.match(r.fehler, /Begruendung/)
})

test('pruefe: VERWORFEN ohne Grund wird abgelehnt', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN, key: 'dweck2017', aenderungen: { status: 'VERWORFEN' }, grund: '   ',
  })
  assert.match(r.fehler, /Begruendung/)
})

test('pruefe: CITABLE mit Grund setzt geprueft_von=mensch und die Notiz', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN,
    key: 'dweck2017',
    aenderungen: { status: 'CITABLE' },
    grund: 'Volltext liegt vor, Metadaten geprueft.',
  })
  assert.equal(r.fehler, undefined)
  assert.equal(r.zeile.status, 'CITABLE')
  assert.equal(r.zeile.geprueft_von, 'mensch')
  assert.equal(r.zeile.notiz, 'Volltext liegt vor, Metadaten geprueft.')
  assert.equal(r.statusGeaendert, true)
})

test('pruefe: Status in Kleinschreibung wird auf die Registerform normalisiert', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN, key: 'dweck2017', aenderungen: { status: 'citable' }, grund: 'ok',
  })
  assert.equal(r.zeile.status, 'CITABLE')
})

test('pruefe: unveraenderter Status laesst geprueft_von in Ruhe', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN, key: 'dweck2017', aenderungen: { status: 'GEPRUEFT', autor: 'Dweck, C.' },
  })
  assert.equal(r.statusGeaendert, false)
  assert.equal(r.zeile.geprueft_von, 'quellenpruefer')
})

test('pruefe: ausdrueckliche Notiz hat Vorrang vor dem Grund', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN,
    key: 'dweck2017',
    aenderungen: { status: 'CITABLE', notiz: 'eigene Notiz' },
    grund: 'Begruendung fuer decisions.md',
  })
  assert.equal(r.zeile.notiz, 'eigene Notiz')
})

test('pruefe: Werte werden getrimmt, Zeilenumbrueche werden zu Leerzeichen', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN, key: 'dweck2017', aenderungen: { titel: '  Erste Zeile\nZweite Zeile  ' },
  })
  assert.equal(r.zeile.titel, 'Erste Zeile Zweite Zeile')
})

// ---------------------------------------------------------------- Pruefung: Schluesselwechsel

test('pruefe: leerer neuer Schluessel wird abgelehnt', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN, key: 'frei2019', aenderungen: { key: '  ' }, referenzen: OHNE_REFS,
  })
  assert.match(r.fehler, /nicht leer/)
})

test('pruefe: Leerzeichen im neuen Schluessel wird abgelehnt', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN, key: 'frei2019', aenderungen: { key: 'frei 2019' }, referenzen: OHNE_REFS,
  })
  assert.match(r.fehler, /Leerzeichen und keine Kommas/)
})

test('pruefe: Komma im neuen Schluessel wird abgelehnt', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN, key: 'frei2019', aenderungen: { key: 'frei,2019' }, referenzen: OHNE_REFS,
  })
  assert.match(r.fehler, /Leerzeichen und keine Kommas/)
})

test('pruefe: schon vergebener Schluessel wird abgelehnt', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN, key: 'frei2019', aenderungen: { key: 'dweck2017' }, referenzen: OHNE_REFS,
  })
  assert.match(r.fehler, /schon an eine andere Quelle vergeben/)
})

test('pruefe: Schluesselwechsel ist erlaubt, solange niemand darauf verweist', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN, key: 'frei2019', aenderungen: { key: 'frei2019b' }, referenzen: OHNE_REFS,
  })
  assert.equal(r.fehler, undefined)
  assert.equal(r.zeile.key, 'frei2019b')
})

test('pruefe: Schluesselwechsel blockiert, wenn ein Claim darauf verweist — mit Fundstelle', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN,
    key: 'dweck2017',
    aenderungen: { key: 'dweck2017a' },
    referenzen: { claims: ['K03-C01'], kapitel: [], bib: false },
  })
  assert.match(r.fehler, /K03-C01/)
  assert.match(r.fehler, /Claim-Register/)
})

test('pruefe: Schluesselwechsel blockiert, wenn ein Kapitel darauf verweist — mit Dateiname', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN,
    key: 'mueller2021',
    aenderungen: { key: 'mueller2021a' },
    referenzen: { claims: [], kapitel: ['03-mindset.md'], bib: false },
  })
  assert.match(r.fehler, /03-mindset\.md/)
})

test('pruefe: Schluesselwechsel blockiert, wenn nur die .bib darauf verweist', () => {
  const r = pruefeQuellenAenderung({
    zeilen: ZEILEN,
    key: 'dweck2017',
    aenderungen: { key: 'dweck2017a' },
    referenzen: { claims: [], kapitel: [], bib: true },
  })
  assert.match(r.fehler, /literatur\.bib/)
})

// ---------------------------------------------------------------- Referenzen finden

test('findeSchluesselReferenzen: findet Claim, Kapitel und .bib-Eintrag', async () => {
  const dweck = await findeSchluesselReferenzen('dweck2017')
  assert.deepEqual(dweck.claims, ['K03-C01'])
  assert.equal(dweck.bib, true)
  assert.deepEqual(dweck.kapitel, [])

  const mueller = await findeSchluesselReferenzen('mueller2021')
  assert.deepEqual(mueller.kapitel, ['03-mindset.md'])
  assert.deepEqual(mueller.claims, [])
})

// Wortgrenzen-Falle: "mueller20" ist ein echtes Praefix von "mueller2021". Ohne den
// Negativ-Ausblick meldete die Suche eine Fundstelle, die es nicht gibt.
test('findeSchluesselReferenzen: [@mueller2021] ist keine Fundstelle fuer mueller20', async () => {
  const r = await findeSchluesselReferenzen('mueller20')
  assert.deepEqual(r.kapitel, [], 'Praefix darf nicht matchen')
  assert.equal(r.bib, false)
})

test('findeSchluesselReferenzen: [@key, S. 12] zaehlt als Fundstelle', async () => {
  fs.writeFileSync(P.kapitel, 'Text [@frei2019, S. 7] und mehr.\n', 'utf8')
  const r = await findeSchluesselReferenzen('frei2019')
  assert.deepEqual(r.kapitel, ['03-mindset.md'])
})

test('findeSchluesselReferenzen: auskommentierter .bib-Eintrag zaehlt nicht', async () => {
  const r = await findeSchluesselReferenzen('frei2019')
  assert.equal(r.bib, false, 'das %-Beispiel in der Vorlage ist keine echte Fundstelle')
  assert.deepEqual(r.claims, [])
  assert.deepEqual(r.kapitel, [])
})

test('findeSchluesselReferenzen: fehlende Dateien sind kein Fehler, sondern leeres Ergebnis', async () => {
  fs.rmSync(P.claims)
  fs.rmSync(P.bib)
  fs.rmSync(P.chapters, { recursive: true, force: true })
  const r = await findeSchluesselReferenzen('dweck2017')
  assert.deepEqual(r, { claims: [], kapitel: [], bib: false })
  fs.mkdirSync(P.chapters, { recursive: true })
})

test('findeSchluesselReferenzen: leerer Schluessel liefert leeres Ergebnis', async () => {
  assert.deepEqual(await findeSchluesselReferenzen('  '), { claims: [], kapitel: [], bib: false })
})

// ---------------------------------------------------------------- Schreibweg

test('korrigiereQuelle: CITABLE mit Grund schreibt Register und decisions.md', async () => {
  const { quelle, decisionsGeschrieben, hinweis } = await korrigiereQuelle({
    key: 'dweck2017',
    aenderungen: { status: 'CITABLE' },
    grund: 'Volltext geprueft, Metadaten stimmen.',
  })
  assert.equal(quelle.status, 'CITABLE')
  assert.equal(decisionsGeschrieben, true)
  assert.equal(hinweis, null)

  const zeile = zeileMit('dweck2017')
  assert.equal(zeile.status, 'CITABLE')
  assert.equal(zeile.geprueft_von, 'mensch')
  assert.equal(zeile.notiz, 'Volltext geprueft, Metadaten stimmen.')

  const md = fs.readFileSync(P.decisions, 'utf8')
  assert.match(md, /dweck2017/)
  assert.match(md, /GEPRUEFT/)
  assert.match(md, /CITABLE/)
  assert.match(md, /Volltext geprueft/)
  // Neueste Entscheidung steht direkt unter der Trennzeile (die Datei gibt "neueste oben" vor).
  const zeilen = md.split('\n')
  const trenner = zeilen.findIndex((z) => /^\|[-|\s]+\|$/.test(z))
  assert.match(zeilen[trenner + 1], /dweck2017/)
})

test('korrigiereQuelle: CITABLE ohne Grund wirft und laesst das Register unangetastet', async () => {
  await assert.rejects(
    () => korrigiereQuelle({ key: 'mueller2021', aenderungen: { status: 'CITABLE' } }),
    /Begruendung/,
  )
  assert.equal(zeileMit('mueller2021').status, 'GESCANNT')
  assert.equal(fs.readFileSync(P.decisions, 'utf8'), DECISIONS)
})

test('korrigiereQuelle: unbekannte Spalte wirft und schreibt nicht', async () => {
  await assert.rejects(
    () => korrigiereQuelle({ key: 'dweck2017', aenderungen: { relevanzX: 'hoch' } }),
    /"relevanzX"/,
  )
  assert.equal(fs.readFileSync(P.register, 'utf8'), REGISTER)
})

test('korrigiereQuelle: Titel mit Komma und Anfuehrungszeichen ueberlebt das Zurueckschreiben', async () => {
  await korrigiereQuelle({ key: 'mueller2021', aenderungen: { relevanz: 'hoch' } })
  const zeile = zeileMit('dweck2017')
  assert.equal(zeile.titel, 'Selbstbild, oder: Wie "Mindset" wirkt')
  assert.equal(zeile.auflage, '2. Aufl. 2017')
  assert.equal(zeileMit('mueller2021').autor, 'Müller')
  assert.equal(liesRegister().rows.length, 3)
})

test('korrigiereQuelle: Schluesselwechsel ist erlaubt, wenn nichts darauf verweist', async () => {
  const { quelle } = await korrigiereQuelle({ key: 'frei2019', aenderungen: { key: 'frei2019b' } })
  assert.equal(quelle.key, 'frei2019b')
  assert.ok(zeileMit('frei2019b'), 'die Zeile traegt den neuen Schluessel')
  assert.equal(zeileMit('frei2019'), undefined)
})

test('korrigiereQuelle: Schluesselwechsel scheitert an einem Claim im Register', async () => {
  await assert.rejects(
    () => korrigiereQuelle({ key: 'dweck2017', aenderungen: { key: 'dweck2017a' } }),
    /K03-C01/,
  )
  assert.ok(zeileMit('dweck2017'), 'der alte Schluessel bleibt stehen')
})

test('korrigiereQuelle: Schluesselwechsel scheitert an einer Fundstelle im Kapiteltext', async () => {
  await assert.rejects(
    () => korrigiereQuelle({ key: 'mueller2021', aenderungen: { key: 'mueller2021a' } }),
    /03-mindset\.md/,
  )
})

test('korrigiereQuelle: fehlende decisions.md wird nicht angelegt, aber gemeldet', async () => {
  fs.rmSync(P.decisions)
  const { decisionsGeschrieben, hinweis } = await korrigiereQuelle({
    key: 'mueller2021',
    aenderungen: { status: 'VERWORFEN' },
    grund: 'Kein wissenschaftlicher Anspruch.',
  })
  assert.equal(decisionsGeschrieben, false)
  assert.match(hinweis, /decisions\.md/)
  assert.equal(fs.existsSync(P.decisions), false, 'die Datei wird nicht erfunden')
  assert.equal(zeileMit('mueller2021').status, 'VERWORFEN')
})

test('korrigiereQuelle: unbekannter Schluessel wirft mit Klartext', async () => {
  await assert.rejects(
    () => korrigiereQuelle({ key: 'gibtsnicht', aenderungen: { autor: 'X' } }),
    /keine Quelle mit dem Schluessel/,
  )
})

test('korrigiereQuelle: fehlendes Register wirft mit Klartext', async () => {
  fs.rmSync(P.register)
  await assert.rejects(
    () => korrigiereQuelle({ key: 'dweck2017', aenderungen: { autor: 'X' } }),
    /quellen-register\.csv/,
  )
})

test('korrigiereQuelle: Registerkopf ohne geprueft_von wird ergaenzt statt den Wert zu verlieren', async () => {
  fs.writeFileSync(
    P.register,
    'key,autor,titel,status\ndweck2017,Dweck,Selbstbild,GEPRUEFT\n',
    'utf8',
  )
  await korrigiereQuelle({ key: 'dweck2017', aenderungen: { status: 'CITABLE' }, grund: 'geprueft' })
  const { header, rows } = liesRegister()
  assert.ok(header.includes('geprueft_von'), 'die fehlende Spalte wird angehaengt')
  assert.equal(rows[0].geprueft_von, 'mensch')
  assert.equal(rows[0].notiz, 'geprueft')
})

// ---------------------------------------------------------------- Integritaet (Drift-Erkennung)
//
// Befund T-2: Nicht dieser serverseitige Schreibweg verliert Zeilen, sondern der AGENTEN-Weg
// (/scan-quellen Schritt 4, Statuswechsel aus /pruefe-quellen) — dort schreibt ein LLM die Datei
// roh per Write/Edit, ohne serialisiereCsv(). Diese Tests halten fest, dass ein solcher Verlust
// erkannt und benannt wird, statt still zu bleiben.

/** Ein roher Agenten-Write: der Agent tippt die Datei neu und laesst eine Zeile weg. */
function ohneZeile(csv, key) {
  return csv
    .split('\n')
    .filter((z) => !z.startsWith(key + ','))
    .join('\n')
}

test('vergleicheRegister: verlorene Zeile wird als ernster Befund gemeldet und benannt', () => {
  const vorher = registerSchnappschuss(REGISTER)
  const nachher = registerSchnappschuss(ohneZeile(REGISTER, 'mueller2021'))

  const befunde = vergleicheRegister(vorher, nachher)
  const verlust = befunde.find((b) => b.art === 'zeile_verschwunden')
  assert.ok(verlust, 'der Verlust muss erkannt werden — genau das blieb im echten Lauf still')
  assert.equal(verlust.schwere, 'ernst')
  assert.equal(verlust.key, 'mueller2021')
  // Der Vorher-Stand stammt aus dem selbst gelesenen Schnappschuss, nicht aus einer Rekonstruktion:
  // er wird ZITIERT, damit der Mensch entscheiden kann — nichts wird zurueckgeschrieben.
  assert.match(verlust.csvVorher, /^mueller2021,Müller,2021/)
  assert.equal(verlust.zeileVorher.status, 'GESCANNT')
})

test('vergleicheRegister: unterminiertes Anfuehrungszeichen im kommareichen Notizfeld verschluckt die Folgezeile', () => {
  // Der realistische Verlust-Mechanismus eines rohen LLM-Edits: die Notiz braucht wegen der Kommas
  // Anfuehrungszeichen, das schliessende fehlt — der CSV-Leser zieht die NAECHSTE Registerzeile mit
  // ins Notizfeld. Die Datei bleibt syntaktisch lesbar, eine Quelle ist trotzdem weg.
  const vorher = registerSchnappschuss(REGISTER)
  const mueller =
    'mueller2021,Müller,2021,,Motivation im Unterricht,artikel,mueller.pdf,mittel,GESCANNT,,\n'
  const frei =
    'frei2019,Frei,2019,,Völlig unreferenziert,artikel,frei.pdf,niedrig,GEPRUEFT,quellenpruefer,\n'
  const kaputt = REGISTER.replace(
    mueller,
    mueller.trimEnd() + '"verworfen, weil nicht peer-reviewed, vgl. Landkarte\n',
  )
  assert.ok(kaputt.includes(frei), 'Vorbedingung: die Folgezeile steht noch in der Datei')
  const nachher = registerSchnappschuss(kaputt)
  assert.equal(nachher.anzahl, 2, 'Vorbedingung: der Leser sieht nur noch zwei Zeilen')

  const befunde = vergleicheRegister(vorher, nachher)
  assert.ok(
    befunde.some((b) => b.art === 'zeile_verschwunden' && b.key === 'frei2019'),
    'die verschluckte Quelle muss namentlich gemeldet werden',
  )
  assert.ok(
    befunde.some((b) => b.art === 'feld_mit_umbruch'),
    'das verschmolzene Feld ist das verraeterische Merkmal und gehoert in die Meldung',
  )
})

test('vergleicheRegister: reines Hinzufuegen von Quellen meldet NICHTS (Normalfall eines Scans)', () => {
  // Der haeufigste Lauf ueberhaupt (/scan-quellen) haengt Zeilen an. Meldete das etwas, waere die
  // Pruefung binnen eines Tages abgeschaltet statt repariert.
  const vorher = registerSchnappschuss(REGISTER)
  const nachher = registerSchnappschuss(
    REGISTER + 'janker2014,Janker,2014,,Neue Quelle,artikel,janker.pdf,hoch,NEU,,\n',
  )
  assert.deepEqual(vergleicheRegister(vorher, nachher), [])
})

test('vergleicheRegister: Statuswechsel und neue Notizen mit Kommas melden NICHTS', () => {
  const vorher = registerSchnappschuss(REGISTER)
  const nachher = registerSchnappschuss(
    REGISTER.replace(
      'mueller2021,Müller,2021,,Motivation im Unterricht,artikel,mueller.pdf,mittel,GESCANNT,,',
      'mueller2021,Müller,2021,,Motivation im Unterricht,artikel,mueller.pdf,mittel,CITABLE,' +
        'quellenpruefer,"peer-reviewed, einschlaegig, deckt K2 und K3"',
    ),
  )
  assert.deepEqual(vergleicheRegister(vorher, nachher), [])
})

test('vergleicheRegister: unerklaerte Zeilenzahl (Verlust ohne Schluessel) faellt auf', () => {
  const vorher = registerSchnappschuss(REGISTER + ',,,,Zeile ohne Schluessel,,,,NEU,,\n')
  const nachher = registerSchnappschuss(REGISTER)
  const befund = vergleicheRegister(vorher, nachher).find((b) => b.art === 'zeilen_fehlen')
  assert.ok(befund, 'auch eine Zeile ohne Schluessel darf nicht still verschwinden')
  assert.equal(befund.anzahl, 1)
})

test('vergleicheRegister: doppelter Schluessel wird gemeldet', () => {
  const vorher = registerSchnappschuss(REGISTER)
  const nachher = registerSchnappschuss(
    REGISTER + 'dweck2017,Dweck,2017,,Versehentlich zweimal,monografie,dweck.pdf,hoch,NEU,,\n',
  )
  const befund = vergleicheRegister(vorher, nachher).find((b) => b.art === 'doppelter_schluessel')
  assert.ok(befund)
  assert.equal(befund.key, 'dweck2017')
})

test('vergleicheRegister: weggefallene Spalte im Kopf wird gemeldet', () => {
  const vorher = registerSchnappschuss(REGISTER)
  const nachher = registerSchnappschuss(KOPF.replace(',geprueft_von', '') + '\n')
  const befund = vergleicheRegister(vorher, nachher).find((b) => b.art === 'spalte_fehlt')
  assert.ok(befund, 'eine verschwundene Spalte verschiebt still die Bedeutung aller Werte')
  assert.match(befund.text, /geprueft_von/)
})

test('vergleicheRegister: ohne Vorher-Schnappschuss wird nichts behauptet', () => {
  // Kein selbst gelesener Vorher-Stand -> keine Aussage. Raten waere hier dasselbe wie Erfinden.
  assert.deepEqual(vergleicheRegister(null, registerSchnappschuss(REGISTER)), [])
})

test('beschreibeBefunde: Klartext, der den Vorher-Stand zitiert und ausdruecklich nichts repariert', () => {
  const vorher = registerSchnappschuss(REGISTER)
  const nachher = registerSchnappschuss(ohneZeile(REGISTER, 'mueller2021'))
  const text = beschreibeBefunde(vergleicheRegister(vorher, nachher))
  assert.match(text, /mueller2021/)
  assert.match(text, /Stand vor dem Lauf/)
  assert.match(text, /nichts wurde automatisch/i)
  assert.equal(beschreibeBefunde([]), null)
})

test('pruefeRegisterDrift: liest die echte Datei und meldet den Verlust nach dem Lauf', async () => {
  const vorher = liesRegisterSchnappschussSync()
  assert.equal(vorher.anzahl, 3, 'Vorbedingung: drei Quellen vor dem Lauf')
  // Der Lauf schreibt roh (so wie ein Agent) und verliert dabei eine Zeile.
  fs.writeFileSync(P.register, ohneZeile(REGISTER, 'dweck2017'), 'utf8')

  const befunde = await pruefeRegisterDrift(vorher)
  assert.equal(befunde.filter((b) => b.art === 'zeile_verschwunden').length, 1)
  assert.equal(befunde[0].key, 'dweck2017')
  // Harte Grenze: die Pruefung meldet, sie schreibt nicht.
  assert.equal(liesRegister().rows.length, 2, 'die Datei bleibt unangetastet')
})

test('pruefeRegisterDrift: verschwundene Registerdatei ist ein ernster Befund, kein stiller Nulltreffer', async () => {
  const vorher = liesRegisterSchnappschussSync()
  fs.rmSync(P.register)
  const befunde = await pruefeRegisterDrift(vorher)
  assert.equal(befunde.length, 1)
  assert.equal(befunde[0].art, 'register_fehlt')
  assert.equal(befunde[0].schwere, 'ernst')
})

test('pruefeRegisterDrift: laeuft in derselben Schreibkette wie korrigiereQuelle', async () => {
  // Sonst koennte die Pruefung mitten in eine menschliche Korrektur hineinlesen und einen
  // Zwischenstand als Drift melden. Die Reihenfolge muss die der Aufrufe sein.
  const vorher = liesRegisterSchnappschussSync()
  const reihenfolge = []
  const korrektur = korrigiereQuelle({
    key: 'mueller2021',
    aenderungen: { status: 'VERWORFEN' },
    grund: 'nicht peer-reviewed',
  }).then(() => reihenfolge.push('korrektur'))
  const pruefung = pruefeRegisterDrift(vorher).then((b) => {
    reihenfolge.push('pruefung')
    return b
  })
  const [, befunde] = await Promise.all([korrektur, pruefung])
  assert.deepEqual(reihenfolge, ['korrektur', 'pruefung'])
  assert.deepEqual(befunde, [], 'eine regulaere Korrektur ist keine Drift')
})
