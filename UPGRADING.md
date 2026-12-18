# Upgrading @xtr-dev/payload-feature-flags

What to change in your app for each version with breaking changes, newest first. Minor versions may contain breaking changes until 1.0.

A few patch releases are listed too. They changed a behaviour that an app may rely on, such as what a save accepts or the text of an error, so check them when you upgrade past them.

## To 0.8.0

A new entry point, `@xtr-dev/payload-feature-flags/mcp`, makes the flags usable through `@payloadcms/plugin-mcp`. It is an addition: nothing changes for an app that does not import it.

- `@payloadcms/plugin-mcp` (`^3.88.0`) and `zod` (`^3.25.0 || ^4.0.0`) are optional peer dependencies. Install them only when you import `/mcp`. A package manager does not ask for them otherwise, and the other entry points do not load them.
- Without options the entry point offers read tools only. `featureFlagsMcp({ write: true })` adds tools that change a flag.
- [Setup](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/mcp.md#setup) in docs/mcp.md shows the configuration.

Node.js 18 and 20 are no longer supported. `engines.node` was `^18.20.2 || >=20.9.0` and is now `^22.23.5 || ^24.22.3 || >=26.13.1`: Node.js 22 from 22.23.5, Node.js 24 from 24.22.3, or 26.13.1 and newer. It is the range Payload 3.94.2 declares, the version the plugin's tests run on. This affects you if your project runs on Node.js 18 or 20, or on an older release of 22 or 24 (`node --version` shows it).

- What you see: on a Node.js outside the range, npm prints `npm warn EBADENGINE Unsupported engine` for the package and installs it anyway, and pnpm installs it without a message. With `engine-strict` set, both refuse to install: npm with `EBADENGINE`, pnpm with `ERR_PNPM_UNSUPPORTED_ENGINE`. The plugin's code did not change for this, so nothing new fails at run time.
- What to do: move the project to a Node.js release in the range. If you cannot yet, stay on 0.7.0, the last version that declares the old range.
- Why: the plugin is developed and tested against Payload 3.94.2, which needs this range itself, and no CI job runs the plugin on Node.js 18 or 20. The old range promised versions that nothing checked.
- For an older Payload this is stricter than Payload's own requirement. The plugin still accepts `payload` `^3.56.0`, and Payload up to 3.90 declares `^18.20.2 || >=20.9.0` (3.91: `>=20.18.1`; 3.92 and 3.93: `^22.23.4 || >=24.22.1`). A project on such a Payload and on Node.js 20 satisfies Payload but not this package, and gets the engines message above from the plugin alone.

## To 0.7.0

An empty user ID means that there is no user. Upgrade your code if it can call `isUserInRollout`, `getUserVariant`, `useRolloutCheck`, `useVariantSelection`, `isUserInRolloutBucket` or `selectVariantForUser` with `''`, `null` or `undefined` as the user ID, for example `user?.id ?? ''` for a visitor who is not logged in. Calls that always pass a non-empty ID give the same results as before.

- Without a user ID the rollout functions and `useRolloutCheck` answer `false`, also for an enabled flag whose rollout is empty or 100, and the variant functions and `useVariantSelection` answer `null`. Up to 0.6.0 the helpers, the two bucketing functions and the hooks that read the collection (the default `source`) hashed the value: all callers passing `''` shared one bucket, so for each flag either all of them were inside the rollout or none were, and all got the same variant. `null` and `undefined` were hashed as the texts `null` and `undefined` in the same way.
- The public endpoint has always read `userId=` as not sent, and hooks with `source: 'public'` already answered `false` and `null` for `''`. They now do the same for `null`, which they sent as the text `null` before, and they leave the `userId` parameter out of the request when there is no user.
- What changes for visitors without an ID: a feature behind `isUserInRollout` or `useRolloutCheck` is off for them, where it was on for all of them when the rollout was 100 or empty, or when `''` happened to fall inside a partial rollout. A variant is `null`, where all of them got the same one. Check that your code handles `null` there.
- To find the calls, search for the six function names and look at what each passes as the user ID: a fallback such as `?? ''` or `|| ''`, an optional property, or state that starts as `''` before the ID is known.
- To keep the old behaviour, pass a fixed ID that is not empty for visitors without one, such as `userId || 'anonymous'`. They then share one bucket per flag as before, though not the bucket `''` had, so their rollout result and variant can differ from what they were. To treat each visitor separately, give them an ID in a cookie, as in step 3 of [Rollouts and variants](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/rollouts-and-variants.md).
- To show a feature to everyone, with or without an ID, check `isFeatureEnabled` or `useFeatureFlag`, which look at the switch only.
- The user ID parameter of these six functions is typed `string | null | undefined`, so `user?.id` can be passed without a fallback. A string that holds only spaces is still an ID and is hashed as passed, and a number is hashed as its decimal string, both as before.

## To 0.6.0

Upgrade if `read` access to your flags collection depends on the user: a rule in `collectionOverrides.access.read` that returns a query, or field-level `read` access on a field of the collection. Otherwise there is nothing to change in an app that has Payload's admin panel.

- **Security fix, versions 0.0.12 to 0.5.0.** The dashboard, at `/admin/feature-flags-overview` and as the list view with `enableCustomListView`, read the flags on the server without the collection's access rules. For a logged-in user whose `read` rule returns a query, such as the flags of their own team, the page's HTML and the data sent along with it held every flag, up to 1000, with all fields. That includes fields hidden from the user by field-level `read` access. A moment after the page opened, the browser replaced the table with the list from the REST API, which the user is allowed to see.

  Logged-out visitors and users whose `read` rule returns `false` got a notice without flags, and the REST and GraphQL APIs applied the rules all along.

  The dashboard now reads the list as the logged-in user with the access rules applied. If your `read` rule returns `true` or `false` only and no field has `read` access of its own, no user saw anything they could not also read over the API.
- The access rules of the flags collection now also run when the server renders the dashboard. They receive a new request with the visitor's headers and the logged-in user. Its `url` and `query` are not those of the page.
- The dashboard sends no request for the list when it opens, because the server's list is already the user's own. **Refresh** still loads it.
- `next` is a peer dependency, `>=15.2.3`. The list view reads the visitor's request headers from Next.js. An app with Payload's admin panel has `next` installed already.
- `@payloadcms/next` is a peer dependency, `^3.56.0` like `payload` and `@payloadcms/ui`. The admin panel is that package, so an app with the panel has it installed already. A package manager that checks peer dependencies reports it as missing only in an app without `@payloadcms/next`.
- The dashboard at `/admin/feature-flags-overview` is rendered inside the admin template, with the navigation, the header and a breadcrumb, and with a custom `Nav`, `header` or `actions` component if your config sets one. Up to 0.5.0 the page was the table alone. Its path, the view's export name and the plugin options are the same, so the import map does not have to be regenerated.
- The dashboard's line for a user without `update` access reads "Your account can view feature flags but cannot change them." It was "Read-Only Access: You can view feature flags but cannot edit them. Contact your administrator to request update permissions." Update tests that look for the old text. The new `enableReadOnlyNotice: false` option leaves the line out.

## To 0.5.0

Two types are no longer exported from `@xtr-dev/payload-feature-flags`. Only types change, so nothing changes at run time, and an app that does not import them has nothing to do.

- `PayloadID` is removed. Write `number | string`, or `FeatureFlagDocument['id']` for the id of a flag document.
- `FeatureFlagsCustomConfig` is removed. It described what the plugin stores under `config.custom.payloadFeatureFlags`, which is still `collectionSlug` and, with the `cache` option, `cache`. Code that reads those settings can declare the shape itself:

  ```typescript
  import type { FeatureFlagsCache } from '@xtr-dev/payload-feature-flags'

  type FeatureFlagsSettings = { cache?: FeatureFlagsCache; collectionSlug: string }
  ```

## To 0.4.3

Nothing to change in your app unless it matches on the text of log lines or of the client hooks' errors.

- With `cache` on, a flag changed outside a Next.js request (a seed script, `payload run`, a migration, a test) no longer prints the warning `Could not clear the feature flags cache` with a stack trace for every flag. The plugin logs one line per process at debug level through `payload.logger`. What is cached has not changed: a Next.js server in another process keeps its cached flags until `revalidate` runs out, as before.
- Other failures to clear the cache were printed with `console.error` and a stack on every save. They are now a warning through `payload.logger`, once per process for each distinct error message, with the stack only when the logger's level is `debug` or lower.
- The error of the client hooks after a failed request starts with the status code: `Failed to fetch feature flags: 403 Forbidden` where it was `Failed to fetch feature flags: Forbidden`. Over HTTP/2 and HTTP/3 it is `Failed to fetch feature flags: 403`, where the old text ended after the colon. Update code that compares the `error` string.
- `FeatureFlagsCache.invalidate` receives an optional argument `{ logger }`. Existing cache objects keep working without a change.

## To 0.4.1

A rollout percentage that is not a number no longer opens a flag to every user.

- Saving a flag with a `rolloutPercentage` that is not a number fails with a validation error. Up to 0.4.0 a request such as `PATCH` with `rolloutPercentage: "abc"` succeeded: SQLite stored an empty percentage, which opens the flag to every user, and Postgres stored `NaN`. Numbers, numeric strings such as `"20"` and an empty value are accepted as before.
- `isUserInRolloutBucket` reads a numeric string as its number, and returns `false` for any other value that is not a number, `null` or `undefined`. Up to 0.4.0 it returned `true` for every user in both cases, so `isUserInRolloutBucket(name, userId, '20')` included everyone and now includes 20%. `null` and `undefined` still mean everyone.
- The upgrade does not repair flags that already hold a percentage saved from text, so set their percentage again:
  - On SQLite the percentage is empty and the flag keeps reaching every user. Such a flag cannot be told apart from one whose percentage was cleared on purpose.
  - On Postgres the percentage is `NaN` (`SELECT name FROM feature_flags WHERE rollout_percentage = 'NaN'` lists them, with your own table name if you changed the slug). `isUserInRollout` and the public endpoint now answer `false` for these flags where they answered `true` before. The REST API returns `NaN` as `null`, so `useRolloutCheck` without `source: 'public'` still answers `true`. The flag can still be switched on and off while it holds `NaN`.

## To 0.4.0

0.4.0 limits `create`, `update` and `delete` on the flags collection to users of the admin auth collection (`admin.user`, `users` by default). Before 0.4.0 the plugin set no access rules, so any logged-in user of any auth collection could change flags.

- If your app has one auth collection, nothing changes.
- Users of other auth collections, including their API keys, get `403 Forbidden` when they create, change or delete a flag over REST or GraphQL, and Local API calls made with `overrideAccess: false` for such a user are refused. Reading is unchanged.
- Access functions you set in `collectionOverrides.access` are used as before. Operations you did not set get the new default instead of Payload's.
- To keep the old behaviour, set the three operations yourself:

  ```typescript
  payloadFeatureFlags({
    collectionOverrides: {
      access: {
        create: ({ req }) => Boolean(req.user),
        update: ({ req }) => Boolean(req.user),
        delete: ({ req }) => Boolean(req.user),
      },
    },
  })
  ```

0.4.0 also changes these:

- Saving a flag whose variant weights total more than 100 fails with a validation error. A flag stored with such weights can still be switched on and off and have its other fields changed through the API and the dashboard. Its weights have to total 100 or less the next time they are edited, and the admin edit form asks for that on any save while the flag is enabled.
- `disabled: true` also leaves out the custom list view. With both options set, the collection shows Payload's standard list view.
- `useFeatureFlag` and `useFeatureFlags` send a new request when the flag name or the list of names changes. Before 0.4.0 they kept the first result. `useFeatureFlags([])` sends no request.
- The dashboard loads up to 1000 flags after its reload in the browser. Before 0.4.0 it dropped to 100.

## To 0.3.0

0.3.0 changes the `FeatureFlag` type exported from `@xtr-dev/payload-feature-flags`. Only types change. Before 0.3.0 that type described a stored document, declared an `environment` field the plugin never adds, and did not allow `null`.

- If you used it for documents read with `payload.find` or the REST API, switch to `FeatureFlagDocument` and handle `null` for `description`, `rolloutPercentage`, `tags` and `variants`.
- For fields you added through `collectionOverrides.fields` (such as `environment`), use the type from your own generated `payload-types.ts`.

See [Types](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/reference.md#types).

## To 0.2.0

0.2.0 changes how users are bucketed ([#54](https://github.com/xtr-dev/payload-feature-flags/pull/54)):

- Rollouts and variants are bucketed per flag, from a hash of the flag name and user ID. Existing users get new buckets and new variants, so running experiments restart with a fresh split. Finish an experiment, or roll its winner out to 100%, before upgrading if you need to keep assignments.
- `rolloutPercentage: 0` means nobody. In 0.1.0 it let everyone in. Set it to 100, or clear it, if you relied on that.
- If you copied hashing code from an earlier README, switch to `isUserInRolloutBucket` and `selectVariantForUser`. See [Evaluating flags you fetched yourself](https://github.com/xtr-dev/payload-feature-flags/blob/main/docs/evaluating-flags-yourself.md).
- The admin dashboard is registered under the `FeatureFlagsOverviewView` export, so run `payload generate:importmap` after upgrading.

The full list of changes is in the [changelog](https://github.com/xtr-dev/payload-feature-flags/blob/main/CHANGELOG.md).
