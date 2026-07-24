/**
 * Der Motor: fuehrt das Claude Agent SDK und macht aus einem Lauf eine Folge von Ereignissen,
 * die das Cockpit rendern kann. Genau EIN Lauf ist zugleich aktiv (die Orchestrator-Sperre
 * garantiert das); der Motor haelt ihn als Singleton.
 *
 * Ein-Turn-pro-Query, verbunden durch resume:
 * Jeder Prompt (Start oder Tor-Freigabe oder freie Nachricht) laeuft als eigene query() bis zu
 * ihrem result und endet dann sauber. Der Kontext lebt nicht im offenen Prozess, sondern im
 * SDK-Transcript — der Folge-Turn haengt per options.resume an dieselbe session_id an. Der Spike
 * hat genau das verifiziert (eine Session ueberlebt sogar den Prozess-Neustart). Das ist robuster
 * als einen Input-Kanal ueber Tor-Pausen offenzuhalten und macht die Wiederaufnahme nach einem
 * Server-Neustart zum Normalfall statt zum Sonderfall.
 *
 * Tore als Fakten — die zentrale Designentscheidung:
 * Der Motor vertraut NICHT darauf, dass das Modell an einem Tor von selbst anhaelt und status.md
 * pflegt. Nach jedem Turn-Ende fragt er den torPruefer, der am DATEISYSTEM nachsieht, ob ein
 * menschliches Tor erreicht ist. Erst nach gespeicherter Freigabe geht der naechste Prompt raus.
 */
import { EventEmitter } from 'node:events'
import { query as echtesQuery } from '@anthropic-ai/claude-agent-sdk'
import { SDK_BASE_OPTIONS } from './config.mjs'
import { uebersetze } from './stream.mjs'
import * as runs from './runs.mjs'
import { torPrueferFuer } from './tor-pruefer.mjs'
import { schreibeEreignis } from './verlauf-persistenz.mjs'
import { vermerkeLauf } from './token-historie.mjs'
import {
  liesRegisterSchnappschussSync,
  pruefeRegisterDrift,
  beschreibeBefunde,
} from './register-schreiben.mjs'

// Wie oft der Motor einen unfertigen Schritt (Kapitel/Reviews fehlen noch) automatisch fortsetzt,
// bevor er aufgibt. Ohne Deckel liefe ein Agent, der den Schritt partout nicht abschliesst, endlos
// (und teuer). Nach Erreichen der Grenze endet der Lauf ehrlich auf FEHLER statt still auf FERTIG.
const MAX_FORTSETZUNGEN = 6

// Schutz gegen einen Lauf, der INNERHALB einer einzigen query() nie zu einem sauberen Ende kommt.
// Beobachtet im Thesis-Testlauf (B-1, gui/TESTLAUF-BEFUNDE.md): der /kapitel-Orchestrator oszillierte
// nach den Reviews zwischen schreibagent und zitations-pruefer auf claim-register.csv, der
// Tokenverbrauch stieg von ~1,3 Mio. auf ~8,8 Mio. — MAX_FORTSETZUNGEN greift hier NICHT, weil das
// bereits alles EIN Turn ist (der Motor bekommt gar keine Gelegenheit, zwischen Turns zu deckeln).
// Zwei unabhaengige, fuer sich hinreichende Signale gegen genau dieses Muster:
//   - Token-Deckel: harte Obergrenze PRO Subagenten-Instanz (nicht global pro Turn), gemessen an der
//     REALEN Arbeit (uncached input + output), nicht an billigen Cache-Reads. So faellt ein legitimer
//     paralleler Fanout (10 quellen-scanner ueber grosse Sidecars, millionenfach cache_read) nicht mehr
//     faelschlich unter den Deckel, ein echter Einzelagenten-Runaway aber weiterhin (Q-5, BEFUNDE).
//   - Wiederholungs-Erkennung: dieselbe schreibende/aufrufende Aktion (Write/Edit einer Datei, Task an
//     denselben Subagenten) taucht zu oft in einem gleitenden Fenster der juengsten Werkzeugaufrufe auf
//     -> Oszillation statt Fortschritt. Lesezugriffe (Read/Grep/Glob) zaehlen bewusst nicht mit, die
//     wiederholen sich auch in gesunden Laeufen legitim oft.
const MAX_TOKENS_PRO_TURN = 4_000_000
const WIEDERHOLUNGS_FENSTER = 24
const WIEDERHOLUNGS_SCHWELLE = 6
// Budget-Schluessel fuer den Haupt-Turn (usage-Events ohne parent_tool_use_id) — vom Subagenten-
// Budget getrennt, damit der Orchestrator nicht mit den Subagenten in einen Topf faellt.
const HAUPT_SCHLUESSEL = '__haupt__'

// Klartext-Meldungen fuer die Oberflaeche einer Nutzerin ohne Systemkenntnis (Befund 3,
// Frontend-Review): die Diagnose-Strings oben (Token-Budget, Werkzeugaufrufe, interne Bug-ID
// "B-1") und jede rohe Node-/SDK-Fehlermeldung (String(e?.message || e)) sind fuer Entwickler
// gedacht und bleiben in run.fehler/den Server-Logs erhalten -- aber niemals in der UI. Jeder
// Fehlerpfad liefert zusaetzlich diese feste, laienverstaendliche Variante als `anzeige`
// (Ereignis) bzw. `fehlerAnzeige` (persistierter Lauf).
const WAECHTER_ANZEIGE =
  'Der Schritt lief ungewöhnlich lange und wurde vorsorglich abgebrochen (vermutlich eine ' +
  'Endlosschleife, kein inhaltlicher Fehler). Du kannst es erneut versuchen.'
