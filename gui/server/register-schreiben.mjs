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
import fsSync from 'node:fs'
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

/**
 * Haengt eine Aufgabe hinten an die Schreib-Kette. Auch reine LESE-Aufgaben gehoeren hier hinein,
 * wenn sie den Zustand der Datei BEURTEILEN (Integritaetspruefung): sonst koennte die Pruefung
 * zwischen Lesen und Schreiben einer laufenden Korrektur hineinsehen und einen Zwischenstand als
 * Drift melden. Ein Fehler beendet die Serialisierung nicht (wie in runs.mjs).
 */
function inSchreibkette(fn) {
  const lauf = schreibKette.then(fn, fn)
  schreibKette = lauf.then(() => {}, () => {})
  return lauf
}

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
  // Die Kette umschliesst das ganze Lesen-Pruefen-Schreiben, nicht nur den Write: zwei Korrekturen
  // kurz hintereinander laesen sonst beide dieselbe alte Fassung.
  return inSchreibkette(() => fuehreKorrekturAus(eingabe))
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

// ---------------------------------------------------------------- Integritaet des Registers
/**
 * Warum es diesen Abschnitt gibt (Befund T-2 des echten Durchlaufs):
 *
 * Dieses Modul ist der EINE sichere Schreibweg — es gibt aber einen zweiten, den es nicht
 * kontrolliert: den der Agenten. `/scan-quellen` (Schritt 4) und die Statuswechsel aus
 * `/pruefe-quellen` schreiben das Register per rohem Write/Edit eines Modells, ohne
 * serialisiereCsv(). Beobachtet wurde dabei genau das, was ein solcher Weg erwarten laesst: Nach
 * einem Re-Scan standen 9 statt 10 Zeilen in der Datei, eine vom Menschen als VERWORFEN
 * bestaetigte Quelle war weg. Nichts hat Alarm geschlagen — validate-citations.py kann das gar
 * nicht bemerken, weil auf eine verworfene Quelle definitionsgemaess kein [@key] zeigt.
 *
 * Der Verlust laesst sich von hier aus nicht VERHINDERN (der Agent schreibt an diesem Modul
 * vorbei), aber er laesst sich unmoeglich still machen: Der Motor liest vor dem Lauf einen
 * Schnappschuss und vergleicht ihn nach dem Lauf. Was danach fehlt, wird benannt.
 *
 * Drei Regeln, die diesen Abschnitt formen:
 *   1. NICHTS WIRD ERFUNDEN (Grundgesetz 3). Die Pruefung schreibt nie zurueck. Sie zitiert
 *      hoechstens den Vorher-Stand, den der Server VOR dem Lauf selbst aus der Datei gelesen hat —
 *      das ist ein Beleg, keine Rekonstruktion. Ob die Zeile wieder ins Register gehoert,
 *      entscheidet der Mensch.
 *   2. KEIN GATE. Es wird nichts blockiert und kein Lauf als fehlgeschlagen markiert; die Pruefung
 *      meldet. Ein Gate, das gute Laeufe kaputtmacht, wird abgeschaltet statt repariert.
 *   3. KEIN FALSCHALARM AUF DEM NORMALWEG. Hinzugefuegte Zeilen (jeder Scan!), Statuswechsel und
 *      neue Notizen sind der Alltag und melden nichts. Gemeldet wird nur, was VERSCHWINDET oder
 *      strukturell kaputt ist.
 */

/**
 * Der Vergleichsstand: geparste Zeilen plus Kopf. Bewusst der Blick des LESERS (parseCsv), nicht
 * der rohe Text — verglichen wird, was der Rest des Systems in der Datei sieht. Genau da faellt
 * eine von einem unterminierten Anfuehrungszeichen verschluckte Zeile auf.
 */
export function registerSchnappschuss(text) {
  const { header, rows } = parseCsv(text || '')
  return { kopf: header, zeilen: rows, anzahl: rows.length }
}

/**
 * Schnappschuss vor dem Lauf — bewusst SYNCHRON. Der Motor nimmt ihn in starte(), und zwar in
 * demselben Zug, in dem er sich fuer den Lauf riegelt: ein await an dieser Stelle risse ein Fenster
 * auf, in dem ein zweiter Start durchschluepfen koennte. Die Datei ist klein und liegt lokal.
 * Fehlt sie (neues Projekt), ist die Antwort `null` = "kein Vorher-Stand, also keine Aussage".
 */
