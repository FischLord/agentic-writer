/**
 * Reine Vorschlagsschicht ueber die OpenAlex-API (s. openalex.mjs). Kein echter Netzwerkzugriff im
 * Testlauf -- global.fetch wird pro Test gemockt.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sucheQuellenVorschlaege } from './openalex.mjs'

test('leerer Suchtext liefert leere Liste, ohne fetch aufzurufen', async () => {
  const urspruenglichesFetch = global.fetch
  let aufgerufen = false
  global.fetch = async () => { aufgerufen = true; return { ok: true, json: async () => ({ results: [] }) } }
  try {
    assert.deepEqual(await sucheQuellenVorschlaege(''), [])
    assert.deepEqual(await sucheQuellenVorschlaege('   '), [])
    assert.equal(aufgerufen, false)
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('Treffer werden korrekt aufbereitet: Autoren, Abstract-Rekonstruktion, OA-PDF-Link', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async (url) => {
    assert.match(String(url), /search=Klassenrat/)
    return {
      ok: true,
      json: async () => ({
        results: [
          {
            title: 'Klassenrat in der Grundschule',
            authorships: [{ author: { display_name: 'A. Müller' } }, { author: { display_name: 'B. Schmidt' } }],
            publication_year: 2019,
            abstract_inverted_index: { Der: [0], Klassenrat: [1], staerkt: [2], Partizipation: [3] },
            doi: 'https://doi.org/10.1234/x',
            open_access: { oa_url: 'https://example.org/x.pdf' },
            id: 'https://openalex.org/W123',
          },
        ],
      }),
    }
  }
  try {
    const treffer = await sucheQuellenVorschlaege('Klassenrat')
    assert.equal(treffer.length, 1)
    const t = treffer[0]
    assert.equal(t.titel, 'Klassenrat in der Grundschule')
    assert.deepEqual(t.autoren, ['A. Müller', 'B. Schmidt'])
    assert.equal(t.jahr, 2019)
    assert.equal(t.abstract, 'Der Klassenrat staerkt Partizipation')
    assert.equal(t.oaPdfUrl, 'https://example.org/x.pdf')
    assert.equal(t.landingUrl, 'https://openalex.org/W123')
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('fehlender Open-Access-Link faellt auf best_oa_location.pdf_url zurueck, sonst null', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      results: [
        { title: 'A', best_oa_location: { pdf_url: 'https://example.org/best.pdf' } },
        { title: 'B' },
      ],
    }),
  })
  try {
    const treffer = await sucheQuellenVorschlaege('x')
    assert.equal(treffer[0].oaPdfUrl, 'https://example.org/best.pdf')
    assert.equal(treffer[1].oaPdfUrl, null)
    assert.deepEqual(treffer[1].autoren, [])
    assert.equal(treffer[1].abstract, null)
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('Netzwerkfehler/Timeout liefert leere Liste, wirft nicht', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async () => { throw new Error('ECONNREFUSED') }
  try {
    assert.deepEqual(await sucheQuellenVorschlaege('x'), [])
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('nicht-2xx-Status liefert leere Liste, wirft nicht', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async () => ({ ok: false, status: 429 })
  try {
    assert.deepEqual(await sucheQuellenVorschlaege('x'), [])
  } finally {
    global.fetch = urspruenglichesFetch
  }
})

test('unparsebares JSON liefert leere Liste, wirft nicht', async () => {
  const urspruenglichesFetch = global.fetch
  global.fetch = async () => ({ ok: true, json: async () => { throw new Error('kaputtes JSON') } })
  try {
    assert.deepEqual(await sucheQuellenVorschlaege('x'), [])
  } finally {
    global.fetch = urspruenglichesFetch
  }
})
