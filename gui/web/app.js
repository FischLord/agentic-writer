/**
 * Cockpit-Client. Haelt eine WebSocket-Verbindung, rendert den Projektzustand und streamt den
 * Live-Verlauf des aktiven Laufs. Ziel: alles ueber diese Oberflaeche steuerbar, Fortschritt live
 * sichtbar — ohne je ins Dateisystem zu muessen.
 */

import { rendereKapitel, rendereBlockMarkdown, rendereCsvTabelle } from './render-markdown.mjs'
import { aggregiereHistorie, formatiereTokens } from './token-historie.mjs'

const $ = (id) => document.getElementById(id)
const el = (tag, cls, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}

let zustand = null // { projekt, runs }
let aktiverRun = null // Lauf, der laeuft oder an einem Tor wartet (autoritativ, aus 'zustand'-Broadcast)
// Welche Kapitel haben ihre Unterkapitel-Liste eingeklappt. Modul-Ebene, damit die Wahl den
// haeufigen Neu-Render bei jedem 'zustand'-Broadcast ueberlebt (sonst klappte die Liste bei jedem
// WS-Update wieder auf). Key = Kapitelnummer.
const eingeklappteKapitel = new Set()
// Optimistischer Platzhalter zwischen erfolgreichem Start-POST und dem naechsten autoritativen Signal:
// der Server broadcastet 'zustand' NUR bei 'ende'/'tor'/'lauf_ende'/'abgebrochen' -- bei einem langen
// Lauf (z. B. /kapitel mit mehreren Subagenten) faende ohne dies ueber Minuten kein Update statt und
// die Kopfzeilen-Anzeige waere die ganze Laufzeit ueber unsichtbar (Testlauf-Befund).
let lokalerLauf = null // { id, titel } oder null
let sitzungTokens = { input: 0, output: 0 }
// Nur zwischen "Chat-Nachricht gesendet" und dem ersten echten Fortschritts-/Text-Ereignis true --
// die Buehne zeigte in diesem Fenster bisher nur das generische "arbeitet ..." ohne jeden Bezug zur
// gerade gesendeten Nachricht. Der Nutzer hielt das faelschlich fuer einen Bug ("Fenster schliesst
// sich, ich komme nicht weiter"), weil die Tor-Box beim Zurueckfallen auf LAEUFT bewusst verschwindet
// und im Hauptwidget nichts an die Nachricht erinnerte (Testlauf-Befund, zweite Sitzung).
let chatGeradeGesendet = false

// ---------------------------------------------------------------- WebSocket

let ws = null
// Reconnect-Protokoll (gemeinsam mit engine.mjs/index.mjs): jedes Verlaufs-Ereignis eines Laufs
// traegt eine pro Lauf monoton steigende seq (Reset auf 1 bei jedem neuen Lauf/jeder neuen runId).
// letzteSeq haelt die hoechste bereits verarbeitete seq -- aber nur bezogen auf letzteSeqRunId, den
// Lauf, zu dem dieser Zaehlerstand gehoert. Ohne diesen Bezug wuerden die ersten Ereignisse eines
// NEUEN Laufs (seq beginnt wieder bei 1) faelschlich als Duplikate des VORIGEN Laufs verworfen --
// die Live-Ansicht bliebe leer. Bei einem runId-Wechsel wird letzteSeq daher zuerst zurueckgesetzt,
// bevor die seq-Dedup-Pruefung greift. So bleiben Reload-Nachspielen (verlauf-historie) und
// Live-Broadcast idempotent, unabhaengig von der Reihenfolge, in der sie eintreffen.
let letzteSeq = -1
let letzteSeqRunId = null
// Nur direkt nach einem (Re-)Connect true, bis das erste Live-Signal (lauf-Ereignis oder
// verlauf-historie) dieser Verbindung eintraf. Unterscheidet "wir haben den vorigen Lauf luecken-
// los live verfolgt" von "wir sind gerade erst (wieder) verbunden und wissen es nicht" -- siehe
// die Cleanup-Regel im 'zustand'-Handler unten.
let frischNachVerbindungsaufbau = true
function verbinde() {
  ws = new WebSocket(`ws://${location.host}/ws`)
  ws.onopen = () => {
    $('verbindung').hidden = true
    // Frischer Connect (auch nach Serverneustart): der Zaehlerstand des vorigen Laufs gilt nicht
    // mehr, falls kein 'verlauf-historie' mehr folgt (z. B. kein wartendes Tor). Ohne diesen Reset
    // wuerde ein neuer Lauf mit seq ab 1 gegen einen alten Hochwasserstand geprueft und verworfen.
    letzteSeq = -1
    letzteSeqRunId = null
    frischNachVerbindungsaufbau = true
  }
  ws.onclose = () => {
    $('verbindung').hidden = false
    setTimeout(verbinde, 1500)
  }
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.kanal === 'zustand') {
      const vorherigerRunId = aktiverRun ? aktiverRun.id : null
      zustand = { projekt: m.projekt, runs: m.runs }
      renderAlles()
      // War der zuvor aktive Lauf waehrend einer Verbindungstrennung zu Ende gegangen (nicht mehr
      // LAEUFT/WARTET_AUF_TOR), ist sein Live-Verlauf unvollstaendig -- das Ende kam nie an, weil
      // die Verbindung weg war. Nicht als angebrochenen Rest unter "Bereit" stehenlassen.
      if (vorherigerRunId) {
        const nochAktiv = zustand.runs.some(
          (r) => r.id === vorherigerRunId && (r.zustand === 'LAEUFT' || r.zustand === 'WARTET_AUF_TOR'),
        )
        // NUR raeumen, wenn wir seit dem letzten (Re-)Connect noch KEIN Live-Signal fuer den vorigen
        // Lauf gesehen haben (frischNachVerbindungsaufbau) -- sonst kam sein Ende gerade eben live
        // ueber den 'lauf'-Kanal an (inkl. der fertigen "Schritt fertig"-Zeile), und dieser
        // zustand-Broadcast ist nur die Bestaetigung, keine Luecke. Ohne diese Unterscheidung blitzt
        // ein normal (durchgehend verbunden) beendeter Lauf nur kurz auf und wird sofort wieder
        // geleert, sobald der Server nach jedem Laufende ohnehin einen 'zustand'-Broadcast schickt
        // (Testlauf-Befund: "Endscreen blitzt nur kurz auf").
        if (!nochAktiv && frischNachVerbindungsaufbau) {
          verlaufPuffer.length = 0
          verlaufPufferRunId = null
          $('verlauf').innerHTML = ''
          renderBuehne()
        }
      }
      // Eine 'zustand'-Momentaufnahme ist immer autoritativ: der lokale Optimismus (Klick schon
      // gesendet, WS-Bestaetigung/Terminal-Ereignis aber noch nicht angekommen) hat damit ausgedient.
      lokalerLauf = null
      renderLaufAnzeige()
    } else if (m.kanal === 'lauf') {
      // Ein Live-Ereignis traf ein -- ab jetzt gilt der aktuell verfolgte Lauf als luecken- los
      // beobachtet, bis zum naechsten (Re-)Connect (s. frischNachVerbindungsaufbau oben).
      frischNachVerbindungsaufbau = false
      // Gehoert das Ereignis zu einer ANDEREN runId als der zuletzt verfolgten, ist der
      // Hochwasserstand letzteSeq der eines fremden (vermutlich vorigen) Laufs -- zuruecksetzen,
      // bevor die Dedup-Pruefung greift. seq faengt pro Lauf wieder bei 1 an.
      if (m.runId != null && m.runId !== letzteSeqRunId) {
        letzteSeq = -1
        letzteSeqRunId = m.runId
      }
      // Reconnect-Dedupe: ein Live-Ereignis wird nur angewendet, wenn seine seq groesser ist als
      // die zuletzt verarbeitete (sonst Duplikat, z. B. schon per verlauf-historie nachgespielt).
      if (typeof m.seq === 'number') {
        if (m.seq <= letzteSeq) return
        letzteSeq = m.seq
      }
      verarbeiteLaufEreignis(m)
    } else if (m.kanal === 'verlauf-historie') {
      // Nach (Re)Connect: bisherigen Verlauf des aktiven Laufs nachspielen, damit ein Reload
      // mitten im Lauf den Live-Verlauf nicht verliert. letzteSeq wird auf das hoechste seq der
      // Historie gesetzt (bzw. -1 wenn leer), damit anschliessende Live-Ereignisse korrekt
      // dedupliziert werden. Auch hier gilt: gehoert die Historie zu einer anderen runId als
      // zuvor verfolgt, zaehlt nur ihr eigener Hochwasserstand -- letzteSeqRunId entsprechend setzen.
      verlaufPuffer.length = 0
      verlaufPufferRunId = m.runId != null ? m.runId : null
      $('verlauf').innerHTML = ''
      letzteSeq = -1
      letzteSeqRunId = m.runId != null ? m.runId : null
      frischNachVerbindungsaufbau = false
      for (const ev of m.ereignisse) {
        if (typeof ev.seq === 'number' && ev.seq > letzteSeq) letzteSeq = ev.seq
        verarbeiteLaufEreignis({ ...ev, kanal: 'lauf', runId: m.runId })
      }
      aktualisiereLadeanzeige() // deckt den Fall einer leeren Historie ab (Schleife hat sonst nie aufgerufen)
    }
  }
}

async function api(pfad, body) {
  const opt = body
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
    : {}
  const r = await fetch(pfad, opt)
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.fehler || `Fehler ${r.status}`)
  return j
}

// ---------------------------------------------------------------- Rendern: Cockpit

function renderAlles() {
  if (!zustand) return
  const p = zustand.projekt
  aktiverRun = zustand.runs.find(
    (r) => r.zustand === 'LAEUFT' || r.zustand === 'WARTET_AUF_TOR',
  ) || null

  renderKopf(p)
  renderAbgleich(p.abgleich)
  renderNaechsterSchritt(p)
  renderTore(p.status.tore)
  renderSetup(p.setup, p.status, p.cslEmpfehlung)
  renderKapitel(p)
  renderQuellen(p.quellen)
  renderQuellenAktionen(p)
  renderDokumente(p)
  renderBuehne()
  renderLaufAnzeige()
}

/**
 * Durchgaengig sichtbarer "laeuft gerade"-Hinweis im Kopf (sticky) -- der bisherige einzige Hinweis
 * stand nur im Fliesstext der Naechster-Schritt-Karte und war leicht zu uebersehen (Testlauf-
 * Befund). Zeigt auch optimistisch "wird gestartet", solange ein Klick auf einen Aktions-Knopf noch
 * auf die Server-/WS-Bestaetigung wartet (behebt zugleich das fehlende Sofort-Feedback beim Klick).
 */
function renderLaufAnzeige() {
  const box = $('lauf-anzeige')
  const text = $('lauf-anzeige-text')
  if (aktiverRun) {
    box.hidden = false
    text.textContent = aktiverRun.zustand === 'WARTET_AUF_TOR'
      ? `wartet: „${aktiverRun.titel}"`
      : `läuft: „${aktiverRun.titel}"`
  } else if (lokalerLauf) {
    box.hidden = false
    text.textContent = `läuft: „${lokalerLauf.titel}"`
  } else if (aktionLaeuft) {
    box.hidden = false
    text.textContent = 'wird gestartet …'
  } else {
    box.hidden = true
  }
}

function renderKopf(p) {
  const phaseText = {
    SETUP: 'Einrichtung', FRAGE: 'Forschungsfrage', GLIEDERUNG: 'Gliederung',
    RECHERCHE: 'Recherche', KAPITEL: 'Kapitel schreiben', ABSCHLUSS: 'Abschluss',
  }
  const ph = p.status.phase
  $('kopf-phase').textContent = ph
    ? `Phase: ${phaseText[ph] || ph}`
    : 'Phase: unklar (status.md nicht lesbar)'
}

function renderAbgleich(abgleich) {
  const box = $('abgleich')
  box.innerHTML = ''
  if (!abgleich || !abgleich.length) {
    box.hidden = true
    return
  }
  box.hidden = false
  // Mehrere offene Rueckfragen (typischerweise aus vorgaben.md) gesammelt statt einzeln beantworten
  // (E-4, Testlauf-Befund: "Klären" oeffnete je Frage einen eigenen Lauf, der die Ansicht wegraeumte).
  // Erscheint erst ab der zweiten offenen Frage -- bei genau einer bleibt der bestehende Einzel-Weg
  // (Klären direkt in der Zeile) unveraendert die einzige, einfachere Option.
  const entscheidungen = abgleich.filter((a) => a.art === 'entscheidung')
  if (entscheidungen.length >= 2) {
    const sammel = el('div', 'abgleich-sammel')
    sammel.append(el('span', null, `${entscheidungen.length} offene Rückfragen warten auf deine Entscheidung.`))
    const sammelBtn = el('button', 'tat', 'Alle gemeinsam beantworten')
    sammelBtn.onclick = () => oeffneSammelKlaerung(entscheidungen)
    sammel.append(sammelBtn)
    box.append(sammel)
  }
  const marken = { fehler: '⚠ Problem', warnung: '⚠ Achtung', hinweis: 'ℹ Hinweis', lesefehler: 'ℹ Hinweis', entscheidung: '● Entscheidung nötig' }
  for (const a of abgleich) {
    const z = el('div', `abgleich-zeile ${a.art}`)
    z.append(el('span', 'marke', marken[a.art] || 'ℹ'))
    const t = el('span', null, a.text)
    z.append(t)
    if (a.aktion) {
      const btn = el('button', 'tat', 'Jetzt sichten')
      btn.onclick = () => aktion({ was: a.aktion }, btn)
      z.append(btn)
    } else if (a.art === 'entscheidung') {
      // Offene Rueckfrage aus einem Dokument (z.B. vorgaben.md, s. findeOffenePunkte serverseitig).
      // "Datei ansehen" allein liess offen, WIE die Frage geklaert wird -- vorgaben hat kein Tor und
      // keinen Chat-Ausweg fuer beendete Laeufe (Nutzer-Befund: "sehr viele Entscheidung-noetig-
      // Fenster, keine Ahnung wo ich was entscheiden kann"). "Klären" beantwortet sie direkt hier.
      const knoepfe = el('div', 'abgleich-knoepfe')
      const ansehenBtn = el('button', 'tat', 'Datei ansehen')
      ansehenBtn.onclick = () => zeigeDatei(a.pfad, a.text)
      knoepfe.append(ansehenBtn)
      const klaerenBtn = el('button', 'tat', 'Klären')
      klaerenBtn.onclick = () => oeffneKlaerung(z, a)
      knoepfe.append(klaerenBtn)
      z.append(knoepfe)
    } else if (a.pfad) {
      const btn = el('button', 'tat', 'Datei ansehen')
      btn.onclick = () => zeigeDatei(a.pfad, a.text)
      z.append(btn)
    }
    box.append(z)
  }
}

