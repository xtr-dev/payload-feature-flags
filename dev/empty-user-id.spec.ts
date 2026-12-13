// @vitest-environment happy-dom
//
// An empty user ID means "no user" on every path that evaluates a flag for a
// user: the RSC helpers, the public endpoint, the client hooks with either
// source, and the exported bucketing functions. These tests run the paths
// against flags stored in a real database and compare their answers, because
// the rule is only worth something when all of them follow it.
//
// The hooks are mounted in a React root (hence happy-dom) and their `fetch`
// is routed to Payload's REST handler, so they read the same database as the
// helpers. The suite starts a Payload instance with a database of its own,
// because suites run in parallel and SQLite locks a file that two of them
// open.
import type { Payload, SanitizedConfig } from 'payload'

import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { REST_GET } from '@payloadcms/next/routes'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { buildConfig, getPayload } from 'payload'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'

import { isUserInRolloutBucket, normalizeUserId, selectVariantForUser } from '../src/bucketing.js'
import { buildPublicFlagsURL, type FeatureFlagOptions, useRolloutCheck, useVariantSelection } from '../src/hooks/client.js'
import { getUserVariant, isUserInRollout } from '../src/hooks/server.js'
import { payloadFeatureFlags } from '../src/index.js'

// React only flushes effects inside act() when this flag is set.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SERVER = 'http://localhost'
const urlConfig = { apiPath: '/api', collectionSlug: 'feature-flags', serverURL: SERVER }

const databaseDir = mkdtempSync(path.join(tmpdir(), 'feature-flags-empty-user-id-'))
const db = sqliteAdapter({ client: { url: `file:${path.join(databaseDir, 'empty-user-id.db')}` } })

// Unique per run, so that a run against a database server that kept the flags
// of an earlier run does not fail on the unique `name`.
const run = Date.now()
/** Enabled for everyone who is a user, with two variants: any hashed ID is in the rollout and gets a variant. */
const OPEN_FLAG = `empty-id-open-${run}`
/** Enabled for half of the users, with two variants. */
const HALF_FLAG = `empty-id-half-${run}`
const variants = [
  { name: 'control', weight: 50 },
  { name: 'treatment', weight: 50 },
]

/** Values that stand for "no user". */
const noUser = ['', null, undefined] as const
/**
 * Values that are a user. A string of whitespace and the number 0 are in the
 * list because a check for a falsy or blank value would wrongly drop them.
 */
const realUsers = ['user-1', ' ', '0', 0] as unknown as string[]

let config: Promise<SanitizedConfig>
let payload: Payload
let token: string
const flagIds: Array<number | string> = []
const roots: Root[] = []
const requested: string[] = []

/** Sends a GET through Payload's REST handler as a logged-in user, who may read the collection. */
const restGet = async (url: string) => {
  const slug = new URL(url).pathname.replace(/^\/api\//, '').split('/')
  return REST_GET(config)(new Request(url, { headers: { Authorization: `JWT ${token}` } }), {
    params: Promise.resolve({ slug }),
  })
}

/** The public endpoint's answer for one flag and one raw query string value of `userId`. */
const evaluate = async (flagName: string, userIdQuery: string) => {
  const response = await restGet(`${SERVER}/api/feature-flags/evaluate?names=${flagName}${userIdQuery}`)
  expect(response.status).toBe(200)
  return (await response.json()).flags[flagName] as Record<string, unknown>
}

/** Lets the hooks' requests, which reach the database, finish inside act(). */
const settle = async () => {
  for (let i = 0; i < 40; i++) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 25)) })
  }
}

/** Mounts both per-user hooks for one flag and user and returns what they report once loaded. */
const renderUserHooks = async (flagName: string, userId: string, source: 'collection' | 'public') => {
  const options: FeatureFlagOptions = { serverURL: SERVER, source }
  const result = {} as { rollout: ReturnType<typeof useRolloutCheck>; variant: ReturnType<typeof useVariantSelection> }
  const Probe = () => {
    result.rollout = useRolloutCheck(flagName, userId, options)
    result.variant = useVariantSelection(flagName, userId, options)
    return null
  }
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  await act(async () => { root.render(createElement(Probe)) })
  for (let i = 0; i < 200 && (result.rollout.loading || result.variant.loading); i++) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 25)) })
  }
  expect(result.rollout).toMatchObject({ error: null, loading: false })
  expect(result.variant).toMatchObject({ error: null, loading: false })
  return { isInRollout: result.rollout.isInRollout, variant: result.variant.variant }
}

beforeAll(async () => {
  config = buildConfig({
    collections: [{ slug: 'users', auth: true, fields: [] }],
    db,
    plugins: [payloadFeatureFlags({ publicEndpoint: true })],
    secret: 'empty-user-id-test-secret',
    typescript: { autoGenerate: false },
  })
  // A key of its own keeps this instance apart from the demo app's, which
  // other suites in the same process may have cached.
  payload = await getPayload({ config, key: 'feature-flags-empty-user-id' })
  const credentials = { email: `reader-${run}@example.com`, password: 'test-password' }
  await payload.create({ collection: 'users', data: credentials })
  token = (await payload.login({ collection: 'users', data: credentials })).token!
  for (const data of [
    { name: OPEN_FLAG, rolloutPercentage: 100 },
    { name: HALF_FLAG, rolloutPercentage: 50 },
  ]) {
    const created = await payload.create({
      collection: 'feature-flags',
      data: { ...data, enabled: true, variants },
    })
    flagIds.push(created.id)
  }
  vi.stubGlobal('fetch', async (url: string) => {
    requested.push(url)
    return restGet(url)
  })
}, 120_000)

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => root.unmount())
  }
  requested.length = 0
})

