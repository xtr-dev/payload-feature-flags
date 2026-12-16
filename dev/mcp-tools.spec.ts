import type { Access, Field, Payload } from 'payload'

import { buildConfig, createLocalReq, getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

import { getRolloutBucket } from '../src/bucketing.js'
import { featureFlagsMcp, mergeMcp } from '../src/exports/mcp.js'
import { getUserVariant, isFeatureEnabled, isUserInRollout } from '../src/hooks/server.js'
import { payloadFeatureFlags } from '../src/index.js'
import { testDatabase } from './helpers/testDatabase.js'

// The MCP tools answer the user who owns an API key, so the whole suite is
// about who that user is. This Payload instance gives the flags collection
// the access rules a multi-team app would have:
//
// - `read` returns a query for everyone but admins: a user reads the flags of
//   their own team only.
// - `update` is for admins and for the lead of the flag's team. A member can
//   read their team's flags and change none.
// - `rolloutPercentage` has field-level `read` access that refuses members.
//
// Each tool handler is called the way @payloadcms/plugin-mcp calls it: with
// the validated arguments and a request whose `user` is the key's owner.
// dev/mcp-endpoint.spec.ts covers the path through the real MCP endpoint.

type Role = 'admin' | 'lead' | 'member'
type TestUser = { collection: 'users'; id: number | string; role: Role; team: string }

const ownTeam: Access = ({ req }) => {
  const user = req.user as null | TestUser
  if (!user) {
    return false
  }
  return user.role === 'admin' ? true : { team: { equals: user.team } }
}

const afterChange = vi.fn()

let payload: Payload
let cleanup: () => void
const users = {} as Record<'admin' | 'leadA' | 'leadB' | 'memberA', TestUser>

const { mcp } = featureFlagsMcp({ write: true })
type ToolName = 'evaluate' | 'explain' | 'list' | 'setEnabled' | 'setRollout' | 'setVariants'

/** Calls a tool as the given user and returns the parsed JSON of its text block. */
const call = async (tool: ToolName, as: keyof typeof users | null, args: Record<string, unknown> = {}) => {
  const req = (await createLocalReq({ user: as ? (users[as] as never) : undefined }, payload))
  const entry = mcp.tools.find(({ name }) => name === `featureFlags_${tool}`)!
  const result = await entry.handler(args, req, {})
  expect(result.content).toHaveLength(1)
  expect(result.content[0].type).toBe('text')
  return {
    data: JSON.parse(result.content[0].text) as Record<string, any>,
    isError: (result as { isError?: boolean }).isError === true,
    text: result.content[0].text,
  }
}

const stored = async (name: string) =>
  (await payload.find({ collection: 'feature-flags', where: { name: { equals: name } } })).docs[0]

beforeAll(async () => {
  const database = await testDatabase('feature-flags-mcp-tools')
  cleanup = database.cleanup
  const config = buildConfig({
    collections: [
      {
        slug: 'users',
        auth: true,
        fields: [
          { name: 'role', type: 'select', options: ['admin', 'lead', 'member'], required: true },
          { name: 'team', type: 'text', required: true },
        ],
      },
    ],
    db: database.db,
    plugins: [
      payloadFeatureFlags({
        collectionOverrides: {
          access: {
            read: ownTeam,
            update: (args) => ((args.req.user as null | TestUser)?.role === 'member' ? false : ownTeam(args)),
          },
          fields: ({ defaultFields }) => [
            ...defaultFields.map((field) =>
              'name' in field && field.name === 'rolloutPercentage'
                ? ({ ...field, access: { read: ({ req }) => (req.user as null | TestUser)?.role !== 'member' } } as Field)
                : field,
            ),
            { name: 'team', type: 'text', required: true },
          ],
          hooks: { afterChange: [afterChange] },
        },
      }),
    ],
    secret: 'mcp-tools-test-secret',
    typescript: { autoGenerate: false },
  })
  payload = await getPayload({ config, key: 'feature-flags-mcp-tools' })

  for (const [key, role, team] of [
    ['admin', 'admin', 'core'],
    ['leadA', 'lead', 'a'],
    ['leadB', 'lead', 'b'],
    ['memberA', 'member', 'a'],
  ] as const) {
    const user = await payload.create({
      collection: 'users',
      data: { email: `${key.toLowerCase()}@example.com`, password: 'test-password', role, team },
    })
    users[key] = { id: user.id, collection: 'users', role, team }
  }

  const flags = [
    { name: 'a-off', enabled: false, rolloutPercentage: 100, team: 'a' },
    { name: 'a-on', enabled: true, rolloutPercentage: 100, tags: [{ tag: 'checkout' }], team: 'a' },
    { name: 'a-rollout', enabled: true, rolloutPercentage: 30, tags: [{ tag: 'checkout' }, { tag: 'beta' }], team: 'a' },
    {
      name: 'a-variants',
      description: 'Checkout button colour test',
      enabled: true,
      rolloutPercentage: 100,
      team: 'a',
      variants: [
        { name: 'control', metadata: { colour: 'blue' }, weight: 50 },
        { name: 'green', metadata: { colour: 'green' }, weight: 50 },
      ],
    },
    { name: 'b-secret', enabled: true, rolloutPercentage: 50, team: 'b', variants: [{ name: 'x', weight: 100 }] },
  ]
  for (const data of flags) {
    await payload.create({ collection: 'feature-flags', data })
  }
  afterChange.mockClear()
})

afterAll(async () => {
  await payload?.destroy()
  cleanup?.()
})

/** A user ID inside (or outside) the 30% rollout of `a-rollout`, found by the plugin's own bucketing. */
const userIdWithBucket = (inside: boolean): string => {
  for (let id = 1; id < 1000; id++) {
    if (getRolloutBucket('a-rollout', String(id)) < 30 === inside) {
      return String(id)
    }
  }
  throw new Error('no user ID found')
}

describe('featureFlags_list', () => {
  test('an admin gets every flag, sorted by name and cut down to the state fields', async () => {
    const { data, isError } = await call('list', 'admin')
    expect(isError).toBe(false)
    expect(data.total).toBe(5)
    expect(data.flags.map((flag: { name: string }) => flag.name)).toEqual(['a-off', 'a-on', 'a-rollout', 'a-variants', 'b-secret'])
    expect(data.flags[3]).toEqual({
      name: 'a-variants',
      description: 'Checkout button colour test',
      enabled: true,
      rolloutPercentage: 100,
      tags: [],
      variants: [
        { name: 'control', weight: 50 },
        { name: 'green', weight: 50 },
      ],
    })
  })

  test('a user whose read rule returns a query gets only the flags that query allows', async () => {
    const { data, text } = await call('list', 'leadA')
    expect(data.flags.map((flag: { name: string }) => flag.name)).toEqual(['a-off', 'a-on', 'a-rollout', 'a-variants'])
    expect(data.total).toBe(4)
    expect(text).not.toContain('b-secret')

    const other = await call('list', 'leadB')
    expect(other.data.flags.map((flag: { name: string }) => flag.name)).toEqual(['b-secret'])
  })

  test('filters by state, tag, rollout and variants', async () => {
    const names = async (args: Record<string, unknown>) =>
      (await call('list', 'admin', args)).data.flags.map((flag: { name: string }) => flag.name)

    expect(await names({ enabled: false })).toEqual(['a-off'])
    expect(await names({ tag: 'checkout' })).toEqual(['a-on', 'a-rollout'])
    expect(await names({ enabled: true, tag: 'beta' })).toEqual(['a-rollout'])
    expect(await names({ hasRollout: true })).toEqual(['a-rollout', 'b-secret'])
    expect(await names({ hasRollout: false })).toEqual(['a-off', 'a-on', 'a-variants'])
    expect(await names({ hasVariants: true })).toEqual(['a-variants', 'b-secret'])
    expect(await names({ hasRollout: true, hasVariants: false })).toEqual(['a-rollout'])
  })

  test('limit cuts the list and says so, while total counts every match', async () => {
    const { data } = await call('list', 'admin', { limit: 2 })
    expect(data.flags).toHaveLength(2)
    expect(data.total).toBe(5)
    expect(data.note).toContain('first 2')
  })

  test('a field the user may not read is absent from the output and cannot be filtered on', async () => {
    const { data, text } = await call('list', 'memberA')
    expect(data.total).toBe(4)
    expect(text).not.toContain('rolloutPercentage')
    for (const flag of data.flags) {
      expect(flag).not.toHaveProperty('rolloutPercentage')
      expect(flag).toHaveProperty('enabled')
    }

    const filtered = await call('list', 'memberA', { hasRollout: true })
    expect(filtered.isError).toBe(true)
    expect(filtered.data.error).toBe('forbidden')
    expect(filtered.text).not.toContain('a-rollout')
  })
})

describe('featureFlags_evaluate', () => {
  test('gives the answers of the server helpers for the same flag and user ID', async () => {
    for (const name of ['a-off', 'a-on', 'a-rollout', 'a-variants', 'b-secret', 'no-such-flag']) {
      for (const userId of ['1', '2', '17', 'user-abc', ' ']) {
        const { data } = await call('evaluate', 'admin', { name, userId })
        expect({ name, enabled: data.enabled, inRollout: data.inRollout, userId, variant: data.variant }).toEqual({
          name,
          enabled: await isFeatureEnabled(name, payload),
          inRollout: await isUserInRollout(name, userId, payload),
          userId,
          variant: await getUserVariant(name, userId, payload),
        })
      }
    }
  })

  test('puts a user inside or outside a partial rollout by the plugin\'s buckets', async () => {
    const inside = await call('evaluate', 'leadA', { name: 'a-rollout', userId: userIdWithBucket(true) })
    expect(inside.data).toEqual({
      name: 'a-rollout',
      enabled: true,
      found: true,
      inRollout: true,
      userId: userIdWithBucket(true),
      variant: null,
    })
    const outside = await call('evaluate', 'leadA', { name: 'a-rollout', userId: userIdWithBucket(false) })
    expect(outside.data.inRollout).toBe(false)
  })

  test('an empty or missing user ID is no user: not in the rollout and no variant, also at 100%', async () => {
    for (const args of [{ name: 'a-variants' }, { name: 'a-variants', userId: '' }]) {
      const { data } = await call('evaluate', 'admin', args)
      expect(data).toEqual({ name: 'a-variants', enabled: true, found: true, inRollout: false, userId: null, variant: null })
    }
  })

  test('a numeric user ID is the user of its decimal string', async () => {
    const asNumber = await call('evaluate', 'admin', { name: 'a-variants', userId: 42 })
    const asString = await call('evaluate', 'admin', { name: 'a-variants', userId: '42' })
    expect(asNumber.data).toEqual(asString.data)
    expect(asNumber.data.userId).toBe('42')
    expect(['control', 'green']).toContain(asNumber.data.variant)
  })

  test('a flag the user may not read is answered exactly like a name that does not exist', async () => {
    const hidden = await call('evaluate', 'leadA', { name: 'b-secret', userId: '1' })
    const missing = await call('evaluate', 'leadA', { name: 'no-such-flag', userId: '1' })
    expect(hidden.data).toEqual({ name: 'b-secret', enabled: false, found: false, inRollout: false, userId: '1', variant: null })
    expect(hidden.text.replaceAll('b-secret', 'X')).toBe(missing.text.replaceAll('no-such-flag', 'X'))

    // The owner of that flag does get its real state.
    expect((await call('evaluate', 'leadB', { name: 'b-secret', userId: '1' })).data).toMatchObject({ enabled: true, found: true, variant: 'x' })
  })

  test('a hidden field gives a null answer and is named, instead of reading as off', async () => {
    const { data, text } = await call('evaluate', 'memberA', { name: 'a-rollout', userId: userIdWithBucket(true) })
    expect(data).toMatchObject({ enabled: true, found: true, hiddenFields: ['rolloutPercentage'], inRollout: null })
    expect(text).not.toContain('30')
  })
})

describe('featureFlags_explain', () => {
  test('a flag that is switched off', async () => {
    const { data } = await call('explain', 'leadA', { name: 'a-off', userId: '1' })
    expect(data).toMatchObject({ enabled: false, found: true, inRollout: false, variant: null })
    expect(data.why).toEqual([expect.stringContaining('switched off')])
    expect(data.flag).toMatchObject({ name: 'a-off', enabled: false })
  })

  test('a user outside the rollout, with the bucket and the percentage', async () => {
    const userId = userIdWithBucket(false)
    const { data } = await call('explain', 'leadA', { name: 'a-rollout', userId })
    expect(data).toMatchObject({ enabled: true, inRollout: false })
    expect(data.why[1]).toContain('30%')
    expect(data.why[1]).toContain(`bucket ${getRolloutBucket('a-rollout', userId)} `)
    expect(data.why[1]).toContain('isUserInRollout answers false')
    expect(data.why[2]).toContain('no variants')
  })

  test('no user ID', async () => {
    const { data } = await call('explain', 'leadA', { name: 'a-variants' })
    expect(data).toMatchObject({ enabled: true, inRollout: false, userId: null, variant: null })
    expect(data.why[1]).toContain('No user ID')
    expect(data.why[2]).toContain('No user ID')
  })

  test('an assigned variant', async () => {
    const { data } = await call('explain', 'leadA', { name: 'a-variants', userId: '7' })
    expect(data.variant).toBe(await getUserVariant('a-variants', '7', payload))
    expect(data.why[2]).toContain(`"${data.variant}"`)
  })

  test('a flag the user may not read is explained like a name that does not exist', async () => {
    const hidden = await call('explain', 'leadA', { name: 'b-secret', userId: '1' })
    const missing = await call('explain', 'leadA', { name: 'no-such-flag', userId: '1' })
    expect(hidden.data.found).toBe(false)
    expect(hidden.data).not.toHaveProperty('flag')
    expect(hidden.text.replaceAll('b-secret', 'X')).toBe(missing.text.replaceAll('no-such-flag', 'X'))
  })

  test('a hidden field is not explained with its value', async () => {
    const { data, text } = await call('explain', 'memberA', { name: 'a-rollout', userId: '1' })
    expect(data).toMatchObject({ hiddenFields: ['rolloutPercentage'], inRollout: null })
    expect(data.flag).not.toHaveProperty('rolloutPercentage')
    expect(data.why[1]).toContain('may not read "rolloutPercentage"')
    expect(text).not.toContain('30')
  })
})

describe('write tools', () => {
  test('setEnabled changes the flag as the user and runs the collection hooks', async () => {
    afterChange.mockClear()
    const { data, isError } = await call('setEnabled', 'leadA', { name: 'a-off', enabled: true })
    expect(isError).toBe(false)
    expect(data).toMatchObject({ changed: true, flag: { name: 'a-off', enabled: true }, previous: { enabled: false } })
    expect((await stored('a-off')).enabled).toBe(true)
    expect(afterChange).toHaveBeenCalledTimes(1)
    expect(afterChange.mock.calls[0][0].req.user.id).toBe(users.leadA.id)

    // Repeating the call saves nothing, so the hooks do not fire again.
    const again = await call('setEnabled', 'leadA', { name: 'a-off', enabled: true })
    expect(again.data).toMatchObject({ changed: false, flag: { enabled: true } })
    expect(afterChange).toHaveBeenCalledTimes(1)

    await call('setEnabled', 'leadA', { name: 'a-off', enabled: false })
    expect((await stored('a-off')).enabled).toBe(false)
  })

  test('a user who may read but not update is refused in plain words and nothing changes', async () => {
    afterChange.mockClear()
    for (const [tool, args] of [
      ['setEnabled', { name: 'a-on', enabled: false }],
      ['setRollout', { name: 'a-on', percentage: 5 }],
      ['setVariants', { name: 'a-on', variants: [{ name: 'x', weight: 10 }] }],
    ] as const) {
      const { data, isError, text } = await call(tool, 'memberA', args)
      expect(isError).toBe(true)
      expect(data).toEqual({
        error: 'forbidden',
        message: 'The user of this API key is not allowed to update the flag. Nothing was changed.',
      })
      expect(text).not.toMatch(/\bat \S+ \(|node_modules|\.ts:\d/)
    }
    expect(await stored('a-on')).toMatchObject({ enabled: true, rolloutPercentage: 100, variants: [] })
    expect(afterChange).not.toHaveBeenCalled()
  })

  test('a flag the user may not read cannot be changed and is answered like a missing name', async () => {
    const hidden = await call('setEnabled', 'leadA', { name: 'b-secret', enabled: false })
    const missing = await call('setEnabled', 'leadA', { name: 'no-such-flag', enabled: false })
    expect(hidden.isError).toBe(true)
    expect(hidden.data.error).toBe('not_found')
    expect(hidden.text.replaceAll('b-secret', 'X')).toBe(missing.text.replaceAll('no-such-flag', 'X'))
    expect((await stored('b-secret')).enabled).toBe(true)
  })

  test('setRollout stores the percentage', async () => {
    const { data } = await call('setRollout', 'leadA', { name: 'a-rollout', percentage: 45.5 })
    expect(data).toMatchObject({ changed: true, flag: { rolloutPercentage: 45.5 }, previous: { rolloutPercentage: 30 } })
    expect((await stored('a-rollout')).rolloutPercentage).toBe(45.5)
    await call('setRollout', 'leadA', { name: 'a-rollout', percentage: 30 })
    expect((await stored('a-rollout')).rolloutPercentage).toBe(30)
  })

  test('setRollout refuses a percentage outside 0-100 when the schema was skipped', async () => {
    // The MCP server checks the range against the tool's schema before the
    // handler runs (dev/mcp-endpoint.spec.ts). This calls the handler
    // directly, as a client that skips the schema would reach it.
    for (const name of ['a-rollout', 'a-off']) {
      const { data, isError } = await call('setRollout', 'leadA', { name, percentage: 250 })
      expect(isError).toBe(true)
      expect(data.error).toBe('invalid')
    }
    expect((await stored('a-rollout')).rolloutPercentage).toBe(30)
    expect((await stored('a-off')).rolloutPercentage).toBe(100)
  })

  test('changes go through the field validation of the collection', async () => {
    // A negative weight is the schema's to refuse over MCP. Sent straight to
    // the handler it passes the tool's check of the total and is refused by
    // the `min: 0` of the collection's weight field.
    const { data, isError } = await call('setVariants', 'leadA', { name: 'a-on', variants: [{ name: 'solo', weight: -5 }] })
    expect(isError).toBe(true)
    expect(data.error).toBe('invalid')
    expect(data.message).toContain('variants.0.weight')
    expect((await stored('a-on')).variants).toEqual([])
  })

  test('setVariants refuses weights above 100 with the message of the collection', async () => {
    const { data, isError } = await call('setVariants', 'leadA', {
      name: 'a-variants',
      variants: [
        { name: 'control', weight: 60 },
        { name: 'green', weight: 60 },
      ],
    })
    expect(isError).toBe(true)
    expect(data.error).toBe('invalid')
    expect(data.message).toContain('Variant weights are percentages and add up to 120')
    expect((await stored('a-variants')).variants.map((variant: { weight: number }) => variant.weight)).toEqual([50, 50])

    // Also on a flag that is switched off, where Payload skips the field's
    // own validation because of its admin condition.
    const whileOff = await call('setVariants', 'leadA', {
      name: 'a-off',
      variants: [
        { name: 'control', weight: 60 },
        { name: 'green', weight: 60 },
      ],
    })
    expect(whileOff.data.error).toBe('invalid')
    expect((await stored('a-off')).variants).toEqual([])
  })

  test('setVariants replaces the list and keeps the metadata of a variant that keeps its name', async () => {
    const { data } = await call('setVariants', 'leadA', {
      name: 'a-variants',
      variants: [
        { name: 'control', weight: 80 },
        { name: 'red', weight: 20 },
      ],
    })
    expect(data).toMatchObject({
      changed: true,
      flag: { variants: [{ name: 'control', weight: 80 }, { name: 'red', weight: 20 }] },
      previous: { variants: [{ name: 'control', weight: 50 }, { name: 'green', weight: 50 }] },
    })
    const variants = (await stored('a-variants')).variants
    expect(variants).toHaveLength(2)
    expect(variants[0]).toMatchObject({ name: 'control', metadata: { colour: 'blue' }, weight: 80 })
    expect(variants[1]).toMatchObject({ name: 'red', weight: 20 })
    expect(variants[1].metadata ?? null).toBeNull()

    const same = await call('setVariants', 'leadA', {
      name: 'a-variants',
      variants: [
        { name: 'control', weight: 80 },
        { name: 'red', weight: 20 },
      ],
    })
    expect(same.data.changed).toBe(false)

    const cleared = await call('setVariants', 'leadA', { name: 'a-variants', variants: [] })
    expect(cleared.data.flag.variants).toEqual([])
  })
})

describe('requests without a user', () => {
  test('every tool refuses and reads nothing', async () => {
    const find = vi.spyOn(payload, 'find')
    for (const tool of ['list', 'evaluate', 'explain', 'setEnabled', 'setRollout', 'setVariants'] as const) {
      const { data, isError } = await call(tool, null, { name: 'a-on', enabled: false, percentage: 1, variants: [] })
      expect(isError).toBe(true)
      expect(data.error).toBe('unauthenticated')
    }
    expect(find).not.toHaveBeenCalled()
    find.mockRestore()
    expect((await stored('a-on')).enabled).toBe(true)
  })
})

describe('featureFlagsMcp options', () => {
  const toolNames = (parts: ReturnType<typeof featureFlagsMcp>) => parts.mcp.tools.map(({ name }) => name)
  const READ = ['featureFlags_list', 'featureFlags_evaluate', 'featureFlags_explain']

  test('defaults: nothing that can change a flag', () => {
    const parts = featureFlagsMcp()
    expect(parts.collections).toEqual({
      'feature-flags': { description: expect.stringContaining('featureFlags_explain'), enabled: { find: true } },
    })
    expect(toolNames(parts)).toEqual(READ)
    const { description } = (parts.collections as Record<string, { description: string }>)['feature-flags']
    expect(description).not.toContain('featureFlags_set')
  })

  test('write adds all three write tools, or the ones it names', () => {
    const all = featureFlagsMcp({ write: true })
    expect(toolNames(all)).toEqual([...READ, 'featureFlags_setEnabled', 'featureFlags_setRollout', 'featureFlags_setVariants'])
    // The collection's general update tool is a separate decision.
    expect(all.collections).toEqual({ 'feature-flags': { description: expect.stringContaining('featureFlags_setVariants'), enabled: { find: true } } })

    const some = featureFlagsMcp({ write: ['setRollout', 'setEnabled'] })
    expect(toolNames(some)).toEqual([...READ, 'featureFlags_setEnabled', 'featureFlags_setRollout'])
    const { description } = (some.collections as Record<string, { description: string }>)['feature-flags']
    expect(description).toContain('featureFlags_setRollout')
    expect(description).not.toContain('featureFlags_setVariants')

    expect(toolNames(featureFlagsMcp({ write: [] }))).toEqual(READ)
    expect(toolNames(featureFlagsMcp({ write: false }))).toEqual(READ)
  })

  test('read tools can be switched off one by one or all together', () => {
    expect(toolNames(featureFlagsMcp({ tools: { explain: false } }))).toEqual(['featureFlags_list', 'featureFlags_evaluate'])
    expect(featureFlagsMcp({ tools: false }).mcp.tools).toEqual([])
    expect(toolNames(featureFlagsMcp({ tools: false, write: ['setEnabled'] }))).toEqual(['featureFlags_setEnabled'])
  })

  test('the general collection operations are offered only when named', () => {
    expect(featureFlagsMcp({ operations: false }).collections).toEqual({})
    expect(featureFlagsMcp({ operations: { create: true, update: true } }).collections).toEqual({
      'feature-flags': { description: expect.any(String), enabled: { create: true, find: true, update: true } },
    })
    expect(featureFlagsMcp({ operations: { find: false, update: true } }).collections).toEqual({
      'feature-flags': { description: expect.any(String), enabled: { find: false, update: true } },
    })
  })

  test('collectionSlug and description are passed on', () => {
    const parts = featureFlagsMcp({ collectionSlug: 'toggles', description: 'Our toggles.' })
    expect(parts.collections).toEqual({ toggles: { description: 'Our toggles.', enabled: { find: true } } })
  })

  test('every argument schema is a zod 3 schema, whichever zod major the app has installed', () => {
    // The MCP SDK turns a zod 3 schema into JSON Schema with
    // zod-to-json-schema, which reads the schema's own `_def` and gives the
    // same result whichever copy of zod the SDK loads. A zod 4 schema is
    // converted with the zod 4 code of the SDK's copy of zod instead, and
    // when that copy is another version than the app's, the bounds and
    // descriptions are left out of the schema that tools/list advertises.
    const schemas = featureFlagsMcp({ write: true }).mcp.tools.flatMap(({ name, parameters }) =>
      Object.entries(parameters).map(([key, schema]) => ({ key, schema: schema as Record<string, any>, tool: name })),
    )
    expect(schemas.length).toBeGreaterThan(0)
    for (const { key, schema, tool } of schemas) {
      expect({ key, tool, typeName: schema._def?.typeName, zod4: '_zod' in schema }).toEqual({
        key,
        tool,
        typeName: expect.stringMatching(/^Zod/),
        zod4: false,
      })
    }
  })

  test('a slug that is not a collection of the app is reported by the tool', async () => {
    const req = await createLocalReq({ user: users.admin as never }, payload)
    const result = await featureFlagsMcp({ collectionSlug: 'toggles' }).mcp.tools[0].handler({}, req, {})
    expect(JSON.parse(result.content[0].text)).toMatchObject({ error: 'not_configured' })
  })
})

describe('mergeMcp', () => {
  const tool = (name: string) => ({
    name,
    description: name,
    handler: () => ({ content: [{ type: 'text' as const, text: name }] }),
    parameters: {},
  })

  test('joins the tools of every part and merges collections per slug', () => {
    const merged = mergeMcp(
      featureFlagsMcp(),
      { collections: { posts: { enabled: true } }, mcp: { serverOptions: { instructions: 'x' }, tools: [tool('billing_refund')] } },
      { collections: { 'feature-flags': { description: 'Mine.', enabled: { find: true } } }, userCollection: 'users' },
    )
    expect(merged.collections).toEqual({
      'feature-flags': { description: 'Mine.', enabled: { find: true } },
      posts: { enabled: true },
    })
    expect(merged.mcp?.tools?.map(({ name }) => name)).toEqual([...featureFlagsMcp().mcp.tools.map(({ name }) => name), 'billing_refund'])
    expect(merged.mcp?.serverOptions).toEqual({ instructions: 'x' })
    expect(merged.userCollection).toBe('users')
    expect(merged.mcp).not.toHaveProperty('prompts')
  })

  test('refuses two tools that would share a checkbox on the API key', () => {
    expect(() => mergeMcp(featureFlagsMcp(), { mcp: { tools: [tool('feature-flags-list')] } })).toThrow(
      'the MCP tools "featureFlags_list" and "feature-flags-list" would share the API key checkbox "featureFlagsList"',
    )
  })
})
