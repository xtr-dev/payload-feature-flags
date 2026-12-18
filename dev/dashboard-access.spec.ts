import type { AdminViewServerProps, ListViewServerProps, Payload, SanitizedConfig, Where } from 'payload'
import type { ReactElement, ReactNode } from 'react'

import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { REST_GET, REST_PATCH } from '@payloadcms/next/routes'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { buildConfig, getPayload } from 'payload'
import { createElement, isValidElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { payloadFeatureFlags } from '../src/index.js'

// What the dashboard's server render hands to the browser, for users with
// different access to the flags collection. The flags a view renders are in
// the page's HTML and in the props of its client component, which Next.js
// serializes into the same response, so both have to hold exactly what the
// REST API would give that user: no flag outside a query-based `read` rule and
// no field that field-level access hides.
//
// The suite runs the two views against a real Payload instance with real
// access rules. The admin template and @payloadcms/ui are replaced because
// their bundles import CSS, which Vitest cannot load; the dashboard itself
// (FeatureFlagsClient) is the real component.
vi.mock('@payloadcms/ui', () => ({
  SetStepNav: () => null,
  useConfig: () => ({ config: { routes: { admin: '/admin', api: '/api' }, serverURL: '' } }),
  useTheme: () => ({ theme: 'light' }),
}))
vi.mock('@payloadcms/next/templates', () => ({
  DefaultTemplate: ({ children }: { children: ReactNode }) => createElement('main', { 'data-template': 'default' }, children),
  MinimalTemplate: ({ children }: { children: ReactNode }) => createElement('main', { 'data-template': 'minimal' }, children),
}))

// A collection's list view is not given the request, so it reads the
// visitor's headers from Next.js. Each render below sets the headers of the
// user it renders for.
let requestHeaders = new Headers()
vi.mock('next/headers.js', () => ({ headers: () => Promise.resolve(requestHeaders) }))

const { default: FeatureFlagsOverviewView } = await import('../src/views/FeatureFlagsOverviewView.js')
const { default: FeatureFlagsView } = await import('../src/views/FeatureFlagsView.js')

type Role = 'admin' | 'member' | 'outsider' | 'viewer'
type Visitor = 'anonymous' | Role

const databaseDir = mkdtempSync(path.join(tmpdir(), 'feature-flags-dashboard-access-'))

let config: Promise<SanitizedConfig>
let payload: Payload
const tokens: Partial<Record<Role, string>> = {}

const headersOf = (visitor: Visitor): Headers => {
  const headers = new Headers()
  if (visitor !== 'anonymous') {
    headers.set('Authorization', `JWT ${tokens[visitor]}`)
  }
  return headers
}

/** Sends a request through Payload's REST handler as the given visitor. */
const rest = async (method: 'GET' | 'PATCH', route: string, visitor: Visitor, body?: unknown) => {
  const url = `http://localhost/api${route}`
  const headers = headersOf(visitor)
  headers.set('Content-Type', 'application/json')
  const response = await (method === 'GET' ? REST_GET : REST_PATCH)(config)(
    new Request(url, { body: body ? JSON.stringify(body) : undefined, headers, method }),
    { params: Promise.resolve({ slug: new URL(url).pathname.replace('/api/', '').split('/') }) },
  )
  return { body: await response.json(), status: response.status }
}

/** The list the dashboard's Refresh button loads for the visitor. */
const restList = async (visitor: Visitor) => rest('GET', '/feature-flags?limit=1000&sort=name', visitor)

type DashboardProps = {
  canUpdate: boolean
  collectionSlug: string
  initialFlags?: Array<Record<string, unknown>>
  lockedFlagIds?: Array<number | string>
}

/** The dashboard element inside what a view returned, or undefined when the view rendered a notice. */
const findDashboard = (node: unknown): ReactElement<DashboardProps> | undefined => {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findDashboard(child)
      if (found) {
        return found
      }
    }
    return undefined
  }
  if (!isValidElement<{ children?: unknown }>(node)) {
    return undefined
  }
  if (typeof node.type !== 'string' && 'canUpdate' in node.props) {
    return node as unknown as ReactElement<DashboardProps>
  }
  return findDashboard(node.props.children)
}

