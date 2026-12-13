import type { PayloadRequest } from 'payload'

import {
  getRolloutBucket,
  getVariantBucket,
  isUserInRolloutBucket,
  normalizeUserId,
  readRolloutPercentage,
  selectVariantForUser,
} from '../bucketing.js'

/**
 * What a tool handler returns to the MCP plugin: one text block that holds
 * compact JSON. The plugin's handler type allows text content only and passes
 * no output schema to the MCP server, so JSON inside the text is the one way
 * to give a model (or a script) named fields instead of prose to parse.
 * `isError` is the MCP field that marks a failed call; the server passes it
 * through to the client.
 */
export type ToolResult = {
  content: Array<{ text: string; type: 'text' }>
  isError?: boolean
}

export const ok = (data: Record<string, unknown>): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(data) }],
})

/**
 * A refused or failed call. `error` is a fixed code a caller can branch on,
 * `message` says in one sentence what happened and what to do about it.
 */
export const fail = (error: string, message: string, extra: Record<string, unknown> = {}): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify({ error, message, ...extra }) }],
  isError: true,
})

/** A flag document as Payload returned it to the key's user: any field may be missing. */
export type FlagDoc = Record<string, unknown>

/** The fields of a flag that decide what a user gets. */
const EVALUATION_FIELDS = ['enabled', 'rolloutPercentage', 'variants'] as const
type EvaluationField = (typeof EVALUATION_FIELDS)[number]

/**
 * Everything a handler needs to act as the user who owns the API key.
 * `@payloadcms/plugin-mcp` sets `req.user` to that user before it calls a
 * tool (from version 3.88.0; older versions leave it empty).
 */
export type FlagsContext = {
  collectionSlug: string
  req: PayloadRequest
}

/**
 * The checks every tool starts with. A request without a user is refused
 * even when the collection's `read` access is public: the MCP endpoint always
 * has a key owner, so a missing user means the tool is being called some
 * other way (or by an MCP plugin older than 3.88.0), and answering then would
 * be answering nobody in particular.
 */
export const checkRequest = ({ collectionSlug, req }: FlagsContext): null | ToolResult => {
  if (!req.user) {
    return fail(
      'unauthenticated',
      'This request has no user. The feature flag tools act as the user who owns the MCP API key and need @payloadcms/plugin-mcp 3.88.0 or newer.',
    )
  }
  if (!req.payload.collections[collectionSlug]) {
    return fail(
      'not_configured',
      `This app has no collection "${collectionSlug}". Pass the slug of the feature flags collection to featureFlagsMcp({ collectionSlug }).`,
    )
  }
  return null
}

/** Whether the flags collection has a top-level field of this name (rollouts and variants can be turned off). */
export const hasField = ({ collectionSlug, req }: FlagsContext, name: string): boolean =>
  req.payload.collections[collectionSlug].config.flattenedFields.some((field) => field.name === name)

/**
 * Reads flags as the key's user. `overrideAccess: false` with `user` and
 * `req` makes Payload apply the collection's `read` rule (also one that
 * returns a query), field-level `read` access and the read hooks, exactly as
 * for a REST request by that user.
 *
 * The RSC helpers of this plugin (`getFeatureFlag` and the others) must not
 * be used here: they read every flag regardless of access rules, which is
 * right for server code that decides what to render and wrong for an answer
 * that goes back to the caller.
 */
export const findFlags = async (
  { collectionSlug, req }: FlagsContext,
  where: NonNullable<Parameters<PayloadRequest['payload']['find']>[0]['where']>,
  limit: number,
): Promise<FlagDoc[]> => {
  const result = await req.payload.find({
    collection: collectionSlug,
    depth: 0,
    limit,
    overrideAccess: false,
    pagination: false,
    req,
    user: req.user,
    where,
  })
  return result.docs as FlagDoc[]
}

/** The flag of this name when the key's user may read it, otherwise `null`. */
export const findFlagByName = async (context: FlagsContext, name: string): Promise<FlagDoc | null> => {
  const docs = await findFlags(context, { name: { equals: name } }, 1)
  return docs[0] ?? null
}

/**
 * The answer for a flag that was not returned. It is the same whether the
 * flag does not exist or the user may not read it, as a REST query by that
 * user is, so a tool cannot be used to find out which flag names exist.
 */
