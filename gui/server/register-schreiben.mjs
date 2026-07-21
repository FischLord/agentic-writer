/**
 * Registerkorrektur durch den MENSCHEN — der Schreibweg ins quellen-register.csv, der bewusst
 * NICHT ueber einen Agenten laeuft.
 *
 * Bisher aenderte das Register ausschliesslich ein Agent, und jeder solche Write lief durch den
 * PreToolUse-Hook .claude/hooks/guard-writes.py — dort steht z.B., dass 'CITABLE' nur der
 * `quellenpruefer` oder der Mensch setzen darf. Dieses Modul schreibt direkt aus dem Server heraus
 * und sieht diesen Hook darum nie. Das ist gewollt: Nach dem Zitations-Gesetz (CLAUDE.md, Abschnitt 2)
 * DARF der Mensch den Status setzen, und er soll es im Cockpit tun koennen, ohne dafuer einen Lauf zu
 * starten.
 *
 * Der Preis dafuer: Die Invarianten, die sonst der Hook (bzw. die tools-Allowlist der Agents)
 * traegt, muss dieses Modul SELBST durchsetzen. Es ist die einzige Instanz zwischen der Oberflaeche
 * und der Wahrheitsdatei. Deshalb:
 *   - nur eine feste Liste von Spalten ist ueberhaupt aenderbar; `geprueft_von` setzt das System,
 *     nie der Client — sonst koennte die Oberflaeche eine Statusvergabe faelschlich dem
 *     `quellenpruefer` zuschreiben;
 *   - ein Wechsel nach CITABLE/VERWORFEN verlangt eine Begruendung und landet in decisions.md,
 *     weil genau das die Verfassung fuer menschliche Entscheidungen vorsieht;
 *   - ein Zitierschluessel wird nie umbenannt, solange irgendwo (Claim-Register, Kapiteltext,
 *     literatur.bib) noch darauf verwiesen wird — eine Umbenennung wuerde die Belegkette still
 *     zerreissen, und "still" ist hier das Schlimmste.
 *
 * Die Pruefung selbst (pruefeQuellenAenderung) ist eine reine Funktion ohne I/O: Sie ist damit
 * einzeln testbar, und die Regel steht an genau einer Stelle statt verteilt im Schreibpfad.
 *
 * Fehlermeldungen gehen unveraendert an einen Laien in der Oberflaeche — Klartext, kein Jargon.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { PATHS } from './config.mjs'
import { parseCsv } from './projekt.mjs'

/** Der Status-Lebenszyklus einer Quelle (research/LEGENDE.md). */
export const QUELLEN_STATUS = ['NEU', 'GESCANNT', 'GEPRUEFT', 'CITABLE', 'VERWORFEN']

/**
 * Spalten, die eine Korrektur aus der Oberflaeche setzen darf. `geprueft_von` fehlt hier bewusst:
 * es ist die Signatur unter der Statusvergabe und wird ausschliesslich hier gesetzt.
 */
const AENDERBARE_SPALTEN = [
  'key', 'autor', 'jahr', 'auflage', 'titel', 'typ', 'datei', 'relevanz', 'status', 'notiz',
]

/** Der vollstaendige Registerkopf laut LEGENDE.md — Grundlage, falls die Datei Spalten vermisst. */
const STANDARD_SPALTEN = [
  'key', 'autor', 'jahr', 'auflage', 'titel', 'typ', 'datei', 'relevanz', 'status',
  'geprueft_von', 'notiz',
]

// ---------------------------------------------------------------- CSV schreiben

