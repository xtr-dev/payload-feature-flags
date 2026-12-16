import type { MCPPluginConfig } from '@payloadcms/plugin-mcp'
import type { PayloadRequest } from 'payload'

// The tool arguments are built with the zod 3 API, which `zod/v3` offers in
// zod 3.25 and newer and in every zod 4. The MCP SDK converts a zod 3 schema
// to JSON Schema with zod-to-json-schema, which reads the schema's own
// definition. A zod 4 schema it converts with the zod 4 code of its own copy
// of zod, and when that copy is another version than the app's (for example
// zod 3.25 next to an app on zod 4.6), tools/list advertises the arguments
// without their bounds and descriptions.
import { z } from 'zod/v3'

import { normalizeUserId } from '../bucketing.js'
import { validateVariantWeights } from '../validation.js'
import {
  checkRequest,
  evaluateFlag,
  fail,
  failFromError,
  findFlagByName,
  findFlags,
  type FlagDoc,
  type FlagsContext,
  hasField,
  hasPartialRollout,
  hiddenFields,
  notFound,
  ok,
  summarizeFlag,
  type ToolResult,
} from './flags.js'

/** One entry of `mcp.tools` in the options of `@payloadcms/plugin-mcp`. */
export type McpTool = NonNullable<NonNullable<MCPPluginConfig['mcp']>['tools']>[number]

/**
 * Hands argument schemas to the MCP plugin. Its type for them is the zod 3
 * `ZodRawShape` of the plugin's own copy of zod. When the app has zod 4,
 * `zod/v3` resolves to another copy, whose classes TypeScript does not
 * accept as the plugin's. At run time the MCP SDK accepts schemas from any
 * copy of zod, so the shape is passed on as it is.
 */
const parameters = (shape: Record<string, z.ZodTypeAny>): McpTool['parameters'] => shape as unknown as McpTool['parameters']

/**
 * The tools that only read, by the key a host uses to switch one off
 * (`featureFlagsMcp({ tools: { explain: false } })`). The MCP name of a tool
 * is its key behind `featureFlags_`.
 */
export const READ_TOOL_KEYS = ['list', 'evaluate', 'explain'] as const
export type FeatureFlagsMcpReadTool = (typeof READ_TOOL_KEYS)[number]

/**
 * The tools that change a flag, by the key a host uses to ask for one
 * (`featureFlagsMcp({ write: ['setEnabled'] })`). None is offered unless the
 * host asks.
 */
export const WRITE_TOOL_KEYS = ['setEnabled', 'setRollout', 'setVariants'] as const
export type FeatureFlagsMcpWriteTool = (typeof WRITE_TOOL_KEYS)[number]

type ToolKey = FeatureFlagsMcpReadTool | FeatureFlagsMcpWriteTool

/**
 * Prefix of every tool name. The MCP plugin keeps all custom tools of an app
 * in one list and one group of API key checkboxes, so the prefix is what
 * keeps `list` or `evaluate` of this plugin apart from another plugin's. The
 * name may hold letters, digits, `_` and `-` only: the plugin turns it into a
 * Payload field name, which refuses a dot.
 */
export const TOOL_PREFIX = 'featureFlags_'

/** Most flags `featureFlags_list` reads from the database for one call. */
const LIST_SCAN_LIMIT = 500

const flagName = z.string().min(1).describe('Exact name of the feature flag, as stored in its "name" field.')

const userId = z
  .union([z.string(), z.number()])
  .optional()
  .describe(
    'ID of the user to evaluate for, exactly as the app passes it to the flag helpers (often the Payload user ID). Leave out to evaluate without a user: the rollout answer is then false and the variant null.',
  )

/**
 * Wraps a handler so that every tool starts with the same checks and no tool
 * can throw past the plugin: an error that escapes a handler reaches the MCP
 * client with its raw message.
 */
const handler =
  <Args>(collectionSlug: string, action: string, run: (args: Args, context: FlagsContext) => Promise<ToolResult>) =>
  async (args: Record<string, unknown>, req: PayloadRequest): Promise<ToolResult> => {
    const context: FlagsContext = { collectionSlug, req }
    const refused = checkRequest(context)
    if (refused) {
      return refused
    }
    try {
      return await run(args as Args, context)
    } catch (error) {
      return failFromError(error, context, action, typeof args.name === 'string' ? args.name : undefined)
    }
  }

