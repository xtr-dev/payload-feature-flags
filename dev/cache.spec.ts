import type { CollectionAfterChangeHook, Config, Payload } from 'payload'

import { afterEach, describe, expect, test, vi } from 'vitest'

import type { FeatureFlagsCache } from '../src/cache.js'

import { createNextCache } from '../src/cache.js'
import { getAllFeatureFlags, getFeatureFlag, getFeatureFlagsByTag } from '../src/hooks/server.js'
import { FEATURE_FLAGS_CUSTOM_KEY, payloadFeatureFlags } from '../src/index.js'

/** An in-memory FeatureFlagsCache, standing in for Next.js in these tests. */
const makeMemoryCache = () => {
  const store = new Map<string, unknown>()
  const cache: FeatureFlagsCache = {
    invalidate: vi.fn(() => {
      store.clear()
    }),
    // A plain function, not vi.fn(): a mock's type drops the generic
    // parameter, so it would no longer satisfy FeatureFlagsCache['wrap'].
    wrap: async <T>(key: string[], load: () => Promise<T>): Promise<T> => {
      const id = JSON.stringify(key)
      if (store.has(id)) {
        return store.get(id) as T
      }
      const value = await load()
      store.set(id, value)
      return value
    },
  }
  return { cache, store }
}

const applyPlugin = (options: Parameters<typeof payloadFeatureFlags>[0], base: Partial<Config> = {}) =>
  payloadFeatureFlags(options)({ collections: [], ...base } as unknown as Config)

const flagsCollection = (config: Config) =>
  config.collections!.find((collection) => collection.slug === 'feature-flags')!

/** A Payload stub whose flag documents can be changed between calls. */
const makePayload = (config: Config, docs: Array<Record<string, unknown>>) => {
  const find = vi.fn(async ({ where }: { where: Record<string, { equals?: unknown }> }) => {
    let filtered = docs
    if (where.name?.equals !== undefined) {
      filtered = filtered.filter((doc) => doc.name === where.name.equals)
    }
    if (where.enabled?.equals !== undefined) {
      filtered = filtered.filter((doc) => doc.enabled === where.enabled.equals)
    }
    if (where['tags.tag']?.equals !== undefined) {
      const tag = where['tags.tag'].equals
      filtered = filtered.filter((doc) =>
        (doc.tags as Array<{ tag: string }>).some((entry) => entry.tag === tag),
      )
    }
    return { docs: filtered.map((doc) => ({ ...doc })) }
  })
  return { find, payload: { config, find } as unknown as Payload }
}

describe('cache option wiring', () => {
  test('without cache, no invalidation hooks are added and config.custom is left alone', () => {
    const hostHook = vi.fn()
    const config = applyPlugin({ collectionOverrides: { hooks: { afterChange: [hostHook] } } })

    const hooks = flagsCollection(config).hooks!
    // The only hook the plugin adds without a cache is its own validation.
    expect(hooks.afterChange).toEqual([hostHook])
    expect(hooks.afterDelete).toBeUndefined()
    expect(hooks.beforeChange).toHaveLength(1)
    // Only the collection slug is recorded; no cache entry is added
    expect(config.custom?.[FEATURE_FLAGS_CUSTOM_KEY]).toEqual({ collectionSlug: 'feature-flags' })
  })

  test('a custom cache is stored in config.custom and cleared after the host hooks', () => {
    const { cache } = makeMemoryCache()
    const hostAfterChange = vi.fn()
    const hostBeforeChange = vi.fn()
    const config = applyPlugin(
      {
        cache,
        collectionOverrides: {
          hooks: { afterChange: [hostAfterChange], beforeChange: [hostBeforeChange] },
        },
      },
      { custom: { host: true } },
    )

    expect(config.custom).toEqual({
      [FEATURE_FLAGS_CUSTOM_KEY]: { cache, collectionSlug: 'feature-flags' },
      host: true,
    })

    const hooks = flagsCollection(config).hooks!
    // The plugin's own validation hook follows the host's beforeChange hook.
    expect(hooks.beforeChange).toHaveLength(2)
    expect(hooks.beforeChange![0]).toBe(hostBeforeChange)
    expect(hooks.afterChange).toHaveLength(2)
    expect(hooks.afterChange![0]).toBe(hostAfterChange)
    expect(hooks.afterDelete).toHaveLength(1)
  })

  test('cache: true uses the Next.js cache', () => {
    const config = applyPlugin({ cache: true })
    const stored = config.custom?.[FEATURE_FLAGS_CUSTOM_KEY]?.cache as FeatureFlagsCache

    expect(typeof stored.wrap).toBe('function')
    expect(typeof stored.invalidate).toBe('function')
  })
})

