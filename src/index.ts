import type { Access, CollectionConfig, Config, Field, PayloadRequest } from 'payload'

import {
  type FeatureFlagsCache,
  type NextCacheOptions,
  resolveCacheOption,
  warnInvalidationFailedOnce,
} from './cache.js'
import { createPublicFlagsEndpoint } from './endpoints/publicFlags.js'
import {
  createValidateWhileSwitchedOffHook,
  validateRolloutPercentage,
  validateVariantWeights,
} from './validation.js'

export type CollectionOverrides = {
  fields?: (args: { defaultFields: Field[] }) => Field[]
} & Partial<
  Omit<CollectionConfig, 'fields'>
>

export { isUserInRolloutBucket, selectVariantForUser } from './bucketing.js'
export { createNextCache, DEFAULT_CACHE_TAG } from './cache.js'
export type {
  FeatureFlagsCache,
  FeatureFlagsCacheContext,
  FeatureFlagsLogger,
  NextCacheOptions,
} from './cache.js'
// Export shared types for users of the plugin
export type { PublicFeatureFlag, PublicFeatureFlagsResponse } from './endpoints/publicFlags.js'
export type { FeatureFlag, FeatureFlagDocument } from './types/index.js'

/**
 * Key under `config.custom` where the plugin records its own settings for the
 * server helpers. Root `config.custom` is server-only in Payload, so nothing
 * stored here reaches the admin client.
 */
export const FEATURE_FLAGS_CUSTOM_KEY = 'payloadFeatureFlags'

/** What the plugin stores under `config.custom[FEATURE_FLAGS_CUSTOM_KEY]`. */
type FeatureFlagsCustomConfig = {
  /** Other plugin settings stored under the same key (kept when merging). */
  [key: string]: unknown
  /** Cross-request cache for the RSC helpers, set by the `cache` option. */
  cache?: FeatureFlagsCache
  /** Slug of the collection the plugin created for feature flags. */
  collectionSlug: string
  /**
   * Present, and `false`, only when the `enableReadOnlyNotice` option turns
   * the dashboard's read-only line off. The dashboard views read it from here
   * because Payload gives a collection's list view no props from the plugin.
   */
  enableReadOnlyNotice?: false
}

export type PayloadFeatureFlagsConfig = {
  /**
   * Cache the RSC helpers' lookups across requests. The plugin clears the
   * cache from the collection's `afterChange` and `afterDelete` hooks.
   * - `true`: Next.js `unstable_cache` tagged `payload-feature-flags`,
   *   refreshed at least every 60 seconds.
   * - `{ tag?, revalidate? }`: the same, with your own tag or time limit.
   * - A `FeatureFlagsCache` object: your own cache (Redis, in-memory, ...).
   * Off by default: without it every request reads the database.
   * @default false
   */
  cache?: boolean | FeatureFlagsCache | NextCacheOptions
  /**
   * Override collection configuration. `access` is merged per operation with
   * the plugin's defaults: `create`, `update` and `delete` are limited to
   * users of the admin auth collection (`admin.user`), and `read` is left to
   * Payload's default (any logged-in user).
   */
  collectionOverrides?: CollectionOverrides
  /**
   * Default value for new feature flags
   * @default false
   */
  defaultValue?: boolean
  /**
   * Leave out everything the plugin adds besides the collection: the
   * `/admin/feature-flags-overview` view, the custom list view
   * (`enableCustomListView`) and the public endpoint (`publicEndpoint`).
   * The collection stays, so the database schema does not change, and the
   * server helpers, client hooks and cache keep working. Flags are not
   * turned off.
   * @default false
   */
  disabled?: boolean
  /**
   * Replace the collection's list view with the plugin's dashboard. Has no
   * effect while `disabled` is `true`.
   * @default false
   */
  enableCustomListView?: boolean
  /**
   * Show the line "Your account can view feature flags but cannot change
   * them." on the dashboard to a user without `update` access to the
   * collection. Set to `false` when your admin panel already tells such a
   * user that the account is read-only. The fields stay disabled either way.
   * @default true
   */
  enableReadOnlyNotice?: boolean
  /**
   * Enable percentage-based rollouts
   * @default true
   */
  enableRollouts?: boolean
  /**
   * Enable variant/experiment support (A/B testing)
   * @default true
   */
  enableVariants?: boolean
  /**
   * Add a public `GET /api/<collection>/evaluate?names=a,b&userId=u` endpoint
   * that returns only `{ name, enabled }` (plus the variant and rollout result
   * for `userId`) for the named flags. The client hooks use it when called
   * with `source: 'public'`, so the collection's `read` access can stay
   * closed to visitors.
   * @default false
   */
  publicEndpoint?: boolean
}

