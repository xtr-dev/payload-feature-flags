import type { ListViewServerProps } from 'payload'

// The .js suffix matches how @payloadcms/next imports next/* modules: next has
// no exports map, so NodeNext resolution needs the file name.
import { headers as getHeaders } from 'next/headers.js'
import { executeAuthStrategies } from 'payload'

import { type FlagsRequester, renderFeatureFlagsOverview } from './renderFeatureFlagsOverview.js'

/**
 * Finds out who the visitor is from the headers of the page request, the way
 * Payload does for its REST API.
 *
 * A list view needs this because Payload hands it neither the request nor the
 * user its access rules run against. In Payload 3.94 `props.user` is a copy
 * without the fields that user may not read of their own document.
 * Reading the flags for that copy would apply a rule such as "the flags of
 * `user.team`" to a user without a team.
 */
async function identifyVisitor(payload: ListViewServerProps['payload']): Promise<FlagsRequester> {
  const headers = await getHeaders()
  const { user } = await executeAuthStrategies({ headers, payload })
  return { headers, user }
}

// Registered as collection.admin.components.views.list (enableCustomListView),
// where Payload supplies user/permissions/collectionConfig directly on props.
// For the root /admin/feature-flags-overview view see FeatureFlagsOverviewView.tsx,
// which gets a different prop shape and derives the same values differently.
export default async function FeatureFlagsView(props: ListViewServerProps) {
  const { collectionConfig, payload, permissions, user } = props

  return renderFeatureFlagsOverview({
    collectionSlug: collectionConfig.slug,
    payload,
    permissions,
    // Only looked up for a visitor Payload found logged in: the notices for
    // everyone else need no flags.
    requester: user ? await identifyVisitor(payload) : null,
    user,
  })
}
