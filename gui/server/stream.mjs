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
            rohSignatur: rohSignatur(b.name, b.input),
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
      const inputRoh = usage.input_tokens || 0
      const cacheRead = usage.cache_read_input_tokens || 0
      const cacheCreation = usage.cache_creation_input_tokens || 0
      yield {
        art: 'usage',
        // ANZEIGE (Live-Zaehler, Kosten, Historie): unveraendert cache-inklusiv — das ist Absicht,
        // die tatsaechlichen Kosten enthalten die Cache-Token.
        input: inputRoh + cacheRead + cacheCreation,
        output: usage.output_tokens || 0,
        // WAECHTER-GROESSE (nur fuer die Loop-/Oszillations-Erkennung in engine.mjs, NICHT fuer die
        // Anzeige): nur reale Arbeit — uncached input plus Cache-Aufbau, aber OHNE die billigen
        // Cache-Reads. Ein legitimer paralleler Fanout ueber grosse Sidecars liest denselben Kontext
        // millionenfach aus dem Cache, ohne zu oszillieren; wuerden diese Reads mitgezaehlt, killte
        // der Deckel (fuer EINEN schleifenden Agenten gedacht) einen kerngesunden 10-fach-Scan.
        inputUncached: inputRoh + cacheCreation,
        cacheRead,
        // Eindeutiger Schluessel je Subagenten-Instanz: parallele Subagenten desselben Typs tragen
        // je eine eigene parent_tool_use_id (die Task-tool_use-id, die sie gestartet hat). Der
        // Waechter fuehrt sein Budget damit PRO Subagent statt global pro Turn — Oszillation ist ein
        // Einzelagenten-Phaenomen, ein 10-fach-Fanout darf nicht in einen gemeinsamen Topf summiert
        // werden. `null` (Haupt-Turn ohne Elter) landet im gemeinsamen Haupt-Budget.
        subagent: msg?.parent_tool_use_id || null,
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
      // Aufschluesselung nach Modell (SDK: result.modelUsage). Hier BEREITS NORMALISIERT statt roh
      // durchgereicht: die Regel, was als "input" zaehlt (inkl. Cache-Token), gehoert an dieselbe
      // Stelle wie beim usage-Ereignis oben — sonst driften Gesamtsumme und Aufschluesselung
      // auseinander, sobald eine der beiden Stellen angefasst wird. `null`, wenn das SDK nichts
      // liefert (aeltere SDK-Versionen, Fake-Messages in Tests).
      modelle: modellNutzung(msg.modelUsage),
    }
    return
  }

  // Alles andere ist fuer das Cockpit Rauschen — bewusst verschluckt.
}

/**
 * SDK-`modelUsage` (Record<Modellname, ModelUsage>) -> das Format, das bis in die Token-Historie
 * durchgereicht wird: { "<modell>": { inputTokens, outputTokens, kostenUsd } }.
 *
 * `inputTokens` schliesst die Cache-Token ein (inputTokens + cacheReadInputTokens +
 * cacheCreationInputTokens) — exakt wie das usage-Ereignis oben die Gesamtsumme bildet. Nur so
 * ergibt die Summe ueber alle Modelle wieder die Gesamtsumme des Laufs.
 *
 * Liefert `null` (nicht {}), wenn nichts da ist: ein fehlendes Feld soll spaeter im Historien-
 * Eintrag ganz WEGGELASSEN werden, nicht als leeres Objekt erscheinen.
 */
function modellNutzung(roh) {
  if (!roh || typeof roh !== 'object') return null
  const raus = {}
  for (const [modell, n] of Object.entries(roh)) {
    if (!n || typeof n !== 'object') continue
    raus[modell] = {
      inputTokens: (n.inputTokens || 0) + (n.cacheReadInputTokens || 0) + (n.cacheCreationInputTokens || 0),
      outputTokens: n.outputTokens || 0,
      kostenUsd: n.costUSD || 0,
    }
  }
  return Object.keys(raus).length ? raus : null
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

/**
 * Inhaltsbewusste Signatur eines Werkzeugaufrufs fuer die Wiederholungs-Erkennung in engine.mjs
 * (getrennt von `input`, das nur die kurze UI-Anzeige ist und bei Write/Edit den Inhalt bewusst
 * weglaesst). Ohne echten Inhalt kann der Loop-Waechter 24 verschiedene Claim-Zeilen im selben
 * File oder 16 parallele Scans desselben Subagenten-Typs nicht von echter Oszillation unterscheiden
 * (beobachtet als Regression: legitime Fanouts/sequentielle Arbeit wurden faelschlich abgebrochen).
 * `null` fuer alles, was der Waechter nicht ueberwacht (Read/Grep/Glob etc.). */
function rohSignatur(name, input) {
  if (!input) return null
  if (name === 'Write') return `Write:${input.file_path || ''}:${kurzHash(input.content)}`
  if (name === 'Edit') {
    return `Edit:${input.file_path || ''}:${kurzHash((input.old_string || '') + '\u0000' + (input.new_string || ''))}`
  }
  if (name === 'Task') {
    return `Task:${input.subagent_type || ''}:${input.description || input.prompt || ''}`
  }
  return null
}

/** Nicht-kryptografischer 32-Bit-Hash (FNV-1a) — reicht, um gleichen von verschiedenem Inhalt zu
 * unterscheiden; keine Kollisionssicherheit noetig, nur ein kompaktes Wiederholungs-Merkmal. */
function kurzHash(s) {
  s = s || ''
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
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
