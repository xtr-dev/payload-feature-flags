# Reading flags in client components

The client hooks are React hooks exported from `@xtr-dev/payload-feature-flags/client`. They fetch flags over HTTP from the browser. With the default access rules they only work for logged-in users, so read [Access control](access-control.md) first.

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

Each hook call sends its own request when the component mounts, so the example above sends two. The hooks do not share results or poll, and they use the REST API, not GraphQL.

Nothing is fetched during server rendering: the first render always has `loading: true` and the flag off. The plugin has no provider for handing server-evaluated flags to the hooks. To avoid the flash, evaluate the flag in a server component and pass the result down as a prop.

Every hook returns `loading` and `error` (a message string or `null`) next to the fields below, and takes [`options`](#hook-options) as its last argument.

| Hook | Returns |
| --- | --- |
| `useFeatureFlag(name)` | `isEnabled` and `flag`. Looks at `enabled` only. |
| `useRolloutCheck(name, userId)` | `isInRollout` and `flag` |
| `useVariantSelection(name, userId)` | `variant` (a name or `null`) and `flag` |
| `useSpecificFeatureFlag(name)` | `flag` and `refetch`. Unlike `useFeatureFlag`, it can fetch the flag again, and it reports a missing flag as `flag: null` with an error. |
| `useFeatureFlags(initialFlags)` | `flags` and `refetch`: several flags in one request, disabled ones included. `initialFlags` is an array such as `[{ name: 'new-checkout' }]`. Each object names a flag to fetch, and the hook returns it unchanged while loading, when the flag is missing and when the request fails. |
| `withFeatureFlag(name, Fallback?, options?)(Component)` | A component that renders `Component` when `useFeatureFlag(name).isEnabled` is true, `Fallback` (or nothing) when it is false, and nothing while loading. It ignores the rollout percentage. |

The hooks never throw. A missing flag or a failed request reads as off, except in `useFeatureFlags`, which returns the objects you passed. The sections below list what each hook returns in those two cases, when each hook sends a new request, and how many flags one request can carry.

## Hook options

| Option | Default | Description |
| --- | --- | --- |
| `source` | `'collection'` | `'collection'` reads Payload's REST API for the collection. The visitor needs `read` access, `flag` holds the whole flag, and rollout and variant are computed in the browser. `'public'` reads the [public endpoint](public-endpoint.md), which computes them on the server. |
| `collectionSlug` | `'feature-flags'` | The collection slug. The hooks cannot see the plugin config, so pass this on every call when you changed the slug with `collectionOverrides.slug`. |
| `apiPath` | `'/api'` | Payload's API route. |
| `serverURL` | the page's origin | Origin of the Payload server. |

The hooks call `fetch` without options, so the browser sends the session cookie only to the page's own origin, and they send no `Authorization` header. With a `serverURL` on another origin the requests are anonymous. Use `source: 'public'` or make `read` access public, and add the page's origin to Payload's `cors` setting. Without the `cors` entry the response carries no `Access-Control-Allow-Origin` header and the browser blocks it.

## When a hook sends a request

Every hook sends one request when the component mounts, and a new one when any of its options changes. Apart from that:

| Hook | Sends a new request when |
| --- | --- |
| `useFeatureFlag(name)` | `name` changes |
| `useRolloutCheck(name, userId)`, `useVariantSelection(name, userId)` | `name` changes. With `source: 'public'`, also when `userId` changes. |
| `useSpecificFeatureFlag(name)` | `name` changes, or you call `refetch()` |
| `useFeatureFlags(initialFlags)` | The list of names changes, or you call `refetch()` |
| `withFeatureFlag(name, ...)` | Never. `name` is fixed when the component is created. |

With `source: 'collection'` the browser holds the whole flag, so a new `userId` is evaluated there without a request. With `source: 'public'` the server evaluates the flag, so a new `userId` needs a new request. An empty string, `null` and `undefined` are one value here, no user: the request then carries no `userId`, and changing between them sends no request.

After a change of name, `userId` or options, the single-flag hooks return `loading: true` and the values of a flag that is off until the answer arrives, and `useFeatureFlags` returns the objects you passed. They do not keep showing the result for the previous name or user.

## Missing flags and failed requests

The hooks never throw. What they return when there is no flag with that name, or when the request fails:

| Hook | Flag not found | Request failed |
| --- | --- | --- |
| `useFeatureFlag` | `isEnabled: false`, `flag: { name }` without an `enabled` field, `error: null` | The same values, with the message in `error` |
| `useRolloutCheck` | `isInRollout: false`, `flag: null`, `error: "Feature flag '<name>' not found"` | `isInRollout: false`, `flag: null`, the message in `error` |
| `useVariantSelection` | `variant: null`, `flag: null`, the same error | `variant: null`, `flag: null`, the message in `error` |
| `useSpecificFeatureFlag` | `flag: null`, the same error | `flag: null`, the message in `error` |
| `useFeatureFlags` | The object you passed for that name, `error: null` | The objects you passed, the message in `error` |
| `withFeatureFlag` | Renders `Fallback` | Renders `Fallback` |

The "Flag not found" column is for `source: 'collection'`. With `source: 'public'` a flag that does not exist reads as disabled in every hook, without an error, and `flag` holds `name` and `enabled` only.

## `useFeatureFlags`

`useFeatureFlags` takes an array of objects with at least a `name`, such as `[{ name: 'new-checkout' }, { name: 'new-banner', enabled: true }]`, and returns `flags` in the same order.

- The other fields you pass are fallback values. The hook returns the object you passed while the request is loading, when no flag has that name and when the request fails. In the example, `new-banner` reads as enabled in those three cases.
- Passing a new array with the same names sends no request, so an array literal in the component body is fine.
- An empty array sends no request.
- `useFeatureFlags` takes no `userId`. With `source: 'public'` each flag has `name` and `enabled` only, without a rollout result or variant.

The other hooks take no fallback value: while loading and after a failure the flag is off.

## Limits

- With `source: 'collection'`, `useFeatureFlags` reads at most 1000 flags in one request.
- With `source: 'public'`, one request takes at most 100 names. `useFeatureFlags` with more names gets the endpoint's `400` response, so it sets `error` and returns the objects you passed.
