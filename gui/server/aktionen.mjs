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

/**
 * Baut Titel und Slash-Command fuer einen Kapitel-Lauf — rein, damit ohne Motor/Dateisystem testbar.
 *
 * Optionales Unterkapitel (z. B. "2.1"): schreibt nur diesen Abschnitt in die bestehende Kapiteldatei
 * (Unterkapitel-Modus in /kapitel). Nur Zeichen einer Gliederungsnummer (Ziffern und Punkte) werden
 * zugelassen — der Wert landet direkt im Slash-Command-Prompt, also darf kein Leerzeichen und kein
 * Anfuehrungszeichen aus einem Unterkapitel-TITEL durchrutschen. Ist nach dem Saeubern nichts uebrig
 * (kein/ungueltiges Unterkapitel), laeuft das ganze Kapitel — der sichere Rueckfall.
 */
export function kapitelBefehl(nummer, unterkapitel) {
  const roh = String(unterkapitel || '').trim()
  const unter = /^\d+(?:\.\d+)*$/.test(roh) ? roh : ''
  return {
    unter,
    titel: unter ? `Kapitel ${nummer} · ${unter}` : `Kapitel ${nummer}`,
    prompt: unter ? `/kapitel ${nummer} ${unter}` : `/kapitel ${nummer}`,
  }
}

export async function starteKapitel(nummer, unterkapitel) {
  const { titel, prompt } = kapitelBefehl(nummer, unterkapitel)
  const run = await runs.erstelleRun({ art: 'kapitel', titel, kapitel: Number(nummer) })
  return starte(run, prompt)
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
    'Gliederung/vorgaben.md, falls schon vorhanden). Trage sein Ergebnis in ' +
    'projekt/research/suchauftraege.md ein: hoechstens 6-8 priorisierte, gebuendelte Suchauftrags-' +
    'Zeilen (Suchstrings, passende Datenbanken/Plattformen wie Google Scholar oder Fachdatenbanken, ' +
    'Ein-/Ausschlusskriterien) im vorgesehenen Tabellenformat -- keine Zeile pro Unterfrage, sondern ' +
    'verwandte Aspekte gebuendelt, damit der Mensch die Liste auf einen Blick ueberblicken kann. ' +
    'Zusaetzlich einen kurzen Abschnitt "## Empfohlener Quellenumfang" mit einer geschaetzten ' +
    'Gesamtzahl (Spanne) an Quellen fuer die ganze Arbeit, aus dem Umfangsbudget begruendet. Schreibe ' +
    'nur diese Datei, sonst nichts. Das ist kein Tor -- keine Freigabe noetig, nur eine ' +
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

/**
 * Beantwortet eine einzelne offene Rueckfrage aus vorgaben.md (s. findeOffenePunkte in projekt.mjs).
 * vorgaben hat kein Tor und keinen Chat-Ausweg fuer beendete Laeufe -- ohne diese Aktion gab es keinen
 * Weg, eine "OFFEN"-Markierung aus dem Cockpit heraus tatsaechlich zu klaeren (Nutzer-Befund: "sehr
 * viele Entscheidung-noetig-Fenster, keine Ahnung wo ich was entscheiden kann").
 */
export async function starteVorgabenKlaerung(frage, antwort) {
  const run = await runs.erstelleRun({ art: 'vorgaben', titel: 'Vorgaben-Frage klären' })
  const prompt =
    `Der Mensch beantwortet eine offene Rueckfrage aus vorgaben.md.\n\n` +
    `Offene Frage/Zeile: ${frage}\n\nAntwort des Menschen: ${antwort}\n\n` +
    `Aktualisiere NUR die davon betroffene(n) Zeile(n)/den betroffenen Abschnitt in vorgaben.md ` +
    `entsprechend dieser Antwort (ersetze die OFFEN-Markierung durch die getroffene Entscheidung). ` +
    `Lass alles andere in der Datei unveraendert. Schreibe nur vorgaben.md, sonst nichts.`
  return starte(run, prompt)
}
export const starteStilprofil = einfacherLauf('stilprofil', 'Stilprofil erstellen', '/stilprofil')
export const startePreview = einfacherLauf('preview', 'Vorschau-Dokument erzeugen', '/preview')
export const starteBuildFinal = einfacherLauf('build-final', 'Endfassung bauen', '/build-final')