const TECHNISCHER_FEHLER_ANZEIGE =
  'Der Schritt konnte nicht sauber beendet werden. Technische Details stehen im Server-Protokoll.'

/** Beobachtet einen laufenden Turn und liefert einen Abbruchgrund, sobald Token- oder
 * Wiederholungs-Deckel ueberschritten sind — sonst null. Reiner, isoliert testbarer Zustand pro Turn. */
function neuerLoopWaechter() {
  // Token-Budget PRO Subagenten-Instanz statt global pro Turn (Schluessel: ev.subagent =
  // parent_tool_use_id; der Haupt-Turn ohne Elter faellt unter HAUPT_SCHLUESSEL). Ein 10-fach-Fanout
  // bekommt so 10 getrennte Budgets — ein echter Runaway innerhalb EINES Agenten reisst weiterhin den
  // Deckel, ein gesunder paralleler Scan nicht mehr. Gezaehlt wird nur REALE Arbeit (ev.inputUncached
  // + Output), nicht die billigen Cache-Reads (siehe stream.mjs). Fehlt inputUncached (Alt-/Fake-
  // Events, die nicht durch uebersetze() liefen), faellt es auf das cache-inklusive input zurueck.
  const tokenSummen = new Map()
  const verlauf = []
  return function pruefe(ev) {
    if (ev.art === 'usage') {
      const schluessel = ev.subagent || HAUPT_SCHLUESSEL
      const real = (ev.inputUncached != null ? ev.inputUncached : ev.input || 0) + (ev.output || 0)
      const summe = (tokenSummen.get(schluessel) || 0) + real
      tokenSummen.set(schluessel, summe)
      if (summe > MAX_TOKENS_PRO_TURN) {
        return (
          `Abgebrochen: Token-Budget fuer einen einzelnen Zug ueberschritten ` +
          `(${(summe / 1e6).toFixed(1)} Mio.). Vermutlich eine Oszillationsschleife (siehe B-1).`
        )
      }
    } else if (ev.art === 'werkzeug') {
      const signatur = werkzeugSignatur(ev)
      if (signatur) {
        verlauf.push(signatur)
        if (verlauf.length > WIEDERHOLUNGS_FENSTER) verlauf.shift()
        const anzahl = verlauf.filter((s) => s === signatur).length
        if (anzahl >= WIEDERHOLUNGS_SCHWELLE) {
          return (
            `Abgebrochen: dieselbe Aktion (${signatur}) wiederholte sich ${anzahl}x in den ` +
            `letzten ${verlauf.length} Werkzeugaufrufen — vermutlich eine Endlosschleife.`
          )
        }
      }
    }
    return null
  }
}

/**
 * Signatur fuer die Wiederholungs-Erkennung. Nutzt die inhaltsbewusste `rohSignatur` aus stream.mjs
 * (Hash von old_string/new_string bzw. Task-description), falls vorhanden — sonst faellt eine
 * pfadbasierte Naeherung auf reinen Pfad/Subagent-Typ zurueck (Kompatibilitaet zu Fake-SDK-Messages
 * ohne rohSignatur, z.B. in aelteren Tests).
 *
 * Ohne Inhaltsbezug bricht der Waechter legitime Muster faelschlich ab: 16 parallele Task-Aufrufe
 * an denselben Subagenten-Typ (z.B. /scan-quellen) oder viele sequentielle, inhaltlich verschiedene
 * Edits derselben Datei (z.B. 24 Claim-Zeilen in claim-register.csv — ironischerweise genau die
 * Datei der echten B-1-Oszillation). Erst der Inhalt unterscheidet "24x verschiedene Zeile angehaengt"
 * (kein Alarm) von "6x dieselbe Aenderung wiederholt" (echte Schleife).
 */
function werkzeugSignatur(ev) {
  if (ev.rohSignatur) return ev.rohSignatur
  if (ev.name === 'Write' || ev.name === 'Edit') return `${ev.name}:${ev.input}`
  if (ev.name === 'Task') return `Task:${ev.subagentType || ev.input}`
  return null
}

/** Zustaende, aus denen ein Lauf nicht mehr in einen echten neuen SDK-Turn zurueckversetzt werden
 * darf — sonst koennte ein veralteter Browser-Tab oder ein doppelter Klick einen laengst beendeten
 * Lauf per resume wiederbeleben (echte Kosten, echte Schreibzugriffe auf ein schon abgeschlossenes
 * Kapitel). Siehe torEntscheidung()/nachricht(). */
const TERMINAL_ZUSTAENDE = new Set([runs.ZUSTAND.FERTIG, runs.ZUSTAND.FEHLER, runs.ZUSTAND.ABGEBROCHEN])

/**
 * Schluessel der Restgroesse in der Modell-Aufschluesselung eines Historien-Eintrags (Befund T-1):
 * die Tokens, die das SDK zwar gezaehlt, aber keinem Modell zugeordnet hat. Ein eigener Schluessel
 * statt einer Verteilung auf die bekannten Modelle — welchem Modell sie zufielen, WEISS niemand,
 * und geraten waere hier dasselbe wie erfunden.
 */
