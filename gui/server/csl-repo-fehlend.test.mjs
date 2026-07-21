/**
 * Eigene Datei, weil CSL_STYLES_REPO in config.mjs beim ersten Import fixiert wird -- ein
 * Nachtraeglich-Umsetzen von process.env in derselben Datei haette keine Wirkung (Node fuehrt jede
 * Testdatei standardmaessig in einem eigenen Prozess aus, s. auch extra-origin*.test.mjs fuer
 * dasselbe Muster). Deckt den Standardzustand jeder Installation ohne den optionalen CSL-Styles-
 * Klon ab (Portabilitaet, CLAUDE.md Grundgesetz 7).
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'

process.env.CSL_STYLES_REPO = path.join(os.tmpdir(), 'gui-csl-repo-existiert-nicht-' + process.pid)

const { sucheCslStile } = await import('./csl-repo.mjs')

test('sucheCslStile: fehlender CSL_STYLES_REPO-Ordner liefert leere Liste, keinen Fehler', async () => {
  const treffer = await sucheCslStile('')
  assert.deepEqual(treffer, [])
})
