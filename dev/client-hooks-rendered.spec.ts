// @vitest-environment happy-dom
//
// These tests mount the hooks in a real React root, because what they check
// (which requests an effect sends when a component re-renders with other
// arguments) only exists while React runs the effects. client-hooks.spec.ts
// replaces React with stubs and so cannot see it.
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import {
  type FeatureFlagOptions,
  useFeatureFlag,
  useFeatureFlags,
  useRolloutCheck,
  useSpecificFeatureFlag,
  useVariantSelection,
} from '../src/hooks/client.js'

// React only flushes effects inside act() when this flag is set.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SERVER = 'https://flags.test'

type FetchMock = ReturnType<typeof vi.fn<(url: string) => Promise<unknown>>>

let fetchMock: FetchMock
const roots: Root[] = []

/** Lets pending promise callbacks (the mocked fetch and its `json()`) run inside act(). */
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

/** Mounts a component that calls `useHook(props)` and keeps the latest return value. */
async function renderHook<Props, Result>(useHook: (props: Props) => Result, initialProps: NoInfer<Props>) {
  const result = {} as { current: Result }
  const Probe = ({ hookProps }: { hookProps: Props }) => {
    result.current = useHook(hookProps)
    return null
  }
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  const render = async (hookProps: Props) => {
    await act(async () => {
      root.render(createElement(Probe, { hookProps }))
    })
    await settle()
  }
  await render(initialProps)
  return { rerender: render, result }
}

/** The flag names a request to the collection's REST API asked for. */
const requestedNames = (url: string): string[] => {
  const params = new URL(url).searchParams
  return [...params.entries()]
    .filter(([key]) => key.startsWith('where[name]'))
    .map(([, value]) => value)
}

/** Answers a REST request with one enabled document per requested name. */
const restResponse = (url: string) => ({
  json: async () => ({ docs: requestedNames(url).map((name) => ({ name, enabled: true })) }),
  ok: true,
})

const urls = () => fetchMock.mock.calls.map(([url]) => url)

beforeEach(() => {
  fetchMock = vi.fn(async (url: string) => restResponse(url))
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => root.unmount())
  }
  vi.unstubAllGlobals()
})