export const OHNE_ZUORDNUNG = '__ohne_zuordnung__'

export class Engine extends EventEmitter {
  /**
   * @param queryFn  die SDK-query-Funktion. Standardmaessig das echte SDK; Tests reichen einen
   *                 Fake herein, um die Tor-Zustandsmaschine ohne echten Modell-Lauf zu pruefen.
   */
  constructor(queryFn = echtesQuery) {
    super()
    this._query = queryFn
    this.aktiv = null // { runId, abort } — der gerade laufende Turn
    // Tor-Pruefer gehoeren zum LAUF, nicht zum Turn: sie muessen die Tor-Pause ueberdauern,
    // sonst haelt ein /kapitel-Lauf nach TOR 3 nie an TOR 4 an. Nach Serverneustart sind sie
    // weg (Closures im Speicher) -> _sichereTorPruefer() baut sie per torPrueferFuer(run) allein
    // aus dem persistierten Lauf-Zustand wieder auf (siehe tor-pruefer.mjs).
    this.torPruefer = new Map() // runId -> async (run) => ({tor, frage} | {fortsetzen} | null)
    // Zaehlt je Lauf, wie oft ein unfertiger Schritt automatisch fortgesetzt wurde (Deckel gegen
    // Endlosschleifen). runId -> Anzahl. Wird geleert, sobald ein Tor/Ende erreicht ist.
    this.fortsetzungen = new Map()
    // Verlaufs-Puffer des zuletzt aktiven Laufs: damit ein Browser-Reload mitten im Lauf den
    // bisherigen Live-Verlauf wiederbekommt (das Ziel "Fortschritt live sehen" darf ein Reload
    // nicht zunichtemachen). Nur die Ereignisse EINES Laufs, begrenzt. seqZaehler vergibt jedem
    // Ereignis eine pro-Lauf monoton steigende seq (ab 1) fuers idempotente Reconnect-Nachspielen.
    this.verlauf = { runId: null, ereignisse: [], seqZaehler: 0 }
    // Jedes eigene Ereignis mitschneiden (an die Verlaufs-Historie anhaengen).
    this.on('ereignis', (runId, ev) => this._merkeVerlauf(runId, ev))
    // Token-/Kosten-Summe je Lauf (kann mehrere Turns umfassen) fuer die sitzungsuebergreifende
    // Historie -- runId -> { input, output, kostenUsd, modelle }. Wird bei lauf_ende geschrieben
    // und geleert.
    this.tokenSummen = new Map()
    this.on('ereignis', (runId, ev) => this._trackKosten(runId, ev))
    // Stand des quellen-register.csv beim START eines Laufs (Befund T-2). Der Vergleich am Ende
    // macht einen still verlorenen Eintrag sichtbar. runId -> Schnappschuss (oder null).
    this.registerSchnappschuesse = new Map()
    this.on('ereignis', (runId, ev) => {
      if (ev.art === 'lauf_ende') this.registerSchnappschuesse.delete(runId)
    })
  }

  _trackKosten(runId, ev) {
    let summe = this.tokenSummen.get(runId)
    if (!summe) {
      summe = { input: 0, output: 0, kostenUsd: 0, modelle: {} }
      this.tokenSummen.set(runId, summe)
    }
    if (ev.art === 'usage') {
      summe.input += ev.input || 0
      summe.output += ev.output || 0
    } else if (ev.art === 'ende') {
      if (ev.kostenUsd != null) summe.kostenUsd += ev.kostenUsd
      // Jedes Turn-Ende bringt die Aufschluesselung SEINES Turns. Ein Lauf umfasst mehrere Turns
      // (Tor-Pausen, Fortsetzungen, freie Nachrichten) -- deshalb je Modell ADDIEREN und nicht
      // ersetzen: sonst zaehlte am Ende nur der letzte Turn, und die Aufschluesselung stuende im
      // Widerspruch zur Gesamtsumme oben, die ueber alle Turns laeuft.
      if (ev.modelle) addiereModelle(summe.modelle, ev.modelle)
    } else if (ev.art === 'lauf_ende') {
      this.tokenSummen.delete(runId)
      if (summe.input || summe.output || summe.kostenUsd) {
        const modelle = mitRestgroesse(summe)
        runs
          .findRun(runId)
          .then((run) =>
            vermerkeLauf({
              runId,
              art: run?.art || null,
              titel: run?.titel || null,
              datum: new Date().toISOString(),
              inputTokens: summe.input,
              outputTokens: summe.output,
              kostenUsd: summe.kostenUsd,
              // Optionales Feld: gibt es weder eine Aufschluesselung noch eine Restgroesse (ein Lauf
              // ganz ohne Verbrauch), wird es GANZ weggelassen (kein leeres Objekt) -- Leser muessen
              // ohnehin mit Alt-Eintraegen ohne `modelle` umgehen koennen.
              ...(Object.keys(modelle).length ? { modelle } : {}),
            }),
          )
          .catch(() => {})
      }
    }
  }

