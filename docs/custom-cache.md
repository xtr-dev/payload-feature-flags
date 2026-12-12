# Custom cache

The plugin's `cache` option keeps the results of the server helpers between requests. `cache: true` stores them in the Next.js data cache, as the README section [Caching](https://github.com/xtr-dev/payload-feature-flags#caching) describes. To use another store, pass a `FeatureFlagsCache` object instead:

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

const entries = new Map<string, unknown>()

const cache: FeatureFlagsCache = {
  async wrap(key, load) {
    const id = key.join('\u0000')
    if (!entries.has(id)) {
      entries.set(id, await load()) // when load() throws, nothing is stored
    }
    return entries.get(id) as Awaited<ReturnType<typeof load>>
  },
  invalidate() {
    entries.clear()
  },
}

payloadFeatureFlags({ cache })
```

This example never expires entries. A flag changed by a direct database write, or by another process or server instance, keeps its cached value until the process restarts, which is the same limit as `revalidate: false` has.

## What the plugin passes to `wrap`

| `key` | Value that `load` returns | Helper |
| --- | --- | --- |
| `[slug, 'flag', name]` | A `FeatureFlag`, or `null` for a flag that does not exist | `getFeatureFlag`, and through it `isFeatureEnabled`, `isUserInRollout` and `getUserVariant` |
| `[slug, 'all']` | An object of enabled flags, keyed by name | `getAllFeatureFlags` |
| `[slug, 'tag', tag]` | An array of flags | `getFeatureFlagsByTag` |

`slug` is the collection slug. The values hold only what the documents hold, so they survive `JSON.stringify` for a store such as Redis.

`load` can throw, and `wrap` must not store anything when it does. An error thrown by `wrap` is caught by the helper, which logs it and returns its failure value (`null`, `{}` or `[]`).

## When the plugin calls `invalidate`

The plugin calls `invalidate` from `afterChange` and `afterDelete` hooks on the collection, after your own hooks. The hooks pass `{ logger }`, where `logger` is `payload.logger`; your cache can use it or ignore the argument, as the example above does.

An error thrown by `invalidate` does not fail the flag change. The plugin logs it as a warning through `payload.logger`, once per process for each distinct error message, so fifty saves against a store that is down give one line. The warning holds the error message without the stack; the stack is added when the logger's level is `debug` or lower.

## The Next.js cache as a building block

`createNextCache({ tag?, revalidate? })` returns the cache that `cache: true` uses. It is exported from `@xtr-dev/payload-feature-flags` with `DEFAULT_CACHE_TAG` (`'payload-feature-flags'`) and the `FeatureFlagsCache`, `FeatureFlagsCacheContext`, `FeatureFlagsLogger` and `NextCacheOptions` types.
