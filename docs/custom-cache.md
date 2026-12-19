# Caching

`cache` is a plugin option. Without it the helpers read the database on every request. With it, for example `payloadFeatureFlags({ cache: true })`, they keep results between requests.

| `cache` value | Effect |
| --- | --- |
| `false` (default) | No cross-request cache. |
| `true` | Next.js `unstable_cache` with the tag `payload-feature-flags`, refreshed at least every 60 seconds. |
| `{ tag?: string, revalidate?: number \| false }` | The same, with your own tag or interval in seconds. `revalidate: false` keeps entries until the tag is cleared. |
| A `FeatureFlagsCache` object | Your own store, such as Redis. See [A custom store](#a-custom-store). |

With `cache` on, the plugin appends `afterChange` and `afterDelete` hooks to the collection, after your own, that clear the whole cache. A flag changed through Payload in the same server process shows on the next request.

Changes those hooks cannot see stay cached until `revalidate` runs out. That covers direct database writes and writes from another process or server instance, such as the Payload CLI, a seed script or a second app instance. With several instances and the default settings, turning a flag off can take up to 60 seconds to reach the other instances.

Use `revalidate: false` only when every change goes through Payload in the same process, or clear the tag yourself with `revalidateTag('payload-feature-flags', { expire: 0 })` on Next.js 16 or `revalidateTag('payload-feature-flags')` on Next.js 15.

A script that changes flags while the site is running, such as a seed or `payload run` against the live database, is one of those writes from another process. The script's process has no Next.js cache, so it clears nothing, and the running server keeps its cached flags for up to `revalidate` seconds. The script logs one line about this at debug level, which Payload's default log level hides. If the change has to show sooner, do one of these:

- Restart the server.
- Give the site a route handler that calls `revalidateTag` with the cache tag, and request that route from the script.

Only the helpers use the cache. The public endpoint, the client hooks and the dashboard always read current data. Outside a Next.js server, for example in a standalone script, `cache: true` has no effect and lookups read the database.

Next.js marks `unstable_cache` as unstable, so its behaviour can change between Next.js versions. The plugin is tested with Next.js 16.4.

## A custom store

To keep the helpers' results in another store than the Next.js data cache, pass a `FeatureFlagsCache` object as `cache`:

```typescript
interface FeatureFlagsCache {
  /** Return the cached result for `key`, or run `load`, store its result and return it. */
  wrap<T>(key: string[], load: () => Promise<T>): Promise<T>
  /** Drop every entry. Called after any flag is changed or deleted. `context.logger` is `payload.logger`. */
  invalidate(context?: { logger?: FeatureFlagsLogger }): Promise<void> | void
}
```

An in-memory cache for a single server process:

```typescript
import { type FeatureFlagsCache, payloadFeatureFlags } from '@xtr-dev/payload-feature-flags'

const TTL_MS = 60_000
const entries = new Map<string, { expires: number; value: unknown }>()
// Counts the calls of invalidate(). A load that started before the latest one may have read a
// flag as it was before the change, so wrap() returns its result but does not store it.
let generation = 0

const cache: FeatureFlagsCache = {
  async wrap(key, load) {
    const id = key.join('\u0000')
    const entry = entries.get(id)
    if (entry && entry.expires > Date.now()) {
      return entry.value as Awaited<ReturnType<typeof load>>
    }
    const started = generation
    const value = await load() // when load() throws, nothing is stored
    if (started === generation) {
      entries.set(id, { expires: Date.now() + TTL_MS, value })
    }
    return value
  },
  invalidate() {
    generation += 1
    entries.clear()
  },
}

payloadFeatureFlags({ cache })
```

A lookup can be reading the database while a flag changes. Without the `generation` check, that lookup would store the old value after `invalidate()` cleared the cache, and the old value would stay until the next change.

The plugin calls `invalidate()` from an `afterChange` hook, which runs before the change is committed. A lookup that starts between that call and the commit can still read and store the old value. The 60-second expiry bounds how long it stays. The same expiry bounds changes the hooks never see: direct database writes, and writes from another process or server instance.

### What the plugin passes to `wrap`

| `key` | Value that `load` returns | Helper |
| --- | --- | --- |
| `[slug, 'flag', name]` | A `FeatureFlag`, or `null` for a flag that does not exist | `getFeatureFlag`, and through it `isFeatureEnabled`, `isUserInRollout` and `getUserVariant` |
| `[slug, 'all']` | An object of enabled flags, keyed by name | `getAllFeatureFlags` |
| `[slug, 'tag', tag]` | An array of flags | `getFeatureFlagsByTag` |

`slug` is the collection slug. The values hold only what the documents hold, so they survive `JSON.stringify` for a store such as Redis.

`load` can throw, and `wrap` must not store anything when it does. An error thrown by `wrap` is caught by the helper, which logs it and returns its failure value (`null`, `{}` or `[]`).

### When the plugin calls `invalidate`

The plugin calls `invalidate` from `afterChange` and `afterDelete` hooks on the collection, after your own hooks. The hooks pass `{ logger }`, where `logger` is `payload.logger`. Your cache can use it or ignore the argument, as the example above does.

An error thrown by `invalidate` does not fail the flag change. The plugin logs it as a warning through `payload.logger`, once per process for each distinct error message, so fifty saves against a store that is down give one line. The warning holds the error message without the stack. The plugin adds the stack when the logger's level is `debug` or lower.

### The Next.js cache as a building block

`createNextCache({ tag?, revalidate? })` returns the cache that `cache: true` uses. It is exported from `@xtr-dev/payload-feature-flags` with `DEFAULT_CACHE_TAG` (`'payload-feature-flags'`) and the `FeatureFlagsCache`, `FeatureFlagsCacheContext`, `FeatureFlagsLogger` and `NextCacheOptions` types.
