# Client hooks: requests, failures, fallback values and limits

Details of the React hooks from `@xtr-dev/payload-feature-flags/client` that the README section [Reading flags in client components](https://github.com/xtr-dev/payload-feature-flags#reading-flags-in-client-components) leaves out. `source` is the hook option that chooses between Payload's REST API (`'collection'`, the default) and the plugin's public endpoint (`'public'`).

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
