import type { CollectionBeforeChangeHook, NumberFieldSingleValidation, Validate } from 'payload'

import { ValidationError } from 'payload'
import { number as validateNumber } from 'payload/shared'

import { readRolloutPercentage } from './bucketing.js'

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

/**
 * Validation for the `rolloutPercentage` field: Payload's own number check
 * (which enforces the field's `min` and `max`), preceded by a check that the
 * value is a number at all.
 *
 * Payload's check alone lets text through. Before validating, Payload converts
 * a string sent for a number field with `parseFloat`, so `'abc'` arrives here
 * as `NaN`, and its number check treats `NaN` as an empty optional field. The
 * save then succeeds: SQLite stores `NULL`, which this plugin reads as "no
 * gradual rollout", so a typo in an API call would open the flag to every
 * user, and Postgres stores `NaN` in its numeric column. Booleans, objects and
 * arrays are refused for the same reason: none of them is a percentage, and
 * Payload would pass some of them on to the database.
 *
 * An empty value (`null`, `undefined`, or a blank string from a form) stays
 * valid, because clearing the field is how a flag is set to reach everyone.
 *
 * A document can already hold an unreadable value where the database allows
 * it (a Postgres numeric column can hold `NaN`, saved before this check
 * existed). Payload validates every field on every update,
 * so refusing that stored value would block switching such a flag off until
 * its percentage is repaired. The check is therefore skipped when the value is
 * the one already stored, which Payload passes as `previousValue` on the
 * server.
 */
export const validateRolloutPercentage: NumberFieldSingleValidation = (value, options) => {
  const incoming: unknown = value

  if (typeof incoming === 'string' && incoming.trim() === '') {
    return true
  }

  if (readRolloutPercentage(incoming) === 'invalid') {
    return Object.is(incoming, options.previousValue)
      ? true
      : 'Rollout percentage must be a number from 0 to 100. Leave it empty to include every user.'
  }

  return validateNumber(value, options)
}

type HiddenFieldsHookOptions = {
  rollouts: boolean
  variants: boolean
}

/**
 * Collection `beforeChange` hook that validates `rolloutPercentage` and
 * `variants` while a flag is switched off.
 *
 * Both fields are only shown in the admin panel for an enabled flag
 * (`admin.condition`), and Payload skips a field's validation, and that of
 * every field inside it, while its condition is false. Without this hook a
 * switched-off flag could be saved through the REST API, the Local API or the
 * MCP tools with weights above 100, a percentage of 150 or text for the
 * percentage, and those values would take effect as soon as the flag is
 * switched on. For an enabled flag Payload runs the field validations itself,
 * so the hook does nothing then.
 *
 * Only the fields sent in the request are checked, as Payload does, and a
 * value equal to the stored one passes, so a flag saved before these checks
 * can still be changed.
 */
export const createValidateWhileSwitchedOffHook =
  ({ rollouts, variants }: HiddenFieldsHookOptions): CollectionBeforeChangeHook =>
  async ({ collection, data, originalDoc, req }) => {
    const enabled = 'enabled' in data ? data.enabled : originalDoc?.enabled
    if (enabled === true) {
      return data
    }

    const errors: Array<{ message: string; path: string }> = []

    if (rollouts && 'rolloutPercentage' in data) {
      const result = await validateRolloutPercentage(data.rolloutPercentage, {
        max: 100,
        min: 0,
        previousValue: originalDoc?.rolloutPercentage,
        req,
        required: false,
      } as Parameters<typeof validateRolloutPercentage>[1])
      if (result !== true) {
        errors.push({ message: result, path: 'rolloutPercentage' })
      }
    }

    if (variants && Array.isArray(data.variants)) {
      const rows = data.variants as Array<null | Record<string, unknown>>
      rows.forEach((row, index) => {
        const name = row?.name
        if (typeof name !== 'string' || name.trim() === '') {
          errors.push({ message: 'Each variant needs a name.', path: `variants.${index}.name` })
        }
        const weight = row?.weight
        if (typeof weight !== 'number' || Number.isNaN(weight) || weight < 0 || weight > 100) {
          errors.push({ message: 'A variant weight is a number from 0 to 100.', path: `variants.${index}.weight` })
        }
      })
      const total = await validateVariantWeights(data.variants, {
        previousValue: originalDoc?.variants,
        req,
      } as Parameters<typeof validateVariantWeights>[1])
      if (total !== true) {
        errors.push({ message: total, path: 'variants' })
      }
    }

    if (errors.length > 0) {
      throw new ValidationError({ collection: collection.slug, errors, req })
    }
    return data
  }
