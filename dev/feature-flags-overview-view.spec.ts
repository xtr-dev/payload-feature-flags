import type { AdminViewServerProps, ListViewServerProps } from 'payload'

import { describe, expect, test, vi } from 'vitest'

// FeatureFlagsClient pulls in @payloadcms/ui, whose bundle statically imports CSS
// that vitest's node environment can't load. Stub it out so this stays a test of
// the auth/permission branching in renderFeatureFlagsOverview, not of the client bundle.
vi.mock('../src/views/FeatureFlagsClient.js', () => ({
  default: (props: Record<string, unknown>) => ({
    type: 'mock-feature-flags-client',
    $$typeof: Symbol.for('react.element'),
    props,
  }),
}))

const { default: FeatureFlagsOverviewView } = await import('../src/views/FeatureFlagsOverviewView.js')
const { default: FeatureFlagsView } = await import('../src/views/FeatureFlagsView.js')

const mockPayload = {
  find: async () => ({ docs: [{ id: 'flag-1', name: 'new-homepage', enabled: true }] }),
}

const makeProps = (overrides: {
  read?: boolean
  update?: boolean
  user?: unknown
}): { collectionSlug: string } & AdminViewServerProps =>
  ({
    collectionSlug: 'feature-flags',
    initPageResult: {
      permissions: {
        collections: {
          'feature-flags': { read: overrides.read ?? true, update: overrides.update ?? false },
        },
      },
      req: { user: 'user' in overrides ? overrides.user : { id: 'admin-1' } },
    },
    payload: mockPayload,
  }) as unknown as { collectionSlug: string } & AdminViewServerProps

const makeListProps = (overrides: {
  read?: boolean
  update?: boolean
  user?: unknown
}): ListViewServerProps =>
  ({
    collectionConfig: { slug: 'feature-flags' },
    payload: mockPayload,
    permissions: {
      collections: {
        'feature-flags': { read: overrides.read ?? true, update: overrides.update ?? false },
      },
    },
    user: 'user' in overrides ? overrides.user : { id: 'admin-1' },
  }) as unknown as ListViewServerProps

// Root admin views (config.admin.components.views['feature-flags-overview']) receive
// AdminViewServerProps, not ListViewServerProps: Payload only fills in user/permissions
// directly on props for /admin/collections/:slug routes. Before this fix, reusing the
// list-view component here meant `props.user` was always undefined, so a logged-in
// admin hitting /admin/feature-flags-overview always saw "Authentication Required".
describe('FeatureFlagsOverviewView (root admin view props)', () => {
  test('renders the dashboard for a logged-in user with read access', async () => {
    const element: any = await FeatureFlagsOverviewView(makeProps({}))

    expect(typeof element.type).toBe('function')
    expect(element.props.collectionSlug).toBe('feature-flags')
  })

  test('does not show Authentication Required for a logged-in user', async () => {
    const element: any = await FeatureFlagsOverviewView(makeProps({}))

    expect(element.type).not.toBe('div')
  })

  test('shows Authentication Required only when initPageResult carries no user', async () => {
    const element: any = await FeatureFlagsOverviewView(makeProps({ user: null }))

    expect(element.type).toBe('div')
    expect(JSON.stringify(element)).toContain('Authentication Required')
  })

  test('shows Access Denied for a logged-in user without read permission', async () => {
    const element: any = await FeatureFlagsOverviewView(makeProps({ read: false }))

    expect(element.type).toBe('div')
    expect(JSON.stringify(element)).toContain('Access Denied')
  })
})

// Collection list view (enableCustomListView) receives ListViewServerProps: user,
// permissions and collectionConfig sit on the props object itself. This is the
// path FeatureFlagsView still serves after the overview view was split out; if
// it were rewritten to read initPageResult like FeatureFlagsOverviewView, a
// logged-in list-view visitor would see Authentication Required the same way
// the root view used to.
describe('FeatureFlagsView (collection list view props)', () => {
  test('renders the dashboard for a logged-in user with read access', async () => {
    const element: any = await FeatureFlagsView(makeListProps({}))

    expect(typeof element.type).toBe('function')
    expect(element.props.collectionSlug).toBe('feature-flags')
  })

  test('does not show Authentication Required for a logged-in user', async () => {
    const element: any = await FeatureFlagsView(makeListProps({}))

    expect(element.type).not.toBe('div')
  })

  test('shows Authentication Required only when props.user is missing', async () => {
    const element: any = await FeatureFlagsView(makeListProps({ user: null }))

    expect(element.type).toBe('div')
    expect(JSON.stringify(element)).toContain('Authentication Required')
  })

  test('shows Access Denied for a logged-in user without read permission', async () => {
    const element: any = await FeatureFlagsView(makeListProps({ read: false }))

    expect(element.type).toBe('div')
    expect(JSON.stringify(element)).toContain('Access Denied')
  })

  test('does not treat initPageResult.req.user as the logged-in user', async () => {
    const element: any = await FeatureFlagsView({
      ...makeListProps({ user: null }),
      initPageResult: { req: { user: { id: 'admin-1' } } },
    } as unknown as ListViewServerProps)

    expect(element.type).toBe('div')
    expect(JSON.stringify(element)).toContain('Authentication Required')
  })
})

