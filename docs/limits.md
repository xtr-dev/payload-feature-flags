# Limits and caveats

- A flag has one value per database. Environments that share a database share flags, and the plugin has no export or sync for copying flags from one database to another.
- CI tests the plugin on SQLite only. The suite was run by hand on Postgres 16 (`@payloadcms/db-postgres` 3.94.2), where all tests pass, and on MongoDB 7 (`@payloadcms/db-mongodb` 3.94.2), where all pass except one that expects `null` for a field that was never set. MongoDB leaves such a field out of the document. The helpers and hooks handle both.
- Flag names are plain strings. There are no typed flag names, and a misspelled name reads as off.
- There is no built-in way to override a flag in tests or local development. Create or update the flag document instead, for example `payload.create({ collection: 'feature-flags', data: { name: 'new-checkout', enabled: true } })`.
- `getAllFeatureFlags`, `getFeatureFlagsByTag`, `useFeatureFlags` and the dashboard each read at most 1000 flags and leave out the rest without an error.
- The collection keeps no history of flag changes unless you turn on `versions` through `collectionOverrides`.
- With `cache` on, a flag changed before Next.js has served its first request, such as in `onInit`, does not clear the cache. The plugin logs one line at debug level and the cached values stay until `revalidate` runs out. Changes made later outside a request, for example from a Payload job, do clear it.
- The field descriptions and the dashboard are in English only.
