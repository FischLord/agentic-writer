/**
 * Regressionstest (Testlauf-Befund F8): findeCslEmpfehlung() fand in der UNAUSGEFUELLTEN
 * vorgaben.md-Vorlage bereits eine ".csl"-Erwaehnung -- den generischen Zielpfad-Hinweis
 * ("-> abzulegen unter `build/stil.csl`") -- und readAll() zeigte sie ungeprueft als "Empfehlung"
 * an, obwohl /vorgaben noch nie gelaufen ist. Das ist der Standardzustand jedes frisch geklonten
 * Projekts. Der Fix gated cslEmpfehlung in readAll() an setup.vorgaben (istAusgefuellt()), genau
 * wie es fuer den Checklistenpunkt "vorgaben.md erstellt" bereits gilt.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const tmp = path.join(os.tmpdir(), 'gui-csl-empfehlung-test-' + process.pid)
process.env.AGENTIC_WRITER_REPO = tmp
process.env.GUI_STATE_DIR = path.join(tmp, 'state')
fs.mkdirSync(path.join(tmp, 'projekt'), { recursive: true })

const { readAll } = await import('./projekt.mjs')

function schreibeVorgaben(inhalt) {
  fs.writeFileSync(path.join(tmp, 'projekt', 'vorgaben.md'), inhalt, 'utf8')
}

test('readAll: unausgefuellte vorgaben.md-Vorlage liefert KEINE CSL-Empfehlung (generischer Zielpfad ist keine Empfehlung)', async () => {
  // Woertlich die im Repo committete Vorlage, wie sie nach "projekt/ leeren" vorliegt.
  schreibeVorgaben(`# vorgaben.md — Hochschul- und Formvorgaben

> Wird von \`/vorgaben\` aus dem hinterlegten Leitfaden der Hochschule abgeleitet. Bis dahin ist diese
> Datei eine Vorlage mit Platzhaltern (\`TBD\`). Niemals Werte raten — Lücken werden von \`/vorgaben\`
> erfragt.

## Zitation

- Zitiersystem: \`TBD\` <!-- z. B. APA 7, Deutsche Zitierweise (Fußnoten), Harvard, IEEE -->
- Gewählte CSL-Datei: \`TBD\` → abzulegen unter \`build/stil.csl\`
- Quellenverzeichnis-Titel: \`TBD\`
`)
  const alles = await readAll()
  assert.equal(alles.setup.vorgaben, false)
  assert.equal(alles.cslEmpfehlung, null)
})

test('readAll: ausgefuellte vorgaben.md liefert die echte CSL-Empfehlung', async () => {
  schreibeVorgaben(`# vorgaben.md — Hochschul- und Formvorgaben

## Zitation

- Zitiersystem: **APA 7** (deutschsprachig laut Leitfaden zulaessig).
- **OFFEN — bitte bestätigen:** endgueltige Wahl. Empfehlung: **APA 7**.
  → Danach CSL festlegen: \`apa.csl\`
- Gewählte CSL-Datei: **OFFEN** → nach Entscheidung herunterladen und ablegen.
- Quellenverzeichnis-Titel: **Literaturverzeichnis**

## Umfang

- Gesamtumfang: 30 Seiten Fliesstext, mindestens genug Substanz fuer istAusgefuellt().
`)
  const alles = await readAll()
  assert.equal(alles.setup.vorgaben, true)
  assert.equal(alles.cslEmpfehlung, 'apa.csl')
})
