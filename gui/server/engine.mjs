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
    this.torPruefer = new Map() // runId -> async (run) => ({tor, frage} | null)
    // Verlaufs-Puffer des zuletzt aktiven Laufs: damit ein Browser-Reload mitten im Lauf den
    // bisherigen Live-Verlauf wiederbekommt (das Ziel "Fortschritt live sehen" darf ein Reload
    // nicht zunichtemachen). Nur die Ereignisse EINES Laufs, begrenzt.
    this.verlauf = { runId: null, ereignisse: [] }
    // Jedes eigene Ereignis mitschneiden (an die Verlaufs-Historie anhaengen).
    this.on('ereignis', (runId, ev) => this._merkeVerlauf(runId, ev))
  }

  _merkeVerlauf(runId, ev) {
    if (this.verlauf.runId !== runId) {
      // Neuer Lauf -> Historie zuruecksetzen.
      this.verlauf = { runId, ereignisse: [] }
    }
    // Nur die fuers Cockpit renderbaren Ereignisse; Verlauf begrenzen (Speicher).
    this.verlauf.ereignisse.push(ev)
    if (this.verlauf.ereignisse.length > 500) this.verlauf.ereignisse.shift()
  }

  /** Bisherige Ereignisse des aktuell/zuletzt aktiven Laufs — fuer WS-Reconnect-Nachspielen. */
  verlaufFuer(runId) {
    return this.verlauf.runId === runId ? this.verlauf.ereignisse : []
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

  /** Der Mensch hat an einem Tor entschieden. */
  async torEntscheidung(runId, { freigegeben, kommentar }) {
    const run = await runs.findRun(runId)
    if (!run) throw new Error('Lauf unbekannt.')
    if (this.aktiv && this.aktiv.runId !== runId) throw new Error('Es laeuft bereits ein anderer Lauf.')
    // WICHTIG: run.tor lesen, BEVOR wir es beim Statuswechsel nullen.
    const tor = run.tor
    const prompt = freigegeben ? freigabeText(tor, kommentar) : ablehnungsText(tor, kommentar)
    this._sichereTorPruefer(run)
    // Freigabe persistieren, BEVOR der naechste Turn laeuft: der Tor-Pruefer liest freigegebeneTore
    // und darf dasselbe Tor dann nicht erneut anhalten. Ablehnung vermerkt NICHTS -> Tor triggert wieder.
    if (freigegeben && tor != null) await runs.markiereTorFrei(runId, tor)
    await runs.updateRun(runId, { zustand: runs.ZUSTAND.LAEUFT, tor: null, torFrage: null })
    this.emit('ereignis', runId, { art: 'tor_entschieden', freigegeben })
    const frisch = (await runs.findRun(runId)) || run
    this._laufeTurn(frisch, prompt)
  }

  /** Eine freie Nachricht des Menschen in einen wartenden/laufenden Lauf (Chat-Ausweg). */
  async nachricht(runId, text) {
    const run = await runs.findRun(runId)
    if (!run) throw new Error('Lauf unbekannt.')
    if (this.aktiv && this.aktiv.runId !== runId) throw new Error('Es laeuft bereits ein anderer Lauf.')
    this._sichereTorPruefer(run)
    await runs.updateRun(runId, { zustand: runs.ZUSTAND.LAEUFT, tor: null, torFrage: null })
    this._laufeTurn(run, text)
  }

  async abbrechen(runId) {
    if (this.aktiv && this.aktiv.runId === runId) {
      this.aktiv.abort.abort()
      this.aktiv = null
    }
    this.torPruefer.delete(runId)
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

    // Turn sauber beendet. Frischer Lauf-Stand fuer den Tor-Pruefer.
    const frisch = (await runs.findRun(run.id)) || run
    const pruefer = this.torPruefer.get(run.id)
    const tor = pruefer ? await pruefer(frisch) : null
    this.aktiv = null

    if (tor) {
      await runs.haltAnTor(run.id, tor)
      this.emit('ereignis', run.id, { art: 'tor', tor: tor.tor, frage: tor.frage })
      return // torPruefer bleibt fuer den naechsten Turn erhalten
    }
    this.torPruefer.delete(run.id)
    const zustand = letzterFehler ? runs.ZUSTAND.FEHLER : runs.ZUSTAND.FERTIG
    await runs.beenden(run.id, zustand, letzterFehler ? 'Der letzte Schritt endete mit einem Fehler.' : null)
    this.emit('ereignis', run.id, { art: 'lauf_ende', zustand })
  }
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
