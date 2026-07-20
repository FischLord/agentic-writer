/**
 * Reine Aggregation der Token-/Kosten-Historie -- ohne DOM, damit testbar (analog render-markdown.mjs).
 * `heute` wird vom Aufrufer uebergeben (nicht selbst per `new Date()` bestimmt), damit die Funktion
 * vollstaendig deterministisch bleibt.
 */
export function aggregiereHistorie(eintraege, heute) {
  let gesamtTokens = 0
  let gesamtKosten = 0
  let heuteTokens = 0
  let heuteKosten = 0
  const tage = new Set()
  for (const e of eintraege || []) {
    const t = (e.inputTokens || 0) + (e.outputTokens || 0)
    gesamtTokens += t
    gesamtKosten += e.kostenUsd || 0
    const tag = (e.datum || '').slice(0, 10)
    if (tag) tage.add(tag)
    if (tag === heute) {
      heuteTokens += t
      heuteKosten += e.kostenUsd || 0
    }
  }
  const anzahlLaeufe = (eintraege || []).length
  return {
    anzahlLaeufe,
    gesamtTokens,
    gesamtKosten,
    heuteTokens,
    heuteKosten,
    proTagTokens: tage.size ? gesamtTokens / tage.size : 0,
    proLaufTokens: anzahlLaeufe ? gesamtTokens / anzahlLaeufe : 0,
  }
}
