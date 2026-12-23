import pg from 'pg'

// An empty database of a spec's own, for one that can't share the migrated one.
export const createScratchDatabase = async (adminUrl: string, prefix: string) => {
  const name = `${prefix}_${Math.random().toString(36).slice(2, 10)}`
  const asAdmin = async (sql: string) => {
    const admin = new pg.Client({ connectionString: adminUrl })
    await admin.connect()
    try {
      await admin.query(sql)
    } finally {
      await admin.end()
    }
  }
  await asAdmin(`create database ${name}`)
  const url = new URL(adminUrl)
  url.pathname = `/${name}`
  return {
    url: url.toString(),
    drop: () => asAdmin(`drop database if exists ${name} with (force)`),
  }
}
