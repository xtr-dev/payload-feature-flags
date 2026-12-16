// Runs with the old version installed: stores flags that are on, off, rolled out to a part
// of the users and split into variants, and records them as the old version reads them,
// together with what that version decides for a fixed list of users.
import { getAllFeatureFlags, getFeatureFlagsByTag, getUserVariant, isFeatureEnabled, isUserInRollout } from '@xtr-dev/payload-feature-flags/rsc'

import { snapshotOf } from './shared.mjs'

export const COLLECTIONS = ['feature-flags']

const USER_IDS = Array.from({ length: 40 }, (_, index) => `user-${index + 1}`)

/**
 * What the installed version of the plugin answers about the flags: which are on, which a
 * tag finds, and for each of forty users whether they are in a rollout and which variant
 * they get. A user must keep their side of a rollout and their variant over an upgrade.
 */
export const decisionsOf = async (payload) => {
  const decisions = {
    all: Object.keys(await getAllFeatureFlags(payload)).sort(),
    byTag: (await getFeatureFlagsByTag('checkout', payload)).map((flag) => flag.name).sort(),
    enabled: {},
    rollout: {},
    variant: {},
  }
  for (const name of ['new-checkout', 'beta-search', 'pricing-test', 'legacy-banner', 'three-way', 'no-such-flag']) {
    decisions.enabled[name] = await isFeatureEnabled(name, payload)
  }
  for (const name of ['beta-search', 'three-way', 'legacy-banner']) {
    decisions.rollout[name] = []
    for (const userId of USER_IDS) {
      decisions.rollout[name].push(await isUserInRollout(name, userId, payload))
    }
  }
  for (const name of ['pricing-test', 'three-way']) {
    decisions.variant[name] = []
    for (const userId of USER_IDS) {
      decisions.variant[name].push(await getUserVariant(name, userId, payload))
    }
  }
  return decisions
}

export default async ({ payload, state }) => {
  const flag = (data) => payload.create({ collection: 'feature-flags', data })
  // On for everyone, with every optional field set.
  await flag({
    name: 'new-checkout', description: 'The one-page checkout', enabled: true, metadata: { ticket: 'SHOP-12', limits: { items: 20 } },
    owner: 'checkout team', rolloutPercentage: 100, tags: [{ tag: 'checkout' }, { tag: 'frontend' }],
  })
  // On for a quarter of the users.
  await flag({ name: 'beta-search', enabled: true, rolloutPercentage: 25 })
  // Two variants of equal weight, one with metadata.
  await flag({
    name: 'pricing-test', enabled: true, tags: [{ tag: 'checkout' }],
    variants: [{ name: 'control', metadata: { price: 10 }, weight: 50 }, { name: 'treatment', weight: 50 }],
  })
  // Off, with only the required fields.
  await flag({ name: 'legacy-banner', enabled: false })
  // A partial rollout with three variants of unequal weight.
  await flag({
    name: 'three-way', enabled: true, rolloutPercentage: 60,
    variants: [{ name: 'a', weight: 20 }, { name: 'b', weight: 30 }, { name: 'c', weight: 50 }],
  })

  state.snapshot = await snapshotOf(payload, COLLECTIONS)
  state.decisions = await decisionsOf(payload)
  const inRollout = state.decisions.rollout['beta-search'].filter(Boolean).length
  if (inRollout === 0 || inRollout === USER_IDS.length) {
    throw new Error(`The 25% rollout holds ${inRollout} of ${USER_IDS.length} users, so it tells nothing about the bucketing`)
  }
  console.log(`Seeded ${state.snapshot['feature-flags'].length} feature flags; ${inRollout} of ${USER_IDS.length} users are in the 25% rollout`)
}
