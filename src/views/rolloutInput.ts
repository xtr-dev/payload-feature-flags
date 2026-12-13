/** What the text typed into the dashboard's Rollout % field stands for. */
export type RolloutInputResult =
  | { kind: 'empty' }
  | { kind: 'invalid' }
  | { kind: 'value'; value: number }

/**
 * Reads the text of the dashboard's Rollout % field once the admin commits it.
 *
 * Only a whole number from 0 to 100 is a value. Anything else is reported as
 * `'invalid'` so the dashboard can say so instead of saving a number the admin
 * did not type: clamping 150 to 100 or rounding 12.5 to 13 would change who
 * gets a live flag without a word. Decimals are refused because users are
 * hashed into 100 whole buckets, so 12.5 could only ever act as 13.
 *
 * A blank field is `'empty'`, not 0: 0 means "nobody", and an admin who clears
 * the field and moves on has not asked to switch the flag off for everyone.
 */
export function parseRolloutInput(text: string): RolloutInputResult {
  const trimmed = text.trim()
  if (trimmed === '') {
    return { kind: 'empty' }
  }
  // Digits only, which also keeps out a sign, an exponent ("1e2") and a
  // decimal point or comma.
  if (!/^\d+$/.test(trimmed)) {
    return { kind: 'invalid' }
  }
  const value = Number(trimmed)
  return value <= 100 ? { kind: 'value', value } : { kind: 'invalid' }
}
