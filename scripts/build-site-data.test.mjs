import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildSiteData, readThemes, siteDataIsCurrent } from './build-site-data.mjs'

test('docs/data.js is in step with hooks/themes.ts', () => {
  assert.ok(siteDataIsCurrent(), 'run: node scripts/build-site-data.mjs')
})

test('the site data holds each theme one time and a dark and a light default that exist', () => {
  const themes = readThemes()
  assert.ok(themes.length > 0)
  assert.equal(new Set(themes.map((theme) => theme.slug)).size, themes.length)
  const data = JSON.parse(buildSiteData().split('window.CUTE = ')[1])
  assert.equal(data.themes.length, themes.length)
  assert.ok(themes.some((theme) => theme.slug === data.site.defaultDark && theme.dark))
  assert.ok(themes.some((theme) => theme.slug === data.site.defaultLight && !theme.dark))
  assert.match(data.site.tagline, new RegExp(`^${themes.length} `))
})