type Rendered = {
  /** Props of the dashboard's client component, as Next.js would serialize them. Undefined for a notice. */
  dashboard?: DashboardProps
  html: string
  /** `html` plus the serialized props: everything of the render that reaches the browser. */
  output: string
}

const toRendered = (element: ReactElement): Rendered => {
  const dashboard = findDashboard(element)?.props
  // React separates adjacent text nodes with empty comments.
  const html = renderToString(element).replaceAll("<!-- -->", "")
  return { dashboard, html, output: html + JSON.stringify(dashboard ?? null) }
}

/**
 * Payload's own answer to who the visitor is and what they may do, which is
 * what it passes on to an admin view.
 */
const authenticate = async (visitor: Visitor) => {
  requestHeaders = headersOf(visitor)
  return payload.auth({ headers: requestHeaders })
}

const views: Array<{ name: string; render: (visitor: Visitor) => Promise<Rendered> }> = [
  {
    name: 'root view (/admin/feature-flags-overview)',
    render: async (visitor) => {
      const { permissions, user } = await authenticate(visitor)
      return toRendered(
        await FeatureFlagsOverviewView({
          collectionSlug: 'feature-flags',
          initPageResult: {
            locale: undefined,
            permissions,
            req: { headers: requestHeaders, i18n: {}, payload, user },
            visibleEntities: { collections: ['feature-flags', 'users'], globals: [] },
          },
          params: { segments: ['feature-flags-overview'] },
          payload,
          searchParams: {},
        } as unknown as { collectionSlug: string } & AdminViewServerProps),
      )
    },
  },
  {
    name: 'list view (enableCustomListView)',
    render: async (visitor) => {
      const { permissions, user } = await authenticate(visitor)
      // Payload gives a list view the user as that user may read their own
      // document (`ServerProps.user`), not the one access rules run against.
      // The users collection below hides `team` from everyone but admins, so
      // a member's own `team` is missing here, as it is in a real panel.
      const userAsListViewsGetIt =
        user && (user as { role?: Role }).role !== 'admin' ? { ...user, team: undefined } : user
      return toRendered(
        (await FeatureFlagsView({
          collectionConfig: payload.collections['feature-flags'].config,
          payload,
          permissions,
          user: userAsListViewsGetIt,
        } as unknown as ListViewServerProps)) as ReactElement,
      )
    },
  },
]

// Text that only occurs in a flag of team beta, in every field the dashboard
// or its props could carry.
const BETA_ONLY = ['beta-search', 'Beta only description', 'beta-tag', 'beta-variant', 'beta-metadata-value', 'beta-internal-note']
// Values of fields that field-level access hides from everyone but admins.
const ADMIN_ONLY_FIELD_VALUES = ['alpha-metadata-value', 'alpha-internal-note', 'alpha-variant']

