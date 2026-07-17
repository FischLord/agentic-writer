/**
 * Die Aktionen hinter den Knoepfen des Cockpits. Jede Aktion:
 *   1. legt einen Lauf in der Registratur an,
 *   2. formuliert den Prompt (haeufig ein Slash-Command wie "/kapitel 3"),
 *   3. definiert den Tor-Pruefer: eine Funktion, die nach jedem Turn-Ende am DATEISYSTEM nachsieht,
 *      ob ein menschliches Tor erreicht ist.
 *
 * Warum Tor-Pruefer am Dateisystem und nicht am Text des Modells? Weil "Tor = Fakt" heisst: nicht
 * das gesagte Wort zaehlt, sondern der beobachtbare Zustand. Ein Argumentationsplan ist an TOR 3
 * angekommen, wenn die Plandatei existiert und der Lauf auf Freigabe wartet — unabhaengig davon,
 * wie das Modell seinen Turn formuliert hat.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { engine } from './engine.mjs'
import * as runs from './runs.mjs'
import * as P from './projekt.mjs'
import { PATHS } from './config.mjs'

async function exists(p) {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

/** Merker, welche Tore ein Lauf schon passiert hat — der Pruefer soll nicht am selben Tor kleben. */
const passiert = new Map() // runId -> Set<tor>

function schonPassiert(runId, tor) {
  const s = passiert.get(runId)
  return s ? s.has(tor) : false
}
function markiere(runId, tor) {
  if (!passiert.has(runId)) passiert.set(runId, new Set())
  passiert.get(runId).add(tor)
}

// ---------------------------------------------------------------- Kapitel

/**
 * /kapitel <n> — der Kern-Workflow. Zwei menschliche Tore:
 *   TOR 3: der Argumentationsplan liegt vor (planning/argumentation/kapitel-NN.md) und wurde noch
 *          nicht freigegeben.
 *   TOR 4: das Kapitel ist geschrieben und geprueft (chapters/NN-*.md existiert, Reviews liegen vor,
 *          keiner mehr BLOCKED) und wurde noch nicht freigegeben.
 */
export async function starteKapitel(nummer) {
  const run = await runs.erstelleRun({
    art: 'kapitel',
    titel: `Kapitel ${nummer}`,
    kapitel: Number(nummer),
  })

  const planDatei = path.join(PATHS.argumentation, `kapitel-${String(nummer).padStart(2, '0')}.md`)

  const torPruefer = async () => {
    const nr = Number(nummer)

    // TOR 3: Plan existiert, noch nicht passiert.
    if (!schonPassiert(run.id, 3) && (await exists(planDatei))) {
      markiere(run.id, 3)
      return {
        tor: 3,
        frage: `Der Argumentationsplan fuer Kapitel ${nr} liegt vor. Er legt fest, welche Aussage mit welcher Quelle belegt wird — das wichtigste Tor. Bitte pruefe den Plan und gib ihn frei oder fordere Aenderungen an.`,
      }
    }

    // TOR 4: Kapiteldatei existiert, Reviews liegen vor, keiner BLOCKED.
    if (schonPassiert(run.id, 3) && !schonPassiert(run.id, 4)) {
      const kapitel = await P.readKapitel()
      const dieses = kapitel.find((k) => k.nummer === nr)
      const reviews = (await P.readReviews()).filter((r) => r.kapitel === nr)
      const blocked = reviews.some((r) => r.urteil === 'BLOCKED')
      if (dieses && reviews.length && !blocked) {
        markiere(run.id, 4)
        return {
          tor: 4,
          frage: `Kapitel ${nr} ist geschrieben und geprueft (${reviews.length} Pruefbericht(e), kein BLOCKED offen). Bitte lies das Kapitel und gib es frei (TOR 4) oder fordere Aenderungen an.`,
        }
      }
    }
    return null
  }

  const prompt = `/kapitel ${nummer}`
  await engine.starte(run, prompt, torPruefer)
  return run
}

// ---------------------------------------------------------------- Setup & Recherche

/** Skills ohne menschliches Tor mitten drin — sie melden nur ihr Ergebnis. */
function einfacherLauf(art, titel, prompt) {
  return async () => {
    const run = await runs.erstelleRun({ art, titel })
    await engine.starte(run, prompt, async () => null)
    return run
  }
}

export const starteVorgaben = einfacherLauf(
  'vorgaben',
  'Hochschul-Vorgaben einlesen',
  '/vorgaben',
)
export const starteStilprofil = einfacherLauf(
  'stilprofil',
  'Stilprofil erstellen',
  '/stilprofil',
)
export const startePreview = einfacherLauf('preview', 'Vorschau-Dokument erzeugen', '/preview')

/**
 * /scan-quellen und /pruefe-quellen haben laut Skills einen menschlichen Sichtungs-Halt. Wir
 * behandeln das wie ein Tor: Sobald der Turn endet und der Skill um Bestaetigung bittet, wartet
 * der Lauf. Der Halt ist hier nicht an einer Datei erkennbar, sondern am Turn-Ende selbst — der
 * Skill stoppt und fragt. Darum: erstes Turn-Ende = Sichtungs-Halt.
 */