/** Klappt ein kleines Antwortformular direkt in der Banner-Zeile auf -- die offene Frage steht
 * bereits im Zeilentext, ein eigenes Overlay waere hier nur ein zusaetzlicher Umweg. */
function oeffneKlaerung(zeile, a) {
  if (zeile.querySelector('.klaerung-form')) return // schon offen
  const form = el('div', 'klaerung-form')
  const feld = el('textarea', 'klaerung-eingabe')
  feld.rows = 2
  feld.placeholder = 'Deine Antwort/Entscheidung …'
  form.append(feld)
  const knoepfe = el('div', 'klaerung-knoepfe')
  const absenden = el('button', 'knopf knopf-primaer', 'Absenden')
  absenden.onclick = () => {
    const antwort = feld.value.trim()
    if (!antwort) return
    aktion({ was: 'vorgaben-klaeren', frage: a.text, antwort })
    form.remove()
  }
  const abbrechen = el('button', 'knopf knopf-still', 'Abbrechen')
  abbrechen.onclick = () => form.remove()
  knoepfe.append(absenden, abbrechen)
  form.append(knoepfe)
  zeile.append(form)
  feld.focus()
}

/**
 * Sammel-Weg fuer 2+ offene Rueckfragen (E-4, Testlauf-Befund): EIN Formular mit einem Feld je Frage
 * (die konkrete Rueckfrage steht als Label darueber), EINMAL absenden. Die Server-Aktion nimmt weiter
 * genau EIN frage/antwort-Paar entgegen (bewusste Entscheidung des Leads, aktionen.mjs/index.mjs
 * bleiben unveraendert) -- die einzelnen Antworten werden deshalb hier zu einer kombinierten, klar
 * zuordenbaren Nachricht zusammengefasst und als EIN Lauf verschickt.
 */
function oeffneSammelKlaerung(entscheidungen) {
  const box = $('sammel-klaerung-felder')
  box.innerHTML = ''
  for (const a of entscheidungen) {
    const feld = el('div', 'sammel-klaerung-feld')
    feld.append(el('label', null, a.text))
    const ta = el('textarea', 'tor-kommentar')
    ta.rows = 2
    ta.placeholder = 'Deine Antwort/Entscheidung …'
    ta.dataset.frage = a.text
    feld.append(ta)
    box.append(feld)
  }
  oeffneOverlay('sammel-klaerung-overlay', null)
}
$('sammel-klaerung-absenden').onclick = () => {
  const felder = [...$('sammel-klaerung-felder').querySelectorAll('textarea')]
  // Alle Fragen muessen beantwortet sein -- ein absichtlich unbeantwortetes Feld waere sonst leicht
  // zu uebersehen (kein separater Lauf pro Frage mehr, der das noch einzeln anmahnen wuerde).
  const unbeantwortet = felder.find((ta) => !ta.value.trim())
  if (unbeantwortet) {
    unbeantwortet.focus()
    return
  }
  const antwort = felder
    .map((ta, i) => `Frage ${i + 1}: ${ta.dataset.frage}\nAntwort: ${ta.value.trim()}`)
    .join('\n\n')
  const frage = `${felder.length} offene Rückfragen aus vorgaben.md`
  schliesseOverlay('sammel-klaerung-overlay')
  aktion({ was: 'vorgaben-klaeren', frage, antwort }, $('sammel-klaerung-absenden'))
}
$('sammel-klaerung-abbrechen').onclick = () => schliesseOverlay('sammel-klaerung-overlay')
$('sammel-klaerung-schliessen').onclick = () => schliesseOverlay('sammel-klaerung-overlay')
$('sammel-klaerung-overlay').onclick = (e) => {
  if (e.target === $('sammel-klaerung-overlay')) schliesseOverlay('sammel-klaerung-overlay')
}

/**
 * "Was ist als Naechstes dran?" — die wichtigste Karte fuer Nicht-Informatiker. Leitet den Nutzer
 * durch den Workflow, damit er nie ueberlegen muss, welchen Knopf er als Naechstes braucht.
 */
function renderNaechsterSchritt(p) {
  const txt = $('naechster-schritt-text')
  const knopfBox = $('naechster-schritt-knopf')
  knopfBox.innerHTML = ''

  if (aktiverRun) {
    txt.textContent =
      aktiverRun.zustand === 'WARTET_AUF_TOR'
        ? `„${aktiverRun.titel}" wartet auf deine Entscheidung. Sieh in der Mitte nach.`
        : `„${aktiverRun.titel}" läuft gerade. Du kannst live zusehen.`
    return
  }

  const s = p.setup
  const tore = Object.fromEntries(p.status.tore.map((t) => [t.nummer, t.freigegeben]))
  let empf = null

  // Stilprofil ist laut CLAUDE.md kein Tor und keine Voraussetzung (starteForschungsfrage() haengt
  // serverseitig nicht davon ab) -- die Empfehlung darf hier also NIE zurueck zu "Stilprofil
  // erstellen" springen, sobald TOR 1 schon freigegeben ist. Sonst reisst der Skip-Knopf unten
  // (stilNochOffen) eine bereits genehmigte Forschungsfrage wieder auf, weil dieselbe Empfehlung
  // "was: 'forschungsfrage'" erneut aktiviert wird (Testlauf-Befund).
  if (!s.vorgaben) empf = { text: 'Lade zuerst den Leitfaden deiner Hochschule hoch, dann lese ich die Vorgaben daraus ein.', upload: { kind: 'leitfaden', text: 'Leitfaden hochladen', accept: '.pdf,.docx,.md,.txt,.odt', multiple: true } }
  else if (!tore[1] && !s.stilprofil && !(s.stilreferenzen || []).length) empf = { text: 'Hinterlege 2–3 eigene frühere Texte, damit der spätere Text nach dir klingt.', upload: { kind: 'stilreferenz', text: 'Eigene Texte hochladen', accept: '.pdf,.docx,.md,.txt,.odt', multiple: true } }
  else if (!tore[1] && !s.stilprofil) empf = { text: 'Deine Texte liegen bereit. Jetzt kann ich dein Stilprofil erstellen.', was: 'stilprofil', label: 'Stilprofil erstellen' }
  else if (!tore[1]) empf = { text: 'Als Erstes: deine Forschungsfrage. Erst die Frage, dann die Struktur.', was: 'forschungsfrage', label: 'Forschungsfrage beginnen', overlay: 'thema' }
  else if (!tore[2]) empf = { text: 'Die Frage steht. Jetzt die grobe Gliederung entwerfen.', was: 'gliederung', label: 'Gliederung entwerfen' }
  // Vor der eigentlichen Suche: Suchstrings und Datenbanken/Plattformen (z.B. Google Scholar)
  // vorschlagen lassen, statt den Nutzer ohne Anhaltspunkt auf die PDF-Suche zu schicken (Testlauf-
  // Befund, zweite Sitzung: Recherche-Thema war im Cockpit kaum sichtbar). Nicht blockierend -- wer
  // schon weiss, wonach er sucht, kann trotzdem direkt rechts hochladen.
  else if (!p.setup.suchauftraege) empf = { text: 'Lass dir Suchstrings und passende Datenbanken (z. B. Google Scholar) vorschlagen, bevor du selbst suchst.', was: 'rechercheplan', label: 'Sucheaufträge erstellen' }
  else if (p.quellen.anzahlDateien === 0) empf = { text: 'Lade jetzt echte PDFs zu deinem Thema hoch (rechts) und sichte sie.', was: null, label: null }
  else if (p.quellen.verwaisteDateien.length) empf = { text: `${p.quellen.verwaisteDateien.length} neue PDF(s) warten auf die Sichtung.`, was: 'scan-quellen', label: 'Quellen sichten' }
  else if (p.quellen.citable === 0) empf = { text: 'Prüfe die gesichteten Quellen auf Zitierfähigkeit.', was: 'pruefe-quellen', label: 'Quellen prüfen' }
  else {
    const naechstesKapitel = naechstesOffenesKapitel(p)
    if (naechstesKapitel) empf = { text: `Bereit für Kapitel ${naechstesKapitel}. Der Planer legt zuerst einen Argumentationsplan vor (TOR 3).`, was: 'kapitel', nummer: naechstesKapitel, label: `Kapitel ${naechstesKapitel} beginnen` }
    else empf = { text: 'Alle Kapitel freigegeben. Einleitung und Fazit zuletzt, dann die Endfassung bauen.', was: 'build-final', label: 'Endfassung bauen' }
  }

  // Text und Knopf kommen bewusst BEIDE aus derselben berechneten Empfehlung (empf), nie aus dem
  // freien status.md-Text: der wird von einem Agenten geschrieben und kann eine ganz andere
  // Handlung beschreiben als der Knopf darunter tatsaechlich ausloest (Befund 2, Frontend-Review) —
  // status.md kann hier "luegen" (siehe CLAUDE.md), ohne dass ein Abgleich-Banner das faengt.
  txt.textContent = empf.text
  if (empf.upload) {
    // Der naechste Schritt ist ein Datei-Upload -> echter Hochlade-Knopf, kein Schein-Klick.
    const lbl = uploadKnopf(empf.upload.text, empf.upload.kind, empf.upload.accept, { multiple: empf.upload.multiple })
    lbl.className = 'knopf knopf-primaer'
    knopfBox.append(lbl)
  } else if (empf.label) {
    const btn = el('button', 'knopf knopf-primaer', empf.label)
    btn.onclick = () => {
      if (empf.overlay === 'thema') return oeffneThema()
      aktion({ was: empf.was, nummer: empf.nummer }, btn)
    }
    knopfBox.append(btn)
  }

  // Stilprofil ist laut CLAUDE.md kein Tor (starteForschungsfrage() haengt serverseitig nicht davon
  // ab) -- im Cockpit aber faktisch erzwungen, weil dies die einzige Stelle ist, die das
  // Forschungsfrage-Overlay oeffnet. Ein Ausweg direkt hier, statt den Zwang ganz aufzuheben: wer
  // (noch) keine eigenen Textproben hat, kommt trotzdem weiter und kann das Stilprofil ueber die
  // Einrichtung-Karte jederzeit nachholen.
  const stilNochOffen = empf.was === 'stilprofil' || (empf.upload && empf.upload.kind === 'stilreferenz')
  if (stilNochOffen) {
    const ueberspringen = el('button', 'knopf knopf-still', 'Überspringen, später nachholen')
    ueberspringen.onclick = () => oeffneThema()
    knopfBox.append(ueberspringen)
  }
}

function naechstesOffenesKapitel(p) {
  const soll = p.gliederung.kapitel.map((k) => k.nummer).filter(Boolean).sort((a, b) => a - b)
  if (!soll.length) return null
  const freigegeben = new Set(
    p.status.kapitel
      .filter((k) => k.freigegeben && !['—', '-', ''].includes(k.freigegeben))
      .map((k) => Number(/(\d+)/.exec(k.kapitel)?.[1]))
      .filter(Number.isFinite),
  )
  return soll.find((n) => !freigegeben.has(n)) || null
}

function renderTore(tore) {
  const ol = $('tore')
  ol.innerHTML = ''
  const namen = { 1: 'Forschungsfrage', 2: 'Gliederung', 3: 'Argumentationspläne', 4: 'Kapitelfreigaben' }
  for (let n = 1; n <= 4; n++) {
    const t = tore.find((x) => x.nummer === n) || { nummer: n, freigegeben: false }
    const wartet = aktiverRun && aktiverRun.tor === n && aktiverRun.zustand === 'WARTET_AUF_TOR'
    const li = el('li', t.freigegeben ? 'frei' : wartet ? 'wartet' : '')
    li.append(el('span', 'marke', t.freigegeben ? '✓' : String(n)))
    li.append(el('span', 'tor-text', `TOR ${n}: ${namen[n]}`))
    if (t.datum) li.append(el('span', 'tor-datum', t.datum))
    else if (wartet) li.append(el('span', 'tor-datum', 'wartet auf dich'))
    ol.append(li)
  }
}

/** Ein Datei-Hochlade-Knopf als <label> — versteckt ein file-input dahinter. */
function uploadKnopf(text, kind, accept, { multiple = false } = {}) {
  const label = el('label', 'tat', text)
  const inp = el('input')
  inp.type = 'file'
  inp.accept = accept
  inp.multiple = multiple
  // sr-only statt hidden: bleibt im Tab-Fokus und fuer Screenreader erreichbar.
  inp.className = 'sr-only'
  inp.onchange = () => {
    // label als ausloeser: der Erfolgs-/Fehlerhinweis (E-1) erscheint direkt daneben, nicht nur
    // stillschweigend oder per alert() im Fehlerfall.
    if (inp.files && inp.files.length) ladeHoch(kind, inp.files, label)
  }
  label.append(inp)
  return label
}