/**
 * Changes one flag as the key's user.
 *
 * The flag is first read with the user's `read` access, so a flag the user
 * cannot see is answered as not found, like any other name. The update then
 * runs with `overrideAccess: false`: the collection's `update` rule decides,
 * and its field validation and hooks run as for a change made in the admin
 * panel. `data` may return `null` when the flag already has the wanted value;
 * nothing is saved then, so repeating a call does not fire the collection's
 * change hooks again.
 */
const changeFlag = async (
  context: FlagsContext,
  name: string,
  data: (doc: FlagDoc) => null | Record<string, unknown>,
): Promise<ToolResult> => {
  const doc = await findFlagByName(context, name)
  if (!doc) {
    return notFound(name)
  }
  const changes = data(doc)
  if (changes === null) {
    return ok({ changed: false, flag: summarizeFlag(doc) })
  }
  const updated = await context.req.payload.update({
    id: doc.id as number | string,
    collection: context.collectionSlug,
    data: changes,
    depth: 0,
    overrideAccess: false,
    req: context.req,
    user: context.req.user,
  })
  // `previous` holds the old value of what was changed only, so the model
  // can report or undo the change without the unchanged fields twice.
  const before = summarizeFlag(doc)
  const previous = Object.fromEntries(Object.keys(changes).map((key) => [key, before[key]]))
  return ok({ changed: true, flag: summarizeFlag(updated as FlagDoc), previous })
}

/**
 * Builds the tools for one flags collection. All of them act as the user who
 * owns the API key (see `findFlags` and `changeFlag`).
 */
