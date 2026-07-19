/**
 * Uebersetzt den rohen SDK-Message-Stream in wenige, cockpit-taugliche Ereignisse.
 *
 * Die im Spike verifizierten Signale:
 *   - system/init traegt session_id, verfuegbare slash_commands und agents.
 *   - assistant-Messages tragen usage (Token pro Turn) und ggf. tool_use/subagent-Aufrufe.
 *   - Sub-Messages tragen parent_tool_use_id + subagent_type -> welcher Subagent laeuft.
 *   - system:task_progress liefert fertige Statuszeilen ("Reading projekt/vorgaben.md").
 *   - genau EINE result-Message beendet den Turn (is_error, Dauer, num_turns, total_cost_usd).
 *   - Hook-/Permission-Denies erscheinen als tool_result mit is_error=true (NICHT in
 *     result.permission_denials) -> Regelverstoesse zaehlen wir dort.
 *   - Zweiter Deny-Kanal: system/permission_denied ist eine EIGENE Message (kein tool_result) fuer
 *     NICHT-Hook-Denies (deny-Regel, dontAsk, Classifier). PreToolUse-Hook-Denies laufen weiterhin
 *     nur ueber is_error-tool_result; dieser Zweig deckt den jeweils anderen Fall ab.
 *
 * Diese Datei kennt die GUI nicht; sie ruft nur einen emit(event)-Callback. Das haelt den
 * Motor testbar und die Uebersetzung an einer Stelle.
 */

/** Normalisiert eine SDK-Message zu 0..n Cockpit-Ereignissen. */
export function* uebersetze(msg) {
  const type = msg?.type
  const sub = msg?.subtype

  if (type === 'system' && sub === 'init') {
    yield {
      art: 'init',
      sessionId: msg.session_id || null,
      model: msg.model || null,
      slashCommands: msg.slash_commands || [],
      agents: msg.agents || [],
      apiKeySource: msg.apiKeySource ?? null,
    }
    return
  }

  // Fortschrittszeile eines Werkzeugs (fertig formuliert vom CLI).
  if (type === 'system' && (sub === 'task_progress' || sub === 'tool_progress')) {
    const text = msg.message || msg.text || msg.tool || null
    if (text) yield { art: 'fortschritt', text, subagent: subagentVon(msg) }
    return
  }

  // Zweiter Deny-Kanal: Nicht-Hook-Denies (deny-Regel, dontAsk, Classifier) kommen als eigene
  // system-Message, nicht als is_error-tool_result. Additiv -- der is_error-Zweig unten bleibt
  // unveraendert fuer PreToolUse-Hook-Denies.
  if (type === 'system' && sub === 'permission_denied') {
    yield {
      art: 'werkzeug_ergebnis',
      fehler: true,
      text: msg.message || null,
      werkzeug: msg.tool_name || null,
      grund: msg.decision_reason || msg.decision_reason_type || null,
      subagent: msg.agent_id || null,
    }
    return
  }

  if (type === 'assistant' || type === 'user') {
    const blocks = msg?.message?.content
    if (Array.isArray(blocks)) {
      for (const b of blocks) {
        if (b.type === 'text' && b.text && b.text.trim() && type === 'assistant') {
          yield { art: 'text', text: b.text, subagent: subagentVon(msg) }
        } else if (b.type === 'tool_use') {
          yield {
            art: 'werkzeug',
            name: b.name,
            input: kurzInput(b.name, b.input),
            subagentType: b.name === 'Task' ? b.input?.subagent_type || null : null,
            subagent: subagentVon(msg),
          }
        } else if (b.type === 'tool_result') {
          const fehler = b.is_error === true
          yield {
            art: 'werkzeug_ergebnis',
            fehler,
            text: fehler ? textVon(b.content) : null,
            subagent: subagentVon(msg),
          }
        }
      }
    }
    // Token pro Turn
    const usage = msg?.message?.usage
    if (usage) {
      yield {
        art: 'usage',
        input: (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0),
        output: usage.output_tokens || 0,
      }
    }
    return
  }

  if (type === 'result') {
    yield {
      art: 'ende',
      fehler: msg.is_error === true,
      dauerMs: msg.duration_ms ?? null,
      turns: msg.num_turns ?? null,
      kostenUsd: msg.total_cost_usd ?? null,
      ergebnis: typeof msg.result === 'string' ? msg.result : null,
    }
    return
  }

  // Alles andere ist fuer das Cockpit Rauschen — bewusst verschluckt.
}

function subagentVon(msg) {
  return msg?.subagent_type || msg?.parent_tool_use_id ? msg?.subagent_type || 'subagent' : null
}

function textVon(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((c) => (typeof c === 'string' ? c : c?.text || ''))
      .filter(Boolean)
      .join(' ')
  }
  return content?.text || ''
}

/** Kurze, menschenlesbare Zusammenfassung eines Werkzeugaufrufs fuer die Timeline. */
function kurzInput(name, input) {
  if (!input) return ''
  if (name === 'Read' || name === 'Write' || name === 'Edit') return input.file_path || ''
  if (name === 'Glob') return input.pattern || ''
  if (name === 'Grep') return input.pattern || ''
  if (name === 'Bash') return (input.command || '').slice(0, 80)
  if (name === 'Task') return input.description || input.subagent_type || ''
  if (name === 'Skill') return input.skill || ''
  return ''
}