/**
 * Default `create`, `update` and `delete` access for the flags collection:
 * only a user of the auth collection that logs in to the admin panel.
 *
 * Payload's own default lets any logged-in user write, and "logged in"
 * includes every auth collection. In an app with a `customers` or `members`
 * collection that would let those users switch flags over the REST API.
 *
 * The admin collection is read from the sanitized config on each request, not
 * from the config the plugin receives, so it is right whatever order the
 * host's plugins run in and when `admin.user` is left at Payload's default.
 */
const isAdminUser: Access = ({ req }) =>
  Boolean(req.user) && req.user?.collection === req.payload.config.admin.user

export const payloadFeatureFlags =
  (pluginOptions: PayloadFeatureFlagsConfig = {}) =>
  (config: Config): Config => {
    const {
      cache: cacheOption,
      collectionOverrides,
      defaultValue = false,
      disabled = false,
      enableCustomListView = false,
      enableReadOnlyNotice = true,
      enableRollouts = true,
      enableVariants = true,
      publicEndpoint = false,
    } = pluginOptions

    const collectionSlug = collectionOverrides?.slug || 'feature-flags'

    if (!config.collections) {
      config.collections = []
    }

    // Define default fields
    const defaultFields: Field[] = [
        {
          name: 'name',
          type: 'text',
          admin: {
            description: 'Unique identifier for the feature flag',
          },
          required: true,
          unique: true,
        },
        {
          name: 'description',
          type: 'textarea',
          admin: {
            description: 'Describe what this feature flag controls',
          },
        },
        {
          name: 'enabled',
          type: 'checkbox',
          admin: {
            description: 'Toggle this feature flag on or off',
          },
          defaultValue,
          required: true,
        },
        ...(enableRollouts ? [{
            name: 'rolloutPercentage',
            type: 'number' as const,
            admin: {
              condition: (data: any) => data?.enabled === true,
              description: 'Percentage of users who will see this feature (0-100)',
            },
            defaultValue: 100,
            max: 100,
            min: 0,
            validate: validateRolloutPercentage,
          }] : []),
        ...(enableVariants ? [{
            name: 'variants',
            type: 'array' as const,
            admin: {
              condition: (data: any) => data?.enabled === true,
              description: 'Define variants for A/B testing. Weights are percentages and may add up to at most 100.',
            },
            fields: [
              {
                name: 'name',
                type: 'text' as const,
                admin: {
                  description: 'Variant identifier (e.g., control, variant-a)',
                },
                required: true,
              },
              {
                name: 'weight',
                type: 'number' as const,
                admin: {
                  description: 'Percentage of users who get this variant. If the weights add up to less than 100, the first variant also gets the remainder.',
                },
                max: 100,
                min: 0,
                required: true,
              },
              {
                name: 'metadata',
                type: 'json' as const,
                admin: {
                  description: 'Additional data for this variant',
                },
              },
            ],
            validate: validateVariantWeights,
          }] : []),
        {
          name: 'tags',
          type: 'array' as const,
          admin: {
            description: 'Tags for organizing feature flags',
          },
          fields: [
            {
              name: 'tag',
              type: 'text' as const,
            },
          ],
        },
        {
          name: 'metadata',
          type: 'json',
          admin: {
            description: 'Additional metadata for this feature flag',
          },
        },
    ]

    // Apply field overrides if provided
    const fields = collectionOverrides?.fields
      ? collectionOverrides.fields({ defaultFields })
      : defaultFields

    // Extract field and admin overrides from collectionOverrides. Admin must be
    // merged key by key rather than spread wholesale: a blanket spread of the
    // user's admin object (whether here or via otherOverrides below) replaces the
    // components key and silently discards enableCustomListView.
    const {
      admin: adminOverride,
      endpoints: endpointsOverride,
      fields: _fieldsOverride,
      ...otherOverrides
    } = collectionOverrides || {}

    // `endpoints: false` in the overrides turns off custom endpoints for the
    // collection, so the public endpoint is not added in that case either.
    const endpoints: CollectionConfig['endpoints'] =
      endpointsOverride === false
        ? false
        : [
            ...(endpointsOverride || []),
            ...(publicEndpoint && !disabled ? [createPublicFlagsEndpoint(collectionSlug)] : []),
          ]

    // With a cache, any flag change has to clear it, so the invalidation hooks
    // run after the host's own afterChange / afterDelete hooks.
    const cache = resolveCacheOption(cacheOption)
    const invalidateCache = async ({ req }: { req?: PayloadRequest }) => {
      // `req` is absent only when a host calls the hook by hand without one.
      const logger = req?.payload?.logger
      try {
        await cache?.invalidate({ logger })
      } catch (error) {
        // Next.js control-flow errors (DynamicServerError and the like) carry
        // a string `digest` and must reach Next.js, so they are rethrown.
        // Other failures only mean the cache is not cleared until it
        // revalidates, which must not fail the flag change itself.
        if (error && typeof error === 'object' && typeof (error as { digest?: unknown }).digest === 'string') {
          // eslint-disable-next-line @typescript-eslint/only-throw-error -- rethrows Next.js control-flow objects unchanged, whatever their type
          throw error
        }
        warnInvalidationFailedOnce(error, logger)
      }
    }
    // The rollout and variant fields are hidden, and so skipped by Payload's
    // validation, while a flag is off; this hook checks them in that case.
    // It runs after the host's own beforeChange hooks, on their final data.
    const validateWhileSwitchedOff = createValidateWhileSwitchedOffHook({
      rollouts: enableRollouts,
      variants: enableVariants,
    })
    const hooks: CollectionConfig['hooks'] = {
      ...otherOverrides.hooks,
      beforeChange: [...(otherOverrides.hooks?.beforeChange || []), validateWhileSwitchedOff],
      ...(cache
        ? {
            afterChange: [...(otherOverrides.hooks?.afterChange || []), invalidateCache],
            afterDelete: [...(otherOverrides.hooks?.afterDelete || []), invalidateCache],
          }
        : {}),
    }

    // Create the feature flags collection with overrides
    const featureFlagsCollection: CollectionConfig = {
      slug: collectionSlug,
      admin: {
        description: 'Manage feature flags for your application',
        group: 'Configuration',
        useAsTitle: 'name',
        ...(adminOverride || {}),
        // `disabled` leaves out the plugin's admin components, and the custom
        // list view is one of them: its entry in the import map would
        // otherwise be the only reason a disabled plugin still loads plugin
        // UI. The collection then shows Payload's standard list view.
        components: enableCustomListView && !disabled ? {
          ...adminOverride?.components,
          views: {
            ...adminOverride?.components?.views,
            list: {
              Component: '@xtr-dev/payload-feature-flags/views#FeatureFlagsView'
            }
          }
        } : adminOverride?.components || {},
      },
      endpoints,
      fields,
      // Apply any other collection overrides
      ...otherOverrides,
      // Merged per operation, after the spread above: an override that sets
      // only some operations keeps the admin-only default for the others.
      // `read` has no default here, so Payload's applies (any logged-in user).
      access: {
        create: isAdminUser,
        delete: isAdminUser,
        update: isAdminUser,
        ...otherOverrides.access,
      },
      ...(hooks ? { hooks } : {}),
    }

    config.collections.push(featureFlagsCollection)

    // Record the configured slug so the server helpers read it instead of
    // searching the collections for one that looks like a feature flags
    // collection. Set before the disabled check because the collection (and
    // the helpers that read it) stay available when the plugin is disabled.
    // Merged into any existing entry so other plugin settings stored under
    // the same key are kept.
    const customConfig: FeatureFlagsCustomConfig = {
      ...config.custom?.[FEATURE_FLAGS_CUSTOM_KEY],
      collectionSlug,
      ...(enableReadOnlyNotice ? {} : { enableReadOnlyNotice: false }),
    }
    config.custom = {
      ...config.custom,
      [FEATURE_FLAGS_CUSTOM_KEY]: customConfig,
    }

    // The server helpers read the cache from here. Set before the disabled
    // check because the collection and the helpers stay usable when the plugin
    // is disabled, and the invalidation hooks above are added either way.
    if (cache) {
      const withCache: FeatureFlagsCustomConfig = {
        ...config.custom[FEATURE_FLAGS_CUSTOM_KEY],
        cache,
        collectionSlug,
      }
      config.custom = {
        ...config.custom,
        [FEATURE_FLAGS_CUSTOM_KEY]: withCache,
      }
    }

    /**
     * If the plugin is disabled, we still want to keep the collection
     * so the database schema is consistent which is important for migrations.
     */
    if (disabled) {
      return config
    }

    if (!config.endpoints) {
      config.endpoints = []
    }

    if (!config.admin) {
      config.admin = {}
    }

    if (!config.admin.components) {
      config.admin.components = {}
    }

    if (!config.admin.components.views) {
      config.admin.components.views = {}
    }

    // Add custom feature flags overview view. This is a root admin view, not a
    // collection view, so Payload never supplies user/permissions/collectionConfig
    // on its props (only /admin/collections/:slug routes get those) - collectionSlug
    // is threaded through via Component.serverProps so FeatureFlagsOverviewView can
    // derive the same values from initPageResult instead. See FeatureFlagsOverviewView.tsx.
    config.admin.components.views['feature-flags-overview'] = {
      Component: {
        exportName: 'FeatureFlagsOverviewView',
        path: '@xtr-dev/payload-feature-flags/views',
        serverProps: { collectionSlug },
      },
      path: '/feature-flags-overview',
    }

    return config
  }
