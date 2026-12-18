import type { Payload, PayloadRequest, SanitizedPermissions, Where } from 'payload'

import { createLocalReq, executeAccess } from 'payload'
import { formatAdminURL } from 'payload/shared'
import React from 'react'

import type { FeatureFlagDocument } from '../types/index.js'

import { DASHBOARD_FLAG_LIMIT } from './constants.js'
import FeatureFlagsClient from './FeatureFlagsClient.js'

// Must match FEATURE_FLAGS_CUSTOM_KEY in src/index.ts. Repeated here, as in
// src/hooks/server.ts, so that the views do not import the plugin's entry
// module.
const FEATURE_FLAGS_CUSTOM_KEY = 'payloadFeatureFlags'

/**
 * The visitor a view renders for, as far as reading the flags needs it: the
 * headers of the page request and the user Payload authenticated from them.
 *
 * `user` has to be the user that access rules run against (`req.user`). The
 * `user` prop Payload gives a view is a copy for display, without the fields
 * that user may not read of their own document, and a rule such as "the flags
 * of the user's team" gives another answer for that copy.
 */
export type FlagsRequester = {
  headers: Headers
  user: PayloadRequest['user']
}

/**
 * Reads the flags the dashboard starts with, as the visitor and under the
 * collection's access rules, so that the list is the one the REST API gives
 * that visitor: only the flags a query-based `read` rule matches, and without
 * the fields that field-level access hides. Everything returned here goes
 * into the page's HTML and into the props Next.js sends to the browser.
 *
 * The Local API skips access rules unless `overrideAccess` is `false`. The
 * rules get a new request that carries the visitor's headers and user, and not
 * the request of the admin page, because Payload sets that one up for its own
 * views (no fallback locale, the page's query string).
 *
 * Returns `undefined` when the list could not be read. The dashboard then
 * loads it in the browser, and shows the error if that fails as well.
 */
async function fetchInitialFlags(
  payload: Payload,
  collectionSlug: string,
  requester: FlagsRequester,
): Promise<FeatureFlagDocument[] | undefined> {
  try {
    const result = await payload.find({
      collection: collectionSlug,
      limit: DASHBOARD_FLAG_LIMIT,
      overrideAccess: false,
      req: { headers: requester.headers },
      sort: 'name',
      user: requester.user,
    })

    return ((result.docs || []) as unknown as FeatureFlagDocument[]).filter((flag) => flag && flag.id && flag.name)
  } catch (error) {
    console.error('Error fetching initial feature flags:', error)
    return undefined
  }
}

/**
 * The IDs of the listed flags that the visitor may read but not change.
 *
 * Payload's permissions only say whether the `update` rule allows any update.
 * When the rule is a query, it allows some flags and not others, so the rule
 * is run again here as the visitor, and its query is matched against the
 * listed flags. The flags it does not match are the locked ones. The search
 * itself overrides access, because its query is the visitor's update rule and
 * it only looks among flags the visitor could already read.
 *
 * Returns an empty list when the rule allows every flag or the collection has
 * no `update` rule, and `undefined` when the answer could not be worked out.
 * The dashboard then enables the fields of every flag, and Payload refuses a
 * save the rule does not allow.
 */
async function findLockedFlagIds(
  payload: Payload,
  collectionSlug: string,
  requester: FlagsRequester,
  flags: FeatureFlagDocument[],
): Promise<Array<number | string> | undefined> {
  const updateAccess = payload.collections?.[collectionSlug]?.config?.access?.update
  if (!updateAccess || flags.length === 0) {
    return []
  }
  try {
    const req = await createLocalReq({ req: { headers: requester.headers }, user: requester.user ?? undefined }, payload)
    const result = await executeAccess({ disableErrors: true, req }, updateAccess)
    if (result === true) {
      return []
    }
    const ids = flags.map((flag) => flag.id)
    if (!result) {
      return ids
    }
    const allowed = await payload.find({
      collection: collectionSlug,
      depth: 0,
      limit: ids.length,
      overrideAccess: true,
      pagination: false,
      req,
      select: {},
      where: { and: [{ id: { in: ids } }, result] },
    })
    const allowedIds = new Set(allowed.docs.map((doc) => String(doc.id)))
    return ids.filter((id) => !allowedIds.has(String(id)))
  } catch (error) {
    console.error('Error checking which feature flags may be changed:', error)
    return undefined
  }
}

export type RenderFeatureFlagsOverviewArgs = {
  collectionSlug: string
  payload: any
  permissions: SanitizedPermissions | undefined
  /**
   * Who the flags are read for. Without it the server renders no flags and
   * the dashboard loads them in the browser.
   */
  requester?: FlagsRequester | null
  user: unknown
}

