import type { AdminViewServerProps } from 'payload'

import { DefaultTemplate, MinimalTemplate } from '@payloadcms/next/templates'
import { SetStepNav } from '@payloadcms/ui'
import React from 'react'

import { renderFeatureFlagsOverview } from './renderFeatureFlagsOverview.js'

/**
 * The dashboard as a root admin view
 * (`config.admin.components.views['feature-flags-overview']`, path
 * `/admin/feature-flags-overview`).
 *
 * Root views get `AdminViewServerProps`, not `ListViewServerProps`: the
 * permissions and the request are inside `initPageResult`, and a root view is
 * never told which collection it is for, so the plugin passes `collectionSlug`
 * through the component's `serverProps` (src/index.ts).
 *
 * Payload renders a custom root view without any template, unlike a
 * collection's list view, so this component adds the admin template itself:
 * the navigation, the header with its breadcrumb, and whatever the host put
 * into the template (a custom nav or header, header actions).
 *
 * Payload also lets everyone open a custom view, logged in or not, where its
 * own pages redirect to the login. A visitor who is not logged in, or who may
 * not use the admin panel, gets the notice from `renderFeatureFlagsOverview`
 * in the template Payload uses for its own login and "unauthorized" pages,
 * without the navigation of a panel they cannot enter.
 */
export default async function FeatureFlagsOverviewView(
  props: { collectionSlug: string } & AdminViewServerProps,
) {
  const { collectionSlug, initPageResult, params, payload, searchParams, viewActions } = props
  const permissions = initPageResult?.permissions
  const user = initPageResult?.req?.user

  const content = await renderFeatureFlagsOverview({
    collectionSlug,
    payload,
    permissions,
    // The request Payload built for the page holds the user its access rules
    // run against.
    requester: initPageResult?.req ? { headers: initPageResult.req.headers, user: initPageResult.req.user } : null,
    user,
  })

  if (!user || !permissions?.canAccessAdmin) {
    return <MinimalTemplate>{content}</MinimalTemplate>
  }

  return (
    <DefaultTemplate
      i18n={initPageResult.req.i18n}
      locale={initPageResult.locale}
      params={params}
      payload={payload}
      permissions={permissions}
      req={initPageResult.req}
      searchParams={searchParams}
      user={user}
      viewActions={viewActions}
      // A new object with the two lists, as Payload's own root page passes
      // it: handing over `initPageResult.visibleEntities` itself fails under
      // React 19 with "Cannot assign to read only property".
      visibleEntities={{
        collections: initPageResult.visibleEntities?.collections,
        globals: initPageResult.visibleEntities?.globals,
      }}
    >
      <SetStepNav nav={[{ label: 'Feature Flags Overview' }]} />
      {content}
    </DefaultTemplate>
  )
}