function renderSetup(setup, status, cslEmpfehlung) {
  const ul = $('setup')
  ul.innerHTML = ''
  // Reihenfolge = Abhaengigkeit: erst Leitfaden hochladen, dann einlesen; erst Textproben, dann Profil.
  const punkte = [
    {
      key: 'vorgaben',
      text: 'Hochschul-Vorgaben eingelesen',
      // Zwei Schritte an einem Punkt: Leitfaden hochladen, dann einlesen.
      upload: { kind: 'leitfaden', text: '+ Leitfaden', accept: '.pdf,.docx,.md,.txt,.odt', multiple: true },
      was: 'vorgaben',
      label: 'Einlesen',
    },
    {
      key: 'stilprofil',
      text: 'Stilprofil erstellt',
      hinweis: 'Braucht 2–3 eigene frühere Texte.',
      upload: { kind: 'stilreferenz', text: '+ Eigener Text', accept: '.pdf,.docx,.md,.txt,.odt', multiple: true, zaehler: 'stilreferenzen' },
      was: 'stilprofil',
      label: 'Erstellen',
    },
    {
      key: 'csl',
      text: 'Zitierstil (CSL) hinterlegt',
      // Aus vorgaben.md ausgelesene Empfehlung anzeigen (falls vorhanden), statt den Nutzer die
      // eigene Angabe des Systems selbst wiederfinden zu lassen (Testlauf-Befund).
      hinweis: cslEmpfehlung ? `Empfehlung aus vorgaben.md: ${cslEmpfehlung}` : null,
      upload: { kind: 'csl', text: '+ CSL-Datei', accept: '.csl' },
    },
    { key: 'referenceDocx', text: 'Word-Vorlage (optional, Hochschul-Look)', optional: true, upload: { kind: 'referenz', text: '+ Word-Vorlage', accept: '.docx' } },
  ]
  // Optionale Punkte (Word-Vorlage) zaehlen nicht zur Vollstaendigkeit.
  const alleFertig = punkte.filter((p) => !p.optional).every((p) => setup[p.key])
  $('setup-karte').style.display = alleFertig && status.phase !== 'SETUP' ? 'none' : ''
  for (const p of punkte) {
    const erledigt = !!setup[p.key]
    const li = el('li', erledigt ? 'erledigt' : 'offen')
    li.append(el('span', 'haken', erledigt ? '✓' : '○'))
    // Label und Hinweis/Zaehler stehen als eigene Zeilen in EINER Spalte (.checkliste-info) --
    // vorher war der Hinweis ein Inline-Kind desselben Textknotens und brach mitten im Fliesstext
    // um, statt sauber als zweite Zeile darunterzustehen.
    const info = el('div', 'checkliste-info')
    info.append(el('div', null, p.text))
    if (!erledigt && p.upload && p.upload.zaehler) {
      const n = (setup[p.upload.zaehler] || []).length
      if (n) info.append(el('div', 'kapitel-meta', `${n} abgelegt`))
      else if (p.hinweis) info.append(el('div', 'kapitel-meta', p.hinweis))
    } else if (!erledigt && p.hinweis) {
      // Punkte ohne Datei-Zaehler (z.B. CSL) hatten bisher NIE einen Hinweis gezeigt, weil er an
      // die Zaehler-Bedingung oben gekoppelt war.
      info.append(el('div', 'kapitel-meta', p.hinweis))
    }
    li.append(info)
    if (!erledigt) {
      // Upload-Feld und Aktions-Knopf stehen in EINER Spalte mit fester Breite (.checkliste-aktionen)
      // -- vorher waren es lose Geschwister mit je eigener, vom Text abhaengiger Breite.
      const aktionen = el('div', 'checkliste-aktionen')
      if (p.upload) {
        aktionen.append(uploadKnopf(p.upload.text, p.upload.kind, p.upload.accept, { multiple: p.upload.multiple }))
      }
      // CSL-Auswahl zusaetzlich als durchsuchbares Dropdown statt nur manuellem Upload (baut auf
      // der Empfehlung aus vorgaben.md auf, s. cslEmpfehlung) -- der Upload bleibt als Ausweg
      // bestehen, falls der lokale Stil-Index fehlt oder ein ungewoehnlicher Stil gebraucht wird.
      if (p.key === 'csl') {
        const suchBtn = el('button', 'tat', 'Suchen')
        suchBtn.onclick = () => oeffneCslSuche()
        aktionen.append(suchBtn)
      }
      // Aktions-Knopf (Einlesen/Erstellen). Bei Abhaengigkeit erst freigeben, wenn Voraussetzung da.
      if (p.was) {
        const bereit =
          p.key === 'stilprofil' ? (setup.stilreferenzen || []).length > 0 : true
        const btn = el('button', 'tat', p.label)
        btn.disabled = !bereit
        if (!bereit) btn.title = 'Zuerst mindestens einen eigenen Text hochladen.'
        btn.onclick = () => aktion({ was: p.was }, btn)
        aktionen.append(btn)
      }
      li.append(aktionen)
    }
    // Abgelegte Dateien dieser Kategorie mit Loeschen-Knopf (E-1) -- bewusst UNABHAENGIG von
    // "erledigt": wer z.B. die Vorgaben schon eingelesen hat, muss trotzdem noch sehen koennen,
    // welcher Leitfaden dafuer abgelegt ist, und ihn bei Bedarf entfernen.
    if (p.upload) {
      const dateienBox = el('div', 'upload-dateien')
      dateienBox.dataset.kind = p.upload.kind
      li.append(dateienBox)
      renderUploadListe(dateienBox, p.upload.kind)
    }
    ul.append(li)
  }
}

function renderKapitel(p) {
  const box = $('kapitel-liste')
  box.innerHTML = ''
  const soll = p.gliederung.kapitel
  if (!soll.length) {
    box.append(el('p', 'kapitel-meta', 'Erscheint, sobald die Gliederung freigegeben ist.'))
    return
  }
  const dateien = new Map(p.kapitelDateien.map((k) => [k.nummer, k]))
  const statusZeilen = new Map(
    p.status.kapitel.map((k) => [Number(/(\d+)/.exec(k.kapitel)?.[1]), k]),
  )
  for (const k of soll) {
    const datei = dateien.get(k.nummer)
    const sz = statusZeilen.get(k.nummer) || {}
    // Unterkapitel aus den ##/###-Ueberschriften der Kapiteldatei (parseUnterkapitel serverseitig);
    // nur eine Anzeige, kein eigenes Konzept. Aeltere Zustaende ohne das Feld: als "keine" behandeln.
    const unterkapitel = (datei && datei.unterkapitel) || []
    const hatUnter = unterkapitel.length > 0
    const zeile = el('div', 'kapitel-zeile')
    // Einklapp-Dreieck an der Kapitelzeile: klappt die Unterkapitel-Liste ein/aus. Immer gerendert
    // (leer, wenn es keine Unterkapitel gibt), damit die Kapitelnummern buendig untereinander bleiben.
    let unterliste = null
    const einklapp = el('span', 'kapitel-einklapp' + (hatUnter ? '' : ' leer'))
    if (hatUnter) {
      einklapp.textContent = eingeklappteKapitel.has(k.nummer) ? '▸' : '▾'
      einklapp.title = 'Unterkapitel ein-/ausklappen'
      einklapp.onclick = () => {
        const einklappen = !eingeklappteKapitel.has(k.nummer)
        if (einklappen) eingeklappteKapitel.add(k.nummer)
        else eingeklappteKapitel.delete(k.nummer)
        if (unterliste) unterliste.style.display = einklappen ? 'none' : ''
        einklapp.textContent = einklappen ? '▸' : '▾'
      }
    }
    zeile.append(einklapp)
    zeile.append(el('span', 'kapitel-nr', String(k.nummer)))
    const info = el('div', 'kapitel-info')
    // Primaere Bezeichnung ist der kurze Arbeitstitel aus der Kapitelstruktur-Tabelle, wenn
    // vorhanden -- der volle Roter-Faden-Satz brach in Sidebar, TOR-Liste und Dialogtiteln auf
    // 1-2 Zeichen ab (Befund 5, Frontend-Review). Der Satz bleibt als Tooltip abrufbar.
    const titelAnzeige = k.titelKurz || k.titel
    const titelEl = el('div', 'kapitel-titel', titelAnzeige)
    if (k.titelKurz) titelEl.title = k.titel
    info.append(titelEl)
    let meta
    if (datei) {
      meta = `${datei.woerter} Wörter · ${datei.anker.length} Belege`
      // "fertig"-Signal pro Kapitel (Variante B: hat Text unter der Ueberschrift). Bewusst als
      // "mit Text" beschriftet statt "fertig": Text heisst nicht TOR-4-geprueft (siehe STATUS 6.8).
      if (hatUnter) {
        const mitText = unterkapitel.filter((u) => u.hatText).length
        meta += ` · ${mitText}/${unterkapitel.length} mit Text`
      }
    } else {
      meta = sz.claimPlan && !['—', '-', ''].includes(sz.claimPlan) ? 'Plan liegt vor' : 'noch nicht begonnen'
    }
    info.append(el('div', 'kapitel-meta', meta))
    zeile.append(info)
    // Punkte + Aktions-Knoepfe als EINE Gruppe (.kapitel-aktionen): so wandert bei Platzmangel
    // die ganze Gruppe gemeinsam in die naechste Zeile statt Titel/Wortzahl zu zerquetschen
    // (vorher standen Punkte und Knoepfe als lose Geschwister direkt in .kapitel-zeile).
    const aktionen = el('div', 'kapitel-aktionen')
    // Vier Punkte = Plan / geschrieben / geprüft / freigegeben
    const punkte = el('div', 'kapitel-punkte')
    const an = (v) => v && !['—', '-', ''].includes(v)
    // Plan-Punkt zeigt nur, dass status.md ein Plan-Dokument nennt -- NICHT, ob TOR 3 dafür
    // bereits freigegeben wurde (dafür fehlt serverseitig ein sauberes Pro-Kapitel-Signal ohne
    // Lauf-Historien-Scan; bekannte Grenze, siehe PLAN-review-fixes.md Befund 4).
    punkte.append(el('span', 'punkt' + (an(sz.claimPlan) ? ' an' : '')))
    punkte.append(el('span', 'punkt' + (datei ? ' an' : '')))
    // Geprüft-Punkt aus den tatsächlichen Prüfberichten (p.reviews) berechnet statt aus dem
    // status.md-Freitext: ein BLOCKED-Bericht sah zuvor optisch identisch aus wie ein bestandener
    // (Befund 4, Frontend-Review). Dieselbe Datenquelle, die der Server (tor-pruefer.mjs,
    // kapitelPruefer) für TOR 4 bereits nutzt -- p.reviews kommt über denselben readAll()/
    // zustandKompakt()-Zustand, den auch der Server für die Tor-Entscheidung liest.
    const kapitelReviews = (p.reviews || []).filter((r) => r.kapitel === k.nummer)
    const geprueftBlocked = kapitelReviews.some((r) => r.urteil === 'BLOCKED')
    const geprueftPunkt = el('span', 'punkt' + (geprueftBlocked ? ' blockiert' : kapitelReviews.length ? ' an' : ''))
    if (geprueftBlocked) geprueftPunkt.title = 'Mindestens ein Prüfbericht meldet BLOCKED, das Kapitel muss überarbeitet werden.'
    punkte.append(geprueftPunkt)
    punkte.append(el('span', 'punkt' + (an(sz.freigegeben) ? ' an' : '')))
    aktionen.append(punkte)
    if (datei) {
      const btn = el('button', 'kapitel-knopf', 'Lesen')
      btn.onclick = () => zeigeKapitelLese(k.nummer, titelAnzeige)
      aktionen.append(btn)
      if (!aktiverRun) {
        const ueb = el('button', 'kapitel-knopf', 'Überarbeiten')
        ueb.onclick = () => oeffneUeberarbeiten(k.nummer, titelAnzeige)
        aktionen.append(ueb)
      }
    } else if (!aktiverRun) {
      const btn = el('button', 'kapitel-knopf', 'Beginnen')
      btn.onclick = () => aktion({ was: 'kapitel', nummer: k.nummer }, btn)
      aktionen.append(btn)
    }
    zeile.append(aktionen)
    box.append(zeile)
    if (hatUnter) {
      unterliste = el('div', 'kapitel-unterliste')
      if (eingeklappteKapitel.has(k.nummer)) unterliste.style.display = 'none'
      for (const u of unterkapitel) {
        const uz = el('div', 'unterkapitel-zeile unter-ebene-' + u.ebene)
        const marke = el('span', 'unterkapitel-marke' + (u.hatText ? ' an' : ''), u.hatText ? '✓' : '○')
        marke.title = u.hatText ? 'Hat Text unter der Überschrift.' : 'Noch kein Text unter dieser Überschrift.'
        uz.append(marke)
        uz.append(el('span', 'unterkapitel-titel', (u.nummer ? u.nummer + ' ' : '') + u.titel))
        uz.append(el('span', 'unterkapitel-woerter', u.woerter + ' W'))
        // Unterkapitelweise schreiben/überarbeiten — nur wenn kein Lauf aktiv ist UND das Unterkapitel
        // eine Gliederungsnummer trägt (nur die lässt sich verlustfrei an /kapitel NN 2.1 übergeben; ohne
        // Nummer fiele der Server auf das ganze Kapitel zurück, was hier irreführend wäre). „Schreiben"
        // (○) füllt den noch leeren Abschnitt, „Überarbeiten" (✓) editiert ihn anker-genau.
        if (!aktiverRun && u.nummer) {
          if (u.hatText) {
            const ueb = el('button', 'kapitel-knopf unter-knopf', 'Überarbeiten')
            ueb.onclick = () => oeffneUeberarbeiten(k.nummer, titelAnzeige, u.nummer)
            uz.append(ueb)
          } else {
            const btn = el('button', 'kapitel-knopf unter-knopf', 'Schreiben')
            btn.title = 'Nur dieses Unterkapitel schreiben (setzt einen freigegebenen Kapitel-Plan voraus).'
            btn.onclick = () => aktion({ was: 'kapitel', nummer: k.nummer, unterkapitel: u.nummer }, btn)
            uz.append(btn)
          }
        }
        unterliste.append(uz)
      }
      box.append(unterliste)
    }
  }
}

