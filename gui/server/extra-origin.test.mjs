/**
 * Regressionstests fuer GUI_EXTRA_ORIGIN (Befund B-3, siehe gui/TESTLAUF-BEFUNDE.md).
 *
 * Opt-in-Schalter fuer eine ZUSAETZLICHE erlaubte Herkunft (Origin+Host), z. B. fuer einen
 * containerisierten Browser (host.docker.internal) oder einen Reverse-Proxy. Eigene Datei, weil
 * config.mjs den Schalter beim MODUL-LADEN aus process.env liest — er muss VOR dem Import gesetzt
 * sein und darf die uebrigen Tests (index.test.mjs, ohne den Schalter) nicht beeinflussen.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.GUI_EXTRA_ORIGIN = 'http://host.docker.internal:4173'

const { istErlaubteHerkunft, erlaubteOrigins } = await import('./config.mjs')

test('GUI_EXTRA_ORIGIN: taucht in erlaubteOrigins() zusaetzlich zu den Loopback-Formen auf', () => {
  const o = erlaubteOrigins(4173)
  assert.ok(o.includes('http://localhost:4173'))
  assert.ok(o.includes('http://127.0.0.1:4173'))
  assert.ok(o.includes('http://host.docker.internal:4173'))
})

test('GUI_EXTRA_ORIGIN: die zusaetzliche Herkunft wird als Origin UND Host akzeptiert', () => {
  assert.equal(
    istErlaubteHerkunft(
      { origin: 'http://host.docker.internal:4173', host: 'host.docker.internal:4173' },
      4173,
      { verlangeOrigin: true },
    ),
    true,
  )
})

test('GUI_EXTRA_ORIGIN: Loopback bleibt unveraendert erlaubt (kein Verlust der Basis-Haertung)', () => {
  assert.equal(istErlaubteHerkunft({ host: `127.0.0.1:4173` }, 4173), true)
  assert.equal(
    istErlaubteHerkunft({ origin: 'http://localhost:4173', host: 'localhost:4173' }, 4173, { verlangeOrigin: true }),
    true,
  )
})

test('GUI_EXTRA_ORIGIN: oeffnet NICHT fuer beliebige fremde Hosts — nur die eine erlaubte Zusatz-Herkunft', () => {
  assert.equal(istErlaubteHerkunft({ host: 'evil.example:4173' }, 4173), false)
  assert.equal(
    istErlaubteHerkunft({ origin: 'http://evil.example:4173', host: 'evil.example:4173' }, 4173, { verlangeOrigin: true }),
    false,
  )
})

test('GUI_EXTRA_ORIGIN: ein Origin, der nicht zur Zusatz-Herkunft passt, faellt trotz erlaubtem Host durch (CSRF)', () => {
  // Fremder Origin bei sonst erlaubtem Host darf nicht durchrutschen, nur weil EIN Extra-Origin existiert.
  assert.equal(
    istErlaubteHerkunft({ origin: 'http://evil.example', host: 'host.docker.internal:4173' }, 4173),
    false,
  )
})

test('GUI_EXTRA_ORIGIN: der Host-Zweig prueft auch den Port — derselbe Hostname auf falschem/fehlendem Port faellt durch', () => {
  // Ohne Port-Abgleich wuerde der konfigurierte Hostname auf JEDEM Port akzeptiert (nicht nur 4173) —
  // relevant fuer lesende Routen/den WS-Handshake, die ohne Origin-Header auskommen.
  assert.equal(istErlaubteHerkunft({ host: 'host.docker.internal:9999' }, 4173), false)
  assert.equal(istErlaubteHerkunft({ host: 'host.docker.internal' }, 4173), false) // impliziter Port 80
  assert.equal(istErlaubteHerkunft({ host: 'host.docker.internal:4173' }, 4173), true) // Kontrollfall: passt weiterhin
})
