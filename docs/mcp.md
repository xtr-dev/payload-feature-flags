# Feature flags over MCP

`@xtr-dev/payload-feature-flags/mcp` exports `featureFlagsMcp` and `mergeMcp`. They build options for [`@payloadcms/plugin-mcp`](https://payloadcms.com/docs/plugins/mcp), Payload's MCP server plugin, so that an MCP client can list, evaluate, explain and change feature flags. The README section [Use with the Payload MCP plugin](https://github.com/xtr-dev/payload-feature-flags#use-with-the-payload-mcp-plugin) has the install command and the configuration. This page has the details.

## Requirements

- `@payloadcms/plugin-mcp` 3.88.0 or newer. From that version the plugin hands a tool the user who owns the API key as `req.user`, which the tools act as. With an older version every tool answers with the error `unauthenticated`.
- Each release of `@payloadcms/plugin-mcp` has an exact peer dependency on the `payload` release of the same number, so in practice this means Payload 3.88.0 or newer for the `/mcp` entry point. The rest of this package keeps working from Payload 3.56.0.
- `zod` 3.25 or newer, or zod 4, installed in your app. The tools' argument schemas are built with your copy.

The MCP plugin has no stable way for another plugin to add tools to it, which is why you pass the result of `featureFlagsMcp()` to `mcpPlugin` yourself.

## Options

```typescript
featureFlagsMcp({
  collectionSlug: 'feature-flags',
  description: undefined,
  operations: { find: true, update: true },
  readOnly: false,
  tools: undefined,
})
```

| Option | Default | Effect |
| --- | --- | --- |
| `collectionSlug` | `'feature-flags'` | Slug of the flags collection. Set it when you changed `collectionOverrides.slug` in `payloadFeatureFlags`. A slug that is not a collection of the app makes every tool answer with the error `not_configured`. |
| `description` | written by the plugin | The text a model reads on `findFeatureFlags` and the collection's other tools. The MCP plugin shows one description on all of them. The default explains what a flag, a rollout and a variant are and points to the tools below. |
| `operations` | `{ find: true, update: true }` | Which of the MCP plugin's collection tools to offer: `find`, `update`, `create`, `delete`. What you pass is merged over the default. `false` leaves the collection out. |
| `tools` | all six | `{ setVariants: false }` leaves one tool out, by its name without the `featureFlags_` prefix. `false` leaves all of them out. |
| `readOnly` | `false` | Leaves out the three tools that change a flag and the collection's `update`, `create` and `delete`, whatever `operations` and `tools` say. |

A tool or operation you leave out has no checkbox on the API keys.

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

By default every logged-in user may read flags and only users of the admin collection may change them. See [Access control](https://github.com/xtr-dev/payload-feature-flags#access-control).

## The checkboxes on an API key

The MCP plugin stores, per API key, a checkbox for each collection operation and each tool. It registers only the ticked ones for a request with that key, so an unticked tool is missing from `tools/list` and a call to it fails with `Tool featureFlags_setEnabled not found`.

- On a new key the six tools are ticked, including the three that change data. That is the MCP plugin's default for every custom tool. The collection's **Find** and **Update** start unticked.
- After you add `featureFlagsMcp()` to an app that already has keys, open those keys and check the new boxes.
- A key with nothing ticked gets `Method not found` for `tools/list`, not an empty list.

The checkbox and the access rules both have to allow a call. A key of an admin with `featureFlagsSetEnabled` unticked cannot switch a flag, and a key of a user without `update` access cannot either, whatever is ticked.

## Tools

Every tool returns one text block that holds JSON without whitespace. The MCP plugin passes text only, and JSON gives a model named fields at a small size. A failed call has `isError: true` and the JSON `{ "error": "<code>", "message": "<sentence>" }`.

A flag in the output has `name`, `description` (when set), `enabled`, `rolloutPercentage` (`null` when empty), `variants` as `{ name, weight }` and `tags` as strings. Row ids, timestamps, `metadata` and fields you added are left out. `findFeatureFlags` returns whole documents.

### `featureFlags_list`

Arguments, all optional: `enabled` (boolean), `tag` (string), `hasRollout` (boolean: a rollout percentage below 100), `hasVariants` (boolean), `limit` (1 to 200, default 50).

```json
{"flags":[{"name":"new-checkout","enabled":true,"rolloutPercentage":30,"variants":[{"name":"control","weight":50},{"name":"one-page","weight":50}],"tags":["checkout"]}],"total":1}
```

The flags are sorted by name. `total` counts every match and `flags` holds the first `limit`. The tool reads at most 500 flags and adds a `truncated` line when it reached that number.

### `featureFlags_evaluate`

Arguments: `name` (the flag's name), `userId` (string or number, optional).

```json
{"name":"new-checkout","enabled":true,"found":true,"inRollout":false,"userId":"user-1","variant":"control"}
```

`enabled`, `inRollout` and `variant` are what `isFeatureEnabled`, `isUserInRollout` and `getUserVariant` return for the same flag and user ID. Without `userId`, or with an empty one, `inRollout` is `false` and `variant` is `null`, as described in [The user ID](https://github.com/xtr-dev/payload-feature-flags#the-user-id). A name without a readable flag gives `found: false` and everything off.

### `featureFlags_explain`

Same arguments. The output adds `why`, one sentence per answer, and `flag`, the flag's settings:

```json
{"name":"new-checkout","found":true,"userId":"user-1","enabled":true,"inRollout":false,"variant":"control","why":["The flag is switched on, so isFeatureEnabled answers true for everyone.","The rollout is 30%. User \"user-1\" falls in bucket 49 of 0-99 for this flag and buckets below 30 are inside, so isUserInRollout answers false.","User \"user-1\" falls in variant bucket 22 of 0-99, which the weights give to \"control\" (buckets past the total weight go to the first variant). The variant does not depend on the rollout."],"flag":{"name":"new-checkout","enabled":true,"rolloutPercentage":30,"variants":[{"name":"control","weight":50},{"name":"one-page","weight":50}],"tags":["checkout"]}}
```

### `featureFlags_setEnabled`, `featureFlags_setRollout`, `featureFlags_setVariants`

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
- `featureFlags_setVariants` replaces the whole list. A variant that keeps its name keeps its stored `metadata`, and an empty list removes all variants. Weights that total more than 100 are refused with the collection's own message, also for a flag that is switched off.
- With `enableRollouts: false` or `enableVariants: false` the matching tool answers with the error `unsupported`.

The three exist next to `updateFeatureFlags` because that tool takes any field and also a `where` query that updates every matching flag in one call. A tool that changes one named field of one named flag leaves a model less room for an expensive mistake, and you can give a key the narrow tools without the general one.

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
- `@payloadcms/plugin-mcp` marks parts of its API as experimental. `dev/mcp.test-d.ts` and `dev/mcp-endpoint.spec.ts` in this repository run against the version in `package.json` (3.94.2 at the time of writing). The entry point was not run against other versions of the MCP plugin.
