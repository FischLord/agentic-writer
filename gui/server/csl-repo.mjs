/**
 * Durchsuchbare Liste lokaler CSL-Stile (github.com/citation-style-language/styles, ueblicherweise
 * als Geschwisterordner neben diesem Repo geklont, s. CSL_STYLES_REPO in config.mjs). Rein optional
 * -- ist der Ordner nicht vorhanden, liefert dies eine leere Liste statt eines Fehlers (Portabilitaet,
 * CLAUDE.md Grundgesetz 7: nicht jede Installation hat diesen Klon; der manuelle CSL-Upload bleibt
 * in jedem Fall nutzbar).
 *
 * "Baut auf F8 auf, nur Stufe 1" (STATUS.md): F8 zeigt die aus vorgaben.md gelesene Empfehlung als
 * Hinweistext, hier kann der Mensch den passenden Stil direkt suchen und uebernehmen lassen, statt
 * ihn von Hand herunterzuladen/hochzuladen.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { CSL_STYLES_REPO } from './config.mjs'

let cache = null // { dateiname, titel }[] oder null (noch nicht geladen)

async function ladeIndex() {
  if (cache) return cache
  let dateien
  try {
    dateien = (await fs.readdir(CSL_STYLES_REPO)).filter((d) => d.toLowerCase().endsWith('.csl'))
  } catch {
    cache = [] // Ordner fehlt/nicht lesbar -- kein Fehler, nur ein leerer Index.
    return cache
  }
  const eintraege = []
  for (const dateiname of dateien) {
    try {
      const xml = await fs.readFile(path.join(CSL_STYLES_REPO, dateiname), 'utf8')
      const m = /<title>([^<]*)<\/title>/i.exec(xml)
      eintraege.push({ dateiname, titel: (m ? m[1] : dateiname).trim() })
    } catch {
      // eine einzelne kaputte/unlesbare Datei ueberspringt den Index nicht komplett
    }
  }
  eintraege.sort((a, b) => a.titel.localeCompare(b.titel, 'de'))
  cache = eintraege
  return cache
}

/** Nur fuer Tests: den Index neu einlesen statt den Cache eines vorigen Aufrufs zu nutzen. */
export function _cacheLeeren() {
  cache = null
}

export async function sucheCslStile(suchtext) {
  const alle = await ladeIndex()
  const q = (suchtext || '').trim().toLowerCase()
  if (!q) return alle.slice(0, 50)
  return alle.filter((e) => e.titel.toLowerCase().includes(q) || e.dateiname.toLowerCase().includes(q)).slice(0, 50)
}

/**
 * Kopiert einen Stil aus dem lokalen Klon an `zielAbs` (projekt/build/stil.csl). `dateiname` wird
 * NIE direkt in einen Pfad eingesetzt -- er muss exakt einem bereits vom Index (per readdir) real
 * gefundenen Dateinamen entsprechen, sonst wird abgelehnt. So ist ein Pfad-Ausbruch ausgeschlossen,
 * obwohl dateiname aus einer Nutzer-Anfrage stammt.
 */
export async function uebernehmeCslStil(dateiname, zielAbs) {
  const alle = await ladeIndex()
  const eintrag = alle.find((e) => e.dateiname === dateiname)
  if (!eintrag) throw new Error(`Unbekannter CSL-Stil: ${dateiname}`)
  await fs.mkdir(path.dirname(zielAbs), { recursive: true })
  await fs.copyFile(path.join(CSL_STYLES_REPO, eintrag.dateiname), zielAbs)
}
