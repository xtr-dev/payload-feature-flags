# Feature flags over MCP

`@xtr-dev/payload-feature-flags/mcp` exports `featureFlagsMcp` and `mergeMcp`. They build options for [`@payloadcms/plugin-mcp`](https://payloadcms.com/docs/plugins/mcp), Payload's MCP server plugin, so that an MCP client can list, evaluate, explain and change feature flags. [Setup](#setup) has the install command and the configuration, and the sections after it have the details.

## Setup

[`@payloadcms/plugin-mcp`](https://payloadcms.com/docs/plugins/mcp) turns a Payload app into an MCP server, so that an AI client such as Claude can work with its data. The entry point `@xtr-dev/payload-feature-flags/mcp` gives that plugin the flags collection with a description written for a model, three tools that answer questions about flags, and, when you ask for them, three tools that change a flag.

It needs `@payloadcms/plugin-mcp` 3.88.0 or newer and `zod` (3.25 or newer, or 4). Both are optional peer dependencies: an app that does not import `/mcp` needs neither.

```bash
pnpm add @payloadcms/plugin-mcp zod
```

Install the release of `@payloadcms/plugin-mcp` with the same version number as your `payload`. Each release of it accepts exactly that Payload version.

```typescript
import { buildConfig } from 'payload'
import { mcpPlugin } from '@payloadcms/plugin-mcp'
import { payloadFeatureFlags } from '@xtr-dev/payload-feature-flags'
import { featureFlagsMcp } from '@xtr-dev/payload-feature-flags/mcp'

export default buildConfig({
  // ...
  plugins: [
    payloadFeatureFlags(),
    mcpPlugin(featureFlagsMcp()),
  ],
})
```

`featureFlagsMcp()` returns options for `mcpPlugin`: `collections` with the flags collection, and `mcp.tools`. To add your own options or the pieces of another plugin, merge them with `mergeMcp` from the same entry point:

```typescript
import { featureFlagsMcp, mergeMcp } from '@xtr-dev/payload-feature-flags/mcp'

mcpPlugin(
  mergeMcp(featureFlagsMcp(), {
    collections: { posts: { enabled: { find: true } } },
    mcp: { serverOptions: { serverInfo: { name: 'My app', version: '1.0.0' } } },
  }),
)
```

The MCP server is at `POST /api/mcp`. A client connects with an API key from the **MCP > API Keys** collection that the MCP plugin adds to the admin panel, sent as `Authorization: Bearer <key>`.

Without options, nothing can change a flag over MCP. You get these three tools and `findFeatureFlags`, the MCP plugin's own find tool for the collection:

| Tool | What it does |
| --- | --- |
| `featureFlags_list` | Lists flags with their state. Filters: `enabled`, `tag`, `hasRollout` (a percentage below 100), `hasVariants`. |
| `featureFlags_evaluate` | For one flag and one user ID: `enabled`, `inRollout` and `variant`, the answers of `isFeatureEnabled`, `isUserInRollout` and `getUserVariant`. |
| `featureFlags_explain` | The same answers with the reason for each: the flag is switched off, no user ID was given, the user's bucket is outside the percentage, the flag has no variants. |

### Write tools

`write` adds tools that change a flag. `true` adds all three, and a list adds the ones it names:

```typescript
featureFlagsMcp({ write: true })
featureFlagsMcp({ write: ['setEnabled', 'setRollout'] })
```

| Tool | What it changes |
| --- | --- |
| `featureFlags_setEnabled` | Switches one flag on or off. |
| `featureFlags_setRollout` | Sets the rollout percentage of one flag, 0 to 100. |
| `featureFlags_setVariants` | Replaces the variants of one flag. The weights may total at most 100. |

Before you turn them on: the MCP plugin ticks every custom tool on an API key by default. A write tool you add is available to every key created afterwards, and also to the keys that already exist, until someone unticks its box on that key. Open your keys after adding a write tool. The collection's `update` access for the key's owner then decides whether a call succeeds.

The MCP plugin's general tools for the collection, `updateFeatureFlags`, `createFeatureFlags` and `deleteFeatureFlags`, are off as well. `updateFeatureFlags` takes any field and also a query, and then changes every flag that the query matches in one call, so prefer the three tools above for a model. To offer a general tool anyway, name it: `featureFlagsMcp({ operations: { update: true } })`. Their boxes on a key start unticked.

### Access and API keys

An API key acts as the user who owns it. Every tool reads and writes as that user, with the access rules, field-level access, validation and hooks of the flags collection, so a key can see and change what its owner can over the REST API and nothing else. A flag the owner may not read is answered like a flag that does not exist.

Each API key has a checkbox per tool and per collection operation. A tool that is not ticked is neither listed nor callable with that key. The boxes of the `featureFlags_...` tools start ticked, on new keys and on existing ones, and the boxes of the collection's operations (**Find**, **Update**) start unticked.

To leave a read tool out for every key, pass `featureFlagsMcp({ tools: { explain: false } })`.

## Requirements

- `@payloadcms/plugin-mcp` 3.88.0 or newer. From that version the plugin hands a tool the user who owns the API key as `req.user`, which the tools act as. With an older version every tool answers with the error `unauthenticated`.
- Each release of `@payloadcms/plugin-mcp` has an exact peer dependency on the `payload` release of the same number, so in practice this means Payload 3.88.0 or newer for the `/mcp` entry point. The rest of this package keeps working from Payload 3.56.0.
- `zod` 3.25 or newer, or zod 4, installed in your app. The tools' argument schemas are built with your copy.

  They use the zod 3 API from `zod/v3`, which both majors include. The MCP server then lists the same argument schemas with either major, bounds and descriptions included.

The MCP plugin has no stable way for another plugin to add tools to it, which is why you pass the result of `featureFlagsMcp()` to `mcpPlugin` yourself.

## Options

```typescript
featureFlagsMcp({
  collectionSlug: 'feature-flags',
  description: undefined,
  operations: { find: true },
  tools: undefined,
  write: false,
})
```

| Option | Default | Effect |
| --- | --- | --- |
| `collectionSlug` | `'feature-flags'` | Slug of the flags collection. Set it when you changed `collectionOverrides.slug` in `payloadFeatureFlags`. A slug that is not a collection of the app makes every tool answer with the error `not_configured`. |
| `description` | written by the plugin | The text a model reads on `findFeatureFlags` and the collection's other tools. The MCP plugin shows one description on all of them. The default explains what a flag, a rollout and a variant are and points to the tools that are offered. |
| `write` | `false` | Adds tools that change a flag. `true` adds `setEnabled`, `setRollout` and `setVariants`. A list adds the ones it names: `['setEnabled', 'setRollout']`. |
| `tools` | all three read tools | `{ explain: false }` leaves one read tool out (`list`, `evaluate`, `explain`). `false` leaves all three out. |
| `operations` | `{ find: true }` | Which of the MCP plugin's own collection tools to offer: `find`, `update`, `create`, `delete`. What you pass is merged over the default, so `{ update: true }` offers find and update. `false` leaves the collection out. |

A tool or operation that is not offered has no checkbox on the API keys.

With the defaults nothing can change a flag over MCP. You turn on each way to change one by name: a write tool through `write`, a general collection tool through `operations`. The two are independent. `write: true` does not offer `updateFeatureFlags`.

`updateFeatureFlags` is off by default for a reason of its own. It accepts every field of the collection and a `where` query, and with a query it updates all matching flags in one call. A model that means to switch one flag off can switch many. The write tools take one flag name and change one field.

## Combining with other options

`mcpPlugin` takes one options object. `mergeMcp(...parts)` combines several:

```typescript
mcpPlugin(mergeMcp(featureFlagsMcp(), anotherPluginMcp(), { collections: { posts: { enabled: true } } }))
```

- `collections` and `globals` are merged per slug. When two parts name the same slug, the properties of the later part replace those of the earlier one. Pass `{ collections: { 'feature-flags': { description: '...' } } }` last to change one property.
- `mcp.tools`, `mcp.prompts` and `mcp.resources` are joined in the order of the parts.
- `mcp.handlerOptions` and `mcp.serverOptions` are merged per property. Every other option is taken from the last part that sets it.

`mergeMcp` throws when two tools would get the same checkbox on the API key. The MCP plugin names the checkbox after the tool with dashes, underscores and spaces removed, so `featureFlags_list` and `feature-flags-list` collide. Without the check Payload stops at start-up with a duplicate-field error that does not name the tools.

For one plugin you can also spread the result: `mcpPlugin({ ...featureFlagsMcp(), userCollection: 'admins' })`.

## Who a tool acts as

An API key belongs to one user, and a request with that key runs as that user. Each tool calls Payload's Local API with `overrideAccess: false`, that user and the request, as the MCP plugin's own collection tools do. The result:

- The collection's `read` rule decides which flags a tool returns, also when the rule returns a query.
- Field-level `read` access removes fields from the output. When a hidden field is needed for an answer, the answer is `null` and `hiddenFields` names the field. A hidden field cannot be used as a filter in `featureFlags_list`.
- The collection's `update` rule decides whether a write tool may change a flag. Field validation and the collection's hooks run, including the cache invalidation of the `cache` option.
- A flag the user may not read is answered exactly like a name that does not exist, so a tool does not show which names are taken.

The helpers from `/rsc` and the public endpoint read flags regardless of access rules. The tools do not use them.

By default every logged-in user may read flags and only users of the admin collection may change them. See [Access control](access-control.md).

## The checkboxes on an API key

The MCP plugin stores, per API key, a checkbox for each collection operation and each tool. It registers only the ticked ones for a request with that key, so an unticked tool is missing from `tools/list` and a call to it fails with `Tool featureFlags_setEnabled not found`.

- The box of every `featureFlags_...` tool starts ticked. That is the MCP plugin's default for all custom tools, and it holds for the write tools as well.
- It also holds for keys that existed before you added the tools. In a test on SQLite, Postgres and MongoDB, a key created before `featureFlagsMcp({ write: true })` was added to the config listed all six tools after the restart, without anyone editing the key. Payload's development schema push updated the SQL databases. A migration was not tested.
- The boxes of the collection's operations (**Find**, **Update**, ...) start unticked, on new and on existing keys.
- A key with nothing ticked gets `Method not found` for `tools/list`, not an empty list.

So after you turn on a write tool, open the existing keys and untick it where it does not belong.

The checkbox and the access rules both have to allow a call. A key of an admin with `featureFlagsSetEnabled` unticked cannot switch a flag, and a key of a user without `update` access cannot either, whatever is ticked.

## Tools

Every tool returns one text block that holds JSON without whitespace. The MCP plugin passes text only, and JSON gives a model named fields at a small size. A failed call has `isError: true` and the JSON `{ "error": "<code>", "message": "<sentence>" }`.

A flag in the output has `name`, `description` (when set), `enabled`, `rolloutPercentage` (`null` when empty), `variants` as `{ name, weight }` and `tags` as strings. Row ids, timestamps, `metadata` and fields you added are left out. `findFeatureFlags` returns whole documents.

### `featureFlags_list`

Arguments, all optional: `enabled` (boolean), `tag` (string), `hasRollout` (boolean: a rollout percentage below 100), `hasVariants` (boolean), `limit` (1 to 200, default 50).

```json
{"flags":[{"name":"new-checkout","enabled":true,"rolloutPercentage":30,"variants":[{"name":"control","weight":50},{"name":"one-page","weight":50}],"tags":["checkout"]}],"total":1}
```

The flags are sorted by name. `total` counts every match and `flags` holds the first `limit`. When there are more matches than `limit`, the output has a `note` field that says so. The tool reads at most 500 flags and adds a `truncated` field when it reached that number, because `total` can then be too low.

### `featureFlags_evaluate`

Arguments: `name` (the flag's name), `userId` (string or number, optional).

```json
{"name":"new-checkout","enabled":true,"found":true,"inRollout":false,"userId":"user-1","variant":"control"}
```

`enabled`, `inRollout` and `variant` are what `isFeatureEnabled`, `isUserInRollout` and `getUserVariant` return for the same flag and user ID. Without `userId`, or with an empty one, `inRollout` is `false` and `variant` is `null`, as described in [The user ID](evaluation.md#the-user-id). A name without a readable flag gives `found: false` and everything off.

### `featureFlags_explain`

Same arguments. The output adds `why`, one sentence per answer, and `flag`, the flag's settings:

```json
{"name":"new-checkout","found":true,"userId":"user-1","enabled":true,"inRollout":false,"variant":"control","why":["The flag is switched on, so isFeatureEnabled answers true for everyone.","The rollout is 30%. User \"user-1\" falls in bucket 49 of 0-99 for this flag and buckets below 30 are inside, so isUserInRollout answers false.","User \"user-1\" falls in variant bucket 22 of 0-99, which the weights give to \"control\" (buckets past the total weight go to the first variant). The variant does not depend on the rollout."],"flag":{"name":"new-checkout","enabled":true,"rolloutPercentage":30,"variants":[{"name":"control","weight":50},{"name":"one-page","weight":50}],"tags":["checkout"]}}
```

### `featureFlags_setEnabled`, `featureFlags_setRollout`, `featureFlags_setVariants`

Offered only with the `write` option.

| Tool | Arguments |
| --- | --- |
| `featureFlags_setEnabled` | `name`, `enabled` (boolean) |
| `featureFlags_setRollout` | `name`, `percentage` (number, 0 to 100) |
| `featureFlags_setVariants` | `name`, `variants` (at most 50 of `{ name, weight }`, weight 0 to 100) |

Each changes one field of one flag and returns the flag after the change with the old value of that field:

```json
{"changed":true,"flag":{"name":"new-checkout","enabled":true,"rolloutPercentage":30,"variants":[],"tags":[]},"previous":{"rolloutPercentage":100}}
```

- When the flag already has the value, nothing is saved, the collection's hooks do not run, and the answer is `{"changed":false,"flag":{...}}`.
- `featureFlags_setRollout` does not switch a flag on, and has no way to empty the percentage. 100 has the same effect as empty.
- `featureFlags_setVariants` replaces the whole list. A variant that keeps its name keeps its stored `metadata`, and an empty list removes all variants. The collection refuses weights that total more than 100 with its own message, also for a flag that is switched off.
- With `enableRollouts: false` or `enableVariants: false` the matching tool answers with the error `unsupported`.

### Error codes

| `error` | Meaning |
| --- | --- |
| `not_found` | No flag of that name that the key's user can read. Write tools only: the read tools answer `found: false`. |
| `forbidden` | The user may not update the flag, or filtered on a field the user may not read. Nothing was changed. |
| `invalid` | The collection's validation refused the value. The message names the field. |
| `unsupported` | Rollouts or variants are turned off in the plugin options. |
| `unauthenticated` | The request has no user: the MCP plugin is older than 3.88.0, or the handler was called outside it. |
| `not_configured` | `collectionSlug` is not a collection of the app. |
| `failed` | Another error, such as a database failure. The message is fixed and the details are in the server log. |

Arguments that do not fit a tool's schema never reach the tool: the MCP server answers `Input validation error` with the offending argument.

## Limits

- No tool creates or deletes a flag. Turn on `operations: { create: true, delete: true }` for the MCP plugin's collection tools.
- The entry point adds no MCP prompts or resources. A resource with all flags would repeat `featureFlags_list` and add one more checkbox to every key.
- The tools do not detect field-level `read` access on the `name` or `weight` of a single variant.
- The descriptions and messages are in English only.
- `@payloadcms/plugin-mcp` marks parts of its API as experimental. CI runs the MCP test suites of this repository against the oldest supported release, 3.88.0, and against 3.96.0, each with the Payload release of the same number, next to the version in `package.json`. Releases in between and after are not tested one by one.
