# @xtr-dev/payload-feature-flags

Feature flags for Payload CMS v3, stored in a collection in your own database and edited in the admin panel. It is for Payload apps that want on/off switches, percentage rollouts and weighted variants without an external flag service.

A flag has an on/off state, an optional rollout percentage and optional variants. The plugin assigns users to rollouts and variants. It does not record who saw what, so it has no analytics or experiment results, and it has no targeting rules other than the percentage, no scheduling and no per-environment values.

```tsx
import { isFeatureEnabled, isUserInRollout } from '@xtr-dev/payload-feature-flags/rsc'

const showBanner = await isFeatureEnabled('new-banner', payload) // the flag's switch
const showCheckout = await isUserInRollout('new-checkout', String(user.id), payload) // switch and percentage
```

**v0.x:** minor versions may contain breaking changes until 1.0. See [Upgrading](#upgrading).

## Contents

- [Requirements](#requirements)
- [Quick start](#quick-start)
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
| Next.js | The version your Payload release requires: 15.2.3 or later for Payload 3.56, and for Payload 3.94 the 15.2 to 15.4 patch releases it lists or 16.4.5 and later. The plugin is developed against Next.js 16.4 and Payload 3.94. |
| Database | Any Payload database adapter. The plugin only adds a collection with standard fields. Its test suite runs on SQLite. MongoDB and Postgres are not covered by the tests. |
| Environment variables | None |

The plugin does not depend on Next.js directly. The admin dashboard needs it because Payload's admin panel does, and `cache: true` uses the Next.js data cache. The server helpers, the client hooks, the public endpoint and the bucketing functions do not import Next.js.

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

   export default async function Page() {
     const payload = await getPayload({ config })
     const enabled = await isFeatureEnabled('new-product-page', payload)

     return <p>new-product-page is {enabled ? 'on' : 'off'}</p>
   }
   ```

   The page shows `new-product-page is on`. Untick **Enabled**, save and reload, and it shows `off`. A flag that does not exist also reads as `off`.

The server helpers work for every visitor. Changing flags needs a user of the admin auth collection, and any logged-in user of any auth collection can read them over the API. The client hooks do not work for logged-out visitors until you change the collection's access or turn on the public endpoint. See [Access control](#access-control).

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

`isFeatureEnabled` takes no user and ignores the rollout percentage. For an enabled flag at 10% rollout it returns `true` for everyone, and at 0% it still returns `true`. Use `isUserInRollout` whenever a flag has a rollout percentage.

`getUserVariant` ignores the rollout percentage too, so a user outside the rollout still gets a variant. To give variants only to users inside the rollout, check both:

```typescript
const variant = (await isUserInRollout('checkout-test', userId, payload))
  ? await getUserVariant('checkout-test', userId, payload)
  : null
```

The public endpoint follows the same rules: `enabled` is the switch alone, `inRollout` is `enabled` and rollout, and `variant` is `enabled` and variants.

### Results for missing flags and failures

| Situation | `isFeatureEnabled` | `isUserInRollout` | `getUserVariant` |
| --- | --- | --- | --- |
| Flag is disabled | `false` | `false` | `null` |
| No flag with that name | `false` | `false` | `null` |
| The database lookup fails | `false` | `false` | `null` |
| Enabled, rollout empty or 100 | `true` | `true` | a variant, or `null` when the flag has none |
| Enabled, rollout 10 | `true` | `true` for about 10% of user IDs | a variant, or `null` when the flag has none |
| Enabled, rollout 0 | `true` | `false` | a variant, or `null` when the flag has none |

The server helpers never throw. A failed lookup is logged with `console.error` and then reads the same as a flag that is off, so a database outage turns every flag off.

### The user ID

`userId` is a string that identifies whoever should keep getting the same answer. The plugin does not look it up anywhere. It only hashes it, so any stable string works: a Payload user ID, a session ID, or an ID you store in a cookie for anonymous visitors. Convert numeric IDs with `String(id)`. The plugin does not create or store IDs for anonymous visitors.

An empty string is hashed like any other ID by the helpers and hooks, so all callers passing `''` share one bucket. The public endpoint treats an empty `userId` as not sent.

### Bucketing

A bucket is a number from 0 to 99 that the plugin derives from the flag name and the user ID with a fixed hash (FNV-1a followed by the MurmurHash3 finalizer). The server helpers, the public endpoint and the client hooks share this code, so they give the same answer for the same flag and user.

- A user is inside the rollout when their rollout bucket is below `rolloutPercentage`. Raising the percentage from 10 to 20 keeps the first 10% in and adds more users. Lowering it removes users.
- The variant bucket uses a different hash key from the rollout bucket, and each flag has its own buckets. Being in one flag's rollout says nothing about another flag, or about the variant.
- Variants are picked by walking the list in order and adding up weights, which are percentages. With `a: 50, b: 50`, buckets 0 to 49 get `a` and 50 to 99 get `b`. Changing weights or reordering variants moves the boundaries, so some users change variant.
- Weights may add up to at most 100. Saving a flag whose weights total more than 100, or with a negative weight, fails with a validation error. When they add up to less than 100, users in the remaining buckets get the first variant.
- Renaming a flag gives every user a new bucket.

## Access control

The plugin's default access rules for the collection are:

| Operation | Who is allowed |
| --- | --- |
| `create`, `update`, `delete` | A logged-in user of the admin auth collection: the collection named in Payload's `admin.user`, which is `users` unless you changed it. |
| `read` | Any logged-in user of any auth collection. This is Payload's own default. |

Two consequences:

- Logged-out visitors cannot read flags over the REST or GraphQL API. The [client hooks](#reading-flags-in-client-components) read the REST API by default, so for a logged-out visitor they return an error and every flag reads as off.
- Every user of the admin auth collection can change flags, whatever role fields you gave that collection. Users of other auth collections, such as customers or members, can read whole flags but get `403 Forbidden` on writes.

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

```tsx
import config from '@payload-config'
import { getPayload } from 'payload'
import { getUserVariant, isFeatureEnabled } from '@xtr-dev/payload-feature-flags/rsc'

export default async function ProductPage({ userId }: { userId: string }) {
  const payload = await getPayload({ config })

  if (!(await isFeatureEnabled('new-product-page', payload))) {
    return <LegacyProductPage />
  }

  const variant = await getUserVariant('product-layout-test', userId, payload)
  return variant === 'layout-b' ? <LayoutB /> : <LayoutA />
}
```

The helpers are exported from `@xtr-dev/payload-feature-flags/rsc` and take the Payload instance as their last argument. They work wherever you have that instance: server components, route handlers, server actions, Payload hooks and scripts. None of them throws. See [Results for missing flags and failures](#results-for-missing-flags-and-failures).

| Function | Returns |
| --- | --- |
| `isFeatureEnabled(name, payload)` | `Promise<boolean>`: the flag's `enabled` value, `false` when the flag is missing or the lookup fails |
| `isUserInRollout(name, userId, payload)` | `Promise<boolean>`: whether the flag is enabled and `userId` is inside its rollout |
| `getUserVariant(name, userId, payload)` | `Promise<string \| null>`: the variant name for `userId`, `null` when the flag is disabled, missing or has no variants |
| `getFeatureFlag(name, payload)` | `Promise<FeatureFlag \| null>`: the flag, enabled or not, `null` when it is missing or the lookup fails |
| `getAllFeatureFlags(payload)` | `Promise<Record<string, FeatureFlag>>`: the enabled flags only, keyed by name, at most 1000. `{}` when the lookup fails |
| `getFeatureFlagsByTag(tag, payload)` | `Promise<FeatureFlag[]>`: flags with that tag, enabled or not, at most 1000. `[]` when the lookup fails |

A [`FeatureFlag`](#types) has `name`, `enabled`, and optional `description`, `rolloutPercentage`, `variants`, `tags` and `metadata`. A variant's `metadata` is on `flag.variants`, so read it with `getFeatureFlag` after `getUserVariant` gives you the name.

The helpers are wrapped in React `cache()`. While React renders server components, repeated calls with the same arguments in one request read the database once. Elsewhere (route handlers, scripts) every call reads the database, unless you turn on [caching](#caching).

The helpers find the collection through the plugin's config, so a custom collection slug needs no extra argument.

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

Each hook call sends its own request when the component mounts, so the example above sends two, and sends a new one when its flag name, list of names or options change. `useRolloutCheck` and `useVariantSelection` also send one for a new `userId` with `source: 'public'`. With the default source they evaluate the new `userId` in the browser. The hooks do not share results or poll. Nothing is fetched during server rendering: the first render always has `loading: true` and the flag off. To avoid that flash, evaluate the flag in a server component and pass the result down as a prop.

| Hook | Returns |
| --- | --- |
| `useFeatureFlag(name, options?)` | `{ isEnabled, flag, loading, error }`. `isEnabled` is the flag's `enabled` value and `false` while loading, on error or when the flag is missing. |
| `useRolloutCheck(name, userId, options?)` | `{ isInRollout, flag, loading, error }` |
| `useVariantSelection(name, userId, options?)` | `{ variant, flag, loading, error }`. `variant` is a name or `null`. |
| `useSpecificFeatureFlag(name, options?)` | `{ flag, loading, error, refetch }`. Like `useFeatureFlag`, but with `refetch` and no `isEnabled`. |
| `useFeatureFlags(initialFlags, options?)` | `{ flags, loading, error, refetch }` for several flags in one request. |
| `withFeatureFlag(name, Fallback?, options?)(Component)` | A component that renders `Component` when the flag is enabled, `Fallback` (or nothing) when it is not, and nothing while loading. |

`error` is a message string or `null`. With the default source, the hooks that take one name and return `flag` as `FeatureFlag | null` (`useRolloutCheck`, `useVariantSelection`, `useSpecificFeatureFlag`) set `error` to `Feature flag '<name>' not found` for a missing flag. `useFeatureFlag` reports a missing flag as `isEnabled: false` with no error.

`useFeatureFlags` takes an array of objects with at least a `name`, such as `[{ name: 'a' }, { name: 'b', enabled: true }]`, and returns `flags` as an array in the same order. A flag that was not found, or every flag when the request fails, keeps the object you passed, so the other fields you give act as fallback values. A new request is sent when the list of names changes. Changing only the fallback values does not send one. An array without names sends no request.

`options` is a `FeatureFlagOptions` object:

| Option | Default | Description |
| --- | --- | --- |
| `source` | `'collection'` | `'collection'` reads Payload's REST API for the collection. The visitor needs `read` access, `flag` holds the whole flag, and rollout and variant are computed in the browser. `'public'` reads the [public endpoint](#public-endpoint). `flag` then holds only `name` and `enabled`, rollout and variant are computed on the server, and a missing flag reads as disabled without an error. |
| `collectionSlug` | `'feature-flags'` | The collection slug. The hooks cannot see the plugin config, so pass this on every call when you changed the slug with `collectionOverrides.slug`. |
| `apiPath` | `'/api'` | Payload's API route. |
| `serverURL` | the page's origin | Origin of the Payload server. |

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

- `names` holds the flag names separated by commas. A name that contains a comma goes in a `name` parameter of its own instead (`?name=a,b&name=c`), which is not split. The hooks pick the form that fits. One request takes at most 100 names. Without any name, or with more than 100, the response is `400` with `{ error }`. A failed database read gives `500` with `{ error }`.
- `variant` and `inRollout` are only included when `userId` is sent.
- Every requested name is answered. A name with no flag gets `enabled: false`, the same as a disabled flag, and the endpoint never lists flags.
- The path uses the collection slug: `/api/<slug>/evaluate`.
- The response types are exported as `PublicFeatureFlagsResponse` and `PublicFeatureFlag`.

The endpoint requires no authentication and skips the collection's access rules. Anyone can ask whether a flag they can name is enabled, which also confirms that an enabled flag exists, and anyone can ask for the rollout result and variant of any `userId`. Don't put secrets in flag names. Descriptions, percentages, weights, tags and metadata are never returned.

The plugin applies no rate limit and sets no HTTP caching headers on this endpoint, and the endpoint reads the database on every request. It does not use the `cache` option.

Calling the hooks with `source: 'public'` while `publicEndpoint` is off gives an error (`Forbidden` or `Not Found`) and the flag reads as off. The endpoint is also left out when `collectionOverrides.endpoints` is `false`.

## Evaluating flags you fetched yourself

`isUserInRolloutBucket` and `selectVariantForUser` are the functions the plugin uses internally. They are exported from the root and `/client` entry points for flags you fetched some other way, for example from the REST API:

```typescript
import { isUserInRolloutBucket, selectVariantForUser } from '@xtr-dev/payload-feature-flags'

const { docs } = await fetch('/api/feature-flags?where[name][equals]=new-feature').then((r) => r.json())
const flag = docs[0]

const inRollout = flag?.enabled && isUserInRolloutBucket(flag.name, userId, flag.rolloutPercentage)
const variant = flag?.enabled ? selectVariantForUser(flag.name, userId, flag.variants) : null
```

| Function | Returns |
| --- | --- |
| `isUserInRolloutBucket(flagName, userId, rolloutPercentage)` | `boolean`. `true` when `rolloutPercentage` is `null`, `undefined`, not a number, or 100 or more. `false` when it is 0 or less. |
| `selectVariantForUser(flagName, userId, variants)` | The variant name, or `null` when `variants` is empty or not an array. |

Neither function looks at `enabled`, and neither throws.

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

A flag changed outside a request, for example from a Payload job, is cleared as well. The exception is a change made before Next.js has served its first request, such as in `onInit`. The plugin then logs a warning and the cached values stay until `revalidate` runs out.

Only the server helpers use the cache. The public endpoint, the client hooks and the dashboard always read current data. Outside a Next.js server, for example in a standalone script, `cache: true` has no effect and lookups read the database.

### Custom cache

Pass an object with these two methods to use another store, such as Redis or an in-memory map:

```typescript
import type { FeatureFlagsCache } from '@xtr-dev/payload-feature-flags'

const cache: FeatureFlagsCache = {
  // Return the cached value for `key`, or call `load`, store its result and return it.
  // `load` can throw; do not cache a thrown error.
  async wrap(key, load) { /* ... */ },
  // Drop every entry. Called after any flag is changed or deleted. May be async.
  invalidate() { /* ... */ },
}
```

`key` is an array of strings: `[slug, 'flag', name]`, `[slug, 'all']` or `[slug, 'tag', tag]`. A lookup for a flag that does not exist resolves to `null`, which is cached like any other result. An error thrown by `wrap` is caught by the helper, which then returns its failure value.

`createNextCache({ tag?, revalidate? })` returns the cache that `cache: true` uses. It is exported from the root entry point with `DEFAULT_CACHE_TAG` and the `FeatureFlagsCache` and `NextCacheOptions` types.

## Admin dashboard

`/admin/feature-flags-overview` shows the flags in one table with search (name, description, tags), sorting, and inline editing of `enabled` and `rolloutPercentage`. The admin navigation has no link to it, so open the URL directly, or set `enableCustomListView: true` to show the same table as the collection's list view.

- It needs a logged-in user with `read` access to the collection. Editing needs `update` access.
- It loads at most 1000 flags, in name order.
- The totals under the table count the loaded flags. "Rolling out" counts enabled flags with a rollout below 100, and "A/B tests" counts flags with at least one variant.
- The path follows Payload's `routes.admin` setting and does not change with the collection slug.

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
| `disabled` | `boolean` | `false` | Leave out the `/admin/feature-flags-overview` view, the custom list view and the public endpoint. The collection stays, so the database schema does not change, and the server helpers, client hooks and cache keep working. Flags are not turned off. |

Changing `enableRollouts`, `enableVariants`, the slug or the fields changes the database schema, so Postgres and SQLite need a new migration.

`collectionOverrides` accepts any Payload `CollectionConfig` property:

- `slug` replaces the default `feature-flags`. The server helpers and the dashboard follow it. The client hooks need `collectionSlug` on every call, and the REST and public endpoint paths change with it.
- `fields` is a function that receives the default fields and returns the fields to use: `({ defaultFields }) => Field[]`.
- `admin` is merged over the plugin's defaults (`group: 'Configuration'`, `useAsTitle: 'name'` and a description).
- `endpoints` are kept, and the public endpoint is added after them.
- `hooks` are kept. With `cache` on, the plugin's cache-clearing hooks run after your `afterChange` and `afterDelete` hooks.
- `access` is merged per operation over the plugin's defaults. See [Access control](#access-control).
- Everything else, such as `versions`, is passed to Payload as given.

```typescript
payloadFeatureFlags({
  collectionOverrides: {
    slug: 'my-feature-flags',
    fields: ({ defaultFields }) => [...defaultFields, { name: 'expiresAt', type: 'date' }],
  },
})
```

```typescript
// With a custom slug, every client hook call needs it.
useFeatureFlag('new-banner', { collectionSlug: 'my-feature-flags' })
```

### Collection fields

| Field | Type | Notes |
| --- | --- | --- |
| `name` | text, required, unique | The identifier you pass to helpers and hooks. Any string works. Letters, digits, `-` and `_` keep URLs and logs readable. |
| `description` | textarea | |
| `enabled` | checkbox, required | Defaults to the `defaultValue` option. |
| `rolloutPercentage` | number, 0 to 100 | Defaults to 100. Empty means everyone, 0 means nobody. |
| `variants` | array of `name` (text, required), `weight` (number 0 to 100, required), `metadata` (JSON) | Weights may total at most 100. See [Bucketing](#bucketing) for how they are used. |
| `tags` | array of `tag` (text) | |
| `metadata` | JSON | |

In the admin edit form, `rolloutPercentage` and `variants` are only shown while **Enabled** is ticked.

The collection is a normal Payload collection, so the REST and GraphQL APIs and the Local API work on it and follow its access rules.

### Entry points

| Import path | Exports |
| --- | --- |
| `@xtr-dev/payload-feature-flags` | `payloadFeatureFlags`, `isUserInRolloutBucket`, `selectVariantForUser`, `createNextCache`, `DEFAULT_CACHE_TAG`, and the types |
| `@xtr-dev/payload-feature-flags/rsc` | The [server helpers](#reading-flags-on-the-server) |
| `@xtr-dev/payload-feature-flags/client` | The [client hooks](#reading-flags-in-client-components), `withFeatureFlag`, `isUserInRolloutBucket`, `selectVariantForUser` |
| `@xtr-dev/payload-feature-flags/views` | `FeatureFlagsOverviewView` (the `/admin/feature-flags-overview` page) and `FeatureFlagsView` (the list view for `enableCustomListView`). The import map refers to them, and you do not import them yourself. |

### Types

The root entry point exports two types for a flag:

| Type | What it describes |
| --- | --- |
| `FeatureFlag` | What the server helpers and client hooks return: `name`, `enabled`, and optional `description`, `rolloutPercentage`, `variants`, `tags` and `metadata`. Empty optional fields are `undefined`, never `null`. Also exported from `/rsc` and `/client`. |
| `FeatureFlagDocument` | A document as Payload stores and returns it (`payload.find`, the REST API, collection hooks): the fields above plus `id`, `createdAt` and `updatedAt`. Empty optional fields are `null`, and array rows carry an `id`. |

```typescript
import type { FeatureFlag, FeatureFlagDocument } from '@xtr-dev/payload-feature-flags'

const flag: FeatureFlag | null = await getFeatureFlag('new-dashboard', payload)

const { docs } = await payload.find({ collection: 'feature-flags' })
const documents: FeatureFlagDocument[] = docs
const percentage = documents[0].rolloutPercentage ?? 100 // null means no gradual rollout
```

Neither type includes fields added through `collectionOverrides.fields`. For those, use the type Payload generates for the collection in your `payload-types.ts`. With the default slug it is also called `FeatureFlag`, and it is assignable to `FeatureFlagDocument`.

## Limits and caveats

- The plugin assigns rollouts and variants and nothing more. It does not record exposures or conversions, and it has no targeting by user attribute, no scheduled changes and no flag dependencies.
- A flag has one value per database. There are no per-environment values, so environments that share a database share flags.
- Flag names are plain strings. There are no typed flag names, and a misspelled name reads as off.
- A failed lookup reads as off. See [Results for missing flags and failures](#results-for-missing-flags-and-failures).
- There is no built-in way to override a flag in tests or local development. Create or update the flag document instead.
- With the default source, anyone with `read` access sees whole flags, including rollout percentages, variant weights, descriptions and metadata. Don't store secrets in a flag.
- The user ID passed to the client hooks and the public endpoint comes from the browser. See [Access control](#access-control).
- `getAllFeatureFlags`, `getFeatureFlagsByTag`, `useFeatureFlags` and the dashboard each handle at most 1000 flags.
- With `cache` on and more than one server instance, a change takes up to `revalidate` seconds to reach the other instances. See [Caching](#caching).
- The collection keeps no history of flag changes unless you turn on `versions` through `collectionOverrides`.

## Troubleshooting

- **The dashboard or list view shows a missing component error.** Run `payload generate:importmap`.
- **The client hooks return `Failed to fetch feature flags: Forbidden`, or flags are always off for logged-out visitors.** The visitor has no `read` access. See [Access control](#access-control).
- **The client hooks return an error after changing the collection slug.** Pass `collectionSlug` to each hook.
- **A flag with a rollout percentage is on for everyone.** `isFeatureEnabled` and `useFeatureFlag` ignore the percentage. Use `isUserInRollout` or `useRolloutCheck`.
- **A changed flag still shows its old value.** With `cache` on, a change from outside the app process shows after `revalidate` seconds. See [Caching](#caching).
- **The database reports a missing `feature_flags` table.** Create and run a migration. See [Quick start](#quick-start), step 4.

## Upgrading

### To 0.4.0

0.4.0 limits `create`, `update` and `delete` on the flags collection to users of the admin auth collection (`admin.user`, `users` by default). Before 0.4.0 the plugin set no access rules, so any logged-in user of any auth collection could change flags.

- If your app has one auth collection, nothing changes.
- Users of other auth collections, including their API keys, get `403 Forbidden` when they create, change or delete a flag over REST or GraphQL, and Local API calls made with `overrideAccess: false` for such a user are refused. Reading is unchanged.
- Access functions you set in `collectionOverrides.access` are used as before. Operations you did not set get the new default instead of Payload's.
- To keep the old behaviour, set the three operations yourself:

  ```typescript
  payloadFeatureFlags({
    collectionOverrides: {
      access: {
        create: ({ req }) => Boolean(req.user),
        update: ({ req }) => Boolean(req.user),
        delete: ({ req }) => Boolean(req.user),
      },
    },
  })
  ```

### To 0.3.0

0.3.0 changes the `FeatureFlag` type exported from the root entry point. Only types change. Nothing behaves differently at runtime.

Before 0.3.0 the root `FeatureFlag` described a stored document with `id`, `createdAt` and `updatedAt`. It also declared an `environment` field that the plugin never adds, and it did not allow the `null` that Payload returns for empty optional fields.

- `FeatureFlag` from `@xtr-dev/payload-feature-flags` is the type the helpers and hooks return, the same one `/rsc` and `/client` export. It has no `id`, `createdAt`, `updatedAt` or `environment`.
- If you used the root `FeatureFlag` for documents read with `payload.find` or the REST API, switch to `FeatureFlagDocument`, and handle `null` for `description`, `rolloutPercentage`, `tags` and `variants` (for example `flag.rolloutPercentage ?? 100`).
- For fields you added through `collectionOverrides.fields` (such as `environment`), use the type from your own generated `payload-types.ts`.

See [Types](#types).

### To 0.2.0

0.2.0 changes how users are bucketed ([#54](https://github.com/xtr-dev/payload-feature-flags/pull/54)):

- Rollouts and variants are bucketed per flag, from a hash of the flag name and user ID. Existing users get new buckets and new variants, so running experiments restart with a fresh split. Finish an experiment, or roll its winner out to 100%, before upgrading if you need to keep assignments.
- `rolloutPercentage: 0` means nobody. In 0.1.0 it let everyone in. Set it to 100, or clear it, if you relied on that.
- If you copied hashing code from an earlier README, switch to `isUserInRolloutBucket` and `selectVariantForUser`. See [Evaluating flags you fetched yourself](#evaluating-flags-you-fetched-yourself).
- The admin dashboard is registered under the `FeatureFlagsOverviewView` export, so run `payload generate:importmap` after upgrading.

The full list of changes is in the [changelog](https://github.com/xtr-dev/payload-feature-flags/blob/main/CHANGELOG.md).

## Development

```bash
pnpm install
pnpm dev     # demo app at http://localhost:3000, SQLite, login dev@payloadcms.com / test
pnpm test    # Vitest
pnpm lint
pnpm build
```

The demo app is described in [dev/README.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/dev/README.md).

## License

MIT. Report bugs and ask questions in the [issue tracker](https://github.com/xtr-dev/payload-feature-flags/issues).