  _merkeVerlauf(runId, ev) {
    if (this.verlauf.runId !== runId) {
      // Neuer Lauf -> Historie und seq zuruecksetzen.
      this.verlauf = { runId, ereignisse: [], seqZaehler: 0 }
    }
    // Pro-Lauf monoton steigende seq (ab 1). Dasselbe ev-Objekt wird gleich darauf live gebroadcastet
    // (der Broadcast-Listener ist NACH diesem registriert), traegt die seq also auch im Live-Strom.
    // So kann der Client Reload-Historie und Live-Ereignisse idempotent zusammenfuehren (seq-Filter).
    ev.seq = ++this.verlauf.seqZaehler
    // Nur die fuers Cockpit renderbaren Ereignisse; Verlauf begrenzen (Speicher).
    this.verlauf.ereignisse.push(ev)
    if (this.verlauf.ereignisse.length > 500) this.verlauf.ereignisse.shift()
    // Zusaetzlich (best effort, nie blockierend) auf die Platte mitschreiben -- ueberlebt einen
    // Server-Neustart mitten im Lauf, anders als der reine In-Memory-Puffer oben.
    schreibeEreignis(runId, ev)
  }

  /**
   * Bisherige Ereignisse des aktuell/zuletzt aktiven Laufs — fuer WS-Reconnect-Nachspielen.
   * Gibt eine KOPIE (Slice) zurueck, nie die interne Live-Referenz: der Aufrufer darf den Puffer
   * nicht sehen/veraendern, und ein spaeteres push() darf die schon gesendete Historie nicht mehr
   * mutieren. Jedes Element traegt seine seq.
   */
  verlaufFuer(runId) {
    return this.verlauf.runId === runId ? this.verlauf.ereignisse.slice() : []
  }

  istBeschaeftigt() {
    return this.aktiv !== null
  }

  /**
   * Startet einen neuen Lauf oder setzt einen wartenden fort.
   * @param torPruefer async (run) => ({ tor, frage } | null): nach jedem Turn-Ende befragt.
   */
  async starte(run, prompt, torPruefer) {
    if (this.aktiv) throw new Error('Es laeuft bereits ein Lauf.')
    // Ohne mitgegebenen Pruefer wird er aus dem Lauf REKONSTRUIERT — dieselbe Quelle wie in
    // _sichereTorPruefer(). Nicht etwa ein "immer weiter"-Pruefer: der liesse einen Lauf durch jedes
    // menschliche Tor hindurchlaufen und wuerde Grundgesetz 4 aushebeln. Fuer Laufarten ohne Tor
    // (vorgaben, preview, build-final) liefert torPrueferFuer ohnehin genau das.
    this.torPruefer.set(run.id, torPruefer || torPrueferFuer(run))
    // Vergleichsstand des Quellen-Registers, gelesen BEVOR der erste Prompt hinausgeht (Befund T-2).
    // Bewusst synchron: ein await zwischen der aktiv-Pruefung oben und dem Turn-Start unten oeffnete
    // ein Fenster, durch das ein zweiter Start schluepfen koennte.
    this.registerSchnappschuesse.set(run.id, liesRegisterSchnappschussSync())
    this._laufeTurn(run, prompt)
    return run
  }

  /**
   * Nach einem Lauf: Hat das Register still einen Eintrag verloren? (Befund T-2)
   *
   * Aufgerufen wird das an genau EINER Stelle — nach dem sauberen Ende eines Laufs, wenn der
   * Tor-Pruefer nichts mehr offen sieht und der Zustand bereits als FERTIG persistiert ist. NICHT
   * nach einem Turn (eine runId ueberspannt Tor-Pausen, Chat-Nachrichten und automatische
   * Fortsetzungen — dazwischen ist die Datei berechtigterweise unfertig) und NICHT nach einem
   * Abbruch oder Fehler: dort haette ein mittendrin gestoppter Agent einen halben Schreibvorgang
   * hinterlassen koennen, und eine Meldung darueber waere geraten statt belegt.
   *
   * Die Meldung ist eine Meldung, kein Gate: Der Lauf bleibt FERTIG, es wird nichts blockiert und
   * vor allem nichts wiederhergestellt. Ein Fehler in der Pruefung selbst bleibt folgenlos — eine
   * Kontrolle, die gute Laeufe kaputtmacht, wird abgeschaltet statt repariert.
   */
  async _pruefeRegisterDrift(runId) {
    const vorher = this.registerSchnappschuesse.get(runId)
    if (!vorher) return
    try {
      const befunde = await pruefeRegisterDrift(vorher)
      const text = beschreibeBefunde(befunde)
      if (!text) return
      this.emit('ereignis', runId, {
        // `text` ist die Art, die die Oberflaeche heute schon mehrzeilig darstellen kann; das
        // Merkmal `pruefung` hebt die Meldung fuer eine spaetere, deutlichere Darstellung heraus,
        // ohne dass sie bis dahin unsichtbar waere.
        art: 'text',
        pruefung: 'register',
        schwere: befunde.some((b) => b.schwere === 'ernst') ? 'ernst' : 'hinweis',
        befunde,
        text,
      })
    } catch {
      // bewusst still: die Pruefung darf einen erfolgreichen Lauf nie nachtraeglich beschaedigen
    }
  }

  /** Stellt sicher, dass fuer den Lauf ein Tor-Pruefer im Speicher liegt (Rekonstruktion nach Neustart). */
  _sichereTorPruefer(run) {
    if (!this.torPruefer.has(run.id)) this.torPruefer.set(run.id, torPrueferFuer(run))
  }