function renderQuellen(q) {
  const ampel = $('quellen-ampel')
  ampel.innerHTML = ''
  const werte = [
    { label: 'PDFs', v: q.anzahlDateien },
    { label: 'gesichtet', v: q.anzahlRegister },
    { label: 'zitierfähig', v: q.citable, cls: 'citable' },
  ]
  for (const w of werte) {
    const e = el('div', `ampel-wert ${w.cls || ''}`)
    e.innerHTML = `<strong>${w.v}</strong> ${w.label}`
    ampel.append(e)
  }
  // Rohe Upload-Verwaltung (E-1) -- VOR dem fruehen Return unten, damit sie auch ohne jede Quelle
  // schon "Noch keine Datei abgelegt." zeigt, statt zu fehlen.
  renderUploadListe($('quelle-upload-dateien'), 'quelle')
  const liste = $('quellen-liste')
  liste.innerHTML = ''
  if (!q.register.length && !q.dateien.length) {
    liste.append(el('p', 'kapitel-meta', 'Noch keine Quellen. Lade oben PDFs hoch.'))
    return
  }
  // Register-Einträge
  for (const r of q.register) {
    const z = el('li', 'quelle-zeile')
    const inhalt = el('div', 'quelle-zeile-inhalt')
    inhalt.append(el('div', 'quelle-titel', r.titel || r.key || r.datei || '(ohne Titel)'))
    const meta = el('div', 'quelle-meta')
    const marke = el('span', `status-marke status-${r.status || 'NEU'}`, r.status || 'NEU')
    meta.append(marke)
    if (r.autor) meta.append(el('span', null, `${r.autor}${r.jahr ? ' ' + r.jahr : ''}`))
    if (!r.dateiVorhanden && r.datei) meta.append(el('span', 'quelle-warnung', '· Datei fehlt!'))
    inhalt.append(meta)
    z.append(inhalt)
    // Nur Register-Eintraege haben einen Zitierschluessel, ueber den /api/quelle-korrigieren die
    // Zeile identifiziert -- verwaiste PDFs (unten) sind noch nicht im Register und bekommen den
    // Knopf deshalb nicht.
    const korrigierenBtn = el('button', 'quelle-korrigieren-knopf', '✎')
    korrigierenBtn.type = 'button'
    korrigierenBtn.title = 'Quelle korrigieren'
    korrigierenBtn.setAttribute('aria-label', `${r.titel || r.key || 'Quelle ohne Titel'} korrigieren`)
    korrigierenBtn.onclick = () => oeffneQuelleKorrigieren(r)
    z.append(korrigierenBtn)
    liste.append(z)
  }
  // Verwaiste PDFs (noch nicht im Register)
  for (const d of q.verwaisteDateien) {
    const z = el('li', 'quelle-zeile')
    const inhalt = el('div', 'quelle-zeile-inhalt')
    inhalt.append(el('div', 'quelle-titel', d))
    const meta = el('div', 'quelle-meta')
    meta.append(el('span', 'status-marke status-NEU', 'neu'))
    meta.append(el('span', null, 'noch nicht gesichtet'))
    inhalt.append(meta)
    z.append(inhalt)
    liste.append(z)
  }
}

/**
 * Dauerhaft erreichbare Quellen-Aktionen -- vorher gab es fuer "Quellen sichten"/"pruefen" nur den
 * einen ephemeren Platz in der Naechster-Schritt-Karte, der verschwindet, sobald eine andere
 * Empfehlung Vorrang hat. Wer spaeter neue PDFs nachlegt oder eine Sucheaufgabe aktualisieren will,
 * hatte dafuer keinen sichtbaren Knopf mehr (Testlauf-Befund: Quellen-Thema wirkte kaum vorhanden).
 */
function renderQuellenAktionen(p) {
  const box = $('quellen-aktionen')
  box.innerHTML = ''
  if (aktiverRun) return // waehrend eines laufenden Vorgangs keine weitere Aktion anbieten
  const q = p.quellen
  const zeilen = []
  if (p.status.tore.some((t) => t.nummer === 2 && t.freigegeben)) {
    zeilen.push({
      text: p.setup.suchauftraege ? 'Sucheaufträge aktualisieren' : 'Sucheaufträge erstellen',
      was: 'rechercheplan',
    })
  }
  if (q.verwaisteDateien.length) {
    zeilen.push({ text: `Neue PDFs sichten (${q.verwaisteDateien.length})`, was: 'scan-quellen' })
  }
  const ungeprueft = q.register.filter((r) => !['CITABLE', 'VERWORFEN'].includes(r.status || 'NEU')).length
  if (ungeprueft) {
    zeilen.push({ text: `Auf Zitierfähigkeit prüfen (${ungeprueft})`, was: 'pruefe-quellen' })
  }
  for (const z of zeilen) {
    const btn = el('button', 'tat', z.text)
    btn.onclick = () => aktion({ was: z.was }, btn)
    box.append(btn)
  }
}

// Grunddokumente der Arbeit -- dauerhaft abrufbar, nicht nur waehrend der kurzen Tor-Box-Anzeige
// (Testlauf-Befund: "Vorgaben einlesen" ist gar kein Tor und bekam nie einen Ansehen-Link, und die
// Tor-eigenen Links verschwinden mit der Tor-Entscheidung). dokumenteFuerTor() deckt weiterhin die
// lauf-/tor-spezifischen Dokumente ab (Plan, Reviews); hier stehen die immer gueltigen Grunddaten.
const GRUNDDOKUMENTE = [
  { key: 'vorgaben', label: 'Vorgaben', pfad: 'projekt/vorgaben.md' },
  { key: 'stilprofil', label: 'Stilprofil', pfad: 'projekt/stilprofil.md' },
  { key: 'forschungsfrage', label: 'Forschungsfrage', pfad: 'projekt/planning/forschungsfrage.md' },
  { key: 'gliederung', label: 'Gliederung', pfad: 'projekt/outline/gliederung.md' },
  { key: 'suchauftraege', label: 'Sucheaufträge', pfad: 'projekt/research/suchauftraege.md' },
]

function renderDokumente(p) {
  const box = $('dokumente-liste')
  box.innerHTML = ''
  for (const d of GRUNDDOKUMENTE) {
    if (!p.setup[d.key]) continue
    const z = el('div', 'dok-zeile')
    z.append(el('span', null, d.label))
    const btn = el('button', 'tat', 'Ansehen')
    btn.onclick = () => zeigeDatei(d.pfad, d.label)
    z.append(btn)
    box.append(z)
  }
  const builds = p.builds
  if (!builds.length) {
    box.append(el('p', 'kapitel-meta', 'Noch kein Word-Dokument. Mit „Vorschau" erzeugst du eins zum Ansehen.'))
  } else {
    for (const b of builds) {
      const z = el('div', 'dok-zeile')
      z.append(el('span', null, b.datei))
      const a = el('a', null, 'Öffnen')
      a.href = `/download/${encodeURIComponent(b.datei)}`
      z.append(a)
      box.append(z)
    }
  }
  const kann = p.setup.vorgaben && p.kapitelDateien.length > 0
  if (kann && !aktiverRun) {
    const btn = el('button', 'knopf knopf-sekundaer', 'Vorschau erzeugen')
    btn.style.marginTop = '0.6rem'
    btn.onclick = () => aktion({ was: 'preview' }, btn)
    box.append(btn)
  }
}

// ---------------------------------------------------------------- Bühne & Live-Stream

const verlaufPuffer = [] // { art, ... } des aktiven Laufs
let verlaufPufferRunId = null // zu welchem Lauf verlaufPuffer gerade gehoert
let letzterFehlerRunId = null // welcher FEHLER-Lauf schon "gesehen" ist (weggeklickt oder live verfolgt)
// Lauf-Id, deren Fehlerbox gerade DIREKT in #verlauf steht (nicht ueber verlaufPuffer, s.u.) -- dient
// nur der Raeumung in V-5: sobald diese Box nicht mehr gezeigt wird (ueberholt oder weggeklickt), muss
// ihr HTML aus #verlauf verschwinden, auch wenn verlaufPuffer (aus einem ganz anderen Lauf) noch
// Eintraege enthaelt.
let gescheitertBoxAktivFuer = null

/**
 * Ladeindikator (F-1): sichtbar ab dem Start eines Laufs (Klick, noch vor der Server-Antwort) bis zur
 * ersten echten Ausgabe -- vorher blieb die Buehne bis zum naechsten 'zustand'-Broadcast auf "Bereit"
 * stehen (der Server sendet den nur bei bestimmten Ereignissen), obwohl im Hintergrund laengst ein Lauf
 * lief. Zeigt denselben Zustand mittig in der Buehne UND im Live-Ausgabefeld; verschwindet, sobald
 * verlaufPuffer den ersten echten Eintrag hat (verarbeiteLaufEreignis ruft diese Funktion danach erneut).
 */
function aktualisiereLadeanzeige() {
  const wartetNoch = !!(
    (aktiverRun && aktiverRun.zustand === 'LAEUFT') || lokalerLauf || aktionLaeuft
  ) && verlaufPuffer.length === 0
  $('buehne-lade').hidden = !wartetNoch
  $('verlauf-lade').hidden = !wartetNoch
}

function renderBuehne() {
  const leer = $('buehne-leer')
  const torBox = $('tor-box')
  const chatZeile = $('chat-zeile')
  const status = $('buehne-status')

  aktualisiereLadeanzeige()

  // Ein Klick ist raus (aktionLaeuft) oder der Start-POST ist schon bestaetigt (lokalerLauf), aber der
  // naechste 'zustand'-Broadcast (der aktiverRun erst setzt) ist noch nicht da -- ohne diesen Zweig
  // zeigte die Buehne in genau diesem Fenster faelschlich "Bereit" mit dem Leerlauf-Hinweis (oder eine
  // laengst erledigte Fehlerbox), obwohl im Hintergrund schon ein Lauf lief (F-1).
  if (!aktiverRun && (aktionLaeuft || lokalerLauf)) {
    torBox.hidden = true
    chatZeile.hidden = true
    leer.hidden = true
    status.innerHTML = ''
    $('buehne-titel').textContent = lokalerLauf ? lokalerLauf.titel : 'Wird gestartet …'
    return
  }

  if (!aktiverRun) {
    torBox.hidden = true
    chatZeile.hidden = true
    status.innerHTML = ''
    // Zuletzt gescheiterten Lauf sichtbar machen — sonst verschwindet ein Fehler spurlos.
    const gescheitert = (zustand.runs || []).find((r) => r.zustand === 'FEHLER')
    // Wurde dieser Fehllauf live mitverfolgt, steht "✕ ... beendet" schon im Verlauf darunter --
    // dann gilt er als gesehen, ohne dass die Box/der Schliessen-Knopf noetig waeren. Ohne diese
    // Unterscheidung blieb der Titel dauerhaft auf einem laengst erledigten Fehllauf haengen und
    // ueberschrieb noch den Titel spaeterer, erfolgreicher Laeufe (Regression, Testlauf-Befund).
    if (gescheitert && letzterFehlerRunId !== gescheitert.id && verlaufPufferRunId === gescheitert.id) {
      letzterFehlerRunId = gescheitert.id
    }
    // Ein NEUERER Lauf DESSELBEN Typs (naeher am Anfang von zustand.runs, das der Server per unshift()
    // newest-first fuehrt) macht diesen Fehler veraltet -- unabhaengig davon, ob er inzwischen
    // erfolgreich war oder noch laeuft. Rein aus zustand.runs abgeleitet, nicht aus letzterFehlerRunId:
    // ueberlebt dadurch auch einen Browser-Reload, bei dem der In-Memory-Zustand sonst verlorenginge
    // und die Box faelschlich wieder aufgetaucht waere (V-5, Testlauf-Befund).
    const ueberholt = gescheitert && zustand.runs
      .slice(0, zustand.runs.indexOf(gescheitert))
      .some((r) => r.art === gescheitert.art)
    if (gescheitert && !ueberholt && letzterFehlerRunId !== gescheitert.id) {
      $('buehne-titel').textContent = gescheitert.titel
      leer.hidden = true
      const box = el('div', 'v-zeile v-ende fehler')
      box.style.flexDirection = 'column'
      box.style.alignItems = 'flex-start'
      box.append(el('div', null, `✕ „${gescheitert.titel}" wurde nicht abgeschlossen.`))
      // Nur die laienverstaendliche Klartext-Variante zeigen, nie das rohe fehler-Feld (kann
      // interne Bug-IDs/Systembegriffe oder eine rohe Exception-Message enthalten, Befund 3).
      // Fallback fuer Laeufe aus einer Zeit vor diesem Feld (persistiert in runs.json).
      box.append(el('div', 'kapitel-meta', gescheitert.fehlerAnzeige || 'Es ist ein technischer Fehler aufgetreten.'))
      // Haertung gegen Server-Neustart mitten im Lauf: der In-Memory-Verlauf ist dann weg, aber
      // engine.mjs schreibt jedes Ereignis zusaetzlich auf die Platte mit (verlauf-persistenz.mjs).
      // Nachtraeglich abrufbar, auch wenn dieser Fehllauf nicht live mitverfolgt wurde.
      const verlaufBtn = el('button', 'knopf knopf-still', 'Verlauf dieses Laufs ansehen')
      verlaufBtn.style.marginTop = '0.5rem'
      verlaufBtn.onclick = async () => {
        try {
          const j = await api(`/api/verlauf?runId=${encodeURIComponent(gescheitert.id)}`)
          const ziel = $('verlauf')
          ziel.innerHTML = ''
          for (const ev of j.ereignisse) verarbeiteLaufEreignis({ ...ev, kanal: 'lauf', runId: gescheitert.id })
        } catch (e) {
          alert(e.message)
        }
      }
      box.append(verlaufBtn)
      const btn = el('button', 'knopf knopf-sekundaer', 'Schließen')
      btn.style.marginTop = '0.5rem'
      btn.onclick = () => {
        letzterFehlerRunId = gescheitert.id // nicht erneut zeigen
        renderBuehne()
      }
      box.append(btn)
      const verlauf = $('verlauf')
      verlauf.innerHTML = ''
      verlauf.append(box)
      gescheitertBoxAktivFuer = gescheitert.id
      return
    }
    $('buehne-titel').textContent = 'Bereit'
    if (gescheitertBoxAktivFuer) {
      // Die zuvor direkt in #verlauf gezeigte Fehlerbox (jetzt ueberholt oder weggeklickt) steckt
      // nicht in verlaufPuffer (s.o.) -- ohne diese Raeumung bliebe sie als Leiche liegen, obwohl sie
      // hier nicht mehr neu aufgebaut wird (V-5).
      $('verlauf').innerHTML = ''
      gescheitertBoxAktivFuer = null
    }
    if (!verlaufPuffer.length) leer.hidden = false
    return
  }

  leer.hidden = true
  $('buehne-titel').textContent = aktiverRun.titel

  if (aktiverRun.zustand === 'WARTET_AUF_TOR') {
    status.innerHTML = ''
    zeigeTor(aktiverRun)
  } else {
    // Laufender Vorgang: Puls + Abbrechen-Knopf, damit ein haengender Lauf die App nicht sperrt.
    // Direkt nach einer Chat-Nachricht am Tor einen Bezug dazu zeigen statt des generischen Texts --
    // sonst wirkt der Wechsel von Tor-Box zu "arbeitet ..." wie ein Abbruch statt wie Fortschritt.
    status.innerHTML = chatGeradeGesendet
      ? '<span class="puls"></span> verarbeitet deine Nachricht …'
      : '<span class="puls"></span> arbeitet …'
    const stop = el('button', 'knopf knopf-sekundaer', 'Vorgang abbrechen')
    stop.style.marginLeft = '0.75rem'
    stop.style.padding = '0.3rem 0.8rem'
    stop.style.fontSize = '0.82rem'
    stop.onclick = () => {
      if (confirm('Den laufenden Vorgang wirklich abbrechen? Der bisherige Stand bleibt erhalten.')) {
        api('/api/abbrechen', { runId: aktiverRun.id }).catch((e) => alert(e.message))
      }
    }
    status.append(stop)
    torBox.hidden = true
    chatZeile.hidden = true
  }
}