describe('cross-request caching in the RSC helpers', () => {
  test('lookups are served from the cache until a flag changes', async () => {
    const { cache } = makeMemoryCache()
    const config = applyPlugin({ cache })
    const docs: Array<Record<string, unknown>> = [
      { id: 1, name: 'new-homepage', enabled: true, tags: [{ tag: 'home' }] },
    ]
    const { find, payload } = makePayload(config, docs)

    await expect(getFeatureFlag('new-homepage', payload)).resolves.toMatchObject({ enabled: true })
    await getFeatureFlag('new-homepage', payload)
    await getAllFeatureFlags(payload)
    await getAllFeatureFlags(payload)
    await getFeatureFlagsByTag('home', payload)
    await getFeatureFlagsByTag('home', payload)
    expect(find).toHaveBeenCalledTimes(3)

    // An admin turns the flag off; the plugin's afterChange hook clears the cache.
    docs[0].enabled = false
    const afterChange = flagsCollection(config).hooks!.afterChange!.at(-1) as CollectionAfterChangeHook
    await afterChange({ doc: docs[0] } as unknown as Parameters<CollectionAfterChangeHook>[0])
    expect(cache.invalidate).toHaveBeenCalledTimes(1)

    await expect(getFeatureFlag('new-homepage', payload)).resolves.toMatchObject({ enabled: false })
    await expect(getAllFeatureFlags(payload)).resolves.toEqual({})
    expect(find).toHaveBeenCalledTimes(5)
  })

  test('a failed lookup is not cached', async () => {
    const { cache, store } = makeMemoryCache()
    const config = applyPlugin({ cache })
    const { find, payload } = makePayload(config, [{ id: 1, name: 'flag', enabled: true, tags: [] }])
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    find.mockRejectedValueOnce(new Error('database down'))

    await expect(getFeatureFlag('flag', payload)).resolves.toBeNull()
    expect(store.size).toBe(0)
    await expect(getFeatureFlag('flag', payload)).resolves.toMatchObject({ name: 'flag' })
    errorSpy.mockRestore()
  })
})

