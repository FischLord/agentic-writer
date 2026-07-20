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

/** Inline-Markdown (Fett/Kursiv) auf bereits escaptem Text. */
export function inline(s) {
  return s
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
    .replace(/_([^_]+)_/g, '<em>$1</em>')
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

  // 1. Claim-Anker -> Beleg-Marken (oder entfernen)
  let t = text.replace(/<!--\s*claim:\s*([^>]*?)\s*-->/g, (_, ids) => {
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
          ? `${c.claim || ''}\nBeleg: ${wer}${seite} — Status ${status}`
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
    const titel = q ? `${q.titel || ''} — Status ${status || 'unbekannt'}` : `Quelle ${key} nicht im Register`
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
  for (const zeile of zeilen) {
    const roh = zeile.trim()
    if (!roh) {
      schliesseListe()
      continue
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(roh)
    if (h) {
      schliesseListe()
      const stufe = h[1].length + 1 // # -> h2 (Dialogtitel bleibt h3)
      html.push(`<h${stufe}>${inline(h[2])}</h${stufe}>`)
      continue
    }
    if (/^[-*]\s+/.test(roh)) {
      if (!inListe) {
        html.push('<ul>')
        inListe = true
      }
      html.push(`<li>${inline(roh.replace(/^[-*]\s+/, ''))}</li>`)
      continue
    }
    if (/^&gt;\s?/.test(roh)) {
      schliesseListe()
      html.push(`<blockquote>${inline(roh.replace(/^&gt;\s?/, ''))}</blockquote>`)
      continue
    }
    schliesseListe()
    html.push(`<p>${inline(roh)}</p>`)
  }
  schliesseListe()

  // 5. Platzhalter durch sichere Beleg-Schnipsel ersetzen (exakt symmetrisch zu platz() oben)
  return html.join('\n').replace(/\0(\d+)\0/g, (_, i) => marken[Number(i)] || '')
}
