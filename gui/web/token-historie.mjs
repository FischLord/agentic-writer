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
  // Modellname -> Summe. Ein Eintrag ohne `modelle` (alle Laeufe vor dieser Erweiterung) traegt wie
  // bisher nur zur Gesamtsumme oben bei, aber zu keiner Modellzeile hier.
  const modelle = new Map()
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
    for (const [modell, werte] of Object.entries(e.modelle || {})) {
      const bisher = modelle.get(modell) || { inputTokens: 0, outputTokens: 0, kostenUsd: 0 }
      bisher.inputTokens += werte.inputTokens || 0
      bisher.outputTokens += werte.outputTokens || 0
      bisher.kostenUsd += werte.kostenUsd || 0
      modelle.set(modell, bisher)
    }
  }
  const anzahlLaeufe = (eintraege || []).length
  // Absteigend nach Kosten -- das ist die Frage, die man an so eine Aufschluesselung stellt: welches
  // Modell hat am meisten gekostet.
  const proModell = [...modelle.entries()]
    .map(([modell, werte]) => ({ modell, ...werte }))
    .sort((a, b) => b.kostenUsd - a.kostenUsd)
  return {
    anzahlLaeufe,
    gesamtTokens,
    gesamtKosten,
    heuteTokens,
    heuteKosten,
    proTagTokens: tage.size ? gesamtTokens / tage.size : 0,
    proLaufTokens: anzahlLaeufe ? gesamtTokens / anzahlLaeufe : 0,
    proModell,
  }
}
