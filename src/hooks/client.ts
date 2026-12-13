'use client'
import React, { useCallback, useEffect, useRef, useState } from 'react'

import type { FeatureFlag } from '../utils/mappers.js'

import { isUserInRolloutBucket, normalizeUserId, selectVariantForUser } from '../bucketing.js'
import { toFeatureFlag } from '../utils/mappers.js'

export type { FeatureFlag }

export interface FeatureFlagOptions {
  apiPath?: string
  collectionSlug?: string
  serverURL?: string
  /**
   * Where the hooks read flags from.
   * - `'collection'` (default): Payload's REST API for the collection. The
   *   collection's `read` access must allow the visitor, and the hooks get the
   *   whole flag (description, rollout percentage, variants, tags, metadata).
   * - `'public'`: the plugin's public endpoint (enable it with the plugin's
   *   `publicEndpoint` option). It returns only the name and enabled state,
   *   with variant and rollout resolved on the server, so `read` can stay
   *   closed. The hooks' `flag` then has no description, tags, variants,
   *   rollout percentage or metadata: the endpoint keeps those private.
   */
  source?: 'collection' | 'public'
}

/** Shape of one flag in the public endpoint's response. */
interface PublicFlagResponse {
  enabled: boolean
  inRollout?: boolean
  name: string
  variant?: null | string
}

type RequestConfig = { apiPath: string; collectionSlug: string; serverURL: string }

/**
 * Whether a name can travel in the endpoint's comma-separated `names`
 * parameter: the server splits that value on commas and trims each part, so a
 * name holding a comma or surrounding whitespace would come back changed.
 */
function fitsCommaSeparatedList(name: string): boolean {
  return !name.includes(',') && name === name.trim()
}

/**
 * URL of the plugin's public endpoint for the given flag names, optionally
 * resolving variant and rollout for `userId`.
 *
 * Names are sent as one comma-separated `names` value when every name
 * survives that format, which is the only form plugin versions up to 0.3.0
 * understand, so a front end can be upgraded before a separately deployed
 * Payload server. Otherwise each name gets its own `name` parameter, which the
 * endpoint reads verbatim.
 *
 * No `userId` parameter is sent when there is no user (`normalizeUserId`). The
 * endpoint would read `userId=` as no user as well; leaving it out gives all
 * requests without a user the same URL.
 *
 * @internal Exported for the tests in dev/; no entry point re-exports it.
 */
export function buildPublicFlagsURL(config: RequestConfig, names: string[], userId?: null | string): string {
  const params = new URLSearchParams()
  if (names.every(fitsCommaSeparatedList)) {
    params.set('names', names.join(','))
  } else {
    for (const name of names) {
      params.append('name', name)
    }
  }
  const user = normalizeUserId(userId)
  if (user !== undefined) {
    params.set('userId', user)
  }
  return `${config.serverURL}${config.apiPath}/${config.collectionSlug}/evaluate?${params.toString()}`
}

/**
 * URL of Payload's REST API for the flags with the given names.
 *
 * Each name is its own element of the `in` array. Payload splits a plain
 * `where[name][in]=a,b` string on commas, which would cut a name that
 * contains one in two, and leaves array elements as they are. Names are
 * percent-encoded so `&`, `#`, `+` and spaces reach the server as part of the
 * name instead of ending or altering the parameter.
 *
 * @internal Exported for the tests in dev/; no entry point re-exports it.
 */
export function buildCollectionFlagsURL(config: RequestConfig, names: string[]): string {
  const filters = names.map((name, index) => `where[name][in][${index}]=${encodeURIComponent(name)}`)
  return `${config.serverURL}${config.apiPath}/${config.collectionSlug}?${[...filters, `limit=${MAX_FLAGS_PER_REQUEST}`].join('&')}`
}

/**
 * URL of Payload's REST API for the one flag with the given name, percent-encoded like the list request.
 *
 * @internal Exported for the tests in dev/; no entry point re-exports it.
 */
export function buildCollectionFlagURL(config: RequestConfig, name: string): string {
  return `${config.serverURL}${config.apiPath}/${config.collectionSlug}?where[name][equals]=${encodeURIComponent(name)}&limit=1`
}

/**
 * Most flags `useFeatureFlags` asks the REST API for in one request. It
 * matches the `arrayLimit` Payload parses query strings with, so every
 * requested name still arrives as an array element.
 */
