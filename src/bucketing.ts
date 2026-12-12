/**
 * Deterministic user bucketing for rollouts and A/B variants.
 *
 * This module is shared by the RSC helpers, the public evaluate endpoint and
 * the client hooks, so a user gets the same answer from all three. It has no
 * imports and is safe to bundle for the browser.
 *
 * Each flag buckets users independently: the hashed key includes the flag
 * name, so being inside one flag's rollout says nothing about another flag's.
 * Rollout and variant selection of the same flag also use different keys, so
 * a 50% rollout combined with a 50/50 split does not put every rolled-out user
 * in the first variant.
 */

/** FNV-1a (32 bit) followed by MurmurHash3's finalizer, as an unsigned 32-bit int. */
function hash32(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  // The finalizer mixes every input bit into the low bits, so keys that differ
  // only in their last character (user ids '1', '2', '3') land in unrelated buckets.
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85ebca6b)
  hash ^= hash >>> 13
  hash = Math.imul(hash, 0xc2b2ae35)
  hash ^= hash >>> 16
  return hash >>> 0
}

/**
 * Bucket 0-99 that decides whether `userId` is inside the rollout of `flagName`.
 *
 * @internal Exported for the tests in dev/; no entry point re-exports it.
 */
export function getRolloutBucket(flagName: string, userId: string): number {
  return hash32(`${flagName}:${userId}`) % 100
}

/** Bucket 0-99 that decides which variant of `flagName` `userId` gets. */
function getVariantBucket(flagName: string, userId: string): number {
  return hash32(`${flagName}:variant:${userId}`) % 100
}

/**
 * Reads a rollout percentage that may come from outside Payload (a JSON body,
 * a query string, a spreadsheet export) and so may not be a number.
 *
 * - `null` and `undefined` give `'unset'`: no percentage was configured.
 * - A number, or a string that holds nothing but a number (`'20'`, `' 12.5 '`),
 *   gives that number. Strings are accepted because that is how a percentage
 *   arrives from a form field or a URL, and the intent is unambiguous.
 * - Everything else (`'abc'`, `'20%'`, `''`, `NaN`, booleans, objects, arrays)
 *   gives `'invalid'`: a value was configured, but it cannot be read.
 *
 * The three outcomes are kept apart because they must not be confused by the
 * caller: "unset" opens a flag to everyone, and an unreadable value must not.
 */
export function readRolloutPercentage(value: unknown): 'invalid' | 'unset' | number {
  if (value === null || value === undefined) {
    return 'unset'
  }
  if (typeof value === 'number') {
    return Number.isNaN(value) ? 'invalid' : value
  }
  // Number('') and Number('  ') are 0, which would read a blank string as
  // "nobody" by accident instead of by decision, so blank is excluded first.
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isNaN(parsed) ? 'invalid' : parsed
  }
  return 'invalid'
}

/**
 * Whether `userId` is inside the rollout of an enabled flag. A missing
 * percentage (null or undefined) means no gradual rollout, so everyone is in;
 * 0 means nobody is. A numeric string counts as its number.
 *
 * A percentage that cannot be read as a number puts nobody in. Letting
 * everyone in instead would turn a typo or a wrongly typed value into a full
 * launch of a feature that was meant to reach a few users, while keeping
 * everyone out only delays it. It also matches the rest of the plugin, where a
 * flag that cannot be evaluated reads as off and nothing throws.
 */
export function isUserInRolloutBucket(flagName: string, userId: string, rolloutPercentage: unknown): boolean {
  const percentage = readRolloutPercentage(rolloutPercentage)
  if (percentage === 'unset') {
    return true
  }
  if (percentage === 'invalid') {
    return false
  }
  if (percentage >= 100) {
    return true
  }
  if (percentage <= 0) {
    return false
  }
  return getRolloutBucket(flagName, userId) < percentage
}

/**
 * Picks a variant by weight (weights are percentages). When the weights add up
 * to less than 100, users in the remaining buckets get the first variant.
 */
export function selectVariantForUser(flagName: string, userId: string, variants: unknown): null | string {
  if (!Array.isArray(variants) || variants.length === 0) {
    return null
  }

  const bucket = getVariantBucket(flagName, userId)
  let cumulative = 0
  for (const variant of variants as Array<{ name?: unknown; weight?: unknown }>) {
    cumulative += typeof variant?.weight === 'number' ? variant.weight : 0
    if (bucket < cumulative) {
      return typeof variant.name === 'string' ? variant.name : null
    }
  }

  const first = (variants[0] as { name?: unknown } | undefined)?.name
  return typeof first === 'string' ? first : null
}
