/**
 * Liest den Zustand der Arbeit aus dem Dateisystem.
 *
 * Leitgedanke: status.md ist fuer ein Sprachmodell geschrieben, nicht fuer ein Programm — Phase
 * als Kommentar hinter einem Backtick, Tore als Checkboxen, "Naechster Schritt" als Fliesstext.
 * Und sie wird am ENDE eines Laufs aktualisiert: bricht ein Lauf ab, behauptet sie etwas Falsches.
 * Ein Cockpit, das sie blind rendert, zeigt die Luege gross und schoen an.
 *
 * Darum zwei Ebenen:
 *   1. NACHGESEHEN — alles, was am Dateisystem pruefbar ist (PDFs, Registerzeilen, Kapiteldateien,
 *      Belege), wird gezaehlt statt geglaubt. Das ist die operative Wahrheit der Oberflaeche.
 *   2. GEGLAUBT — nur was nirgends sonst steht (Phase, "Naechster Schritt", Freigabedaten) kommt
 *      aus status.md. Scheitert das Parsen, liefern wir null und die Oberflaeche sagt "unklar" —
 *      niemals einen geratenen Wert.
 * Weichen beide voneinander ab, ist das ein Befund fuer den Menschen, kein Grund zum Ausgleichen.
 */
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'
import { PATHS, PROJEKT, REPO, istUnterhalb } from './config.mjs'

// ---------------------------------------------------------------- kleine Helfer

async function readText(file) {
  try {
    return await fs.readFile(file, 'utf8')
  } catch {
    return null
  }
}

async function listDir(dir, { ext = null, skipDotfiles = true } = {}) {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    return entries
      .filter((e) => e.isFile())
      .map((e) => e.name)
      .filter((n) => !(skipDotfiles && n.startsWith('.')))
      .filter((n) => !ext || ext.includes(path.extname(n).toLowerCase()))
      .sort((a, b) => a.localeCompare(b, 'de'))
  } catch {
    return []
  }
}

async function statOf(file) {
  try {
    const s = await fs.stat(file)
    return { groesse: s.size, geaendert: s.mtime.toISOString() }
  } catch {
    return null
  }
}

export function exists(file) {
  return fsSync.existsSync(file)
}

/** Projektrelativer POSIX-Pfad — das, was der Mensch in Meldungen lesen soll. */
export function rel(file) {
  return path.relative(REPO, file).split(path.sep).join('/')
}

// ---------------------------------------------------------------- CSV

/**
 * Minimaler, aber korrekter CSV-Leser: versteht Anfuehrungszeichen, verdoppelte Anfuehrungszeichen
 * und Zeilenumbrueche im Feld. Die Register sind von Hand und von Agents editierbar — ein
 * naives split(',') zerlegt den ersten Titel mit Komma falsch und meldet dann stumm Unsinn.
 */
export function parseCsv(text) {
  if (!text || !text.trim()) return { header: [], rows: [] }
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  let i = 0
  const push = () => {
    row.push(field)
    field = ''
  }
  const endRow = () => {
    push()
    if (row.length > 1 || row[0] !== '') rows.push(row)
    row = []
  }
  while (i < text.length) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
        i++
        continue
      }
      field += c
      i++
      continue
    }
    if (c === '"') {
      // Streng interpretieren: Ein Feld gilt nur als quoted, wenn das Anfuehrungszeichen das erste
      // Nicht-Whitespace-Zeichen des Feldes ist. Ein verirrtes " MITTEN in einem sonst unquotierten
      // Feld wird literal behandelt — sonst schluckt es (bis zum naechsten ") den ganzen Rest der
      // Datei und nachfolgende Registerzeilen (auch CITABLE-Quellen) verschwinden STILL.
      if (field.trim() === '') {
        field = '' // fuehrende Whitespaces vor dem Quote verwerfen
        quoted = true
        i++
        continue
      }
      field += c
      i++
      continue
    }
    if (c === ',') {
      push()
      i++
      continue
    }
    if (c === '\r') {
      i++
      continue
    }
    if (c === '\n') {
      endRow()
      i++
      continue
    }
    field += c
    i++
  }
  if (field !== '' || row.length) endRow()
  if (!rows.length) return { header: [], rows: [] }
  const header = rows[0].map((h) => h.trim())
  const objects = rows.slice(1).map((r) => {
    const o = {}
    header.forEach((h, idx) => {
      o[h] = (r[idx] ?? '').trim()
    })
    return o
  })
  return { header, rows: objects }
}

// ---------------------------------------------------------------- status.md

const PHASEN = ['SETUP', 'FRAGE', 'GLIEDERUNG', 'RECHERCHE', 'KAPITEL', 'ABSCHLUSS']

function abschnitt(md, ueberschrift) {
  // Ueberschrift escapen: Zeichen wie ( ) / → in Ueberschriften (z.B. "(→ Durchgang 2)") wuerden
  // sonst als Regex-Metazeichen interpretiert und die Sektion nicht gefunden.
  const escaped = ueberschrift.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^##\\s+${escaped}\\s*$`, 'im')
  const m = re.exec(md)
  if (!m) return null
  const rest = md.slice(m.index + m[0].length)
  const next = /^##\s+/m.exec(rest)
  return (next ? rest.slice(0, next.index) : rest).trim()
}

function checkboxen(block) {
  if (!block) return []
  const out = []
  const re = /^[-*]\s+\[( |x|X)\]\s+(.*)$/gm
  let m
  while ((m = re.exec(block))) {
    out.push({ erledigt: m[1].toLowerCase() === 'x', text: m[2].trim() })
  }
  return out
}

/** Markdown-Auszeichnung entfernen, damit die Oberflaeche Klartext zeigt. */
export function klartext(s) {
  return s
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/^_+|_+$/g, '')
    .trim()
}

// ---------------------------------------------------------------- OFFEN-Markierungen

/**
 * Gruppiert ein Markdown-Dokument in Listenbloecke: eine Zeile, die bei Spalte 0 mit "- " beginnt,
 * plus alle nachfolgenden eingerueckten/leeren Zeilen (Unterpunkte, Zeilenumbrueche derselben
 * Aussage), bis der naechste Top-Level-Bindestrich oder eine nicht eingerueckte Zeile (Ueberschrift,
 * Zitatblock) den Block beendet. So bleibt ein mehrzeiliger Listenpunkt EINE Einheit statt an jedem
 * Zeilenumbruch zu zerreissen (ein simples Split an Leerzeilen versagt hier: vorgaben.md reiht seine
 * Listenpunkte ohne Leerzeile aneinander).
 */
