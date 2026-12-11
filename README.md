# @xtr-dev/payload-feature-flags

Feature flags for Payload CMS v3, stored in a collection in your own database and edited in the admin panel. It is for Payload apps that want on/off switches, percentage rollouts and weighted variants without an external flag service.

A flag has an on/off state, an optional rollout percentage and optional variants. The plugin assigns users to rollouts and variants. It does not record which user saw which variant, so it has no analytics or experiment results, and it has no targeting rules other than the percentage, no scheduling and no per-environment values.

```tsx
import { isFeatureEnabled, isUserInRollout } from '@xtr-dev/payload-feature-flags/rsc'

// Is the flag switched on? Ignores the rollout percentage.
const showBanner = await isFeatureEnabled('new-banner', payload)
// Is it switched on, and is this user inside the rollout percentage?
const showCheckout = await isUserInRollout('new-checkout', userId, payload)
```

`payload` is your Payload instance and `userId` is any stable string. [Rollouts and variants](#rollouts-and-variants) shows where both come from.

**v0.x:** minor versions may contain breaking changes until 1.0. See [Upgrading](#upgrading).

## Contents

- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Rollouts and variants](#rollouts-and-variants)
- [How a flag is evaluated](#how-a-flag-is-evaluated)
- [Access control](#access-control)
- [Reading flags on the server](#reading-flags-on-the-server)
- [Reading flags in client components](#reading-flags-in-client-components)
- [Public endpoint](#public-endpoint)
- [Evaluating flags you fetched yourself](#evaluating-flags-you-fetched-yourself)
- [Caching](#caching)
- [Admin dashboard](#admin-dashboard)
- [Reference](#reference)
- [Limits and caveats](#limits-and-caveats)
- [Troubleshooting](#troubleshooting)
- [Upgrading](#upgrading)
- [Development](#development)

## Requirements

| | |
| --- | --- |
| Peer dependencies | `payload` and `@payloadcms/ui` ^3.56.0, `react` ^19.1.0 |
| Node.js | ^18.20.2 or >=20.9.0 |
| Next.js | The version your Payload release requires. Tested with Next.js 16.4 and Payload 3.94. |
| Database | Any Payload database adapter. The plugin adds one collection with standard field types. The test suite runs on SQLite. Postgres and MongoDB are untested here and expected to work. |
| Environment variables | None |

The plugin does not depend on Next.js directly. The admin dashboard needs it because Payload's admin panel does, and `cache: true` uses the Next.js data cache.

## Quick start

1. Install the package.

   ```bash
   pnpm add @xtr-dev/payload-feature-flags
   ```

2. Add the plugin to your Payload config.

   ```typescript
   import { buildConfig } from 'payload'
   import { payloadFeatureFlags } from '@xtr-dev/payload-feature-flags'

   export default buildConfig({
     // ...
     plugins: [payloadFeatureFlags()],
   })
   ```

3. Regenerate the admin import map, because the plugin adds an admin view. If you use generated types, regenerate those too.

   ```bash
   pnpm payload generate:importmap
   pnpm payload generate:types
   ```

4. Update the database schema. The plugin adds the `feature-flags` collection (tables `feature_flags`, `feature_flags_variants` and `feature_flags_tags` on SQL databases). On Postgres or SQLite with migrations, create and run one:

   ```bash
   pnpm payload migrate:create add-feature-flags
   pnpm payload migrate
   ```

   In development these adapters push the schema when the app starts, and MongoDB needs no migration.

5. Start your app, log in to the admin panel and open **Feature Flags** in the **Configuration** group. Create a flag with the name `new-product-page`, tick **Enabled** and save.

6. Read the flag in a server component.

   ```tsx
   import config from '@payload-config'
   import { getPayload } from 'payload'
   import { isFeatureEnabled } from '@xtr-dev/payload-feature-flags/rsc'

   // Render on every request. Without this line Next.js prerenders the page
   // at build time and keeps showing the value the flag had then.
   export const dynamic = 'force-dynamic'

   export default async function Page() {
     const payload = await getPayload({ config })
     const enabled = await isFeatureEnabled('new-product-page', payload)

     return <p>new-product-page is {enabled ? 'on' : 'off'}</p>
   }
   ```

   The page shows `new-product-page is on`. Untick **Enabled**, save and reload, and it shows `off`. A flag that does not exist also reads as `off`.

Before you build on this, check three things:

- **Who can read and change flags.** Users of the admin auth collection (`admin.user`, `users` by default) can create, change and delete flags. Any logged-in user of any auth collection, customers included, can read whole flags over the API, with percentages, weights and metadata. To restrict reading as well:

  ```typescript
  payloadFeatureFlags({
    collectionOverrides: {
      access: { read: ({ req: { user } }) => user?.collection === 'users' },
    },
  })
  ```

  See [Access control](#access-control). The client hooks do not work for logged-out visitors until you open `read` or turn on the [public endpoint](#public-endpoint).
- **`isFeatureEnabled` ignores the rollout percentage.** It returns `true` for an enabled flag at 10% and at 0%. Use `isUserInRollout` for a flag with a percentage.
- **Static pages.** The helpers do not make a route dynamic. See [Static rendering](#static-rendering).

## Rollouts and variants

This example gives 20% of users a new checkout and splits those users over two layouts.

1. In the admin panel, create a flag named `new-checkout` and tick **Enabled**. **Rollout Percentage** and **Variants** appear once it is ticked.
2. Set **Rollout Percentage** to `20`.
3. Under **Variants**, add `control` with weight `50` and `one-page` with weight `50`, and save. Weights are percentages and may total at most 100.
4. Evaluate the flag for the current user:

   ```tsx
   import config from '@payload-config'
   import { cookies, headers } from 'next/headers'
   import { getPayload } from 'payload'
   import { getUserVariant, isUserInRollout } from '@xtr-dev/payload-feature-flags/rsc'

   export default async function CheckoutPage() {
     const payload = await getPayload({ config })

     // A logged-in Payload user, or else the ID from the visitor cookie below.
     const { user } = await payload.auth({ headers: await headers() })
     const visitorId = (await cookies()).get('visitor-id')?.value
     const userId = user ? `${user.collection}:${user.id}` : visitorId

     // isFeatureEnabled would be true for everyone here: it ignores the 20%.
     if (!userId || !(await isUserInRollout('new-checkout', userId, payload))) return <Checkout />

     const variant = await getUserVariant('new-checkout', userId, payload)
     return variant === 'one-page' ? <OnePageCheckout /> : <NewCheckout />
   }
   ```

5. The plugin does not create IDs for anonymous visitors. Set a cookie yourself, for example in `proxy.ts` (`middleware.ts` and `export function middleware` before Next.js 16):

   ```typescript
   import { type NextRequest, NextResponse } from 'next/server'

   export function proxy(request: NextRequest) {
     if (request.cookies.has('visitor-id')) return NextResponse.next()

     const visitorId = crypto.randomUUID()
     request.cookies.set('visitor-id', visitorId) // lets the page read it on this first request
     const response = NextResponse.next({ request })
     response.cookies.set('visitor-id', visitorId, { httpOnly: true, maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' })
     return response
   }
   ```

The same ID always gets the same answer for a flag. Raising the percentage keeps the users who were already in. `getUserVariant` does not look at the percentage, which is why the example checks `isUserInRollout` first.

## How a flag is evaluated

A flag has three independent parts:

- **`enabled`** is the switch. When it is off, every helper and hook treats the flag as off for everyone.
- **Rollout** (`rolloutPercentage`, 0 to 100) is the share of users who get an enabled flag. An empty value means everyone and 0 means nobody.
- **Variants** are named alternatives with a weight each, for showing different users different versions.

Each helper looks at a different combination of them, so pick the one that matches your question:

| Question | Call | Looks at |
| --- | --- | --- |
| Is the flag switched on? | `isFeatureEnabled(name, payload)`, `useFeatureFlag(name).isEnabled` | `enabled` only |
| Should this user get it? | `isUserInRollout(name, userId, payload)`, `useRolloutCheck(name, userId).isInRollout` | `enabled` and rollout |
| Which version does this user get? | `getUserVariant(name, userId, payload)`, `useVariantSelection(name, userId).variant` | `enabled` and variants |

The public endpoint's fields follow the same rows: `enabled`, `inRollout` and `variant`.

### Results for missing flags and failures

| Situation | `isFeatureEnabled` | `isUserInRollout` | `getUserVariant` |
| --- | --- | --- | --- |
| Flag is disabled | `false` | `false` | `null` |
| No flag with that name | `false` | `false` | `null` |
| The database lookup fails | `false` | `false` | `null` |
| Enabled, rollout empty or 100 | `true` | `true` | a variant, or `null` when the flag has none |
| Enabled, rollout 10 | `true` | `true` for about 10% of user IDs | a variant, or `null` when the flag has none |
| Enabled, rollout 0 | `true` | `false` | a variant, or `null` when the flag has none |

The server helpers never throw. A failed lookup is logged with `console.error` and then reads the same as a flag that is off, so a database outage turns every flag off. The helpers take no default value, and `getFeatureFlag` returns `null` both for a missing flag and for a failed lookup, so the two cannot be told apart. For a flag that guards existing behaviour, name it so that off is the safe state (`disable-legacy-export`, not `legacy-export`).

### The user ID

`userId` is any stable string: the same ID always gets the same result. The plugin only hashes it and does not look it up. Use a Payload user ID (prefixed with the collection slug when you have more than one auth collection, because their IDs overlap), a session ID, or an ID from a cookie.

An empty string is hashed like any other ID by the helpers and hooks, so all callers passing `''` share one result. The public endpoint treats an empty `userId` as not sent.

## Access control

The plugin's default access rules for the collection are:

| Operation | Who is allowed |
| --- | --- |
| `create`, `update`, `delete` | A logged-in user of the admin auth collection: the collection named in Payload's `admin.user`, which is `users` unless you changed it. |
| `read` | Any logged-in user of any auth collection. This is Payload's own default. |

Logged-out visitors cannot read flags over the REST or GraphQL API. The [client hooks](#reading-flags-in-client-components) read the REST API by default, so for a logged-out visitor they return an error and every flag reads as off. Every user of the admin auth collection can change flags, whatever role fields you gave that collection. Users of other auth collections, such as customers or members, can read whole flags but get `403 Forbidden` on writes.

Set your own rules through `collectionOverrides.access`. Operations you leave out keep the defaults above.

```typescript
payloadFeatureFlags({
  collectionOverrides: {
    access: {
      // Keep whole flags (percentages, weights, metadata) away from customers.
      read: ({ req: { user } }) => user?.collection === 'users',
      // Narrow changes further, here with a `role` field of your own on `users`.
      update: ({ req: { user } }) => user?.collection === 'users' && user.role === 'admin',
    },
  },
})
```

To let logged-out visitors use the client hooks, choose one of:

- Turn on the [public endpoint](#public-endpoint) and call the hooks with `source: 'public'`. Visitors can then learn only the on/off state, rollout result and variant of flags they can name.
- Set `read: () => true`. Visitors can then list every flag with its description, rollout percentage, variant weights, tags and metadata.

The server helpers use Payload's Local API with its default `overrideAccess`, so they read flags regardless of these rules.

Flags evaluated in the browser are not an authorisation mechanism. The user ID comes from the client, so a visitor can pass any ID and get the matching variant. Enforce anything that must be enforced on the server.

## Reading flags on the server

The helpers are exported from `@xtr-dev/payload-feature-flags/rsc` and take the Payload instance as their last argument. They work wherever you have that instance (server components, route handlers, server actions, Payload hooks and scripts) and find the collection through the plugin's config, so a custom slug needs no extra argument. [Rollouts and variants](#rollouts-and-variants) has a full page component. None of them throws. See [Results for missing flags and failures](#results-for-missing-flags-and-failures).

| Function | Returns |
| --- | --- |
| `isFeatureEnabled(name, payload)` | `Promise<boolean>`: the flag's `enabled` value, `false` when the flag is missing or the lookup fails |
| `isUserInRollout(name, userId, payload)` | `Promise<boolean>`: whether the flag is enabled and `userId` is inside its rollout |
| `getUserVariant(name, userId, payload)` | `Promise<string \| null>`: the variant name for `userId`, `null` when the flag is disabled, missing or has no variants |
| `getFeatureFlag(name, payload)` | `Promise<FeatureFlag \| null>`: the flag, enabled or not, `null` when it is missing or the lookup fails |
| `getAllFeatureFlags(payload)` | `Promise<Record<string, FeatureFlag>>`: the enabled flags only, keyed by name, at most 1000. `{}` when the lookup fails |
| `getFeatureFlagsByTag(tag, payload)` | `Promise<FeatureFlag[]>`: flags with that tag, enabled or not, at most 1000. `[]` when the lookup fails |

[`FeatureFlag`](#types) is printed under Types. To read a variant's `metadata`, find the variant by name in the flag:

```typescript
const variant = await getUserVariant('new-checkout', userId, payload)
const flag = await getFeatureFlag('new-checkout', payload)
const metadata = flag?.variants?.find((v) => v.name === variant)?.metadata
```

The helpers are wrapped in React `cache()`. While React renders server components, repeated calls with the same arguments in one request read the database once, so the two calls above cost one read. Elsewhere (route handlers, scripts) every call reads the database, unless you turn on [caching](#caching).

### Static rendering

The helpers read the database and call none of the Next.js APIs that make a route dynamic. A page that only calls `getPayload` and a helper is prerendered by `next build`, which reads the flag from the database during the build, and is served as static HTML:

- Without the `cache` option, the page keeps the value the flag had at build time until the next build.
- With `cache: true`, Next.js regenerates the page when a flag changes through Payload in that process, and at least every `revalidate` seconds (60 by default).

For a current value on every request, add `export const dynamic = 'force-dynamic'` to the page. A page that reads `headers()` or `cookies()`, as the [rollout example](#rollouts-and-variants) does to find the user, is already dynamic.

## Reading flags in client components

With the default access rules these hooks only work for logged-in users. Read [Access control](#access-control) first.

```tsx
'use client'
import { useFeatureFlag, useVariantSelection } from '@xtr-dev/payload-feature-flags/client'

export function Banner({ userId }: { userId: string }) {
  const { isEnabled, loading } = useFeatureFlag('new-banner')
  const { variant } = useVariantSelection('banner-copy-test', userId)

  if (loading || !isEnabled) return null
  return <p>{variant === 'short' ? 'Hi!' : 'Welcome back, good to see you!'}</p>
}
```

Each hook call sends its own request when the component mounts, so the example above sends two. The hooks do not share results or poll. Nothing is fetched during server rendering: the first render always has `loading: true` and the flag off. To avoid that flash, evaluate the flag in a server component and pass the result down as a prop.

Every hook returns `loading` and `error` (a message string or `null`) next to the fields below, and takes [`options`](#hook-options) as its last argument. "Default" and "public" are the two values of the `source` option.

| Hook | Returns | Flag not found, default source | With `source: 'public'` | Sends a new request when |
| --- | --- | --- | --- | --- |
| `useFeatureFlag(name)` | `isEnabled`, `flag`. Looks at `enabled` only. | `isEnabled: false`, `flag: { name }`, no error | `flag` has `name` and `enabled` only | `name` changes |
| `useRolloutCheck(name, userId)` | `isInRollout`, `flag` | `isInRollout: false`, `flag: null`, `error: "Feature flag '<name>' not found"` | Computed on the server. `flag` has `name` and `enabled` only | `name` changes. `userId`: see below |
| `useVariantSelection(name, userId)` | `variant` (a name or `null`), `flag` | `variant: null`, `flag: null`, the same error | As `useRolloutCheck` | As `useRolloutCheck` |
| `useSpecificFeatureFlag(name)` | `flag`, `refetch`. `useFeatureFlag` without `isEnabled`, for reading the flag's other fields. | `flag: null`, the same error | `flag` has `name` and `enabled` only | `name` changes, or `refetch()` |
| `useFeatureFlags(initialFlags)` | `flags`, `refetch`. Several flags in one request, at most 1000 (100 with the public source), disabled ones included. | The object you passed for that name | `name` and `enabled` per flag. No rollout or variant, because the hook takes no `userId` | The list of names changes, or `refetch()` |
| `withFeatureFlag(name, Fallback?, options?)(Component)` | A component that renders `Component` when `useFeatureFlag(name).isEnabled` is true, `Fallback` (or nothing) when it is false, and nothing while loading. It ignores the rollout percentage. | Renders `Fallback` | Supported | Never. `name` is fixed when the component is created |

- With the public source a flag that does not exist reads as disabled, without an error, in every hook.
- A new `userId` is evaluated in the browser with the default source and sends a new request with the public source. A change to any option also sends a new request.
- When the request fails, `error` holds the message, the single-flag hooks return `flag: null`, and `useFeatureFlag` and `useFeatureFlags` return the objects they would return for a flag that was not found.
- `useFeatureFlags` takes an array of objects with at least a `name`, such as `[{ name: 'a' }, { name: 'b', enabled: true }]`, and returns `flags` in the same order. The other fields you pass are the fallback values for a flag that was not found. Passing a new array with the same names sends no request, and an empty array sends none at all.

### Hook options

| Option | Default | Description |
| --- | --- | --- |
| `source` | `'collection'` | `'collection'` reads Payload's REST API for the collection. The visitor needs `read` access, `flag` holds the whole flag, and rollout and variant are computed in the browser. `'public'` reads the [public endpoint](#public-endpoint). |
| `collectionSlug` | `'feature-flags'` | The collection slug. The hooks cannot see the plugin config, so pass this on every call when you changed the slug with `collectionOverrides.slug`. |
| `apiPath` | `'/api'` | Payload's API route. |
| `serverURL` | the page's origin | Origin of the Payload server. |

The hooks call `fetch` without options, so the browser sends the session cookie only to the page's own origin, and they send no `Authorization` header. With a `serverURL` on another origin the requests are anonymous: use `source: 'public'` or open `read`, and add the page's origin to Payload's `cors` setting. Without it the response carries no `Access-Control-Allow-Origin` header and the browser blocks it. This applies to the public endpoint as well.

## Public endpoint

The public endpoint lets the client hooks work for logged-out visitors while the collection's `read` access stays closed. Turn it on and call the hooks with `source: 'public'`:

```typescript
payloadFeatureFlags({ publicEndpoint: true })
```

```typescript
const { isEnabled } = useFeatureFlag('new-homepage', { source: 'public' })
const { variant } = useVariantSelection('checkout-test', userId, { source: 'public' })
```

```
GET /api/feature-flags/evaluate?names=new-homepage,checkout-test&userId=u1

{
  "flags": {
    "new-homepage": { "name": "new-homepage", "enabled": true, "variant": null, "inRollout": true },
    "checkout-test": { "name": "checkout-test", "enabled": false, "variant": null, "inRollout": false }
  }
}
```

- `names` holds the flag names separated by commas. A name that contains a comma goes in a `name` parameter of its own instead (`?name=a,b&name=c`), which is not split. The hooks pick the form that fits. One request takes at most 100 names. Without any name, or with more than 100, the response is `400` with `{ error }`. A failed database read gives `500` with `{ error }` and a fixed message.
- `variant` and `inRollout` are only included when `userId` is sent.
- Every requested name is answered. A name with no flag gets `enabled: false`, the same as a disabled flag, and the endpoint never lists flags.
- The path uses the collection slug: `/api/<slug>/evaluate`.
- The response types are exported as `PublicFeatureFlagsResponse` and `PublicFeatureFlag`.

The endpoint requires no authentication and skips the collection's access rules. Anyone can ask whether a flag they can name is enabled, which also confirms that an enabled flag exists, and anyone can ask for the rollout result and variant of any `userId`. Don't put secrets in flag names. Descriptions, percentages, weights, tags and metadata are never returned.

The plugin applies no rate limit and sets no HTTP caching headers on this endpoint, and the endpoint reads the database on every request. It does not use the `cache` option.

The endpoint is left out, without a warning, when `publicEndpoint` is off, when `disabled` is `true` and when `collectionOverrides.endpoints` is `false`. Hooks called with `source: 'public'` then get an error (`Forbidden` for a logged-out visitor, `Not Found` for a logged-in user) and every flag reads as off.

## Evaluating flags you fetched yourself

`isUserInRolloutBucket` and `selectVariantForUser` are the functions the plugin uses internally. They are exported from `@xtr-dev/payload-feature-flags` and from `/client` for flags you fetched some other way, for example from the REST API:

```typescript
import { isUserInRolloutBucket, selectVariantForUser } from '@xtr-dev/payload-feature-flags'

const { docs } = await fetch('/api/feature-flags?where[name][equals]=new-feature').then((r) => r.json())
const flag = docs[0]

const inRollout = flag?.enabled && isUserInRolloutBucket(flag.name, userId, flag.rolloutPercentage)
const variant = flag?.enabled ? selectVariantForUser(flag.name, userId, flag.variants) : null
```

`isUserInRolloutBucket(flagName, userId, rolloutPercentage)` returns `true` when `rolloutPercentage` is `null`, `undefined`, not a number, or 100 or more, and `false` when it is 0 or less. `selectVariantForUser(flagName, userId, variants)` returns the variant name, or `null` when `variants` is empty or not an array. Neither function looks at `enabled`, and neither throws.

### Bucketing

A bucket is a number from 0 to 99 that the plugin derives from the flag name and the user ID with a fixed hash (FNV-1a followed by the MurmurHash3 finalizer). The server helpers, the public endpoint and the client hooks share this code, so they give the same answer for the same flag and user.

- A user is inside the rollout when their rollout bucket is below `rolloutPercentage`. Raising the percentage from 10 to 20 keeps the first 10% in and adds more users. Lowering it removes users.
- The variant bucket uses a different hash key from the rollout bucket, and each flag has its own buckets. Being in one flag's rollout says nothing about another flag, or about the variant.
- Variants are picked by walking the list in order and adding up weights, which are percentages. With `a: 50, b: 50`, buckets 0 to 49 get `a` and 50 to 99 get `b`. Changing weights or reordering variants moves the boundaries, so some users change variant.
- Saving a flag whose weights total more than 100, or with a negative weight, fails with a validation error. When they total less than 100, users in the remaining buckets get the first variant.
- Buckets are whole numbers, so a fraction rounds up: a percentage of 12.5 covers buckets 0 to 12, which is 13%.
- Renaming a flag gives every user a new bucket.

## Caching

Without the `cache` option the server helpers read the database on every request. With it they keep results between requests:

```typescript
payloadFeatureFlags({
  cache: true,
})
```

| `cache` value | Effect |
| --- | --- |
| `false` (default) | No cross-request cache. |
| `true` | Next.js `unstable_cache` with the tag `payload-feature-flags`, refreshed at least every 60 seconds. |
| `{ tag?: string, revalidate?: number \| false }` | The same, with your own tag or interval in seconds. `revalidate: false` keeps entries until the tag is cleared. |
| A `FeatureFlagsCache` object | Your own store. |

The plugin appends `afterChange` and `afterDelete` hooks to the collection, after your own, that clear the whole cache. A flag changed through Payload in the same server process shows on the next request.

Changes those hooks cannot see stay cached until `revalidate` runs out. That covers direct database writes and writes from another process or server instance, such as the Payload CLI, a seed script or a second app instance. With several instances and the default settings, turning a flag off can take up to 60 seconds to reach the other instances. Use `revalidate: false` only when every change goes through Payload in the same process, or clear the tag yourself with `revalidateTag('payload-feature-flags', { expire: 0 })` on Next.js 16 or `revalidateTag('payload-feature-flags')` on Next.js 15.

The cache is also cleared when a flag changes outside a request, for example from a Payload job. The exception is a change made before Next.js has served its first request, such as in `onInit`. The plugin then logs a warning and the cached values stay until `revalidate` runs out.

Only the server helpers use the cache. The public endpoint, the client hooks and the dashboard always read current data. Outside a Next.js server, for example in a standalone script, `cache: true` has no effect and lookups read the database.

### Custom cache

Pass a `FeatureFlagsCache` object to use another store:

```typescript
interface FeatureFlagsCache {
  /** Return the cached result for `key`, or run `load`, store its result and return it. */
  wrap<T>(key: string[], load: () => Promise<T>): Promise<T>
  /** Drop every entry. Called after any flag is changed or deleted. */
  invalidate(): Promise<void> | void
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

`key` is `[slug, 'flag', name]`, `[slug, 'all']` or `[slug, 'tag', tag]`. The values are a `FeatureFlag`, `null` for a flag that does not exist, an object of flags or an array of flags. They hold only what the documents hold, so they survive `JSON.stringify` for a store such as Redis. An error thrown by `wrap` is caught by the helper, which then returns its failure value. This example never expires entries, so it has the same limits as `revalidate: false`.

`createNextCache({ tag?, revalidate? })` returns the cache that `cache: true` uses. It is exported from `@xtr-dev/payload-feature-flags` with `DEFAULT_CACHE_TAG` and the `FeatureFlagsCache` and `NextCacheOptions` types.

## Admin dashboard

The plugin's dashboard shows the flags in one table with search (name, description, tags), sorting, and inline editing of `enabled` and `rolloutPercentage`. Each name links to Payload's edit form for that flag. It is available in two places:

- At `/admin/feature-flags-overview`, next to Payload's standard list view. The admin navigation has no link to this page, so open the URL directly or link to it yourself. The path follows Payload's `routes.admin` setting and does not change with the collection slug.
- As the collection's list view, replacing the standard one, when you set `enableCustomListView: true`. The table has no button for creating a flag. Create flags at `/admin/collections/feature-flags/create`.

It needs a logged-in user with `read` access to the collection, and editing needs `update` access. It loads at most 1000 flags, in name order. The totals under the table count the loaded flags: "Rolling out" counts enabled flags with a rollout below 100, and "A/B tests" counts flags with at least one variant.

## Reference

### Plugin options

All options are optional.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `defaultValue` | `boolean` | `false` | Initial value of `enabled` for a new flag. |
| `enableRollouts` | `boolean` | `true` | Add the `rolloutPercentage` field. When `false`, `isUserInRollout` returns `true` for every enabled flag. |
| `enableVariants` | `boolean` | `true` | Add the `variants` field. When `false`, `getUserVariant` returns `null`. |
| `enableCustomListView` | `boolean` | `false` | Replace the collection's list view with the [dashboard](#admin-dashboard). No effect while `disabled` is `true`. |
| `publicEndpoint` | `boolean` | `false` | Add `GET /api/<slug>/evaluate`. See [Public endpoint](#public-endpoint). |
| `cache` | `boolean`, options or cache object | `false` | Cache the server helpers across requests. See [Caching](#caching). |
| `collectionOverrides` | `CollectionOverrides` | | Changes to the collection. See below. |
| `disabled` | `boolean` | `false` | Leave out the `/admin/feature-flags-overview` view, the custom list view and the public endpoint, and keep the collection. See below. |

`disabled` does not turn flags off: the server helpers, the client hooks with the default source and the cache keep working. Use it to remove the plugin's admin views and public endpoint in one environment, for example `disabled: process.env.NODE_ENV === 'production'`, without a migration. Taking the plugin out of `plugins` would instead remove the collection from the schema.

Changing `enableRollouts`, `enableVariants`, the slug or the fields changes the database schema, so Postgres and SQLite need a new migration.

`collectionOverrides` accepts any Payload `CollectionConfig` property:

- `slug` replaces the default `feature-flags`. The server helpers and the dashboard follow it. The client hooks need `collectionSlug` on every call (`useFeatureFlag('new-banner', { collectionSlug: 'my-feature-flags' })`), and the REST and public endpoint paths change with it.
- `fields` is a function that receives the default fields and returns the fields to use, for example `({ defaultFields }) => [...defaultFields, { name: 'expiresAt', type: 'date' }]`.
- `admin` is merged over the plugin's defaults (`group: 'Configuration'`, `useAsTitle: 'name'` and a description).
- `endpoints` are kept, and the public endpoint is added after them.
- `hooks` are kept. With `cache` on, the plugin's cache-clearing hooks run after your `afterChange` and `afterDelete` hooks.
- `access` is merged per operation over the plugin's defaults. See [Access control](#access-control).
- Everything else, such as `versions`, is passed to Payload as given.

### Collection fields

| Field | Type | Notes |
| --- | --- | --- |
| `name` | text, required, unique | The identifier you pass to helpers and hooks. Any string works. Letters, digits, `-` and `_` keep URLs and logs readable. |
| `description` | textarea | |
| `enabled` | checkbox, required | Defaults to the `defaultValue` option. |
| `rolloutPercentage` | number, 0 to 100 | Defaults to 100. Empty means everyone, 0 means nobody. |
| `variants` | array of `name` (text, required), `weight` (number 0 to 100, required), `metadata` (JSON) | Weights may total at most 100. See [Bucketing](#bucketing). |
| `tags` | array of `tag` (text) | Used by `getFeatureFlagsByTag` and the dashboard's search. |
| `metadata` | JSON | Free-form data for your own code, on the flag and on each variant. The plugin does not read it. |

In the admin edit form, `rolloutPercentage` and `variants` are only shown while **Enabled** is ticked.

The collection is a normal Payload collection, so the REST and GraphQL APIs and the Local API work on it and follow its access rules.

### Entry points

| Import path | Exports |
| --- | --- |
| `@xtr-dev/payload-feature-flags` | `payloadFeatureFlags`, `isUserInRolloutBucket`, `selectVariantForUser`, `createNextCache`, `DEFAULT_CACHE_TAG`, and the types |
| `@xtr-dev/payload-feature-flags/rsc` | The [server helpers](#reading-flags-on-the-server) |
| `@xtr-dev/payload-feature-flags/client` | The [client hooks](#reading-flags-in-client-components), `withFeatureFlag`, `isUserInRolloutBucket`, `selectVariantForUser` |
| `@xtr-dev/payload-feature-flags/views` | The dashboard components. Payload loads them through the import map. Your code does not import them. |

### Types

`FeatureFlag` is what the server helpers and client hooks return. It is exported from all three entry points above. Empty optional fields are `undefined`, never `null`.

```typescript
interface FeatureFlag {
  name: string
  enabled: boolean
  description?: string
  /** Absent when the flag has no gradual rollout, which means everyone is in. */
  rolloutPercentage?: number
  variants?: Array<{ name: string; weight: number; metadata?: any }>
  tags?: Array<{ tag: string }>
  metadata?: any
}
```

`FeatureFlagDocument`, exported from `@xtr-dev/payload-feature-flags`, is a document as Payload stores and returns it (`payload.find`, the REST API, collection hooks). It has the same fields plus `id`, `createdAt` and `updatedAt`. Its empty optional fields are `null` (so write `doc.rolloutPercentage ?? 100`), and its array rows carry an `id`.

Neither type includes fields added through `collectionOverrides.fields`. For those, use the type Payload generates for the collection in your `payload-types.ts`. With the default slug it is also called `FeatureFlag`, and it is assignable to `FeatureFlagDocument`.

## Limits and caveats

- A flag has one value per database. Environments that share a database share flags.
- Flag names are plain strings. There are no typed flag names, and a misspelled name reads as off.
- There is no built-in way to override a flag in tests or local development. Create or update the flag document instead, for example `payload.create({ collection: 'feature-flags', data: { name: 'new-banner', enabled: true } })`.
- `getAllFeatureFlags`, `getFeatureFlagsByTag`, `useFeatureFlags` and the dashboard each handle at most 1000 flags.
- The collection keeps no history of flag changes unless you turn on `versions` through `collectionOverrides`.

## Troubleshooting

- **The dashboard or list view shows a missing component error.** Run `payload generate:importmap`.
- **The client hooks return `Failed to fetch feature flags: Forbidden`, or flags are always off for logged-out visitors.** The visitor has no `read` access. See [Access control](#access-control).
- **A flag with a rollout percentage is on for everyone.** `isFeatureEnabled` and `useFeatureFlag` ignore the percentage. Use `isUserInRollout` or `useRolloutCheck`.
- **A page keeps showing a flag's old value.** The page is prerendered. See [Static rendering](#static-rendering). With `cache` on, a change from outside the app process shows after `revalidate` seconds. See [Caching](#caching).
- **Creating or changing a flag over the API returns `403 Forbidden`.** Writes need a user of the admin auth collection. See [Access control](#access-control).
- **The database reports a missing `feature_flags` table.** Create and run a migration. See [Quick start](#quick-start), step 4.

## Upgrading

Minor versions may contain breaking changes until 1.0. [UPGRADING.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/UPGRADING.md) says what to change for each version, and the [changelog](https://github.com/xtr-dev/payload-feature-flags/blob/main/CHANGELOG.md) lists every change.

The latest breaking change is in 0.4.0: creating, changing and deleting flags is limited to users of the admin auth collection. Before 0.4.0 any logged-in user of any auth collection could do it. UPGRADING.md has the snippet that restores the old behaviour.

## Development

`pnpm install`, then `pnpm dev` for the demo app (SQLite, described in [dev/README.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/dev/README.md)), `pnpm test`, `pnpm lint` and `pnpm build`.

## License

MIT. Report bugs and ask questions in the [issue tracker](https://github.com/xtr-dev/payload-feature-flags/issues).
