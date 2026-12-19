# Payload Feature Flags

<p align="center">
  <img src="https://raw.githubusercontent.com/xtr-dev/payload-feature-flags/main/.github/assets/logo.svg" width="96" height="96" alt="">
</p>
<p align="center">
  <a href="https://www.npmjs.com/package/@xtr-dev/payload-feature-flags"><img src="https://img.shields.io/npm/v/@xtr-dev/payload-feature-flags" alt="npm version"></a>
  <a href="https://github.com/xtr-dev/payload-feature-flags/actions/workflows/ci.yml"><img src="https://github.com/xtr-dev/payload-feature-flags/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="https://payloadcms.com"><img src="https://img.shields.io/npm/dependency-version/@xtr-dev/payload-feature-flags/peer/payload" alt="Payload peer dependency range"></a>
  <a href="https://github.com/xtr-dev/payload-feature-flags/blob/main/LICENSE"><img src="https://img.shields.io/npm/l/@xtr-dev/payload-feature-flags" alt="License"></a>
  <a href="https://plugins.xtr.dev/feature-flags/"><img src="https://img.shields.io/badge/docs-plugins.xtr.dev-informational" alt="Documentation"></a>
</p>

Feature flags for Payload CMS v3, stored in a collection in your own database and edited in the admin panel. It is for Payload apps that want on/off switches, percentage rollouts and weighted variants without an external flag service.

<p align="center"><img src="https://raw.githubusercontent.com/xtr-dev/payload-feature-flags/main/.github/assets/screenshots/flags-overview.png" width="820" alt="The plugin's dashboard in the Payload admin panel, under the panel's header with the breadcrumb Feature Flags Overview: a table of six flags with their status, description, enabled checkbox, rollout percentage, variant count and tags, and totals underneath."></p>

## Quick start

1. Install the package.

   ```bash
   pnpm add @xtr-dev/payload-feature-flags
   ```

2. Add the plugin to your Payload config.

   ```typescript
   import { buildConfig } from 'payload'
   import { payloadFeatureFlags } from '@xtr-dev/payload-feature-flags'

   export default buildConfig({
     // ...
     plugins: [payloadFeatureFlags()],
   })
   ```

3. Regenerate the admin import map, because the plugin adds a page to the admin panel: the dashboard at `/admin/feature-flags-overview` ([Admin dashboard](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/admin-dashboard.md)). If you use generated types, regenerate those too.

   ```bash
   pnpm payload generate:importmap
   pnpm payload generate:types
   ```

4. Update the database schema. The plugin adds the `feature-flags` collection. On SQL databases that is the table `feature_flags`, plus `feature_flags_variants` and `feature_flags_tags` for the variants and tags a flag can carry. On Postgres or SQLite with migrations, create and run one:

   ```bash
   pnpm payload migrate:create add-feature-flags
   pnpm payload migrate
   ```

   In development these adapters push the schema when the app starts, and MongoDB needs no migration. The two commands and the table names were checked on Postgres 16.

5. Start your app, log in to the admin panel and open **Feature Flags** in the **Configuration** group. This is the collection's list view. Create a flag with the name `new-checkout`, tick **Enabled** and save.

6. Read the flag in a server component.

   ```tsx
   import config from '@payload-config'
   import { getPayload } from 'payload'
   import { isFeatureEnabled } from '@xtr-dev/payload-feature-flags/rsc'

   // Render on every request. Without this line Next.js prerenders the page
   // at build time and keeps showing the value the flag had then.
   export const dynamic = 'force-dynamic'

   export default async function Page() {
     const payload = await getPayload({ config })
     const enabled = await isFeatureEnabled('new-checkout', payload)

     return <p>new-checkout is {enabled ? 'on' : 'off'}</p>
   }
   ```

   The page shows `new-checkout is on`. Untick **Enabled**, save and reload, and it shows `off`.

## Requirements

| | |
| --- | --- |
| Peer dependencies | `payload`, `@payloadcms/next` and `@payloadcms/ui` ^3.56.0, `next` >=15.2.3, `react` ^19.1.0 |
| Node.js | ^22.23.5, ^24.22.3 or >=26.13.1 |
| Next.js | The version your Payload release requires. Tested with Next.js 16.4 and Payload 3.94. |
| Database | Any Payload database adapter. The plugin adds one collection with standard field types. CI runs the test suite on SQLite only, and the upgrade from the last published version on SQLite, Postgres and MongoDB. The suite was also run by hand on Postgres 16 and MongoDB 7 with Payload 3.94: see [Limits and caveats](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/limits.md). |
| Optional peer dependencies | `@payloadcms/plugin-mcp` ^3.88.0 and `zod` ^3.25.0 or ^4.0.0, only for the [`/mcp` entry point](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/mcp.md) |
| Environment variables | None |