// Payload 3.94 (Root/index.js) passes `user` on the props of every admin view,
// root views included, but `collectionConfig` only on collection routes and
// `permissions` only inside initPageResult. Rendering the list view there got
// past the login check and crashed on `collectionConfig.slug` (a 500 page).
describe('root admin view props as Payload 3.94 builds them', () => {
  const payload394RootProps = {
    initPageResult: {
      permissions: { collections: { 'feature-flags': { read: true, update: true } } },
      req: { user: { id: 'admin-1' } },
    },
    payload: mockPayload,
    user: { id: 'admin-1' },
  }

  test('FeatureFlagsOverviewView renders the dashboard with the slug from serverProps', async () => {
    const element: any = await FeatureFlagsOverviewView({
      ...payload394RootProps,
      collectionSlug: 'feature-flags',
    } as unknown as { collectionSlug: string } & AdminViewServerProps)

    expect(typeof element.type).toBe('function')
    expect(element.props.collectionSlug).toBe('feature-flags')
    expect(element.props.canUpdate).toBe(true)
  })

  test('the plugin registers the root view as FeatureFlagsOverviewView with the collection slug', async () => {
    const { payloadFeatureFlags } = await import('../src/index.js')
    const config: any = payloadFeatureFlags({ collectionOverrides: { slug: 'flags' } })({
      collections: [],
    } as any)

    expect(config.admin.components.views['feature-flags-overview']).toEqual({
      Component: {
        exportName: 'FeatureFlagsOverviewView',
        path: '@xtr-dev/payload-feature-flags/views',
        serverProps: { collectionSlug: 'flags' },
      },
      path: '/feature-flags-overview',
    })
  })
})

describe('login link for a logged-out visitor', () => {
  /** The href of the "Go to Login" link rendered for the given Payload config. */
  const loginHref = async (payloadConfig: unknown) => {
    const element: any = await FeatureFlagsView({
      ...makeListProps({ user: null }),
      payload: { ...mockPayload, config: payloadConfig },
    } as unknown as ListViewServerProps)
    const link = element.props.children.find((child: any) => child?.type === 'a')
    return link.props.href
  }

  test('points at the default admin login route', async () => {
    await expect(loginHref({ admin: { routes: { login: '/login' } }, routes: { admin: '/admin' } })).resolves.toBe(
      '/admin/login',
    )
  })

  test('follows routes.admin and admin.routes.login', async () => {
    await expect(
      loginHref({ admin: { routes: { login: '/sign-in' } }, routes: { admin: '/cms' } }),
    ).resolves.toBe('/cms/sign-in')
  })

  test('has no doubled slash when the admin panel is served from the root', async () => {
    await expect(loginHref({ admin: { routes: { login: '/login' } }, routes: { admin: '/' } })).resolves.toBe('/login')
  })

  test('the root overview view builds the same link', async () => {
    const element: any = await FeatureFlagsOverviewView({
      ...makeProps({ user: null }),
      payload: { ...mockPayload, config: { admin: { routes: { login: '/sign-in' } }, routes: { admin: '/cms' } } },
    } as unknown as { collectionSlug: string } & AdminViewServerProps)

    expect(JSON.stringify(element)).toContain('"href":"/cms/sign-in"')
  })
})

describe('number of flags the dashboard loads', () => {
  test('the browser reload is given the same limit and order the server render used', async () => {
    const find = vi.fn(async (_args: { limit: number; sort: string }) => ({ docs: [] }))
    const element: any = await FeatureFlagsView({
      ...makeListProps({}),
      payload: { find },
    } as unknown as ListViewServerProps)

    const serverLimit = find.mock.calls[0][0].limit
    expect(serverLimit).toBe(1000)
    expect(element.props.maxFlags).toBe(serverLimit)
    expect(find.mock.calls[0][0].sort).toBe('name')
  })
})