export const createTools = (collectionSlug: string): Record<ToolKey, McpTool> => ({
  evaluate: {
    name: `${TOOL_PREFIX}evaluate`,
    description:
      'Evaluate one feature flag for one user. Read-only. Returns JSON { name, found, userId, enabled, inRollout, variant }: "enabled" is the flag\'s switch, "inRollout" whether this user ID is inside the percentage rollout of an enabled flag, "variant" the A/B variant assigned to this user ID or null. These are the answers the app\'s own isFeatureEnabled, isUserInRollout and getUserVariant helpers give. A name with no readable flag gives found: false with everything off. A null answer together with "hiddenFields" means this API key\'s user may not read that field. Use featureFlags_explain when you need the reason.',
    handler: handler<{ name: string; userId?: number | string }>(collectionSlug, 'evaluate the flag', async (args, context) => {
      const user = normalizeUserId(args.userId) ?? null
      const doc = await findFlagByName(context, args.name)
      if (!doc) {
        return ok({ name: args.name, enabled: false, found: false, inRollout: false, userId: user, variant: null })
      }
      const hidden = await hiddenFields(context, doc)
      const { enabled, inRollout, variant } = evaluateFlag(doc, user, hidden)
      return ok({
        name: args.name,
        enabled,
        found: true,
        inRollout,
        userId: user,
        variant,
        ...(hidden.length > 0 ? { hiddenFields: hidden } : {}),
      })
    }),
    parameters: parameters({ name: flagName, userId }),
  },

  explain: {
    name: `${TOOL_PREFIX}explain`,
    description:
      'Explain why a feature flag is on or off for a user, for questions like "why does user 42 not see the new checkout?". Read-only. Returns the same JSON as featureFlags_evaluate plus "why": one sentence per answer that names the cause (the flag is switched off, no user ID was given, the user\'s bucket is outside the rollout percentage, the flag has no variants, ...) with the bucket numbers involved, and "flag": the flag\'s current settings. found: false means there is no flag of that name that this API key\'s user can read.',
    handler: handler<{ name: string; userId?: number | string }>(collectionSlug, 'explain the flag', async (args, context) => {
      const user = normalizeUserId(args.userId) ?? null
      const doc = await findFlagByName(context, args.name)
      if (!doc) {
        return ok({
          name: args.name,
          enabled: false,
          found: false,
          inRollout: false,
          userId: user,
          variant: null,
          why: [
            `There is no feature flag named "${args.name}" that this API key's user can read. The app's helpers treat a flag that does not exist as off. Check the spelling with featureFlags_list; the flag may also exist and be hidden from this user by the collection's access rules.`,
          ],
        })
      }
      const hidden = await hiddenFields(context, doc)
      return ok({
        name: args.name,
        found: true,
        userId: user,
        ...evaluateFlag(doc, user, hidden),
        flag: summarizeFlag(doc),
        ...(hidden.length > 0 ? { hiddenFields: hidden } : {}),
      })
    }),
    parameters: parameters({ name: flagName, userId }),
  },

  list: {
    name: `${TOOL_PREFIX}list`,
    description:
      'List feature flags with their state. Read-only. Returns JSON { total, flags: [{ name, description, enabled, rolloutPercentage, variants: [{ name, weight }], tags }] } sorted by name, holding only the flags and fields this API key\'s user can read. rolloutPercentage null means no gradual rollout (everyone). All filters are optional and combine with AND. Use this to find flag names and to answer "which flags are on / tagged X / partly rolled out / running an A/B test"; use the collection\'s find tool when you need other fields of a flag document.',
    handler: handler<{ enabled?: boolean; hasRollout?: boolean; hasVariants?: boolean; limit?: number; tag?: string }>(
      collectionSlug,
      'list the flags',
      async (args, context) => {
        // `enabled` and `tag` are filtered by the database. Payload checks a
        // filtered field against the user's field-level access and refuses
        // the query when the user may not read it, so a filter cannot be
        // used to probe a hidden field.
        const where: NonNullable<Parameters<typeof findFlags>[1]>['and'] = []
        if (args.enabled !== undefined) {
          where.push({ enabled: { equals: args.enabled } })
        }
        if (args.tag !== undefined) {
          where.push({ 'tags.tag': { equals: args.tag } })
        }
        const docs = await findFlags(context, where.length > 0 ? { and: where } : {}, LIST_SCAN_LIMIT)

        // The rollout and variant filters run here on what the user was
        // given. "Has a rollout" follows the plugin's own reading of the
        // percentage (empty and 100 mean everyone), which a database query
        // would have to restate for each adapter.
        let hidden: string[] = []
        if (docs.length > 0 && (args.hasRollout !== undefined || args.hasVariants !== undefined)) {
          hidden = await hiddenFields(context, docs[0])
          const blocked = [
            ...(args.hasRollout !== undefined && hidden.includes('rolloutPercentage') ? ['rolloutPercentage'] : []),
            ...(args.hasVariants !== undefined && hidden.includes('variants') ? ['variants'] : []),
          ]
          if (blocked.length > 0) {
            return fail('forbidden', `The user of this API key may not read ${blocked.join(' and ')}, so the flags cannot be filtered on it.`)
          }
        }
        const matching = docs
          .filter((doc) => args.hasRollout === undefined || hasPartialRollout(doc) === args.hasRollout)
          .filter(
            (doc) => args.hasVariants === undefined || (Array.isArray(doc.variants) && doc.variants.length > 0) === args.hasVariants,
          )
          .sort((a, b) => String(a.name).localeCompare(String(b.name)))

        const limit = args.limit ?? 50
        return ok({
          flags: matching.slice(0, limit).map(summarizeFlag),
          total: matching.length,
          ...(matching.length > limit ? { note: `Showing the first ${limit} by name. Narrow the filters or raise "limit" (max 200).` } : {}),
          ...(docs.length === LIST_SCAN_LIMIT
            ? { truncated: `Only the first ${LIST_SCAN_LIMIT} flags were read, so "total" may be too low.` }
            : {}),
        })
      },
    ),
    parameters: parameters({
      enabled: z.boolean().optional().describe('true: only flags that are switched on. false: only flags that are switched off.'),
      hasRollout: z
        .boolean()
        .optional()
        .describe('true: only flags whose rollout percentage is below 100, so only part of the users get them. false: only flags without such a limit.'),
      hasVariants: z.boolean().optional().describe('true: only flags with at least one A/B variant. false: only flags without variants.'),
      limit: z.number().int().min(1).max(200).optional().describe('Most flags to return. Default 50.'),
      tag: z.string().min(1).optional().describe('Only flags that carry exactly this tag.'),
    }),
  },

  setEnabled: {
    name: `${TOOL_PREFIX}setEnabled`,
    description:
      'Switch one feature flag on or off. WRITES: the change is live for the app\'s users at once. Changes only the "enabled" field; rollout percentage and variants stay as they are and apply again when the flag is on. Returns JSON { changed, flag, previous }; changed: false means the flag already had that state. Fails with error "forbidden" when this API key\'s user may not update flags and "not_found" when it cannot read a flag of that name.',
    handler: handler<{ enabled: boolean; name: string }>(collectionSlug, 'update the flag', (args, context) =>
      changeFlag(context, args.name, (doc) => (doc.enabled === args.enabled ? null : { enabled: args.enabled })),
    ),
    parameters: parameters({
      name: flagName,
      enabled: z.boolean().describe('true switches the flag on, false switches it off for every user.'),
    }),
  },

  setRollout: {
    name: `${TOOL_PREFIX}setRollout`,
    description:
      'Set the rollout percentage of one feature flag: the share of users (by user ID) who are inside the rollout while the flag is on. WRITES: live at once. 100 means every user, 0 means nobody. Raising the percentage keeps the users who were already inside and adds more; lowering it removes some. It does not switch the flag on: a flag that is off stays off for everyone (use featureFlags_setEnabled). Returns JSON { changed, flag, previous }. Fails with "forbidden", "not_found" or "invalid".',
    handler: handler<{ name: string; percentage: number }>(collectionSlug, 'update the flag', async (args, context) => {
      if (!hasField(context, 'rolloutPercentage')) {
        return fail('unsupported', 'Rollouts are turned off in this app (enableRollouts: false), so flags have no rollout percentage.')
      }
      // The MCP server has already checked the range against the schema
      // below. It is checked again for a caller that reaches the handler
      // another way, because the collection does not always do it: Payload
      // skips the validation of a field whose admin `condition` is false,
      // and the rollout field's condition is that the flag is enabled.
      if (!(args.percentage >= 0 && args.percentage <= 100)) {
        return fail('invalid', 'The flag was not saved. percentage must be a number from 0 to 100.')
      }
      return changeFlag(context, args.name, (doc) =>
        doc.rolloutPercentage === args.percentage ? null : { rolloutPercentage: args.percentage },
      )
    }),
    parameters: parameters({
      name: flagName,
      percentage: z.number().min(0).max(100).describe('Percentage of users inside the rollout, 0 to 100. Decimals are allowed.'),
    }),
  },

  setVariants: {
    name: `${TOOL_PREFIX}setVariants`,
    description:
      'Replace the A/B variants of one feature flag. WRITES: live at once, and changing weights moves some users to another variant. Pass the complete list: variants you leave out are removed, and an empty list removes all variants. Weights are percentages of users and may total at most 100; when they total less, the first variant also gets the remaining users. A variant that keeps its name keeps its stored metadata. Returns JSON { changed, flag, previous }. Fails with "forbidden", "not_found" or "invalid" (for example when the weights total more than 100).',
    handler: handler<{ name: string; variants: Array<{ name: string; weight: number }> }>(
      collectionSlug,
      'update the flag',
      async (args, context) => {
        if (!hasField(context, 'variants')) {
          return fail('unsupported', 'Variants are turned off in this app (enableVariants: false), so flags have no variants.')
        }
        // The collection's own check of the weight total, called here as
        // well: Payload skips a field's validation while its admin
        // `condition` is false, which for `variants` is while the flag is
        // switched off, and weights above 100 must not be saved then either.
        const weights = validateVariantWeights(args.variants, {} as Parameters<typeof validateVariantWeights>[1])
        if (typeof weights === 'string') {
          return fail('invalid', `The flag was not saved. variants: ${weights}`)
        }
        return changeFlag(context, args.name, (doc) => {
          const stored = (Array.isArray(doc.variants) ? doc.variants : []) as Array<Record<string, unknown>>
          const unchanged =
            stored.length === args.variants.length &&
            stored.every((row, index) => row.name === args.variants[index].name && row.weight === args.variants[index].weight)
          if (unchanged) {
            return null
          }
          // Payload replaces the whole array, so a row sent without the
          // `metadata` and `id` of the stored variant of the same name would
          // lose that metadata, so they are carried over.
          return {
            variants: args.variants.map(({ name, weight }) => {
              const kept = stored.find((row) => row.name === name)
              return { ...(kept ? { id: kept.id, metadata: kept.metadata } : {}), name, weight }
            }),
          }
        })
      },
    ),
    parameters: parameters({
      name: flagName,
      variants: z
        .array(
          z.object({
            name: z.string().min(1).describe('Variant identifier, for example "control" or "variant-a".'),
            weight: z.number().min(0).max(100).describe('Percentage of users who get this variant, 0 to 100.'),
          }),
        )
        .max(50)
        .describe('The complete new list of variants, in order. The first one also receives users left over when the weights total less than 100.'),
    }),
  },
})
