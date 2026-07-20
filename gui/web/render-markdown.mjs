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

/** Inline-Markdown (Fett/Kursiv) auf bereits escaptem Text. */
export function inline(s) {
  return s
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/_([^_]+)_/g, '<em>$1</em>')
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

  // 4. Block-Markdown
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

  // 5. Platzhalter durch sichere Beleg-Schnipsel ersetzen (exakt symmetrisch zu platz() oben)
  return html.join('\n').replace(/\0(\d+)\0/g, (_, i) => marken[Number(i)] || '')
}
