/**
 * Tests fuer den Markdown-Renderer der Leseansicht. Sicherheitskritisch: Kapiteltext darf nie
 * als HTML interpretiert werden (XSS), und Beleg-Marken/Zitate muessen korrekt aufgeloest werden.
 * Wir laden app.js in die DOM-Umgebung und rufen die Renderfunktion ueber ein Testfenster auf —
 * da rendereKapitel modul-lokal ist, testen wir es ueber eine kleine Extraktion.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rendereKapitel, entferneGedankenstriche, rendereBlockMarkdown, rendereCsvTabelle, inline } from './render-markdown.mjs'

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

// ---------------------------------------------------------------------------------------------
// Befund F-2 / V-3: Live-Verlauf und "Ansehen"-Overlay rendern heute Block-Markdown (Ueberschriften,
// Trennlinien, GFM-Tabellen) nicht -- nur der zeilenweise inline()-Renderer laeuft (app.js:1004-1005).
// rendereBlockMarkdown() ist eine reine Funktion OHNE Claim-/Zitat-Kontext (die Belegmarken gehoeren
// nur zur Kapitel-Leseansicht) und MUSS bei wiederholtem Aufruf mit wachsendem Vollpuffer (Streaming,
// ein WebSocket-Ereignis pro Content-Block) korrekte Ergebnisse liefern -- der Aufrufer akkumuliert,
// diese Funktion haelt selbst keinen Zustand.
// ---------------------------------------------------------------------------------------------

test('rendereBlockMarkdown: XSS - Fremdtext wird nie als HTML interpretiert', () => {
  const html = rendereBlockMarkdown('Ein <script>alert(1)</script> Absatz mit <img src=x onerror="alert(2)">.')
  assert.ok(!html.includes('<script>'), 'script-Tag darf nicht durchkommen')
  assert.ok(!html.includes('<img '), 'img-Tag darf nicht als echtes Element durchkommen (nur als escapeter Text)')
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(2\)&quot;&gt;/)
})

test('rendereBlockMarkdown: Ueberschriften werden zu <hN>, nicht roh gezeigt', () => {
  const html = rendereBlockMarkdown('## Zwischentitel\n\nEin Absatz.')
  assert.match(html, /<h3>Zwischentitel<\/h3>/)
  assert.ok(!html.includes('##'), 'keine rohen Rauten mehr im Ergebnis')
})

test('rendereBlockMarkdown: Trennlinie --- wird zu <hr>', () => {
  const html = rendereBlockMarkdown('Vorher.\n\n---\n\nNachher.')
  assert.match(html, /<hr\s*\/?>/)
  assert.ok(!/^---$/m.test(html), 'keine rohe Trennlinie mehr im Ergebnis')
})

test('rendereBlockMarkdown: GFM-Tabelle wird als <table> gerendert', () => {
  const md = ['| # | Auftrag | Status |', '|---|---------|--------|', '| 1 | Klassenrat | offen |'].join('\n')
  const html = rendereBlockMarkdown(md)
  assert.match(html, /<table>/)
  assert.match(html, /<th>Auftrag<\/th>/)
  assert.match(html, /<td>Klassenrat<\/td>/)
  assert.ok(!html.includes('| 1 |'), 'keine rohen Pipe-Zeichen mehr im Ergebnis')
})

test('rendereBlockMarkdown: Streaming - waechst der Vollpuffer um eine halb angekommene Tabelle, bleibt das Ergebnis korrekt/stabil', () => {
  // Chunk 1: nur die Kopfzeile ist angekommen -- noch keine Trennzeile, also (noch) keine Tabelle.
  const chunk1 = '| Datenbank | Suchstring |'
  const html1 = rendereBlockMarkdown(chunk1)
  assert.ok(!html1.includes('<table>'), 'ohne Trennzeile darf noch keine Tabelle erkannt werden')
  assert.match(html1, /Datenbank/, 'der Inhalt darf trotzdem sichtbar sein (als Zwischenstand)')

  // Chunk 2: Kopf- und Trennzeile sind da, eine Datenzeile ist NUR HALB angekommen (kein Zeilenende).
  const chunk2 = '| Datenbank | Suchstring |\n|---|---|\n| Google Scholar | "Klassenr'
  const html2 = rendereBlockMarkdown(chunk2)
  assert.match(html2, /<table>/, 'Kopf+Trennzeile reichen, um die Tabelle zu erkennen')
  assert.match(html2, /<th>Datenbank<\/th>/)
  assert.doesNotThrow(() => rendereBlockMarkdown(chunk2))

  // Chunk 3: die Datenzeile ist vollstaendig angekommen -- Endzustand muss korrekt sein.
  const chunk3 = '| Datenbank | Suchstring |\n|---|---|\n| Google Scholar | "Klassenrat" |'
  const html3 = rendereBlockMarkdown(chunk3)
  assert.match(html3, /<td>Google Scholar<\/td>/)
  assert.match(html3, /<td>&quot;Klassenrat&quot;<\/td>/)
  assert.ok(!html3.includes('\0'), 'kein Platzhalter-Rest (rendereBlockMarkdown hat keinen Claim-Kontext)')
})

test('rendereBlockMarkdown ist eine reine Funktion ohne eigenen Zustand (zweifacher Aufruf liefert identisches Ergebnis)', () => {
  const text = '# Titel\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n---\n\nEnde.'
  assert.equal(rendereBlockMarkdown(text), rendereBlockMarkdown(text))
})

test('rendereBlockMarkdown entfernt Gedankenstriche wie rendereKapitel (dieselbe Nutzer-Vorgabe)', () => {
  const html = rendereBlockMarkdown('Ein Satz — mit Einschub.')
  assert.ok(!html.includes('—'))
  assert.match(html, /Ein Satz, mit Einschub\./)
})

// rendereKapitel muss nach der Extraktion des Block-Renderers unveraendert funktionieren --
// insbesondere die Beleg-Marken (Regressionsschutz, kein neuer Test noetig da bereits oben
// abgedeckt), hier zusaetzlich: rendereKapitel bekommt jetzt auch HR, ohne Bestehendes zu brechen.
test('rendereKapitel: Trennlinie --- wird ebenfalls zu <hr> (Erweiterung durch denselben Block-Renderer)', () => {
  const html = rendereKapitel('Vorher.\n\n---\n\nNachher.', { claims, quellen, zeigeBelege: true })
  assert.match(html, /<hr\s*\/?>/)
})

// ---------------------------------------------------------------------------------------------
// Befund V-1: "Quellen-Register ansehen" zeigt die CSV heute als rohen Text. rendereCsvTabelle()
// wandelt CSV-Text in eine <table> um -- RFC 4180, inkl. gequoteter, kommareicher Felder (das
// Register hat ein Notiz-Feld voller Kommas).
// ---------------------------------------------------------------------------------------------

test('rendereCsvTabelle: einfache CSV wird zu <table> mit <th>/<td>', () => {
  const csv = 'key,autor,jahr\ndweck2017,Dweck,2017\nmueller2020,Müller,2020'
  const html = rendereCsvTabelle(csv)
  assert.match(html, /<table>/)
  assert.match(html, /<th>key<\/th>/)
  assert.match(html, /<th>autor<\/th>/)
  assert.match(html, /<td>dweck2017<\/td>/)
  assert.match(html, /<td>Müller<\/td>/)
})

test('rendereCsvTabelle: gequotetes Feld mit eingebetteten Kommas bleibt EIN Feld (RFC 4180)', () => {
  const csv = 'key,notiz\ndweck2017,"Kapitel 2, 3 und 5 relevant, Rest eher am Rande"'
  const html = rendereCsvTabelle(csv)
  assert.match(html, /<td>Kapitel 2, 3 und 5 relevant, Rest eher am Rande<\/td>/)
})

test('rendereCsvTabelle: escapetes Anfuehrungszeichen ("") innerhalb eines gequoteten Feldes', () => {
  const csv = 'key,titel\nx1,"Die ""Klassenrat""-Methode"'
  const html = rendereCsvTabelle(csv)
  assert.match(html, /Die &quot;Klassenrat&quot;-Methode/)
})

test('rendereCsvTabelle: XSS - Zellinhalt wird escaped, nicht als HTML interpretiert', () => {
  const csv = 'key,notiz\nx1,"<script>alert(1)</script>"\nx2,<img src=x onerror=alert(2)>'
  const html = rendereCsvTabelle(csv)
  assert.ok(!html.includes('<script>'))
  assert.ok(!html.includes('<img '), 'img-Tag darf nicht als echtes Element durchkommen (nur als escapeter Text)')
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /&lt;img src=x onerror=alert\(2\)&gt;/)
})

test('rendereCsvTabelle: leerer Text erzeugt keinen Fehler', () => {
  assert.doesNotThrow(() => rendereCsvTabelle(''))
})

// ---------------------------------------------------------------------------------------------
// Befund V-2: Inline-Code in Backticks wird bisher nicht hervorgehoben (Quellen-Landkarte,
// Suchstrings). inline() muss Backtick-Spannen als <code> ausgeben, ohne dass ihr Inhalt
// zusaetzlich als Fett/Kursiv interpretiert wird.
// ---------------------------------------------------------------------------------------------

test('inline(): Backtick-Spanne wird zu <code>', () => {
  const html = inline(escapeHtmlLokal('Suchstring: `"Klassenrat" AND Grundschule`'))
  assert.match(html, /<code>&quot;Klassenrat&quot; AND Grundschule<\/code>/)
})

test('inline(): Code-Inhalt wird NICHT zusaetzlich als Fett/Kursiv interpretiert', () => {
  const html = inline('Text `**kein Fett**` Ende')
  assert.match(html, /<code>\*\*kein Fett\*\*<\/code>/)
  assert.ok(!html.includes('<strong>'), 'Sternchen innerhalb von Code duerfen nicht zu <strong> werden')
})

test('inline(): normales Fett/Kursiv ausserhalb von Backticks funktioniert weiterhin', () => {
  const html = inline('**fett** und `code` und *kursiv*')
  assert.match(html, /<strong>fett<\/strong>/)
  assert.match(html, /<code>code<\/code>/)
  assert.match(html, /<em>kursiv<\/em>/)
})

function escapeHtmlLokal(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
