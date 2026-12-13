# Evaluating flags you fetched yourself

`isUserInRolloutBucket` and `selectVariantForUser` are the functions the plugin's helpers, client hooks and public endpoint use to place a user in a rollout and to pick a variant. They are exported from `@xtr-dev/payload-feature-flags` and from `@xtr-dev/payload-feature-flags/client`, for flags you fetched some other way than through the plugin, for example from Payload's REST API:

```typescript
import { isUserInRolloutBucket, selectVariantForUser } from '@xtr-dev/payload-feature-flags/client'

// In the browser, for a visitor with `read` access to the collection.
// `userId` is any string that stays the same for one user.
const { docs } = await fetch('/api/feature-flags?where[name][equals]=new-checkout').then((r) => r.json())
const flag = docs[0]

const inRollout = flag?.enabled && isUserInRolloutBucket(flag.name, userId, flag.rolloutPercentage)
const variant = flag?.enabled ? selectVariantForUser(flag.name, userId, flag.variants) : null
```

Neither function looks at `enabled`, which is why the example checks it first. Neither throws.

| Function | Returns |
| --- | --- |
| `isUserInRolloutBucket(flagName, userId, rolloutPercentage)` | `false` when `userId` is an empty string, `null` or `undefined`, at any percentage. Otherwise `true` when `rolloutPercentage` is `null`, `undefined` or 100 or more, `false` when it is 0 or less, and in between whether the user's rollout bucket is below the percentage. |
| `selectVariantForUser(flagName, userId, variants)` | The variant name. `null` when `userId` is an empty string, `null` or `undefined`, and when `variants` is empty or not an array. When the weights total less than 100, users in the remaining buckets get the first variant. |

An empty `userId` means that there is no user, as it does for the helpers, the hooks and the public endpoint. The README section [The user ID](https://github.com/xtr-dev/payload-feature-flags#the-user-id) says which values count as an ID.

`isUserInRolloutBucket` reads a string that holds only a number, such as `'20'` or `' 12.5 '`, as that number. For any other value that is not a number, `null` or `undefined` it returns `false` for every user: `'abc'`, `'20%'`, an empty string, `NaN`, a boolean, an object or an array. Payload returns the field as a number or `null` (on Postgres also `NaN`, for a flag saved from text by version 0.4.0 or earlier), so this mostly matters for a percentage from another source.

## Document types

`FeatureFlagDocument`, exported from `@xtr-dev/payload-feature-flags`, is a document as Payload stores and returns it (`payload.find`, the REST API, collection hooks). It has the fields of the README's [`FeatureFlag`](https://github.com/xtr-dev/payload-feature-flags#types) type plus `id`, `createdAt` and `updatedAt`, and its array rows carry an `id`. An empty optional field is `null` on SQLite and Postgres. On MongoDB a field that was never set is missing from the document. `doc.rolloutPercentage ?? 100` covers both.

Neither type includes fields added through `collectionOverrides.fields`. For those, use the type Payload generates for the collection in your `payload-types.ts`. With the default slug that type is also called `FeatureFlag`, so rename one of the two when a file imports both (`import type { FeatureFlag as FlagDocument } from './payload-types'`). The generated type is assignable to `FeatureFlagDocument`.

## Bucketing

The README section [Bucketing](https://github.com/xtr-dev/payload-feature-flags#bucketing) describes how buckets are computed.
