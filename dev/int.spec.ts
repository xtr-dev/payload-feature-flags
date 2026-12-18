import type { Payload } from 'payload'

import config from '@payload-config'
import { REST_GET, REST_PATCH, REST_POST } from '@payloadcms/next/routes'
import { getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import type { FeatureFlagDocument } from '../src/index.js'
import type { FeatureFlag as GeneratedFeatureFlag } from './payload-types.js'

import { buildCollectionFlagsURL, buildCollectionFlagURL, buildPublicFlagsURL } from '../src/hooks/client.js'
import { getFeatureFlag } from '../src/hooks/server.js'
import { devUser } from './helpers/credentials.js'

let payload: Payload

beforeAll(async () => {
  payload = await getPayload({ config })
})

afterAll(async () => {
  await payload.destroy()
})

describe('feature flags plugin', () => {
  test('registers the feature-flags collection', () => {
    expect(payload.collections['feature-flags']).toBeDefined()
  })

  test('collection carries the plugin fields and the override fields together', () => {
    const fieldNames = payload.collections['feature-flags'].config.fields
      .map((field) => ('name' in field ? field.name : null))
      .filter(Boolean)

    // Plugin defaults, with rollouts and variants enabled in dev/payload.config.ts
    expect(fieldNames).toEqual(
      expect.arrayContaining([
        'name',
        'description',
        'enabled',
        'rolloutPercentage',
        'variants',
        'tags',
        'metadata',
      ]),
    )
    // Fields added through collectionOverrides.fields must survive alongside the defaults
    expect(fieldNames).toEqual(
      expect.arrayContaining(['environment', 'owner', 'expiresAt', 'jiraTicket']),
    )
  })

  test('the seeded flag is readable back from the database', async () => {
    const { docs } = await payload.find({
      collection: 'feature-flags',
      where: { name: { equals: 'new-feature' } },
    })

    expect(docs).toHaveLength(1)
    expect(docs[0].enabled).toBe(true)
    expect(docs[0].environment).toBe('development')
  })

  test('a flag with rollout and variants round-trips through a real adapter', async () => {
    // Unique per run: the sqlite file persists between local runs and `name` is unique
    const name = `int-test-${Date.now()}`

    const created = await payload.create({
      collection: 'feature-flags',
      data: {
        name,
        description: 'created by dev/int.spec.ts',
        enabled: true,
        environment: 'staging',
        rolloutPercentage: 25,
        variants: [
          { name: 'control', weight: 50 },
          { name: 'variant-a', weight: 50 },
        ],
      },
    })

    const found = await payload.findByID({
      id: created.id,
      collection: 'feature-flags',
    })

    expect(found.name).toBe(name)
    expect(found.enabled).toBe(true)
    expect(found.environment).toBe('staging')
    expect(found.rolloutPercentage).toBe(25)
    expect(found.variants).toHaveLength(2)
    expect(found.variants[0].name).toBe('control')
    expect(found.variants[0].weight).toBe(50)

    await payload.delete({ id: created.id, collection: 'feature-flags' })
  })

  test('optional fields left empty are stored as null and reach the helpers as undefined', async () => {
    const name = `int-sparse-${Date.now()}`

    const created = await payload.create({
      collection: 'feature-flags',
      // rolloutPercentage has a default of 100, so it is cleared explicitly
      data: { name, enabled: true, environment: 'staging', rolloutPercentage: null },
    })

    try {
      // FeatureFlagDocument is the declared shape of what Payload returns here:
      // the optional scalar fields come back as null, not as missing keys.
      // The Local API is not typed against this app's collections (the dev
      // config turns off the `declare module 'payload'` block), so the result
      // is first given the generated document type, which must then be
      // assignable to FeatureFlagDocument.
      const found = (await payload.findByID({
        id: created.id,
        collection: 'feature-flags',
      })) as GeneratedFeatureFlag
      const stored: FeatureFlagDocument = found

      expect(stored.id).toBe(created.id)
      expect(typeof stored.createdAt).toBe('string')
      expect(typeof stored.updatedAt).toBe('string')
      expect(stored.description).toBeNull()
      expect(stored.rolloutPercentage).toBeNull()
      expect(stored.metadata).toBeNull()
      expect(stored.variants ?? []).toEqual([])
      expect(stored.tags ?? []).toEqual([])

      // FeatureFlag, the helpers' return type, never holds null and has no
      // document-only fields.
      const flag = await getFeatureFlag(name, payload)
      expect(flag).not.toBeNull()
      expect(flag).toMatchObject({ name, enabled: true })
      expect(flag?.description).toBeUndefined()
      expect(flag?.rolloutPercentage).toBeUndefined()
      expect(flag?.metadata).toBeUndefined()
      expect(Object.values(flag ?? {})).not.toContain(null)
      expect(flag).not.toHaveProperty('id')
      expect(flag).not.toHaveProperty('createdAt')
      expect(flag).not.toHaveProperty('updatedAt')
    } finally {
      await payload.delete({ id: created.id, collection: 'feature-flags' })
    }
  })

  test('the unique constraint on name reaches the adapter', async () => {
    await expect(
      payload.create({
        collection: 'feature-flags',
        data: {
          name: 'new-feature', // already created by the seed
          enabled: false,
          environment: 'development',
        },
      }),
    ).rejects.toThrow()
  })
})

// The client hooks build these URLs and Payload's REST handler parses them, so
// only a request through the real handler shows whether a name survives the
// trip. Characters that end or alter a query parameter when left unencoded
// (`&`, `#`, `+`, space) and the comma Payload splits `in` lists on are each
// covered by one flag.
describe('flag names with URL-special characters over the REST API', () => {
  const run = Date.now()
  const names = [`amp&${run}`, `hash#${run}`, `plus+${run}`, `space ${run}`, `comma,${run}`, `plain-${run}`]
  const urlConfig = { apiPath: '/api', collectionSlug: 'feature-flags', serverURL: 'http://localhost' }
  const ids: Array<number | string> = []
  let token: string

  /** Sends a GET through the same handler the demo app mounts at /api/[...slug]. */
  const get = async (url: string) => {
    const slug = new URL(url).pathname.replace(/^\/api\//, '').split('/')
    const response = await REST_GET(config)(new Request(url, { headers: { Authorization: `JWT ${token}` } }), {
      params: Promise.resolve({ slug }),
    })
    return { body: await response.json(), status: response.status }
  }

  beforeAll(async () => {
    const login = await payload.login({ collection: 'users', data: devUser })
    token = login.token!
    for (const name of names) {
      const created = await payload.create({
        collection: 'feature-flags',
        data: { name, enabled: true, environment: 'staging' },
      })
      ids.push(created.id)
    }
  })

  afterAll(async () => {
    for (const id of ids) {
      await payload.delete({ id, collection: 'feature-flags' })
    }
  })

  test('the list request of useFeatureFlags finds every name', async () => {
    const { body, status } = await get(buildCollectionFlagsURL(urlConfig, names))

    expect(status).toBe(200)
    expect(body.docs.map((doc: { name: string }) => doc.name).sort()).toEqual([...names].sort())
  })

  test.each(names)('the single-flag request finds %s', async (name) => {
    const { body, status } = await get(buildCollectionFlagURL(urlConfig, name))

    expect(status).toBe(200)
    expect(body.docs.map((doc: { name: string }) => doc.name)).toEqual([name])
  })

  test('the public endpoint answers every name as enabled', async () => {
    const { body, status } = await get(buildPublicFlagsURL(urlConfig, names))

    expect(status).toBe(200)
    expect(body.flags).toEqual(Object.fromEntries(names.map((name) => [name, { name, enabled: true }])))
  })
})

describe('variant weight validation', () => {
  const created: Array<number | string> = []
  const base = () => ({ name: `weights-${Date.now()}-${created.length}-${Math.random()}`, enabled: true, environment: 'staging' })

  const create = async (weights: number[]) => {
    const doc = await payload.create({
      collection: 'feature-flags',
      data: { ...base(), variants: weights.map((weight, index) => ({ name: `v${index}`, weight })) },
    })
    created.push(doc.id)
    return doc
  }

  afterAll(async () => {
    for (const id of created) {
      await payload.delete({ id, collection: 'feature-flags' })
    }
  })

  test('accepts weights that total 100, less than 100, and 100 written as fractions', async () => {
    await expect(create([50, 50])).resolves.toBeDefined()
    await expect(create([10, 20])).resolves.toBeDefined()
    await expect(create([33.3, 33.3, 33.4])).resolves.toBeDefined()
    await expect(create([])).resolves.toBeDefined()
  })

  test('rejects a total above 100', async () => {
    await expect(create([60, 50])).rejects.toThrow(/variants/i)
  })

  // Payload skips a field's validation while its admin condition is false, and
  // the variants field is only shown for an enabled flag. A switched-off flag
  // must still be refused weights that cannot work once it is switched on.
  test('rejects a total above 100 on a switched-off flag, on create and on update', async () => {
    await expect(
      payload.create({
        collection: 'feature-flags',
        data: { ...base(), enabled: false, variants: [{ name: 'a', weight: 80 }, { name: 'b', weight: 80 }] },
      }),
    ).rejects.toThrow(/variants/i)

    const off = await payload.create({ collection: 'feature-flags', data: { ...base(), enabled: false } })
    created.push(off.id)
    await expect(
      payload.update({
        id: off.id,
        collection: 'feature-flags',
        data: { variants: [{ name: 'a', weight: 80 }, { name: 'b', weight: 80 }] },
      }),
    ).rejects.toThrow(/variants/i)
  })

  test('rejects a negative weight', async () => {
    await expect(create([-10, 50])).rejects.toThrow(/weight/i)
  })

  test('a stored flag with a total above 100 can still be changed, until its weights are edited', async () => {
    // Written through the database adapter, which skips validation, to stand
    // for a document saved by a plugin version without the check.
    const stored = await payload.db.create({
      collection: 'feature-flags',
      data: {
        ...base(),
        variants: [
          // Array rows need an id here: Payload assigns it before the adapter is reached.
          { id: `a-${Date.now()}`, name: 'a', weight: 80 },
          { id: `b-${Date.now()}`, name: 'b', weight: 80 },
        ],
      },
    })
    created.push(stored.id)
    const update = (data: Record<string, unknown>) =>
      payload.update({ id: stored.id, collection: 'feature-flags', data })

    // Other fields can change while the flag stays enabled, and the switch works both ways.
    await expect(update({ description: 'still editable' })).resolves.toMatchObject({ description: 'still editable' })
    await expect(update({ enabled: false })).resolves.toMatchObject({ enabled: false })
    await expect(update({ enabled: true })).resolves.toMatchObject({ enabled: true })
    // Resending the stored rows unchanged, as a client that posts the whole document does, also passes.
    const current = await payload.findByID({ id: stored.id, collection: 'feature-flags' })
    await expect(update({ variants: current.variants })).resolves.toBeDefined()

    // Editing the weights has to produce a valid total.
    await expect(update({ variants: [{ name: 'a', weight: 80 }, { name: 'b', weight: 70 }] })).rejects.toThrow(/variants/i)
    await expect(
      update({ variants: [{ name: 'a', weight: 50 }, { name: 'b', weight: 50 }] }),
    ).resolves.toMatchObject({ variants: [{ weight: 50 }, { weight: 50 }] })
  })
})

describe('rollout percentage validation', () => {
  const created: Array<number | string> = []
  const base = () => ({ name: `rollout-${Date.now()}-${created.length}-${Math.random()}`, enabled: true, environment: 'staging' })
  let token: string

  /** Sends a JSON body through the same REST handlers the demo app mounts at /api/[...slug]. */
  const send = async (method: 'PATCH' | 'POST', route: string, body: unknown) => {
    const handler = method === 'PATCH' ? REST_PATCH : REST_POST
    const response = await handler(config)(
      new Request(`http://localhost/api${route}`, {
        body: JSON.stringify(body),
        headers: { Authorization: `JWT ${token}`, 'Content-Type': 'application/json' },
        method,
      }),
      { params: Promise.resolve({ slug: route.replace(/^\//, '').split('/') }) },
    )
    return { body: await response.json(), status: response.status }
  }

  const createFlag = async (rolloutPercentage: unknown) => {
    const doc = await payload.create({ collection: 'feature-flags', data: { ...base(), rolloutPercentage } })
    created.push(doc.id)
    return doc
  }

  beforeAll(async () => {
    token = (await payload.login({ collection: 'users', data: devUser })).token!
  })

  afterAll(async () => {
    for (const id of created) {
      await payload.delete({ id, collection: 'feature-flags' })
    }
  })

  test('a REST PATCH with text for the percentage is refused and leaves the stored value alone', async () => {
    const flag = await createFlag(20)

    const { body, status } = await send('PATCH', `/feature-flags/${flag.id}`, { rolloutPercentage: 'abc' })

    expect(status).toBe(400)
    expect(JSON.stringify(body)).toContain('Rollout percentage must be a number')
    const stored = await payload.findByID({ id: flag.id, collection: 'feature-flags' })
    expect(stored.rolloutPercentage).toBe(20)
  })

  test('a REST POST with text for the percentage creates nothing', async () => {
    const data = { ...base(), rolloutPercentage: 'abc' }

    const { status } = await send('POST', '/feature-flags', data)

    expect(status).toBe(400)
    const { docs } = await payload.find({ collection: 'feature-flags', where: { name: { equals: data.name } } })
    expect(docs).toEqual([])
  })

  // The percentage field is only shown for an enabled flag, and Payload skips
  // the validation of a field whose admin condition is false.
  test('a switched-off flag is refused text or a value above 100', async () => {
    const create = (rolloutPercentage: unknown) =>
      payload.create({ collection: 'feature-flags', data: { ...base(), enabled: false, rolloutPercentage } })
    await expect(create(150)).rejects.toThrow(/rollout ?percentage/i)
    await expect(create('abc')).rejects.toThrow(/rollout ?percentage/i)
  })

  test('the Local API refuses text and NaN', async () => {
    await expect(createFlag('abc')).rejects.toThrow(/rollout percentage/i)
    await expect(createFlag(Number.NaN)).rejects.toThrow(/rollout percentage/i)
  })

  test('numbers, numeric strings and an empty value are still accepted', async () => {
    await expect(createFlag(0)).resolves.toMatchObject({ rolloutPercentage: 0 })
    await expect(createFlag(12.5)).resolves.toMatchObject({ rolloutPercentage: 12.5 })
    await expect(createFlag('35')).resolves.toMatchObject({ rolloutPercentage: 35 })
    await expect(createFlag(null)).resolves.toMatchObject({ rolloutPercentage: null })
    await expect(createFlag('')).resolves.toMatchObject({ rolloutPercentage: null })
    // Left out entirely, the field takes its default.
    await expect(createFlag(undefined)).resolves.toMatchObject({ rolloutPercentage: 100 })
  })

  test('the 0-100 range is still enforced', async () => {
    await expect(createFlag(101)).rejects.toThrow(/rollout percentage/i)
    await expect(createFlag(-1)).rejects.toThrow(/rollout percentage/i)
  })

  test('a flag stored with an empty percentage can still be changed', async () => {
    const flag = await createFlag(null)
    const update = (data: Record<string, unknown>) =>
      payload.update({ id: flag.id, collection: 'feature-flags', data })

    await expect(update({ enabled: false })).resolves.toMatchObject({ enabled: false, rolloutPercentage: null })
    await expect(update({ description: 'still editable', enabled: true })).resolves.toMatchObject({ description: 'still editable' })
    const patched = await send('PATCH', `/feature-flags/${flag.id}`, { rolloutPercentage: 40 })
    expect(patched.status).toBe(200)
  })
})