  /**
   * Reserviert den Motor SYNCHRON (vor dem ersten await) fuer einen Lauf. Doppelklick-Schutz:
   * ohne diese Riegelung passieren zwei quasi-gleichzeitige Aktionen beide den aktiv-Check (aktiv
   * wird sonst erst spaeter in _laufeTurn gesetzt) und starten zwei Turns auf derselben Session.
   * Wirft, wenn schon etwas aktiv/reserviert ist. Der Platzhalter wird von _laufeTurn ersetzt.
   */
  _reserviere(runId) {
    if (this.aktiv) {
      if (this.aktiv.runId !== runId) throw new Error('Es laeuft bereits ein anderer Lauf.')
      throw new Error('Dieser Lauf wird gerade schon bearbeitet.')
    }
    const reservierung = { runId, abort: new AbortController(), platzhalter: true }
    this.aktiv = reservierung
    return reservierung
  }

  /** Gibt eine Reservierung wieder frei — aber nur, wenn sie noch die aktuelle ist (kein Turn/Abbruch dazwischen). */
  _entriegele(reservierung) {
    if (this.aktiv === reservierung) this.aktiv = null
  }

  /**
   * Prueft, ob die eigene Reservierung nach einem await noch gilt. torEntscheidung()/nachricht()
   * reservieren synchron und awaiten danach mehrfach (findRun/updateRun). Faellt in so ein Fenster ein
   * abbrechen(runId), setzt es this.aktiv=null (und abortet die Reservierung) und persistiert ABGEBROCHEN.
   * Nach jedem await muss deshalb neu geprueft werden: gilt die Reservierung nicht mehr, darf KEIN
   * updateRun(LAEUFT) den Abbruch ueberschreiben und KEIN neuer Turn starten — der Aufrufer steigt still aus.
   */
  _reservierungGiltNoch(reservierung) {
    return this.aktiv === reservierung && !reservierung.abort.signal.aborted
  }

  /** Der Mensch hat an einem Tor entschieden. */
  async torEntscheidung(runId, { freigegeben, kommentar }) {
    const reservierung = this._reserviere(runId) // synchron riegeln (Doppelklick-Schutz)
    try {
      const run = await runs.findRun(runId)
      if (!run) throw new Error('Lauf unbekannt.')
      // Ein laengst beendeter Lauf (FERTIG/FEHLER/ABGEBROCHEN) darf NIE per Tor-Entscheidung wieder
      // in einen echten neuen SDK-Turn zurueckversetzt werden — sonst wuerde ein veralteter Tab oder
      // ein doppelter Klick einen abgeschlossenen Lauf per resume wiederbeleben (echte Kosten, echte
      // Schreibzugriffe auf ein schon fertiges Kapitel).
      if (TERMINAL_ZUSTAENDE.has(run.zustand)) throw new Error('Dieser Lauf ist bereits beendet.')
      // Ein abbrechen(runId) im await-Fenster hat bereits ABGEBROCHEN gesetzt -> still aussteigen,
      // NICHT auf LAEUFT ueberschreiben, KEINEN Turn starten. aktiv ist dann schon null (kein entriegele noetig).
      if (!this._reservierungGiltNoch(reservierung)) return
      // WICHTIG: run.tor lesen, BEVOR wir es beim Statuswechsel nullen.
      const tor = run.tor
      const prompt = freigegeben ? freigabeText(tor, kommentar) : ablehnungsText(tor, kommentar)
      this._sichereTorPruefer(run)
      // Freigabe persistieren, BEVOR der naechste Turn laeuft: der Tor-Pruefer liest freigegebeneTore
      // und darf dasselbe Tor dann nicht erneut anhalten. Ablehnung vermerkt NICHTS -> Tor triggert wieder.
      if (freigegeben && tor != null) await runs.markiereTorFrei(runId, tor)
      if (!this._reservierungGiltNoch(reservierung)) return // Abbruch im markiereTorFrei-await-Fenster
      await runs.updateRun(runId, { zustand: runs.ZUSTAND.LAEUFT, tor: null, torFrage: null })
      if (!this._reservierungGiltNoch(reservierung)) return // Abbruch im updateRun-await-Fenster
      this.emit('ereignis', runId, { art: 'tor_entschieden', freigegeben })
      const frisch = (await runs.findRun(runId)) || run
      if (!this._reservierungGiltNoch(reservierung)) return // Abbruch direkt vor dem Turn-Start
      this._laufeTurn(frisch, prompt) // ersetzt die Reservierung synchron durch den echten Turn
    } catch (e) {
      this._entriegele(reservierung) // Turn kam nie zustande -> Reservierung freigeben
      throw e
    }
  }

  /** Eine freie Nachricht des Menschen in einen wartenden/laufenden Lauf (Chat-Ausweg). */
  async nachricht(runId, text) {
    const reservierung = this._reserviere(runId) // synchron riegeln (Doppelklick-Schutz)
    try {
      const run = await runs.findRun(runId)
      if (!run) throw new Error('Lauf unbekannt.')
      // Siehe torEntscheidung(): ein beendeter Lauf darf nicht per Chat-Nachricht wiederbelebt werden.
      if (TERMINAL_ZUSTAENDE.has(run.zustand)) throw new Error('Dieser Lauf ist bereits beendet.')
      // Abbruch im await-Fenster hat schon ABGEBROCHEN gesetzt -> still aussteigen (kein LAEUFT, kein Turn).
      if (!this._reservierungGiltNoch(reservierung)) return
      this._sichereTorPruefer(run)
      await runs.updateRun(runId, { zustand: runs.ZUSTAND.LAEUFT, tor: null, torFrage: null })
      if (!this._reservierungGiltNoch(reservierung)) return // Abbruch im updateRun-await-Fenster
      this._laufeTurn(run, text)
    } catch (e) {
      this._entriegele(reservierung)
      throw e
    }
  }