export function liesRegisterSchnappschussSync() {
  try {
    return registerSchnappschuss(fsSync.readFileSync(PATHS.quellenRegister, 'utf8'))
  } catch {
    return null
  }
}

/** Eine einzelne Zeile so, wie sie vor dem Lauf in der Datei stand (ohne Kopfzeile). */
function zeileAlsCsv(kopf, zeile) {
  const spalten = kopf && kopf.length ? kopf : Object.keys(zeile || {})
  const text = serialisiereCsv(spalten, [zeile])
  return text.slice(text.indexOf('\n') + 1).trimEnd()
}

/** "(Müller, 2021, Status GESCANNT)" — damit der Mensch die Quelle wiedererkennt, ohne die Datei zu oeffnen. */
function kurzbeschreibung(zeile) {
  const wer = [normalisiere(zeile?.autor), normalisiere(zeile?.jahr)].filter(Boolean).join(', ')
  const status = normalisiere(zeile?.status).toUpperCase()
  const teile = [wer, status ? `Status ${status}` : ''].filter(Boolean)
  return teile.length ? ` (${teile.join(', ')})` : ''
}

/**
 * Was hat sich zwischen zwei Schnappschuessen VERLOREN? Reine Funktion, kein I/O — die Regel steht
 * an einer Stelle und ist einzeln testbar.
 *
 * Ohne Vorher-Stand gibt es bewusst KEINE Befunde: Ein Register, das man vorher nicht gelesen hat,
 * laesst sich nicht beurteilen, und Raten waere hier dasselbe wie Erfinden.
 */
export function vergleicheRegister(vorher, nachher) {
  const befunde = []
  if (!vorher || !nachher) return befunde
  const vorherZeilen = vorher.zeilen || []
  const nachherZeilen = nachher.zeilen || []
  const keyVon = (z) => normalisiere(z?.key)

  // 1. Namentlich verschwundene Quellen — der Kern des Befundes.
  const jetzt = new Set(nachherZeilen.map(keyVon).filter(Boolean))
  let verschwunden = 0
  for (const z of vorherZeilen) {
    const key = keyVon(z)
    if (!key || jetzt.has(key)) continue
    verschwunden++
    befunde.push({
      art: 'zeile_verschwunden',
      schwere: 'ernst',
      key,
      zeileVorher: { ...z },
      csvVorher: zeileAlsCsv(vorher.kopf, z),
      text:
        `Die Quelle "${key}"${kurzbeschreibung(z)} stand vor diesem Lauf im Quellen-Register ` +
        `und fehlt jetzt.`,
    })
  }

  // 2. Zeilen ohne Schluessel koennen unter (1) nicht auffallen. Gezaehlt wird deshalb gegen die
  //    MINDEST-Zeilenzahl: jede Zeile von vorher, die nicht unter (1) gemeldet wurde, muss es noch
  //    geben. Hinzugekommene Zeilen erhoehen die Zahl nur — ein Scan loest das nie aus.
  const mindestens = vorherZeilen.length - verschwunden
  if (nachherZeilen.length < mindestens) {
    const anzahl = mindestens - nachherZeilen.length
    befunde.push({
      art: 'zeilen_fehlen',
      schwere: 'ernst',
      anzahl,
      text:
        `Im Quellen-Register fehlen ${anzahl} Zeile(n), die sich keiner benannten Quelle zuordnen ` +
        `lassen (vor dem Lauf: ${vorherZeilen.length} Zeilen, jetzt: ${nachherZeilen.length}).`,
    })
  }

  // 3. Doppelte Schluessel: nie legitim. Sie machen jede spaetere Korrektur unmoeglich
  //    (pruefeQuellenAenderung verweigert dann die Arbeit) und im Text waeren [@key] nicht mehr
  //    eindeutig zuzuordnen.
  const gesehen = new Set()
  const gemeldet = new Set()
  for (const z of nachherZeilen) {
    const key = keyVon(z)
    if (!key) continue
    if (gesehen.has(key) && !gemeldet.has(key)) {
      gemeldet.add(key)
      befunde.push({
        art: 'doppelter_schluessel',
        schwere: 'ernst',
        key,
        text: `Der Zitierschluessel "${key}" steht jetzt mehrfach im Quellen-Register.`,
      })
    }
    gesehen.add(key)
  }

  // 4. Ein Zeilenumbruch MITTEN in einem Feld ist die Handschrift des Verlusts aus (1): ein
  //    unterminiertes Anfuehrungszeichen in einer kommareichen Notiz zieht die naechste
  //    Registerzeile mit ins Feld. Der eigene Schreibweg erzeugt das nie (normalisiere() macht aus
  //    Umbruechen Leerzeichen) — es kann also nur von einem rohen Write stammen. Fuer sich allein
  //    ist es aber nur ein Verdacht (ein Agent DARF eine mehrzeilige Notiz schreiben, ohne dass
  //    etwas verloren geht), darum nur ein Hinweis. Zusammen mit (1) ist es die Erklaerung.
  for (const z of nachherZeilen) {
    const spalte = Object.keys(z || {}).find((s) => /[\r\n]/.test(String(z[s] ?? '')))
    if (!spalte) continue
    befunde.push({
      art: 'feld_mit_umbruch',
      schwere: 'hinweis',
      key: keyVon(z) || null,
      text:
        `In der Zeile "${keyVon(z) || '(ohne Schluessel)'}" steht ein Zeilenumbruch mitten im Feld ` +
        `"${spalte}". So sieht es aus, wenn zwei Registerzeilen zu einer verschmolzen sind.`,
    })
  }

  // 5. Eine weggefallene Spalte verschiebt die Bedeutung ALLER Werte dahinter, ohne dass die Datei
  //    kaputt aussieht.
  const kopfJetzt = new Set((nachher.kopf || []).map((s) => normalisiere(s)))
  const fehlendeSpalten = (vorher.kopf || [])
    .map((s) => normalisiere(s))
    .filter((s) => s && !kopfJetzt.has(s))
  if (fehlendeSpalten.length) {
    befunde.push({
      art: 'spalte_fehlt',
      schwere: 'ernst',
      spalten: fehlendeSpalten,
      text: `Im Quellen-Register fehlt jetzt die Spalte "${fehlendeSpalten.join('", "')}".`,
    })
  }

  return befunde
}

