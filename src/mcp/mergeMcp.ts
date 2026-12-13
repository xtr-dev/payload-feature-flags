import type { MCPPluginConfig } from '@payloadcms/plugin-mcp'

type McpOptions = NonNullable<MCPPluginConfig['mcp']>

/**
 * The name `@payloadcms/plugin-mcp` gives the per-key checkbox of a custom
 * tool, prompt or resource. It is a copy of the plugin's own `toCamelCase`
 * (`src/utils/camelCase.ts`), which the plugin does not export: dashes,
 * underscores and spaces are dropped and the next character is upper-cased.
 * `featureFlags_list`, `feature-flags-list` and `featureFlagsList` therefore
 * all end up as the checkbox `featureFlagsList`.
 */
const checkboxName = (name: string): string =>
  name
    .replace(/[-_\s]+(.)?/g, (_, character?: string) => (character ? character.toUpperCase() : ''))
    .replace(/^(.)/, (_, character: string) => character.toLowerCase())

/**
 * Joins the lists of one kind (tools, prompts or resources) and refuses two
 * entries that would share a checkbox on the API key. The MCP plugin would
 * turn both into a field of the same name, and Payload then stops at start-up
 * with a duplicate-field error that names the checkbox and not the tools.
 */
const concatNamed = <T extends { name: string }>(kind: string, lists: Array<T[] | undefined>): T[] | undefined => {
  const merged: T[] = []
  const seen = new Map<string, string>()
  for (const list of lists) {
    for (const entry of list ?? []) {
      const checkbox = checkboxName(entry.name)
      const earlier = seen.get(checkbox)
      if (earlier !== undefined) {
        throw new Error(
          `mergeMcp: the MCP ${kind}s "${earlier}" and "${entry.name}" would share the API key checkbox "${checkbox}". Rename one of them.`,
        )
      }
      seen.set(checkbox, entry.name)
      merged.push(entry)
    }
  }
  return lists.some((list) => list !== undefined) ? merged : undefined
}

/** Merges the entries of `collections` or `globals` slug by slug; a later part wins per property. */
const mergeEntities = <T extends Record<string, object | undefined>>(entities: Array<T | undefined>): T | undefined => {
  const merged: Record<string, object> = {}
  for (const entity of entities) {
    for (const [slug, settings] of Object.entries(entity ?? {})) {
      if (settings) {
        merged[slug] = { ...merged[slug], ...settings }
      }
    }
  }
  return entities.some((entity) => entity !== undefined) ? (merged as T) : undefined
}

/**
 * Combines several sets of options for `mcpPlugin` into one, so a host can
 * add the pieces of more than one plugin next to its own:
 *
 * ```ts
 * mcpPlugin(mergeMcp(featureFlagsMcp(), otherPluginMcp(), { collections: { posts: { enabled: true } } }))
 * ```
 *
 * - `collections` and `globals` are merged per slug. When two parts name the
 *   same slug, the later part's properties replace the earlier ones, which is
 *   how a host overrides a description or the offered operations.
 * - `mcp.tools`, `mcp.prompts` and `mcp.resources` are joined in the order of
 *   the parts. Two entries whose names give the same API key checkbox throw.
 * - `mcp.handlerOptions` and `mcp.serverOptions` are merged per property and
 *   every other option (`overrideAuth`, `userCollection`, ...) is taken from
 *   the last part that sets it.
 *
 * The helper knows nothing about feature flags. It lives in this entry point
 * until a second plugin needs it.
 */
export const mergeMcp = (...parts: MCPPluginConfig[]): MCPPluginConfig => {
  const merged: MCPPluginConfig = Object.assign({}, ...parts)

  const collections = mergeEntities(parts.map((part) => part.collections))
  if (collections) {
    merged.collections = collections
  }
  const globals = mergeEntities(parts.map((part) => part.globals))
  if (globals) {
    merged.globals = globals
  }

  const servers = parts.map((part) => part.mcp).filter((mcp): mcp is McpOptions => mcp !== undefined)
  if (servers.length > 0) {
    const mcp: McpOptions = Object.assign({}, ...servers)
    const handlerOptions = servers.map((server) => server.handlerOptions)
    if (handlerOptions.some(Boolean)) {
      mcp.handlerOptions = Object.assign({}, ...handlerOptions)
    }
    const serverOptions = servers.map((server) => server.serverOptions)
    if (serverOptions.some(Boolean)) {
      mcp.serverOptions = Object.assign({}, ...serverOptions)
    }
    const tools = concatNamed('tool', servers.map((server) => server.tools))
    if (tools) {
      mcp.tools = tools
    }
    const prompts = concatNamed('prompt', servers.map((server) => server.prompts))
    if (prompts) {
      mcp.prompts = prompts
    }
    const resources = concatNamed('resource', servers.map((server) => server.resources))
    if (resources) {
      mcp.resources = resources
    }
    merged.mcp = mcp
  }

  return merged
}
