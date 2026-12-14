# How a flag is evaluated

A flag has an on/off state, an optional rollout percentage, which is the share of users who get the flag, and optional variants. A variant is a named alternative with a weight, such as `two-step` and `one-page` for a checkout. The plugin assigns users to rollouts and variants by hashing the flag name and a user ID you pass, so the same user always gets the same result.

You read flags with server functions, or with React hooks in client components, and the plugin adds a dashboard page to the admin panel.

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

## Results for missing flags and failures

| Situation | `isFeatureEnabled` | `isUserInRollout` | `getUserVariant` |
| --- | --- | --- | --- |
| Flag is disabled | `false` | `false` | `null` |
| No flag with that name | `false` | `false` | `null` |
| The database lookup fails | `false` | `false` | `null` |
| Enabled, rollout empty or 100 | `true` | `true` | a variant, or `null` when the flag has none |
| Enabled, rollout 10 | `true` | `true` for about 10% of user IDs | a variant, or `null` when the flag has none |
| Enabled, rollout 0 | `true` | `false` | a variant, or `null` when the flag has none |
| Enabled, called without a user ID | `true` | `false`, also when the rollout is empty or 100 | `null` |

The helpers never throw. A failed lookup is logged with `console.error` and then reads the same as a flag that is off, so a database outage turns every flag off.

The helpers take no default value, and a missing flag cannot be told apart from a failed lookup. For a flag that guards existing behaviour, choose the name so that off is the safe state: with a flag named `legacy-export`, an outage removes the export, and with `disable-legacy-export` the export stays.

## The user ID

The plugin only hashes `userId` and does not look it up. Use a Payload user ID, a session ID, or an ID from a cookie. With more than one auth collection, prefix the user ID with the collection slug, because the IDs of different collections overlap.

An empty string, `null` and `undefined` mean that there is no user, and the plugin does not hash them. `isUserInRollout` and `useRolloutCheck` then answer `false`, also for a flag whose rollout is empty or 100, and `getUserVariant` and `useVariantSelection` answer `null`.

The [public endpoint](public-endpoint.md), an optional route that evaluates flags on the server for the client hooks, leaves `variant` and `inRollout` out of its response when `userId` is missing or empty. To show a feature to visitors without an ID, check `isFeatureEnabled`, or give them an ID in a cookie, as in step 3 of [Rollouts and variants](rollouts-and-variants.md).

Any other string is an ID, including one that holds only spaces, and it is hashed exactly as passed, without trimming. A number is hashed as its decimal string, so `0` and `'0'` are the same user.

## Bucketing

A bucket is a number from 0 to 99 that the plugin derives from the flag name and the user ID with a fixed hash (FNV-1a followed by the MurmurHash3 finalizer). The helpers, the public endpoint and the client hooks share this code, so they give the same answer for the same flag and user.

Within one version of the plugin the bucket depends on the flag name and the user ID only. Across versions the bucket can change. The hash changed once, in 0.2.0, which gave every user a new bucket, and no test pins the bucket values. Read [UPGRADING.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/UPGRADING.md) before you upgrade while an experiment runs.

- A user is inside the rollout when their rollout bucket is below `rolloutPercentage`. Raising the percentage from 10 to 20 keeps the first 10% in and adds more users. Lowering it removes users.
- Each flag has its own buckets, and the variant bucket uses a different hash key from the rollout bucket. Being in one flag's rollout says nothing about another flag, or about the variant.
- The plugin picks a variant by walking the list in order and adding up weights. With `two-step: 50, one-page: 50`, buckets 0 to 49 get `two-step` and 50 to 99 get `one-page`. Changing weights or reordering variants moves the boundaries, so some users change variant.
- When the weights total less than 100, users in the remaining buckets get the first variant: with weights `30` and `30`, `two-step` gets 70% of users. Saving a flag whose weights total more than 100, or with a negative weight, fails with a validation error.
- Buckets are whole numbers, so a fraction rounds up: a percentage of 12.5 covers buckets 0 to 12, which is 13%.
- Renaming a flag gives every user a new bucket.
