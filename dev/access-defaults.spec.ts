import type { Payload, SanitizedConfig } from 'payload'

import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { REST_DELETE, REST_GET, REST_PATCH, REST_POST } from '@payloadcms/next/routes'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { buildConfig, getPayload } from 'payload'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { payloadFeatureFlags } from '../src/index.js'

// The demo app in dev/payload.config.ts sets every access function itself, so
// it never runs the plugin's defaults. This suite starts a second Payload
// instance that leaves access to the plugin and has two auth collections:
// `staff`, which logs in to the admin panel, and `customers`, which stands
// for the members or shoppers of a host app.
const databaseDir = mkdtempSync(path.join(tmpdir(), 'feature-flags-access-'))

let config: Promise<SanitizedConfig>
let payload: Payload
const tokens: Record<'customer' | 'staff', string> = { customer: '', staff: '' }

type Method = 'DELETE' | 'GET' | 'PATCH' | 'POST'
const handlers = { DELETE: REST_DELETE, GET: REST_GET, PATCH: REST_PATCH, POST: REST_POST }

/** Sends a request through Payload's REST handler as the given user, or logged out. */
const rest = async (method: Method, route: string, as?: 'customer' | 'staff', body?: unknown) => {
  const url = `http://localhost/api${route}`
  const headers = new Headers({ 'Content-Type': 'application/json' })
  if (as) {
    headers.set('Authorization', `JWT ${tokens[as]}`)
  }
  const response = await handlers[method](config)(
    new Request(url, { body: body ? JSON.stringify(body) : undefined, headers, method }),
    { params: Promise.resolve({ slug: new URL(url).pathname.replace('/api/', '').split('/') }) },
  )
  return { body: await response.json(), status: response.status }
}

beforeAll(async () => {
  config = buildConfig({
    admin: { user: 'staff' },
    collections: [
      { slug: 'staff', auth: true, fields: [] },
      { slug: 'customers', auth: true, fields: [] },
    ],
    db: sqliteAdapter({ client: { url: `file:${path.join(databaseDir, 'access.db')}` } }),
    plugins: [payloadFeatureFlags({ publicEndpoint: true })],
    secret: 'access-defaults-test-secret',
    typescript: { autoGenerate: false },
  })
  // A key of its own keeps this instance apart from the demo app's, which
  // other suites in the same process may have cached.
  payload = await getPayload({ config, key: 'feature-flags-access-defaults' })

  for (const [collection, as] of [['staff', 'staff'], ['customers', 'customer']] as const) {
    const credentials = { email: `${as}@example.com`, password: 'test-password' }
    await payload.create({ collection, data: credentials })
    tokens[as] = (await payload.login({ collection, data: credentials })).token!
  }
})

afterAll(async () => {
  await payload.destroy()
  rmSync(databaseDir, { force: true, recursive: true })
})

describe('default access to the flags collection', () => {
  test('a user of the admin auth collection can create, change and delete flags', async () => {
    const created = await rest('POST', '/feature-flags', 'staff', { name: 'by-staff', enabled: false })
    expect(created.status).toBe(201)

    const id = created.body.doc.id
    const updated = await rest('PATCH', `/feature-flags/${id}`, 'staff', { enabled: true })
    expect(updated.status).toBe(200)
    expect(updated.body.doc.enabled).toBe(true)

    expect((await rest('DELETE', `/feature-flags/${id}`, 'staff')).status).toBe(200)
  })

  describe('with an existing flag', () => {
    let id: number | string

    beforeAll(async () => {
      id = (await payload.create({ collection: 'feature-flags', data: { name: 'existing', enabled: true } })).id
    })

    test('a user of another auth collection gets 403 on create, update and delete', async () => {
      expect((await rest('POST', '/feature-flags', 'customer', { name: 'by-customer', enabled: true })).status).toBe(403)
      expect((await rest('PATCH', `/feature-flags/${id}`, 'customer', { enabled: false })).status).toBe(403)
      expect((await rest('DELETE', `/feature-flags/${id}`, 'customer')).status).toBe(403)

      const flag = await payload.findByID({ id, collection: 'feature-flags' })
      expect(flag.enabled).toBe(true)
      await expect(payload.count({ collection: 'feature-flags', where: { name: { equals: 'by-customer' } } }))
        .resolves.toMatchObject({ totalDocs: 0 })
    })

    test('a logged-out visitor gets 403 on writes', async () => {
      expect((await rest('POST', '/feature-flags', undefined, { name: 'anonymous', enabled: true })).status).toBe(403)
      expect((await rest('PATCH', `/feature-flags/${id}`, undefined, { enabled: false })).status).toBe(403)
      expect((await rest('DELETE', `/feature-flags/${id}`)).status).toBe(403)
    })

    test('reading stays open to every logged-in user and closed to logged-out visitors', async () => {
      for (const as of ['staff', 'customer'] as const) {
        const list = await rest('GET', '/feature-flags', as)
        expect(list.status).toBe(200)
        expect(list.body.docs.map((doc: { name: string }) => doc.name)).toContain('existing')
      }
      expect((await rest('GET', '/feature-flags')).status).toBe(403)
    })

    test('the public endpoint answers everyone', async () => {
      for (const as of ['staff', 'customer', undefined] as const) {
        const answer = await rest('GET', '/feature-flags/evaluate?names=existing', as)
        expect(answer.status).toBe(200)
        expect(answer.body.flags.existing).toEqual({ name: 'existing', enabled: true })
      }
    })

    // The dashboard and the list view decide whether to show their inline
    // editing controls from these permissions (`canUpdate`).
    test('the permissions the admin panel reads allow editing for admin users only', async () => {
      const staff = (await rest('GET', '/access', 'staff')).body.collections['feature-flags']
      expect(staff).toMatchObject({ create: true, delete: true, read: true, update: true })

      const customer = (await rest('GET', '/access', 'customer')).body.collections['feature-flags']
      expect(customer.read).toBe(true)
      expect(customer.create).toBeFalsy()
      expect(customer.update).toBeFalsy()
      expect(customer.delete).toBeFalsy()
    })

    test('the Local API, which the server helpers use, is not restricted', async () => {
      const updated = await payload.update({ id, collection: 'feature-flags', data: { description: 'local' } })
      expect(updated.description).toBe('local')
    })
  })
})
