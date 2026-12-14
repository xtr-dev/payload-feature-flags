# Reading flags on the server

```tsx
import { getUserVariant, isFeatureEnabled, isUserInRollout } from '@xtr-dev/payload-feature-flags/rsc'

// Is the flag switched on? Ignores the rollout percentage.
const enabled = await isFeatureEnabled('new-checkout', payload)
// Is it switched on, and is this user inside the rollout percentage?
const inRollout = await isUserInRollout('new-checkout', userId, payload)
// Which variant does this user get? Here 'two-step' or 'one-page'. Ignores the
// rollout percentage, and is null for a flag without variants.
const variant = await getUserVariant('new-checkout', userId, payload)
```

The first argument is the flag's name, and a flag that does not exist reads as off. `payload` is your Payload instance. `userId` is any string that stays the same for one user, such as a user ID or a cookie value. The functions of the `/rsc` server entry point, called helpers on these pages, work wherever you have a Payload instance, not only in React Server Components.

The helpers are exported from `@xtr-dev/payload-feature-flags/rsc` and take the Payload instance as their last argument. They work in server components, route handlers, server actions, Payload hooks and scripts. They find the collection through the plugin's config, so a slug changed with [`collectionOverrides.slug`](reference.md#plugin-options) needs no extra argument.

| Function | Returns |
| --- | --- |
| `isFeatureEnabled(name, payload)` | `Promise<boolean>`: the flag's `enabled` value |
| `isUserInRollout(name, userId, payload)` | `Promise<boolean>`: whether the flag is enabled and `userId` is inside its rollout |
| `getUserVariant(name, userId, payload)` | `Promise<string \| null>`: the variant name for `userId`, `null` when the flag has no variants |
| `getFeatureFlag(name, payload)` | `Promise<FeatureFlag \| null>`: the whole flag, enabled or not |
| `getAllFeatureFlags(payload)` | `Promise<Record<string, FeatureFlag>>`: the enabled flags, keyed by name |
| `getFeatureFlagsByTag(tag, payload)` | `Promise<FeatureFlag[]>`: the flags with that tag, enabled or not |

None of them throws. For a disabled or missing flag and for a failed lookup they return `false`, `null`, `{}` or `[]`, as listed under [Results for missing flags and failures](evaluation.md#results-for-missing-flags-and-failures). `getAllFeatureFlags` leaves disabled flags out and `getFeatureFlagsByTag` includes them.

The [`FeatureFlag`](reference.md#types) type holds the flag's fields. To read a variant's `metadata`, find the variant by name in the flag:

```typescript
const variant = await getUserVariant('new-checkout', userId, payload)
const flag = await getFeatureFlag('new-checkout', payload)
const metadata = flag?.variants?.find((v) => v.name === variant)?.metadata
```

Every helper that takes a flag name looks the flag up through `getFeatureFlag`, which the plugin wraps in React `cache()`. While React renders server components, all helper calls for one flag name in one request share one database read, so the two calls above cost one read. Elsewhere (route handlers, scripts) every call reads the database, unless you turn on [caching](custom-cache.md). The lookup uses the unique index on `name`.

## Static rendering

The helpers read the database and call none of the Next.js APIs that make a route dynamic. `next build` prerenders a page that only calls `getPayload` and a helper. The build reads the flag from the database, and Next.js then serves the page as static HTML:

- Without the `cache` option, the page keeps the value the flag had at build time until the next build.
- With `cache: true`, Next.js regenerates the page when a flag changes through Payload in the same server instance, and at least every `revalidate` seconds (60 by default). See [Caching](custom-cache.md).

For a current value on every request, add `export const dynamic = 'force-dynamic'` to the page. A page that reads `headers()` or `cookies()`, as the [rollout example](rollouts-and-variants.md) does to find the user, is already dynamic.