The dashboard is part of Payload's admin panel, which needs Next.js and `@payloadcms/next`. When the dashboard replaces the collection's list view, it reads the visitor's request headers from Next.js. The plugin's `cache` option ([Caching](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/custom-cache.md)) uses the Next.js data cache.

## What it covers

Each topic has its own page in [`docs/`](https://github.com/xtr-dev/payload-feature-flags/tree/main/docs):

- [Rollouts and variants](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/rollouts-and-variants.md): a 20% rollout split over two variants, with a cookie ID for anonymous visitors.
- [How a flag is evaluated](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/evaluation.md): which helper looks at what, results for missing flags and failures, the user ID and bucketing.
- [Access control](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/access-control.md): the default rules and how to change them.
- [Reading flags on the server](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/server-helpers.md): the `/rsc` helpers and static rendering.
- [Reading flags in client components](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/client-hooks.md): the React hooks and their options.
- [Public endpoint](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/public-endpoint.md): flags for logged-out visitors without opening `read` access.
- [Evaluating flags you fetched yourself](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/evaluating-flags-yourself.md): the bucketing functions and document types.
- [Caching](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/custom-cache.md): the `cache` option and custom stores.
- [Admin dashboard](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/admin-dashboard.md): the overview page and inline editing.
- [Use with the Payload MCP plugin](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/mcp.md): tools for AI clients to read and change flags.
- [Reference](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/reference.md): plugin options, collection fields, entry points and types.
- [Limits and caveats](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/limits.md) and [Troubleshooting](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/troubleshooting.md).

The full manual, with all of these pages, is at [plugins.xtr.dev/feature-flags](https://plugins.xtr.dev/feature-flags/).

## Limits

The plugin does not record which user saw which variant, so it has no analytics or experiment results. It has no targeting rules other than the percentage, no scheduling and no per-environment values. A flag has one value per database.

Before you build on the quick start, check three things:

- Who can read and change flags. Users of the admin auth collection (`admin.user`, `users` by default) can create, change and delete flags. Any logged-in user of any auth collection, customers included, can read whole flags over the REST and GraphQL API, with percentages, weights and the free-form `metadata` field. [Access control](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/access-control.md) shows how to restrict reading and how to let logged-out visitors use the React hooks. The helpers are not affected by access rules.
- `isFeatureEnabled` and `getUserVariant` ignore the rollout percentage. For an enabled flag at 10% or at 0%, `isFeatureEnabled` returns `true`, and `getUserVariant` returns a variant to users outside the rollout too. For a flag with a percentage, check `isUserInRollout` first.
- Static pages: the helpers do not make a route dynamic. See [Static rendering](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/server-helpers.md#static-rendering).

[Limits and caveats](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/limits.md) lists the rest.

## Live demo

[Kiln](https://kiln.xtr.dev/) is a demo site for a made-up ceramics studio, built on Payload with this plugin and five other xtr-dev plugins. Flags pick one of two variants of the hero on the [homepage](https://kiln.xtr.dev/) (60/40), switch [/gift-cards](https://kiln.xtr.dev/gift-cards) and [/shop](https://kiln.xtr.dev/shop) on and off, show a banner on the shop and roll a new booking form out to half of the members.

The flag panel on [/showcase#feature-flags](https://kiln.xtr.dev/showcase#feature-flags) shows what was decided for your browser and lets you preview the other hero variant.

Kiln records views and clicks itself for an experiment results page in its admin panel. That page is part of the site, not of this plugin. The plugin is configured in [`src/plugins/featureFlags.ts`](https://github.com/xtr-dev/payload-showcase/blob/main/src/plugins/featureFlags.ts).

## Works with

All xtr-dev plugins are listed on [plugins.xtr.dev](https://plugins.xtr.dev/).

## Upgrading

[UPGRADING.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/UPGRADING.md) says what to change for each version, and the [changelog](https://github.com/xtr-dev/payload-feature-flags/blob/main/CHANGELOG.md) lists every change.

UPGRADING.md lists the breaking changes of each version, newest first, and the patch releases that changed a behaviour an app may rely on. One of them changes who can edit flags: since 0.4.0 only users of the admin auth collection can create, change and delete flags, where before any logged-in user of any auth collection could. The 0.4.0 section has the snippet that restores the old behaviour.

**v0.x:** minor versions may contain breaking changes until 1.0. Read the upgrade notes before you move to a new minor version.

## Development

`pnpm install`, then `pnpm dev` for the demo app (SQLite, described in [dev/README.md](https://github.com/xtr-dev/payload-feature-flags/blob/main/dev/README.md)), `pnpm test`, `pnpm lint` and `pnpm build`. `pnpm test:upgrade` upgrades a database that the last published version filled to the build.

## License

MIT. Report bugs and ask questions in the [issue tracker](https://github.com/xtr-dev/payload-feature-flags/issues).
