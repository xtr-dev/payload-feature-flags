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

// The root view wraps its content in Payload's admin templates. Both packages
// import CSS that vitest cannot load, and the tests only need to tell the
// templates apart and read the props they are given.
const DefaultTemplate = () => null
const MinimalTemplate = () => null
const SetStepNav = () => null
vi.mock('@payloadcms/next/templates', () => ({ DefaultTemplate, MinimalTemplate }))
vi.mock('@payloadcms/ui', () => ({ SetStepNav }))

const { default: FeatureFlagsOverviewView } = await import('../src/views/FeatureFlagsOverviewView.js')
const { default: FeatureFlagsView } = await import('../src/views/FeatureFlagsView.js')

const mockPayload = {
  find: async () => ({ docs: [{ id: 'flag-1', name: 'new-homepage', enabled: true }] }),
}

const makeProps = (overrides: {
  canAccessAdmin?: boolean
  read?: boolean
  update?: boolean
  user?: unknown
}): { collectionSlug: string } & AdminViewServerProps =>
  ({
    collectionSlug: 'feature-flags',
    initPageResult: {
      locale: { code: 'en' },
      permissions: {
        canAccessAdmin: overrides.canAccessAdmin ?? true,
        collections: {
          'feature-flags': { read: overrides.read ?? true, update: overrides.update ?? false },
        },
      },
      req: { i18n: { language: 'en' }, user: 'user' in overrides ? overrides.user : { id: 'admin-1' } },
      visibleEntities: { collections: ['feature-flags', 'users'], globals: ['settings'] },
    },
    params: { segments: ['feature-flags-overview'] },
    payload: mockPayload,
    searchParams: { page: '2' },
    viewActions: ['/components/HostAction'],
  }) as unknown as { collectionSlug: string } & AdminViewServerProps

/**
 * What the root view rendered inside its template: the dashboard, or one of
 * the notices. In the admin template it follows the breadcrumb setter.
 */
const contentOf = (element: any): any => {
  const children = element.props.children
  return Array.isArray(children) ? children[children.length - 1] : children
}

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
    const element: any = contentOf(await FeatureFlagsOverviewView(makeProps({})))

    expect(typeof element.type).toBe('function')
    expect(element.props.collectionSlug).toBe('feature-flags')
  })

  test('does not show Authentication Required for a logged-in user', async () => {
    const element: any = contentOf(await FeatureFlagsOverviewView(makeProps({})))

    expect(element.type).not.toBe('div')
  })

  test('shows Authentication Required only when initPageResult carries no user', async () => {
    const element: any = contentOf(await FeatureFlagsOverviewView(makeProps({ user: null })))

    expect(element.type).toBe('div')
    expect(JSON.stringify(element)).toContain('Authentication Required')
  })

  test('shows Access Denied for a logged-in user without read permission', async () => {
    const element: any = contentOf(await FeatureFlagsOverviewView(makeProps({ read: false })))

    expect(element.type).toBe('div')
    expect(JSON.stringify(element)).toContain('Access Denied')
  })
})

