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

test('usage: Anzeige `input` bleibt cache-inklusiv, Waechter-Felder trennen reale Arbeit von Cache-Reads (Q-5)', () => {
  const [ev] = einsammeln({
    type: 'assistant',
    parent_tool_use_id: 'toolu_scan_3',
    message: {
      role: 'assistant',
      content: [],
      usage: { input_tokens: 2_000, cache_read_input_tokens: 900_000, cache_creation_input_tokens: 100, output_tokens: 3_000 },
    },
  })
  assert.equal(ev.art, 'usage')
  // ANZEIGE unveraendert: cache-inklusiv (2000 + 900000 + 100).
  assert.equal(ev.input, 902_100)
  assert.equal(ev.output, 3_000)
  // WAECHTER-GROESSE: reale Arbeit ohne die billigen Cache-Reads (2000 + 100), NICHT die 900k reads.
  assert.equal(ev.inputUncached, 2_100)
  assert.equal(ev.cacheRead, 900_000)
  // Schluessel je Subagenten-Instanz fuer das Per-Subagent-Budget.
  assert.equal(ev.subagent, 'toolu_scan_3')
})

test('usage: Haupt-Turn ohne parent_tool_use_id traegt subagent=null', () => {
  const [ev] = einsammeln({
    type: 'assistant',
    message: { role: 'assistant', content: [], usage: { input_tokens: 50, output_tokens: 10 } },
  })
  assert.equal(ev.subagent, null)
  assert.equal(ev.inputUncached, 50)
  assert.equal(ev.cacheRead, 0)
})

test('result: modelUsage wird als `modelle` normalisiert, Cache-Token zaehlen zu inputTokens', () => {
  // Dieselbe Regel wie beim usage-Ereignis der Gesamtsumme (input + cache_read + cache_creation).
  // Waeren die Cache-Token hier ausgelassen, widerspraeche die Aufschluesselung der Gesamtsumme.
  const msg = {
    type: 'result',
    subtype: 'success',
    is_error: false,
    total_cost_usd: 0.15,
    result: 'ok',
    modelUsage: {
      'claude-opus-4-8': {
        inputTokens: 100,
        outputTokens: 40,
        cacheReadInputTokens: 900,
        cacheCreationInputTokens: 20,
        costUSD: 0.12,
      },
      'claude-haiku-4-5': {
        inputTokens: 10,
        outputTokens: 5,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
        costUSD: 0.03,
      },
    },
  }
  const [ev] = einsammeln(msg)
  assert.equal(ev.art, 'ende')
  assert.deepEqual(ev.modelle, {
    'claude-opus-4-8': { inputTokens: 1020, outputTokens: 40, kostenUsd: 0.12 }, // 100+900+20
    'claude-haiku-4-5': { inputTokens: 10, outputTokens: 5, kostenUsd: 0.03 },
  })
})

test('result: Summe der Aufschluesselung passt zur Gesamtsumme des usage-Ereignisses', () => {
  // Ein Turn, ein Modell: was uebersetze() aus der assistant-usage als Gesamtsumme bildet, muss
  // exakt das sein, was die Aufschluesselung fuer dasselbe Modell ausweist.
  const [usageEv] = einsammeln({
    type: 'assistant',
    message: {
      role: 'assistant',
      content: [],
      usage: { input_tokens: 100, output_tokens: 40, cache_read_input_tokens: 900, cache_creation_input_tokens: 20 },
    },
  })
  const [endeEv] = einsammeln({
    type: 'result',
    subtype: 'success',
    is_error: false,
    total_cost_usd: 0.12,
    modelUsage: {
      'claude-opus-4-8': { inputTokens: 100, outputTokens: 40, cacheReadInputTokens: 900, cacheCreationInputTokens: 20, costUSD: 0.12 },
    },
  })
  assert.equal(usageEv.art, 'usage')
  assert.equal(endeEv.modelle['claude-opus-4-8'].inputTokens, usageEv.input)
  assert.equal(endeEv.modelle['claude-opus-4-8'].outputTokens, usageEv.output)
})

test('result ohne modelUsage: `modelle` ist null, kein Absturz', () => {
  const [ev] = einsammeln({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.01 })
  assert.equal(ev.art, 'ende')
  assert.equal(ev.modelle, null)
})

test('result mit leerem modelUsage: `modelle` ist null (kein leeres Objekt)', () => {
  const [ev] = einsammeln({ type: 'result', subtype: 'success', is_error: false, modelUsage: {} })
  assert.equal(ev.modelle, null)
})

test('package.json pinnt @anthropic-ai/claude-agent-sdk exakt (kein Caret/Range-Praefix)', () => {
  const pkgPfad = fileURLToPath(new URL('../package.json', import.meta.url))
  const pkg = JSON.parse(readFileSync(pkgPfad, 'utf8'))
  const version = pkg.dependencies['@anthropic-ai/claude-agent-sdk']
  assert.match(version, /^\d+\.\d+\.\d+$/, `erwartet exakte Version ohne Praefix, war: ${version}`)
})