// RFC 4180: gequotet wird nur, wenn es sein muss — sonst blaeht jede Korrektur die ganze Datei auf
// und der Diff zeigt Rauschen statt der einen geaenderten Zelle.
const BRAUCHT_QUOTES = /[",\r\n]/

function feld(wert) {
  const s = wert === undefined || wert === null ? '' : String(wert)
  return BRAUCHT_QUOTES.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

/**
 * Zeilenobjekte zurueck in CSV-Text — das Gegenstueck zu parseCsv() aus projekt.mjs.
 *
 * Die Spaltenreihenfolge kommt aus `kopf`, nicht aus den Objekt-Schluesseln: Nur so bleibt die
 * Datei stabil, auch wenn eine Zeile eine Spalte gar nicht traegt (fehlt sie, wird sie leer
 * geschrieben statt die restlichen Werte um eine Position zu verschieben).
 */
export function serialisiereCsv(kopf, zeilen) {
  const spalten = (kopf || []).map((s) => String(s))
  const alle = [spalten.map(feld).join(',')]
  for (const z of zeilen || []) alle.push(spalten.map((s) => feld(z?.[s])).join(','))
  return alle.join('\n') + '\n'
}

// ---------------------------------------------------------------- Pruefung (rein)

/** Eine Registerzeile bleibt EINE Zeile: Umbrueche werden zu Leerzeichen, Raender fallen weg. */
function normalisiere(wert) {
  return String(wert ?? '').replace(/[\r\n]+/g, ' ').trim()
}

function regexSicher(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Klartext-Aufzaehlung der Fundstellen — der Mensch soll sehen, WO der Schluessel haengt. */
function beschreibeReferenzen(referenzen) {
  const r = referenzen || {}
  const claims = Array.isArray(r.claims) ? r.claims.filter(Boolean) : []
  const kapitel = Array.isArray(r.kapitel) ? r.kapitel.filter(Boolean) : []
  const teile = []
  if (claims.length) teile.push(`im Claim-Register (${claims.join(', ')})`)
  if (kapitel.length) teile.push(`im Kapiteltext (${kapitel.join(', ')})`)
  if (r.bib) teile.push('in build/literatur.bib')
  return teile.join(', ')
}

/**
 * Darf diese Aenderung an einer Registerzeile passieren? Reine Funktion: `zeilen` sind die bereits
 * geparsten Registerzeilen, `referenzen` das Ergebnis von findeSchluesselReferenzen() (nur noetig,
 * wenn ein Schluesselwechsel verlangt wird).
 *
 * Liefert entweder `{ fehler }` mit einer Meldung fuer die Oberflaeche oder `{ zeile }` mit der
 * fertigen neuen Registerzeile. Zusaetzlich gibt sie zurueck, was der Schreibpfad danach noch
 * braucht (index, statusAlt/statusNeu/statusGeaendert) — sonst muesste korrigiereQuelle dieselbe
 * Herleitung ein zweites Mal machen und koennte dabei abweichen.
 */
export function pruefeQuellenAenderung({ zeilen, key, aenderungen, grund, referenzen } = {}) {
  const alterKey = normalisiere(key)
  if (!alterKey) return { fehler: 'Es wurde nicht angegeben, welche Quelle geaendert werden soll.' }

  const liste = Array.isArray(zeilen) ? zeilen : []
  const treffer = liste.filter((z) => normalisiere(z?.key) === alterKey)
  if (!treffer.length) {
    return { fehler: `Im Quellen-Register gibt es keine Quelle mit dem Schluessel "${alterKey}".` }
  }
  if (treffer.length > 1) {
    return {
      fehler:
        `Der Schluessel "${alterKey}" steht ${treffer.length}-mal im Quellen-Register. ` +
        `Welche Zeile gemeint ist, laesst sich so nicht entscheiden — bitte die doppelten ` +
        `Eintraege zuerst von Hand bereinigen.`,
    }
  }
  const alt = treffer[0]
  const index = liste.indexOf(alt)

  const roh = aenderungen && typeof aenderungen === 'object' ? aenderungen : {}
  const unbekannt = Object.keys(roh).filter((s) => !AENDERBARE_SPALTEN.includes(s))
  if (unbekannt.includes('geprueft_von')) {
    return {
      fehler:
        'Das Feld "geprueft_von" laesst sich nicht von Hand setzen. Es haelt fest, wer den ' +
        'Status zuletzt vergeben hat, und wird bei einer Aenderung durch dich automatisch auf ' +
        '"mensch" gesetzt.',
    }
  }
  if (unbekannt.length) {
    return {
      fehler:
        `Diese Angabe(n) gehoeren nicht ins Quellen-Register: "${unbekannt.join('", "')}". ` +
        `Aenderbar sind: ${AENDERBARE_SPALTEN.join(', ')}.`,
    }
  }

  // --- Status ---------------------------------------------------------------
  const statusAlt = normalisiere(alt.status).toUpperCase()
  let statusNeu = statusAlt
  if (Object.hasOwn(roh, 'status')) {
    // Gross-/Kleinschreibung angleichen: Das Register fuehrt den Status durchgehend in
    // Grossbuchstaben, und readQuellen() vergleicht so. "citable" aus einem Formular waere sonst
    // formal gueltig, im Register aber nie zitierfaehig — ein stiller Widerspruch.
    const s = normalisiere(roh.status).toUpperCase()
    if (!QUELLEN_STATUS.includes(s)) {
      return {
        fehler:
          `"${normalisiere(roh.status)}" ist kein gueltiger Status. Moeglich sind: ` +
          `${QUELLEN_STATUS.join(', ')}.`,
      }
    }
    statusNeu = s
  }
  const statusGeaendert = statusNeu !== statusAlt
  const grundText = normalisiere(grund)
  if (statusGeaendert && (statusNeu === 'CITABLE' || statusNeu === 'VERWORFEN') && !grundText) {
    return {
      fehler:
        `Fuer den Status "${statusNeu}" braucht es eine kurze Begruendung. Sie kommt in die Notiz ` +
        `der Quelle und in die Entscheidungsliste (decisions.md) — spaeter ist sonst nicht mehr ` +
        `nachvollziehbar, warum diese Quelle zitierfaehig ist bzw. verworfen wurde.`,
    }
  }

  // --- Schluesselwechsel ----------------------------------------------------
  const neuerKey = Object.hasOwn(roh, 'key') ? normalisiere(roh.key) : alterKey
  const keyWechsel = neuerKey !== alterKey
  if (keyWechsel) {
    if (!neuerKey) return { fehler: 'Der Zitierschluessel darf nicht leer sein.' }
    if (/[\s,]/.test(neuerKey)) {
      return {
        fehler:
          `Der Zitierschluessel "${neuerKey}" darf keine Leerzeichen und keine Kommas enthalten ` +
          `— er wird im Text als [@${neuerKey}] geschrieben und waere sonst nicht eindeutig lesbar.`,
      }
    }
    if (liste.some((z, i) => i !== index && normalisiere(z?.key) === neuerKey)) {
      return {
        fehler:
          `Der Schluessel "${neuerKey}" ist im Quellen-Register schon an eine andere Quelle ` +
          `vergeben. Zwei Quellen mit demselben Schluessel waeren im Text nicht unterscheidbar.`,
      }
    }
    const fundstellen = beschreibeReferenzen(referenzen)
    if (fundstellen) {
      return {
        fehler:
          `Der Schluessel "${alterKey}" wird bereits verwendet: ${fundstellen}. Eine Umbenennung ` +
          `wuerde diese Belege ins Leere laufen lassen. Bitte zuerst die Fundstellen umstellen ` +
          `(oder den Schluessel so lassen).`,
      }
    }
  }

  // --- Uebernehmen ----------------------------------------------------------
  const zeile = { ...alt }
  for (const spalte of AENDERBARE_SPALTEN) {
    if (Object.hasOwn(roh, spalte)) zeile[spalte] = normalisiere(roh[spalte])
  }
  if (Object.hasOwn(roh, 'status')) zeile.status = statusNeu
  // Wer den Status gesetzt hat, ist Teil der Beleglage — hier war es unmittelbar der Mensch.
  if (statusGeaendert) zeile.geprueft_von = 'mensch'
  // Die Begruendung darf nicht verloren gehen. Eine ausdruecklich mitgeschickte Notiz hat Vorrang,
  // sonst traegt die Notiz den Grund (so steht er auch im Register, nicht nur in decisions.md).
  if (grundText && !Object.hasOwn(roh, 'notiz')) zeile.notiz = grundText

  return { zeile, index, keyAlt: alterKey, keyNeu: neuerKey, statusAlt, statusNeu, statusGeaendert }
}

// ---------------------------------------------------------------- Referenzen finden

async function liesText(datei) {
  try {
    return await fs.readFile(datei, 'utf8')
  } catch {
    return null
  }
}

/**
 * Zitat-Muster fuer einen Schluessel im Kapiteltext: `[@key]`, `[@key, S. 12]`, `[@key; @andere]`.
 *
 * Die Wortgrenze ist der Kern: Pandoc-Schluessel duerfen Ziffern, Punkte, Bindestriche u.a.
 * enthalten, darum reicht \b nicht. Ohne den Negativ-Ausblick wuerde die Suche nach "mueller20"
 * auch in "[@mueller2021]" fuendig — und eine Umbenennung von mueller20 waere faelschlich
 * blockiert bzw., schlimmer, eine echte Fundstelle bliebe unentdeckt.
 */
function zitatMuster(key) {
  return new RegExp('\\[@' + regexSicher(key) + '(?![A-Za-z0-9_:.#$%&+?<>~/-])')
}

/** Bib-Eintrag: @book{key, … — Kommentarzeilen (%) sind vorher entfernt (Vorlagen-Beispiel!). */
function bibMuster(key) {
  return new RegExp('@[A-Za-z]+\\s*\\{\\s*' + regexSicher(key) + '\\s*[,}]')
}

/**
 * Wo haengt dieser Zitierschluessel ueberall? Grundlage der Umbenennungs-Sperre.
 *
 * Fehlende Dateien sind hier kein Fehler: Vor dem ersten Kapitel gibt es weder chapters/ noch eine
 * gefuellte literatur.bib — dann ist die Antwort schlicht "nirgends", nicht "kaputt".
 */
export async function findeSchluesselReferenzen(key) {
  const schluessel = normalisiere(key)
  if (!schluessel) return { claims: [], kapitel: [], bib: false }

  const claims = []
  const claimCsv = await liesText(PATHS.claimRegister)
  if (claimCsv) {
    for (const r of parseCsv(claimCsv).rows) {
      if (normalisiere(r.quelle_key) === schluessel) claims.push(r.claim_id || '(Claim ohne ID)')
    }
  }

  const kapitel = []
  let kapitelDateien = []
  try {
    kapitelDateien = (await fs.readdir(PATHS.chapters))
      .filter((d) => d.toLowerCase().endsWith('.md'))
      .sort((a, b) => a.localeCompare(b, 'de'))
  } catch {
    kapitelDateien = []
  }
  const muster = zitatMuster(schluessel)
  for (const datei of kapitelDateien) {
    const text = await liesText(path.join(PATHS.chapters, datei))
    if (text && muster.test(text)) kapitel.push(datei)
  }

  const bibText = await liesText(PATHS.literatur)
  // Auskommentierte Zeilen zaehlen nicht: Die Vorlage der literatur.bib traegt ein vollstaendiges
  // Beispiel als %-Kommentar — das darf keine Umbenennung blockieren.
  const bib = !!bibText && bibMuster(schluessel).test(bibText.replace(/^\s*%.*$/gm, ''))

  return { claims, kapitel, bib }
}

// ---------------------------------------------------------------- Schreiben

// Serielle Schreib-Kette wie in runs.mjs: Zwei Korrekturen kurz hintereinander duerfen einander
// nicht ueberholen. Hier geht es nicht nur um eine zerrissene Datei, sondern um einen verlorenen
// Eintrag — beide wuerden dieselbe alte Fassung lesen und die jeweils andere Aenderung
// ueberschreiben. Darum umschliesst die Kette das ganze Lesen-Pruefen-Schreiben, nicht nur den Write.
let schreibKette = Promise.resolve()
let schreibZaehler = 0

/** Atomar: erst in eine eigene Temp-Datei, dann umbenennen. Kein halb geschriebenes Register. */
async function schreibeAtomar(ziel, inhalt) {
  const tmp = `${ziel}.${process.pid}.${schreibZaehler++}.tmp`
  await fs.writeFile(tmp, inhalt, 'utf8')
  await fs.rename(tmp, ziel)
}

/** `|` in einer Tabellenzelle wuerde die Spalten sprengen. */
function tabellenzelle(text) {
  return normalisiere(text).replace(/\|/g, '\\|')
}

/**
 * Neue Zeile in die Entscheidungstabelle von decisions.md — direkt unter die Trennzeile, weil die
 * Datei selbst "Neueste Einträge oben" vorgibt. Findet sich keine Tabelle (jemand hat die Datei
 * umgebaut), wird die Zeile hinten angehaengt, statt die Entscheidung zu verlieren.
 */
function fuegeTabellenzeileEin(md, zeile) {
  const zeilen = md.split('\n')
  const trenner = zeilen.findIndex((z) => /^\s*\|[\s|:-]+\|\s*$/.test(z))
  if (trenner === -1) return md.replace(/\s*$/, '\n') + zeile + '\n'
  zeilen.splice(trenner + 1, 0, zeile)
  return zeilen.join('\n')
}

async function ergaenzeDecisions({ key, statusAlt, statusNeu, grund }) {
  const md = await liesText(PATHS.decisions)
  // Fehlt die Datei, wird sie NICHT angelegt: decisions.md gehoert zur Vorlage des Projekts; sie
  // hier neu zu erfinden hiesse, eine leere Historie als vollstaendig auszugeben.
  if (md === null) return false
  const datum = new Date().toISOString().slice(0, 10)
  const zeile =
    `| ${datum} | Quelle ${tabellenzelle(key)} | Status ${statusAlt || '(leer)'} → ${statusNeu} ` +
    `(durch den Menschen im Cockpit) | ${tabellenzelle(grund)} |`
  await schreibeAtomar(PATHS.decisions, fuegeTabellenzeileEin(md, zeile))
  return true
}

/**
 * Eine Quelle im Register korrigieren. Wirft bei jedem Regelverstoss einen Error, dessen Text
 * direkt in der Oberflaeche stehen kann.
 *
 * Rueckgabe: { quelle, decisionsGeschrieben, hinweis }. `decisionsGeschrieben` sagt, ob die
 * Entscheidung zusaetzlich in decisions.md protokolliert wurde; ist sie false, obwohl der Status
 * auf CITABLE/VERWORFEN ging, nennt `hinweis` den Grund (die Datei fehlt) — damit der Mensch nicht
 * glaubt, sein Grund sei irgendwo festgehalten, wenn er es nicht ist.
 */
export function korrigiereQuelle(eingabe) {
  const lauf = schreibKette.then(() => fuehreKorrekturAus(eingabe), () => fuehreKorrekturAus(eingabe))
  // Kette weiterfuehren, den Fehler dort schlucken (wie in runs.mjs) — ein abgelehnter Versuch darf
  // die Serialisierung nicht beenden. Der Aufrufer bekommt den echten Ausgang ueber `lauf`.
  schreibKette = lauf.then(() => {}, () => {})
  return lauf
}

async function fuehreKorrekturAus({ key, aenderungen, grund } = {}) {
  const text = await liesText(PATHS.quellenRegister)
  if (text === null) {
    throw new Error(
      'Das Quellen-Register (projekt/research/quellen-register.csv) wurde nicht gefunden. ' +
        'Ohne diese Datei gibt es keine Quellen, die sich korrigieren liessen.',
    )
  }
  const { header, rows } = parseCsv(text)
  if (!header.length) {
    throw new Error(
      'Das Quellen-Register ist leer — es fehlt sogar die Kopfzeile. Bitte die Datei ' +
        'projekt/research/quellen-register.csv pruefen.',
    )
  }

  // Referenzen nur nachschlagen, wenn wirklich umbenannt werden soll: Der Griff nach allen
  // Kapiteldateien und Registern lohnt fuer eine reine Tippfehlerkorrektur am Titel nicht.
  const gewuenschterKey = aenderungen && Object.hasOwn(aenderungen, 'key')
    ? normalisiere(aenderungen.key)
    : normalisiere(key)
  const referenzen = gewuenschterKey !== normalisiere(key)
    ? await findeSchluesselReferenzen(key)
    : { claims: [], kapitel: [], bib: false }

  const pruefung = pruefeQuellenAenderung({ zeilen: rows, key, aenderungen, grund, referenzen })
  if (pruefung.fehler) throw new Error(pruefung.fehler)

  rows[pruefung.index] = pruefung.zeile

  // Fehlt eine Standardspalte im Kopf, wird sie ergaenzt statt ihren Wert stumm fallen zu lassen —
  // sonst verschwaende z.B. `geprueft_von` genau in dem Moment, in dem es gesetzt wird.
  const spalten = [...header]
  for (const s of STANDARD_SPALTEN) if (!spalten.includes(s)) spalten.push(s)

  await schreibeAtomar(PATHS.quellenRegister, serialisiereCsv(spalten, rows))

  let decisionsGeschrieben = false
  let hinweis = null
  const protokollpflichtig =
    pruefung.statusGeaendert &&
    (pruefung.statusNeu === 'CITABLE' || pruefung.statusNeu === 'VERWORFEN')
  if (protokollpflichtig) {
    decisionsGeschrieben = await ergaenzeDecisions({
      key: pruefung.keyNeu,
      statusAlt: pruefung.statusAlt,
      statusNeu: pruefung.statusNeu,
      grund,
    })
    if (!decisionsGeschrieben) {
      hinweis =
        'Die Entscheidung steht in der Notiz der Quelle, konnte aber nicht in ' +
        'projekt/decisions.md protokolliert werden: die Datei existiert nicht.'
    }
  }

  return { quelle: pruefung.zeile, decisionsGeschrieben, hinweis }
}
