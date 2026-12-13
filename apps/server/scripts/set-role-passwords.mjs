// Sets the app and sweeper roles' passwords to the ones in their connection
// URLs, as neondb_owner (ADR 0016: never through the Neon Console). The deploy
// runs it on every release, so it is a no-op unless a URL's password changed.
//
//   OWNER_DATABASE_URL=… APP_DATABASE_URL=… SWEEPER_DATABASE_URL=… \
//     node scripts/set-role-passwords.mjs

import pg from 'pg'

const roles = { app: 'APP_DATABASE_URL', sweeper: 'SWEEPER_DATABASE_URL' }

const client = new pg.Client({ connectionString: process.env.OWNER_DATABASE_URL })
await client.connect()
try {
  for (const [role, variable] of Object.entries(roles)) {
    const url = new URL(process.env[variable] ?? '')
    // The URL must log in as the role it sets, or the bundle and the role disagree.
    if (decodeURIComponent(url.username) !== role)
      throw new Error(`${variable} is not ${role}'s URL`)
    const password = decodeURIComponent(url.password)
    if (!password) throw new Error(`${variable} has no password`)
    // ALTER ROLE takes no bind parameters, so the literal is escaped instead.
    await client.query(`alter role ${role} password ${pg.escapeLiteral(password)}`)
    console.log(`set ${role}'s password`)
  }
} finally {
  await client.end()
}