beforeAll(async () => {
  const isAdmin = ({ req }: { req: { user?: unknown } }) => (req.user as { role?: Role } | null)?.role === 'admin'

  config = buildConfig({
    collections: [
      {
        slug: 'users',
        auth: true,
        fields: [
          { name: 'role', type: 'select', options: ['admin', 'member', 'viewer', 'outsider'], required: true },
          // Hidden from the user themself, a common setup for the fields
          // access rules are built on. See `userAsListViewsGetIt` above.
          { name: 'team', type: 'text', access: { read: isAdmin } },
        ],
      },
    ],
    db: sqliteAdapter({ client: { url: `file:${path.join(databaseDir, 'dashboard-access.db')}` } }),
    plugins: [
      payloadFeatureFlags({
        collectionOverrides: {
          access: {
            // Admins and viewers read every flag, a member the flags of their
            // own team, an outsider and a logged-out visitor none.
            read: ({ req }) => {
              const user = req.user as { role?: Role; team?: string } | null
              if (!user || user.role === 'outsider') {
                return false
              }
              if (user.role === 'member') {
                return user.team ? { team: { equals: user.team } } : false
              }
              return true
            },
            // A member changes their team's flags unless a flag is locked.
            update: ({ req }) => {
              const user = req.user as { role?: Role; team?: string } | null
              if (user?.role === 'admin') {
                return true
              }
              if (user?.role === 'member' && user.team) {
                const unlockedOfTeam: Where = { and: [{ team: { equals: user.team } }, { locked: { equals: false } }] }
                return unlockedOfTeam
              }
              return false
            },
          },
          fields: ({ defaultFields }) => [
            ...defaultFields.map((field) =>
              'name' in field && (field.name === 'metadata' || field.name === 'variants')
                ? { ...field, access: { read: isAdmin } }
                : field,
            ),
            { name: 'team', type: 'text' },
            { name: 'locked', type: 'checkbox', defaultValue: false },
            { name: 'internalNote', type: 'text', access: { read: isAdmin } },
          ],
        },
        enableCustomListView: true,
      }),
    ],
    secret: 'dashboard-access-test-secret',
    typescript: { autoGenerate: false },
  })
  // A key of its own keeps this instance apart from the demo app's, which
  // other suites in the same process may have cached.
  payload = await getPayload({ config, key: 'feature-flags-dashboard-access' })

  const users: Array<{ role: Role; team?: string }> = [
    { role: 'admin' },
    { role: 'member', team: 'alpha' },
    { role: 'viewer' },
    { role: 'outsider' },
  ]
  for (const user of users) {
    const credentials = { email: `${user.role}@example.com`, password: 'test-password' }
    await payload.create({ collection: 'users', data: { ...credentials, ...user } })
    tokens[user.role] = (await payload.login({ collection: 'users', data: credentials })).token!
  }

  const flags = [
    {
      name: 'alpha-checkout',
      description: 'Alpha checkout description',
      enabled: true,
      internalNote: 'alpha-internal-note',
      metadata: { note: 'alpha-metadata-value' },
      rolloutPercentage: 40,
      tags: [{ tag: 'alpha-tag' }],
      team: 'alpha',
      variants: [{ name: 'alpha-variant', metadata: { note: 'alpha-variant-metadata' }, weight: 50 }],
    },
    { name: 'alpha-locked', enabled: true, locked: true, team: 'alpha' },
    {
      name: 'beta-search',
      description: 'Beta only description',
      enabled: true,
      internalNote: 'beta-internal-note',
      metadata: { note: 'beta-metadata-value' },
      rolloutPercentage: 37,
      tags: [{ tag: 'beta-tag' }],
      team: 'beta',
      variants: [{ name: 'beta-variant', weight: 50 }],
    },
  ]
  for (const data of flags) {
    await payload.create({ collection: 'feature-flags', data })
  }
})

afterAll(async () => {
  await payload.destroy()
  rmSync(databaseDir, { force: true, recursive: true })
})

