/**
 * Tor-Pruefer: entscheiden nach jedem Turn-Ende, ob ein menschliches Tor erreicht ist.
 *
 * Zentrale Eigenschaft: ein Pruefer ist eine REINE FUNKTION des persistierten Lauf-Zustands
 * (run.art, run.kapitel, run.freigegebeneTore) plus des Dateisystems. Kein fluechtiger Speicher.
 * Daraus folgt dreierlei, und genau das schliesst drei bestaetigte Bugs:
 *   - Nach einem Serverneustart laesst sich der Pruefer aus dem Lauf rekonstruieren (kein
 *     verlorener Closure -> TOR 4 wird nach Neustart nicht mehr uebersprungen).
 *   - Eine Ablehnung an einem Tor haelt dasselbe Tor erneut an: das Tor steht dann NICHT in
 *     freigegebeneTore, seine Bedingung ist weiter erfuellt -> es triggert wieder.
 *   - Eine Freigabe beendet das Tor dauerhaft: es ist in freigegebeneTore, triggert nie wieder.
 */
import fs from 'node:fs/promises'
import { PATHS } from './config.mjs'
import * as P from './projekt.mjs'

/**
 * Findet den Argumentationsplan eines Kapitels tolerant ueber die geparste Kapitelnummer — egal ob
 * gepaddet (kapitel-01.md) oder ungepaddet (kapitel-1.md) abgelegt. Frueher baute kapitelPruefer den
 * Dateinamen hart zweistellig gepaddet (kapitel-01.md) und verpasste damit einen ungepaddet abgelegten
 * Plan (kapitel-1.md) komplett -> TOR 3 triggerte nie, obwohl die Listenansicht (readArgumentationsplaene,
 * das dieselbe tolerante Aufloesung in projekt.mjs nutzt) den Plan anzeigte. Nutzt dieselbe Helferfunktion
 * wie die Detailansicht, damit Listen- und Tor-Erkennung nie wieder auseinanderlaufen.
 */
async function findePlanDatei(nr) {
  let dateien
  try {
    dateien = await fs.readdir(PATHS.argumentation)
  } catch {
    return null
  }
  dateien = dateien.filter((n) => n.toLowerCase().endsWith('.md'))
  return P.findeArgumentationsplanDatei(dateien, nr) ?? null
}

function frei(run, tor) {
  return Array.isArray(run.freigegebeneTore) && run.freigegebeneTore.includes(tor)
}

/** Liefert den Tor-Pruefer fuer einen Lauf — allein aus dessen (persistiertem) Zustand. */
export function torPrueferFuer(run) {
  switch (run.art) {
    case 'kapitel':
    case 'ueberarbeiten':
      return kapitelPruefer(run)
    case 'scan-quellen':
      return einTor(run, 'sichtung',
        'Der Scan hat die neuen PDFs gesichtet. Bitte pruefe die Uebersicht (Autor, Jahr, Auflage, Relevanz) und bestaetige sie oder korrigiere Fehler, bevor die Quellen weiterverwendet werden.')
    case 'pruefe-quellen':
      return einTor(run, 'sichtung',
        'Die Quellen wurden auf wissenschaftliche Eignung geprueft. Bitte bestaetige die Empfehlung, welche Quellen zitierfaehig (CITABLE) werden sollen.')
    case 'forschungsfrage':
      return einTor(run, 1,
        'Der Vorschlag fuer die Forschungsfrage liegt vor. Bitte schaerfe ihn im Gespraech oder gib ihn frei (TOR 1). Erst die Frage, dann die Struktur.')
    case 'gliederung':
      return einTor(run, 2,
        'Der Gliederungsvorschlag liegt vor (Kapitelstruktur mit Umfangsbudget). Bitte passe ihn an oder gib ihn frei (TOR 2).')
    default:
      // vorgaben, stilprofil, preview, build-final: kein menschliches Tor mitten drin.
      return async () => null
  }
}

/** Ein Lauf mit genau einem Tor: haelt an, bis dieses Tor freigegeben/bestaetigt ist. */
function einTor(run, tor, frage) {
  return async (frisch) => (frei(frisch, tor) ? null : { tor, frage })
}

