import type { Payload, SanitizedConfig } from 'payload'

import { REST_POST } from '@payloadcms/next/routes'
import { randomUUID } from 'crypto'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { devUser, testUsers } from './helpers/credentials.js'

// End to end through the demo app: dev/payload.config.ts adds
// @payloadcms/plugin-mcp with the pieces of `featureFlagsMcp`, write tools
// and the collection's update tool included, and this suite talks JSON-RPC
// to its `POST /api/mcp` route the way an MCP client does, with API keys
// made through the REST API as a logged-in user would make them.
//
// The demo app lets every logged-in user read flags and only users with the
// role `admin` update them, so the editor's key can evaluate and cannot write.

const FLAG = 'mcp-endpoint-spec-flag'

// The demo app's config takes its SQLite file from DATABASE_URI when the
// module is evaluated. This suite gives it a file of its own and imports the
// config afterwards: another suite already runs on the shared dev.db, and two
// test workers that open one SQLite file at the same moment fail with
// "database is locked".
const databaseDir = mkdtempSync(path.join(tmpdir(), 'feature-flags-mcp-endpoint-'))

let config: SanitizedConfig
let payload: Payload
const keys = { admin: randomUUID(), adminReadOnly: randomUUID(), editor: randomUUID() }

const post = async (path: string, headers: Record<string, string>, body: unknown) => {
  const url = `http://localhost/api/${path}`
  return REST_POST(config)(
    new Request(url, { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', ...headers }, method: 'POST' }),
    { params: Promise.resolve({ slug: path.split('/') }) },
  )
}

/**
 * Sends one JSON-RPC request to the MCP endpoint and returns the HTTP status
 * and the JSON-RPC message. The server answers a request either as plain
 * JSON or as a one-message event stream; both are read.
 */
const rpc = async (key: null | string, method: string, params: Record<string, unknown> = {}) => {
  const response = await post(
    'mcp',
    {
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-06-18',
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
    },
    { id: 1, jsonrpc: '2.0', method, params },
  )
  const text = await response.text()
  const json = response.headers.get('content-type')?.includes('text/event-stream')
    ? text.split('\n').find((line) => line.startsWith('data:'))?.slice('data:'.length)
    : text
  return { message: JSON.parse(json ?? 'null') as Record<string, any>, status: response.status }
}

/** Calls a tool and parses the JSON that the feature flag tools put in their text block. */
const callTool = async (key: string, name: string, args: Record<string, unknown>) => {
  const { message } = await rpc(key, 'tools/call', { name, arguments: args })
  const result = message.result as { content: Array<{ text: string; type: string }>; isError?: boolean } | undefined
  return { data: result ? JSON.parse(result.content[0].text) : undefined, isError: result?.isError === true, message }
}

beforeAll(async () => {
  process.env.DATABASE_URI = `file:${path.join(databaseDir, 'dev.db')}`
  config = await (await import('@payload-config')).default
  payload = await getPayload({ config, key: 'feature-flags-mcp-endpoint' })

  // Each key is created over REST by its owner, as the admin panel does: the
  // MCP plugin binds a new key to the user who creates it.
  const createKey = async (credentials: { email: string; password: string }, apiKey: string, settings: Record<string, unknown>) => {
    const { token } = await payload.login({ collection: 'users', data: credentials })
    const response = await post('payload-mcp-api-keys', { Authorization: `JWT ${token}` }, { apiKey, enableAPIKey: true, ...settings })
    expect(response.status).toBe(201)
  }
  const editor = testUsers[0]
  await createKey(editor, keys.editor, { featureFlags: { find: true, update: true }, label: 'spec editor' })
  await createKey(devUser, keys.admin, { label: 'spec admin' })
  await createKey(devUser, keys.adminReadOnly, {
    label: 'spec admin, write tools unticked',
    'payload-mcp-tool': { featureFlagsSetEnabled: false, featureFlagsSetRollout: false, featureFlagsSetVariants: false },
  })

  await payload.create({
    collection: 'feature-flags',
    data: { name: FLAG, enabled: true, environment: 'development', rolloutPercentage: 100, variants: [{ name: 'only', weight: 100 }] },
  })
})

afterAll(async () => {
  await payload?.destroy()
  rmSync(databaseDir, { force: true, recursive: true })
})

describe('POST /api/mcp with the feature flag pieces', () => {
  test('a request without an API key, or with an unknown one, is refused', async () => {
    expect((await rpc(null, 'tools/list')).status).toBe(401)
    expect((await rpc(randomUUID(), 'tools/list')).status).toBe(401)
    expect((await rpc(null, 'tools/call', { name: 'featureFlags_list', arguments: {} })).status).toBe(401)
  })

  test('initialize answers as an MCP server with tools', async () => {
    const { message, status } = await rpc(keys.editor, 'initialize', {
      capabilities: {},
      clientInfo: { name: 'mcp-endpoint-spec', version: '0.0.0' },
      protocolVersion: '2025-06-18',
    })
    expect(status).toBe(200)
    expect(message.result.protocolVersion).toBe('2025-06-18')
    expect(message.result.capabilities).toHaveProperty('tools')
  })

  test('tools/list holds the six tools with their schemas, and the collection tools the key has ticked', async () => {
    const { message } = await rpc(keys.editor, 'tools/list')
    const tools = message.result.tools as Array<{ description: string; inputSchema: Record<string, any>; name: string }>
    expect(tools.map(({ name }) => name).sort()).toEqual([
      'featureFlags_evaluate',
      'featureFlags_explain',
      'featureFlags_list',
      'featureFlags_setEnabled',
      'featureFlags_setRollout',
      'featureFlags_setVariants',
      'findFeatureFlags',
      'updateFeatureFlags',
    ])

    const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]))
    expect(byName.featureFlags_setRollout.inputSchema).toMatchObject({
      type: 'object',
      properties: {
        name: { type: 'string', description: expect.stringContaining('Exact name'), minLength: 1 },
        percentage: { type: 'number', description: expect.stringContaining('0 to 100'), maximum: 100, minimum: 0 },
      },
      required: ['name', 'percentage'],
    })
    expect(byName.featureFlags_evaluate.inputSchema.required).toEqual(['name'])
    expect(byName.featureFlags_list.inputSchema.properties.limit).toMatchObject({ type: 'integer', maximum: 200, minimum: 1 })
    expect(byName.featureFlags_setVariants.inputSchema.properties.variants).toMatchObject({
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { minLength: 1 }, weight: { maximum: 100, minimum: 0 } },
        required: ['name', 'weight'],
      },
      maxItems: 50,
    })
    // The collection's own tools carry the description written for a model.
    expect(byName.findFeatureFlags.description).toContain('featureFlags_evaluate')
    expect(byName.updateFeatureFlags.description).toBe(byName.findFeatureFlags.description)
  })

  test('a key without the collection ticked gets the tools and not the collection tools', async () => {
    const { message } = await rpc(keys.admin, 'tools/list')
    const names = message.result.tools.map(({ name }: { name: string }) => name)
    expect(names).toContain('featureFlags_setEnabled')
    expect(names).not.toContain('findFeatureFlags')
    expect(names).not.toContain('updateFeatureFlags')
  })

  test('evaluate and explain answer for a user ID', async () => {
    const evaluated = await callTool(keys.editor, 'featureFlags_evaluate', { name: FLAG, userId: 'user-1' })
    expect(evaluated.isError).toBe(false)
    expect(evaluated.data).toEqual({ name: FLAG, enabled: true, found: true, inRollout: true, userId: 'user-1', variant: 'only' })

    const explained = await callTool(keys.editor, 'featureFlags_explain', { name: FLAG })
    expect(explained.data).toMatchObject({ enabled: true, inRollout: false, userId: null, variant: null })
    expect(explained.data.why).toHaveLength(3)

    const listed = await callTool(keys.editor, 'featureFlags_list', { hasVariants: true })
    expect(listed.data.flags.map((flag: { name: string }) => flag.name)).toContain(FLAG)
  })

  test('arguments outside the schema are refused before the handler runs', async () => {
    const { message } = await rpc(keys.admin, 'tools/call', { name: 'featureFlags_setRollout', arguments: { name: FLAG, percentage: 150 } })
    expect(message.result.isError).toBe(true)
    expect(message.result.content[0].text).toContain('Input validation error')
    expect((await callTool(keys.admin, 'featureFlags_evaluate', { name: FLAG, userId: 'user-1' })).data.inRollout).toBe(true)
  })

  test('a write by a user who may not update flags is refused, by the tool and by the collection tool', async () => {
    const refused = await callTool(keys.editor, 'featureFlags_setEnabled', { name: FLAG, enabled: false })
    expect(refused.isError).toBe(true)
    expect(refused.data).toEqual({
      error: 'forbidden',
      message: 'The user of this API key is not allowed to update the flag. Nothing was changed.',
    })

    const { message } = await rpc(keys.editor, 'tools/call', { name: 'updateFeatureFlags', arguments: { enabled: false, where: `{"name":{"equals":"${FLAG}"}}` } })
    expect(message.result.content[0].text).toContain('You are not allowed to perform this action')

    expect((await callTool(keys.editor, 'featureFlags_evaluate', { name: FLAG })).data.enabled).toBe(true)
  })

  test('a write by a user who may update flags goes through', async () => {
    const off = await callTool(keys.admin, 'featureFlags_setEnabled', { name: FLAG, enabled: false })
    expect(off.data).toMatchObject({ changed: true, flag: { name: FLAG, enabled: false }, previous: { enabled: true } })
    expect((await callTool(keys.editor, 'featureFlags_evaluate', { name: FLAG, userId: 'user-1' })).data).toMatchObject({
      enabled: false,
      inRollout: false,
      variant: null,
    })

    const rollout = await callTool(keys.admin, 'featureFlags_setRollout', { name: FLAG, percentage: 0 })
    expect(rollout.data).toMatchObject({ changed: true, flag: { rolloutPercentage: 0 } })

    const variants = await callTool(keys.admin, 'featureFlags_setVariants', { name: FLAG, variants: [{ name: 'a', weight: 70 }, { name: 'b', weight: 40 }] })
    expect(variants.isError).toBe(true)
    expect(variants.data.error).toBe('invalid')
  })

  test('a tool that is unticked on the key is not listed and cannot be called', async () => {
    const { message } = await rpc(keys.adminReadOnly, 'tools/list')
    expect(message.result.tools.map(({ name }: { name: string }) => name).sort()).toEqual([
      'featureFlags_evaluate',
      'featureFlags_explain',
      'featureFlags_list',
    ])

    // The owner of this key is an admin who may update flags; the key may not.
    const call = await rpc(keys.adminReadOnly, 'tools/call', { name: 'featureFlags_setEnabled', arguments: { name: FLAG, enabled: true } })
    expect(call.message.result?.isError === true || call.message.error !== undefined).toBe(true)
    expect(JSON.stringify(call.message)).toContain('featureFlags_setEnabled not found')
    expect((await callTool(keys.adminReadOnly, 'featureFlags_evaluate', { name: FLAG })).data.enabled).toBe(false)
  })
})
