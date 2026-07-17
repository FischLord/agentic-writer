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
import path from 'node:path'
import fs from 'node:fs/promises'
import { PATHS } from './config.mjs'
import * as P from './projekt.mjs'

async function exists(p) {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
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
  const planDatei = path.join(PATHS.argumentation, `kapitel-${String(nr).padStart(2, '0')}.md`)
  // /ueberarbeiten geht direkt auf TOR 4 (das Kapitel existiert schon), /kapitel auf TOR 3 zuerst.
  const nurTor4 = run.art === 'ueberarbeiten'

  return async (frisch) => {
    // TOR 3: Argumentationsplan liegt vor, noch nicht freigegeben.
    if (!nurTor4 && !frei(frisch, 3) && (await exists(planDatei))) {
      return {
        tor: 3,
        frage: `Der Argumentationsplan fuer Kapitel ${nr} liegt vor. Er legt fest, welche Aussage mit welcher Quelle belegt wird — das wichtigste Tor. Bitte pruefe den Plan und gib ihn frei oder fordere Aenderungen an.`,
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
    }
    return null
  }
}
