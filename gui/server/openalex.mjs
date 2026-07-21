/**
 * Optionale Quellen-Vorschlaege ueber die OpenAlex-API (https://api.openalex.org). Recherchiert
 * (Hintergrund-Agent, 2026-07-20): kostenlos, kein API-Key noetig, direkte Open-Access-PDF-Links,
 * gute Abdeckung deutschsprachiger Geistes-/Sozialwissenschaft -- besser fuer dieses Projektprofil
 * als Semantic Scholar (Key-Sperre seit 09/2024, englischlastig) oder CrossRef (keine Abstracts).
 *
 * REINE VORSCHLAGSSCHICHT -- CLAUDE.md Grundgesetz 3 ("Der Mensch ist die Retrieval-Schicht")
 * bleibt unangetastet: dieses Modul sucht und zeigt Kandidaten (Titel/Autor/Jahr/Abstract/Link), es
 * laedt NIE eine PDF herunter, schreibt NIE nach projekt/sources/ und setzt NIE einen Register-
 * Status. Beschaffung und Ablage bleiben vollstaendig manuelle Nutzeraktionen (s. UI-Hinweistext).
 */
const BASIS = 'https://api.openalex.org/works'

/** Rekonstruiert den Abstract aus OpenAlex' invertiertem Index ({wort: [positionen]}). */
function rekonstruiereAbstract(index) {
  if (!index || typeof index !== 'object') return null
  const woerter = []
  for (const [wort, positionen] of Object.entries(index)) {
    if (!Array.isArray(positionen)) continue
    for (const p of positionen) woerter[p] = wort
  }
  const text = woerter.filter(Boolean).join(' ').trim()
  return text || null
}

/**
 * Sucht Werke zu einem Suchstring. Best effort: Netzwerkfehler, Timeouts, ein nicht-2xx-Status oder
 * unparsebares JSON liefern eine leere Liste statt eines Fehlers -- eine nicht erreichbare externe
 * API darf die GUI nie stoeren, das ist nur eine optionale Zusatzfunktion.
 */
export async function sucheQuellenVorschlaege(suchtext) {
  const q = (suchtext || '').trim()
  if (!q) return []
  const url = new URL(BASIS)
  url.searchParams.set('search', q)
  url.searchParams.set('per_page', '10')
  // Optionaler "polite pool" (grosszuegigere Rate-Limits) -- rein optional, per ENV, keine Pflicht.
  if (process.env.OPENALEX_MAILTO) url.searchParams.set('mailto', process.env.OPENALEX_MAILTO)

  let res
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(8000) })
  } catch {
    return []
  }
  if (!res.ok) return []

  let daten
  try {
    daten = await res.json()
  } catch {
    return []
  }

  const treffer = Array.isArray(daten?.results) ? daten.results : []
  return treffer.map((w) => ({
    titel: w.title || w.display_name || '(ohne Titel)',
    autoren: (Array.isArray(w.authorships) ? w.authorships : [])
      .map((a) => a?.author?.display_name)
      .filter(Boolean)
      .slice(0, 5),
    jahr: w.publication_year || null,
    abstract: rekonstruiereAbstract(w.abstract_inverted_index),
    doi: w.doi || null,
    oaPdfUrl: w.open_access?.oa_url || w.best_oa_location?.pdf_url || null,
    landingUrl: typeof w.id === 'string' ? w.id : null, // OpenAlex-Werk-URL, immer vorhanden
  }))
}