export const notFound = (name: string): ToolResult =>
  fail(
    'not_found',
    `No feature flag named "${name}" that this API key's user can read. Call featureFlags_list for the names it can read.`,
  )

/**
 * The evaluation fields the user may not read on this document.
 *
 * Payload removes a field from the result when its field-level `read` access
 * refuses the user. A missing key alone does not prove that: MongoDB leaves
 * out a field that was never set on an older document. So for a missing field
 * that has a `read` rule, the rule is asked directly, with the arguments
 * Payload itself passes for a top-level field.
 */
export const hiddenFields = async ({ collectionSlug, req }: FlagsContext, doc: FlagDoc): Promise<EvaluationField[]> => {
  const hidden: EvaluationField[] = []
  const { flattenedFields } = req.payload.collections[collectionSlug].config
  for (const name of EVALUATION_FIELDS) {
    if (name in doc) {
      continue
    }
    const read = flattenedFields.find((field) => field.name === name)?.access?.read
    if (!read) {
      continue
    }
    const allowed = await read({
      id: doc.id as number | string,
      blockData: undefined,
      data: doc,
      doc,
      req,
      siblingData: doc,
    })
    if (!allowed) {
      hidden.push(name)
    }
  }
  return hidden
}

/**
 * A flag cut down to the fields that describe its state, for tool output.
 * A full document also carries row ids, timestamps, the `metadata` blobs and
 * whatever fields the host added; a model that lists fifty flags does not
 * need those in its context, and the collection's own find tool returns them
 * when asked. Only keys present on the document are copied, so a field the
 * user may not read is absent here too.
 */
export const summarizeFlag = (doc: FlagDoc): Record<string, unknown> => {
  const summary: Record<string, unknown> = { name: doc.name }
  if (typeof doc.description === 'string' && doc.description !== '') {
    summary.description = doc.description
  }
  if ('enabled' in doc) {
    summary.enabled = doc.enabled
  }
  if ('rolloutPercentage' in doc) {
    summary.rolloutPercentage = doc.rolloutPercentage ?? null
  }
  if (Array.isArray(doc.variants)) {
    summary.variants = doc.variants.map((variant: { name?: unknown; weight?: unknown }) => ({
      name: variant?.name,
      weight: variant?.weight,
    }))
  }
  if (Array.isArray(doc.tags)) {
    summary.tags = doc.tags
      .map((entry: { tag?: unknown }) => entry?.tag)
      .filter((tag): tag is string => typeof tag === 'string')
  }
  return summary
}

/** Whether the flag limits an enabled flag to part of the users: a readable percentage below 100. */
export const hasPartialRollout = (doc: FlagDoc): boolean => {
  const percentage = readRolloutPercentage(doc.rolloutPercentage)
  return percentage === 'invalid' || (typeof percentage === 'number' && percentage < 100)
}

/** What `evaluateFlag` returns: the helpers' three answers and the sentences that explain them. */
export type Evaluation = {
  /** `isFeatureEnabled`; `null` when the user may not read `enabled`. */
  enabled: boolean | null
  /** `isUserInRollout`; `null` when a field it depends on is hidden. */
  inRollout: boolean | null
  /** `getUserVariant`; `null` also means no variant, see `why`. */
  variant: null | string
  /** One sentence per answer, in the order enabled, rollout, variant. */
  why: string[]
}

/**
 * Evaluates one flag document for one user and says why.
 *
 * The three answers are the ones the server helpers give for the same flag
 * and user ID: `enabled` is `isFeatureEnabled` (the switch only), `inRollout`
 * is `isUserInRollout` and `variant` is `getUserVariant`. They come from the
 * same bucketing functions, so they cannot drift apart. An empty user ID is
 * no user (`normalizeUserId`): not inside any rollout and no variant.
 *
 * A field in `hidden` is one the key's user may not read. Its answer is
 * `null` and the reason says so, instead of evaluating the missing value as
 * if the flag were off.
 */