function laufMitSichtung(art, titel, prompt, frage) {
  return async () => {
    const run = await runs.erstelleRun({ art, titel })
    let gefragt = false
    const torPruefer = async () => {
      if (gefragt) return null
      gefragt = true
      return { tor: 'sichtung', frage }
    }
    await engine.starte(run, prompt, torPruefer)
    return run
  }
}

export const starteScanQuellen = laufMitSichtung(
  'scan-quellen',
  'Quellen sichten',
  '/scan-quellen',
  'Der Scan hat die neuen PDFs gesichtet. Bitte pruefe die Uebersicht (Autor, Jahr, Auflage, Relevanz) und bestaetige sie oder korrigiere Fehler, bevor die Quellen weiterverwendet werden.',
)

export const startePruefeQuellen = laufMitSichtung(
  'pruefe-quellen',
  'Quellen auf Zitierfaehigkeit pruefen',
  '/pruefe-quellen',
  'Die Quellen wurden auf wissenschaftliche Eignung geprueft. Bitte bestaetige die Empfehlung, welche Quellen zitierfaehig (CITABLE) werden sollen.',
)

// ---------------------------------------------------------------- Forschungsfrage & Gliederung

/**
 * Forschungsfrage (TOR 1) und Gliederung (TOR 2) sind Dialoge, keine fertigen Skills: Der Mensch
 * nennt sein Thema, der Agent schlaegt vor, es wird geschaerft. Diese Aktion startet den Dialog;
 * das Tor erkennt der Motor daran, dass der Agent seinen Vorschlag gemacht hat und der Turn endet.
 */
export async function starteForschungsfrage(thema) {
  const run = await runs.erstelleRun({ art: 'forschungsfrage', titel: 'Forschungsfrage (TOR 1)' })
  let gefragt = false
  const torPruefer = async () => {
    if (gefragt) return null
    gefragt = true
    return {
      tor: 1,
      frage:
        'Der Vorschlag fuer die Forschungsfrage liegt vor. Bitte schaerfe ihn im Gespraech oder gib ihn frei (TOR 1). Erst die Frage, dann die Struktur.',
    }
  }
  const prompt = `Starte den forschungsfrage-Subagenten. Thema des Menschen: ${thema}\n\nGib seinen Vorschlag (Forschungsfrage, Unterfragen, Abgrenzung) wieder und lege ihn dem Menschen zur Freigabe (TOR 1) vor. Schreibe noch nichts fest.`
  await engine.starte(run, prompt, torPruefer)
  return run
}

export async function starteGliederung() {
  const run = await runs.erstelleRun({ art: 'gliederung', titel: 'Gliederung (TOR 2)' })
  let gefragt = false
  const torPruefer = async () => {
    if (gefragt) return null
    gefragt = true
    return {
      tor: 2,
      frage:
        'Der Gliederungsvorschlag liegt vor (Kapitelstruktur mit Umfangsbudget). Bitte passe ihn an oder gib ihn frei (TOR 2).',
    }
  }
  const prompt =
    'Starte den gliederung-Subagenten auf Basis der freigegebenen Forschungsfrage. Gib seine Kapitelstruktur mit Umfangsbudget wieder und lege sie dem Menschen zur Freigabe (TOR 2) vor. Schreibe noch nichts fest.'
  await engine.starte(run, prompt, torPruefer)
  return run
}

// ---------------------------------------------------------------- build-final

/**
 * /build-final hat ein hartes Workflow-Gate (validate-citations.py). Kein menschliches Tor, aber
 * der Lauf kann mit einer Fehlerliste enden — das rendert das Cockpit aus dem Text/Ergebnis.
 */
export const starteBuildFinal = einfacherLauf(
  'build-final',
  'Endfassung bauen',
  '/build-final',
)

// ---------------------------------------------------------------- Ueberarbeiten

export async function starteUeberarbeiten(nummer, wunsch) {
  const run = await runs.erstelleRun({
    art: 'ueberarbeiten',
    titel: `Kapitel ${nummer} ueberarbeiten`,
    kapitel: Number(nummer),
  })
  // Nach dem Ueberarbeiten wird TOR 4 der geaenderten Stelle zurueckgestuft -> erneut freigeben.
  let gefragt = false
  const torPruefer = async () => {
    if (gefragt) return null
    gefragt = true
    return {
      tor: 4,
      frage: `Kapitel ${nummer} wurde ueberarbeitet und die betroffenen Belege neu geprueft. Bitte lies die Aenderung und gib sie erneut frei (TOR 4).`,
    }
  }
  const prompt = `/ueberarbeiten ${nummer} "${(wunsch || '').replace(/"/g, "'")}"`
  await engine.starte(run, prompt, torPruefer)
  return run
}

export function vergessLauf(runId) {
  passiert.delete(runId)
}
