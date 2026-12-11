// @vitest-environment happy-dom
//
// A rollout percentage that is not a number must never widen a rollout. These
// tests feed such values to the bucketing function and to each of its three
// callers: the server helper, the public endpoint and the client hook (which
// needs a real React root, hence the DOM environment).
import type { Payload } from 'payload'

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { getRolloutBucket, isUserInRolloutBucket } from '../src/bucketing.js'
import { resolveRollout } from '../src/endpoints/publicFlags.js'
import { useRolloutCheck } from '../src/hooks/client.js'
import { isUserInRollout } from '../src/hooks/server.js'
import { validateRolloutPercentage } from '../src/validation.js'

// React only flushes effects inside act() when this flag is set.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const userIds = Array.from({ length: 300 }, (_, i) => `user-${i}`)
const included = (flagName: string, rolloutPercentage: unknown) =>
  userIds.filter((id) => isUserInRolloutBucket(flagName, id, rolloutPercentage))

/** Values that are neither a number, a numeric string nor "no percentage set". */
const invalidPercentages: Array<[label: string, value: unknown]> = [
  ['a word', 'abc'],
  ['a number followed by text', '20%'],
  ['an empty string', ''],
  ['a blank string', '   '],
  ['NaN', Number.NaN],
  ['true', true],
  ['false', false],
  ['an object', { value: 20 }],
  ['an array', [20]],
]

describe('isUserInRolloutBucket with a percentage that is not a number', () => {
  test.each([
    ['20', 20],
    [' 20 ', 20],
    ['12.5', 12.5],
    ['0', 0],
    ['100', 100],
  ])('the numeric string %j selects the same users as the number', (asString, asNumber) => {
    expect(included('checkout', asString)).toEqual(included('checkout', asNumber))
  })

  test('the string "20" includes about a fifth of the users, not all of them', () => {
    const count = included('checkout', '20').length
    expect(count).toBeGreaterThan(30)
    expect(count).toBeLessThan(90)
  })

  test.each(invalidPercentages)('%s includes nobody', (_label, value) => {
    expect(included('checkout', value)).toEqual([])
  })

  test('null and undefined still mean that no percentage is set, so everyone is included', () => {
    expect(included('checkout', null)).toEqual(userIds)
    expect(included('checkout', undefined)).toEqual(userIds)
  })

  test('numbers outside 0-100 keep their meaning: at or above 100 is everyone, at or below 0 is nobody', () => {
    expect(included('checkout', 250)).toEqual(userIds)
    expect(included('checkout', Number.POSITIVE_INFINITY)).toEqual(userIds)
    expect(included('checkout', -5)).toEqual([])
    expect(included('checkout', Number.NEGATIVE_INFINITY)).toEqual([])
  })
})

describe('callers of isUserInRolloutBucket with a percentage that is not a number', () => {
  const makePayload = (rolloutPercentage: unknown): Payload =>
    ({
      config: { collections: [], custom: { payloadFeatureFlags: { collectionSlug: 'feature-flags' } } },
      find: async () => ({ docs: [{ name: 'checkout', enabled: true, rolloutPercentage }] }),
    }) as unknown as Payload

  const insideTwenty = userIds.filter((id) => getRolloutBucket('checkout', id) < 20)
  const sample = userIds.slice(0, 40)

  const roots: Root[] = []
  afterEach(() => {
    for (const root of roots.splice(0)) {
      act(() => root.unmount())
    }
    vi.unstubAllGlobals()
  })

  /** What `useRolloutCheck` answers for each sample user when the REST API returns `rolloutPercentage`. */
  const hookAnswers = async (rolloutPercentage: unknown) => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      json: async () => ({ docs: [{ name: 'checkout', enabled: true, rolloutPercentage }] }),
      ok: true,
    })))
    const result = {} as { current: ReturnType<typeof useRolloutCheck> }
    const Probe = ({ userId }: { userId: string }) => {
      result.current = useRolloutCheck('checkout', userId, { serverURL: 'https://flags.test' })
      return null
    }
    const root = createRoot(document.createElement('div'))
    roots.push(root)
    const answers: string[] = []
    for (const userId of sample) {
      await act(async () => {
        root.render(createElement(Probe, { userId }))
      })
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      expect(result.current.loading).toBe(false)
      if (result.current.isInRollout) {
        answers.push(userId)
      }
    }
    return answers
  }

  test('the server helper treats "20" as 20 and an unreadable value as nobody', async () => {
    const asString = makePayload('20')
    const broken = makePayload('abc')
    const inString: string[] = []
    for (const id of userIds) {
      if (await isUserInRollout('checkout', id, asString)) {
        inString.push(id)
      }
      expect(await isUserInRollout('checkout', id, broken)).toBe(false)
    }
    expect(inString).toEqual(insideTwenty)
  })

  test('the public endpoint treats "20" as 20 and an unreadable value as nobody', () => {
    expect(userIds.filter((id) => resolveRollout('checkout', id, true, '20'))).toEqual(insideTwenty)
    for (const [, value] of invalidPercentages) {
      expect(userIds.filter((id) => resolveRollout('checkout', id, true, value))).toEqual([])
    }
    expect(userIds.filter((id) => resolveRollout('checkout', id, true, null))).toEqual(userIds)
  })

  test('the client hook treats "20" as 20 and an unreadable value as nobody', async () => {
    expect(await hookAnswers('20')).toEqual(sample.filter((id) => insideTwenty.includes(id)))
    expect(await hookAnswers('abc')).toEqual([])
    expect(await hookAnswers(null)).toEqual(sample)
  })
})

describe('validateRolloutPercentage', () => {
  // Payload hands the validator the field's own `min` and `max` together with
  // the request; only the parts the validator reads are filled in here.
  const validate = (value: unknown, previousValue?: unknown) =>
    validateRolloutPercentage(value as number, {
      max: 100,
      min: 0,
      previousValue,
      req: { t: (key: string) => key },
    } as unknown as Parameters<typeof validateRolloutPercentage>[1])

  test.each([0, 20, 12.5, 100, '35', null, undefined, '', '  '])('accepts %j', (value) => {
    expect(validate(value)).toBe(true)
  })

  test.each([
    ['NaN, which is what Payload makes of text sent for a number field', Number.NaN],
    ['text', 'abc'],
    ['true', true],
    ['an object', { value: 20 }],
    ['an array, which Payload would otherwise check item by item', [20]],
  ])('refuses %s', (_label, value) => {
    expect(validate(value)).toMatch(/must be a number/)
  })

  test('still refuses numbers outside 0-100', () => {
    expect(validate(101)).toBe('validation:greaterThanMax')
    expect(validate(-1)).toBe('validation:lessThanMin')
  })

  test('lets an unreadable value pass when it is the one already stored, so the flag can still be switched off', () => {
    expect(validate(Number.NaN, Number.NaN)).toBe(true)
    expect(validate('abc', 'abc')).toBe(true)
    expect(validate(Number.NaN, 20)).toMatch(/must be a number/)
    expect(validate('abc', null)).toMatch(/must be a number/)
  })
})