  async abbrechen(runId) {
    if (this.aktiv && this.aktiv.runId === runId) {
      this.aktiv.abort.abort()
      this.aktiv = null
    }
    this.torPruefer.delete(runId)
    this.fortsetzungen.delete(runId)
    // Idempotenz-Wache: ein Lauf, der zwischenzeitlich (z.B. durch den Loop-Waechter oder ein
    // reguläres Ende) bereits terminal ist, darf nicht nachtraeglich auf ABGEBROCHEN ueberschrieben
    // werden — sonst kann ein verspaeteter/doppelter Abbrechen-Request ein zweites, widerspruechliches
    // lauf_ende erzeugen (z.B. FEHLER gefolgt von ABGEBROCHEN fuer denselben Lauf). Schliesst KEIN
    // Sub-Millisekunden-Wettrennen (kein Lock), deckt aber den ueberwiegenden Fall ab: der Lauf ist zum
    // Zeitpunkt dieses Aufrufs schon fertig, egal ob normal beendet oder vom Waechter gestoppt.
    const frisch = await runs.findRun(runId)
    if (frisch && TERMINAL_ZUSTAENDE.has(frisch.zustand)) return
    await runs.beenden(runId, runs.ZUSTAND.ABGEBROCHEN)
    this.emit('ereignis', runId, { art: 'abgebrochen' })
    this.emit('ereignis', runId, { art: 'lauf_ende', zustand: runs.ZUSTAND.ABGEBROCHEN })
  }

