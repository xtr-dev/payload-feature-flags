# Client hooks: requests, fallback values and limits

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

With `source: 'collection'` the browser holds the whole flag, so a new `userId` is evaluated there without a request. With `source: 'public'` the server evaluates the flag, so a new `userId` needs a new request.

After a change of name, `userId` or options, the single-flag hooks return `loading: true` and the values of a flag that is off until the answer arrives, and `useFeatureFlags` returns the objects you passed. They do not keep showing the result for the previous name or user.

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
