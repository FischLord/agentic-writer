// Regressionstests fuer stream.mjs: der zweite Deny-Kanal (system/permission_denied) muss
// zusaetzlich zum bestehenden Hook-Deny-Kanal (is_error-tool_result) ein Verstoss-Ereignis
// erzeugen -- additiv, ohne den bestehenden Kanal zu veraendern.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { uebersetze } from './stream.mjs'

function einsammeln(msg) {
  return Array.from(uebersetze(msg))
}

test('system/permission_denied (Nicht-Hook-Deny) erzeugt ein Verstoss-Ereignis', () => {
  const msg = {
    type: 'system',
    subtype: 'permission_denied',
    tool_name: 'Write',
    tool_use_id: 'toolu_1',
    decision_reason_type: 'rule',
    decision_reason: 'deny-Regel greift',
    message: 'Dieser Tool-Aufruf wurde per Regel abgelehnt.',
    uuid: 'u1',
    session_id: 's1',
  }
  const events = einsammeln(msg)
  assert.equal(events.length, 1)
  const [ev] = events
  assert.equal(ev.art, 'werkzeug_ergebnis')
  assert.equal(ev.fehler, true)
  assert.equal(ev.text, 'Dieser Tool-Aufruf wurde per Regel abgelehnt.')
  assert.equal(ev.werkzeug, 'Write')
})

test('Hook-Deny (is_error-tool_result) erzeugt weiterhin ein Verstoss-Ereignis (unveraendert)', () => {
  const msg = {
    type: 'user',
    message: {
      content: [
        {
          type: 'tool_result',
          is_error: true,
          content: 'PreToolUse:Write blockiert durch guard-writes.py',
        },
      ],
    },
  }
  const events = einsammeln(msg)
  assert.equal(events.length, 1)
  const [ev] = events
  assert.equal(ev.art, 'werkzeug_ergebnis')
  assert.equal(ev.fehler, true)
  assert.equal(ev.text, 'PreToolUse:Write blockiert durch guard-writes.py')
})

test('system/permission_denied ohne den Fix wuerde als Rauschen verschluckt (Kontrastfall dokumentiert)', () => {
  // Dieser Test beschreibt das erwartete NEUE Verhalten; er ist der "gruen mit Fix"-Beleg.
  // Vor dem Fix lief diese Message durch den "Alles andere ist Rauschen"-Zweig und ergab 0 Ereignisse.
  const msg = {
    type: 'system',
    subtype: 'permission_denied',
    tool_name: 'Bash',
    message: 'Auto-Deny durch Classifier',
    uuid: 'u2',
    session_id: 's1',
  }
  const events = einsammeln(msg)
  assert.notEqual(events.length, 0, 'permission_denied darf nicht als Rauschen verschluckt werden')
})

test('package.json pinnt @anthropic-ai/claude-agent-sdk exakt (kein Caret/Range-Praefix)', () => {
  const pkgPfad = fileURLToPath(new URL('../package.json', import.meta.url))
  const pkg = JSON.parse(readFileSync(pkgPfad, 'utf8'))
  const version = pkg.dependencies['@anthropic-ai/claude-agent-sdk']
  assert.match(version, /^\d+\.\d+\.\d+$/, `erwartet exakte Version ohne Praefix, war: ${version}`)
})