  /**
   * Ein Turn: eine query() mit genau einem Prompt, bis zum result. Danach entscheidet der
   * torPruefer des Laufs, ob angehalten wird oder der Lauf fertig ist.
   */
  async _laufeTurn(run, prompt) {
    const abort = new AbortController()
    this.aktiv = { runId: run.id, abort }

    const options = { ...SDK_BASE_OPTIONS, abortController: abort }
    if (run.sessionId) options.resume = run.sessionId

    let letzterFehler = false
    // Gesetzt, wenn WIR den Turn wegen Token-/Loop-Deckel abgebrochen haben (nicht der Mensch via
    // abbrechen()). Per break aus der Schleife geholt, NICHT per Exception: ob abort.abort() den
    // SDK-Iterator zum Werfen bringt oder er sich still per return() beendet, ist Implementierungsdetail
    // der SDK-Version — beide Faelle muessen zum selben, sauberen FEHLER-Ende fuehren.
    let waechterGrund = null
    const pruefeWaechter = neuerLoopWaechter()
    try {
      const q = this._query({ prompt, options })
      turnSchleife: for await (const msg of q) {
        for (const ev of uebersetze(msg)) {
          if (ev.art === 'init' && ev.sessionId) await runs.setSession(run.id, ev.sessionId)
          if (ev.art === 'ende') letzterFehler = ev.fehler
          this.emit('ereignis', run.id, ev)
          if (!waechterGrund) {
            waechterGrund = pruefeWaechter(ev)
            if (waechterGrund) {
              abort.abort()
              break turnSchleife
            }
          }
        }
      }
    } catch (e) {
      if (abort.signal.aborted && !waechterGrund) return // bewusst vom Menschen abgebrochen — abbrechen() hat schon aufgeraeumt
      if (!waechterGrund) {
        this.aktiv = null
        this.torPruefer.delete(run.id)
        this.fortsetzungen.delete(run.id)
        const roh = String(e?.message || e)
        await runs.beenden(run.id, runs.ZUSTAND.FEHLER, roh, TECHNISCHER_FEHLER_ANZEIGE)
        this.emit('ereignis', run.id, { art: 'fehler', text: roh, anzeige: TECHNISCHER_FEHLER_ANZEIGE })
        this.emit('ereignis', run.id, { art: 'lauf_ende', zustand: runs.ZUSTAND.FEHLER })
        return
      }
      // waechterGrund ist gesetzt: der Iterator hat beim abort.abort() zusaetzlich geworfen — unten
      // EINHEITLICH behandelt (egal ob geworfen oder per break sauber verlassen).
    }

    if (waechterGrund) {
      // Ein paralleles abbrechen() kann im selben Moment gewonnen haben (this.aktiv zeigt dann nicht
      // mehr auf UNSERE Reservierung) — dann hat es bereits aufgeraeumt und ABGEBROCHEN persistiert;
      // wir duerfen das nicht mit einem zweiten lauf_ende (FEHLER) ueberschreiben.
      if (this.aktiv?.abort !== abort) return
      this.aktiv = null
      this.torPruefer.delete(run.id)
      this.fortsetzungen.delete(run.id)
      await runs.beenden(run.id, runs.ZUSTAND.FEHLER, waechterGrund, WAECHTER_ANZEIGE)
      this.emit('ereignis', run.id, { art: 'fehler', text: waechterGrund, anzeige: WAECHTER_ANZEIGE })
      this.emit('ereignis', run.id, { art: 'lauf_ende', zustand: runs.ZUSTAND.FEHLER })
      return
    }

    // ---- Nachbearbeitung des Turns -------------------------------------------------------------
    // Hier lauern drei Gefahren, alle ueber die folgenden awaits:
    //   (a) Ein paralleles abbrechen() greift ein (aktiv=null, torPruefer weg, ABGEBROCHEN). Dann muss
    //       abbrechen() EINDEUTIG gewinnen: die Nachbearbeitung steigt still aus, statt den Lauf
    //       faelschlich auf FERTIG zu kippen (zweites lauf_ende). Merkmal fuer "noch der aktive Turn":
    //       der eigene AbortController ist unberuehrt und noch als this.aktiv registriert.
    //   (b) Ein Pruefer/runs-Aufruf wirft. Dann darf der Motor nicht dauerhaft busy haengen: das
    //       finally gibt aktiv frei, der catch setzt den Lauf sauber auf FEHLER (analog Query-Schleife).
    //   (c) Der Schritt ist noch nicht abgeschlossen (Kapitel/Reviews fehlen nach TOR-3-Freigabe): der
    //       Pruefer liefert dann {fortsetzen:true}. Der Lauf darf NICHT still auf FERTIG gehen; wir
    //       setzen ihn begrenzt fort (oder enden nach dem Deckel auf FEHLER).
    const nochAktiv = () => this.aktiv?.abort === abort && !abort.signal.aborted
    let fortsetzung = null // { run, prompt } wenn ein Fortsetzungs-Turn ausgeloest werden soll
    try {
      if (!nochAktiv()) return
      const frisch = (await runs.findRun(run.id)) || run
      if (!nochAktiv()) return
      const pruefer = this.torPruefer.get(run.id)
      const ergebnis = pruefer ? await pruefer(frisch) : null
      if (!nochAktiv()) return

      if (ergebnis && ergebnis.fortsetzen) {
        // (c) Schritt noch nicht fertig — begrenzt fortsetzen statt still auf FERTIG.
        const n = (this.fortsetzungen.get(run.id) || 0) + 1
        if (n > MAX_FORTSETZUNGEN) {
          this.fortsetzungen.delete(run.id)
          this.torPruefer.delete(run.id)
          const msg = 'Der Schritt wurde nach mehreren Anlaeufen nicht abgeschlossen (Kapitel/Reviews fehlen weiterhin).'
          await runs.beenden(run.id, runs.ZUSTAND.FEHLER, msg, msg)
          this.emit('ereignis', run.id, { art: 'fehler', text: msg, anzeige: msg })
          this.emit('ereignis', run.id, { art: 'lauf_ende', zustand: runs.ZUSTAND.FEHLER })
        } else {
          this.fortsetzungen.set(run.id, n)
          fortsetzung = { run: frisch, prompt: ergebnis.prompt || standardFortsetzung() }
        }
      } else if (ergebnis) {
        // Menschliches Tor erreicht — anhalten, torPruefer bleibt fuer den naechsten Turn erhalten.
        this.fortsetzungen.delete(run.id)
        await runs.haltAnTor(run.id, ergebnis)
        this.emit('ereignis', run.id, { art: 'tor', tor: ergebnis.tor, frage: ergebnis.frage })
      } else {
        // Kein Tor, nichts offen -> sauberes Ende.
        this.fortsetzungen.delete(run.id)
        this.torPruefer.delete(run.id)
        const zustand = letzterFehler ? runs.ZUSTAND.FEHLER : runs.ZUSTAND.FERTIG
        const msg = letzterFehler ? 'Der letzte Schritt endete mit einem Fehler.' : null
        await runs.beenden(run.id, zustand, msg, msg)
        // Der einzige Punkt im ganzen Motor, an dem ein Lauf nachweislich sauber zu Ende ist: kein
        // Tor offen, nichts unfertig, Zustand FERTIG persistiert. Nur hier darf die Integritaets-
        // pruefung des Registers laufen (Befund T-2).
        if (!letzterFehler) await this._pruefeRegisterDrift(run.id)
        this.emit('ereignis', run.id, { art: 'lauf_ende', zustand })
      }
    } catch (e) {
      // (b) Nachbearbeitung geworfen: nicht busy haengen bleiben. Aber nur handeln, wenn NICHT parallel
      // abgebrochen wurde (dann hat abbrechen() bereits das letzte Wort).
      if (!abort.signal.aborted) {
        this.fortsetzungen.delete(run.id)
        this.torPruefer.delete(run.id)
        const roh = String(e?.message || e)
        await runs.beenden(run.id, runs.ZUSTAND.FEHLER, roh, TECHNISCHER_FEHLER_ANZEIGE)
        this.emit('ereignis', run.id, { art: 'fehler', text: roh, anzeige: TECHNISCHER_FEHLER_ANZEIGE })
        this.emit('ereignis', run.id, { art: 'lauf_ende', zustand: runs.ZUSTAND.FEHLER })
      }
    } finally {
      // Motor freigeben — aber nur, wenn dieser Turn noch der aktive ist (nicht ein Abbruch/neuer Turn).
      if (this.aktiv?.abort === abort) this.aktiv = null
    }

    // Fortsetzungs-Turn AUSSERHALB des finally starten, damit dessen aktiv-Zuweisung Bestand hat und
    // nicht vom finally dieses Turns wieder genullt wird. Nicht mehr, wenn inzwischen abgebrochen wurde.
    if (fortsetzung && !abort.signal.aborted) {
      this._laufeTurn(fortsetzung.run, fortsetzung.prompt)
    }
  }
}