function zeigeTor(run) {
  const torBox = $('tor-box')
  torBox.hidden = false
  const istZahl = typeof run.tor === 'number'
  $('tor-marke').textContent = istZahl ? `TOR ${run.tor}` : 'Sichtung'
  $('tor-frage').textContent = run.torFrage || 'Bitte prüfen und entscheiden.'

  // TOR 3: den Argumentationsplan strukturiert aufschluesseln (das wichtigste Tor).
  // Nur neu laden, wenn sich Lauf oder Kapitel seit dem letzten Rendern geaendert haben -- sonst
  // wuerde jeder zustand-Broadcast (auch ohne inhaltliche Aenderung) die Plan-Box kurz leeren und
  // neu anfordern: sichtbares Flackern am wichtigsten Tor plus unnoetige/parallele Fetches.
  const planBox = $('tor-plan')
  const planSchonGeladenFuer = run.tor === 3 && run.kapitel
    && planGeladenFuer && planGeladenFuer.runId === run.id && planGeladenFuer.kapitel === run.kapitel
  if (run.tor === 3 && run.kapitel) {
    if (!planSchonGeladenFuer) {
      planBox.hidden = true
      planBox.innerHTML = ''
      planGeladenFuer = { runId: run.id, kapitel: run.kapitel }
      ladeUndZeigePlan(run.kapitel, planBox, ++planAnfrageToken)
    }
  } else {
    planGeladenFuer = null
    planBox.hidden = true
    planBox.innerHTML = ''
  }

  // Dokumente zum Tor anbieten (Plan, Kapitel, Reviews)
  const docs = $('tor-dokumente')
  docs.innerHTML = ''
  for (const d of dokumenteFuerTor(run)) {
    const b = el('button', 'tor-doc', d.label)
    // Kapitel als gerenderte Leseansicht, alles andere als Rohtext-Overlay.
    if (d.lese) b.onclick = () => zeigeKapitelLese(d.nummer, '')
    else b.onclick = () => zeigeDatei(d.pfad, d.label)
    docs.append(b)
  }

  // Neuer Tor-Halt -- eine evtl. noch stehende Ablehnen-Warnung aus einem vorigen Versuch gehoert
  // nicht zu diesem hierher (V-4).
  $('tor-ablehnen-hinweis').hidden = true

  $('tor-frei').textContent = run.tor === 'sichtung' ? 'Bestätigen' : 'Freigeben und weiter'
  $('tor-frei').onclick = () => torEntscheidung(run.id, true)
  // V-4 (Testlauf-Befund): "Aenderungen anfordern" war von "Besprechen" nicht unterscheidbar, weil
  // es bisher OHNE jede Beschreibung sofort ablehnte -- eine blinde Ablehnung. Ohne eine konkrete
  // Beschreibung im Kommentarfeld weiss der Agent nicht, was zu tun ist; dann erscheint ein Hinweis
  // statt zu senden. Der freie "Besprechen"-Chat bleibt der Ausweg fuer alles andere.
  $('tor-ablehnen').onclick = () => {
    const kommentar = $('tor-kommentar').value.trim()
    if (!kommentar) {
      $('tor-ablehnen-hinweis').hidden = false
      $('tor-kommentar').focus()
      return
    }
    $('tor-ablehnen-hinweis').hidden = true
    torEntscheidung(run.id, false)
  }
  $('tor-besprechen').onclick = () => {
    $('chat-zeile').hidden = false
    $('chat-eingabe').focus()
  }
  $('chat-senden').onclick = () => sendeNachricht(run.id)
}

// Merkt sich, fuer welchen Lauf/Kapitel der TOR-3-Plan zuletzt geladen wurde (verhindert
// Neuladen/Flackern bei jedem zustand-Broadcast, siehe zeigeTor). planAnfrageToken ist ein simpler
// Request-Zaehler: ein spaet aufgeloester alter Fetch erkennt am veralteten Token, dass er die
// Anzeige eines inzwischen neueren Plans nicht mehr ueberschreiben darf.
let planGeladenFuer = null // { runId, kapitel }
let planAnfrageToken = 0

/**
 * Laedt den Argumentationsplan und schluesselt ihn strukturiert auf: jede geplante Aussage einzeln
 * mit ihrer Quelle und deren CITABLE-Status. So bleibt TOR 3 ein echter Denkakt — der Mensch sieht
 * Aussage fuer Aussage, was behauptet wird und ob der Beleg traegt, statt nur ein Dokument abzunicken.
 */
async function ladeUndZeigePlan(kapitel, box, anfrageToken) {
  try {
    const plan = await api(`/api/argumentationsplan?nummer=${encodeURIComponent(kapitel)}`)
    if (anfrageToken !== planAnfrageToken) return // inzwischen ist eine neuere Anfrage aktuell
    box.hidden = false
    box.innerHTML = ''
    if (plan.funktion) {
      const f = el('div', 'plan-funktion')
      f.append(el('span', 'plan-label', 'Funktion im roten Faden: '))
      f.append(el('span', null, plan.funktion))
      box.append(f)
    }
    const ueberschrift = el('div', 'plan-ueberschrift', `${plan.schritte.length} geplante Aussage(n), bitte einzeln prüfen:`)
    box.append(ueberschrift)

    for (const s of plan.schritte) {
      const karte = el('div', 'plan-claim')
      const kopf = el('div', 'plan-claim-kopf')
      kopf.append(el('span', 'plan-schritt', s.schritt))
      kopf.append(el('span', 'plan-aussage', s.claim))
      karte.append(kopf)

      const belegZeile = el('div', 'plan-beleg')
      belegZeile.append(el('span', 'plan-label', 'Beleg: '))
      if (!s.quellen.length) {
        belegZeile.append(el('span', 'plan-warnung', '⚠ keine Quelle angegeben'))
      } else {
        for (const q of s.quellen) {
          const wer = q.autor ? `${q.autor}${q.jahr ? ' ' + q.jahr : ''}` : q.key
          const chip = el('span', `plan-quelle ${q.citable ? 'citable' : 'nicht-citable'}`)
          chip.textContent = wer
          if (!q.imRegister) chip.title = `Quelle ${q.key} steht nicht im Register`
          else if (!q.citable) chip.title = `Quelle ist ${q.status}, noch nicht zitierfähig (CITABLE)`
          else chip.title = 'zitierfähig (CITABLE)'
          belegZeile.append(chip)
          if (!q.citable) belegZeile.append(el('span', 'plan-warnung', ` ⚠ nicht CITABLE`))
        }
      }
      karte.append(belegZeile)
      if (s.beleglage) {
        karte.append(el('div', 'plan-beleglage', `Beleglage: ${s.beleglage}`))
      }
      box.append(karte)
    }

    if (plan.offeneBelege.length) {
      const o = el('div', 'plan-hinweis warnung')
      o.append(el('strong', null, 'Noch offene Belege: '))
      o.append(el('span', null, plan.offeneBelege.join('; ')))
      box.append(o)
    }
    if (plan.luecken.length) {
      const l = el('div', 'plan-hinweis fehler')
      l.append(el('strong', null, 'Bekannte Lücken: '))
      l.append(el('span', null, plan.luecken.join('; ')))
      box.append(l)
    }
  } catch (e) {
    if (anfrageToken !== planAnfrageToken) return // inzwischen ist eine neuere Anfrage aktuell
    box.hidden = false
    box.innerHTML = ''
    box.append(el('div', 'plan-hinweis', `Der Plan konnte nicht strukturiert gelesen werden: ${e.message}. Nutze den Dokument-Knopf unten.`))
  }
}

function dokumenteFuerTor(run) {
  const p = zustand.projekt
  const out = []
  if (run.tor === 3 && run.kapitel) {
    const plan = p.plaene.find((x) => x.kapitel === run.kapitel)
    if (plan) out.push({ label: 'Argumentationsplan ansehen', pfad: plan.pfad })
  }
  if ((run.tor === 4 || run.tor === 3) && run.kapitel) {
    const kap = p.kapitelDateien.find((x) => x.nummer === run.kapitel)
    if (kap) out.push({ label: `Kapitel ${run.kapitel} lesen`, lese: true, nummer: run.kapitel })
    for (const r of p.reviews.filter((x) => x.kapitel === run.kapitel)) {
      out.push({ label: `Prüfbericht: ${r.rolle}`, pfad: r.pfad })
    }
  }
  // Vor der ersten Freigabe steht in forschungsfrage.md/gliederung.md noch die leere TBD-Vorlage --
  // der jeweilige Agent ist read-only, die Engine befuellt die Datei erst NACH der Freigabe. Ein
  // "ansehen"-Knopf waere in diesem Fenster irrefuehrend (F-3, Testlauf-Befund). p.setup.forschungsfrage/
  // .gliederung sagt bereits verlaesslich (istAusgefuellt() serverseitig), ob echter Inhalt drinsteht --
  // erscheint der Knopf also nur, wenn das zutrifft (z.B. eine erneute Sichtung nach vorheriger Freigabe).
  if (run.tor === 1 && p.setup.forschungsfrage) out.push({ label: 'Forschungsfrage ansehen', pfad: 'projekt/planning/forschungsfrage.md' })
  if (run.tor === 2 && p.setup.gliederung) out.push({ label: 'Gliederung ansehen', pfad: 'projekt/outline/gliederung.md' })
  if (run.tor === 'sichtung') {
    out.push({ label: 'Quellen-Register ansehen', pfad: 'projekt/research/quellen-register.csv' })
    out.push({ label: 'Quellen-Landkarte ansehen', pfad: 'projekt/research/quellen-landkarte.md' })
  }
  return out
}