function listenbloecke(md) {
  const bloecke = []
  let aktuell = null
  for (const zeile of md.split('\n')) {
    if (/^- /.test(zeile)) {
      if (aktuell) bloecke.push(aktuell)
      aktuell = [zeile]
    } else if (aktuell && (zeile.startsWith(' ') || zeile.trim() === '')) {
      aktuell.push(zeile)
    } else {
      if (aktuell) bloecke.push(aktuell)
      aktuell = null
    }
  }
  if (aktuell) bloecke.push(aktuell)
  return bloecke.map((b) => b.join('\n'))
}

const OFFEN_MARKER_RE = /\*\*OFFEN\b[^*\n]*\*\*/i

/**
 * Findet vom Menschen zu entscheidende Punkte, die in einem generierten Dokument als
 * "**OFFEN ...**" markiert sind — die Konvention, die /vorgaben fuer Luecken nutzt, die der
 * Leitfaden nicht regelt (siehe CLAUDE.md, Zitations-Gesetz). Bewusst nicht an eine bestimmte
 * Formulierung gebunden (nur an das fette "OFFEN"), damit es unabhaengig vom konkreten Wortlaut
 * einer Hochschule bleibt (Portabilitaet, Grundgesetz 7). Ohne diese Sichtbarkeit blieben offene
 * Rueckfragen im Dokument fuer eine Laiin unsichtbar, ausser sie liest die Datei selbst.
 */
export function findeOffenePunkte(md) {
  if (!md) return []
  const out = []
  for (const block of listenbloecke(md)) {
    if (!OFFEN_MARKER_RE.test(block)) continue
    const einzeilig = block
      .split('\n')
      .map((z) => z.trim())
      .join(' ')
      .replace(/^-\s*/, '')
      .replace(/\s{2,}/g, ' ')
    let text = klartext(einzeilig)
    if (text.length > 300) text = text.slice(0, 297).trim() + '…'
    if (text) out.push(text)
  }
  return out
}

/**
 * Erste in vorgaben.md genannte .csl-Dateibezeichnung — /vorgaben nennt die empfohlene CSL-Datei
 * vor etwaigen Alternativen (siehe SKILL.md). Nur ein Vorschlag fuers Setup-Checklisten-Feld, keine
 * Bindung: die eigentliche Wahl bleibt ein offener Punkt (siehe findeOffenePunkte).
 */
export function findeCslEmpfehlung(md) {
  if (!md) return null
  const m = /([\w-]+\.csl)\b/i.exec(md || '')
  return m ? m[1] : null
}

/**
 * Liest status.md tolerant. Jedes Feld ist einzeln fehlbar: Was nicht sicher erkannt wird, ist
 * null und wird als "unklar" angezeigt. warnungen[] sagt dem Menschen, WAS nicht gelesen werden
 * konnte — eine stille Fehlanzeige waere schlimmer als gar keine.
 */