const MAX_FLAGS_PER_REQUEST = 1000

/**
 * The status of a failed response for an error message: the code, followed by
 * the reason phrase when there is one ("403 Forbidden"). HTTP/2 and HTTP/3
 * responses carry no reason phrase, so behind most CDNs and reverse proxies
 * `statusText` is empty and only the code identifies the failure ("403").
 */
function describeStatus(response: Pick<Response, 'status' | 'statusText'>): string {
  return response.statusText ? `${response.status} ${response.statusText}` : String(response.status)
}

async function fetchPublicFlags(
  config: RequestConfig,
  names: string[],
  userId?: string,
): Promise<Record<string, PublicFlagResponse>> {
  const response = await fetch(buildPublicFlagsURL(config, names, userId))
  if (!response.ok) {
    throw new Error(`Failed to fetch feature flags: ${describeStatus(response)}`)
  }
  const result = await response.json()
  return result && typeof result.flags === 'object' && result.flags !== null ? result.flags : {}
}

// Helper to get config from options or defaults
function getConfig(options?: FeatureFlagOptions) {
  // Check if serverURL is explicitly provided
  if (options?.serverURL) {
    return {
      apiPath: options.apiPath || '/api',
      collectionSlug: options.collectionSlug || 'feature-flags',
      serverURL: options.serverURL
    }
  }

  // In browser environment, use window.location.origin
  if (typeof window !== 'undefined') {
    return {
      apiPath: options?.apiPath || '/api',
      collectionSlug: options?.collectionSlug || 'feature-flags',
      serverURL: window.location.origin
    }
  }

  // During SSR or in non-browser environments, use relative URL
  // This will work for same-origin requests
  return {
    apiPath: options?.apiPath || '/api',
    collectionSlug: options?.collectionSlug || 'feature-flags',
    serverURL: ''
  }
}

const namesOf = (flags: Partial<FeatureFlag>[]): string[] =>
  flags.map((flag) => flag.name).filter((name): name is string => Boolean(name))

interface FlagListState {
  error: null | string
  flags: Partial<FeatureFlag>[]
  loading: boolean
  /** The request (source, URL parts and names) these results answer; `null` before the first answer. */
  requestKey: null | string
}

/**
 * Fetches the flags named in `initialFlags` in one request and returns them
 * in the same order. A flag that is not found keeps the object passed for it,
 * so its other fields act as fallback values.
 *
 * A new request is sent when the list of names (or the source, slug or URL
 * options) changes. Fallback values are read when a request is sent; changing
 * only those does not send one. An empty list sends no request.
 */
export function useFeatureFlags(
  initialFlags: Partial<FeatureFlag>[],
  options?: FeatureFlagOptions
): {
  error: null | string
  flags: Partial<FeatureFlag>[]
  loading: boolean
  refetch: () => Promise<void>
} {
  const { apiPath, collectionSlug, serverURL } = getConfig(options)
  const source = options?.source ?? 'collection'

  // Callers usually pass an array literal, which is a new object on every
  // render. Keying the request on the names it holds, as a string, sends a
  // request when the names change and not on every render.
  const namesKey = JSON.stringify(namesOf(initialFlags))
  const hasNames = namesKey !== '[]'
  const requestKey = JSON.stringify([source, serverURL, apiPath, collectionSlug, namesKey])

  const [state, setState] = useState<FlagListState>({
    error: null,
    flags: initialFlags,
    loading: hasNames,
    requestKey: null,
  })

  // The fetch reads the list from a ref so that it sees the current fallback
  // values without the array's identity being one of its dependencies.
  const initialFlagsRef = useRef(initialFlags)
  useEffect(() => {
    initialFlagsRef.current = initialFlags
  }, [initialFlags])

  // Number of the most recent request. An answer to an earlier request (for a
  // list the component no longer asks for) is dropped instead of overwriting
  // the answer to the current one.
  const latestRequest = useRef(0)

  const fetchFlags = useCallback(async () => {
    const requested = initialFlagsRef.current
    const names = namesOf(requested)
    const requestNumber = ++latestRequest.current
    const finish = (result: Pick<FlagListState, 'error' | 'flags'>) => {
      if (requestNumber === latestRequest.current) {
        setState({ ...result, loading: false, requestKey })
      }
    }

    // Without names there is nothing to look up. The REST query would have no
    // filter and return every flag, none of which the caller asked for.
    if (names.length === 0) {
      finish({ error: null, flags: requested })
      return
    }

    setState((previous) => ({ ...previous, error: null, loading: true }))
    try {
      const config = { apiPath, collectionSlug, serverURL }
      const found = new Map<string, Partial<FeatureFlag>>()

      if (source === 'public') {
        const publicFlags = await fetchPublicFlags(config, names)
        for (const name of names) {
          const fetched = publicFlags[name]
          if (fetched) {
            found.set(name, { name: fetched.name, enabled: fetched.enabled })
          }
        }
      } else {
        const response = await fetch(buildCollectionFlagsURL(config, names))
        if (!response.ok) {
          throw new Error(`Failed to fetch feature flags: ${describeStatus(response)}`)
        }
        const result = await response.json()
        if (result.docs && Array.isArray(result.docs)) {
          result.docs.forEach((doc: any) => {
            found.set(doc.name, toFeatureFlag(doc))
          })
        }
      }

      finish({
        error: null,
        flags: requested.map((flag) => (flag.name ? found.get(flag.name) : undefined) ?? flag),
      })
    } catch (err) {
      finish({ error: err instanceof Error ? err.message : 'Unknown error occurred', flags: requested })
    }
    // namesKey stands in for the names read from the ref: see its declaration.
  }, [serverURL, apiPath, collectionSlug, source, namesKey, requestKey])

  useEffect(() => {
    void fetchFlags()
  }, [fetchFlags])

  // The effect above runs after the render in which the arguments changed.
  // During that render the stored results still belong to the previous list,
  // so the hook reports the new list as loading with its fallback values.
  if (state.requestKey !== requestKey) {
    return { error: null, flags: initialFlags, loading: hasNames, refetch: fetchFlags }
  }
  return { error: state.error, flags: state.flags, loading: state.loading, refetch: fetchFlags }
}

