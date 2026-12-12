/**
 * Cross-request cache for the RSC feature flag helpers.
 *
 * The helpers in `hooks/server.ts` are wrapped in React `cache()`, which only
 * dedupes calls within one request. A `FeatureFlagsCache` keeps the results
 * between requests; the plugin clears it from the flags collection's
 * `afterChange` and `afterDelete` hooks, so a changed flag is picked up on the
 * next request.
 */
export interface FeatureFlagsCache {
  /**
   * Drop everything this cache holds. Called after a flag is changed or
   * deleted. The plugin passes Payload's logger in `context`; a cache may
   * ignore the argument.
   */
  invalidate(context?: FeatureFlagsCacheContext): Promise<void> | void
  /**
   * Return the cached result for `key`, or run `load`, store and return its
   * result. `load` may throw; a thrown error must not be cached.
   */
  wrap<T>(key: string[], load: () => Promise<T>): Promise<T>
}

/** What the plugin's collection hooks pass to `FeatureFlagsCache.invalidate`. */
export type FeatureFlagsCacheContext = {
  /** Payload's logger (`payload.logger`), so messages follow the host's log level and format. */
  logger?: FeatureFlagsLogger
}

/**
 * The part of Payload's pino logger the plugin uses. `isLevelEnabled` is
 * optional so that a plain object with `debug` and `warn` also fits.
 */
export type FeatureFlagsLogger = {
  debug: (message: string) => void
  isLevelEnabled?: (level: string) => boolean
  warn: (message: { err: unknown; msg: string } | string) => void
}

export type NextCacheOptions = {
  /**
   * Seconds before a cached lookup is refreshed even without a change, or
   * `false` to keep it until the tag is revalidated. The finite default is a
   * safety net for changes the plugin cannot clear right away, such as a
   * write from another server instance or a direct database edit.
   * @default 60
   */
  revalidate?: false | number
  /**
   * Cache tag for every flag lookup; `revalidateTag(tag)` clears them.
   * @default 'payload-feature-flags'
   */
  tag?: string
}

export const DEFAULT_CACHE_TAG = 'payload-feature-flags'

/** Default `revalidate` for `createNextCache`, in seconds. */
export const DEFAULT_CACHE_REVALIDATE = 60

/**
 * The incremental cache a Next.js server registers on `globalThis`. It is what
 * `unstable_cache` falls back to outside a request, so clearing a tag on it
 * also works outside a request (Payload jobs, `onInit`, local API scripts run
 * inside the Next.js process).
 */
type GlobalIncrementalCache = {
  revalidateTag?: (tags: string | string[]) => Promise<void> | void
}

type NextCacheModule = typeof import('next/cache.js')

// Imported lazily so the plugin keeps working where Next.js is not installed
// (for example in a standalone Payload script); lookups then go uncached. The
// .js suffix matches how @payloadcms/next imports next/* modules: next has no
// exports map, so NodeNext resolution needs the file name.
let nextCacheModule: Promise<NextCacheModule | null> | undefined
function loadNextCache(): Promise<NextCacheModule | null> {
  if (!nextCacheModule) {
    nextCacheModule = import('next/cache.js').catch(() => null)
  }
  return nextCacheModule
}

/**
 * Profile passed to `revalidateTag` so cached flags expire right away, which is
 * what the one-argument form did. Next.js 16 deprecates the one-argument form;
 * its documented replacement `'max'` is stale-while-revalidate, which would
 * serve the old flag value to the first request after a change, and
 * `updateTag` only works inside Server Actions, not in Payload hooks.
 */
const REVALIDATE_TAG_PROFILE = { expire: 0 } as const

/**
 * Calls `revalidateTag(tag, { expire: 0 })`. Next.js 15 declares a single
 * parameter and ignores the second argument at runtime, so the same call
 * works on Next.js 15 and 16; the cast lets it type-check against either.
 */
function revalidateTagNow(next: NextCacheModule, tag: string): void {
  const revalidateTag = next.revalidateTag as (tag: string, profile?: { expire?: number }) => void
  revalidateTag(tag, REVALIDATE_TAG_PROFILE)
}

type WorkAsyncStorage = { getStore?: () => { incrementalCache?: unknown } | undefined }

// Every Next.js version Payload 3 supports (15.0 to 16.4) keeps the
// per-request store that `revalidateTag` reads in this internal module. The
// import is optional: if a later Next.js moves the file, the error text
// decides instead. The specifier is a literal so that a bundler resolves it to
// the same module instance Next.js itself uses.
let workAsyncStorage: Promise<null | WorkAsyncStorage> | undefined
function loadWorkAsyncStorage(): Promise<null | WorkAsyncStorage> {
  if (!workAsyncStorage) {
    workAsyncStorage = import('next/dist/server/app-render/work-async-storage.external.js').then(
      (module) => (module.workAsyncStorage as undefined | WorkAsyncStorage) ?? null,
      () => null,
    )
  }
  return workAsyncStorage
}

/**
 * Reports whether `error`, thrown by next's `revalidateTag`, means that the
 * call ran outside a Next.js request: in a seed script, `payload run`, a
 * migration, a job worker, `onInit` or a test.
 *
 * Two signs are accepted. The first repeats the condition `revalidateTag`
 * itself tests, a request store with an incremental cache, so it does not
 * depend on the wording of the error. The second is the text of the invariant
 * ("static generation store missing"), which is the same in Next.js 14.2, 15.0,
 * 15.5, 16.0 and 16.4 and covers versions where the store module has moved.
 *
 * Errors with a string `digest` are Next.js control flow (DynamicServerError
 * and the like) and are never taken for a missing request.
 */
