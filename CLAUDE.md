# CLAUDE.md

Guidance for AI agents working in this repository.

## Project

`@xtr-dev/payload-feature-flags`: a Payload CMS v3 plugin that adds a feature flags collection (toggles, percentage rollouts, weighted A/B variants), RSC helpers, React client hooks, an admin dashboard, an optional public evaluate endpoint and an optional cross-request cache.

## Commands

- `pnpm dev`: demo app (Next.js + Payload, SQLite) at http://localhost:3000
- `pnpm test`: Vitest suite (`dev/*.spec.ts`).
- `pnpm test:upgrade`: builds, then runs the upgrade test the xtr-dev plugins share ([runner and its README](https://github.com/xtr-dev/.github/blob/main/upgrade-test/README.md)). A host application gets the last published version, which creates the schema and stores flags (`upgrade-test/seed.mjs`). The build then replaces it, the schema is brought up to date, and `upgrade-test/assert.mjs` reads every flag back, checks that each user keeps their side of a rollout and their variant, and writes to the collection. SQLite by default, with migrations and with schema push; `DATABASE_ADAPTER=postgres` (starts a container with Docker, or uses `DATABASE_URI`) and `DATABASE_ADAPTER=mongodb` (in-memory replica set); `--mode migrations` or `--mode push` for one mode
- `pnpm lint` / `pnpm lint:fix`: ESLint (`@payloadcms/eslint-config`, type-aware)
- `pnpm knip`: knip in default and `--production` mode (`knip.jsonc`): unused files, exports and dependencies, and imports of packages that `package.json` does not list
- `pnpm build`: copy assets, emit types with `tsc`, compile with SWC into `dist/`
- `npx tsc --noEmit`: type check of `src`
- `pnpm dev:build`: production build of the demo app, which also type-checks `dev/` (needs no `dist/`: `dev/tsconfig.json` maps the package name to `src`)
- `pnpm generate:types` / `pnpm generate:importmap`: regenerate `dev/payload-types.ts` and the dev admin import map. Run `generate:importmap` after changing admin component paths.

## Architecture

Entry points (package.json `exports`), all built from `src/`:

- `.` (`src/index.ts`): `payloadFeatureFlags(options)`, option types, `createNextCache`, `DEFAULT_CACHE_TAG`, `isUserInRolloutBucket`, `selectVariantForUser`, the `FeatureFlag` / `FeatureFlagDocument` types, public endpoint types.
- `./rsc` (`src/exports/rsc.ts` → `src/hooks/server.ts`): `getFeatureFlag`, `isFeatureEnabled`, `getAllFeatureFlags`, `isUserInRollout`, `getUserVariant`, `getFeatureFlagsByTag`. Wrapped in React `cache()`; use the cross-request cache when configured.
- `./client` (`src/exports/client.ts` → `src/hooks/client.ts`): React hooks and `withFeatureFlag`, plus the bucketing helpers.
- `./views` (`src/exports/views.ts`): `FeatureFlagsView` (collection list view, `enableCustomListView`) and `FeatureFlagsOverviewView` (root view at `/admin/feature-flags-overview`). Both render `src/views/renderFeatureFlagsOverview.tsx`; they get different props (`ListViewServerProps` vs `AdminViewServerProps` + `serverProps.collectionSlug`). Payload puts a list view inside its admin template and a root view inside nothing, so `FeatureFlagsOverviewView` wraps its content in `DefaultTemplate` from `@payloadcms/next/templates` itself (`MinimalTemplate` for a visitor who is logged out or may not enter the panel). The server reads the flags with `overrideAccess: false` as the visitor, so the HTML and the client props hold what the REST API would return to that user (`dev/dashboard-access.spec.ts`). The root view takes headers and user from `initPageResult.req`. The list view gets no request, and its `user` prop lacks the fields that user may not read of their own document, so it authenticates the headers from `next/headers` with `executeAuthStrategies`. The client fetches the list on mount only when the server passed none.
- `./mcp` (`src/exports/mcp.ts` → `src/mcp/`): `featureFlagsMcp(options)` and `mergeMcp(...parts)`, options for `@payloadcms/plugin-mcp` that the host passes to `mcpPlugin` itself. The only entry point that imports `zod` (at run time) and the MCP plugin (types only); both are optional peer dependencies and no other entry point may import `src/mcp/`. By default it offers the three read tools and the collection's `find`; a tool that changes a flag is only returned when the host asks (`write`), and the collection's general `update`/`create`/`delete` only when named in `operations`. Keep that rule: the MCP plugin ticks every custom tool on API keys, existing ones included. `tools.ts` holds the six tools and their zod shapes, `flags.ts` the reads, the evaluation and the error mapping. Every handler acts as `req.user`, the owner of the MCP API key, with `overrideAccess: false`, `user` and `req`, and must not call the RSC helpers, which read regardless of access rules. A flag the user may not read is answered exactly like a missing one. `dev/mcp-tools.spec.ts` calls the handlers on a Payload instance with a query-based `read` rule and field-level access (set `TEST_DATABASE_URI` to run it on Postgres or MongoDB, see `dev/helpers/testDatabase.ts`); `dev/mcp-endpoint.spec.ts` talks JSON-RPC to the demo app's `POST /api/mcp`; `dev/mcp.test-d.ts` checks the pieces against the MCP plugin's option types. The CI job `mcp-versions` runs these three files against `@payloadcms/plugin-mcp` 3.88.0 (the peer floor) and a recent release, each with the `payload` and `@payloadcms/*` packages of the same version; raise the recent one when the repository moves to a newer Payload.

Other modules:

- `src/bucketing.ts`: per-flag deterministic hashing shared by the RSC helpers, the endpoint and the client hooks. Keep them in sync through this module only. `rolloutPercentage` null/undefined means everyone, 0 means nobody, a numeric string counts as its number and any other non-number means nobody. A `userId` of `''`, null or undefined means no user (`normalizeUserId`): not in any rollout, no variant, and the endpoint leaves `variant`/`inRollout` out. Every path reads the user ID through that function.
- `src/endpoints/publicFlags.ts`: `GET /api/<collection>/evaluate?names=..&userId=..` (`publicEndpoint`). Reads with `overrideAccess`, returns only name/enabled (+ variant/inRollout), answers unknown names as disabled.
- `src/cache.ts`: `FeatureFlagsCache` interface and the Next.js `unstable_cache` implementation; invalidated from the collection's `afterChange`/`afterDelete` hooks via `revalidateTag(tag, { expire: 0 })`.
- `src/types/index.ts`: `FeatureFlag` (what helpers and hooks return, no nulls, no id/timestamps) and `FeatureFlagDocument` (the stored document, nullable optional fields). `dev/types.test-d.ts` checks both against `dev/payload-types.ts`; it runs with `pnpm test` (Vitest typecheck).
- `src/validation.ts`: `validateRolloutPercentage`, the `rolloutPercentage` field's validation (refuses values that are not numbers, which Payload's own number check lets through as empty; then Payload's min/max check), and `validateVariantWeights`, the `variants` field's validation (total at most 100; skipped on the server when the stored weights are unchanged, so flags saved before the check can still be toggled).
- `src/utils/mappers.ts`: `toFeatureFlag` turns a document into a `FeatureFlag`, shared by client and server.
- Default access (`src/index.ts`, `isAdminUser`): `create`/`update`/`delete` only for users of the admin auth collection (`req.payload.config.admin.user`); `read` is left to Payload's default. `collectionOverrides.access` is merged per operation over these. `dev/access-defaults.spec.ts` covers it with its own Payload instance, because the demo config overrides every operation.
- The plugin stores its settings under `config.custom.payloadFeatureFlags` (`collectionSlug`, `cache`, and `enableReadOnlyNotice: false` when that option is off); the server helpers and the dashboard views read them from there. With `disabled: true` the collection is still added (schema stays stable) but the root view, the custom list view and the endpoint are not.

Tests live in `dev/` next to the demo app (`dev/payload.config.ts`, SQLite). The dev config sets `typescript.declare: false`, so `dev/payload-types.ts` does not augment Payload's types: the Local API is untyped there, and code that needs the app's document types imports them from that file.

## Conventions

- PR titles use conventional commits (`feat:`, `fix:`, `docs:`, `deps:`, `ci:`, ...); a `!` or a `BREAKING CHANGE` footer marks breaking changes.
- Never bump `package.json` versions or edit `CHANGELOG.md` in PRs.
- `pnpm.overrides` in `package.json` pins every `typescript` in the dependency tree to the version in `devDependencies`. `@payloadcms/eslint-config` depends on an older TypeScript of its own, and with two versions installed the type-aware lint rules can end up running on the older one and crash.
- The other `pnpm.overrides` entries are security floors for packages that only development tools pull in and whose parent pins a version with a published advisory: `happy-dom` (`@payloadcms/richtext-lexical` > `@lexical/headless` asks for 20), `esbuild` (`@payloadcms/db-sqlite` > `drizzle-kit` > `@esbuild-kit/*` asks for 0.18), `minimatch` and `@eslint/plugin-kit` (the eslint and typescript-eslint that `@payloadcms/eslint-config` pins). The published package has no `dependencies`, so none of them reach a host. Remove an entry once its parent asks for a fixed version itself; `pnpm audit` tells.
- `pnpm build` copies non-TypeScript files from `src/` to `dist/` with `scripts/copy-assets.mjs` (no dependency; it replaced `copyfiles`, which needs glob 7).
- A PR with a breaking change adds what hosts have to do to `UPGRADING.md`, under the version it will ship in. The README links there with absolute GitHub URLs, because the npm package holds only `dist`.
- CI (`.github/workflows/ci.yml`) runs `pnpm test`, `pnpm lint`, `pnpm knip`, `tsc --noEmit`, `pnpm build` and `pnpm dev:build` on every PR, the MCP suites on two more Payload versions (job `mcp-versions`), and the upgrade test on SQLite, Postgres and MongoDB (jobs `Upgrade`).
- Releases are manual: Actions → Release → Run workflow (`.github/workflows/release.yml`, the shared xtr-dev workflow using xtr-dev/changelog). It derives the version and changelog from commits since the last tag and runs `pnpm test` and `pnpm lint` first.
