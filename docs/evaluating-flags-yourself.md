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
| `isUserInRolloutBucket(flagName, userId, rolloutPercentage)` | `true` when `rolloutPercentage` is `null`, `undefined` or 100 or more. `false` when it is 0 or less. Otherwise whether the user's rollout bucket is below the percentage. |
| `selectVariantForUser(flagName, userId, variants)` | The variant name, or `null` when `variants` is empty or not an array. When the weights total less than 100, users in the remaining buckets get the first variant. |

`isUserInRolloutBucket` also returns `true`, for every user, when `rolloutPercentage` is not a number, such as the string `'20'` or `NaN`. Payload returns the field as a number or `null`. Convert a value from any other source to a number first.

The README section [Bucketing](https://github.com/xtr-dev/payload-feature-flags#bucketing) describes how buckets are computed.