afterAll(async () => {
  vi.unstubAllGlobals()
  for (const id of flagIds) {
    await payload.delete({ id, collection: 'feature-flags' })
  }
  await payload.destroy()
  rmSync(databaseDir, { force: true, recursive: true })
})

describe('normalizeUserId', () => {
  test('an empty string, null and undefined are no user', () => {
    for (const value of noUser) {
      expect(normalizeUserId(value)).toBeUndefined()
    }
  })

  test('every other value is a user and is hashed as its string form', () => {
    expect(normalizeUserId('user-1')).toBe('user-1')
    // Whitespace is kept as it is: the public endpoint receives ` ` from
    // `?userId=%20` and evaluates it, so the other paths must hash it too.
    expect(normalizeUserId(' ')).toBe(' ')
    expect(normalizeUserId('  user-1 ')).toBe('  user-1 ')
    // Payload IDs are numbers on SQLite and Postgres, and 0 is one of them.
    expect(normalizeUserId(0)).toBe('0')
    expect(normalizeUserId(42)).toBe('42')
  })
})

describe('without a user', () => {
  test.each(noUser)('the bucketing functions put %j in no rollout and give it no variant', (userId) => {
    // Also at 100% and without a percentage: those mean every user, and there is none.
    for (const percentage of [100, null, undefined, 50, 0]) {
      expect(isUserInRolloutBucket(OPEN_FLAG, userId, percentage)).toBe(false)
    }
    expect(selectVariantForUser(OPEN_FLAG, userId, variants)).toBeNull()
  })

  test.each(noUser)('the helpers answer false and null for %j', async (userId) => {
    for (const flagName of [OPEN_FLAG, HALF_FLAG]) {
      expect(await isUserInRollout(flagName, userId, payload)).toBe(false)
      expect(await getUserVariant(flagName, userId, payload)).toBeNull()
    }
  })

  test('the public endpoint leaves the per-user fields out for `userId=` and for no userId', async () => {
    for (const query of ['&userId=', '']) {
      for (const flagName of [OPEN_FLAG, HALF_FLAG]) {
        expect(await evaluate(flagName, query)).toEqual({ name: flagName, enabled: true })
      }
    }
  })

  test.each(['collection', 'public'] as const)('the hooks with the %s source answer false and null', async (source) => {
    for (const userId of noUser) {
      for (const flagName of [OPEN_FLAG, HALF_FLAG]) {
        expect(await renderUserHooks(flagName, userId as string, source)).toEqual({ isInRollout: false, variant: null })
      }
    }
  })

  test('the hooks with the public source send no userId parameter', async () => {
    await renderUserHooks(OPEN_FLAG, '', 'public')
    await settle()

    expect(requested.length).toBeGreaterThan(0)
    for (const url of requested) {
      expect(new URL(url).searchParams.has('userId')).toBe(false)
    }
    expect(buildPublicFlagsURL(urlConfig, ['a'], '')).toBe(buildPublicFlagsURL(urlConfig, ['a']))
  })
})

describe('with a user', () => {
  test.each(realUsers)('every path gives %j the same answer', async (userId) => {
    for (const flagName of [OPEN_FLAG, HALF_FLAG]) {
      const fromHelpers = {
        isInRollout: await isUserInRollout(flagName, userId, payload),
        variant: await getUserVariant(flagName, userId, payload),
      }
      const fromEndpoint = await evaluate(flagName, `&userId=${encodeURIComponent(userId)}`)

      expect(typeof fromHelpers.variant).toBe('string')
      expect({ isInRollout: fromEndpoint.inRollout, variant: fromEndpoint.variant }).toEqual(fromHelpers)
      expect(await renderUserHooks(flagName, userId, 'public')).toEqual(fromHelpers)
      expect(await renderUserHooks(flagName, userId, 'collection')).toEqual(fromHelpers)
      expect({
        isInRollout: isUserInRolloutBucket(flagName, userId, flagName === OPEN_FLAG ? 100 : 50),
        variant: selectVariantForUser(flagName, userId, variants),
      }).toEqual(fromHelpers)
    }
  })

  test.each(realUsers)('%j is inside a rollout that is open to every user', async (userId) => {
    expect(await isUserInRollout(OPEN_FLAG, userId, payload)).toBe(true)
  })

  test('the number 0 and the string "0" are the same user', () => {
    expect(isUserInRolloutBucket(HALF_FLAG, 0 as unknown as string, 50)).toBe(isUserInRolloutBucket(HALF_FLAG, '0', 50))
    expect(selectVariantForUser(HALF_FLAG, 0 as unknown as string, variants)).toBe(selectVariantForUser(HALF_FLAG, '0', variants))
  })
})
