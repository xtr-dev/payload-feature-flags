# Reference

## Plugin options

All options are optional.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `defaultValue` | `boolean` | `false` | Initial value of `enabled` for a new flag. |
| `enableRollouts` | `boolean` | `true` | Add the `rolloutPercentage` field. When `false`, `isUserInRollout` returns `true` for every enabled flag. |
| `enableVariants` | `boolean` | `true` | Add the `variants` field. When `false`, `getUserVariant` returns `null`. |
| `enableCustomListView` | `boolean` | `false` | Replace the collection's list view with the [dashboard](admin-dashboard.md), which has no button for creating a flag. No effect while `disabled` is `true`. |
| `enableReadOnlyNotice` | `boolean` | `true` | Show the line "Your account can view feature flags but cannot change them." on the [dashboard](admin-dashboard.md) to a user without `update` access. Set it to `false` when your admin panel has its own read-only notice. |
| `publicEndpoint` | `boolean` | `false` | Add `GET /api/<slug>/evaluate`. See [Public endpoint](public-endpoint.md). |
| `cache` | `boolean`, options or cache object | `false` | Cache the helpers across requests. See [Caching](custom-cache.md). |
| `collectionOverrides` | `CollectionOverrides` | | Changes to the collection, such as its slug, fields and access rules. |
| `disabled` | `boolean` | `false` | Does not turn flags off. Leaves out the plugin's admin pages and the public endpoint, and keeps the collection. |

`disabled: true` does not turn flags off. To turn a flag off, untick **Enabled** on it. The option leaves out the `/admin/feature-flags-overview` page, the custom list view and the public endpoint, and keeps the collection.

The helpers, the client hooks with `source: 'collection'` and the cache keep working, and the database schema stays the same, so no migration is needed. Taking the plugin out of `plugins` would instead remove the collection from the schema.

Changing `enableRollouts`, `enableVariants`, the slug or the fields changes the database schema, so Postgres and SQLite need a new migration.

`collectionOverrides` accepts any Payload `CollectionConfig` property:

- `slug` replaces the default `feature-flags`. The helpers and the dashboard follow it. The client hooks need `collectionSlug` on every call (`useFeatureFlag('new-checkout', { collectionSlug: 'my-feature-flags' })`), and the REST and public endpoint paths change with it.
- `fields` is a function that receives the default fields and returns the fields to use, for example `({ defaultFields }) => [...defaultFields, { name: 'expiresAt', type: 'date' }]`.
- `admin` is merged over the plugin's defaults (`group: 'Configuration'`, `useAsTitle: 'name'` and a description).
- `endpoints` are kept, and the public endpoint is added after them.
- `hooks` are kept. With `cache` on, the plugin's cache-clearing hooks run after your `afterChange` and `afterDelete` hooks.
- `access` is merged per operation over the plugin's defaults. See [Access control](access-control.md).
- Everything else, such as `versions`, is passed to Payload as given.

## Collection fields

| Field | Type | Notes |
| --- | --- | --- |
| `name` | text, required, unique | The identifier you pass to helpers and hooks. Any string works. Letters, digits, `-` and `_` keep URLs and logs readable. |
| `description` | textarea | |
| `enabled` | checkbox, required | Defaults to the `defaultValue` option. |
| `rolloutPercentage` | number, 0 to 100 | Defaults to 100. Empty means everyone, 0 means nobody. Saving a value that is not a number fails with a validation error. |
| `variants` | array of `name` (text, required), `weight` (number 0 to 100, required), `metadata` (JSON) | Weights may total at most 100. [Bucketing](evaluation.md#bucketing) says what happens when they total less. |
| `tags` | array of `tag` (text) | Used by `getFeatureFlagsByTag` and the dashboard's search. |
| `metadata` | JSON | Free-form data for your own code. The plugin does not read it. |

In the admin edit form, `rolloutPercentage` and `variants` are only shown while **Enabled** is ticked.

The collection is a normal Payload collection, so the REST and GraphQL APIs and the Local API work on it and follow its access rules.

## Entry points

| Import path | Exports |
| --- | --- |
| `@xtr-dev/payload-feature-flags` | `payloadFeatureFlags`, `isUserInRolloutBucket`, `selectVariantForUser`, `createNextCache` and `DEFAULT_CACHE_TAG` (both described in [docs/custom-cache.md](custom-cache.md)), and the types |
| `@xtr-dev/payload-feature-flags/rsc` | The [helpers](server-helpers.md) |
| `@xtr-dev/payload-feature-flags/client` | The [client hooks](client-hooks.md), `withFeatureFlag`, `isUserInRolloutBucket`, `selectVariantForUser` |
| `@xtr-dev/payload-feature-flags/mcp` | `featureFlagsMcp` and `mergeMcp`, for [`@payloadcms/plugin-mcp`](mcp.md). The only entry point that needs `zod` and the MCP plugin installed. |
| `@xtr-dev/payload-feature-flags/views` | The dashboard components. Payload loads them through the import map. Your code does not import them. |

## Types

`FeatureFlag` is what the helpers and client hooks return. It is exported from `@xtr-dev/payload-feature-flags`, `/rsc` and `/client`. Empty optional fields are `undefined`, never `null`.

```typescript
interface FeatureFlag {
  name: string
  enabled: boolean
  description?: string
  /** Absent when the flag has no gradual rollout, which means everyone is in. */
  rolloutPercentage?: number
  variants?: Array<{ name: string; weight: number; metadata?: any }>
  tags?: Array<{ tag: string }>
  metadata?: any
}
```

For documents you read yourself with `payload.find` or the REST API, the package exports `FeatureFlagDocument`. [docs/evaluating-flags-yourself.md](evaluating-flags-yourself.md#document-types) describes it, and says which type to use for fields you added through `collectionOverrides.fields`.