describe('createNextCache outside a Next.js server', () => {
  test('falls back to loading directly and rethrows load errors', async () => {
    const cache = createNextCache()

    await expect(cache.wrap(['k'], async () => 'value')).resolves.toBe('value')
    await expect(
      cache.wrap(['k'], async () => {
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    await expect(Promise.resolve(cache.invalidate())).resolves.toBeUndefined()
  })
})

describe('createNextCache invalidation without a request context', () => {
  const globalWithCache = globalThis as { __incrementalCache?: unknown }

  afterEach(() => {
    delete globalWithCache.__incrementalCache
    vi.restoreAllMocks()
  })

  test('clears the tag on the global incremental cache when revalidateTag throws', async () => {
    // Outside a request (a Payload job, onInit), next's revalidateTag throws
    // "static generation store missing"; this test process has no request either.
    const revalidateTag = vi.fn(async () => {})
    globalWithCache.__incrementalCache = { revalidateTag }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await createNextCache({ tag: 'my-flags' }).invalidate()

    expect(revalidateTag).toHaveBeenCalledWith('my-flags')
    expect(warn).not.toHaveBeenCalled()
  })

  test('prints nothing when there is no request and no cache to clear, however many flags are saved', async () => {
    // This is a seed script or `payload run`: next is installed, but the
    // process is not a Next.js server, so revalidateTag throws its invariant.
    const consoleSpies = (['debug', 'error', 'info', 'log', 'warn'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    )
    const logger = { debug: vi.fn(), warn: vi.fn() }
    vi.resetModules()
    const { payloadFeatureFlags: freshPlugin } = await import('../src/index.js')
    const config = freshPlugin({ cache: true })({ collections: [] } as unknown as Config)
    const afterChange = flagsCollection(config).hooks!.afterChange!.at(-1) as CollectionAfterChangeHook
    const args = { req: { payload: { logger } } } as unknown as Parameters<CollectionAfterChangeHook>[0]

    for (let save = 0; save < 5; save++) {
      await afterChange(args)
    }

    for (const spy of consoleSpies) {
      expect(spy).not.toHaveBeenCalled()
    }
    expect(logger.warn).not.toHaveBeenCalled()
    // One line at debug level, which Payload's default level (info) hides
    expect(logger.debug).toHaveBeenCalledTimes(1)
    expect(logger.debug.mock.calls[0][0]).toContain('tag "payload-feature-flags"')
  })

  test('recognises a missing request from the request store when the error text differs', async () => {
    const fallback = vi.fn(async () => {})
    globalWithCache.__incrementalCache = { revalidateTag: fallback }
    vi.resetModules()
    vi.doMock('next/cache.js', () => ({
      revalidateTag: () => {
        throw new Error('Invariant: no work store in revalidateTag')
      },
      unstable_cache: vi.fn(),
    }))
    const { createNextCache: createMockedNextCache } = await import('../src/cache.js')

    await createMockedNextCache({ tag: 'my-flags' }).invalidate()

    expect(fallback).toHaveBeenCalledWith('my-flags')
    vi.doUnmock('next/cache.js')
  })
})

/** Stands in for next's request store module, as it is during a request. */
const mockRequestStore = () =>
  vi.doMock('next/dist/server/app-render/work-async-storage.external.js', () => ({
    workAsyncStorage: { getStore: () => ({ incrementalCache: {} }) },
  }))
const unmockRequestStore = () =>
  vi.doUnmock('next/dist/server/app-render/work-async-storage.external.js')

describe('createNextCache invalidation inside a Next.js request', () => {
  afterEach(() => {
    delete (globalThis as { __incrementalCache?: unknown }).__incrementalCache
    vi.doUnmock('next/cache.js')
    unmockRequestStore()
    vi.restoreAllMocks()
  })

  test('every flag save clears the tag through revalidateTag and logs nothing', async () => {
    const revalidateTag = vi.fn()
    const logger = { debug: vi.fn(), warn: vi.fn() }
    vi.resetModules()
    vi.doMock('next/cache.js', () => ({ revalidateTag, unstable_cache: vi.fn() }))
    mockRequestStore()
    const { payloadFeatureFlags: freshPlugin } = await import('../src/index.js')
    const config = freshPlugin({ cache: true })({ collections: [] } as unknown as Config)
    const hooks = flagsCollection(config).hooks!
    const args = { req: { payload: { logger } } }

    await (hooks.afterChange!.at(-1) as (args: unknown) => Promise<void>)(args)
    await (hooks.afterChange!.at(-1) as (args: unknown) => Promise<void>)(args)
    await (hooks.afterDelete!.at(-1) as (args: unknown) => Promise<void>)(args)

    expect(revalidateTag).toHaveBeenCalledTimes(3)
    expect(revalidateTag).toHaveBeenCalledWith('payload-feature-flags', { expire: 0 })
    expect(logger.debug).not.toHaveBeenCalled()
    expect(logger.warn).not.toHaveBeenCalled()
  })

  test('an error from revalidateTag during a request is not taken for a missing request', async () => {
    const fallback = vi.fn()
    ;(globalThis as { __incrementalCache?: unknown }).__incrementalCache = { revalidateTag: fallback }
    const failure = new Error('cache handler unreachable')
    vi.resetModules()
    vi.doMock('next/cache.js', () => ({
      revalidateTag: () => {
        throw failure
      },
      unstable_cache: vi.fn(),
    }))
    mockRequestStore()
    const { createNextCache: createMockedNextCache } = await import('../src/cache.js')

    await expect(createMockedNextCache().invalidate()).rejects.toBe(failure)
    expect(fallback).not.toHaveBeenCalled()
  })
})

describe('createNextCache invalidation error handling', () => {
  afterEach(() => {
    delete (globalThis as { __incrementalCache?: unknown }).__incrementalCache
    vi.restoreAllMocks()
  })

  test('rethrows errors other than a missing request context', async () => {
    const fallback = vi.fn()
    ;(globalThis as { __incrementalCache?: unknown }).__incrementalCache = { revalidateTag: fallback }
    const dynamicError = Object.assign(new Error('Dynamic server usage'), { digest: 'DYNAMIC_SERVER_USAGE' })
    // A fresh copy of src/cache.js that sees a mocked next/cache.js
    vi.resetModules()
    vi.doMock('next/cache.js', () => ({
      revalidateTag: () => {
        throw dynamicError
      },
      unstable_cache: vi.fn(),
    }))
    const { createNextCache: createMockedNextCache } = await import('../src/cache.js')

    await expect(createMockedNextCache().invalidate()).rejects.toBe(dynamicError)
    expect(fallback).not.toHaveBeenCalled()
    vi.doUnmock('next/cache.js')
  })

  test('passes an immediate-expiry profile to revalidateTag (Next.js 16 deprecates the one-argument form)', async () => {
    const revalidateTag = vi.fn()
    vi.resetModules()
    vi.doMock('next/cache.js', () => ({ revalidateTag, unstable_cache: vi.fn() }))
    const { createNextCache: createMockedNextCache } = await import('../src/cache.js')

    await createMockedNextCache({ tag: 'my-flags' }).invalidate()

    expect(revalidateTag).toHaveBeenCalledTimes(1)
    expect(revalidateTag).toHaveBeenCalledWith('my-flags', { expire: 0 })
    vi.doUnmock('next/cache.js')
  })

  test("the plugin's hook rethrows Next.js control-flow errors and logs others", async () => {
    const dynamicError = Object.assign(new Error('Dynamic server usage'), { digest: 'DYNAMIC_SERVER_USAGE' })
    const invalidate = vi.fn<() => Promise<void>>()
    const logger = { debug: vi.fn(), warn: vi.fn() }
    vi.resetModules()
    const { payloadFeatureFlags: freshPlugin } = await import('../src/index.js')
    const config = freshPlugin({ cache: { invalidate, wrap: (_key, load) => load() } })({
      collections: [],
    } as unknown as Config)
    const afterDelete = flagsCollection(config).hooks!.afterDelete!.at(-1)!
    const args = { req: { payload: { logger } } } as unknown as Parameters<typeof afterDelete>[0]

    invalidate.mockRejectedValueOnce(dynamicError)
    await expect(afterDelete(args)).rejects.toBe(dynamicError)
    expect(logger.warn).not.toHaveBeenCalled()

    invalidate.mockRejectedValueOnce(new Error('redis down'))
    await expect(afterDelete(args)).resolves.toBeUndefined()
    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(invalidate).toHaveBeenLastCalledWith({ logger })
  })

  test('a repeated failure is warned about once per process, through the logger and without a stack', async () => {
    const invalidate = vi.fn<() => Promise<void>>(() => Promise.reject(new Error('redis down')))
    const logger = { debug: vi.fn(), warn: vi.fn() }
    const consoleSpies = (['error', 'warn'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    )
    vi.resetModules()
    const { payloadFeatureFlags: freshPlugin } = await import('../src/index.js')
    const config = freshPlugin({ cache: { invalidate, wrap: (_key, load) => load() } })({
      collections: [],
    } as unknown as Config)
    const afterChange = flagsCollection(config).hooks!.afterChange!.at(-1) as CollectionAfterChangeHook
    const args = { req: { payload: { logger } } } as unknown as Parameters<CollectionAfterChangeHook>[0]

    for (let save = 0; save < 5; save++) {
      await afterChange(args)
    }

    expect(invalidate).toHaveBeenCalledTimes(5)
    expect(logger.warn).toHaveBeenCalledTimes(1)
    // A plain string: no error object, so the logger prints no stack
    expect(typeof logger.warn.mock.calls[0][0]).toBe('string')
    expect(logger.warn.mock.calls[0][0]).toContain('redis down')

    // A failure with another message is a new problem and is reported
    invalidate.mockRejectedValueOnce(new Error('redis timeout'))
    await afterChange(args)
    expect(logger.warn).toHaveBeenCalledTimes(2)
    for (const spy of consoleSpies) {
      expect(spy).not.toHaveBeenCalled()
    }
  })

  test('the warning carries the error, and so its stack, when the logger has debug on', async () => {
    const failure = new Error('redis down')
    const logger = { debug: vi.fn(), isLevelEnabled: (level: string) => level === 'debug', warn: vi.fn() }
    vi.resetModules()
    const { warnInvalidationFailedOnce } = await import('../src/cache.js')

    warnInvalidationFailedOnce(failure, logger)

    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(logger.warn.mock.calls[0][0]).toMatchObject({ err: failure })
  })

  test('without a logger the warning goes to console.warn as one line', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.resetModules()
    const { warnInvalidationFailedOnce } = await import('../src/cache.js')

    warnInvalidationFailedOnce(new Error('redis down'))
    warnInvalidationFailedOnce(new Error('redis down'))

    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]).toHaveLength(1)
  })
})