describe('refetching when the arguments change', () => {
  test('useFeatureFlag fetches the new flag when the name changes', async () => {
    const { rerender, result } = await renderHook(
      (name: string) => useFeatureFlag(name, { serverURL: SERVER }),
      'first',
    )
    expect(urls().map(requestedNames)).toEqual([['first']])
    expect(result.current).toMatchObject({ flag: { name: 'first' }, isEnabled: true, loading: false })

    await rerender('second')

    expect(urls().map(requestedNames)).toEqual([['first'], ['second']])
    expect(result.current).toMatchObject({ flag: { name: 'second' }, isEnabled: true, loading: false })
  })

  test('useFeatureFlags fetches again when the list of names changes', async () => {
    const { rerender, result } = await renderHook(
      (names: string[]) => useFeatureFlags(names.map((name) => ({ name })), { serverURL: SERVER }),
      ['a'],
    )
    await rerender(['a', 'b'])

    expect(urls().map(requestedNames)).toEqual([['a'], ['a', 'b']])
    expect(result.current.flags).toEqual([
      { name: 'a', enabled: true },
      { name: 'b', enabled: true },
    ])
  })

  test('useFeatureFlags sends one request when re-rendered with an equal list in a new array', async () => {
    const { rerender } = await renderHook(
      (names: string[]) => useFeatureFlags(names.map((name) => ({ name })), { serverURL: SERVER }),
      ['a', 'b'],
    )
    await rerender(['a', 'b'])
    await rerender(['a', 'b'])

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('useSpecificFeatureFlag fetches the new flag when the name changes', async () => {
    const { rerender, result } = await renderHook(
      (name: string) => useSpecificFeatureFlag(name, { serverURL: SERVER }),
      'first',
    )
    await rerender('second')

    expect(urls().map(requestedNames)).toEqual([['first'], ['second']])
    expect(result.current.flag).toMatchObject({ name: 'second' })
  })

  test('with the public source a new userId is sent to the endpoint', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      const userId = new URL(url).searchParams.get('userId')
      return {
        json: async () => ({
          flags: { checkout: { name: 'checkout', enabled: true, inRollout: userId === 'u2', variant: userId } },
        }),
        ok: true,
      }
    })
    const options: FeatureFlagOptions = { serverURL: SERVER, source: 'public' }
    const { rerender, result } = await renderHook(
      (userId: string) => ({
        rollout: useRolloutCheck('checkout', userId, options),
        variant: useVariantSelection('checkout', userId, options),
      }),
      'u1',
    )
    expect(result.current.rollout.isInRollout).toBe(false)
    expect(result.current.variant.variant).toBe('u1')

    await rerender('u2')

    expect(urls().map((url) => new URL(url).searchParams.get('userId'))).toEqual(['u1', 'u1', 'u2', 'u2'])
    expect(result.current.rollout.isInRollout).toBe(true)
    expect(result.current.variant.variant).toBe('u2')
  })

  test('with the collection source a new userId is evaluated without a request', async () => {
    fetchMock.mockImplementation(async () => ({
      json: async () => ({ docs: [{ name: 'checkout', enabled: true, rolloutPercentage: 50 }] }),
      ok: true,
    }))
    const seen = new Set<boolean>()
    const { rerender, result } = await renderHook(
      (userId: string) => useRolloutCheck('checkout', userId, { serverURL: SERVER }),
      'user-0',
    )
    for (let i = 0; i < 40; i++) {
      await rerender(`user-${i}`)
      seen.add(result.current.isInRollout)
    }

    // At 50% some of the forty ids are inside and some outside, so both
    // answers appear only when the result follows the userId.
    expect(seen).toEqual(new Set([false, true]))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('the first render after a name change does not show the previous flag', async () => {
    const renders: Array<{ flagName: string | undefined; loading: boolean; requested: string }> = []
    const { rerender } = await renderHook((name: string) => {
      const state = useSpecificFeatureFlag(name, { serverURL: SERVER })
      renders.push({ flagName: state.flag?.name, loading: state.loading, requested: name })
      return state
    }, 'first')
    await rerender('second')

    // Every render either is loading or holds the flag that was asked for.
    for (const render of renders) {
      expect(render.loading || render.flagName === render.requested).toBe(true)
    }
  })

  test('a slow answer for the previous name does not replace the answer for the current one', async () => {
    let answerFirst: (value: unknown) => void = () => undefined
    fetchMock.mockImplementation((url: string) =>
      requestedNames(url)[0] === 'first'
        ? new Promise((resolve) => { answerFirst = resolve })
        : Promise.resolve(restResponse(url)),
    )
    const { rerender, result } = await renderHook(
      (name: string) => useFeatureFlag(name, { serverURL: SERVER }),
      'first',
    )
    await rerender('second')
    expect(result.current.flag).toMatchObject({ name: 'second', enabled: true })

    answerFirst({ json: async () => ({ docs: [{ name: 'first', enabled: false }] }), ok: true })
    await settle()

    expect(result.current).toMatchObject({ flag: { name: 'second' }, isEnabled: true, loading: false })
  })
})

describe('useFeatureFlags with nothing to ask for', () => {
  test.each(['collection', 'public'] as const)('sends no request for an empty list (%s source)', async (source) => {
    const { result } = await renderHook(
      () => useFeatureFlags([], { serverURL: SERVER, source }),
      undefined,
    )

    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ error: null, flags: [], loading: false })
  })

  test('refetch() with an empty list sends no request either', async () => {
    const { result } = await renderHook(() => useFeatureFlags([], { serverURL: SERVER }), undefined)
    await act(async () => { await result.current.refetch() })

    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('flag names in the request URL', () => {
  const awkward = ['a&b', 'c#d', 'e+f', 'g h', 'i,j', 'k=l', 'm%n']

  test('useFeatureFlags sends each name as its own encoded array element', async () => {
    await renderHook(() => useFeatureFlags(awkward.map((name) => ({ name })), { serverURL: SERVER }), undefined)

    const url = urls()[0]
    expect(url).toBe(
      `${SERVER}/api/feature-flags?where[name][in][0]=a%26b&where[name][in][1]=c%23d&where[name][in][2]=e%2Bf` +
        '&where[name][in][3]=g%20h&where[name][in][4]=i%2Cj&where[name][in][5]=k%3Dl&where[name][in][6]=m%25n&limit=1000',
    )
    expect(requestedNames(url)).toEqual(awkward)
  })

  test.each(awkward)('useSpecificFeatureFlag encodes %s', async (name) => {
    await renderHook(() => useSpecificFeatureFlag(name, { serverURL: SERVER }), undefined)

    const params = new URL(urls()[0]).searchParams
    expect(params.get('where[name][equals]')).toBe(name)
    expect(params.get('limit')).toBe('1')
  })
})

describe('error message for a failed request', () => {
  /** A failed response as a browser reports it: over HTTP/2 and HTTP/3 `statusText` is empty. */
  const failWith = (status: number, statusText: string) =>
    fetchMock.mockImplementation(async () => ({ json: async () => ({}), ok: false, status, statusText }))

  test.each([
    ['HTTP/1.1', 'Forbidden', 'Failed to fetch feature flags: 403 Forbidden'],
    ['HTTP/2', '', 'Failed to fetch feature flags: 403'],
  ])('useFeatureFlags names the status code over %s', async (_protocol, statusText, message) => {
    failWith(403, statusText)
    const { result } = await renderHook(
      (names: string[]) => useFeatureFlags(names.map((name) => ({ name })), { serverURL: SERVER }),
      ['a'],
    )

    expect(result.current.error).toBe(message)
  })

  test.each([
    ['HTTP/1.1', 'Not Found', 'Failed to fetch feature flags: 404 Not Found'],
    ['HTTP/2', '', 'Failed to fetch feature flags: 404'],
  ])('the public source names the status code over %s', async (_protocol, statusText, message) => {
    failWith(404, statusText)
    const { result } = await renderHook(
      (name: string) => useFeatureFlag(name, { serverURL: SERVER, source: 'public' }),
      'a',
    )

    expect(result.current.error).toBe(message)
  })

  test.each([
    ['HTTP/1.1', 'Forbidden', 'Failed to fetch feature flag: 403 Forbidden'],
    ['HTTP/2', '', 'Failed to fetch feature flag: 403'],
  ])('useSpecificFeatureFlag names the status code over %s', async (_protocol, statusText, message) => {
    failWith(403, statusText)
    const { result } = await renderHook(
      (name: string) => useSpecificFeatureFlag(name, { serverURL: SERVER }),
      'a',
    )

    expect(result.current.error).toBe(message)
  })
})
