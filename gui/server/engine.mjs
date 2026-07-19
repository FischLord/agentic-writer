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

// Wie oft der Motor einen unfertigen Schritt (Kapitel/Reviews fehlen noch) automatisch fortsetzt,
// bevor er aufgibt. Ohne Deckel liefe ein Agent, der den Schritt partout nicht abschliesst, endlos
// (und teuer). Nach Erreichen der Grenze endet der Lauf ehrlich auf FEHLER statt still auf FERTIG.
const MAX_FORTSETZUNGEN = 6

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
    // weg (Closures im Speicher) -> weiterPruefer-Fallback greift.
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
    this.torPruefer.set(run.id, torPruefer || weiterPruefer())
    this._laufeTurn(run, prompt)
    return run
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
    try {
      const q = this._query({ prompt, options })
      for await (const msg of q) {
        for (const ev of uebersetze(msg)) {
          if (ev.art === 'init' && ev.sessionId) await runs.setSession(run.id, ev.sessionId)
          if (ev.art === 'ende') letzterFehler = ev.fehler
          this.emit('ereignis', run.id, ev)
        }
      }
    } catch (e) {
      if (abort.signal.aborted) return // bewusst abgebrochen — abbrechen() hat schon aufgeraeumt
      this.aktiv = null
      this.torPruefer.delete(run.id)
      await runs.beenden(run.id, runs.ZUSTAND.FEHLER, String(e?.message || e))
      this.emit('ereignis', run.id, { art: 'fehler', text: String(e?.message || e) })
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
          await runs.beenden(run.id, runs.ZUSTAND.FEHLER, msg)
          this.emit('ereignis', run.id, { art: 'fehler', text: msg })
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
        await runs.beenden(run.id, zustand, letzterFehler ? 'Der letzte Schritt endete mit einem Fehler.' : null)
        this.emit('ereignis', run.id, { art: 'lauf_ende', zustand })
      }
    } catch (e) {
      // (b) Nachbearbeitung geworfen: nicht busy haengen bleiben. Aber nur handeln, wenn NICHT parallel
      // abgebrochen wurde (dann hat abbrechen() bereits das letzte Wort).
      if (!abort.signal.aborted) {
        this.fortsetzungen.delete(run.id)
        this.torPruefer.delete(run.id)
        await runs.beenden(run.id, runs.ZUSTAND.FEHLER, String(e?.message || e))
        this.emit('ereignis', run.id, { art: 'fehler', text: String(e?.message || e) })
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
