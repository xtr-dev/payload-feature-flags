import type { MCPPluginConfig } from '@payloadcms/plugin-mcp'

import { createTools, type FeatureFlagsMcpToolKey, type McpTool, TOOL_KEYS, TOOL_PREFIX, WRITE_TOOL_KEYS } from './tools.js'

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
   * (`findFeatureFlags`, `updateFeatureFlags`, ...). The MCP plugin shows one
   * description on all of them.
   */
  description?: string
  /**
   * Which of the MCP plugin's own collection tools to offer for the flags
   * collection. `find` and `update` are offered by default; `create` and
   * `delete` are not, because a model rarely has a reason to add or remove a
   * flag that the app's code refers to by name. `false` leaves the
   * collection out, so only the tools below remain.
   *
   * Offering an operation does not grant it: each API key has a checkbox per
   * operation that starts unticked, and the collection's access rules apply
   * to the key's user.
   * @default { find: true, update: true }
   */
  operations?: CollectionOperations | false
  /**
   * Leave out everything that can change a flag: the `setEnabled`,
   * `setRollout` and `setVariants` tools and the collection's `create`,
   * `update` and `delete` operations, whatever `operations` and `tools` say.
   * @default false
   */
  readOnly?: boolean
  /**
   * Switch single tools off, by their name without the `featureFlags_`
   * prefix: `{ setVariants: false }`. `false` leaves all of them out. A tool
   * that is left out has no checkbox on the API keys either.
   * @default all six tools
   */
  tools?: false | Partial<Record<FeatureFlagsMcpToolKey, boolean>>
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
const describeCollection = (collectionSlug: string, offered: readonly FeatureFlagsMcpToolKey[]): string => {
  const names = (keys: FeatureFlagsMcpToolKey[]) =>
    keys.filter((key) => offered.includes(key)).map((key) => `${TOOL_PREFIX}${key}`)
  const read = names(['evaluate', 'explain'])
  const write = names(['setEnabled', 'setRollout', 'setVariants'])
  return [
    `Feature flags of this app (collection "${collectionSlug}"). A flag has a unique "name" that the app's code checks, and an "enabled" switch: off means off for everyone.`,
    'A rollout ("rolloutPercentage", 0-100, empty means everyone) limits an enabled flag to that share of users: each user ID is hashed per flag into a bucket 0-99 and is inside when its bucket is below the percentage.',
    'Variants ("variants", a list of { name, weight }) are for A/B tests: weights are percentages that total at most 100, and a user ID always gets the same variant. Rollout and variants only matter while the flag is enabled and need a user ID.',
    'This tool reads or edits whole flag documents, including fields the app added.',
    ...(read.length > 0 ? [`To find out what a user gets and why, call ${read.join(' or ')} instead of working out buckets yourself.`] : []),
    ...(write.length > 0
      ? [`To switch a flag or change its rollout or variants, prefer ${write.join(', ')}: each changes one thing on one flag.`]
      : []),
  ].join(' ')
}

/**
 * Builds the options that make an app's feature flags usable through
 * `@payloadcms/plugin-mcp`: the flags collection with a description written
 * for a model, and tools that evaluate, explain, list and change flags.
 *
 * ```ts
 * plugins: [payloadFeatureFlags(), mcpPlugin(featureFlagsMcp())]
 * ```
 *
 * Every tool acts as the user who owns the MCP API key, with the access
 * rules, validation and hooks of the flags collection. The host passes the
 * result to `mcpPlugin` itself; the plugin has no stable way for another
 * plugin to add tools to it.
 */
export const featureFlagsMcp = (options: FeatureFlagsMcpOptions = {}): FeatureFlagsMcpParts => {
  const { collectionSlug = 'feature-flags', description, operations, readOnly = false, tools } = options

  const offered = TOOL_KEYS.filter(
    (key) => tools !== false && tools?.[key] !== false && !(readOnly && WRITE_TOOL_KEYS.includes(key)),
  )
  const built = createTools(collectionSlug)

  const collections: Record<string, { description: string; enabled: CollectionOperations }> = {}
  if (operations !== false) {
    const enabled: CollectionOperations = { find: true, update: true, ...operations }
    if (readOnly) {
      enabled.create = false
      enabled.delete = false
      enabled.update = false
    }
    collections[collectionSlug] = {
      description: description ?? describeCollection(collectionSlug, offered),
      enabled,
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