describe.each(views)('flags in the server render of the $name', ({ render }) => {
  test('a user whose read rule is a query gets only the flags the query matches', async () => {
    const { dashboard, html, output } = await render('member')

    expect(dashboard!.initialFlags!.map((flag) => flag.name)).toEqual(['alpha-checkout', 'alpha-locked'])
    expect(html).toContain('alpha-checkout')
    expect(html).toContain('2 of 2 flags')
    for (const text of BETA_ONLY) {
      expect(output).not.toContain(text)
    }
  })

  test('fields that field-level access hides from the user are not in the render', async () => {
    const { dashboard, output } = await render('member')

    for (const text of ADMIN_ONLY_FIELD_VALUES) {
      expect(output).not.toContain(text)
    }
    const [checkout] = dashboard!.initialFlags!
    expect(checkout).not.toHaveProperty('metadata')
    // Payload answers a hidden array field with an empty array.
    expect(checkout.variants ?? []).toEqual([])
    expect(checkout).not.toHaveProperty('internalNote')
    // Fields the user may read are still there.
    expect(checkout).toMatchObject({ description: 'Alpha checkout description', rolloutPercentage: 40, team: 'alpha' })
  })

  test.each(['admin', 'member', 'viewer'] as const)(
    'the render for the %s holds exactly what the REST API returns to that user',
    async (visitor) => {
      const { dashboard } = await render(visitor)
      const fromRest = await restList(visitor)

      expect(fromRest.status).toBe(200)
      expect(JSON.parse(JSON.stringify(dashboard!.initialFlags))).toEqual(fromRest.body.docs)
    },
  )

  test('a user with full read access gets every flag, with every field', async () => {
    const { dashboard, html, output } = await render('admin')

    expect(dashboard!.initialFlags!.map((flag) => flag.name)).toEqual(['alpha-checkout', 'alpha-locked', 'beta-search'])
    expect(html).toContain('3 of 3 flags')
    for (const text of [...BETA_ONLY, ...ADMIN_ONLY_FIELD_VALUES]) {
      expect(output).toContain(text)
    }
  })

  test('a user without read access gets the notice and no flag', async () => {
    const { dashboard, html, output } = await render('outsider')

    expect(dashboard).toBeUndefined()
    expect(html).toContain('Access Denied')
    expect(output).not.toMatch(/alpha-|beta-/i)
    expect(output).not.toMatch(/Alpha checkout|Beta only/)
  })

  test('a logged-out visitor gets the login notice and no flag', async () => {
    const { dashboard, html, output } = await render('anonymous')

    expect(dashboard).toBeUndefined()
    expect(html).toContain('Authentication Required')
    expect(output).not.toMatch(/alpha-|beta-/i)
    expect(output).not.toMatch(/Alpha checkout|Beta only/)
  })
})

// The dashboard knows one answer for the whole collection: whether the user's
// `update` rule lets them change flags at all. It does not ask per flag, so a
// rule that is a query enables the fields of every listed flag, and Payload
// refuses the save for a flag the query leaves out.
describe.each(views)('update controls in the $name', ({ render }) => {
  /** Whether each of the two fields of every listed flag is disabled, in page order. */
  const disabledStates = (html: string) =>
    (html.match(/<input[^>]*(?:type="checkbox"|aria-label="Rollout percentage[^"]*")[^>]*>/g) ?? []).map((input) =>
      /\sdisabled=""/.test(input),
    )

  test('a user who may read but not update gets disabled fields and the read-only line', async () => {
    const { dashboard, html } = await render('viewer')

    expect(dashboard!.canUpdate).toBe(false)
    expect(disabledStates(html)).toEqual([true, true, true, true, true, true])
    expect(html).toContain('Your account can view feature flags but cannot change them.')
  })

  test('a user who may update every flag gets enabled fields', async () => {
    const { dashboard, html } = await render('admin')

    expect(dashboard!.canUpdate).toBe(true)
    expect(disabledStates(html)).toEqual([false, false, false, false, false, false])
    expect(html).not.toContain('Your account can view feature flags')
  })

  test('a user whose update rule is a query gets enabled fields only on the flags the rule matches', async () => {
    const { dashboard, html } = await render('member')

    expect(dashboard!.canUpdate).toBe(true)
    // alpha-checkout and alpha-locked: the second is outside the update rule.
    expect(disabledStates(html)).toEqual([false, false, true, true])
    expect(dashboard!.lockedFlagIds).toEqual([dashboard!.initialFlags![1].id])
    // Payload refuses a save outside the rule all the same.

    const [checkout, locked] = dashboard!.initialFlags!
    expect((await rest('PATCH', `/feature-flags/${String(checkout.id)}`, 'member', { enabled: false })).status).toBe(200)
    expect((await rest('PATCH', `/feature-flags/${String(locked.id)}`, 'member', { enabled: false })).status).toBe(403)
    await expect(payload.findByID({ id: locked.id as number, collection: 'feature-flags' })).resolves.toMatchObject({
      enabled: true,
    })
    await payload.update({ id: checkout.id as number, collection: 'feature-flags', data: { enabled: true } })
  })
})