// Shared by the collection list view and the root admin view: the two entry
// points receive user/permissions/payload through completely different prop
// shapes (see FeatureFlagsView.tsx and FeatureFlagsOverviewView.tsx), but once
// those values are pulled out the access checks and markup are identical.
export async function renderFeatureFlagsOverview({
  collectionSlug,
  payload,
  permissions,
  requester,
  user,
}: RenderFeatureFlagsOverviewArgs) {
  // Security check: User must be logged in
  if (!user) {
    // Both parts of the login path are configurable (`routes.admin` and
    // `admin.routes.login`), so the link is built from the config. Payload's
    // defaults are spelled out for callers that pass a partial config.
    const loginURL = formatAdminURL({
      adminRoute: payload?.config?.routes?.admin ?? '/admin',
      path: payload?.config?.admin?.routes?.login ?? '/login',
    })

    return (
      // Text and button colours are picked for a contrast of at least 4.5:1
      // on the notice's background in both the light and the dark theme
      // (dev/dashboard-styles.spec.ts measures it): error-500 reaches only
      // about 4:1 there, and white on error-500 about 4.1:1.
      <div style={{
        backgroundColor: 'var(--theme-error-50)',
        border: '1px solid var(--theme-error-200)',
        borderRadius: '0.5rem',
        color: 'var(--theme-error-750)',
        margin: '2rem 0',
        padding: '2rem',
        textAlign: 'center'
      }}>
        <h2 style={{ color: 'var(--theme-error-600)', marginBottom: '1rem' }}>
          Authentication Required
        </h2>
        <p style={{ marginBottom: '1rem' }}>
          You must be logged in to view the Feature Flags Dashboard.
        </p>
        <a
          href={loginURL}
          style={{
            backgroundColor: 'var(--theme-error-650)',
            borderRadius: '0.375rem',
            color: 'var(--theme-error-50)',
            display: 'inline-block',
            fontWeight: '500',
            padding: '0.75rem 1.5rem',
            textDecoration: 'none'
          }}
        >
          Go to Login
        </a>
      </div>
    )
  }

  // Security check: User must have permissions to access the collection
  const canReadFeatureFlags = permissions?.collections?.[collectionSlug]?.read
  if (!canReadFeatureFlags) {
    return (
      <div style={{
        backgroundColor: 'var(--theme-warning-50)',
        border: '1px solid var(--theme-warning-200)',
        borderRadius: '0.5rem',
        color: 'var(--theme-warning-600)',
        margin: '2rem 0',
        padding: '2rem',
        textAlign: 'center'
      }}>
        <h2 style={{ color: 'var(--theme-warning-700)', marginBottom: '1rem' }}>
          Access Denied
        </h2>
        <p style={{ marginBottom: '1rem' }}>
          You don't have permission to access the Feature Flags Dashboard.
        </p>
        <p style={{ color: 'var(--theme-warning-600)', fontSize: '0.875rem' }}>
          Contact your administrator to request access to the {collectionSlug} collection.
        </p>
      </div>
    )
  }

  // The permission above only says that the user may read some flags. Which
  // ones, and which of their fields, is decided when the list is read.
  const initialFlags = requester?.user
    ? await fetchInitialFlags(payload, collectionSlug, requester)
    : undefined

  // Whether the user's `update` rule allows any update. For a query-based
  // rule the permission is an object that holds the query, so it is reduced
  // to a boolean before it goes to the browser. Which listed flags that query
  // leaves out is worked out separately, so their fields can be disabled.
  const canUpdateFeatureFlags = Boolean(permissions?.collections?.[collectionSlug]?.update)
  const lockedFlagIds =
    canUpdateFeatureFlags && requester?.user && initialFlags
      ? await findLockedFlagIds(payload, collectionSlug, requester, initialFlags)
      : undefined

  // The plugin records `enableReadOnlyNotice: false` under its key in
  // `config.custom` (src/index.ts). Any other state, including a host that
  // renders this view without the plugin's entry, shows the line.
  const showReadOnlyNotice =
    payload?.config?.custom?.[FEATURE_FLAGS_CUSTOM_KEY]?.enableReadOnlyNotice !== false

  return (
    <FeatureFlagsClient
      canUpdate={canUpdateFeatureFlags}
      collectionSlug={collectionSlug}
      initialFlags={initialFlags}
      lockedFlagIds={lockedFlagIds}
      maxFlags={DASHBOARD_FLAG_LIMIT}
      showReadOnlyNotice={showReadOnlyNotice}
    />
  )
}