function verarbeiteLaufEreignis(m) {
  // Nur Ereignisse des aktiven Laufs in die Bühne rendern.
  if (m.art === 'init') {
    return // session-Metadaten, nicht anzeigen
  }
  if (m.art === 'usage') {
    sitzungTokens.input += m.input || 0
    sitzungTokens.output += m.output || 0
    renderKosten()
    return
  }
  if (['lauf_ende', 'abgebrochen', 'tor_entschieden'].includes(m.art)) {
    if (m.art === 'tor_entschieden') verlaufPuffer.length = 0
    if (['lauf_ende', 'abgebrochen'].includes(m.art)) {
      // Terminal fuer diesen Lauf -- der optimistische Platzhalter hat ausgedient (der naechste
      // 'zustand'-Broadcast, der ohnehin gleich folgt, ist ab jetzt wieder autoritativ).
      lokalerLauf = null
      renderLaufAnzeige()
    }
    chatGeradeGesendet = false
    aktualisiereLadeanzeige() // Lauf zu Ende -- ein evtl. noch stehender Ladeindikator hat ausgedient
    return
  }
  // Sobald ein echtes Fortschritts-/Text-/Werkzeug-Ereignis eintrifft, gilt die Nachricht als
  // sichtbar in Bearbeitung -- der Uebergangstext hat seinen Zweck erfuellt.
  if (['text', 'fortschritt', 'werkzeug'].includes(m.art)) chatGeradeGesendet = false

  const verlauf = $('verlauf')
  let zeile = null
  if (m.pruefung === 'register') {
    // Register-Drift-Warnung (T-2, der ernsteste Befund des ganzen Durchlaufs): ein stiller
    // Zeilenverlust im Quellen-Register bricht keine Validierung und bliebe sonst unbemerkt. Verdient
    // eine auffaellige Warnbox statt einer gewoehnlichen Verlaufszeile, die wegscrollt -- derselbe
    // Block-Renderer wie fuer Agententext (m.text enthaelt **fett**/Liste/`code`), aber in Richtung
    // v-verstoss eingefaerbt. KEIN "Wiederherstellen"-Knopf: die Meldung repariert nichts (bewusste
    // Entscheidung von engine-register -- aus einem Beleg wuerde sonst unbemerkt eine Behauptung).
    zeile = el('div', 'v-zeile v-verstoss v-register-warnung' + (m.schwere === 'ernst' ? ' ernst' : ''))
    zeile.innerHTML = rendereBlockMarkdown(m.text)
  } else if (m.art === 'text') {
    // Agententext kann Block-Markdown enthalten (Ueberschriften, Tabellen, Trennlinien) -- bisher kam
    // nur zeilenweises Inline-Markdown zum Einsatz und liess Tabellen/Ueberschriften/HR roh mit
    // sichtbaren |/#/--Zeichen stehen (F-2/V-3, Testlauf-Befund). Derselbe Block-Renderer wie die
    // Kapitel-Leseansicht/das Ansehen-Overlay (rendereBlockMarkdown aus render-markdown.mjs).
    zeile = el('div', 'v-zeile v-text')
    zeile.innerHTML = rendereBlockMarkdown(m.text)
  } else if (m.art === 'fortschritt') {
    zeile = el('div', 'v-zeile v-fortschritt')
    if (m.subagent) zeile.append(el('span', 'agent', m.subagent))
    zeile.append(el('span', null, m.text))
  } else if (m.art === 'werkzeug') {
    const label = werkzeugLabel(m)
    if (label) zeile = el('div', 'v-zeile v-werkzeug', label)
  } else if (m.art === 'werkzeug_ergebnis' && m.fehler) {
    zeile = el('div', 'v-zeile v-verstoss', `⚠ Abgelehnt: ${(m.text || '').slice(0, 160)}`)
  } else if (m.art === 'ende') {
    zeile = el('div', 'v-zeile v-ende' + (m.fehler ? ' fehler' : ''))
    const teile = []
    if (m.kostenUsd != null) teile.push(`≈ ${m.kostenUsd.toFixed(2)} $`)
    if (m.turns != null) teile.push(`${m.turns} Schritte`)
    if (m.dauerMs != null) teile.push(`${Math.round(m.dauerMs / 1000)} s`)
    zeile.append(el('span', null, m.fehler ? '✕ Mit Fehler beendet' : '✓ Schritt fertig'))
    if (teile.length) zeile.append(el('span', null, teile.join(' · ')))
  } else if (m.art === 'fehler') {
    // Nur die Klartext-Variante zeigen, nie m.text (kann interne Bug-IDs/Systembegriffe oder eine
    // rohe Exception-Message enthalten, Befund 3, Frontend-Review) -- auch waehrend der Lauf noch
    // aktiv ist geht dieselbe rohe Meldung sonst schon live raus, bevor der Lauf terminal wird.
    zeile = el('div', 'v-zeile v-verstoss', `Fehler: ${m.anzeige || 'Es ist ein technischer Fehler aufgetreten.'}`)
  }
  if (zeile) {
    verlaufPuffer.push(m)
    if (m.runId != null) verlaufPufferRunId = m.runId
    verlauf.append(zeile)
    verlauf.scrollTop = verlauf.scrollHeight
    aktualisiereLadeanzeige() // echte Ausgabe da -- Ladeindikator verschwindet (F-1)
  }
}

function werkzeugLabel(m) {
  const namen = {
    Read: 'liest', Write: 'schreibt', Edit: 'ändert', Glob: 'sucht Dateien',
    Grep: 'durchsucht', Bash: 'führt aus', Task: 'startet Agent', Skill: 'Skill',
  }
  const verb = namen[m.name]
  if (!verb) return null
  if (m.name === 'Task') return `↳ startet ${m.subagentType || 'Agent'}: ${m.input || ''}`
  return `${verb} ${m.input || ''}`.trim()
}

function renderKosten() {
  const t = sitzungTokens.input + sitzungTokens.output
  // D-2 (Testlauf-Befund): die alte Formel (n/1000).toFixed(0) rundete jede Zahl unter 500 zu
  // "0k Token" -- fuer eine Nutzerin ohne Systemkenntnis sah das wie "keine Tokens" aus, obwohl
  // tatsaechlich welche verbraucht wurden. formatiereTokens() zeigt kleine Zahlen exakt und wechselt
  // erst ab 1000/1_000_000 auf k/M.
  $('kosten').textContent = t ? `${formatiereTokens(t)} diese Sitzung` : 'Token-Statistik'
}

/**
 * Popover mit sitzungsuebergreifender Historie -- vorher zeigte die Kopfzeile nur eine einzelne
 * Zahl fuer die laufende (per Reload verlorene) Browser-Sitzung, keine Historie ueber Sitzungen/
 * Tage hinweg (Testlauf-Befund, zweite Sitzung). Jedes Oeffnen holt die Historie frisch (billiger
 * lokaler Request, kein Caching-Risiko bei waehrenddessen laufenden Auftraegen).
 */
$('kosten').onclick = async () => {
  const pop = $('kosten-popover')
  if (!pop.hidden) {
    pop.hidden = true
    $('kosten').setAttribute('aria-expanded', 'false')
    return
  }
  try {
    const j = await api('/api/token-historie')
    renderKostenPopover(j.eintraege || [])
    pop.hidden = false
    $('kosten').setAttribute('aria-expanded', 'true')
  } catch (e) {
    alert(e.message)
  }
}
// Freundliche Anzeigenamen fuer die Modell-Aufschluesselung -- ein Rohname wie "claude-opus-4-8"
// sagt einer Laiin nichts. Unbekannte (z.B. kuenftige) Modelle fallen auf den Rohnamen zurueck,
// damit sie sichtbar bleiben statt als leere Zeile zu verschwinden.
const MODELL_NAMEN = {
  'claude-opus-4-8': 'Opus 4.8',
  'claude-sonnet-5': 'Sonnet 5',
  'claude-haiku-4-5': 'Haiku 4.5',
  'claude-haiku-4-5-20251001': 'Haiku 4.5',
  // T-1 (Testlauf-Befund): Fehllaeufe blaehten bisher die Gesamtsumme auf, ohne in einer Modell-Zeile
  // aufzutauchen -- engine.mjs traegt sie jetzt unter diesem Pseudo-Schluessel ein (aggregiereHistorie
  // summiert ihn bereits korrekt mit). Bewusst OHNE die Klammer "(abgebrochene Laeufe)": derselbe
  // Posten entsteht auch bei einem SDK ohne modelUsage, nicht nur bei einem Absturz.
  '__ohne_zuordnung__': 'ohne Modell-Zuordnung',
}
const modellName = (roh) => MODELL_NAMEN[roh] || roh

function renderKostenPopover(eintraege) {
  const pop = $('kosten-popover')
  pop.innerHTML = ''
  const heute = new Date().toISOString().slice(0, 10)
  const agg = aggregiereHistorie(eintraege, heute)
  const zeile = (label, wert) => {
    const z = el('div', 'kosten-zeile')
    z.append(el('span', null, label))
    z.append(el('strong', null, wert))
    pop.append(z)
  }
  // D-2: derselbe Formatter wie renderKosten() -- kleine Zahlen exakt, k/M-Wechsel ab 1000/1_000_000.
  const tokenText = formatiereTokens
  zeile('Diese Sitzung', tokenText(sitzungTokens.input + sitzungTokens.output))
  zeile('Heute', `${tokenText(agg.heuteTokens)} · ${agg.heuteKosten.toFixed(2)} $`)
  zeile('Insgesamt', `${tokenText(agg.gesamtTokens)} · ${agg.gesamtKosten.toFixed(2)} $`)
  zeile('Ø pro Lauf', agg.anzahlLaeufe ? tokenText(agg.proLaufTokens) : '—')
  zeile('Ø pro Tag', agg.proTagTokens ? tokenText(agg.proTagTokens) : '—')
  // Aufschluesselung pro Modell nur, wenn es ueberhaupt Daten dazu gibt -- alte Laeufe (vor der
  // Erweiterung um `modelle`) liefern keine, dann gibt es hier nichts zu zeigen statt einer leeren
  // Tabelle, die den Menschen zum voreiligen Fehlersuchen verleiten wuerde.
  if (agg.proModell.length) {
    pop.append(el('hr', 'kosten-trenner'))
    for (const m of agg.proModell) {
      zeile(modellName(m.modell), `${tokenText(m.inputTokens + m.outputTokens)} · ${m.kostenUsd.toFixed(2)} $`)
    }
  }
}
document.addEventListener('click', (e) => {
  const pop = $('kosten-popover')
  if (!pop.hidden && e.target !== $('kosten') && !pop.contains(e.target)) {
    pop.hidden = true
    $('kosten').setAttribute('aria-expanded', 'false')
  }
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('kosten-popover').hidden) {
    $('kosten-popover').hidden = true
    $('kosten').setAttribute('aria-expanded', 'false')
  }
})

// ---------------------------------------------------------------- Aktionen

let aktionLaeuft = false
/**
 * @param {object} body Payload fuer /api/aktion.
 * @param {HTMLElement} [ausloeser] Der geklickte Aktions-Knopf -- bekommt sofortiges Feedback direkt
 *   an sich selbst (Text "Wird gestartet ...", gesperrt), nicht nur ueber die dezente #lauf-anzeige
 *   oben rechts (E-2, Testlauf-Befund: "Einlesen" startet ohne sofortiges Start-Feedback). Gilt fuer
 *   JEDEN Aktions-Knopf einheitlich, der ihn mitgibt. Optional, damit Aufrufer ohne festen Knopf
 *   (z.B. Overlay-Aktionen, die sich sofort schliessen) weiterhin ohne ihn auskommen.
 */
async function aktion(body, ausloeser) {
  if (aktionLaeuft) return
  aktionLaeuft = true
  let ausloeserText = null
  if (ausloeser) {
    ausloeserText = ausloeser.textContent
    ausloeser.disabled = true
    ausloeser.classList.add('laedt')
    ausloeser.textContent = 'Wird gestartet …'
  }
  renderLaufAnzeige() // sofortiges Feedback, noch bevor die Server-/WS-Bestaetigung eintrifft
  renderBuehne() // ditto fuer die Buehne + den Live-Ladeindikator (F-1)
  verlaufPuffer.length = 0
  $('verlauf').innerHTML = ''
  // Ein neuer Lauf startet -- seine seq faengt beim Server wieder bei 1 an. Den Hochwasserstand
  // des vorigen Laufs hier kappen, sonst wuerden die ersten Live-Ereignisse des neuen Laufs als
  // vermeintliche Duplikate verworfen (siehe letzteSeqRunId-Kommentar oben bei 'lauf').
  letzteSeq = -1
  letzteSeqRunId = null
  try {
    const antwort = await api('/api/aktion', body)
    if (antwort?.run) lokalerLauf = { id: antwort.run.id, titel: antwort.run.titel }
  } catch (e) {
    alert(e.message)
  } finally {
    aktionLaeuft = false
    // Knopf-Text/-Sperre zuruecksetzen -- betrifft auch den Fehlerfall, damit ein misslungener Start
    // nicht dauerhaft gesperrt bleibt. Harmlos, falls der Knopf inzwischen (durch einen echten
    // 'zustand'-Broadcast) schon neu gerendert oder aus dem DOM entfernt wurde.
    if (ausloeser) {
      ausloeser.disabled = false
      ausloeser.classList.remove('laedt')
      ausloeser.textContent = ausloeserText
    }
    renderLaufAnzeige()
    renderBuehne()
  }
}

async function torEntscheidung(runId, freigegeben) {
  const kommentar = $('tor-kommentar').value.trim()
  try {
    await api('/api/tor', { runId, freigegeben, kommentar })
    // Erst nach bestaetigtem Erfolg leeren/verstecken -- bei einem Netzwerkfehler bleiben
    // Kommentar und Tor-Box erhalten, statt den Text des Nutzers stillschweigend zu verlieren.
    $('tor-kommentar').value = ''
    $('tor-box').hidden = true
  } catch (e) {
    alert(e.message)
  }
}
// Sobald wieder etwas im Kommentarfeld steht, hat die Ablehnen-Warnung (V-4) ihren Zweck erfuellt --
// einmalig hier verdrahtet (nicht in zeigeTor(), das bei jedem Tor-Halt neu ausgefuehrt wird).
$('tor-kommentar').addEventListener('input', () => {
  if ($('tor-kommentar').value.trim()) $('tor-ablehnen-hinweis').hidden = true
})

async function sendeNachricht(runId) {
  const text = $('chat-eingabe').value.trim()
  if (!text) return
  $('chat-eingabe').value = ''
  // Sofort echoen, BEVOR die Server-Antwort da ist: der Verlauf zeigt sonst kommentarlos "arbeitet
  // ...", ohne dass je sichtbar wurde, dass die Nachricht angekommen ist.
  const zeile = el('div', 'v-zeile v-text v-eigene', `Du: ${text}`)
  $('verlauf').append(zeile)
  $('verlauf').scrollTop = $('verlauf').scrollHeight
  chatGeradeGesendet = true
  try {
    await api('/api/nachricht', { runId, text })
  } catch (e) {
    chatGeradeGesendet = false
    alert(e.message)
  }
}

// ---------------------------------------------------------------- Uploads

/**
 * @param {HTMLElement} [ausloeser] Element (typischerweise das Upload-<label>), neben dem der
 *   Erfolgs-/Fehlerhinweis erscheint (E-1, Testlauf-Befund: Upload gab bisher kein Feedback bei
 *   Erfolg und nur einen alert() bei Fehler). Ohne ausloeser bleibt alert() der Ausweg (z.B. wenn
 *   kein sinnvoller Ankerpunkt im DOM existiert).
 */