/** /kapitel und /ueberarbeiten: TOR 3 (Plan) und TOR 4 (fertiges Kapitel). */
function kapitelPruefer(run) {
  const nr = Number(run.kapitel)
  // /ueberarbeiten geht direkt auf TOR 4 (das Kapitel existiert schon), /kapitel auf TOR 3 zuerst.
  const nurTor4 = run.art === 'ueberarbeiten'

  return async (frisch) => {
    // TOR 3: Argumentationsplan liegt vor, noch nicht freigegeben.
    if (!nurTor4 && !frei(frisch, 3) && (await findePlanDatei(nr))) {
      return {
        tor: 3,
        frage: `Der Argumentationsplan fuer Kapitel ${nr} liegt vor. Er legt fest, welche Aussage mit welcher Quelle belegt wird. Das ist das wichtigste Tor. Bitte pruefe den Plan und gib ihn frei oder fordere Aenderungen an.`,
      }
    }
    // TOR 4: Kapiteldatei existiert, Reviews liegen vor, keiner BLOCKED, noch nicht freigegeben.
    const tor3Erledigt = nurTor4 || frei(frisch, 3)
    if (tor3Erledigt && !frei(frisch, 4)) {
      const kapitel = await P.readKapitel()
      const dieses = kapitel.find((k) => k.nummer === nr)
      const reviews = (await P.readReviews()).filter((r) => r.kapitel === nr)
      const blocked = reviews.some((r) => r.urteil === 'BLOCKED')
      if (dieses && reviews.length && !blocked) {
        return {
          tor: 4,
          frage: `Kapitel ${nr} ist geschrieben und geprueft (${reviews.length} Pruefbericht(e), kein BLOCKED offen). Bitte lies das Kapitel und gib es frei (TOR 4) oder fordere Aenderungen an.`,
        }
      }
      // Der Schritt zwischen TOR 3 und TOR 4 ist NICHT fertig: Kapiteldatei fehlt, es liegt noch
      // kein Pruefbericht vor, oder eine Pruefung meldet BLOCKED. Frueher lieferte der Pruefer hier
      // null -> der Motor wertete das als FERTIG und praesentierte TOR 4 nie (Verletzung Grundgesetz 4).
      // Stattdessen signalisieren wir "Schritt noch offen": Der Motor setzt den Lauf begrenzt fort,
      // damit der Agent das Kapitel wirklich fertig schreibt und pruefen laesst (bei BLOCKED die
      // Beanstandungen ausraeumt) — niemals still als Erfolg beenden.
      return { fortsetzen: true, prompt: kapitelFortsetzung(nr, { dieses: !!dieses, reviews: reviews.length, blocked }) }
    }
    return null
  }
}

/** Konkreter Anstoss fuer den Motor, den TOR-3→TOR-4-Schritt eines Kapitels wirklich abzuschliessen. */
function kapitelFortsetzung(nr, { dieses, reviews, blocked }) {
  let was
  if (!dieses) was = `die Kapiteldatei fuer Kapitel ${nr} liegt noch nicht in projekt/chapters/`
  else if (blocked) was = `mindestens ein Pruefbericht zu Kapitel ${nr} meldet BLOCKED`
  else if (!reviews) was = `zu Kapitel ${nr} liegt noch kein Pruefbericht in projekt/reviews/`
  else was = `Kapitel ${nr} ist noch nicht vollstaendig geschrieben und geprueft`
  return (
    `Der Argumentationsplan (TOR 3) fuer Kapitel ${nr} ist freigegeben, aber der Schritt ist noch ` +
    `nicht abgeschlossen: ${was}. Bitte bringe GENAU diesen Schritt zu Ende — schreibe das Kapitel ` +
    `fertig, lass die Pruefungen laufen und raeume BLOCKED-Beanstandungen aus, bis das Kapitel ` +
    `TOR-4-reif ist. Beginne KEINE neue Phase und KEIN neues Kapitel und beende danach deinen Zug.`
  )
}