export async function readStatus() {
  const md = await readText(PATHS.status)
  if (md === null) {
    return {
      vorhanden: false,
      phase: null,
      tore: [],
      setup: [],
      kapitel: [],
      naechsterSchritt: null,
      warnungen: [`${rel(PATHS.status)} fehlt.`],
    }
  }
  const warnungen = []

  // Phase: `SETUP` <!-- SETUP | FRAGE | ... -->
  let phase = null
  const phasenBlock = abschnitt(md, 'Aktuelle Phase')
  if (phasenBlock) {
    const m = /`([A-ZÄÖÜ_]+)`/.exec(phasenBlock)
    if (m && PHASEN.includes(m[1])) phase = m[1]
  }
  if (!phase) warnungen.push('Die aktuelle Phase liess sich aus status.md nicht lesen.')

  // Tore
  const tore = checkboxen(abschnitt(md, 'Tore')).map((c) => {
    const nummer = /TOR\s*(\d)/i.exec(c.text)
    const datum = /freigegeben am:\s*(.+?)\s*$/i.exec(c.text)
    const d = datum ? datum[1].trim() : ''
    return {
      nummer: nummer ? Number(nummer[1]) : null,
      titel: klartext(c.text.replace(/freigegeben am:.*$/i, '')),
      freigegeben: c.erledigt,
      datum: d && d !== '—' && d !== '-' ? d : null,
    }
  })
  if (!tore.length) warnungen.push('Der Abschnitt "Tore" liess sich aus status.md nicht lesen.')

  // Setup-Checkliste
  const setup = checkboxen(abschnitt(md, 'Setup-Checkliste')).map((c) => ({
    erledigt: c.erledigt,
    text: klartext(c.text),
  }))

  // Kapiteltabelle
  const kapitel = []
  const kapBlock = abschnitt(md, 'Kapitel')
  if (kapBlock) {
    const zeilen = kapBlock
      .split('\n')
      .map((z) => z.trim())
      .filter((z) => z.startsWith('|'))
    for (const z of zeilen.slice(2)) {
      const zellen = z
        .split('|')
        .slice(1, -1)
        .map((c) => klartext(c))
      if (zellen.length < 5) continue
      if (!zellen[0] || zellen[0] === '—' || zellen[0] === '-') continue
      kapitel.push({
        kapitel: zellen[0],
        claimPlan: zellen[1],
        geschrieben: zellen[2],
        geprueft: zellen[3],
        freigegeben: zellen[4],
      })
    }
  }

  // Naechster Schritt
  let naechsterSchritt = null
  const nsBlock = abschnitt(md, 'Nächster Schritt') || abschnitt(md, 'Naechster Schritt')
  if (nsBlock) {
    const t = klartext(nsBlock.replace(/^_\((.*)\)_$/s, '$1'))
    // Der Vorlagen-Platzhalter ist keine Ansage.
    if (t && !/^\(?z\.\s?B\./i.test(t)) naechsterSchritt = t
  }

  return { vorhanden: true, phase, tore, setup, kapitel, naechsterSchritt, warnungen }
}

// ---------------------------------------------------------------- Quellen

/**
 * Quellenlage — gezaehlt, nicht geglaubt.
 *
 * Meldet ausserdem zwei Integritaetsbefunde, die im Alltag wirklich vorkommen:
 *   verwaisteDateien — PDF liegt da, steht aber in keinem Register (nie gescannt)
 *   fehlendeDateien  — Register verweist auf eine Datei, die es nicht (mehr) gibt
 * Der zweite Fall ist der gefaehrliche: Eine Quelle, deren Datei fehlt, darf nach dem
 * Zitations-Gesetz nie CITABLE sein.
 */
export async function readQuellen() {
  const dateien = await listDir(PATHS.sources, { ext: ['.pdf'] })
  const csv = await readText(PATHS.quellenRegister)
  const { rows } = parseCsv(csv)

  const register = rows.map((r) => ({
    key: r.key || '',
    autor: r.autor || '',
    jahr: r.jahr || '',
    auflage: r.auflage || '',
    titel: r.titel || '',
    typ: r.typ || '',
    datei: r.datei || '',
    relevanz: r.relevanz || '',
    status: (r.status || '').toUpperCase(),
    geprueftVon: r.geprueft_von || '',
    notiz: r.notiz || '',
    dateiVorhanden: r.datei ? dateien.includes(r.datei) : false,
  }))

  const imRegister = new Set(register.map((r) => r.datei).filter(Boolean))
  const verwaisteDateien = dateien.filter((d) => !imRegister.has(d))
  const fehlendeDateien = register.filter((r) => r.datei && !r.dateiVorhanden)
  const citableOhneDatei = fehlendeDateien.filter((r) => r.status === 'CITABLE')

  const nachStatus = {}
  for (const r of register) nachStatus[r.status || 'OHNE'] = (nachStatus[r.status || 'OHNE'] || 0) + 1

  return {
    dateien,
    anzahlDateien: dateien.length,
    register,
    anzahlRegister: register.length,
    citable: register.filter((r) => r.status === 'CITABLE').length,
    nachStatus,
    verwaisteDateien,
    fehlendeDateien: fehlendeDateien.map((r) => ({ key: r.key, datei: r.datei, status: r.status })),
    citableOhneDatei: citableOhneDatei.map((r) => ({ key: r.key, datei: r.datei })),
  }
}

export async function readClaims() {
  const csv = await readText(PATHS.claimRegister)
  const { rows } = parseCsv(csv)
  const claims = rows.map((r) => ({
    id: r.claim_id || '',
    kapitel: r.kapitel || '',
    unterkapitel: r.unterkapitel || '',
    claim: r.claim || '',
    quelle: r.quelle_key || '',
    belegTyp: r.beleg_typ || '',
    seite: r.seite || '',
    zitat: r.zitat_kurz || '',
    status: (r.status || '').toUpperCase(),
  }))
  const nachStatus = {}
  for (const c of claims) nachStatus[c.status || 'OHNE'] = (nachStatus[c.status || 'OHNE'] || 0) + 1
  return { claims, anzahl: claims.length, nachStatus }
}

// ---------------------------------------------------------------- Suchprotokoll

/**
 * Zaehlt echte Eintraege in search-log.md (Tabelle: Datum | Datenbank/Quelle | Suchstring | Filter |
 * Treffer | uebernommen). Die im Repo committete Vorlage enthaelt im Leerzustand eine einzelne
 * Platzhalterzeile aus lauter leeren Zellen ("|       |       |  ...  |") -- die zaehlt NICHT als
 * Eintrag, sonst meldete das Cockpit faelschlich "protokolliert", obwohl noch nichts drinsteht.
 * Reine Funktion, damit ohne Dateisystem testbar (wie parseUnterkapitel/leseUrteil).
 */
export function zaehleSuchprotokollEintraege(md) {
  if (!md) return 0
  const zeilen = md
    .split('\n')
    .map((z) => z.trim())
    .filter((z) => z.startsWith('|'))
  let anzahl = 0
  for (const z of zeilen.slice(2)) {
    // Kopf- und Trennzeile ueberspringen
    const zellen = z.split('|').slice(1, -1).map((c) => c.trim())
    if (zellen.some((c) => c !== '')) anzahl++
  }
  return anzahl
}

/**
 * Das Suchprotokoll (research/search-log.md) -- gezaehlt, nicht geglaubt (s. o.). Eine fehlende
 * Datei ist nach dem Zitations-Gesetz kein Fehler, sondern schlicht 0 Eintraege: die Datei ist von
 * Hand zu pflegen (der Mensch ist die Retrieval-Schicht, CLAUDE.md Grundgesetz 3).
 */
export async function readSearchLog() {
  const md = await readText(PATHS.searchLog)
  return { vorhanden: md !== null, anzahl: zaehleSuchprotokollEintraege(md) }
}

// ---------------------------------------------------------------- Kapitel

const ANKER_RE = /<!--\s*claim:\s*([^>]*?)\s*-->/g
const ZITAT_RE = /\[@([^\]\s,;]+)/g

/**
 * Unterkapitel eines geschriebenen Kapitels aus seinen ##/###-Ueberschriften — reine Funktion,
 * damit ohne Dateisystem testbar (wie parseCsv/leseUrteil).
 *
 * Das System modelliert Unterkapitel bewusst NICHT als eigenes Konzept (kein Agent/Template/Register
 * unterhalb der Kapitelebene, siehe CLAUDE.md und STATUS Abschnitt 6, Punkt 8). Diese Funktion LIEST
 * nur, was der schreibagent ohnehin als Gliederung in den Kapiteltext geschrieben hat — fuer eine
 * reine Anzeige, kein neues Konzept.
 *
 * `hatText` (= das vom Nutzer gewaehlte "fertig"-Signal, Variante B: "hat schon Text unter der
 * Ueberschrift"): es steht Prosa DIREKT unter der Ueberschrift, bis zur naechsten Ueberschrift
 * beliebiger Ebene. Ein reiner Container (## mit nur ###-Kindern, ohne eigene Einleitung) hat damit
 * selbst 0 Woerter — bewusst so, "Text unter der Ueberschrift" meint genau die Stelle unter DIESER
 * Ueberschrift, nicht den Teilbaum. Claim-Anker (<!-- claim: ... -->) und andere HTML-Kommentare
 * zaehlen nicht als Text (sonst waere eine reine Anker-Zeile faelschlich "fertig").
 *
 * `ebene` = Zahl der Rauten (## -> 2, ### -> 3, …). Die Ebene-1-Ueberschrift (# Kapiteltitel) ist KEIN
 * Unterkapitel und wird uebersprungen. Die Verschachtelung im Client richtet sich nach `ebene`, nicht
 * nach einer evtl. fehlenden Nummer — der schreibagent nummeriert Unterkapitel nicht zwingend.
 *
 * Gleichklang mit render-markdown.mjs (der Leseansicht): beide trimmen die Zeile vor der
 * Heading-Erkennung, damit eine leicht eingerueckte Ueberschrift hier nicht als Prosa durchrutscht,
 * waehrend die Leseansicht sie als Ueberschrift zeigt. Einzige bewusste, dort wie hier geltende
 * Grenze: Code-Fences werden nicht verfolgt — bei einer reinen Fliesstext-Literaturarbeit gibt es
 * keine `#`-Zeilen in Code-Bloecken.
 */
export function parseUnterkapitel(text) {
  const zeilen = (text || '').split('\n')
  const roh = []
  let aktuell = null
  for (const z of zeilen) {
    // Vor der Erkennung trimmen — genau wie render-markdown.mjs. Sonst rutscht eine leicht
    // eingerueckte Ueberschrift (CommonMark erlaubt fuehrende Leerzeichen) am ^#-Anker vorbei und
    // wuerde faelschlich als Prosa des Elternkapitels mitgezaehlt.
    const h = /^(#{1,4})\s+(.+?)\s*$/.exec(z.trim())
    if (h) {
      if (aktuell) roh.push(aktuell)
      const ebene = h[1].length
      // Ebene 1 (Kapiteltitel) ist kein Unterkapitel: aktuelles beenden, nichts Neues oeffnen.
      aktuell = ebene === 1 ? null : { ebene, kopf: h[2], koerper: [] }
      continue
    }
    if (aktuell) aktuell.koerper.push(z)
  }
  if (aktuell) roh.push(aktuell)
  return roh.map((u) => {
    // HTML-Kommentare (u.a. Claim-Anker) vor dem Zaehlen entfernen — sie sind kein sichtbarer Text.
    const koerperText = u.koerper.join('\n').replace(/<!--[\s\S]*?-->/g, ' ')
    const woerter = koerperText.split(/\s+/).filter(Boolean).length
    // Fuehrende Gliederungsnummer (2.1, 2.3.1) abtrennen; der Titel danach ist optional, damit eine
    // reine Nummern-Ueberschrift ("## 2.1" ohne Titeltext) konsistent nummer="2.1"/titel="" liefert
    // statt die Nummer faelschlich in den Titel zu schieben. Fehlt die Nummer ganz, bleibt nummer null.
    const m = /^(\d+(?:\.\d+)*)(?:\s+(.*))?$/.exec(u.kopf)
    return {
      nummer: m ? m[1] : null,
      titel: klartext(m ? m[2] || '' : u.kopf),
      ebene: u.ebene,
      woerter,
      hatText: woerter > 0,
    }
  })
}

/**
 * Kapitel aus dem Dateisystem — was wirklich geschrieben ist, nicht was die Tabelle behauptet.
 * Zaehlt zugleich Claim-Anker und Zitierschluessel im Text: Beides sind die Bruecken zwischen
 * Text und Beleg, und ihre Zahl sagt dem Menschen mehr ueber den Stand als ein Haken.
 */
export async function readKapitel() {
  const dateien = await listDir(PATHS.chapters, { ext: ['.md'] })
  const out = []
  for (const datei of dateien) {
    const p = path.join(PATHS.chapters, datei)
    const text = (await readText(p)) || ''
    const anker = new Set()
    let m
    ANKER_RE.lastIndex = 0
    while ((m = ANKER_RE.exec(text))) {
      for (const id of m[1].split(',')) {
        const t = id.trim()
        if (t) anker.add(t)
      }
    }
    const zitate = new Set()
    ZITAT_RE.lastIndex = 0
    while ((m = ZITAT_RE.exec(text))) zitate.add(m[1])
    const nummer = /^(\d+)/.exec(datei)
    out.push({
      datei,
      pfad: rel(p),
      nummer: nummer ? Number(nummer[1]) : null,
      titel: datei.replace(/\.md$/, '').replace(/^\d+[-_]?/, '').replace(/[-_]/g, ' '),
      woerter: text.split(/\s+/).filter(Boolean).length,
      anker: [...anker],
      zitate: [...zitate],
      unterkapitel: parseUnterkapitel(text),
      ...(await statOf(p)),
    })
  }
  return out
}

/**
 * Ein Kapitel angereichert fuer die Leseansicht: Rohtext + aufgeloeste Claims und Quellen.
 *
 * Das macht TOR 4 erst komfortabel: Der Mensch soll das Kapitel WIRKLICH lesen, bevor er es
 * freigibt. Roh mit <!-- claim: KNN-Cxx -->-Kommentaren ist das zumutbar fuer niemanden, schon gar
 * nicht fuer einen Word-gewohnten Nutzer. Hier liefern wir alles, damit der Client die unsichtbaren
 * Anker in sichtbare Beleg-Marken (Quelle, Seite, Status) und [@key] in (Autor Jahr) verwandelt.
 * Reines Lesen — kein Schreibpfad, keine Gefahr fuer die Belegintegritaet.
 */
export async function readKapitelAnsicht(nummer) {
  const dateien = await listDir(PATHS.chapters, { ext: ['.md'] })
  const nr = Number(nummer)
  const datei = dateien.find((d) => Number(/^(\d+)/.exec(d)?.[1]) === nr)
  if (!datei) throw new Error(`Kapitel ${nummer} ist noch nicht geschrieben.`)
  const text = (await readText(path.join(PATHS.chapters, datei))) || ''

  // Claims dieses Kapitels nach ID nachschlagbar machen.
  const { claims } = await readClaims()
  const claimsById = {}
  for (const c of claims) if (c.id) claimsById[c.id] = c

  // Quellen nach Schluessel — fuer (Autor Jahr) statt [@key].
  const { register } = await readQuellen()
  const quellenByKey = {}
  for (const q of register) if (q.key) quellenByKey[q.key] = q

  return {
    nummer: nr,
    datei,
    titel: datei.replace(/\.md$/, '').replace(/^\d+[-_]?/, '').replace(/[-_]/g, ' '),
    text,
    claims: claimsById,
    quellen: quellenByKey,
  }
}

/**
 * Kurzer Arbeitstitel je Kapitel aus der "Kapitelstruktur"-Tabelle (Spalte "Kapitel
 * (Arbeitstitel)"), keyed nach Nr. — ergaenzt den langen Roter-Faden-Satz (unten) um einen
 * kurzen, listentauglichen Namen (Befund 5, Frontend-Review: der volle Satz brach in Sidebar,
 * TOR-Liste und zwei Dialogtiteln auf 1-2 Zeichen ab). Liefert eine Map statt eines Arrays, damit
 * readGliederung() beide Quellen unabhaengig voneinander parsen und zusammenfuehren kann — die
 * Argumentationslinie bleibt die massgebliche Kapitelliste (Nummerierung, Filter), diese Tabelle
 * liefert nur den kurzen Namen dazu.
 */
export function leseKapitelstrukturArbeitstitel(md) {
  const block = abschnitt(md, 'Kapitelstruktur')
  const out = new Map()
  if (!block) return out
  const zeilen = block
    .split('\n')
    .map((z) => z.trim())
    .filter((z) => z.startsWith('|'))
  for (const z of zeilen.slice(2)) {
    // Kopf- und Trennzeile ueberspringen
    const zellen = z.split('|').slice(1, -1).map((c) => c.trim())
    if (zellen.length < 2) continue
    // Guard gegen stille Kollision: eine "2.1"-Zeile (Unterkapitel) in DIESER Tabelle wuerde von
    // /^\d+/ als Nr. 2 geparst und wuerde den titelKurz von Kapitel 2 stumm ueberschreiben (kein
    // Fehler, falsches Ergebnis). Unterkapitel gehoeren nicht in die Kapitelstruktur-Tabelle —
    // gepunktete Nummern hier ueberspringen statt falsch zuzuordnen. (Unterkapitel liest das
    // Cockpit aus den ##/###-Ueberschriften der Kapiteldateien, siehe parseUnterkapitel.)
    const mNr = /^(\d+)(\.\d+)?/.exec(zellen[0])
    if (!mNr || mNr[2]) continue
    const nr = Number(mNr[1])
    if (!Number.isFinite(nr)) continue
    const titelKurz = klartext(zellen[1])
    // Unausgefuellte Vorlagen-Zelle ("`TBD`") -> kein Arbeitstitel, nie den rohen String zeigen.
    if (!titelKurz || /^TBD$/i.test(titelKurz)) continue
    out.set(nr, titelKurz)
  }
  return out
}

/**
 * Kapitelueberschriften aus der freigegebenen Gliederung — die Soll-Struktur.
 *
 * Liest bewusst die "Argumentationslinie" (ein Satz pro Kapitel, die Funktion im roten Faden) statt
 * der Kapitelstruktur-Tabelle für die Kapitelliste selbst: das ist als Untertitel informativer als
 * ein blosser Arbeitstitel ("Wer Post-hoc-Erklaerbarkeit ordnen und bewerten will, muss zuerst die
 * Begriffe klaeren…" statt nur "Grundlagen"). Auf genau diesen Abschnitt begrenzt (nicht das ganze
 * Dokument durchsucht) — sonst matcht die Nummerierungs-Regex jede zufaellige nummerierte Zeile
 * anderswo im Dokument mit. Der kurze Arbeitstitel aus der Kapitelstruktur-Tabelle wird zusaetzlich
 * als `titelKurz` angehaengt (Befund 5) — die Oberflaeche nutzt ihn als primaere Bezeichnung und
 * zeigt den Roter-Faden-Satz nur noch als Untertext/Tooltip.
 */
export async function readGliederung() {
  const md = await readText(PATHS.gliederung)
  if (md === null) return { vorhanden: false, kapitel: [], raw: null }
  const block = abschnitt(md, 'Argumentationslinie (roter Faden in einem Satz pro Kapitel)')
  const kapitel = []
  if (block) {
    // Titel-Erfassungsgruppe erlaubt Sternchen (Inline-Fettung/-Kursivierung) im Titeltext selbst
    // statt ihn komplett abzulehnen — vorher liess "1. **Grundlagen** — Wer …" (ein voellig
    // natuerlicher Schreibstil) die ganze Kapitel-Erkennung leer laufen (Befund 7, Frontend-Review).
    // klartext() entfernt die Sternchen anschliessend wie gehabt. "|" bleibt ausgeschlossen, damit
    // Tabellenzeilen der Kapitelstruktur weiterhin nicht als Kapitel-Zeilen missverstanden werden.
    const re = /^\s*(?:[-*]\s+)?(?:\*\*)?(\d+(?:\.\d+)?)[.)]?\s+([^\n|]+?)(?:\*\*)?\s*$/gm
    let m
    while ((m = re.exec(block))) {
      const nr = m[1]
      if (nr.includes('.')) continue // Unterkapitel: fuer den Ueberblick zu fein
      const titel = klartext(m[2])
      // Unausgefuellte Vorlagen-Zeile ("1. `TBD`") -> kein Kapitel, sonst zeigt die Sidebar rohe
      // Platzhalter an, bevor die Gliederung ueberhaupt geschrieben ist.
      if (!titel || /^TBD$/i.test(titel)) continue
      kapitel.push({ nummer: Number(nr), titel })
    }
  }
  const arbeitstitel = leseKapitelstrukturArbeitstitel(md)
  const gesehen = new Set()
  return {
    vorhanden: true,
    raw: md,
    kapitel: kapitel
      .filter((k) => (gesehen.has(k.nummer) ? false : gesehen.add(k.nummer)))
      .map((k) => ({ ...k, titelKurz: arbeitstitel.get(k.nummer) || null })),
  }
}

/**
 * Liest EINEN Argumentationsplan (TOR 3) strukturiert ein — aufgeschluesselt in seine Claims.
 *
 * Warum strukturiert statt Rohdokument: TOR 3 ist laut Verfassung das wichtigste Tor, hier steckt
 * das Denken des Menschen. Ein Dokument mit drei Knoepfen verleitet zum Abnicken. Aufgeschluesselt
 * kann der Mensch Aussage fuer Aussage pruefen: Was wird behauptet, mit welcher Quelle belegt, ist
 * die Beleglage tragfaehig, ist die Quelle ueberhaupt CITABLE. Genau das schuetzt vor der
 * Abnick-Gefahr, die die Verfassung selbst benennt.
 */
/**
 * Findet in einer Dateiliste den Argumentationsplan eines Kapitels ueber die GEPARSTE Kapitelnummer
 * — egal ob gepaddet (kapitel-01.md) oder ungepaddet (kapitel-1.md). So bleibt die Detailansicht
 * konsistent mit readArgumentationsplaene/readReviews, die jede Ziffernzahl akzeptieren; ein hart
 * gepaddeter Name wuerde bei einem ungepaddeten Plan sonst werfen, obwohl er in der Liste erscheint.
 */
export function findeArgumentationsplanDatei(dateien, nummer) {
  const nr = Number(nummer)
  return dateien.find(
    (d) => !/^VORLAGE/i.test(d) && Number(/kapitel-(\d+)/i.exec(d)?.[1]) === nr,
  )
}

export async function readArgumentationsplan(nummer) {
  const nr = Number(nummer)
  const dateien = await listDir(PATHS.argumentation, { ext: ['.md'] })
  const datei = findeArgumentationsplanDatei(dateien, nr)
  if (!datei) throw new Error(`Fuer Kapitel ${nummer} liegt noch kein Argumentationsplan vor.`)
  const p = path.join(PATHS.argumentation, datei)
  const md = await readText(p)
  if (md === null) throw new Error(`Fuer Kapitel ${nummer} liegt noch kein Argumentationsplan vor.`)

  const funktion = klartext(abschnitt(md, 'Funktion des Kapitels im roten Faden') || '')
  const funktionEcht = funktion && !/^TBD/i.test(funktion) ? funktion : null

  // Quellen fuers Anreichern (Autor/Jahr/Status je key).
  const { register } = await readQuellen()
  const quellenByKey = {}
  for (const q of register) if (q.key) quellenByKey[q.key] = q

  // Die Claim-Tabelle: | Schritt | Claim | claim_id | belegende Quelle(n) | Beleglage |
  const tabellenBlock = abschnitt(md, 'Argumentationsschritte → Claims → Belege') || ''
  const schritte = []
  const zeilen = tabellenBlock
    .split('\n')
    .map((z) => z.trim())
    .filter((z) => z.startsWith('|'))
  for (const z of zeilen.slice(2)) {
    // Kopf + Trennzeile ueberspringen
    const zellen = z
      .split('|')
      .slice(1, -1)
      .map((c) => klartext(c))
    if (zellen.length < 5) continue
    const [schritt, claim, claimId, quellenRoh, beleglage] = zellen
    if (!claim || /^TBD/i.test(claim) || claim === '—' || claim === '-') continue
    // Quellen-Keys aus der Zelle ziehen (koennen mehrere sein, mit Komma/Leerzeichen getrennt)
    const keys = (quellenRoh || '')
      .split(/[,;\s]+/)
      .map((k) => k.replace(/[`@]/g, '').trim())
      .filter((k) => k && !/^TBD$/i.test(k) && k !== '—' && k !== '-')
    const quellen = keys.map((key) => {
      const q = quellenByKey[key]
      return {
        key,
        autor: q?.autor || '',
        jahr: q?.jahr || '',
        status: (q?.status || '').toUpperCase(),
        citable: (q?.status || '').toUpperCase() === 'CITABLE',
        imRegister: !!q,
      }
    })
    schritte.push({
      schritt: schritt || String(schritte.length + 1),
      claim,
      claimId: claimId && !/^TBD$/i.test(claimId) ? claimId.replace(/`/g, '') : null,
      quellen,
      beleglage: beleglage && !/^TBD$/i.test(beleglage) ? beleglage : null,
    })
  }

  // Offene Belege / Luecken als Warnhinweise fuer den Menschen.
  const offene = listenpunkte(abschnitt(md, 'Offene Belege / benötigte Exzerpte (→ Durchgang 2)'))
  const luecken = listenpunkte(abschnitt(md, 'Bekannte Lücken / fehlende Quellen (→ suchauftraege.md)'))

  return {
    nummer: nr,
    pfad: rel(p),
    funktion: funktionEcht,
    schritte,
    offeneBelege: offene,
    luecken,
  }
}

/** Nicht-leere, nicht-TBD-Listenpunkte aus einem Abschnitt. */
function listenpunkte(block) {
  if (!block) return []
  return block
    .split('\n')
    .map((z) => z.trim())
    .filter((z) => /^[-*]\s+/.test(z))
    .map((z) => klartext(z.replace(/^[-*]\s+/, '')))
    .filter((z) => z && !/^TBD/i.test(z))
}

/**
 * Kapitel-Urteil eines Pruefberichts. Verankert an der Gesamturteil-Zeile: Nur die Zeile(n), die
 * (case-insensitiv) das Wort "Gesamturteil" tragen, werden nach den Markern BLOCKED / OK als
 * eigenstaendige Woerter durchsucht (erst BLOCKED, dann OK). So gilt ein OK-Bericht, der das Wort
 * BLOCKED bloss in der Prosa nennt (z.B. "kein BLOCKED-Befund noetig"), nicht faelschlich als
 * BLOCKED — sonst triggert TOR 4 nie und der Lauf haengt still.
 *
 * Defensive Erweiterung (Abnick-Schutz): Manche Berichte trennen Ueberschrift und Marker in
 * eigene Zeilen (z.B. "## Gesamturteil\n**BLOCKED**") — die Gesamturteil-Zeile selbst traegt dann
 * keinen Marker. In diesem Fall werden je Fundstelle die unmittelbar folgenden nichtleeren Zeilen
 * bis zur naechsten Ueberschrift (max. 3 Zeilen) zusaetzlich durchsucht, statt sofort null zu
 * liefern — sonst kann TOR 4 trotz BLOCKED-Review verfrueht triggern. Nur wenn ueberhaupt keine
 * Gesamturteil-Zeile existiert, faellt es defensiv auf die bisherige Ganztext-Suche zurueck.
 */
export function leseUrteil(text) {
  if (!text) return null
  const zeilen = text.split('\n')
  const gesamturteilIndizes = []
  zeilen.forEach((z, i) => {
    if (/gesamturteil/i.test(z)) gesamturteilIndizes.push(i)
  })

  if (gesamturteilIndizes.length) {
    const urteilszeilen = gesamturteilIndizes.map((i) => zeilen[i]).join('\n')
    if (/\bBLOCKED\b/.test(urteilszeilen)) return 'BLOCKED'
    if (/\bOK\b/.test(urteilszeilen)) return 'OK'

    // Kein Marker auf der Gesamturteil-Zeile selbst: eigene Zeile(n) direkt danach mitlesen.
    const erweiterterBlock = gesamturteilIndizes
      .map((i) => {
        const folgezeilen = []
        for (let j = i + 1; j < zeilen.length && folgezeilen.length < 3; j++) {
          if (/^\s*#/.test(zeilen[j])) break
          if (zeilen[j].trim()) folgezeilen.push(zeilen[j])
        }
        return folgezeilen.join('\n')
      })
      .join('\n')
    if (/\bBLOCKED\b/.test(erweiterterBlock)) return 'BLOCKED'
    if (/\bOK\b/.test(erweiterterBlock)) return 'OK'
    return null
  }

  if (/\bBLOCKED\b/.test(text)) return 'BLOCKED'
  if (/\bOK\b/.test(text)) return 'OK'
  return null
}

export async function readReviews() {
  const dateien = await listDir(PATHS.reviews, { ext: ['.md'] })
  const out = []
  for (const datei of dateien) {
    const p = path.join(PATHS.reviews, datei)
    const text = (await readText(p)) || ''
    const kap = /kapitel-(\d+)/i.exec(datei)
    const rolle = /kapitel-\d+-(.+)\.md$/i.exec(datei)
    out.push({
      datei,
      pfad: rel(p),
      kapitel: kap ? Number(kap[1]) : null,
      rolle: rolle ? rolle[1] : datei.replace(/\.md$/, ''),
      urteil: leseUrteil(text),
      ...(await statOf(p)),
    })
  }
  return out
}

export async function readArgumentationsplaene() {
  const dateien = await listDir(PATHS.argumentation, { ext: ['.md'] })
  const out = []
  for (const datei of dateien) {
    if (/^VORLAGE/i.test(datei)) continue
    const p = path.join(PATHS.argumentation, datei)
    const kap = /kapitel-(\d+)/i.exec(datei)
    out.push({ datei, pfad: rel(p), kapitel: kap ? Number(kap[1]) : null, ...(await statOf(p)) })
  }
  return out
}

export async function readBuilds() {
  const dateien = await listDir(PATHS.buildOut, { ext: ['.docx'] })
  const out = []
  for (const datei of dateien) {
    out.push({ datei, ...(await statOf(path.join(PATHS.buildOut, datei))) })
  }
  return out.sort((a, b) => (b.geaendert || '').localeCompare(a.geaendert || ''))
}

// ---------------------------------------------------------------- Setup

/**
 * Ist eine Datei ECHT ausgefuellt oder nur die Vorlage?
 *
 * Alle Setup-Dateien existieren im Repo von Anfang an als Template mit `TBD`-Platzhaltern. Ein
 * blosses exists() meldete "fertig", obwohl nichts eingelesen wurde — genau die Fehlanzeige, die
 * das Cockpit vermeiden soll. Als "ausgefuellt" gilt eine Datei, deren inhaltliche Zeilen (ohne
 * Ueberschrift, Zitat-Bloecke, HTML-Kommentare) kein TBD mehr tragen und substanziellen Text haben.
 */
async function istAusgefuellt(file) {
  const text = await readText(file)
  if (text === null) return false
  const zeilen = text
    .split('\n')
    .map((z) => z.trim())
    .filter(Boolean)
    .filter((z) => !z.startsWith('#')) // Ueberschriften
    .filter((z) => !z.startsWith('>')) // Zitat-/Hinweisbloecke der Vorlage
    .map((z) => z.replace(/<!--.*?-->/g, '').trim()) // HTML-Kommentare
    .filter(Boolean)
  const inhalt = zeilen.join(' ')
  if (!inhalt) return false
  // Noch TBD-Platzhalter im inhaltlichen Teil -> nicht ausgefuellt.
  if (/\bTBD\b/.test(inhalt)) return false
  // Mindestens etwas Substanz (nicht nur ein Wort).
  return inhalt.length > 40
}

/** Was fuer den Start dasein muss — am Dateiinhalt geprueft, nicht an der Checkliste geglaubt. */
export async function readSetup() {
  const [stilreferenzen, vorgaben, stilprofil, forschungsfrage, gliederung, suchauftraege] = await Promise.all([
    listDir(PATHS.stilreferenzen),
    istAusgefuellt(PATHS.vorgaben),
    istAusgefuellt(PATHS.stilprofil),
    istAusgefuellt(PATHS.forschungsfrage),
    istAusgefuellt(PATHS.gliederung),
    istAusgefuellt(PATHS.suchauftraege),
  ])
  return {
    vorgaben,
    stilprofil,
    csl: exists(PATHS.csl),
    referenceDocx: exists(PATHS.referenceDocx),
    stilreferenzen,
    forschungsfrage,
    gliederung,
    suchauftraege,
  }
}

// ---------------------------------------------------------------- Gesamtbild

/**
 * Der Zustand, den das Cockpit zeigt.
 *
 * `abgleich` sammelt Stellen, an denen status.md und Dateisystem auseinanderlaufen. Das ist die
 * Antwort auf "status.md kann luegen": nicht heimlich korrigieren, sondern sichtbar machen.
 */
export async function readAll() {
  const [status, quellen, claims, kapitelDateien, gliederung, reviews, plaene, builds, setup, vorgabenMd, searchLog] =
    await Promise.all([
      readStatus(),
      readQuellen(),
      readClaims(),
      readKapitel(),
      readGliederung(),
      readReviews(),
      readArgumentationsplaene(),
      readBuilds(),
      readSetup(),
      readText(PATHS.vorgaben),
      readSearchLog(),
    ])

  const abgleich = []

  // Offene Rueckfragen aus vorgaben.md sichtbar machen (sonst nur per Dateisystem-Ausflug lesbar,
  // s. findeOffenePunkte) -- eigene Art "entscheidung", damit die Oberflaeche sie von echten
  // Diskrepanzen (status.md vs. Dateisystem) unterscheiden kann.
  for (const text of findeOffenePunkte(vorgabenMd)) {
    abgleich.push({ art: 'entscheidung', text, pfad: rel(PATHS.vorgaben) })
  }

  for (const w of status.warnungen) abgleich.push({ art: 'lesefehler', text: w })

  if (quellen.verwaisteDateien.length) {
    abgleich.push({
      art: 'hinweis',
      text: `${quellen.verwaisteDateien.length} PDF(s) in sources/ stehen in keinem Register, sie wurden noch nicht gesichtet.`,
      aktion: 'scan-quellen',
    })
  }
  if (quellen.fehlendeDateien.length) {
    abgleich.push({
      art: 'warnung',
      text: `${quellen.fehlendeDateien.length} Registereintrag/-eintraege verweisen auf Dateien, die nicht in sources/ liegen: ${quellen.fehlendeDateien
        .map((f) => f.datei || f.key)
        .join(', ')}.`,
    })
  }
  if (quellen.citableOhneDatei.length) {
    abgleich.push({
      art: 'fehler',
      text: `Zitierfaehig (CITABLE), aber die Datei fehlt: ${quellen.citableOhneDatei
        .map((f) => f.key || f.datei)
        .join(', ')}. Nach dem Zitations-Gesetz darf eine Quelle ohne Datei nie CITABLE sein.`,
    })
  }

  // Testlauf-Befund: 16 Quellen wurden beschafft, gescannt und als zitierfaehig freigegeben, und
  // research/search-log.md blieb dabei vollstaendig leer -- kein Skill fordert es ein, kein Gate
  // prueft es. Ein ruhiger Hinweis statt einer Blockade: das Protokoll ist laut CLAUDE.md von Hand
  // zu pflegen (der Mensch ist die Retrieval-Schicht), aber eine unsichtbare Luecke existiert fuer
  // eine Laiin nicht, ausser sie liest die Datei selbst. Nur relevant, sobald es ueberhaupt Quellen
  // im Register gibt -- vorher ist ein leeres Protokoll der völlig richtige Zustand.
  if (quellen.anzahlRegister > 0 && searchLog.anzahl === 0) {
    abgleich.push({
      art: 'hinweis',
      text: 'Es stehen Quellen im Register, aber research/search-log.md ist noch leer — trage deine bisherigen Suchen dort ein (Datenbank, Suchstring, Treffer), das dient der Nachvollziehbarkeit der Recherche und einem etwaigen Methodenteil.',
      pfad: rel(PATHS.searchLog),
    })
  }

  // TOR 2 ist freigegeben, aber aus der Gliederung liessen sich keine Kapitel lesen -- meist ein
  // Formatierungsproblem im Abschnitt "Argumentationslinie" (z.B. eine Nummerierung, die die Regex
  // nicht erkennt). Ohne diesen Hinweis zeigt die Kapitel-Uebersicht still "Erscheint, sobald die
  // Gliederung freigegeben ist.", obwohl TOR 2 direkt daneben als freigegeben erscheint (Befund 7).
  const tor2Frei = status.tore.some((t) => t.nummer === 2 && t.freigegeben)
  if (tor2Frei && gliederung.vorhanden && !gliederung.kapitel.length) {
    abgleich.push({
      art: 'warnung',
      text: 'TOR 2 (Gliederung) ist freigegeben, aber aus outline/gliederung.md liessen sich keine Kapitel lesen. Vermutlich ein Formatierungsproblem im Abschnitt „Argumentationslinie".',
    })
  }

  // Kapiteltabelle vs. tatsaechliche Dateien
  const geschriebeneNummern = new Set(kapitelDateien.map((k) => k.nummer).filter((n) => n !== null))
  for (const z of status.kapitel) {
    const nr = Number(/(\d+)/.exec(z.kapitel)?.[1])
    const behauptetGeschrieben = z.geschrieben && !['—', '-', ''].includes(z.geschrieben)
    if (behauptetGeschrieben && Number.isFinite(nr) && !geschriebeneNummern.has(nr)) {
      abgleich.push({
        art: 'warnung',
        text: `status.md fuehrt Kapitel ${nr} als geschrieben, aber in chapters/ liegt keine passende Datei. Vermutlich brach ein Lauf ab, bevor er die Datei anlegte.`,
      })
    }
  }

  return {
    status,
    quellen,
    claims,
    kapitelDateien,
    gliederung,
    reviews,
    plaene,
    builds,
    setup,
    searchLog,
    abgleich,
    // Nur eine ECHTE Empfehlung zeigen (vorgaben.md tatsaechlich von /vorgaben ausgefuellt) -- die
    // unausgefuellte Vorlage nennt in ihrem generischen Zielpfad-Hinweis ("-> abzulegen unter
    // build/stil.csl") selbst schon eine .csl-Datei, die faelschlich als Empfehlung gelesen wuerde
    // (Testlauf-Befund: Fehlalarm im Standardzustand jedes neuen Projekts, vor dem ersten /vorgaben).
    cslEmpfehlung: setup.vorgaben ? findeCslEmpfehlung(vorgabenMd) : null,
    projektPfad: rel(PROJEKT),
  }
}

/** Eine Datei unterhalb von projekt/ lesen — mit Zaun gegen Pfad-Ausbrueche. */
export async function readProjektDatei(relativerPfad) {
  const ziel = path.resolve(REPO, relativerPfad)
  // Pfad-Zaun ueber die zentrale Helferfunktion aus config.mjs (an genau einer Stelle definiert).
  if (!istUnterhalb(ziel, path.resolve(PROJEKT))) {
    throw new Error(`Ausserhalb von projekt/: ${relativerPfad}`)
  }
  const text = await readText(ziel)
  if (text === null) throw new Error(`Datei nicht gefunden: ${relativerPfad}`)
  return text
}
