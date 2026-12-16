// Runs with the build installed, on the database the old version filled. It runs twice;
// the second time (`run` is 2) it only reads.
import assert from 'node:assert/strict'

import { getFeatureFlag, isFeatureEnabled } from '@xtr-dev/payload-feature-flags/rsc'

import { decisionsOf } from './seed.mjs'
import { assertSnapshotUnchanged } from './shared.mjs'

export default async ({ payload, run, state }) => {
  if (run !== 1) {
    assert.deepEqual(await decisionsOf(payload), state.decisions)
    assert.equal((await getFeatureFlag('made-after-the-upgrade', payload)).rolloutPercentage, 10)
    return
  }
  // Every flag of the old version reads as that version read it, and the build decides
  // the same for every user: who is in a rollout and who gets which variant.
  const count = await assertSnapshotUnchanged(payload, state.snapshot)
  assert.equal(count, state.snapshot['feature-flags'].length)
  console.log(`${count} documents of the old version read the same with the build`)
  assert.deepEqual(await decisionsOf(payload), state.decisions)
  assert.deepEqual(state.decisions.all, ['beta-search', 'new-checkout', 'pricing-test', 'three-way'])
  assert.deepEqual(state.decisions.byTag, ['new-checkout', 'pricing-test'])

  // A write of each kind: an old flag is switched on and changed, a new one is created,
  // an old one is deleted.
  const byName = (name) => state.snapshot['feature-flags'].find((candidate) => candidate.name === name)
  await payload.update({ id: byName('legacy-banner').id, collection: 'feature-flags', data: { description: 'Switched on after the upgrade', enabled: true, owner: 'web team' } })
  assert.equal(await isFeatureEnabled('legacy-banner', payload), true)
  await payload.update({
    id: byName('pricing-test').id,
    collection: 'feature-flags',
    data: { variants: [{ name: 'control', weight: 40 }, { name: 'treatment', weight: 40 }, { name: 'holdout', weight: 20 }] },
  })
  assert.deepEqual((await getFeatureFlag('pricing-test', payload)).variants.map((variant) => variant.name), ['control', 'treatment', 'holdout'])
  await payload.create({ collection: 'feature-flags', data: { name: 'made-after-the-upgrade', enabled: true, rolloutPercentage: 10, tags: [{ tag: 'checkout' }] } })
  await payload.delete({ id: byName('beta-search').id, collection: 'feature-flags' })
  assert.equal(await getFeatureFlag('beta-search', payload), null)
  state.decisions = await decisionsOf(payload)
  assert.deepEqual(state.decisions.all, ['legacy-banner', 'made-after-the-upgrade', 'new-checkout', 'pricing-test', 'three-way'])
}