/**
 * Hook to check if a specific feature flag is enabled
 */
export function useFeatureFlag(
  flagName: string,
  options?: FeatureFlagOptions
): {
  error: null | string
  flag: null | Partial<FeatureFlag>
  isEnabled: boolean
  loading: boolean
} {
  const { error, flags, loading } = useFeatureFlags([{ name: flagName }], options)

  const flag = flags.find(f => f.name === flagName) || null
  const isEnabled = flag?.enabled || false

  return { error, flag, isEnabled, loading }
}

interface SingleFlagResult {
  error: null | string
  flag: FeatureFlag | null
  /** Server-resolved rollout result; only set when reading from the public endpoint with a userId. */
  inRollout?: boolean
  /** Server-resolved variant; only set when reading from the public endpoint with a userId. */
  variant?: null | string
}

interface SingleFlagState extends SingleFlagResult {
  loading: boolean
  refetch: () => Promise<void>
}

/**
 * Fetches one flag from the configured source. With `source: 'public'` and a
 * `userId`, the endpoint also resolves the variant and rollout for that user.
 * A new request is sent when the name, that `userId` or the options change.
 */
function useSingleFeatureFlag(
  flagName: string,
  options: FeatureFlagOptions | undefined,
  userId?: string,
): SingleFlagState {
  const { apiPath, collectionSlug, serverURL } = getConfig(options)
  const source = options?.source ?? 'collection'
  const requestKey = JSON.stringify([source, serverURL, apiPath, collectionSlug, flagName, userId ?? null])

  const [state, setState] = useState<{ loading: boolean; requestKey: null | string } & SingleFlagResult>({
    error: null,
    flag: null,
    loading: true,
    requestKey: null,
  })

  // Number of the most recent request, so that a late answer for a previous
  // name or user cannot overwrite the answer for the current one.
  const latestRequest = useRef(0)

  const fetchFlag = useCallback(async () => {
    const requestNumber = ++latestRequest.current
    const finish = (result: SingleFlagResult) => {
      if (requestNumber === latestRequest.current) {
        setState({ ...result, loading: false, requestKey })
      }
    }
    const notFound: SingleFlagResult = { error: `Feature flag '${flagName}' not found`, flag: null }

    setState((previous) => ({ ...previous, error: null, loading: true }))
    try {
      const config = { apiPath, collectionSlug, serverURL }

      if (source === 'public') {
        const publicFlags = await fetchPublicFlags(config, [flagName], userId)
        const fetched = publicFlags[flagName]
        finish(
          fetched
            ? {
                error: null,
                flag: { name: fetched.name, enabled: fetched.enabled },
                inRollout: fetched.inRollout,
                variant: fetched.variant,
              }
            : notFound,
        )
        return
      }

      const response = await fetch(buildCollectionFlagURL(config, flagName))
      if (!response.ok) {
        throw new Error(`Failed to fetch feature flag: ${describeStatus(response)}`)
      }
      const result = await response.json()
      finish(
        result.docs && result.docs.length > 0
          ? { error: null, flag: toFeatureFlag(result.docs[0]) }
          : notFound,
      )
    } catch (err) {
      finish({ error: err instanceof Error ? err.message : 'Unknown error occurred', flag: null })
    }
  }, [serverURL, apiPath, collectionSlug, flagName, source, userId, requestKey])

  useEffect(() => {
    void fetchFlag()
  }, [fetchFlag])

  // The effect above runs after the render in which the arguments changed.
  // During that render the stored flag still belongs to the previous name or
  // user, and evaluating it under the new name would give a wrong variant or
  // rollout result, so the hook reports loading with no flag instead.
  if (state.requestKey !== requestKey) {
    return { error: null, flag: null, loading: true, refetch: fetchFlag }
  }
  const { requestKey: _answered, ...result } = state
  return { ...result, refetch: fetchFlag }
}

