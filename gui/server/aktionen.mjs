/**
 * Die Aktionen hinter den Knoepfen des Cockpits. Jede Aktion legt einen Lauf an, formuliert den
 * Prompt (haeufig ein Slash-Command wie "/kapitel 3") und startet den Motor mit dem passenden
 * Tor-Pruefer.
 *
 * Die Tor-Pruefer selbst leben in tor-pruefer.mjs — als reine Funktionen des (persistierten)
 * Lauf-Zustands. So sind sie nach einem Serverneustart rekonstruierbar und reagieren korrekt auf
 * Ablehnung (siehe Kommentar dort). "Tor = Fakt": nicht der Text des Modells zaehlt, sondern der
 * beobachtbare Zustand am Dateisystem.
 */
import { engine } from './engine.mjs'
import * as runs from './runs.mjs'
import { torPrueferFuer } from './tor-pruefer.mjs'

/** Ein Lauf: anlegen, mit seinem (aus dem Zustand abgeleiteten) Tor-Pruefer starten. */
async function starte(run, prompt) {
  await engine.starte(run, prompt, torPrueferFuer(run))
  return run
}

// ---------------------------------------------------------------- Kapitel

export async function starteKapitel(nummer) {
  const run = await runs.erstelleRun({ art: 'kapitel', titel: `Kapitel ${nummer}`, kapitel: Number(nummer) })
  return starte(run, `/kapitel ${nummer}`)
}

export async function starteUeberarbeiten(nummer, wunsch) {
  const run = await runs.erstelleRun({
    art: 'ueberarbeiten',
    titel: `Kapitel ${nummer} ueberarbeiten`,
    kapitel: Number(nummer),
  })
  return starte(run, `/ueberarbeiten ${nummer} "${(wunsch || '').replace(/"/g, "'")}"`)
}

// ---------------------------------------------------------------- Forschungsfrage & Gliederung

export async function starteForschungsfrage(thema) {
  const run = await runs.erstelleRun({ art: 'forschungsfrage', titel: 'Forschungsfrage (TOR 1)' })
  const prompt = `Starte den forschungsfrage-Subagenten. Thema des Menschen: ${thema}\n\nGib seinen Vorschlag (Forschungsfrage, Unterfragen, Abgrenzung) wieder und lege ihn dem Menschen zur Freigabe (TOR 1) vor. Schreibe noch nichts fest.`
  return starte(run, prompt)
}

export async function starteGliederung() {
  const run = await runs.erstelleRun({ art: 'gliederung', titel: 'Gliederung (TOR 2)' })
  const prompt =
    'Starte den gliederung-Subagenten auf Basis der freigegebenen Forschungsfrage. Gib seine Kapitelstruktur mit Umfangsbudget wieder und lege sie dem Menschen zur Freigabe (TOR 2) vor. Schreibe noch nichts fest.'
  return starte(run, prompt)
}

// ---------------------------------------------------------------- Quellen

export async function starteRechercheplan() {
  const run = await runs.erstelleRun({ art: 'rechercheplan', titel: 'Sucheaufträge erstellen' })
  const prompt =
    'Starte den rechercheplaner-Subagenten auf Basis der freigegebenen Forschungsfrage (und der ' +
    'Gliederung, falls schon vorhanden). Trage sein Ergebnis (neue oder aktualisierte Sucheinträge: ' +
    'Suchstrings, passende Datenbanken/Plattformen wie Google Scholar oder Fachdatenbanken, ' +
    'Ein-/Ausschlusskriterien) im vorgesehenen Tabellenformat in projekt/research/suchauftraege.md ' +
    'ein. Schreibe nur diese Datei, sonst nichts. Das ist kein Tor -- keine Freigabe noetig, nur eine ' +
    'Arbeitsgrundlage fuer die manuelle Suche des Menschen.'
  return starte(run, prompt)
}

export async function starteScanQuellen() {
  const run = await runs.erstelleRun({ art: 'scan-quellen', titel: 'Quellen sichten' })
  return starte(run, '/scan-quellen')
}

export async function startePruefeQuellen() {
  const run = await runs.erstelleRun({ art: 'pruefe-quellen', titel: 'Quellen auf Zitierfaehigkeit pruefen' })
  return starte(run, '/pruefe-quellen')
}

// ---------------------------------------------------------------- Setup, Vorschau, Endfassung

/** Skills ohne menschliches Tor mitten drin — sie melden nur ihr Ergebnis (torPruefer liefert null). */
function einfacherLauf(art, titel, prompt) {
  return async () => {
    const run = await runs.erstelleRun({ art, titel })
    return starte(run, prompt)
  }
}

export const starteVorgaben = einfacherLauf('vorgaben', 'Hochschul-Vorgaben einlesen', '/vorgaben')
export const starteStilprofil = einfacherLauf('stilprofil', 'Stilprofil erstellen', '/stilprofil')
export const startePreview = einfacherLauf('preview', 'Vorschau-Dokument erzeugen', '/preview')
export const starteBuildFinal = einfacherLauf('build-final', 'Endfassung bauen', '/build-final')
