# Payload Feature Flags

<p align="center">
  <img src="https://raw.githubusercontent.com/xtr-dev/payload-feature-flags/main/.github/assets/logo.svg" width="96" height="96" alt="">
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/@xtr-dev/payload-feature-flags"><img src="https://img.shields.io/npm/v/@xtr-dev/payload-feature-flags" alt="npm version"></a>
  <a href="https://github.com/xtr-dev/payload-feature-flags/actions/workflows/ci.yml"><img src="https://github.com/xtr-dev/payload-feature-flags/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://payloadcms.com"><img src="https://img.shields.io/npm/dependency-version/@xtr-dev/payload-feature-flags/peer/payload" alt="Payload peer dependency range"></a>
  <a href="https://github.com/xtr-dev/payload-feature-flags/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/@xtr-dev/payload-feature-flags" alt="License"></a>
  <a href="https://plugins.xtr.dev/feature-flags/"><img src="https://img.shields.io/badge/docs-plugins.xtr.dev-informational" alt="Documentation"></a>
</p>

Feature flags for Payload CMS v3, stored in a collection in your own database and edited in the admin panel. It is for Payload apps that want on/off switches, percentage rollouts and weighted variants without an external flag service.

<p align="center"><img src="https://raw.githubusercontent.com/xtr-dev/payload-feature-flags/main/.github/assets/screenshots/flags-overview.png" width="820" alt="The plugin's dashboard in the Payload admin panel, under the panel's header with the breadcrumb Feature Flags Overview: a table of six flags with their status, description, enabled checkbox, rollout percentage, variant count and tags, and totals underneath."></p>

A flag has an on/off state, an optional rollout percentage, which is the share of users who get the flag, and optional variants. A variant is a named alternative with a weight, such as `two-step` and `one-page` for a checkout. The plugin assigns users to rollouts and variants by hashing the flag name and a user ID you pass, so the same user always gets the same result. You read flags with server functions, or with React hooks in client components, and the plugin adds a dashboard page to the admin panel.

The plugin does not record which user saw which variant, so it has no analytics or experiment results, and it has no targeting rules other than the percentage, no scheduling and no per-environment values.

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

The first argument is the flag's name, and a flag that does not exist reads as off. `payload` is your Payload instance. `userId` is any string that stays the same for one user, such as a user ID or a cookie value. `/rsc` is the server entry point: its functions, called helpers below, work wherever you have a Payload instance, not only in React Server Components.

