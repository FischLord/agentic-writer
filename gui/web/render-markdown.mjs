/**
 * Reiner Markdown-Renderer fuer die Kapitel-Leseansicht — ohne DOM, damit testbar.
 *
 * Sicherheitskritisch: Kapiteltext darf NIE als HTML interpretiert werden (XSS). Der Ablauf:
 * Beleg-Elemente zuerst durch Platzhalter ersetzen, dann ALLES escapen, dann die (nur von uns
 * erzeugten, sicheren) Beleg-HTML-Schnipsel wieder einsetzen. So kann kein Kapiteltext Markup
 * einschleusen. Rein lesend — kein Schreibpfad, keine Gefahr fuer die Belegintegritaet.
 */

/** HTML-sicher escapen. */
export function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Entfernt KI-typische Gedankenstriche (—, U+2014) aus dargestelltem Text -- Nutzer-Vorgabe, betrifft
 * NUR diese Anzeige, nie die gespeicherte Datei/den DOCX-Export (das waere ein Eingriff in
 * Arbeitsinhalt, den nur schreibagent/stil-Agenten vornehmen duerfen). Der Bis-Strich (–, U+2013,
 * z. B. "10–20 Seiten", Seitenspannen in Zitaten) bleibt bewusst unangetastet.
 */
export function entferneGedankenstriche(text) {
  return text.replace(/\s+—\s+/g, ', ').replace(/—/g, '-')
}

/** Inline-Markdown (Code/Fett/Kursiv) auf bereits escaptem Text.
 *  Code-Spannen (`` `…` ``, Befund V-2: Landkarte/Suchstrings) werden ZUERST durch lokale Platzhalter
 *  ersetzt und erst nach der Fett/Kursiv-Ersetzung wieder eingesetzt -- so wird ihr Inhalt nicht
 *  zusaetzlich als Fett/Kursiv interpretiert (z. B. Sternchen in einem Suchstring). Die Platzhalter
 *  sind lokal zu diesem Aufruf (kein \0-Konflikt mit den Beleg-Marken aus rendereKapitel). */