// Payload renders a custom root view with nothing around it. Without a
// template of its own the dashboard was a bare table: no navigation, no
// header or breadcrumb, and none of what a host adds to the admin template.
describe('FeatureFlagsOverviewView (admin template around the root view)', () => {
  test('renders the dashboard inside the admin template, with what the template needs from the page', async () => {
    const props = makeProps({})
    const element: any = await FeatureFlagsOverviewView(props)

    expect(element.type).toBe(DefaultTemplate)
    expect(element.props).toMatchObject({
      i18n: props.initPageResult.req.i18n,
      locale: props.initPageResult.locale,
      params: props.params,
      payload: props.payload,
      permissions: props.initPageResult.permissions,
      req: props.initPageResult.req,
      searchParams: props.searchParams,
      user: props.initPageResult.req.user,
      // The host's header actions (admin.components.actions) arrive here.
      viewActions: props.viewActions,
      visibleEntities: { collections: ['feature-flags', 'users'], globals: ['settings'] },
    })
    expect(contentOf(element).props.collectionSlug).toBe('feature-flags')
  })

  test('sets a breadcrumb for the page', async () => {
    const element: any = await FeatureFlagsOverviewView(makeProps({}))
    const [stepNav] = element.props.children

    expect(stepNav.type).toBe(SetStepNav)
    expect(stepNav.props.nav).toEqual([{ label: 'Feature Flags Overview' }])
  })

  test('keeps the admin template for a panel user without read access to the flags', async () => {
    const element: any = await FeatureFlagsOverviewView(makeProps({ read: false }))

    expect(element.type).toBe(DefaultTemplate)
    expect(JSON.stringify(contentOf(element))).toContain('Access Denied')
  })

  test('shows a logged-out visitor the login notice without the panel navigation', async () => {
    const element: any = await FeatureFlagsOverviewView(makeProps({ user: null }))

    expect(element.type).toBe(MinimalTemplate)
    expect(JSON.stringify(contentOf(element))).toContain('Authentication Required')
  })

  test('shows a user who may not enter the admin panel the notice without the panel navigation', async () => {
    const element: any = await FeatureFlagsOverviewView(makeProps({ canAccessAdmin: false, read: false }))

    expect(element.type).toBe(MinimalTemplate)
    expect(JSON.stringify(contentOf(element))).toContain('Access Denied')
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

// A host whose admin panel has its own read-only banner turns the plugin's
// line off with `enableReadOnlyNotice: false`. The plugin records that in
// `config.custom`, which is the one place both views can read: Payload gives a
// collection's list view no props from the plugin.
describe('read-only line of the dashboard (enableReadOnlyNotice)', () => {
  const payloadWith = (custom: Record<string, unknown> | undefined) => ({
    ...mockPayload,
    config: { custom },
  })
  const off = { payloadFeatureFlags: { collectionSlug: 'feature-flags', enableReadOnlyNotice: false } }
  const on = { payloadFeatureFlags: { collectionSlug: 'feature-flags' } }

  test('the root view shows the line unless the option turned it off', async () => {
    const render = async (custom: Record<string, unknown> | undefined) =>
      contentOf(await FeatureFlagsOverviewView({ ...makeProps({}), payload: payloadWith(custom) } as never))

    expect((await render(on)).props.showReadOnlyNotice).toBe(true)
    expect((await render(undefined)).props.showReadOnlyNotice).toBe(true)
    expect((await render(off)).props.showReadOnlyNotice).toBe(false)
    // The fields stay disabled: the option only removes the line.
    expect((await render(off)).props.canUpdate).toBe(false)
  })

  test('the list view shows the line unless the option turned it off', async () => {
    const render = async (custom: Record<string, unknown> | undefined): Promise<any> =>
      FeatureFlagsView({ ...makeListProps({}), payload: payloadWith(custom) } as never)

    expect((await render(on)).props.showReadOnlyNotice).toBe(true)
    expect((await render(off)).props.showReadOnlyNotice).toBe(false)
  })

  test('a payload object without a config shows the line', async () => {
    const element: any = await FeatureFlagsView(makeListProps({}))

    expect(element.props.showReadOnlyNotice).toBe(true)
  })
})

// Payload 3.94 (Root/index.js) passes `user` on the props of every admin view,
// root views included, but `collectionConfig` only on collection routes and
// `permissions` only inside initPageResult. Rendering the list view there got
// past the login check and crashed on `collectionConfig.slug` (a 500 page).
describe('root admin view props as Payload 3.94 builds them', () => {
  const payload394RootProps = {
    initPageResult: {
      permissions: { canAccessAdmin: true, collections: { 'feature-flags': { read: true, update: true } } },
      req: { user: { id: 'admin-1' } },
    },
    payload: mockPayload,
    user: { id: 'admin-1' },
  }

  test('FeatureFlagsOverviewView renders the dashboard with the slug from serverProps', async () => {
    const element: any = contentOf(
      await FeatureFlagsOverviewView({
        ...payload394RootProps,
        collectionSlug: 'feature-flags',
      } as unknown as { collectionSlug: string } & AdminViewServerProps),
    )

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