async function ladeHoch(kind, files, ausloeser) {
  if (!files || !files.length) return
  const fd = new FormData()
  for (const f of files) fd.append('datei', f)
  let hinweis = null
  if (ausloeser) {
    hinweis = el('span', 'upload-hinweis')
    ausloeser.after(hinweis)
  }
  try {
    const r = await fetch(`/api/upload?kind=${kind}`, { method: 'POST', body: fd })
    const j = await r.json()
    if (!r.ok) throw new Error(j.fehler)
    if (hinweis) {
      hinweis.textContent = files.length > 1 ? `✓ ${files.length} Dateien hochgeladen` : '✓ Hochgeladen'
      hinweis.classList.add('upload-hinweis-erfolg')
      setTimeout(() => hinweis.remove(), 4000)
    }
    // Alle sichtbaren Dateien-Listen dieser Kategorie neu laden -- kann an mehreren Stellen zugleich
    // gerendert sein (z.B. Einrichtung-Checkliste), der Server broadcastet 'zustand' zwar auch selbst,
    // aber der Mensch soll die neue Datei nicht erst beim naechsten Broadcast sehen.
    for (const box of document.querySelectorAll(`.upload-dateien[data-kind="${kind}"]`)) {
      renderUploadListe(box, kind)
    }
  } catch (e) {
    // Alle vier Fehlerfaelle des Servers (400/403/404/409, s. loescheUpload) UND ein gescheiterter
    // Upload selbst sollen im Klartext ankommen, nicht als generisches "fehlgeschlagen".
    if (hinweis) {
      hinweis.textContent = `✕ ${e.message}`
      hinweis.classList.add('upload-hinweis-fehler')
    } else {
      alert('Upload fehlgeschlagen: ' + e.message)
    }
  }
}

$('upload-quelle').onchange = (e) => ladeHoch('quelle', e.target.files, $('upload-quelle').closest('label'))

/** Menschenlesbare Dateigroesse (E-1) -- der Server liefert Bytes (`groesse`). */
function formatiereGroesse(bytes) {
  const b = Math.max(0, Number(bytes) || 0)
  if (b < 1024) return `${b} B`
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`
  return `${(b / 1024 / 1024).toFixed(1)} MB`
}

/**
 * Zeigt fuer eine Upload-Kategorie die abgelegten Dateien mit Loeschen-Knopf (E-1, Testlauf-Befund:
 * "der Nutzer sieht nicht direkt, WELCHE Dateien WO liegen" + "es fehlt eine Moeglichkeit, eine
 * hochgeladene Datei wieder zu entfernen"). Ladet bei jedem Aufruf frisch -- kein Caching-Risiko,
 * waehrend parallel woanders hochgeladen/geloescht wird.
 */
async function renderUploadListe(box, kind) {
  box.innerHTML = ''
  try {
    const j = await api(`/api/uploads?kind=${encodeURIComponent(kind)}`)
    if (!j.dateien.length) {
      box.append(el('p', 'upload-liste-leer', 'Noch keine Datei abgelegt.'))
      return
    }
    const ul = el('ul', 'upload-liste')
    for (const d of j.dateien) {
      const li = el('li', 'upload-liste-zeile')
      li.append(el('span', 'upload-liste-name', d.name))
      li.append(el('span', 'upload-liste-groesse', formatiereGroesse(d.groesse)))
      const del = el('button', 'icon-knopf upload-loeschen-knopf', '✕')
      del.type = 'button'
      del.title = `${d.name} entfernen`
      del.setAttribute('aria-label', `${d.name} entfernen`)
      del.onclick = () => loescheUpload(kind, d.name, box)
      li.append(del)
      ul.append(li)
    }
    box.append(ul)
  } catch (e) {
    box.append(el('p', 'upload-liste-leer', `Liste konnte nicht geladen werden: ${e.message}`))
  }
}

async function loescheUpload(kind, name, box) {
  if (!confirm(`„${name}" wirklich entfernen?`)) return
  try {
    await api('/api/upload-loeschen', { kind, name })
    // Erfolg: der Server broadcastet 'zustand' bereits selbst, die Liste hier trotzdem sofort neu
    // laden, statt auf den naechsten Broadcast zu warten.
    renderUploadListe(box, kind)
  } catch (e) {
    // ALLE vier Fehlerfaelle (400/403/404/409) im Klartext -- der 409-Fall (ein Lauf arbeitet gerade
    // oder wartet an einem Tor) ist der haeufigste im Alltag und darf nicht wie ein Defekt wirken
    // (E-1, Testlauf-Befund). Der Server liefert dafuer bereits laientaugliche deutsche Texte.
    alert(e.message)
  }
}

// ---------------------------------------------------------------- Overlays (echte Dialoge)

let fokusVorOverlay = null
function oeffneOverlay(id, fokusZiel) {
  fokusVorOverlay = document.activeElement
  $(id).hidden = false
  const ziel = fokusZiel ? $(fokusZiel) : $(id).querySelector('button, [href], input, textarea')
  if (ziel) ziel.focus()
}
function schliesseOverlay(id) {
  $(id).hidden = true
  if (fokusVorOverlay && fokusVorOverlay.focus) fokusVorOverlay.focus()
}

// Fokus-Fang: Tab innerhalb des offenen Overlays halten.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return
  const offen = ['datei-overlay', 'lese-overlay', 'thema-overlay', 'ueberarbeiten-overlay', 'csl-overlay', 'vorschlaege-overlay', 'quelle-korrigieren-overlay', 'sammel-klaerung-overlay']
    .map((id) => $(id))
    .find((o) => !o.hidden)
  if (!offen) return
  const fokussierbar = offen.querySelectorAll('button, [href], input, textarea, [tabindex]:not([tabindex="-1"])')
  if (!fokussierbar.length) return
  const erster = fokussierbar[0]
  const letzter = fokussierbar[fokussierbar.length - 1]
  if (e.shiftKey && document.activeElement === erster) {
    e.preventDefault()
    letzter.focus()
  } else if (!e.shiftKey && document.activeElement === letzter) {
    e.preventDefault()
    erster.focus()
  }
})

// ---------------------------------------------------------------- Datei-Ansicht

async function zeigeDatei(pfad, titel) {
  try {
    const j = await api(`/api/datei?pfad=${encodeURIComponent(pfad)}`)
    $('datei-titel').textContent = titel || pfad
    const inhalt = $('datei-inhalt')
    // Markdown-Dateien gerendert zeigen (Testlauf-Befund: roher Text schwer lesbar bei viel
    // Formatierung), denselben Renderer wie die Kapitel-Leseansicht nutzen, aber ohne Claim-/
    // Zitat-Kontext (leere claims/quellen, keine Belege zeigen). CSV-Dateien (V-1, Testlauf-Befund:
    // "Quellen-Register ansehen" zeigte rohen, kommareichen Text) rendern als echte <table> --
    // dieselbe Lese-Typografie wie Markdown (.lese-inhalt liefert bereits die Tabellen-/Breiten-
    // Regeln, s. .datei-inhalt.lese-inhalt). Alles andere bleibt Rohtext.
    const istMarkdown = /\.md$/i.test(pfad)
    const istCsv = /\.csv$/i.test(pfad)
    inhalt.classList.toggle('lese-inhalt', istMarkdown || istCsv)
    if (istMarkdown) {
      inhalt.innerHTML = rendereKapitel(j.text, { claims: {}, quellen: {}, zeigeBelege: false })
    } else if (istCsv) {
      inhalt.innerHTML = rendereCsvTabelle(j.text)
    } else {
      inhalt.textContent = j.text
    }
    // Q-1 (Testlauf-Befund): Suchstrings in suchauftraege.md stehen in Backticks (jetzt <code>,
    // s. V-2), waren aber einzeln kaum kopierbar. Gilt allgemein fuer jede <code>-Spanne im
    // Ansehen-Overlay (deckt z.B. auch die Quellen-Landkarte mit ab), nicht nur suchauftraege.md.
    fuegeCodeKopierKnoepfeEin(inhalt)
    oeffneOverlay('datei-overlay', 'datei-schliessen')
  } catch (e) {
    alert(e.message)
  }
}

/** Haengt an jede <code>-Spanne einen kleinen Kopier-Knopf (Q-1). Eigenstaendiger Knopf statt Klick
 * auf den Code selbst -- ein Fehlklick beim Markieren/Lesen soll nicht versehentlich kopieren. */
function fuegeCodeKopierKnoepfeEin(container) {
  for (const code of container.querySelectorAll('code')) {
    const btn = el('button', 'code-kopieren')
    btn.type = 'button'
    btn.textContent = '⧉'
    btn.title = 'In die Zwischenablage kopieren'
    btn.setAttribute('aria-label', `„${code.textContent}" kopieren`)
    btn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(code.textContent)
        // Kurzes Erfolgs-Feedback direkt am Knopf, dann zurueck -- kein separates Banner noetig.
        btn.textContent = '✓'
        setTimeout(() => { btn.textContent = '⧉' }, 1200)
      } catch {
        alert('Kopieren war nicht möglich. Bitte den Text von Hand markieren und kopieren.')
      }
    }
    code.after(btn)
  }
}
$('datei-schliessen').onclick = () => schliesseOverlay('datei-overlay')
$('datei-overlay').onclick = (e) => {
  if (e.target === $('datei-overlay')) schliesseOverlay('datei-overlay')
}

// ---------------------------------------------------------------- Kapitel-Leseansicht

// Renderer liegt in render-markdown.mjs (rein, testbar) — Import am Dateianfang.

let leseKapitel = null
let leseDaten = null
async function zeigeKapitelLese(nummer, titel) {
  try {
    leseDaten = await api(`/api/kapitel-ansicht?nummer=${encodeURIComponent(nummer)}`)
    leseKapitel = nummer
    $('lese-titel').textContent = `Kapitel ${nummer}${titel ? ': ' + titel : ''}`
    renderLese()
    $('lese-ueberarbeiten').onclick = () => {
      schliesseOverlay('lese-overlay')
      oeffneUeberarbeiten(nummer, titel)
    }
    oeffneOverlay('lese-overlay', 'lese-schliessen')
  } catch (e) {
    alert(e.message)
  }
}
function renderLese() {
  if (!leseDaten) return
  const zeigeBelege = $('lese-belege').checked
  $('lese-inhalt').innerHTML = rendereKapitel(leseDaten.text, {
    claims: leseDaten.claims,
    quellen: leseDaten.quellen,
    zeigeBelege,
  })
  const belegte = Object.values(leseDaten.claims).filter((c) => (c.kapitel === String(leseKapitel) || Number(c.kapitel) === Number(leseKapitel))).length
  const woerter = leseDaten.text.split(/\s+/).filter(Boolean).length
  $('lese-meta').textContent = `${woerter} Wörter · ${belegte} Belege im Register`
}
$('lese-belege').onchange = renderLese
$('lese-schliessen').onclick = () => schliesseOverlay('lese-overlay')
$('lese-overlay').onclick = (e) => {
  if (e.target === $('lese-overlay')) schliesseOverlay('lese-overlay')
}

// ---------------------------------------------------------------- Thema-Overlay

function oeffneThema() {
  oeffneOverlay('thema-overlay', 'thema-eingabe')
}
$('thema-schliessen').onclick = () => schliesseOverlay('thema-overlay')
$('thema-overlay').onclick = (e) => {
  if (e.target === $('thema-overlay')) schliesseOverlay('thema-overlay')
}
$('thema-start').onclick = () => {
  const thema = $('thema-eingabe').value.trim()
  if (!thema) return
  schliesseOverlay('thema-overlay')
  $('thema-eingabe').value = ''
  aktion({ was: 'forschungsfrage', thema })
}

// ---------------------------------------------------------------- CSL-Stil suchen

let cslSucheToken = 0
function oeffneCslSuche() {
  $('csl-suche').value = ''
  $('csl-treffer').innerHTML = ''
  $('csl-hilfe').hidden = true
  oeffneOverlay('csl-overlay', 'csl-suche')
  ladeCslTreffer('')
}
async function ladeCslTreffer(q) {
  const eigenerToken = ++cslSucheToken
  try {
    const j = await api(`/api/csl-suche?q=${encodeURIComponent(q)}`)
    if (eigenerToken !== cslSucheToken) return // eine neuere Eingabe hat diese Anfrage ueberholt
    renderCslTreffer(j.treffer, q)
  } catch (e) {
    if (eigenerToken !== cslSucheToken) return
    $('csl-treffer').innerHTML = ''
    $('csl-hilfe').hidden = false
  }
}
function renderCslTreffer(treffer, q) {
  const box = $('csl-treffer')
  box.innerHTML = ''
  if (!treffer.length) {
    // Leerer Index (kein lokaler Klon vorhanden) vs. echte Nulltreffer bei einer Suche unterscheiden.
    $('csl-hilfe').hidden = !!q
    if (q) box.append(el('li', 'csl-leer', 'Keine Treffer.'))
    return
  }
  $('csl-hilfe').hidden = true
  for (const t of treffer) {
    const li = el('li')
    const btn = el('button', 'csl-treffer-knopf', t.titel)
    btn.onclick = () => uebernehmeCsl(t.dateiname)
    li.append(btn)
    box.append(li)
  }
}
async function uebernehmeCsl(dateiname) {
  try {
    await api('/api/csl-uebernehmen', { dateiname })
    schliesseOverlay('csl-overlay')
  } catch (e) {
    alert(e.message)
  }
}
$('csl-schliessen').onclick = () => schliesseOverlay('csl-overlay')
$('csl-overlay').onclick = (e) => {
  if (e.target === $('csl-overlay')) schliesseOverlay('csl-overlay')
}
let cslSucheDebounce = null
$('csl-suche').addEventListener('input', () => {
  clearTimeout(cslSucheDebounce)
  cslSucheDebounce = setTimeout(() => ladeCslTreffer($('csl-suche').value), 200)
})

