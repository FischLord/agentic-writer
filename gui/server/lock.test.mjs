/**
 * Regressionstests fuer die Orchestrator-Sperre.
 *
 * Kernfall (Finding): Eine LEERE/korrupte Lockdatei — etwa nach einem Absturz zwischen Anlegen und
 * Schreiben — hat keine pid. Frueher erkannte der stale-Zweig sie mangels pid NIE als verwaist
 * (JSON.parse('') -> Ausnahme -> null -> Bedingung false) und der Start blieb dauerhaft blockiert.
 * Jetzt wird eine unlesbare/pid-lose Lockdatei als stale behandelt (aufraeumen + erneut versuchen).
 *
 * State isolieren, BEVOR das config-bindende Modul laedt.
 */
import { test, before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmp = path.join(os.tmpdir(), 'gui-lock-test-' + process.pid)
process.env.GUI_STATE_DIR = tmp

const { LOCK_FILE } = await import('./config.mjs')
const lock = await import('./lock.mjs')

before(() => { fs.mkdirSync(tmp, { recursive: true }) })
beforeEach(() => { try { fs.unlinkSync(LOCK_FILE) } catch {} })
after(() => { try { fs.rmSync(tmp, { recursive: true, force: true }) } catch {} })

test('leere Lockdatei wird als verwaist erkannt und aufgeraeumt -> Erwerb gelingt', () => {
  fs.mkdirSync(tmp, { recursive: true })
  fs.writeFileSync(LOCK_FILE, '') // leer: JSON.parse('') wirft -> lesen() liefert null
  const r = lock.erwerben()
  assert.equal(r.ok, true)
  lock.freigeben()
})

test('korrupte (nicht-JSON) Lockdatei wird aufgeraeumt -> Erwerb gelingt', () => {
  fs.writeFileSync(LOCK_FILE, '{ das ist kein json')
  const r = lock.erwerben()
  assert.equal(r.ok, true)
  lock.freigeben()
})

test('Lockdatei ohne pid wird aufgeraeumt -> Erwerb gelingt', () => {
  fs.writeFileSync(LOCK_FILE, JSON.stringify({ seit: 'irgendwann', host: 'lokal' }))
  const r = lock.erwerben()
  assert.equal(r.ok, true)
  lock.freigeben()
})

test('Lockdatei eines toten Prozesses wird aufgeraeumt -> Erwerb gelingt', () => {
  // PID am oberen int32-Rand: mit sehr hoher Wahrscheinlichkeit kein laufender Prozess.
  fs.writeFileSync(LOCK_FILE, JSON.stringify({ pid: 2147483646, seit: 'x' }))
  const r = lock.erwerben()
  assert.equal(r.ok, true)
  lock.freigeben()
})

test('lebende Sperre (eigener Prozess) wird NICHT gestohlen', () => {
  fs.writeFileSync(LOCK_FILE, JSON.stringify({ pid: process.pid, seit: 'x', host: 'lokal' }))
  const r = lock.erwerben()
  assert.equal(r.ok, false)
  assert.equal(r.inhaber.pid, process.pid)
})