/**
 * Der Vergleich gegen die echte Datei — nach einem Lauf aufzurufen, nie waehrend einer laeuft.
 * Laeuft in der Schreib-Kette, damit er nie in eine halb ausgefuehrte menschliche Korrektur
 * hineinliest. Ohne Vorher-Schnappschuss: keine Aussage.
 */
export function pruefeRegisterDrift(vorher) {
  if (!vorher) return Promise.resolve([])
  return inSchreibkette(async () => {
    const text = await liesText(PATHS.quellenRegister)
    if (text === null) {
      return [
        {
          art: 'register_fehlt',
          schwere: 'ernst',
          text:
            'Das Quellen-Register (projekt/research/quellen-register.csv) war vor diesem Lauf da ' +
            'und ist jetzt nicht mehr auffindbar.',
        },
      ]
    }
    return vergleicheRegister(vorher, registerSchnappschuss(text))
  })
}

/**
 * Befunde als Klartext fuer die Oberflaeche — eine Nutzerin ohne Systemkenntnis muss daraus
 * ableiten koennen, was passiert ist und was jetzt ihre Aufgabe ist. Ausdruecklich steht dabei,
 * dass NICHTS automatisch repariert wurde: Die Entscheidung ueber eine Quelle ist menschlich.
 * `null`, wenn es nichts zu melden gibt (der Normalfall — dann bleibt die Oberflaeche still).
 */
export function beschreibeBefunde(befunde) {
  const liste = (befunde || []).filter(Boolean)
  if (!liste.length) return null
  const zeilen = liste.map((b) => {
    const beleg = b.csvVorher ? `\n  Stand vor dem Lauf: \`${b.csvVorher}\`` : ''
    return `- ${b.text}${beleg}`
  })
  const ernst = liste.some((b) => b.schwere === 'ernst')
  return [
    ernst
      ? '**⚠ Automatische Prüfung des Quellen-Registers: dabei ist etwas verloren gegangen.**'
      : '**⚠ Automatische Prüfung des Quellen-Registers: das sieht auffällig aus.**',
    ...zeilen,
    'Nichts wurde automatisch geändert oder wiederhergestellt. Bitte sieh in ' +
      'projekt/research/quellen-register.csv nach und trage den Eintrag von Hand wieder ein, ' +
      'falls er dort fehlt.',
  ].join('\n')
}
