import type { Config } from 'payload'

import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'

/**
 * The database for a suite that starts its own Payload instance.
 *
 * Without `TEST_DATABASE_URI` it is a SQLite file in a new temporary
 * directory, which is what CI runs. With a `postgres://` or `mongodb://` URI
 * the suite runs against that server instead, to check a change on the other
 * adapters before a release. Their packages (`@payloadcms/db-postgres`,
 * `@payloadcms/db-mongodb`) are not dev dependencies of this repository:
 * install the one you need next to it for such a run. They are imported
 * through a variable so that neither TypeScript nor knip looks for them.
 *
 * The URI must point at an empty database: the suite creates its tables and
 * documents there and leaves them behind.
 */
export const testDatabase = async (name: string): Promise<{ cleanup: () => void; db: Config['db'] }> => {
  const uri = process.env.TEST_DATABASE_URI
  if (uri?.startsWith('postgres')) {
    const packageName = '@payloadcms/db-postgres'
    const { postgresAdapter } = await import(packageName)
    return { cleanup: () => {}, db: postgresAdapter({ pool: { connectionString: uri } }) }
  }
  if (uri?.startsWith('mongodb')) {
    const packageName = '@payloadcms/db-mongodb'
    const { mongooseAdapter } = await import(packageName)
    // Waits for the index builds before the suite starts. Without it the
    // first write, which runs in a transaction, can meet a collection that is
    // still building its indexes and fail with a lock timeout.
    return { cleanup: () => {}, db: mongooseAdapter({ ensureIndexes: true, url: uri }) }
  }
  const directory = mkdtempSync(path.join(tmpdir(), `${name}-`))
  return {
    cleanup: () => rmSync(directory, { force: true, recursive: true }),
    db: sqliteAdapter({ client: { url: `file:${path.join(directory, 'test.db')}` } }),
  }
}
