import type { SanitizedPermissions } from 'payload'

import { formatAdminURL } from 'payload/shared'
import React from 'react'

import type { FeatureFlagDocument } from '../types/index.js'

import { DASHBOARD_FLAG_LIMIT } from './constants.js'
import FeatureFlagsClient from './FeatureFlagsClient.js'

// Must match FEATURE_FLAGS_CUSTOM_KEY in src/index.ts. Repeated here, as in
// src/hooks/server.ts, so that the views do not import the plugin's entry
// module.
const FEATURE_FLAGS_CUSTOM_KEY = 'payloadFeatureFlags'

async function fetchInitialFlags(payload: any, collectionSlug: string): Promise<FeatureFlagDocument[]> {
  try {
    const result = await payload.find({
      collection: collectionSlug,
      limit: DASHBOARD_FLAG_LIMIT,
      sort: 'name',
    })

    return (result.docs || []).filter((flag: any) => flag && flag.id && flag.name)
  } catch (error) {
    console.error('Error fetching initial feature flags:', error)
    return []
  }
}

export type RenderFeatureFlagsOverviewArgs = {
  collectionSlug: string
  payload: any
  permissions: SanitizedPermissions | undefined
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
      <div style={{
        backgroundColor: 'var(--theme-error-50)',
        border: '1px solid var(--theme-error-200)',
        borderRadius: '0.5rem',
        color: 'var(--theme-error-500)',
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
            backgroundColor: 'var(--theme-error-500)',
            borderRadius: '0.375rem',
            color: 'white',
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

  // Fetch initial data server-side (only if user has access)
  const initialFlags = await fetchInitialFlags(payload, collectionSlug)

  // Check if user can update feature flags
  const canUpdateFeatureFlags = permissions?.collections?.[collectionSlug]?.update || false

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
      maxFlags={DASHBOARD_FLAG_LIMIT}
      showReadOnlyNotice={showReadOnlyNotice}
    />
  )
}
