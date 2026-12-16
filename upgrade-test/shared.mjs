// Helpers that the seed and the assertions of the upgrade test share: a snapshot of what
// the old version stored, and the comparison of that snapshot with what the build reads.
import assert from 'node:assert/strict'

/** A document as JSON holds it: dates as text, no `undefined`. */
export const plain = (value) => JSON.parse(JSON.stringify(value))

/** Every document of the given collections, without populated relations, oldest first. */
export const snapshotOf = async (payload, collections) => {
  const snapshot = {}
  for (const collection of collections) {
    const { docs } = await payload.find({ collection, depth: 0, limit: 1000, pagination: false, sort: 'createdAt' })
    snapshot[collection] = plain(docs)
  }
  return snapshot
}

/**
 * The differences between a value the old version stored and what the build reads for it.
 * A key the build adds (a new field with a default) is not a difference; a key that is
 * gone, or a value that changed, is. `null`, `undefined` and a missing key count as one,
 * because the databases differ in which of them an empty field reads as.
 */
export const differences = (before, after, path = '') => {
  if (before == null && after == null) {
    return []
  }
  if (Array.isArray(before)) {
    if (!Array.isArray(after) || after.length !== before.length) {
      return [`${path}: ${JSON.stringify(before)} became ${JSON.stringify(after)}`]
    }
    return before.flatMap((item, index) => differences(item, after[index], `${path}[${index}]`))
  }
  if (before && typeof before === 'object') {
    if (!after || typeof after !== 'object' || Array.isArray(after)) {
      return [`${path}: ${JSON.stringify(before)} became ${JSON.stringify(after)}`]
    }
    return Object.keys(before).flatMap((key) => differences(before[key], after[key], path ? `${path}.${key}` : key))
  }
  return before === after ? [] : [`${path}: ${JSON.stringify(before)} became ${JSON.stringify(after)}`]
}

/**
 * Fails when a document of the snapshot is gone or reads differently with the build.
 * `ignore` lists, per collection, the top-level fields that are allowed to differ, each
 * with the reason in the caller's comment.
 */
export const assertSnapshotUnchanged = async (payload, snapshot, ignore = {}) => {
  const problems = []
  for (const [collection, docs] of Object.entries(snapshot)) {
    const { docs: current } = await payload.find({ collection, depth: 0, limit: 1000, pagination: false })
    const byId = new Map(plain(current).map((doc) => [String(doc.id), doc]))
    for (const doc of docs) {
      const now = byId.get(String(doc.id))
      if (!now) {
        problems.push(`${collection} ${doc.id}: cannot be read any more`)
        continue
      }
      const compared = { ...doc }
      for (const field of ignore[collection] ?? []) {
        delete compared[field]
      }
      problems.push(...differences(compared, now).map((difference) => `${collection} ${doc.id} ${difference}`))
    }
  }
  assert.deepEqual(problems, [], 'documents of the old version read differently with the build')
  return Object.values(snapshot).reduce((count, docs) => count + docs.length, 0)
}