export function inline(s) {
  const codes = []
  let out = s.replace(/`([^`]+)`/g, (_, code) => {
    codes.push(`<code>${code}</code>`)
    return `\x01${codes.length - 1}\x01`
  })
  out = out
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/_([^_]+)_/g, '<em>$1</em>')
  return out.replace(/\x01(\d+)\x01/g, (_, i) => codes[Number(i)] || '')
}

/** Trennzeile einer GFM-Tabelle: nur -/:/| und Leerraum, mindestens ein Bindestrich. */
function istTabellenTrennzeile(z) {
  return z.includes('-') && /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/.test(z)
}

/** Zerlegt eine Tabellenzeile in ihre Zellen (fuehrende/abschliessende | optional). */
function zerlegeTabellenzeile(z) {
  let s = z.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').map((c) => c.trim())
}

/** Zell-Inhalt inline gerendert; `<br>`/`<br/>` (haeufige Konvention fuer Mehrzeiligkeit IN einer
 * Tabellenzelle, z.B. Suchstrings je Sprache) wird nach dem Escapen gezielt zurueckuebersetzt --
 * sicher, weil NUR dieser exakte, feste String erzeugt wird, unabhaengig vom Zellinhalt. */
function zellinhalt(z) {
  return inline(z).replace(/&lt;br\s*\/?&gt;/gi, '<br>')
}

/**
 * Block-Markdown (Ueberschriften, Listen, Zitat, HR, GFM-Tabellen, Absaetze) auf bereits ESCAPETEM
 * Text -> HTML-String. Kein Claim-/Zitat-Kontext -- das ist der von rendereKapitel (nach dessen
 * Claim-/Zitat-Substitution, Schritt 3) UND von rendereBlockMarkdown (Live-Verlauf, generische
 * Dokumentanzeige ohne Belege) gemeinsam genutzte Kern (Befund F-2/V-3, siehe ORIENTIERUNG im
 * Team-Auftrag: „rendereKapitel kennt Tabellen/Ueberschriften bereits; HR fehlt; der Block-Teil ist
 * der extrahierbare Kern").
 */
function rendereBloeckeAusEscaptem(t) {
  const zeilen = t.split('\n')
  const html = []
  let inListe = false
  const schliesseListe = () => {
    if (inListe) {
      html.push('</ul>')
      inListe = false
    }
  }
  let i = 0
  while (i < zeilen.length) {
    const roh = zeilen[i].trim()
    if (!roh) {
      schliesseListe()
      i++
      continue
    }
    // Tabelle (GFM): Kopfzeile mit | direkt gefolgt von einer Trennzeile aus nur -/:/|. Registerartige
    // Dokumente (suchauftraege.md, quellen-landkarte.md) sind Tabellen -- ohne diese Erkennung landete
    // jede Zeile als ein einziger, kaum lesbarer Fliesstext-Absatz mit sichtbaren |-Zeichen (Nutzer-
    // Befund).
    if (roh.includes('|') && i + 1 < zeilen.length && istTabellenTrennzeile(zeilen[i + 1].trim())) {
      schliesseListe()
      const kopf = zerlegeTabellenzeile(roh)
      i += 2 // Kopf- und Trennzeile ueberspringen
      const zeilenZellen = []
      while (i < zeilen.length && zeilen[i].trim().includes('|')) {
        zeilenZellen.push(zerlegeTabellenzeile(zeilen[i].trim()))
        i++
      }
      html.push('<table><thead><tr>' + kopf.map((z) => `<th>${zellinhalt(z)}</th>`).join('') + '</tr></thead>')
      if (zeilenZellen.length) {
        html.push(
          '<tbody>' +
            zeilenZellen.map((cs) => '<tr>' + cs.map((z) => `<td>${zellinhalt(z)}</td>`).join('') + '</tr>').join('') +
            '</tbody>',
        )
      }
      html.push('</table>')
      continue
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(roh)
    if (h) {
      schliesseListe()
      const stufe = h[1].length + 1 // # -> h2 (Dialogtitel bleibt h3)
      html.push(`<h${stufe}>${inline(h[2])}</h${stufe}>`)
      i++
      continue
    }
    // Trennlinie (Befund F-2/V-3): mindestens drei "-", optional mit Leerraum dazwischen
    // ("- - -" ist ebenfalls gueltiges GFM). Nach dem Escapen unveraendert, da "-" kein HTML-
    // Sonderzeichen ist.
    if (/^-\s*-\s*-[-\s]*$/.test(roh)) {
      schliesseListe()
      html.push('<hr>')
      i++
      continue
    }
    if (/^[-*]\s+/.test(roh)) {
      if (!inListe) {
        html.push('<ul>')
        inListe = true
      }
      html.push(`<li>${inline(roh.replace(/^[-*]\s+/, ''))}</li>`)
      i++
      continue
    }
    if (/^&gt;\s?/.test(roh)) {
      schliesseListe()
      html.push(`<blockquote>${inline(roh.replace(/^&gt;\s?/, ''))}</blockquote>`)
      i++
      continue
    }
    schliesseListe()
    html.push(`<p>${inline(roh)}</p>`)
    i++
  }
  schliesseListe()
  return html.join('\n')
}

/**
 * Rendert einen (moeglicherweise nur teilweise angekommenen) Markdown-Vollpuffer OHNE Claim-/
 * Zitat-Kontext zu sicherem HTML (Befund F-2/V-3: Live-Verlauf, "Ansehen"-Overlay fuer Nicht-
 * Kapitel-Dokumente). Reine Funktion ohne eigenen Zustand -- der Aufrufer akkumuliert den Puffer
 * (ein WebSocket-Ereignis pro Content-Block) und ruft bei jedem Zuwachs erneut mit dem
 * VOLLSTAENDIGEN bisherigen Text auf; diese Funktion haelt zwischen Aufrufen nichts vor. Eine noch
 * unvollstaendige Tabelle (Kopfzeile ohne Trennzeile, oder eine halb angekommene Datenzeile) wird
 * dabei als bestmoeglicher Zwischenstand gezeigt und korrigiert sich beim naechsten Aufruf von
 * selbst, sobald mehr Text angekommen ist.
 * @param text Roh-Markdown (z. B. ein Content-Block aus dem Live-Verlauf)
 */
export function rendereBlockMarkdown(text) {
  const bereinigterText = entferneGedankenstriche(text || '')
  const escaped = escapeHtml(bereinigterText)
  return rendereBloeckeAusEscaptem(escaped)
}

/**
 * Rendert Kapitel-Markdown zu sicherem HTML mit Beleg-Marken.
 * @param text        Roh-Markdown des Kapitels (mit Claim-Ankern und [@key])
 * @param claims      { claimId: {claim, quelle, seite, status, kapitel} }
 * @param quellen     { key: {autor, jahr, titel, status} }
 * @param zeigeBelege ob Beleg-Marken sichtbar sind
 */
export function rendereKapitel(text, { claims, quellen, zeigeBelege }) {
  const marken = []
  // NUL-Steuerzeichen als Rahmen: kommt in Markdown-Kapiteltext praktisch nie vor (anders als
  // Leerzeichen, die auch gewoehnliche, leerzeichenumschlossene Zahlen wie "42 Teilnehmer" oder
  // "Kapitel 2 behandelt" umgeben) UND uebersteht zeile.trim() (Steuerzeichen sind kein
  // Whitespace), so dass ein alleinstehender Claim-Anker auf eigener Zeile seine Umrandung
  // nicht verliert. Muss exakt symmetrisch zur Ruecksubstitution unten sein.
  const platz = (html) => {
    marken.push(html)
    return `\0${marken.length - 1}\0`
  }

  // 0. KI-typische Gedankenstriche zuerst raus, bevor Claim-Anker/Zitate verarbeitet werden.
  const bereinigterText = entferneGedankenstriche(text)

  // 1. Claim-Anker -> Beleg-Marken (oder entfernen)
  let t = bereinigterText.replace(/<!--\s*claim:\s*([^>]*?)\s*-->/g, (_, ids) => {
    if (!zeigeBelege) return ''
    const marks = ids
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean)
      .map((id) => {
        const c = claims[id]
        const status = (c?.status || 'OHNE').toUpperCase()
        const quelle = c?.quelle ? quellen[c.quelle] : null
        // Sichtbarer Klartext statt eines bedeutungslosen "?" — sowohl die Marke als auch der
        // Tooltip duerfen keine interne Kennung (Claim-ID) oder Systembegriff ("Register")
        // zeigen, das liest sonst niemand ohne Systemkenntnis als Erklaerung (Befund 6).
        let wer
        if (quelle) wer = `${quelle.autor || quelle.key}${quelle.jahr ? ' ' + quelle.jahr : ''}`
        else if (c?.quelle) wer = c.quelle
        else if (c) wer = 'keine Quelle zugeordnet'
        else wer = 'kein Beleg hinterlegt'
        const seite = c?.seite ? `, S. ${c.seite}` : ''
        const titel = c
          ? `${c.claim || ''}\nBeleg: ${wer}${seite} · Status ${status}`
          : 'Für diese Aussage ist noch kein Beleg zugeordnet.'
        const cls = status === 'BELEGT' ? 'belegt' : status === 'UNCERTAIN' || status === 'OFFEN' ? 'unsicher' : 'ohne'
        return `<span class="beleg beleg-${cls}" title="${escapeHtml(titel)}">◆ ${escapeHtml(wer)}${escapeHtml(seite)}</span>`
      })
      .join('')
    return platz(marks)
  })

  // 2. Zitierschluessel [@key] / [@key, S. x] -> (Autor Jahr[, S. x])
  t = t.replace(/\[@([^\]\s,;]+)([^\]]*)\]/g, (_, key, rest) => {
    const q = quellen[key]
    const wer = q ? `${q.autor || key}${q.jahr ? ' ' + q.jahr : ''}` : key
    const seite = /S\.\s*[\dfF.\-]+/.exec(rest)
    const zusatz = seite ? ', ' + seite[0] : ''
    const status = (q?.status || '').toUpperCase()
    const cls = status === 'CITABLE' ? 'belegt' : 'ohne'
    const titel = q ? `${q.titel || ''} · Status ${status || 'unbekannt'}` : `Quelle ${key} nicht im Register`
    return platz(`<cite class="zit zit-${cls}" title="${escapeHtml(titel)}">(${escapeHtml(wer + zusatz)})</cite>`)
  })

  // 3. Alles escapen (Platzhalter mit Steuerzeichen ueberleben)
  t = escapeHtml(t)

  // 4. Block-Markdown (gemeinsamer Kern mit rendereBlockMarkdown, siehe rendereBloeckeAusEscaptem)
  const blockHtml = rendereBloeckeAusEscaptem(t)

  // 5. Platzhalter durch sichere Beleg-Schnipsel ersetzen (exakt symmetrisch zu platz() oben)
  return blockHtml.replace(/\0(\d+)\0/g, (_, i) => marken[Number(i)] || '')
}

/**
 * Parst RFC-4180-CSV-Text zu Zeilen von Zellen (Roh-Strings, ungetrimmt bis auf Rand-Whitespace).
 * Eigenstaendige Kopie der Grammatik aus gui/server/projekt.mjs (parseCsv) -- bewusst NICHT von dort
 * importiert, weil dieses Modul im Browser laeuft und Server-Code getrennt gehalten wird (siehe
 * Team-Auftrag, Befund V-1). Behandelt gequotete Felder mit eingebetteten Kommas/Zeilenumbruechen
 * und "" als escapetes Anfuehrungszeichen; ein verirrtes " MITTEN in einem sonst unquotierten Feld
 * bleibt literal (sonst verschluckt es bis zum naechsten " den Rest des Textes).
 */
function parseCsvZeilen(text) {
  if (!text || !text.trim()) return []
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  let i = 0
  const push = () => {
    row.push(field.trim())
    field = ''
  }
  const endRow = () => {
    push()
    if (row.length > 1 || row[0] !== '') rows.push(row)
    row = []
  }
  while (i < text.length) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
        i++
        continue
      }
      field += c
      i++
      continue
    }
    if (c === '"') {
      if (field.trim() === '') {
        field = ''
        quoted = true
        i++
        continue
      }
      field += c
      i++
      continue
    }
    if (c === ',') {
      push()
      i++
      continue
    }
    if (c === '\r') {
      i++
      continue
    }
    if (c === '\n') {
      endRow()
      i++
      continue
    }
    field += c
    i++
  }
  if (field !== '' || row.length) endRow()
  return rows
}

/**
 * Rendert CSV-Text (RFC 4180, gequotete/kommareiche Felder) als sichere HTML-<table> (Befund V-1:
 * "Quellen-Register ansehen" zeigte bisher rohen CSV-Text). Erste Zeile ist die Kopfzeile. Jede
 * Zelle wird escaped, nie als HTML interpretiert -- kein Beleg-/Inline-Markdown noetig, CSV-Zellen
 * sind reiner Text.
 */
export function rendereCsvTabelle(text) {
  const zeilen = parseCsvZeilen(text)
  if (!zeilen.length) return '<p><em>(keine Daten)</em></p>'
  const [kopf, ...rest] = zeilen
  const thead = '<thead><tr>' + kopf.map((z) => `<th>${escapeHtml(z)}</th>`).join('') + '</tr></thead>'
  const tbody = rest.length
    ? '<tbody>' +
      rest.map((r) => '<tr>' + kopf.map((_, idx) => `<td>${escapeHtml(r[idx] ?? '')}</td>`).join('') + '</tr>').join('') +
      '</tbody>'
    : ''
  return `<table>${thead}${tbody}</table>`
}
