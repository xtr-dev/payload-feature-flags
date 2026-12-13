import type { Endpoint, PayloadRequest } from 'payload'

import { isUserInRolloutBucket, normalizeUserId, selectVariantForUser } from '../bucketing.js'

/** Path of the public endpoint, relative to the feature flags collection. */
const PUBLIC_FLAGS_PATH = '/evaluate'

/** Most flag names one request may ask for. */
const MAX_PUBLIC_FLAG_NAMES = 100

/**
 * What the public endpoint returns per flag. Only the name and on/off state
 * leave the server; `variant` and `inRollout` are resolved on the server for
 * the given `userId`, so variant weights, rollout percentages, metadata,
 * descriptions and tags stay private.
 */
export interface PublicFeatureFlag {
  enabled: boolean
  /** Whether `userId` falls inside the rollout; present only when a non-empty `userId` was sent. */
  inRollout?: boolean
  name: string
  /** Variant for `userId`; present only when a non-empty `userId` was sent. */
  variant?: null | string
}

export interface PublicFeatureFlagsResponse {
  flags: Record<string, PublicFeatureFlag>
}

/**
 * Same bucketing as `isUserInRollout` in the RSC helpers, so a user gets the
 * same answer from the server helpers and from the public endpoint.
 *
 * @internal Exported for the tests in dev/; no entry point re-exports it.
 */
export function resolveRollout(
  flagName: string,
  userId: string,
  enabled: boolean,
  rolloutPercentage: unknown,
): boolean {
  return enabled && isUserInRolloutBucket(flagName, userId, rolloutPercentage)
}

/**
 * Same weighted selection as `getUserVariant` in the RSC helpers.
 *
 * @internal Exported for the tests in dev/; no entry point re-exports it.
 */
export function resolveVariant(flagName: string, userId: string, enabled: boolean, variants: unknown): null | string {
  return enabled ? selectVariantForUser(flagName, userId, variants) : null
}

/**
 * Reads the requested flag names from the query string. Two parameters are
 * accepted and may be mixed:
 * - `names`: a comma-separated list, split and trimmed. A name that itself
 *   contains a comma cannot be written this way.
 * - `name`: one flag name per parameter, repeated for more names and taken
 *   exactly as sent, so it can carry a name with commas or outer whitespace.
 */
function readNames(req: PayloadRequest): string[] {
  const { searchParams } = new URL(req.url ?? '', 'http://localhost')
  const listed = searchParams
    .getAll('names')
    .flatMap((value) => value.split(','))
    .map((name) => name.trim())
  const single = searchParams.getAll('name')
  return Array.from(new Set([...listed, ...single].filter((name) => name.length > 0)))
}

/**
 * Reads the user to evaluate the flags for. A missing `userId` parameter and
 * an empty one (`?userId=`) both mean no user, by the same rule the helpers
 * and hooks apply (`normalizeUserId`); the response then carries no `variant`
 * and no `inRollout`.
 */
function readUserId(req: PayloadRequest): string | undefined {
  const url = new URL(req.url ?? '', 'http://localhost')
  return normalizeUserId(url.searchParams.get('userId'))
}

/**
 * Builds the public `GET /api/<collection>/evaluate?names=a,b&userId=u`
 * endpoint used by the client hooks (`name=a&name=b` is the alternative for
 * names that contain a comma). It reads the collection with
 * `overrideAccess`, so the collection's own `read` access can stay closed to
 * visitors. Callers must name the flags they want: the endpoint never lists
 * every flag. Every requested name is answered, and a name with no flag gets
 * `enabled: false`, so the response does not reveal which flags exist.
 */
export function createPublicFlagsEndpoint(collectionSlug: string): Endpoint {
  return {
    handler: async (req) => {
      const names = readNames(req)
      if (names.length === 0) {
        return Response.json({ error: 'Pass the flag names to check in `names` (comma separated) or in one `name` parameter per flag.' }, { status: 400 })
      }
      if (names.length > MAX_PUBLIC_FLAG_NAMES) {
        return Response.json(
          { error: `Ask for at most ${MAX_PUBLIC_FLAG_NAMES} flags per request.` },
          { status: 400 },
        )
      }
      const userId = readUserId(req)

      try {
        const result = await req.payload.find({
          collection: collectionSlug,
          depth: 0,
          limit: names.length,
          overrideAccess: true,
          pagination: false,
          req,
          where: { name: { in: names } },
        })

        const docsByName = new Map<string, Record<string, unknown>>()
        for (const doc of result.docs as Array<Record<string, unknown>>) {
          if (typeof doc.name === 'string') {
            docsByName.set(doc.name, doc)
          }
        }

        // Answer every requested name the same way whether or not the flag
        // exists: a missing flag looks exactly like a disabled one.
        // Null prototype, so a requested name such as `__proto__` is stored as
        // an ordinary key instead of hitting Object.prototype's setter.
        const flags: Record<string, PublicFeatureFlag> = Object.create(null)
        for (const name of names) {
          const doc = docsByName.get(name)
          const enabled = doc?.enabled === true
          const flag: PublicFeatureFlag = { name, enabled }
          if (userId !== undefined) {
            flag.variant = resolveVariant(name, userId, enabled, doc?.variants)
            flag.inRollout = resolveRollout(name, userId, enabled, doc?.rolloutPercentage)
          }
          flags[name] = flag
        }

        const body: PublicFeatureFlagsResponse = { flags }
        return Response.json(body)
      } catch (error) {
        req.payload.logger.error({ err: error, msg: 'Failed to evaluate public feature flags' })
        return Response.json({ error: 'Could not read feature flags.' }, { status: 500 })
      }
    },
    method: 'get',
    path: PUBLIC_FLAGS_PATH,
  }
}
