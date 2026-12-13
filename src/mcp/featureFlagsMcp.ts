import type { MCPPluginConfig } from '@payloadcms/plugin-mcp'

import {
  createTools,
  type FeatureFlagsMcpReadTool,
  type FeatureFlagsMcpWriteTool,
  type McpTool,
  READ_TOOL_KEYS,
  TOOL_PREFIX,
  WRITE_TOOL_KEYS,
} from './tools.js'

/** The operations `@payloadcms/plugin-mcp` can offer on a collection. */
type CollectionOperations = {
  create?: boolean
  delete?: boolean
  find?: boolean
  update?: boolean
}

export type FeatureFlagsMcpOptions = {
  /**
   * Slug of the feature flags collection. Set it to the same value as
   * `collectionOverrides.slug` of `payloadFeatureFlags` when you changed that.
   * @default 'feature-flags'
   */
  collectionSlug?: string
  /**
   * Replaces the description a model reads on the collection's own tools
   * (`findFeatureFlags`, ...). The MCP plugin shows one description on all
   * of them.
   */
  description?: string
  /**
   * Which of the MCP plugin's own collection tools to offer for the flags
   * collection. Only `find` is offered by default. `update`, `create` and
   * `delete` each have to be asked for by name, because they are general:
   * `updateFeatureFlags` takes any field and also a query, and then changes
   * every flag the query matches in one call. For switching a flag or
   * changing its rollout or variants, `write` adds tools that change one
   * field of one flag. `false` leaves the collection out.
   *
   * Offering an operation does not grant it: each API key has a checkbox per
   * operation that starts unticked, and the collection's access rules apply
   * to the key's user.
   * @default { find: true }
   */
  operations?: CollectionOperations | false
  /**
   * Switch single read tools off: `{ explain: false }`. `false` leaves all
   * three out. A tool that is left out has no checkbox on the API keys.
   * @default `featureFlags_list`, `featureFlags_evaluate` and `featureFlags_explain`
   */
  tools?: false | Partial<Record<FeatureFlagsMcpReadTool, boolean>>
  /**
   * Add tools that change a flag. `true` adds all three
   * (`featureFlags_setEnabled`, `featureFlags_setRollout`,
   * `featureFlags_setVariants`); a list adds the ones it names:
   * `['setEnabled', 'setRollout']`.
   *
   * None is offered by default, because the MCP plugin ticks every custom
   * tool on a newly created API key: once you add a write tool, every key
   * made afterwards can call it until someone unticks its checkbox on that
   * key. The collection's `update` access still decides whether the key's
   * user may change a flag.
   * @default false
   */
  write?: boolean | readonly FeatureFlagsMcpWriteTool[]
}

/**
 * What `featureFlagsMcp` returns: the part of the MCP plugin's options that
 * concerns feature flags. It is typed with the plugin's own option types, so
 * it can be passed to `mcpPlugin` as it is or merged with `mergeMcp`.
 */
export type FeatureFlagsMcpParts = {
  collections: NonNullable<MCPPluginConfig['collections']>
  mcp: { tools: McpTool[] }
}

/**
 * The description of the collection's own tools. It names only the tools
 * that are offered, so a model is not sent to a tool that does not exist.
 */
const describeCollection = (
  collectionSlug: string,
  offered: ReadonlyArray<FeatureFlagsMcpReadTool | FeatureFlagsMcpWriteTool>,
): string => {
  const names = (keys: ReadonlyArray<FeatureFlagsMcpReadTool | FeatureFlagsMcpWriteTool>) =>
    keys.filter((key) => offered.includes(key)).map((key) => `${TOOL_PREFIX}${key}`)
  const read = names(['evaluate', 'explain'])
  const write = names(WRITE_TOOL_KEYS)
  return [
    `Feature flags of this app (collection "${collectionSlug}"). A flag has a unique "name" that the app's code checks, and an "enabled" switch: off means off for everyone.`,
    'A rollout ("rolloutPercentage", 0-100, empty means everyone) limits an enabled flag to that share of users: each user ID is hashed per flag into a bucket 0-99 and is inside when its bucket is below the percentage.',
    'Variants ("variants", a list of { name, weight }) are for A/B tests: weights are percentages that total at most 100, and a user ID always gets the same variant. Rollout and variants only matter while the flag is enabled and need a user ID.',
    'This tool works on whole flag documents, including fields the app added.',
    ...(read.length > 0 ? [`To find out what a user gets and why, call ${read.join(' or ')} instead of working out buckets yourself.`] : []),
    ...(write.length > 0
      ? [`To switch a flag or change its rollout or variants, prefer ${write.join(', ')}: each changes one thing on one flag.`]
      : []),
  ].join(' ')
}

/**
 * Builds the options that make an app's feature flags usable through
 * `@payloadcms/plugin-mcp`: the flags collection with a description written
 * for a model, and tools that list, evaluate and explain flags.
 *
 * ```ts
 * plugins: [payloadFeatureFlags(), mcpPlugin(featureFlagsMcp())]
 * ```
 *
 * Without options nothing it returns can change a flag. `write` adds the
 * tools that do, and `operations` the collection's general write tools.
 *
 * Every tool acts as the user who owns the MCP API key, with the access
 * rules, validation and hooks of the flags collection. The host passes the
 * result to `mcpPlugin` itself; the plugin has no stable way for another
 * plugin to add tools to it.
 */
export const featureFlagsMcp = (options: FeatureFlagsMcpOptions = {}): FeatureFlagsMcpParts => {
  const { collectionSlug = 'feature-flags', description, operations, tools, write = false } = options

  const offered = [
    ...READ_TOOL_KEYS.filter((key) => tools !== false && tools?.[key] !== false),
    ...WRITE_TOOL_KEYS.filter((key) => (Array.isArray(write) ? write.includes(key) : write === true)),
  ]
  const built = createTools(collectionSlug)

  const collections: Record<string, { description: string; enabled: CollectionOperations }> = {}
  if (operations !== false) {
    collections[collectionSlug] = {
      description: description ?? describeCollection(collectionSlug, offered),
      enabled: { find: true, ...operations },
    }
  }

  return {
    // The plugin types the keys of `collections` as the slugs of the host's
    // generated types. This package is compiled without any, so the slug is
    // a plain string here.
    collections: collections as FeatureFlagsMcpParts['collections'],
    mcp: { tools: offered.map((key) => built[key]) },
  }
}