**v0.x:** minor versions may contain breaking changes until 1.0. See [Upgrading](#upgrading).

## Live demo

[Kiln](https://kiln.xtr.dev/) is a demo site for a made-up ceramics studio, built on Payload with this plugin and five other xtr-dev plugins. Flags pick one of two variants of the hero on the [homepage](https://kiln.xtr.dev/) (60/40), switch [/gift-cards](https://kiln.xtr.dev/gift-cards) and [/shop](https://kiln.xtr.dev/shop) on and off, show a banner on the shop and roll a new booking form out to half of the members. The flag panel on [/showcase#feature-flags](https://kiln.xtr.dev/showcase#feature-flags) shows what was decided for your browser and lets you preview the other hero variant. Kiln records views and clicks itself for an experiment results page in its admin panel; that page is part of the site, not of this plugin. The plugin is configured in [`src/plugins/featureFlags.ts`](https://github.com/xtr-dev/payload-showcase/blob/main/src/plugins/featureFlags.ts).

## Contents

- [Live demo](#live-demo)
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
- [Use with the Payload MCP plugin](#use-with-the-payload-mcp-plugin)
- [Reference](#reference)
- [Limits and caveats](#limits-and-caveats)
- [Troubleshooting](#troubleshooting)
- [Upgrading](#upgrading)
- [Development](#development)
- [License](#license)

## Requirements

| | |
| --- | --- |
| Peer dependencies | `payload`, `@payloadcms/next` and `@payloadcms/ui` ^3.56.0, `next` >=15.2.3, `react` ^19.1.0 |
| Node.js | ^22.23.5, ^24.22.3 or >=26.13.1 |
| Next.js | The version your Payload release requires. Tested with Next.js 16.4 and Payload 3.94. |
| Database | Any Payload database adapter. The plugin adds one collection with standard field types. CI runs the test suite on SQLite only. The suite was also run by hand on Postgres 16 and MongoDB 7 with Payload 3.94: see [Limits and caveats](#limits-and-caveats). |
| Optional peer dependencies | `@payloadcms/plugin-mcp` ^3.88.0 and `zod` ^3.25.0 or ^4.0.0, only for the [`/mcp` entry point](#use-with-the-payload-mcp-plugin) |
| Environment variables | None |

The dashboard is part of Payload's admin panel, which needs Next.js and `@payloadcms/next`. As the collection's list view it reads the visitor's request headers from Next.js. The plugin's `cache` option ([Caching](#caching)) uses the Next.js data cache.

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

3. Regenerate the admin import map, because the plugin adds a page to the admin panel: the dashboard at `/admin/feature-flags-overview` ([Admin dashboard](#admin-dashboard)). If you use generated types, regenerate those too.

   ```bash
   pnpm payload generate:importmap
   pnpm payload generate:types
   ```

4. Update the database schema. The plugin adds the `feature-flags` collection. On SQL databases that is the table `feature_flags`, plus `feature_flags_variants` and `feature_flags_tags` for the variants and tags a flag can carry. On Postgres or SQLite with migrations, create and run one:

   ```bash
   pnpm payload migrate:create add-feature-flags
   pnpm payload migrate
   ```

   In development these adapters push the schema when the app starts, and MongoDB needs no migration. The two commands and the table names were checked on Postgres 16.

5. Start your app, log in to the admin panel and open **Feature Flags** in the **Configuration** group. This is the collection's list view. Create a flag with the name `new-checkout`, tick **Enabled** and save.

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
     const enabled = await isFeatureEnabled('new-checkout', payload)

     return <p>new-checkout is {enabled ? 'on' : 'off'}</p>
   }
   ```

   The page shows `new-checkout is on`. Untick **Enabled**, save and reload, and it shows `off`.

Before you build on this, check three things:

- **Who can read and change flags.** Users of the admin auth collection (`admin.user`, `users` by default) can create, change and delete flags. Any logged-in user of any auth collection, customers included, can read whole flags over the REST and GraphQL API, with percentages, weights and the free-form `metadata` field. [Access control](#access-control) shows how to restrict reading and how to let logged-out visitors use the React hooks. The helpers are not affected by access rules.
- **`isFeatureEnabled` and `getUserVariant` ignore the rollout percentage.** For an enabled flag at 10% or at 0%, `isFeatureEnabled` returns `true`, and `getUserVariant` returns a variant to users outside the rollout too. For a flag with a percentage, check `isUserInRollout` first.
- **Static pages.** The helpers do not make a route dynamic. See [Static rendering](#static-rendering).

## Rollouts and variants

This example continues with the `new-checkout` flag from the quick start. It gives 20% of users a new checkout and splits those users evenly over two layouts of it, `two-step` and `one-page`. Everyone else keeps the current checkout.

1. In the admin panel, open the `new-checkout` flag and tick **Enabled**. **Rollout Percentage** and **Variants** are shown while it is ticked. Set **Rollout Percentage** to `20`.
2. Under **Variants**, add `two-step` with weight `50` and `one-page` with weight `50`, and save. Weights are percentages and may total at most 100.

   <p align="center"><img src="https://raw.githubusercontent.com/xtr-dev/payload-feature-flags/main/.github/assets/screenshots/flag-edit-rollout-variants.png" width="820" alt="The edit form of the new-checkout flag: Enabled ticked, Rollout Percentage set to 20, and two variants, two-step and one-page, each with weight 50."></p>

3. Give anonymous visitors an ID, because the plugin does not create one. Set a cookie in `proxy.ts`, next to your `app` directory (`middleware.ts` and `export function middleware` before Next.js 16):

   ```typescript
   import { type NextRequest, NextResponse } from 'next/server'

   // Run on the pages that evaluate flags for anonymous visitors. Without a
   // matcher the proxy runs on every request, /admin and /api included.
   export const config = { matcher: ['/checkout'] }

   export function proxy(request: NextRequest) {
     if (request.cookies.has('visitor-id')) return NextResponse.next()

     const visitorId = crypto.randomUUID()
     request.cookies.set('visitor-id', visitorId) // lets the page read it on this first request
     const response = NextResponse.next({ request })
     response.cookies.set('visitor-id', visitorId, { httpOnly: true, maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' })
     return response
   }
   ```

4. Evaluate the flag for the current user in `app/checkout/page.tsx`:

   ```tsx
   import config from '@payload-config'
   import { cookies, headers } from 'next/headers'
   import { getPayload } from 'payload'
   import { getUserVariant, isUserInRollout } from '@xtr-dev/payload-feature-flags/rsc'

   // Your own components: the current checkout and the two new layouts.
   import { Checkout, OnePageCheckout, TwoStepCheckout } from './components'

   export default async function CheckoutPage() {
     const payload = await getPayload({ config })

     // A logged-in Payload user, or else the visitor cookie from step 3.
     const { user } = await payload.auth({ headers: await headers() })
     const visitorId = (await cookies()).get('visitor-id')?.value
     // The collection prefix keeps the IDs of different auth collections apart.
     const userId = user ? `${user.collection}:${user.id}` : visitorId

     // isFeatureEnabled would be true for everyone here: it ignores the 20%.
     if (!userId || !(await isUserInRollout('new-checkout', userId, payload))) return <Checkout />

     const variant = await getUserVariant('new-checkout', userId, payload)
     return variant === 'one-page' ? <OnePageCheckout /> : <TwoStepCheckout />
   }
   ```

About one visitor in five gets one of the new layouts. `getUserVariant` does not look at the percentage, which is why the page checks `isUserInRollout` first. Raising the percentage keeps the users who were already in.

The result belongs to the ID, so a visitor keeps the same layout for as long as their ID stays the same. On this page the ID changes from the cookie value to the user ID when a visitor logs in, and their rollout result and layout can change with it. To keep one result across login, use the cookie value as `userId` for everyone, logged in or not.

## How a flag is evaluated

A flag has three independent parts:

- **`enabled`** is the switch. When it is off, every helper and hook treats the flag as off for everyone.
- **Rollout** (`rolloutPercentage`, 0 to 100) is the share of users who get an enabled flag. An empty value means everyone and 0 means nobody.
- **Variants** are named alternatives with a weight each, for showing different users different versions. Evaluating a flag gives you the variant's name.

A flag and each of its variants can also carry `metadata`, a free-form JSON value for your own code. The plugin does not read it.

Each helper and hook looks at a different combination of the parts, so pick the one that matches your question:

| Question | Server helper (`/rsc`) | Client hook (`/client`) | Looks at |
| --- | --- | --- | --- |
| Is the flag switched on? | `isFeatureEnabled(name, payload)` | `useFeatureFlag(name).isEnabled` | `enabled` only |
| Should this user get it? | `isUserInRollout(name, userId, payload)` | `useRolloutCheck(name, userId).isInRollout` | `enabled` and rollout |
| Which version does this user get? | `getUserVariant(name, userId, payload)` | `useVariantSelection(name, userId).variant` | `enabled` and variants |

### Results for missing flags and failures

| Situation | `isFeatureEnabled` | `isUserInRollout` | `getUserVariant` |
| --- | --- | --- | --- |
| Flag is disabled | `false` | `false` | `null` |
| No flag with that name | `false` | `false` | `null` |
| The database lookup fails | `false` | `false` | `null` |
| Enabled, rollout empty or 100 | `true` | `true` | a variant, or `null` when the flag has none |
| Enabled, rollout 10 | `true` | `true` for about 10% of user IDs | a variant, or `null` when the flag has none |
| Enabled, rollout 0 | `true` | `false` | a variant, or `null` when the flag has none |
| Enabled, called without a user ID | `true` | `false`, also when the rollout is empty or 100 | `null` |

The helpers never throw. A failed lookup is logged with `console.error` and then reads the same as a flag that is off, so a database outage turns every flag off. The helpers take no default value, and a missing flag cannot be told apart from a failed lookup. For a flag that guards existing behaviour, choose the name so that off is the safe state: with a flag named `legacy-export`, an outage removes the export, and with `disable-legacy-export` the export stays.

### The user ID

The plugin only hashes `userId` and does not look it up. Use a Payload user ID, a session ID, or an ID from a cookie. With more than one auth collection, prefix the user ID with the collection slug, because the IDs of different collections overlap.

An empty string, `null` and `undefined` mean that there is no user, and the plugin does not hash them. `isUserInRollout` and `useRolloutCheck` then answer `false`, also for a flag whose rollout is empty or 100, and `getUserVariant` and `useVariantSelection` answer `null`. The [public endpoint](#public-endpoint), an optional route that evaluates flags on the server for the client hooks, leaves `variant` and `inRollout` out of its response when `userId` is missing or empty. To show a feature to visitors without an ID, check `isFeatureEnabled`, or give them an ID in a cookie, as in step 3 of [Rollouts and variants](#rollouts-and-variants).

Any other string is an ID, including one that holds only spaces, and it is hashed exactly as passed, without trimming. A number is hashed as its decimal string, so `0` and `'0'` are the same user.

### Bucketing

A bucket is a number from 0 to 99 that the plugin derives from the flag name and the user ID with a fixed hash (FNV-1a followed by the MurmurHash3 finalizer). The helpers, the public endpoint and the client hooks share this code, so they give the same answer for the same flag and user.

Within one version of the plugin the bucket depends on the flag name and the user ID only. Across versions nothing guarantees it: the hash changed once, in 0.2.0, which gave every user a new bucket, and no test fixes the bucket values. Read [UPGRADING.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/UPGRADING.md) before you upgrade while an experiment runs.

- A user is inside the rollout when their rollout bucket is below `rolloutPercentage`. Raising the percentage from 10 to 20 keeps the first 10% in and adds more users. Lowering it removes users.
- Each flag has its own buckets, and the variant bucket uses a different hash key from the rollout bucket. Being in one flag's rollout says nothing about another flag, or about the variant.
- Variants are picked by walking the list in order and adding up weights. With `two-step: 50, one-page: 50`, buckets 0 to 49 get `two-step` and 50 to 99 get `one-page`. Changing weights or reordering variants moves the boundaries, so some users change variant.
- When the weights total less than 100, users in the remaining buckets get the first variant: with weights `30` and `30`, `two-step` gets 70% of users. Saving a flag whose weights total more than 100, or with a negative weight, fails with a validation error.
- Buckets are whole numbers, so a fraction rounds up: a percentage of 12.5 covers buckets 0 to 12, which is 13%.
- Renaming a flag gives every user a new bucket.

## Access control

The plugin's default access rules for the collection are:

| Operation | Who is allowed |
| --- | --- |
| `create`, `update`, `delete` | A logged-in user of the admin auth collection: the collection named in Payload's `admin.user`, which is `users` unless you changed it. |
| `read` | Any logged-in user of any auth collection. This is Payload's own default. |

Every user of the admin auth collection can change flags, whatever role fields you gave that collection. Users of other auth collections, such as customers or members, can read whole flags but get `403 Forbidden` on writes. Logged-out visitors cannot read flags over the REST or GraphQL API. The [client hooks](#reading-flags-in-client-components) read the REST API unless you tell them otherwise, so for a logged-out visitor they return an error and every flag reads as off.

Set your own rules through the `collectionOverrides.access` plugin option. Operations you leave out keep the plugin's defaults.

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

The helpers use Payload's Local API with its default `overrideAccess: true`, so they read flags regardless of these rules. The [dashboard](#admin-dashboard) follows the rules: it lists the flags the logged-in user may read.

Flags evaluated in the browser are not an authorisation mechanism. The user ID comes from the client, so a visitor can pass any ID and get the matching variant. Enforce anything that must be enforced on the server.

## Reading flags on the server

The helpers are exported from `@xtr-dev/payload-feature-flags/rsc` and take the Payload instance as their last argument. They work in server components, route handlers, server actions, Payload hooks and scripts. They find the collection through the plugin's config, so a slug changed with [`collectionOverrides.slug`](#plugin-options) needs no extra argument.

| Function | Returns |
| --- | --- |
| `isFeatureEnabled(name, payload)` | `Promise<boolean>`: the flag's `enabled` value |
| `isUserInRollout(name, userId, payload)` | `Promise<boolean>`: whether the flag is enabled and `userId` is inside its rollout |
| `getUserVariant(name, userId, payload)` | `Promise<string \| null>`: the variant name for `userId`, `null` when the flag has no variants |
| `getFeatureFlag(name, payload)` | `Promise<FeatureFlag \| null>`: the whole flag, enabled or not |
| `getAllFeatureFlags(payload)` | `Promise<Record<string, FeatureFlag>>`: the enabled flags, keyed by name |
| `getFeatureFlagsByTag(tag, payload)` | `Promise<FeatureFlag[]>`: the flags with that tag, enabled or not |

None of them throws. For a disabled or missing flag and for a failed lookup they return `false`, `null`, `{}` or `[]`, as listed under [Results for missing flags and failures](#results-for-missing-flags-and-failures). `getAllFeatureFlags` leaves disabled flags out and `getFeatureFlagsByTag` includes them.

The [`FeatureFlag`](#types) type holds the flag's fields. To read a variant's `metadata`, find the variant by name in the flag:

```typescript
const variant = await getUserVariant('new-checkout', userId, payload)
const flag = await getFeatureFlag('new-checkout', payload)
const metadata = flag?.variants?.find((v) => v.name === variant)?.metadata
```

Every helper that takes a flag name looks the flag up through `getFeatureFlag`, which is wrapped in React `cache()`. While React renders server components, all helper calls for one flag name in one request share one database read, so the two calls above cost one read. Elsewhere (route handlers, scripts) every call reads the database, unless you turn on [caching](#caching). The lookup uses the unique index on `name`.

### Static rendering

The helpers read the database and call none of the Next.js APIs that make a route dynamic. A page that only calls `getPayload` and a helper is prerendered by `next build`, which reads the flag from the database during the build, and is served as static HTML:

- Without the `cache` option, the page keeps the value the flag had at build time until the next build.
- With `cache: true`, Next.js regenerates the page when a flag changes through Payload in the same server instance, and at least every `revalidate` seconds (60 by default). See [Caching](#caching).

For a current value on every request, add `export const dynamic = 'force-dynamic'` to the page. A page that reads `headers()` or `cookies()`, as the [rollout example](#rollouts-and-variants) does to find the user, is already dynamic.

## Reading flags in client components

The client hooks are React hooks exported from `@xtr-dev/payload-feature-flags/client`. They fetch flags over HTTP from the browser. With the default access rules they only work for logged-in users, so read [Access control](#access-control) first.

```tsx
'use client'
import { useRolloutCheck, useVariantSelection } from '@xtr-dev/payload-feature-flags/client'

// userId is passed in by a server component, which knows the user or the
// visitor cookie (see the page under "Rollouts and variants").
export function CheckoutLink({ userId }: { userId: string }) {
  const { isInRollout, loading } = useRolloutCheck('new-checkout', userId)
  const { variant } = useVariantSelection('new-checkout', userId)

  if (loading || !isInRollout) return <a href="/checkout">Checkout</a>
  return <a href="/checkout">{variant === 'one-page' ? 'Pay in one step' : 'Start checkout'}</a>
}
```

Each hook call sends its own request when the component mounts, so the example above sends two. The hooks do not share results or poll, and they use the REST API, not GraphQL. Nothing is fetched during server rendering: the first render always has `loading: true` and the flag off. The plugin has no provider for handing server-evaluated flags to the hooks. To avoid the flash, evaluate the flag in a server component and pass the result down as a prop.

Every hook returns `loading` and `error` (a message string or `null`) next to the fields below, and takes [`options`](#hook-options) as its last argument.

| Hook | Returns |
| --- | --- |
| `useFeatureFlag(name)` | `isEnabled` and `flag`. Looks at `enabled` only. |
| `useRolloutCheck(name, userId)` | `isInRollout` and `flag` |
| `useVariantSelection(name, userId)` | `variant` (a name or `null`) and `flag` |
| `useSpecificFeatureFlag(name)` | `flag` and `refetch`. Unlike `useFeatureFlag`, it can fetch the flag again, and it reports a missing flag as `flag: null` with an error. |
| `useFeatureFlags(initialFlags)` | `flags` and `refetch`: several flags in one request, disabled ones included. `initialFlags` is an array such as `[{ name: 'new-checkout' }]`. Each object names a flag to fetch, and the hook returns it unchanged while loading, when the flag is missing and when the request fails. |
| `withFeatureFlag(name, Fallback?, options?)(Component)` | A component that renders `Component` when `useFeatureFlag(name).isEnabled` is true, `Fallback` (or nothing) when it is false, and nothing while loading. It ignores the rollout percentage. |

The hooks never throw. A missing flag or a failed request reads as off, except in `useFeatureFlags`, which returns the objects you passed. [docs/client-hooks.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/client-hooks.md) lists what each hook returns in those two cases, when each hook sends a new request, and how many flags one request can carry.

### Hook options

| Option | Default | Description |
| --- | --- | --- |
| `source` | `'collection'` | `'collection'` reads Payload's REST API for the collection. The visitor needs `read` access, `flag` holds the whole flag, and rollout and variant are computed in the browser. `'public'` reads the [public endpoint](#public-endpoint), which computes them on the server. |
| `collectionSlug` | `'feature-flags'` | The collection slug. The hooks cannot see the plugin config, so pass this on every call when you changed the slug with `collectionOverrides.slug`. |
| `apiPath` | `'/api'` | Payload's API route. |
| `serverURL` | the page's origin | Origin of the Payload server. |

The hooks call `fetch` without options, so the browser sends the session cookie only to the page's own origin, and they send no `Authorization` header. With a `serverURL` on another origin the requests are anonymous. Use `source: 'public'` or make `read` access public, and add the page's origin to Payload's `cors` setting. Without the `cors` entry the response carries no `Access-Control-Allow-Origin` header and the browser blocks it.

## Public endpoint

The public endpoint is a route the plugin can add to Payload's REST API. It lets the client hooks work for logged-out visitors while the collection's `read` access stays closed. Turn it on with `payloadFeatureFlags({ publicEndpoint: true })` and call the hooks with `source: 'public'`:

```typescript
const { isInRollout } = useRolloutCheck('new-checkout', userId, { source: 'public' })
const { variant } = useVariantSelection('new-checkout', userId, { source: 'public' })
```

The hooks send requests like this one. `no-such-flag` stands for a name without a flag:

```text
GET /api/feature-flags/evaluate?names=new-checkout,no-such-flag&userId=visitor-8

{
  "flags": {
    "new-checkout": { "name": "new-checkout", "enabled": true, "variant": "one-page", "inRollout": true },
    "no-such-flag": { "name": "no-such-flag", "enabled": false, "variant": null, "inRollout": false }
  }
}
```

- `names` holds the flag names, separated by commas.
- A name that contains a comma goes in a `name` parameter of its own (`?name=a,b&name=c`), which is not split. The hooks pick the form that fits.
- One request takes at most 100 names. Without any name, or with more than 100, the response is `400` with `{ error }`.
- A failed database read gives `500` with `{ error }` and a fixed message.
- `variant` and `inRollout` are only included when `userId` is sent and not empty. They follow the same rules as `getUserVariant` and `isUserInRollout`.
- Every requested name is answered. A name with no flag gets `enabled: false`, the same as a disabled flag, and the endpoint never lists flags.
- The path uses the collection slug: `/api/<slug>/evaluate`.
- The response types are exported as `PublicFeatureFlagsResponse` and `PublicFeatureFlag`.

The endpoint requires no authentication and skips the collection's access rules. Anyone can ask whether a flag they can name is enabled, which also confirms that an enabled flag exists, and anyone can ask for the rollout result and variant of any `userId`. Don't put secrets in flag names. Descriptions, percentages, weights, tags and metadata are never returned.

The plugin applies no rate limit and sets no HTTP caching headers on this endpoint. The endpoint reads the database on every request and does not use the `cache` option, so limit the request rate in your reverse proxy or CDN if that matters to you.

The endpoint is left out, without a warning, when `publicEndpoint` is off, when the [`disabled`](#plugin-options) option is `true` and when `collectionOverrides.endpoints` is `false`. Hooks called with `source: 'public'` then get an error, `Failed to fetch feature flags: 403` for a logged-out visitor and `Failed to fetch feature flags: 404` for a logged-in user, and every flag reads as off. Over HTTP/1.1, which is what a local dev server speaks, the status text follows the code: `403 Forbidden` and `404 Not Found`. The error comes from Payload's route for one document, which takes `evaluate` as a document ID.

## Evaluating flags you fetched yourself

`isUserInRolloutBucket(flagName, userId, rolloutPercentage)` and `selectVariantForUser(flagName, userId, variants)` are the functions the plugin uses internally. They are exported from `@xtr-dev/payload-feature-flags` and from `/client` for flags you fetched some other way, for example from the REST API. Neither function looks at `enabled`, and neither throws. [docs/evaluating-flags-yourself.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/evaluating-flags-yourself.md) has an example and the return values.

`isUserInRolloutBucket` reads a numeric string such as `'20'` as its number. For any other value that is not a number, `null` or `undefined` (`'abc'`, `'20%'`, `''`, `NaN`, `true`) it returns `false` for every user. Only `null` and `undefined` mean that no percentage is set.

## Caching

`cache` is a plugin option. Without it the helpers read the database on every request. With it, for example `payloadFeatureFlags({ cache: true })`, they keep results between requests.

| `cache` value | Effect |
| --- | --- |
| `false` (default) | No cross-request cache. |
| `true` | Next.js `unstable_cache` with the tag `payload-feature-flags`, refreshed at least every 60 seconds. |
| `{ tag?: string, revalidate?: number \| false }` | The same, with your own tag or interval in seconds. `revalidate: false` keeps entries until the tag is cleared. |
| A `FeatureFlagsCache` object | Your own store, such as Redis. See [docs/custom-cache.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/custom-cache.md). |

With `cache` on, the plugin appends `afterChange` and `afterDelete` hooks to the collection, after your own, that clear the whole cache. A flag changed through Payload in the same server process shows on the next request.

Changes those hooks cannot see stay cached until `revalidate` runs out. That covers direct database writes and writes from another process or server instance, such as the Payload CLI, a seed script or a second app instance. With several instances and the default settings, turning a flag off can take up to 60 seconds to reach the other instances. Use `revalidate: false` only when every change goes through Payload in the same process, or clear the tag yourself with `revalidateTag('payload-feature-flags', { expire: 0 })` on Next.js 16 or `revalidateTag('payload-feature-flags')` on Next.js 15.

A script that changes flags while the site is running, such as a seed or `payload run` against the live database, is one of those writes from another process. The script's process has no Next.js cache, so it clears nothing, and the running server keeps its cached flags for up to `revalidate` seconds. The script logs one line about this at debug level, which Payload's default log level hides. If the change has to show sooner, restart the server, or give the site a route handler that calls `revalidateTag` with the cache tag and request that route from the script.

Only the helpers use the cache. The public endpoint, the client hooks and the dashboard always read current data. Outside a Next.js server, for example in a standalone script, `cache: true` has no effect and lookups read the database. Next.js marks `unstable_cache` as unstable, so its behaviour can change between Next.js versions. The plugin is tested with Next.js 16.4.

## Admin dashboard

The dashboard is the plugin's own admin page. It shows the flags in one table with search (name, description, tags), sorting, and inline editing of `enabled` and `rolloutPercentage`. Each name links to Payload's edit form for that flag. It is available in two places:

- At `/admin/feature-flags-overview`, next to Payload's standard list view. The page sits inside the admin panel like Payload's own pages, with the navigation, the header and a breadcrumb, and with a custom `Nav`, `header` or `actions` component if your config sets one. The admin navigation has no link to this page, so open the URL directly or link to it yourself. The path follows Payload's `routes.admin` setting and does not change with the collection slug.
- As the collection's list view, replacing the standard one, when you set `enableCustomListView: true`. The **Feature Flags** link in the admin navigation then opens the dashboard. The table has no button for creating a flag. Create flags at `/admin/collections/feature-flags/create`.

Ticking or unticking **Enabled** saves at once. A number typed into **Rollout %** is saved when you press Enter or leave the field, and Escape puts the stored number back. The field takes a whole number from 0 to 100. Any other text, such as 150 or 12.5, is not saved: the flag keeps its percentage and a message under the field says so. An emptied field is not saved either and shows the stored number again. A flag without a percentage shows 100, which has the same effect. If a save fails, the dashboard shows the error and the field goes back to the stored number.

The dashboard needs a logged-in user with `read` access to the collection, and editing needs `update` access. For a user without `update` access the checkboxes and the **Rollout %** fields are disabled, and a line above the table reads "Your account can view feature flags but cannot change them." If your admin panel already shows such users a notice of its own, leave the line out with `enableReadOnlyNotice: false`. Payload does not redirect a logged-out visitor of `/admin/feature-flags-overview` to the login, so that visitor gets a notice with a link to the login page, without the navigation.

The server reads the list as the logged-in user, under the collection's access rules, and the page holds nothing else. If your `read` rule returns a query, for example the flags of the user's team, the user gets the flags that query matches. Fields that field-level `read` access hides from the user are left out. **Refresh** loads the same list again over the REST API. The `update` rule is applied to the collection as a whole: if it returns a query, the fields of every listed flag are enabled, and saving a flag outside the query fails with an access error.

The dashboard lists the flags in name order. The totals under the table count the listed flags: "Rolling out" counts enabled flags with a rollout below 100, and "A/B Tests" counts flags with at least one variant.

## Use with the Payload MCP plugin

[`@payloadcms/plugin-mcp`](https://payloadcms.com/docs/plugins/mcp) turns a Payload app into an MCP server, so that an AI client such as Claude can work with its data. The entry point `@xtr-dev/payload-feature-flags/mcp` gives that plugin the flags collection with a description written for a model, three tools that answer questions about flags, and, when you ask for them, three tools that change a flag.

It needs `@payloadcms/plugin-mcp` 3.88.0 or newer and `zod` (3.25 or newer, or 4). Both are optional peer dependencies: an app that does not import `/mcp` needs neither.

```bash
pnpm add @payloadcms/plugin-mcp zod
```

Install the release of `@payloadcms/plugin-mcp` with the same version number as your `payload`. Each release of it accepts exactly that Payload version.

```typescript
import { mcpPlugin } from '@payloadcms/plugin-mcp'
import { payloadFeatureFlags } from '@xtr-dev/payload-feature-flags'
import { featureFlagsMcp } from '@xtr-dev/payload-feature-flags/mcp'

export default buildConfig({
  plugins: [
    payloadFeatureFlags(),
    mcpPlugin(featureFlagsMcp()),
  ],
})
```

`featureFlagsMcp()` returns options for `mcpPlugin`: `collections` with the flags collection, and `mcp.tools`. To add your own options or the pieces of another plugin, merge them with `mergeMcp` from the same entry point:

```typescript
import { featureFlagsMcp, mergeMcp } from '@xtr-dev/payload-feature-flags/mcp'

mcpPlugin(
  mergeMcp(featureFlagsMcp(), {
    collections: { posts: { enabled: { find: true } } },
    mcp: { serverOptions: { serverInfo: { name: 'My app', version: '1.0.0' } } },
  }),
)
```

The MCP server is at `POST /api/mcp`. A client connects with an API key from the **MCP > API Keys** collection that the MCP plugin adds to the admin panel, sent as `Authorization: Bearer <key>`.

Without options, nothing can change a flag over MCP. You get these three tools and `findFeatureFlags`, the MCP plugin's own find tool for the collection:

| Tool | What it does |
| --- | --- |
| `featureFlags_list` | Lists flags with their state. Filters: `enabled`, `tag`, `hasRollout` (a percentage below 100), `hasVariants`. |
| `featureFlags_evaluate` | For one flag and one user ID: `enabled`, `inRollout` and `variant`, the answers of `isFeatureEnabled`, `isUserInRollout` and `getUserVariant`. |
| `featureFlags_explain` | The same answers with the reason for each: the flag is switched off, no user ID was given, the user's bucket is outside the percentage, the flag has no variants. |

### Write tools

`write` adds tools that change a flag. `true` adds all three, and a list adds the ones it names:

```typescript
featureFlagsMcp({ write: true })
featureFlagsMcp({ write: ['setEnabled', 'setRollout'] })
```

| Tool | What it changes |
| --- | --- |
| `featureFlags_setEnabled` | Switches one flag on or off. |
| `featureFlags_setRollout` | Sets the rollout percentage of one flag, 0 to 100. |
| `featureFlags_setVariants` | Replaces the variants of one flag. The weights may total at most 100. |

Before you turn them on: the MCP plugin ticks every custom tool on an API key by default. A write tool you add is available to every key created afterwards, and also to the keys that already exist, until someone unticks its box on that key. Open your keys after adding a write tool. Whether a call then succeeds is decided by the collection's `update` access for the key's owner.

The MCP plugin's general tools for the collection, `updateFeatureFlags`, `createFeatureFlags` and `deleteFeatureFlags`, are off as well. `updateFeatureFlags` takes any field and also a query, and then changes every flag that the query matches in one call, so prefer the three tools above for a model. To offer a general tool anyway, name it: `featureFlagsMcp({ operations: { update: true } })`. Their boxes on a key start unticked.

### Access and API keys

An API key acts as the user who owns it. Every tool reads and writes as that user, with the access rules, field-level access, validation and hooks of the flags collection, so a key can see and change what its owner can over the REST API and nothing else. A flag the owner may not read is answered like a flag that does not exist.

Each API key has a checkbox per tool and per collection operation. A tool that is not ticked is neither listed nor callable with that key. The boxes of the `featureFlags_...` tools start ticked, on new keys and on existing ones, and the boxes of the collection's operations (**Find**, **Update**) start unticked.

To leave a read tool out for every key, pass `featureFlagsMcp({ tools: { explain: false } })`.

[docs/mcp.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/mcp.md) has every option, the arguments and output of each tool, the error codes and the limits.

## Reference

### Plugin options

All options are optional.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `defaultValue` | `boolean` | `false` | Initial value of `enabled` for a new flag. |
| `enableRollouts` | `boolean` | `true` | Add the `rolloutPercentage` field. When `false`, `isUserInRollout` returns `true` for every enabled flag. |
| `enableVariants` | `boolean` | `true` | Add the `variants` field. When `false`, `getUserVariant` returns `null`. |
| `enableCustomListView` | `boolean` | `false` | Replace the collection's list view with the [dashboard](#admin-dashboard), which has no button for creating a flag. No effect while `disabled` is `true`. |
| `enableReadOnlyNotice` | `boolean` | `true` | Show the line "Your account can view feature flags but cannot change them." on the [dashboard](#admin-dashboard) to a user without `update` access. Set it to `false` when your admin panel has its own read-only notice. |
| `publicEndpoint` | `boolean` | `false` | Add `GET /api/<slug>/evaluate`. See [Public endpoint](#public-endpoint). |
| `cache` | `boolean`, options or cache object | `false` | Cache the helpers across requests. See [Caching](#caching). |
| `collectionOverrides` | `CollectionOverrides` | | Changes to the collection, such as its slug, fields and access rules. |
| `disabled` | `boolean` | `false` | Does not turn flags off. Leaves out the plugin's admin pages and the public endpoint, and keeps the collection. |

`disabled: true` does not turn flags off. To turn a flag off, untick **Enabled** on it. The option leaves out the `/admin/feature-flags-overview` page, the custom list view and the public endpoint, and keeps the collection. The helpers, the client hooks with `source: 'collection'` and the cache keep working, and the database schema stays the same, so no migration is needed. Taking the plugin out of `plugins` would instead remove the collection from the schema.

Changing `enableRollouts`, `enableVariants`, the slug or the fields changes the database schema, so Postgres and SQLite need a new migration.

`collectionOverrides` accepts any Payload `CollectionConfig` property:

- `slug` replaces the default `feature-flags`. The helpers and the dashboard follow it. The client hooks need `collectionSlug` on every call (`useFeatureFlag('new-checkout', { collectionSlug: 'my-feature-flags' })`), and the REST and public endpoint paths change with it.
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
| `rolloutPercentage` | number, 0 to 100 | Defaults to 100. Empty means everyone, 0 means nobody. Saving a value that is not a number fails with a validation error. |
| `variants` | array of `name` (text, required), `weight` (number 0 to 100, required), `metadata` (JSON) | Weights may total at most 100. [Bucketing](#bucketing) says what happens when they total less. |
| `tags` | array of `tag` (text) | Used by `getFeatureFlagsByTag` and the dashboard's search. |
| `metadata` | JSON | Free-form data for your own code. The plugin does not read it. |

In the admin edit form, `rolloutPercentage` and `variants` are only shown while **Enabled** is ticked.

The collection is a normal Payload collection, so the REST and GraphQL APIs and the Local API work on it and follow its access rules.

### Entry points

| Import path | Exports |
| --- | --- |
| `@xtr-dev/payload-feature-flags` | `payloadFeatureFlags`, `isUserInRolloutBucket`, `selectVariantForUser`, `createNextCache` and `DEFAULT_CACHE_TAG` (both described in [docs/custom-cache.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/custom-cache.md)), and the types |
| `@xtr-dev/payload-feature-flags/rsc` | The [helpers](#reading-flags-on-the-server) |
| `@xtr-dev/payload-feature-flags/client` | The [client hooks](#reading-flags-in-client-components), `withFeatureFlag`, `isUserInRolloutBucket`, `selectVariantForUser` |
| `@xtr-dev/payload-feature-flags/mcp` | `featureFlagsMcp` and `mergeMcp`, for [`@payloadcms/plugin-mcp`](#use-with-the-payload-mcp-plugin). The only entry point that needs `zod` and the MCP plugin installed. |
| `@xtr-dev/payload-feature-flags/views` | The dashboard components. Payload loads them through the import map. Your code does not import them. |

### Types

`FeatureFlag` is what the helpers and client hooks return. It is exported from `@xtr-dev/payload-feature-flags`, `/rsc` and `/client`. Empty optional fields are `undefined`, never `null`.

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

For documents you read yourself with `payload.find` or the REST API, the package exports `FeatureFlagDocument`. [docs/evaluating-flags-yourself.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/evaluating-flags-yourself.md#document-types) describes it, and says which type to use for fields you added through `collectionOverrides.fields`.

## Limits and caveats

- A flag has one value per database. Environments that share a database share flags, and the plugin has no export or sync for copying flags from one database to another.
- CI tests the plugin on SQLite only. The suite was run by hand on Postgres 16 (`@payloadcms/db-postgres` 3.94.2), where all tests pass, and on MongoDB 7 (`@payloadcms/db-mongodb` 3.94.2), where all pass except one that expects `null` for a field that was never set. MongoDB leaves such a field out of the document. The helpers and hooks handle both.
- Flag names are plain strings. There are no typed flag names, and a misspelled name reads as off.
- There is no built-in way to override a flag in tests or local development. Create or update the flag document instead, for example `payload.create({ collection: 'feature-flags', data: { name: 'new-checkout', enabled: true } })`.
- `getAllFeatureFlags`, `getFeatureFlagsByTag`, `useFeatureFlags` and the dashboard each read at most 1000 flags and leave out the rest without an error.
- The collection keeps no history of flag changes unless you turn on `versions` through `collectionOverrides`.
- With `cache` on, a flag changed before Next.js has served its first request, such as in `onInit`, does not clear the cache. The plugin logs one line at debug level and the cached values stay until `revalidate` runs out. Changes made later outside a request, for example from a Payload job, do clear it.
- The field descriptions and the dashboard are in English only.

## Troubleshooting

- **The dashboard or list view shows a missing component error.** Run `payload generate:importmap`.
- **The client hooks return `Failed to fetch feature flags: 403`, or flags are always off for logged-out visitors.** The visitor has no `read` access. Over HTTP/1.1 the error reads `403 Forbidden`. See [Access control](#access-control).
- **A flag with a rollout percentage is on for everyone.** `isFeatureEnabled` and `useFeatureFlag` ignore the percentage. Use `isUserInRollout` or `useRolloutCheck`.
- **A page keeps showing a flag's old value.** The page is prerendered. See [Static rendering](#static-rendering). With `cache` on, a change from outside the app process shows after `revalidate` seconds. See [Caching](#caching).
- **Creating or changing a flag over the API returns `403 Forbidden`.** Writes need a user of the admin auth collection. See [Access control](#access-control).
- **The database reports a missing `feature_flags` table.** Create and run a migration. See [Quick start](#quick-start), step 4.

## Upgrading

[UPGRADING.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/UPGRADING.md) says what to change for each version, and the [changelog](https://github.com/xtr-dev/payload-feature-flags/blob/main/CHANGELOG.md) lists every change.

The latest breaking change is in 0.4.0: creating, changing and deleting flags is limited to users of the admin auth collection. Before 0.4.0 any logged-in user of any auth collection could do it. UPGRADING.md has the snippet that restores the old behaviour.

## Development

`pnpm install`, then `pnpm dev` for the demo app (SQLite, described in [dev/README.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/dev/README.md)), `pnpm test`, `pnpm lint` and `pnpm build`.

## License

MIT. Report bugs and ask questions in the [issue tracker](https://github.com/xtr-dev/payload-feature-flags/issues).