// ---------------------------------------------------------------- Quellen-Vorschläge (OpenAlex)

let vorschlaegeToken = 0
$('vorschlaege-oeffnen').onclick = () => {
  $('vorschlaege-suche').value = ''
  $('vorschlaege-treffer').innerHTML = ''
  oeffneOverlay('vorschlaege-overlay', 'vorschlaege-suche')
}
async function ladeVorschlaege(q) {
  const text = (q || '').trim()
  if (!text) {
    $('vorschlaege-treffer').innerHTML = ''
    return
  }
  const eigenerToken = ++vorschlaegeToken
  try {
    const j = await api(`/api/quellen-vorschlaege?q=${encodeURIComponent(text)}`)
    if (eigenerToken !== vorschlaegeToken) return // eine neuere Eingabe hat diese Anfrage ueberholt
    renderVorschlaege(j.treffer)
  } catch (e) {
    if (eigenerToken !== vorschlaegeToken) return
    $('vorschlaege-treffer').innerHTML = ''
    $('vorschlaege-treffer').append(el('li', 'vorschlaege-leer', 'Suche fehlgeschlagen: ' + e.message))
  }
}
function renderVorschlaege(treffer) {
  const box = $('vorschlaege-treffer')
  box.innerHTML = ''
  if (!treffer.length) {
    box.append(el('li', 'vorschlaege-leer', 'Keine Treffer (oder OpenAlex gerade nicht erreichbar).'))
    return
  }
  for (const t of treffer) {
    const li = el('li', 'vorschlaege-zeile')
    li.append(el('div', 'vorschlaege-titel', t.titel))
    const autorenText = t.autoren.length ? t.autoren.join(', ') : 'Autor:innen unbekannt'
    li.append(el('div', 'vorschlaege-meta', `${autorenText}${t.jahr ? ' · ' + t.jahr : ''}`))
    if (t.abstract) {
      const kurz = t.abstract.length > 320 ? t.abstract.slice(0, 317).trim() + '…' : t.abstract
      li.append(el('div', 'vorschlaege-abstract', kurz))
    }
    const links = el('div', 'vorschlaege-links')
    // Immer target=_blank + noopener: oeffnet in einem neuen Tab, keine automatische Uebernahme --
    // der Mensch sichtet, laedt bei Eignung selbst herunter und legt die Datei wie gewohnt ab.
    if (t.oaPdfUrl) {
      const a = el('a', 'tat', 'PDF öffnen')
      a.href = t.oaPdfUrl
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      links.append(a)
    }
    if (t.landingUrl) {
      const a2 = el('a', 'tat', 'Auf OpenAlex ansehen')
      a2.href = t.landingUrl
      a2.target = '_blank'
      a2.rel = 'noopener noreferrer'
      links.append(a2)
    }
    li.append(links)
    box.append(li)
  }
}
$('vorschlaege-schliessen').onclick = () => schliesseOverlay('vorschlaege-overlay')
$('vorschlaege-overlay').onclick = (e) => {
  if (e.target === $('vorschlaege-overlay')) schliesseOverlay('vorschlaege-overlay')
}
let vorschlaegeDebounce = null
$('vorschlaege-suche').addEventListener('input', () => {
  clearTimeout(vorschlaegeDebounce)
  vorschlaegeDebounce = setTimeout(() => ladeVorschlaege($('vorschlaege-suche').value), 300)
})

// ---------------------------------------------------------------- Kapitel überarbeiten

let ueberarbeitenKapitel = null
let ueberarbeitenUnter = null // optionales Unterkapitel (z. B. "2.1"), grenzt den Wunsch auf den Abschnitt ein
function oeffneUeberarbeiten(nummer, titel, unterkapitel) {
  ueberarbeitenKapitel = nummer
  ueberarbeitenUnter = unterkapitel || null
  const unter = ueberarbeitenUnter ? ` · Unterkapitel ${ueberarbeitenUnter}` : ''
  $('ueberarbeiten-titel').textContent = `Kapitel ${nummer} überarbeiten${titel ? ': ' + titel : ''}${unter}`
  oeffneOverlay('ueberarbeiten-overlay', 'ueberarbeiten-wunsch')
}
$('ueberarbeiten-schliessen').onclick = () => schliesseOverlay('ueberarbeiten-overlay')
$('ueberarbeiten-overlay').onclick = (e) => {
  if (e.target === $('ueberarbeiten-overlay')) schliesseOverlay('ueberarbeiten-overlay')
}
$('ueberarbeiten-start').onclick = () => {
  const wunsch = $('ueberarbeiten-wunsch').value.trim()
  if (!wunsch || ueberarbeitenKapitel == null) return
  // Ist ein Unterkapitel gewählt, dem Wunsch voranstellen — der schreibagent grenzt die Änderung dann
  // auf diesen Abschnitt ein (die Claim-Anker tun das ohnehin punktgenau).
  const voll = ueberarbeitenUnter ? `Unterkapitel ${ueberarbeitenUnter}: ${wunsch}` : wunsch
  schliesseOverlay('ueberarbeiten-overlay')
  $('ueberarbeiten-wunsch').value = ''
  aktion({ was: 'ueberarbeiten', nummer: ueberarbeitenKapitel, wunsch: voll })
}

// ---------------------------------------------------------------- Quelle korrigieren

// Einfache Textfelder (inkl. Notiz-Textarea, verhaelt sich fuer .value gleich): 1:1 zwischen
// Register-Spalte und Feld-ID. relevanz/status sind Auswahlfelder mit eigenem Standardwert und
// werden deshalb getrennt behandelt (s. QK_SELECTFELDER).
const QK_TEXTFELDER = [
  { feld: 'key', id: 'qk-key' },
  { feld: 'autor', id: 'qk-autor' },
  { feld: 'jahr', id: 'qk-jahr' },
  { feld: 'auflage', id: 'qk-auflage' },
  { feld: 'titel', id: 'qk-titel' },
  { feld: 'typ', id: 'qk-typ' },
  { feld: 'datei', id: 'qk-datei' },
  { feld: 'notiz', id: 'qk-notiz' },
]
const QK_SELECTFELDER = [
  { feld: 'relevanz', id: 'qk-relevanz', standard: '' },
  { feld: 'status', id: 'qk-status', standard: 'NEU' }, // gleicher Standard wie die Anzeige in renderQuellen
]

// select.value hat in einigen DOM-Implementierungen (unser Test-DOM linkedom eingeschlossen) keinen
// Setter, nur einen Getter ueber das erste option[selected] -- Setzen ueber die Option selbst ist
// die portable Variante und funktioniert gleichermassen im echten Browser. Nur die GEWAEHLTE Option
// anfassen (nicht alle auf false setzen): ein <select> ist Single-Choice, das Setzen einer Option auf
// selected=true raeumt die vorige Auswahl bereits selbst ab.
function setzeSelectWert(id, wert) {
  const treffer = [...$(id).options].find((opt) => opt.value === wert)
  if (treffer) treffer.selected = true
}

let korrigierenOriginal = null // Snapshot der Quelle beim Oeffnen -- Grundlage fuer den Diff beim Speichern
function oeffneQuelleKorrigieren(quelle) {
  korrigierenOriginal = quelle
  $('quelle-korrigieren-titel').textContent = `Quelle korrigieren: ${quelle.titel || quelle.key || 'ohne Titel'}`
  for (const { feld, id } of QK_TEXTFELDER) $(id).value = quelle[feld] || ''
  for (const { feld, id, standard } of QK_SELECTFELDER) setzeSelectWert(id, quelle[feld] || standard)
  $('qk-begruendung').value = ''
  $('qk-fehler').hidden = true
  $('qk-fehler').textContent = ''
  aktualisiereBegruendungssichtbarkeit()
  aktualisiereQkSpeichernKnopf()
  oeffneOverlay('quelle-korrigieren-overlay', 'qk-key')
}

/** CITABLE/VERWORFEN sind Entscheidungen, die eine Begruendung tragen (landet im Register und in
 * decisions.md) -- verlangt wird sie aber nur, wenn der Status GERADE JETZT dorthin WECHSELT.
 *
 * Die blosse Auswahl reicht nicht als Bedingung: Beim Oeffnen steht im Feld der bereits gespeicherte
 * Status. Wer an einer laengst zitierfaehigen Quelle nur einen Tippfehler im Autor richtigstellt,
 * muesste sonst eine Begruendung fuer eine Entscheidung erfinden, die er gar nicht trifft -- und
 * koennte ohne sie nicht speichern. Der Server sieht es genauso (register-schreiben.mjs verlangt den
 * Grund an `statusGeaendert`); waere die Oberflaeche hier strenger, sperrte sie einen Fall, den die
 * Regel ausdruecklich erlaubt. */
function brauchtBegruendung() {
  const jetzt = $('qk-status').value
  const vorher = (korrigierenOriginal?.status || 'NEU').toUpperCase()
  return jetzt !== vorher && ['CITABLE', 'VERWORFEN'].includes(jetzt)
}
function aktualisiereBegruendungssichtbarkeit() {
  $('qk-begruendung-feld').hidden = !brauchtBegruendung()
}
function aktualisiereQkSpeichernKnopf() {
  $('qk-speichern').disabled = brauchtBegruendung() && !$('qk-begruendung').value.trim()
}
$('qk-status').addEventListener('change', () => {
  aktualisiereBegruendungssichtbarkeit()
  aktualisiereQkSpeichernKnopf()
})
$('qk-begruendung').addEventListener('input', aktualisiereQkSpeichernKnopf)

/** Nur tatsaechlich geaenderte Felder gehen an den Server (Vertrag: "Sende in aenderungen NUR die
 * Felder, die der Mensch tatsaechlich geaendert hat"). */
function sammleQkAenderungen() {
  const aenderungen = {}
  for (const { feld, id } of QK_TEXTFELDER) {
    const wert = $(id).value.trim()
    const original = (korrigierenOriginal[feld] || '').toString().trim()
    if (wert !== original) aenderungen[feld] = wert
  }
  for (const { feld, id, standard } of QK_SELECTFELDER) {
    const wert = $(id).value
    const original = korrigierenOriginal[feld] || standard
    if (wert !== original) aenderungen[feld] = wert
  }
  return aenderungen
}
async function sendeQkKorrektur() {
  if (!korrigierenOriginal) return
  const aenderungen = sammleQkAenderungen()
  if (!Object.keys(aenderungen).length) {
    schliesseOverlay('quelle-korrigieren-overlay')
    return
  }
  const body = { key: korrigierenOriginal.key, aenderungen }
  const begruendung = $('qk-begruendung').value.trim()
  if (begruendung) body.grund = begruendung
  $('qk-speichern').disabled = true
  try {
    await api('/api/quelle-korrigieren', body)
    // Erst nach bestaetigtem Erfolg schliessen -- bei 400/409 bleiben Overlay und Eingaben erhalten,
    // die Fehlermeldung erscheint im Klartext (gleiches Muster wie torEntscheidung oben).
    schliesseOverlay('quelle-korrigieren-overlay')
  } catch (e) {
    $('qk-fehler').textContent = e.message
    $('qk-fehler').hidden = false
  } finally {
    aktualisiereQkSpeichernKnopf()
  }
}
$('qk-speichern').onclick = sendeQkKorrektur
$('qk-abbrechen').onclick = () => schliesseOverlay('quelle-korrigieren-overlay')
$('qk-schliessen').onclick = () => schliesseOverlay('quelle-korrigieren-overlay')
$('quelle-korrigieren-overlay').onclick = (e) => {
  if (e.target === $('quelle-korrigieren-overlay')) schliesseOverlay('quelle-korrigieren-overlay')
}

// ---------------------------------------------------------------- Tastatur

// Escape schliesst das offene Overlay (mit Fokus-Rueckgabe). Enter (ohne Shift) sendet in den Feldern.
const overlays = ['datei-overlay', 'lese-overlay', 'thema-overlay', 'ueberarbeiten-overlay', 'quelle-korrigieren-overlay', 'sammel-klaerung-overlay']
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const offen = overlays.find((id) => !$(id).hidden)
    if (offen) schliesseOverlay(offen)
  }
})
function enterSendet(feldId, aktion) {
  $(feldId).addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      aktion()
    }
  })
}
enterSendet('thema-eingabe', () => $('thema-start').click())
enterSendet('ueberarbeiten-wunsch', () => $('ueberarbeiten-start').click())
enterSendet('chat-eingabe', () => {
  if (aktiverRun) sendeNachricht(aktiverRun.id)
})

// ---------------------------------------------------------------- Theme

const themeSchalter = $('theme-schalter')
const gespeichert = localStorage.getItem('theme')
if (gespeichert) document.documentElement.dataset.theme = gespeichert
themeSchalter.onclick = () => {
  const jetzt = document.documentElement.dataset.theme
  const neu = jetzt === 'dark' ? 'light' : jetzt === 'light' ? 'dark' : 'dark'
  document.documentElement.dataset.theme = neu
  localStorage.setItem('theme', neu)
}

// ---------------------------------------------------------------- Start

// Die Kosten-Anzeige einmal beschriften, BEVOR das erste Token-Ereignis kommt. Sonst bleibt der
// Knopf textlos -- und ein textloser Knopf ist hier nicht bloss unbeschriftet, sondern schrumpft auf
// wenige Pixel zusammen und ist auf dem Bildschirm faktisch nicht vorhanden. Da renderKosten() bisher
// ausschliesslich im Token-Handler lief, war die Kostenuebersicht vor dem ersten Lauf unsichtbar --
// und nach jedem Reload wieder, weil sitzungTokens nur im Browser-Tab lebt (die Historie im Popover
// ist davon unabhaengig und ueberdauert Sitzungen).
renderKosten()

verbinde()
