import type { Config } from 'payload'

import { describe, expect, test } from 'vitest'

import { payloadFeatureFlags } from '../src/index.js'

describe('payloadFeatureFlags collectionOverrides pass-through', () => {
  test('uses the configured slug and passes access and hooks through unchanged', () => {
    const cfg = { collections: [] } as unknown as Config
    const readFn = () => true
    const beforeFn = () => {}

    payloadFeatureFlags({
      collectionOverrides: {
        slug: 'flags',
        access: { read: readFn },
        hooks: { beforeChange: [beforeFn] },
      },
    })(cfg)

    expect(cfg.collections).toHaveLength(1)
    const collection = cfg.collections![0]

    expect(collection.slug).toBe('flags')
    expect(collection.access?.read).toBe(readFn)
    expect(collection.hooks?.beforeChange?.[0]).toBe(beforeFn)
  })

  /** Calls an access function as a user of `collection`, in an app whose admin panel uses `adminCollection`. */
  const allows = (access: unknown, collection: null | string, adminCollection = 'users') =>
    (access as (args: unknown) => boolean)({
      req: {
        payload: { config: { admin: { user: adminCollection } } },
        user: collection ? { id: 1, collection } : null,
      },
    })

  test('with no collectionOverrides, writes are limited to users of the admin auth collection', () => {
    const cfg = { collections: [] } as unknown as Config

    payloadFeatureFlags()(cfg)

    const access = cfg.collections![0].access!
    for (const operation of ['create', 'update', 'delete'] as const) {
      expect(allows(access[operation], 'users')).toBe(true)
      expect(allows(access[operation], 'customers')).toBe(false)
      expect(allows(access[operation], null)).toBe(false)
    }
    // Reading is left to Payload's default (any logged-in user).
    expect(access.read).toBeUndefined()
  })

  test('the admin auth collection is the one configured in admin.user', () => {
    const cfg = { collections: [] } as unknown as Config

    payloadFeatureFlags()(cfg)

    const { update } = cfg.collections![0].access!
    expect(allows(update, 'staff', 'staff')).toBe(true)
    expect(allows(update, 'users', 'staff')).toBe(false)
  })

  test('an access override replaces only the operations it sets', () => {
    const cfg = { collections: [] } as unknown as Config
    const readFn = () => true
    const updateFn = () => true

    payloadFeatureFlags({ collectionOverrides: { access: { read: readFn, update: updateFn } } })(cfg)

    const access = cfg.collections![0].access!
    expect(access.read).toBe(readFn)
    expect(access.update).toBe(updateFn)
    for (const operation of ['create', 'delete'] as const) {
      expect(allows(access[operation], 'users')).toBe(true)
      expect(allows(access[operation], 'customers')).toBe(false)
    }
  })

  test('a fields override function does not leak into the spread and clobber collection.fields', () => {
    const cfg = { collections: [] } as unknown as Config

    payloadFeatureFlags({
      collectionOverrides: {
        fields: ({ defaultFields }) => defaultFields,
      },
    })(cfg)

    const collection = cfg.collections![0]
    expect(Array.isArray(collection.fields)).toBe(true)
  })
})
