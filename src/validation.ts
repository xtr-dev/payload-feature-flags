import type { Validate } from 'payload'

/**
 * Slack for floating-point addition: 33.3 + 33.3 + 33.4 is a hair above 100
 * in binary floating point and must still count as 100.
 */
const TOTAL_TOLERANCE = 1e-9

const weightsOf = (rows: unknown): null | number[] =>
  Array.isArray(rows)
    ? rows.map((row) => {
        const weight = (row as { weight?: unknown } | null)?.weight
        return typeof weight === 'number' ? weight : 0
      })
    : null

/**
 * Validation for the `variants` array: the weights are percentages of the 100
 * buckets users are hashed into, so a total above 100 leaves the variants past
 * the 100 mark without any bucket. Such a list is rejected.
 *
 * A total below 100 is allowed: the remaining buckets go to the first variant
 * (see `selectVariantForUser`), which is a usable way to write "10% get B,
 * everyone else gets A".
 *
 * A flag saved before this check existed may already hold weights above 100.
 * It must stay possible to change that flag's other fields, above all to
 * switch it on or off, without first repairing the weights, so the check is
 * skipped when the weights are the ones already stored. Payload passes the
 * stored rows as `previousValue` on the server. The admin form passes
 * something else there (a row count), so the form does show the error.
 *
 * A negative weight is rejected by the `min: 0` of the weight field itself.
 */
export const validateVariantWeights: Validate<unknown[]> = (value, { previousValue }) => {
  const weights = weightsOf(value)
  if (!weights) {
    return true
  }

  const total = weights.reduce((sum, weight) => sum + weight, 0)
  if (total <= 100 + TOTAL_TOLERANCE) {
    return true
  }

  const storedWeights = weightsOf(previousValue)
  if (storedWeights && storedWeights.length === weights.length && storedWeights.every((weight, index) => weight === weights[index])) {
    return true
  }

  // Rounded for the message only, so floating-point noise is not shown.
  const shownTotal = Math.round(total * 100) / 100
  return `Variant weights are percentages and add up to ${shownTotal}. Lower them to a total of 100 or less.`
}
