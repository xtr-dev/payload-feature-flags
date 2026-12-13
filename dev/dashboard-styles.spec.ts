// The dashboard styles itself with inline styles that refer to the admin
// panel's CSS variables. A variable Payload does not define, or a colour value
// that is not valid CSS, does not fail anywhere: the browser drops the
// declaration and the element silently takes the inherited colour. These tests
// compare what the views use with what the installed @payloadcms/ui defines.
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

import type { FeatureFlagDocument } from '../src/types/index.js'

// @payloadcms/ui's bundle imports CSS, which Vitest cannot load. The dashboard
// only reads the API and admin routes from it.
vi.mock('@payloadcms/ui', () => ({
  useConfig: () => ({ config: { routes: { admin: '/admin', api: '/api' }, serverURL: '' } }),
  useTheme: () => ({ theme: 'light' }),
}))

const { default: FeatureFlagsClient } = await import('../src/views/FeatureFlagsClient.js')
const { renderFeatureFlagsOverview } = await import('../src/views/renderFeatureFlagsOverview.js')

const dirname = path.dirname(fileURLToPath(import.meta.url))
const viewsDir = path.resolve(dirname, '../src/views')

/** Names of the custom properties that Payload's admin stylesheet declares. */
const payloadVariables = (): Set<string> => {
  const scssDir = path.dirname(createRequire(import.meta.url).resolve('@payloadcms/ui/scss/app.scss'))
  const declared = new Set<string>()
  for (const file of ['app.scss', 'colors.scss']) {
    const scss = readFileSync(path.join(scssDir, file), 'utf8')
    for (const match of scss.matchAll(/(--[\w-]+)\s*:/g)) {
      declared.add(match[1])
    }
  }
  return declared
}

const flag: FeatureFlagDocument = {
  id: 1,
  name: 'beta-checkout',
  createdAt: '2026-12-13T11:56:00.000Z',
  description: 'New checkout flow',
  enabled: true,
  rolloutPercentage: 25,
  tags: [{ tag: 'checkout' }],
  updatedAt: '2026-12-13T11:56:00.000Z',
  variants: [{ name: 'control', weight: 50 }],
}

/** The dashboard as the server sends it to a user who may not change flags. */
const readOnlyDashboard = (): string =>
  renderToString(
    createElement(FeatureFlagsClient, { canUpdate: false, collectionSlug: 'feature-flags', initialFlags: [flag] }),
  )

describe('colours of the dashboard', () => {
  test('every CSS variable the views use is one Payload declares', () => {
    const declared = payloadVariables()
    // Guards the test itself: an empty set would make every name "unknown".
    expect(declared.has('--theme-elevation-150')).toBe(true)

    const used = new Set<string>()
    for (const file of readdirSync(viewsDir).filter((name) => name.endsWith('.tsx'))) {
      const source = readFileSync(path.join(viewsDir, file), 'utf8')
      for (const match of source.matchAll(/var\(\s*(--[\w-]+)/g)) {
        used.add(match[1])
      }
    }

    expect(used.size).toBeGreaterThan(0)
    expect([...used].filter((name) => !declared.has(name))).toEqual([])
  })

  test('no colour is built by appending to a var() reference', async () => {
    const pages = [
      readOnlyDashboard(),
      renderToString(
        await renderFeatureFlagsOverview({ collectionSlug: 'feature-flags', payload: {}, permissions: undefined, user: null }),
      ),
      renderToString(
        await renderFeatureFlagsOverview({
          collectionSlug: 'feature-flags',
          payload: {},
          permissions: undefined,
          user: { id: 1 },
        }),
      ),
    ]

    for (const html of pages) {
      // `var(--x)20` was meant as a colour with an alpha suffix. A var()
      // reference cannot be extended like a hex colour, so the whole
      // declaration is invalid.
      expect(html.match(/var\([^)]*\)[\w#%]/g)).toBeNull()
    }
  })

  test('the read-only notice and the tag chips have a background and a text colour of their own', () => {
    const html = readOnlyDashboard()
    const styleOf = (pattern: RegExp) => pattern.exec(html)?.[1] ?? ''

    const notice = styleOf(/<div role="alert" style="([^"]*)"/)
    expect(notice).toMatch(/background-color:var\(--theme-success-\d+\)/)
    expect(notice).toMatch(/border:1px solid var\(--theme-success-\d+\)/)

    const chip = styleOf(/<span style="([^"]*)">checkout<\/span>/)
    expect(chip).toMatch(/background-color:var\(--theme-success-\d+\)/)
    expect(chip).toMatch(/(?:^|;)color:var\(--theme-success-\d+\)/)
  })
})

describe('read-only line of the dashboard', () => {
  const line = 'Your account can view feature flags but cannot change them.'
  const render = (props: { canUpdate: boolean; showReadOnlyNotice?: boolean }): string =>
    renderToString(createElement(FeatureFlagsClient, { ...props, collectionSlug: 'feature-flags', initialFlags: [flag] }))

  test('a user who may not change flags is told so', () => {
    expect(render({ canUpdate: false })).toContain(line)
  })

  test('a user who may change flags does not get the line', () => {
    expect(render({ canUpdate: true })).not.toContain(line)
  })

  test('the line is left out when the host turned it off, and the fields stay disabled', () => {
    const html = render({ canUpdate: false, showReadOnlyNotice: false })

    expect(html).not.toContain(line)
    expect(html).not.toContain('role="alert"')
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*disabled|<input[^>]*disabled[^>]*type="checkbox"/)
  })
})

describe('position of the dashboard heading', () => {
  test('the page adds no space above the heading, like Payload\'s list view', () => {
    const html = readOnlyDashboard()
    const wrapper = /^(?:<style[^>]*>[^<]*<\/style>)?<div class="feature-flags-dashboard" style="([^"]*)"/.exec(html)?.[1]

    expect(wrapper).toBeDefined()
    expect(wrapper).toMatch(/padding:0 /)
    // Payload's list view moves down 5px on screens up to 1024px wide.
    expect(html).toMatch(/@media \(max-width: ?1024px\)\s*\{\s*\.feature-flags-dashboard\s*\{\s*margin-top: ?5px/)
  })
})
