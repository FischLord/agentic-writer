/**
 * Tests fuer den Markdown-Renderer der Leseansicht. Sicherheitskritisch: Kapiteltext darf nie
 * als HTML interpretiert werden (XSS), und Beleg-Marken/Zitate muessen korrekt aufgeloest werden.
 * Wir laden app.js in die DOM-Umgebung und rufen die Renderfunktion ueber ein Testfenster auf —
 * da rendereKapitel modul-lokal ist, testen wir es ueber eine kleine Extraktion.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rendereKapitel, entferneGedankenstriche } from './render-markdown.mjs'

const claims = {
  'K03-C01': { id: 'K03-C01', kapitel: '3', claim: 'Growth Mindset erhoeht Leistung', quelle: 'dweck2017', seite: '42', status: 'BELEGT' },
  'K03-C09': { id: 'K03-C09', kapitel: '3', claim: 'Unsichere Aussage', quelle: 'mueller2020', seite: '7', status: 'UNCERTAIN' },
}
const quellen = {
  dweck2017: { key: 'dweck2017', autor: 'Dweck', jahr: '2017', titel: 'Mindset', status: 'CITABLE' },
  mueller2020: { key: 'mueller2020', autor: 'Müller', jahr: '2020', titel: 'Kritik', status: 'CITABLE' },
}

test('XSS: HTML im Kapiteltext wird escaped, nicht ausgefuehrt', () => {
  const html = rendereKapitel('Ein <script>alert(1)</script> Absatz.', { claims, quellen, zeigeBelege: true })
  assert.ok(!html.includes('<script>'), 'script-Tag darf nicht durchkommen')
  assert.ok(html.includes('&lt;script&gt;'), 'muss escaped sein')
})

test('Claim-Anker wird zur Beleg-Marke (mit Autor Jahr und Seite)', () => {
  const html = rendereKapitel('Aussage. <!-- claim: K03-C01 -->', { claims, quellen, zeigeBelege: true })
  assert.match(html, /beleg beleg-belegt/)
  assert.match(html, /Dweck 2017/)
  assert.match(html, /S\. 42/)
})

test('UNCERTAIN-Claim wird als unsicher markiert', () => {
  const html = rendereKapitel('X. <!-- claim: K03-C09 -->', { claims, quellen, zeigeBelege: true })
  assert.match(html, /beleg-unsicher/)
})

test('Belege ausblendbar: Anker verschwinden spurlos', () => {
  const html = rendereKapitel('Aussage. <!-- claim: K03-C01 -->', { claims, quellen, zeigeBelege: false })
  assert.ok(!html.includes('beleg'), 'keine Beleg-Marke, wenn ausgeblendet')
  assert.ok(!html.includes('claim'), 'kein Anker-Rest')
})

test('Zitierschluessel [@key] wird zu (Autor Jahr)', () => {
  const html = rendereKapitel('Wie gezeigt [@dweck2017, S. 42].', { claims, quellen, zeigeBelege: true })
  assert.match(html, /\(Dweck 2017, S\. 42\)/)
  assert.match(html, /zit-belegt/)
})

test('Unbekannter [@key] wird als fehlend markiert', () => {
  const html = rendereKapitel('Siehe [@gibtsnicht].', { claims, quellen, zeigeBelege: true })
  assert.match(html, /zit-ohne/)
  assert.match(html, /gibtsnicht/)
})

test('Ueberschriften, Listen, Absaetze', () => {
  const md = '# Titel\n\nEin Absatz.\n\n- Punkt eins\n- Punkt zwei'
  const html = rendereKapitel(md, { claims, quellen, zeigeBelege: true })
  assert.match(html, /<h2>Titel<\/h2>/)
  assert.match(html, /<p>Ein Absatz\.<\/p>/)
  assert.match(html, /<ul>/)
  assert.match(html, /<li>Punkt eins<\/li>/)
})

test('Fett und kursiv', () => {
  const html = rendereKapitel('Das ist **fett** und *kursiv*.', { claims, quellen, zeigeBelege: true })
  assert.match(html, /<strong>fett<\/strong>/)
  assert.match(html, /<em>kursiv<\/em>/)
})

// Regressionstest zu Befund 6 (Frontend-Review): ein Claim-Anker, dessen ID gar nicht im
// Register steht, rendere frueher als bedeutungsloses "◆ ?" mit einem Tooltip, der die interne
// Claim-ID und das Wort "Register" zeigte — fuer eine Nutzerin ohne Systemkenntnis nicht
// selbsterklaerend. Jetzt: sichtbarer Klartext, Tooltip ohne interne Kennung/Jargon.
test('Unregistrierter Claim zeigt Klartext statt bedeutungslosem "?", Tooltip ohne interne Kennung', () => {
  const html = rendereKapitel('X. <!-- claim: K99-NICHT-IM-REGISTER -->', { claims, quellen, zeigeBelege: true })
  assert.match(html, /beleg beleg-ohne/)
  assert.ok(!html.includes('◆ ?'), 'keine bedeutungslose Marke mit bloßem Fragezeichen mehr')
  assert.match(html, /kein Beleg hinterlegt/)
  assert.ok(!html.includes('K99-NICHT-IM-REGISTER'), 'die interne Claim-ID darf nicht im Tooltip auftauchen')
  assert.ok(!html.includes('Register'), 'der Systembegriff "Register" darf nicht im Tooltip auftauchen')
})

test('Anker mit mehreren Claims', () => {
  const html = rendereKapitel('X. <!-- claim: K03-C01, K03-C09 -->', { claims, quellen, zeigeBelege: true })
  assert.match(html, /Dweck 2017/)
  assert.match(html, /Müller 2020/)
})

// Regressionstest zu Finding 1: Platzhalter-Erzeugung und -Ruecksubstitution muessen exakt
// symmetrisch sein (NUL-Rahmen). Mit dem frueheren laxeren Rueck-Muster wuerde eine gewoehnliche,
// leerzeichenumschlossene Zahl im Kapiteltext (hier: "42 Teilnehmer") faelschlich als fremder
// Platzhalter-Index interpretiert und durch Beleg-HTML ersetzt bzw. geloescht -- stille
// Beleg-/Inhaltskorruption. Die 42 muss als reiner Text erhalten bleiben, waehrend der echte
// Claim-Anker korrekt zu einem Beleg-Chip wird.
test('Leerzeichenumschlossene Zahl im Fliesstext bleibt unangetastet, echter Beleg wird trotzdem aufgeloest', () => {
  const html = rendereKapitel(
    'Die Studie umfasste 42 Teilnehmer. Kapitel 2 behandelt die Theorie, S. 3 zeigt das Modell. Aussage. <!-- claim: K03-C01 -->',
    { claims, quellen, zeigeBelege: true },
  )
  assert.match(html, /umfasste 42 Teilnehmer/, 'die 42 darf nicht durch Beleg-HTML ersetzt oder geloescht werden')
  assert.match(html, /Kapitel 2 behandelt/, 'die 2 darf nicht durch Beleg-HTML ersetzt oder geloescht werden')
  assert.match(html, /S\. 3 zeigt/, 'die 3 darf nicht durch Beleg-HTML ersetzt oder geloescht werden')
  assert.match(html, /beleg beleg-belegt/, 'der echte Claim-Anker muss trotzdem zum Beleg-Chip werden')
  assert.match(html, /Dweck 2017/)
})

// Ein alleinstehender Claim-Anker auf eigener Zeile darf durch zeile.trim() nicht seine
// NUL-Umrandung verlieren (sonst greift die Ruecksubstitution nicht mehr).
test('Alleinstehender Claim-Anker auf eigener Zeile wird trotz zeile.trim() korrekt aufgeloest', () => {
  const html = rendereKapitel('Ein Absatz.\n<!-- claim: K03-C01 -->\nEin weiterer Absatz.', {
    claims,
    quellen,
    zeigeBelege: true,
  })
  assert.match(html, /beleg beleg-belegt/)
  assert.ok(!html.includes('\0'), 'kein unaufgeloester Platzhalter-Rest im Ergebnis')
})

// Regressionstest (Nutzer-Befund): registerartige Dokumente wie suchauftraege.md sind GFM-Tabellen
// und landeten bisher als ein einziger, kaum lesbarer Fliesstext-Absatz mit sichtbaren |-Zeichen.
test('GFM-Tabelle wird als echte <table> gerendert, nicht als Fliesstext mit |-Zeichen', () => {
  const md = [
    '| # | Auftrag | Status |',
    '|---|---------|--------|',
    '| 1 | Emotionale Kompetenz UND Grundschule | offen |',
    '| 2 | **Empathie** bei Kindern | *erledigt* |',
  ].join('\n')
  const html = rendereKapitel(md, { claims, quellen, zeigeBelege: true })
  assert.match(html, /<table>/)
  assert.match(html, /<th>#<\/th>/)
  assert.match(html, /<th>Auftrag<\/th>/)
  assert.match(html, /<td>Emotionale Kompetenz UND Grundschule<\/td>/)
  assert.match(html, /<strong>Empathie<\/strong>/, 'Inline-Markdown muss auch in Zellen wirken')
  assert.ok(!html.includes('| 1 |'), 'keine rohen Pipe-Zeichen mehr im Ergebnis')
})

test('GFM-Tabelle: <br> in einer Zelle (Mehrzeiligkeit, z.B. Suchstrings je Sprache) wird als Zeilenumbruch gerendert, nicht als Text', () => {
  const md = [
    '| Datenbank | Suchstring |',
    '|-----------|------------|',
    '| Google Scholar | DE: "Klassenrat"<br>EN: "class meeting" |',
  ].join('\n')
  const html = rendereKapitel(md, { claims, quellen, zeigeBelege: true })
  assert.match(html, /<td>DE: &quot;Klassenrat&quot;<br>EN: &quot;class meeting&quot;<\/td>/)
  assert.ok(!html.includes('&lt;br&gt;'), 'br darf nicht als sichtbarer Text erscheinen')
})

test('Text ohne Trennzeile bleibt normaler Absatz (kein Fehlalarm bei einzelnem |)', () => {
  const html = rendereKapitel('Das Verhältnis von A | B ist relevant.', { claims, quellen, zeigeBelege: true })
  assert.match(html, /<p>Das Verhältnis von A \| B ist relevant\.<\/p>/)
  assert.ok(!html.includes('<table>'))
})

// Regressionstest (Nutzer-Vorgabe): "die ai gedankenstriche muessen aus den sichtbaren bereichen
// entfernt werden". Der aeltere Fix deckte nur statische UI-Texte ab, nicht agentengenerierte
// Dokumentinhalte (vorgaben.md, Kapiteltext) -- dort sind Gedankenstriche typische Modell-Prosa.
test('entferneGedankenstriche: umgebener Gedankenstrich wird zu Komma, Bis-Strich bleibt unangetastet', () => {
  assert.equal(
    entferneGedankenstriche('Ein Einschub — mitten im Satz — bleibt lesbar.'),
    'Ein Einschub, mitten im Satz, bleibt lesbar.',
  )
  assert.equal(entferneGedankenstriche('Wort—Wort ohne Leerzeichen'), 'Wort-Wort ohne Leerzeichen')
  assert.equal(
    entferneGedankenstriche('Der Umfang betraegt 10–20 Seiten.'),
    'Der Umfang betraegt 10–20 Seiten.',
    'Bis-Strich (U+2013, Seitenspannen) darf NICHT angefasst werden',
  )
})

test('rendereKapitel entfernt Gedankenstriche aus dem dargestellten Dokumenttext', () => {
  const html = rendereKapitel('Ein Absatz — mit einem Einschub — und Substanz.', { claims, quellen, zeigeBelege: true })
  assert.ok(!html.includes('—'), 'kein Gedankenstrich mehr im gerenderten HTML')
  assert.match(html, /<p>Ein Absatz, mit einem Einschub, und Substanz\.<\/p>/)
})