/**
 * Hook to fetch a specific feature flag from the API
 */
export function useSpecificFeatureFlag(
  flagName: string,
  options?: FeatureFlagOptions
): {
  error: null | string
  flag: FeatureFlag | null
  loading: boolean
  refetch: () => Promise<void>
} {
  const { error, flag, loading, refetch } = useSingleFeatureFlag(flagName, options)
  return { error, flag, loading, refetch }
}

/**
 * Utility hook for A/B testing - selects a variant based on user ID.
 *
 * Without a user (`userId` is an empty string, `null` or `undefined`)
 * `variant` is `null` with either source.
 */
export function useVariantSelection(
  flagName: string,
  userId: null | string | undefined,
  options?: FeatureFlagOptions
): {
  error: null | string
  flag: FeatureFlag | null
  loading: boolean
  variant: null | string
} {
  const state = useSingleFeatureFlag(flagName, options, options?.source === 'public' ? normalizeUserId(userId) : undefined)
  const { error, flag, loading } = state

  // The public endpoint resolves the variant on the server; the collection
  // source returns the variants, so the client picks one itself.
  const variant = options?.source === 'public'
    ? (state.variant ?? null)
    : flag?.enabled && flag.variants
      ? selectVariantForUser(flagName, userId, flag.variants)
      : null

  return { error, flag, loading, variant }
}

/**
 * Utility hook to check if user is in rollout percentage.
 *
 * Without a user (`userId` is an empty string, `null` or `undefined`)
 * `isInRollout` is `false` with either source, also for a flag that is rolled
 * out to everyone.
 */
export function useRolloutCheck(
  flagName: string,
  userId: null | string | undefined,
  options?: FeatureFlagOptions
): {
  error: null | string
  flag: FeatureFlag | null
  isInRollout: boolean
  loading: boolean
} {
  const state = useSingleFeatureFlag(flagName, options, options?.source === 'public' ? normalizeUserId(userId) : undefined)
  const { error, flag, loading } = state

  // The public endpoint resolves the rollout on the server; the collection
  // source returns the percentage, so the client checks it itself.
  const isInRollout = options?.source === 'public'
    ? (state.inRollout ?? false)
    : flag?.enabled
      ? isUserInRolloutBucket(flagName, userId, flag.rolloutPercentage)
      : false

  return { error, flag, isInRollout, loading }
}

/**
 * Higher-order component for feature flag gating
 */
export function withFeatureFlag<P extends Record<string, any>>(
  flagName: string,
  FallbackComponent?: React.ComponentType<P>,
  options?: FeatureFlagOptions
) {
  return function FeatureFlagWrapper(
    WrappedComponent: React.ComponentType<P>
  ): React.ComponentType<P> {
    return function WithFeatureFlagComponent(props: P): null | React.ReactElement {
      const { isEnabled, loading } = useFeatureFlag(flagName, options)

      if (loading) {
        return null // or a loading spinner
      }

      if (!isEnabled) {
        return FallbackComponent ? React.createElement(FallbackComponent, props) : null
      }

      return React.createElement(WrappedComponent, props)
    }
  }
}