/**
 * Addiert die Modell-Aufschluesselung EINES Turns auf den Laufs-Akkumulator. Bekannte Modelle
 * wachsen, neue kommen hinzu — ein Lauf kann durchaus mehrere Modelle sehen (Subagenten, ein
 * spaeter geaenderter GUI_MODEL-Standard bei fortgesetztem Lauf).
 */
/**
 * Die Modell-Aufschluesselung eines Laufs, ergaenzt um die Restgroesse (Befund T-1).
 *
 * Beobachtet wurde: "Insgesamt 14583k Token", darunter Modellzeilen ueber zusammen 4186k. Die
 * Differenz stammte aus Laeufen, die VOR der SDK-result-Message abstuerzten: Ihre usage-Ereignisse
 * waren laengst gezaehlt, eine Aufschluesselung lieferte das SDK aber nie. Diese Tokens fielen
 * damit aus jeder Detailansicht heraus — ausgerechnet die teuren Fehllaeufe wurden unsichtbar, und
 * die Kopfzeile widersprach der Aufschluesselung darunter.
 *
 * Die Restgroesse ist keine Schaetzung, sondern eine Subtraktion zweier gemessener Zahlen; sie wird
 * ausdruecklich NICHT auf die bekannten Modelle verteilt (welches Modell sie verbrannt hat, ist
 * schlicht nicht bekannt). Fehlt nichts, entsteht auch keine Zeile — ein gesunder Lauf soll keinen
 * raetselhaften Restposten zeigen.
 */
function mitRestgroesse(summe) {
  const modelle = {}
  let input = 0
  let output = 0
  let kosten = 0
  for (const [modell, n] of Object.entries(summe.modelle || {})) {
    modelle[modell] = { ...n }
    input += n.inputTokens || 0
    output += n.outputTokens || 0
    kosten += n.kostenUsd || 0
  }
  const restInput = summe.input - input
  const restOutput = summe.output - output
  const restKosten = summe.kostenUsd - kosten
  // Der Kosten-Schwellwert liegt bei einem halben Cent: die Kosten-Seite stimmte schon vorher, und
  // Gleitkomma-Reste von Bruchteilen eines Cents als eigene Zeile auszuweisen waere Rauschen.
  if (restInput > 0 || restOutput > 0 || restKosten >= 0.005) {
    modelle[OHNE_ZUORDNUNG] = {
      inputTokens: Math.max(0, restInput),
      outputTokens: Math.max(0, restOutput),
      kostenUsd: Math.max(0, restKosten),
    }
  }
  return modelle
}

function addiereModelle(ziel, zusatz) {
  for (const [modell, n] of Object.entries(zusatz)) {
    const bisher = ziel[modell] || (ziel[modell] = { inputTokens: 0, outputTokens: 0, kostenUsd: 0 })
    bisher.inputTokens += n.inputTokens || 0
    bisher.outputTokens += n.outputTokens || 0
    bisher.kostenUsd += n.kostenUsd || 0
  }
}

/** Standard-Anstoss, den Schritt wirklich zu Ende zu bringen (falls der Pruefer keinen mitgibt). */
function standardFortsetzung() {
  return (
    'Der vorige Zug endete, aber dieser Schritt ist noch nicht abgeschlossen. Bitte fuehre GENAU ' +
    'diesen Schritt zu Ende (keine neue Phase, kein neues Kapitel beginnen) und beende dann deinen Zug.'
  )
}

function freigabeText(tor, kommentar) {
  const k = kommentar ? `\n\nAnmerkung des Menschen: ${kommentar}` : ''
  const torWort = typeof tor === 'number' ? `TOR ${tor}` : 'die Sichtung'
  // Wichtig: Freigabe heisst "diesen Schritt abschliessen", NICHT "die naechste Phase beginnen".
  // Jeder Workflow-Schritt (Gliederung, ein Kapitel, der Build) ist eine eigene, bewusste
  // Aktion des Menschen ueber einen Knopf. Ohne diese Bremse startet der Agent nach TOR 1
  // eigenmaechtig die Gliederung usw. — das nimmt dem Menschen die Steuerung aus der Hand.
  return (
    `Der Mensch hat ${torWort} ausdruecklich freigegeben/bestaetigt.${k}\n\n` +
    `Halte die Freigabe fest, wo es der Workflow vorsieht (z. B. projekt/decisions.md und ` +
    `projekt/status.md), und bringe NUR die unmittelbar zu diesem Schritt gehoerenden ` +
    `Folgeaufgaben zu Ende. Beginne danach KEINE neue Phase und KEIN neues Kapitel von dir aus — ` +
    `der naechste Schritt ist eine eigene Entscheidung des Menschen. Wenn dieser Schritt erledigt ` +
    `ist, fasse in ein, zwei Saetzen zusammen, was jetzt ansteht, und beende deinen Zug.`
  )
}

function ablehnungsText(tor, kommentar) {
  const k = kommentar ? `\n\nBegruendung/Aenderungswunsch: ${kommentar}` : ''
  const torWort = typeof tor === 'number' ? `TOR ${tor}` : 'die Sichtung'
  return `Der Mensch hat ${torWort} NICHT freigegeben und moechte Aenderungen.${k}\n\nUeberarbeite entsprechend und lege das Ergebnis erneut zur Freigabe/Bestaetigung vor. Schreibe noch nichts als freigegeben fest.`
}

export const engine = new Engine()