export const evaluateFlag = (doc: FlagDoc, userId: unknown, hidden: readonly string[]): Evaluation => {
  const name = String(doc.name)
  const user = normalizeUserId(userId)
  const why: string[] = []

  if (hidden.includes('enabled')) {
    return {
      enabled: null,
      inRollout: null,
      variant: null,
      why: ['The user of this API key may not read the "enabled" field of this flag, so it cannot be evaluated.'],
    }
  }

  const enabled = doc.enabled === true
  if (!enabled) {
    return {
      enabled: false,
      inRollout: false,
      variant: null,
      why: ['The flag is switched off (enabled is false), so it is off for every user whatever its rollout and variants say.'],
    }
  }
  why.push('The flag is switched on, so isFeatureEnabled answers true for everyone.')

  let inRollout: boolean | null
  if (hidden.includes('rolloutPercentage')) {
    inRollout = null
    why.push('The user of this API key may not read "rolloutPercentage", so the rollout cannot be evaluated.')
  } else if (user === undefined) {
    inRollout = false
    why.push('No user ID was given. A rollout answers for one user, so isUserInRollout answers false without one, also at 100%.')
  } else {
    inRollout = isUserInRolloutBucket(name, user, doc.rolloutPercentage)
    const percentage = readRolloutPercentage(doc.rolloutPercentage)
    if (percentage === 'unset' || (typeof percentage === 'number' && percentage >= 100)) {
      why.push(
        `The rollout is ${percentage === 'unset' ? 'not set' : `${percentage}%`}, which includes every user, so isUserInRollout answers true.`,
      )
    } else if (percentage === 'invalid') {
      why.push('The stored rollout percentage is not a number, which the plugin reads as nobody, so isUserInRollout answers false.')
    } else if (percentage <= 0) {
      why.push(`The rollout is ${percentage}%, which includes nobody, so isUserInRollout answers false.`)
    } else {
      why.push(
        `The rollout is ${percentage}%. User "${user}" falls in bucket ${getRolloutBucket(name, user)} of 0-99 for this flag and buckets below ${percentage} are inside, so isUserInRollout answers ${inRollout}.`,
      )
    }
  }

  let variant: null | string = null
  const variants = Array.isArray(doc.variants) ? doc.variants : []
  if (hidden.includes('variants')) {
    why.push('The user of this API key may not read "variants", so the variant cannot be evaluated.')
  } else if (variants.length === 0) {
    why.push('The flag has no variants, so getUserVariant answers null.')
  } else if (user === undefined) {
    why.push('No user ID was given, so there is nobody to assign a variant to and getUserVariant answers null.')
  } else {
    variant = selectVariantForUser(name, user, variants)
    why.push(
      `User "${user}" falls in variant bucket ${getVariantBucket(name, user)} of 0-99, which the weights give to "${variant}" (buckets past the total weight go to the first variant). The variant does not depend on the rollout.`,
    )
  }

  return { enabled, inRollout, variant, why }
}

/**
 * Turns what a Payload operation threw into a tool result for the model.
 *
 * Whatever a handler throws, the MCP server sends the error's message to the
 * client. Payload's access, validation and query errors are written for the
 * person making the request and are passed on. Any other error (a database
 * failure, a bug in a hook) may name tables, hosts or code paths, so it is
 * logged on the server and the client gets a fixed sentence.
 */
export const failFromError = (error: unknown, { req }: FlagsContext, action: string, name?: string): ToolResult => {
  const known = error as { data?: { errors?: Array<{ message?: string; path?: string }> }; message?: string; name?: string }
  if (known?.name === 'Forbidden') {
    return fail('forbidden', `The user of this API key is not allowed to ${action}. Nothing was changed.`)
  }
  if (known?.name === 'NotFound' && name !== undefined) {
    return notFound(name)
  }
  if (known?.name === 'ValidationError') {
    const problems = (known.data?.errors ?? []).map(({ message, path }) => `${path}: ${message}`)
    return fail('invalid', `The flag was not saved. ${problems.join(' ') || known.message}`)
  }
  if (known?.name === 'QueryError') {
    return fail('forbidden', `The user of this API key may not filter on a field it cannot read. ${known.message}`)
  }
  req.payload.logger.error({ err: error, msg: `Feature flags MCP tool could not ${action}` })
  return fail('failed', `Could not ${action} because of a server error. The server log has the details.`)
}