async function isMissingRequestContextError(error: unknown): Promise<boolean> {
  if (!(error instanceof Error) || typeof (error as { digest?: unknown }).digest === 'string') {
    return false
  }
  if (error.message.includes('static generation store missing')) {
    return true
  }
  const storage = await loadWorkAsyncStorage()
  if (typeof storage?.getStore !== 'function') {
    return false
  }
  const store = storage.getStore()
  return !store || !store.incrementalCache
}

/** Tags for which the "nothing to clear" debug line was already written in this process. */
const reportedUnclearedTags = new Set<string>()

/**
 * Messages of invalidation failures already reported in this process. Capped
 * so that messages which differ on every call (an id, a timestamp) cannot grow
 * the set without limit; past the cap every failure is reported.
 */
const reportedFailureMessages = new Set<string>()
const MAX_REPORTED_FAILURE_MESSAGES = 100

/**
 * Logs a failed cache invalidation as one warning per process for each
 * distinct error message, so a seed that saves fifty flags against a store
 * that is down prints one line. The stack is attached only when the logger
 * has the debug level on. Without a logger the line goes to `console.warn`.
 */
export function warnInvalidationFailedOnce(error: unknown, logger?: FeatureFlagsLogger): void {
  const reason = error instanceof Error ? error.message : String(error)
  if (reportedFailureMessages.has(reason)) {
    return
  }
  if (reportedFailureMessages.size < MAX_REPORTED_FAILURE_MESSAGES) {
    reportedFailureMessages.add(reason)
  }
  const msg =
    `[payload-feature-flags] Could not clear the feature flags cache: ${reason}. ` +
    `The flag change is saved; cached flags keep their old value until the cache expires them. ` +
    `Later failures with the same message are not logged again in this process.`
  if (!logger) {
    console.warn(msg)
  } else if (logger.isLevelEnabled?.('debug')) {
    logger.warn({ err: error, msg })
  } else {
    logger.warn(msg)
  }
}

/**
 * A `FeatureFlagsCache` backed by Next.js `unstable_cache`, tagged so the
 * plugin can clear it with `revalidateTag`. Outside a Next.js server (no
 * incremental cache available) lookups fall back to reading the database.
 */
export function createNextCache(options: NextCacheOptions = {}): FeatureFlagsCache {
  const tag = options.tag ?? DEFAULT_CACHE_TAG
  const revalidate = options.revalidate ?? DEFAULT_CACHE_REVALIDATE

  return {
    async invalidate(context) {
      const next = await loadNextCache()
      if (!next) {
        return
      }
      try {
        revalidateTagNow(next, tag)
        return
      } catch (error) {
        if (!(await isMissingRequestContextError(error))) {
          throw error
        }
      }
      // No request: a Payload job or a local API call inside the Next.js
      // server process still shares that server's incremental cache, which is
      // the cache unstable_cache uses there, so the tag is cleared on it.
      const incrementalCache = (globalThis as { __incrementalCache?: GlobalIncrementalCache })
        .__incrementalCache
      if (typeof incrementalCache?.revalidateTag === 'function') {
        await incrementalCache.revalidateTag(tag)
        return
      }
      // No request and no incremental cache: a process that is not a Next.js
      // server (a seed script, `payload run`, a migration, a test), or a
      // Next.js server that has not served its first request (onInit). The
      // process has no cache in memory to clear, and a host can do nothing
      // about it at that point, so this is not a warning. One debug line per
      // tag records that entries a Next.js server holds, in another process
      // or on disk from an earlier run, were not cleared.
      if (context?.logger && !reportedUnclearedTags.has(tag)) {
        reportedUnclearedTags.add(tag)
        context.logger.debug(
          `[payload-feature-flags] A flag changed outside a Next.js request, so the cache tag "${tag}" ` +
            `was not cleared. A Next.js server keeps flags it has already cached until the ` +
            `revalidate interval runs out. Logged once per process.`,
        )
      }
    },
    async wrap<T>(key: string[], load: () => Promise<T>): Promise<T> {
      const next = await loadNextCache()
      if (!next) {
        return load()
      }

      // Remember an error thrown by `load` itself, so it is rethrown as is and
      // not mistaken for `unstable_cache` failing outside a Next.js server.
      let loadFailure: { error: unknown } | undefined
      const guardedLoad = async () => {
        try {
          return await load()
        } catch (error) {
          loadFailure = { error }
          throw error
        }
      }

      try {
        return await next.unstable_cache(guardedLoad, [tag, ...key], { revalidate, tags: [tag] })()
      } catch (error) {
        if (loadFailure) {
          throw loadFailure.error
        }
        return load()
      }
    },
  }
}

/** Resolves the plugin's `cache` option to a cache, or `undefined` for none. */
export function resolveCacheOption(
  option: boolean | FeatureFlagsCache | NextCacheOptions | undefined,
): FeatureFlagsCache | undefined {
  if (!option) {
    return undefined
  }
  if (option === true) {
    return createNextCache()
  }
  if (typeof (option as FeatureFlagsCache).wrap === 'function') {
    return option as FeatureFlagsCache
  }
  return createNextCache(option as NextCacheOptions)
}
