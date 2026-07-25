/**
 * Tests fuer die Zustandslesung — die Stelle, an der "status.md kann luegen" entschieden wird.
 * Diese Tests pruefen die kniffligen Parser gegen die realen Formate aus dem Repo.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCsv, leseUrteil, findeArgumentationsplanDatei, findeOffenePunkte, findeCslEmpfehlung, parseUnterkapitel, leseKapitelstrukturArbeitstitel, zaehleSuchprotokollEintraege } from './projekt.mjs'

test('parseCsv: einfache Zeile', () => {
  const { header, rows } = parseCsv('a,b,c\n1,2,3')
  assert.deepEqual(header, ['a', 'b', 'c'])
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0], { a: '1', b: '2', c: '3' })
})

test('parseCsv: Komma im Anfuehrungszeichen-Feld wird nicht gespalten', () => {
  const { rows } = parseCsv('key,titel\nk1,"Bildung, Erziehung und Schule"')
  assert.equal(rows[0].titel, 'Bildung, Erziehung und Schule')
})

test('parseCsv: verdoppelte Anfuehrungszeichen', () => {
  const { rows } = parseCsv('key,titel\nk1,"Der ""Growth Mindset"" Ansatz"')
  assert.equal(rows[0].titel, 'Der "Growth Mindset" Ansatz')
})

test('parseCsv: Zeilenumbruch im Feld', () => {
  const { rows } = parseCsv('key,notiz\nk1,"Zeile 1\nZeile 2"')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].notiz, 'Zeile 1\nZeile 2')
})

test('parseCsv: leere Datei', () => {
  const { header, rows } = parseCsv('')
  assert.deepEqual(header, [])
  assert.deepEqual(rows, [])
})

// G-1 (Mittelweg C): das claim-register.csv traegt jetzt eine Spalte `unterkapitel` ZWISCHEN `kapitel`
// und `claim`. Weil readClaims (und validate-citations.py) namensbasiert lesen, darf die neue Spalte
// die Zuordnung der uebrigen Felder nicht verschieben — genau das haelt dieser Test fest.
test('claim-register: neue Spalte unterkapitel verschiebt keine anderen Felder (namensbasiert)', () => {
  const kopf = 'claim_id,kapitel,unterkapitel,claim,quelle_key,beleg_typ,seite,zitat_kurz,status'
  const zeile = 'K02-C01,2,2.1,"Aussage, mit Komma",mueller2020,indirekt,S. 12,"kurz",BELEGT'
  const { rows } = parseCsv(kopf + '\n' + zeile)
  assert.equal(rows[0].unterkapitel, '2.1')
  assert.equal(rows[0].claim, 'Aussage, mit Komma', 'das gequotete claim-Feld bleibt korrekt zugeordnet')
  assert.equal(rows[0].quelle_key, 'mueller2020')
  assert.equal(rows[0].status, 'BELEGT')
  // Leeres unterkapitel (Claim auf Kapitelebene) bleibt leer, ohne die Folgespalten zu verrutschen.
  const { rows: r2 } = parseCsv(kopf + '\nK02-C02,2,,Ganzkapitel-Aussage,mueller2020,indirekt,S. 5,kurz,OFFEN')
  assert.equal(r2[0].unterkapitel, '')
  assert.equal(r2[0].claim, 'Ganzkapitel-Aussage')
  assert.equal(r2[0].status, 'OFFEN')
})

test('parseCsv: nur Kopfzeile', () => {
  const { header, rows } = parseCsv('key,autor,jahr,status')
  assert.equal(header.length, 4)
  assert.equal(rows.length, 0)
})

test('parseCsv: echter Registerkopf des Repos', () => {
  const kopf =
    'key,autor,jahr,auflage,titel,typ,datei,relevanz,status,geprueft_von,notiz'
  const { header } = parseCsv(kopf + '\n')
  assert.deepEqual(header, [
    'key', 'autor', 'jahr', 'auflage', 'titel', 'typ',
    'datei', 'relevanz', 'status', 'geprueft_von', 'notiz',
  ])
})

test('parseCsv: fehlende Spalten am Ende werden leer', () => {
  const { rows } = parseCsv('a,b,c\nx,y')
  assert.equal(rows[0].c, '')
})

// Regression (Finding 1): Ein verirrtes Einzel-Anfuehrungszeichen in einer sonst unquotierten Zelle
// darf NICHT in den Quote-Modus wechseln und den Rest der Datei verschlucken. Vor dem Fix wurde die
// CITABLE-Folgezeile stumm mit ins Notiz-Feld gezogen und verschwand aus dem Register.
test('parseCsv: verirrtes Einzel-Anfuehrungszeichen laesst Folgezeilen erhalten', () => {
  const csv =
    'key,titel,status,notiz\n' +
    'k1,Studie 5" Zoll Display,GEPRUEFT,vorlaeufig\n' +
    'k2,Zweite Quelle,CITABLE,ok\n' +
    'k3,Dritte Quelle,CITABLE,ok'
  const { rows } = parseCsv(csv)
  assert.equal(rows.length, 3)
  assert.equal(rows[0].titel, 'Studie 5" Zoll Display')
  assert.equal(rows[1].key, 'k2')
  assert.equal(rows[1].status, 'CITABLE')
  assert.equal(rows[2].key, 'k3')
  assert.equal(rows[2].status, 'CITABLE')
})

test('parseCsv: korrekt quotiertes Feld bleibt unveraendert (Quote als erstes Zeichen)', () => {
  const { rows } = parseCsv('key,titel\nk1,"Voll, quotiert"')
  assert.equal(rows[0].titel, 'Voll, quotiert')
})

// Regression (Finding 2): Das Urteil haengt an der Gesamturteil-Zeile, nicht am Gesamttext.
test('leseUrteil: OK-Bericht mit dem Wort BLOCKED in der Prosa bleibt OK', () => {
  const text =
    '# Pruefbericht\n' +
    'Es gibt hier keinen BLOCKED-Befund; alle Belege tragen.\n' +
    'Gesamturteil: OK\n'
  assert.equal(leseUrteil(text), 'OK')
})

test('leseUrteil: Gesamturteil BLOCKED wird als BLOCKED gelesen', () => {
  const text =
    '# Pruefbericht\n' +
    'Grundsaetzlich solide.\n' +
    'Gesamturteil: BLOCKED — zwei Claims ohne CITABLE-Quelle.\n'
  assert.equal(leseUrteil(text), 'BLOCKED')
})

test('leseUrteil: ohne Gesamturteil-Zeile Rueckfall auf Ganztext-Suche', () => {
  assert.equal(leseUrteil('Alles gut, Urteil: OK'), 'OK')
  assert.equal(leseUrteil('Hier steht BLOCKED irgendwo'), 'BLOCKED')
  assert.equal(leseUrteil('nichts entscheidbares'), null)
})

// Regression: mehrzeiliges Format ("## Gesamturteil" gefolgt vom Marker in eigener Zeile) darf
// nicht auf null fallen — sonst triggert TOR 4 verfrueht trotz BLOCKED-Review (Abnick-Gefahr).
test('leseUrteil: mehrzeiliges Gesamturteil-Format (Marker in eigener Zeile) wird erkannt', () => {
  assert.equal(leseUrteil('## Gesamturteil\n**BLOCKED**'), 'BLOCKED')
  assert.equal(leseUrteil('## Gesamturteil\n**OK**'), 'OK')
})

test('leseUrteil: mehrzeiliges Format bleibt vor Prosa-False-Positives geschuetzt', () => {
  const text =
    '# Pruefbericht\n' +
    'Es gibt hier keinen BLOCKED-Befund; alle Belege tragen.\n' +
    '## Gesamturteil\n' +
    'OK\n'
  assert.equal(leseUrteil(text), 'OK')
})

// Regression (Finding 3): Der Plan wird ueber die geparste Kapitelnummer aufgeloest, egal ob
// gepaddet oder nicht. Vor dem Fix warf die Detailansicht bei kapitel-1.md.
test('findeArgumentationsplanDatei: findet ungepaddeten Plan (kapitel-1.md)', () => {
  const dateien = ['VORLAGE-kapitel.md', 'kapitel-1.md', 'kapitel-2.md']
  assert.equal(findeArgumentationsplanDatei(dateien, 1), 'kapitel-1.md')
})

test('findeArgumentationsplanDatei: findet gepaddeten Plan (kapitel-01.md)', () => {
  const dateien = ['kapitel-01.md', 'kapitel-02.md']
  assert.equal(findeArgumentationsplanDatei(dateien, 1), 'kapitel-01.md')
})

test('findeArgumentationsplanDatei: VORLAGE wird ignoriert, fehlender Plan -> undefined', () => {
  assert.equal(findeArgumentationsplanDatei(['VORLAGE-kapitel-00.md'], 0), undefined)
  assert.equal(findeArgumentationsplanDatei(['kapitel-2.md'], 1), undefined)
})

// Regression (Testlauf-Befund): "OFFEN — bitte bestätigen"-Markierungen aus vorgaben.md wurden im
// Cockpit nirgends angezeigt. Getestet gegen einen Ausschnitt im echten Format des Repos: Bullets
// OHNE Leerzeile dazwischen (ein simples Split an Leerzeilen wuerde die ganze Sektion zu einem
// einzigen unlesbaren Klumpen zusammenziehen).
test('findeOffenePunkte: findet mehrere OFFEN-markierte Listenpunkte im echten vorgaben.md-Format', () => {
  const md =
    '## Zitation\n\n' +
    '- Zitiersystem: **Autor-Jahr-System nach DGPs / APA** (deutschsprachig).\n' +
    '- **OFFEN — bitte bestätigen:** endgültige Wahl **DGPs** oder **APA 7**. Empfehlung: **DGPs**.\n' +
    '  → Danach CSL festlegen:\n' +
    '  - bei DGPs: `deutsche-gesellschaft-fur-psychologie.csl`\n' +
    '  - bei APA 7: `apa.csl`\n' +
    '- Gewählte CSL-Datei: **OFFEN** → nach Entscheidung herunterladen und ablegen.\n' +
    '- Quellenverzeichnis-Titel: **Literaturverzeichnis**\n\n' +
    '## Form\n\n' +
    '- Schriftart: Times New Roman\n'
  const punkte = findeOffenePunkte(md)
  assert.equal(punkte.length, 2)
  assert.match(punkte[0], /DGPs.*APA 7/s)
  assert.match(punkte[1], /Gewählte CSL-Datei/)
  // Markdown-Auszeichnung entfernt, Datei bleibt lesbar
  assert.ok(!punkte[0].includes('**'))
})

test('findeOffenePunkte: kein Marker -> leere Liste', () => {
  assert.deepEqual(findeOffenePunkte('## Form\n\n- Schriftart: Times New Roman\n'), [])
})

test('findeOffenePunkte: leeres/fehlendes Dokument -> leere Liste', () => {
  assert.deepEqual(findeOffenePunkte(''), [])
  assert.deepEqual(findeOffenePunkte(null), [])
})

test('findeCslEmpfehlung: erste genannte .csl-Datei', () => {
  const md = 'bei DGPs: `deutsche-gesellschaft-fur-psychologie.csl`\nbei APA 7: `apa.csl`'
  assert.equal(findeCslEmpfehlung(md), 'deutsche-gesellschaft-fur-psychologie.csl')
})

test('findeCslEmpfehlung: keine .csl-Datei genannt -> null', () => {
  assert.equal(findeCslEmpfehlung('Zitiersystem: TBD'), null)
  assert.equal(findeCslEmpfehlung(''), null)
})

// --- parseUnterkapitel: Unterkapitel aus ##/###-Ueberschriften (reine Anzeige, Variante B) ---

test('parseUnterkapitel: leer/ohne Ueberschriften -> keine Unterkapitel', () => {
  assert.deepEqual(parseUnterkapitel(''), [])
  assert.deepEqual(parseUnterkapitel(null), [])
  assert.deepEqual(parseUnterkapitel('Nur Fliesstext ohne jede Ueberschrift.'), [])
})

test('parseUnterkapitel: ## mit Nummer und Prosa -> hatText true, Nummer/Titel getrennt', () => {
  const u = parseUnterkapitel('## 2.1 Begriffsklaerung\n\nHier steht echte Prosa unter der Ueberschrift.')
  assert.equal(u.length, 1)
  assert.deepEqual(
    { nummer: u[0].nummer, titel: u[0].titel, ebene: u[0].ebene, hatText: u[0].hatText },
    { nummer: '2.1', titel: 'Begriffsklaerung', ebene: 2, hatText: true },
  )
  assert.ok(u[0].woerter > 0)
})

test('parseUnterkapitel: Ueberschrift ohne Nummer -> nummer null, voller Titel', () => {
  const u = parseUnterkapitel('## Begriffsklaerung\n\nText.')
  assert.equal(u[0].nummer, null)
  assert.equal(u[0].titel, 'Begriffsklaerung')
})

test('parseUnterkapitel: Ueberschrift ohne Prosa darunter -> hatText false ("leer")', () => {
  const u = parseUnterkapitel('## 2.1 Leer\n## 2.2 Voll\n\nDazu gibt es Text.')
  assert.equal(u.length, 2)
  assert.equal(u[0].woerter, 0)
  assert.equal(u[0].hatText, false)
  assert.equal(u[1].hatText, true)
})

test('parseUnterkapitel: ### verschachtelt, Ebene korrekt, Reihenfolge erhalten', () => {
  const md = [
    '# Kapiteltitel (Ebene 1, kein Unterkapitel)',
    '## 2.1 Erstes',
    'Text a.',
    '### 2.1.1 Feiner',
    'Text b.',
    '## 2.2 Zweites',
    'Text c.',
  ].join('\n')
  const u = parseUnterkapitel(md)
  assert.deepEqual(u.map((x) => [x.nummer, x.ebene]), [['2.1', 2], ['2.1.1', 3], ['2.2', 2]])
})

test('parseUnterkapitel: Ebene-1-Ueberschrift (# Kapiteltitel) ist kein Unterkapitel', () => {
  const u = parseUnterkapitel('# Grundlagen\n\nEinleitender Absatz ohne eigene Unterueberschrift.')
  assert.deepEqual(u, [])
})

// Claim-Anker sind kein sichtbarer Text: eine Ueberschrift, unter der NUR ein Anker steht, darf nicht
// faelschlich als "hat Text" gelten (sonst zaehlte Belegen-Setzen ohne Prosa als angefangen).
test('parseUnterkapitel: reine Claim-Anker-Zeile zaehlt nicht als Text', () => {
  const u = parseUnterkapitel('## 2.1 Ohne Prosa\n<!-- claim: K02-C01 -->\n')
  assert.equal(u[0].woerter, 0)
  assert.equal(u[0].hatText, false)
})

test('parseUnterkapitel: Fettung im Ueberschriftstitel wird bereinigt', () => {
  const u = parseUnterkapitel('## 2.1 **Begriffsklaerung**\n\nText.')
  assert.equal(u[0].titel, 'Begriffsklaerung')
})

// --- leseKapitelstrukturArbeitstitel: Guard gegen stille Unterkapitel-Kollision in der Tabelle ---

test('leseKapitelstrukturArbeitstitel: normale Kapitelzeilen werden nach Nr. gemappt', () => {
  const md = [
    '## Kapitelstruktur',
    '',
    '| Nr. | Kapitel (Arbeitstitel) | Funktion |',
    '| --- | --- | --- |',
    '| 1 | Einleitung | fuehrt ein |',
    '| 2 | Grundlagen | klaert Begriffe |',
  ].join('\n')
  const m = leseKapitelstrukturArbeitstitel(md)
  assert.equal(m.get(1), 'Einleitung')
  assert.equal(m.get(2), 'Grundlagen')
})

// Regression: eine "2.1"-Unterkapitel-Zeile in der Kapitelstruktur-Tabelle darf den titelKurz von
// Kapitel 2 NICHT stumm ueberschreiben (frueher parste /^\d+/ die "2" heraus -> Kollision).
test('leseKapitelstrukturArbeitstitel: "2.1"-Zeile kollidiert nicht mit Kapitel 2', () => {
  const md = [
    '## Kapitelstruktur',
    '',
    '| Nr. | Kapitel (Arbeitstitel) | Funktion |',
    '| --- | --- | --- |',
    '| 2 | Grundlagen | klaert Begriffe |',
    '| 2.1 | Begriffe im Detail | Unterkapitel, gehoert hier nicht her |',
  ].join('\n')
  const m = leseKapitelstrukturArbeitstitel(md)
  assert.equal(m.get(2), 'Grundlagen', 'die "2.1"-Zeile darf Kapitel 2 nicht ueberschreiben')
  assert.equal(m.size, 1, 'die gepunktete Unterkapitel-Zeile wird uebersprungen, nicht als eigenes Kapitel aufgenommen')
})

// --- parseUnterkapitel: Regressionsguards aus der adversariellen Nachpruefung ---

// Eine reine Nummern-Ueberschrift ohne Titeltext soll die Nummer ins nummer-Feld legen, nicht
// faelschlich als Titel zeigen (frueher: nummer=null, titel="2.1" -- inkonsistent zum Normalfall).
test('parseUnterkapitel: reine Nummern-Ueberschrift ("## 2.1" ohne Titel) -> nummer gesetzt, Titel leer', () => {
  const u = parseUnterkapitel('## 2.1\n\nText darunter.')
  assert.equal(u.length, 1)
  assert.equal(u[0].nummer, '2.1')
  assert.equal(u[0].titel, '')
  assert.equal(u[0].ebene, 2)
  assert.equal(u[0].hatText, true)
})

// Eine leicht eingerueckte Ueberschrift muss wie in der Leseansicht (render-markdown.mjs trimmt) als
// Ueberschrift erkannt werden, nicht als Prosa des Elternkapitels durchrutschen (sonst fehlt sie im
// Ueberblick und ihre Wortmasse verfaelscht den Zaehler des Elternkapitels).
test('parseUnterkapitel: eingerueckte Ueberschrift wird erkannt (Gleichklang mit der Leseansicht)', () => {
  const u = parseUnterkapitel('## 2 Rahmen\nRahmentext.\n   ## 2.1 Eingerueckt\n\nDetailtext hier.')
  assert.deepEqual(u.map((x) => [x.nummer, x.ebene]), [['2', 2], ['2.1', 2]])
  assert.equal(u[0].titel, 'Rahmen')
  assert.equal(u[1].titel, 'Eingerueckt')
  assert.ok(u[1].hatText, 'die eingerueckte Section traegt eigenen Text, nicht das Elternkapitel')
})

// Der bewusste "reiner Container"-Fall (## nur mit ###-Kindern, ohne eigene Prosa) muss stabil
// woerter=0/hatText=false liefern und die Kinder getrennt zaehlen -- sonst kippt die dokumentierte
// Variante-B-Semantik ("Text unter DIESER Ueberschrift", nicht Teilbaum) unbemerkt.
test('parseUnterkapitel: reiner Container (## nur mit ###-Kindern) -> selbst 0 Woerter, Kinder getrennt', () => {
  const u = parseUnterkapitel('## 2 Grundlagen\n### 2.1 Erstes\nText a.\n### 2.2 Zweites\nText b.')
  assert.equal(u.length, 3)
  assert.equal(u[0].titel, 'Grundlagen')
  assert.equal(u[0].woerter, 0)
  assert.equal(u[0].hatText, false, 'der Container hat selbst keine Prosa')
  assert.ok(u[1].hatText && u[2].hatText, 'die Kinder tragen je eigenen Text')
})

// --- zaehleSuchprotokollEintraege: research/search-log.md (Testlauf-Befund -- die Datei blieb
// leer, obwohl 16 Quellen beschafft/geprueft waren, weil sie nirgends eingefordert wurde) ---

test('zaehleSuchprotokollEintraege: die committete Leer-Vorlage (Kopf + Trennzeile + leere Platzhalterzeile) -> 0', () => {
  const md =
    '# search-log.md — Reproduzierbarkeit der Recherche\n\n' +
    '> Protokoll der tatsächlich durchgeführten Suchen (vom Menschen gepflegt).\n\n' +
    '| Datum | Datenbank/Quelle | Suchstring | Filter (Jahr, Sprache, …) | Treffer | übernommen (`key`) |\n' +
    '|-------|------------------|------------|---------------------------|---------|--------------------|\n' +
    '|       |                  |            |                           |         |                    |\n'
  assert.equal(zaehleSuchprotokollEintraege(md), 0)
})

test('zaehleSuchprotokollEintraege: echte Eintraege werden gezaehlt', () => {
  const md =
    '| Datum | Datenbank/Quelle | Suchstring | Filter | Treffer | übernommen (`key`) |\n' +
    '|-------|------------------|------------|--------|---------|--------------------|\n' +
    '| 2026-05-02 | Google Scholar | "explainable AI" review | 2018-2025, en | 214 | müller2023 |\n' +
    '| 2026-05-03 | ACM DL | XAI survey | 2020-2025 | 88 | schmidt2022, weber2021 |\n'
  assert.equal(zaehleSuchprotokollEintraege(md), 2)
})

test('zaehleSuchprotokollEintraege: fehlendes/leeres Dokument -> 0, kein Absturz', () => {
  assert.equal(zaehleSuchprotokollEintraege(null), 0)
  assert.equal(zaehleSuchprotokollEintraege(''), 0)
  assert.equal(zaehleSuchprotokollEintraege('Nur Fliesstext ohne Tabelle.'), 0)
})
