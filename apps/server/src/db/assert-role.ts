// Startup assertion (ADR 0016 §1). Before the API serves, the connected role
// must not bypass RLS, must own no relation, and must not belong to a role that
// grants bypass or cross-table access. The API exits if this fails.
//
// Neon's default owner is in neon_superuser, and roles made through the Neon
// Console inherit that membership. This check is what catches it on a real
// branch, since CI's Postgres has none of those roles.

import type { Db } from './client.js'

const PRIVILEGED_ROLES = ['neon_superuser', 'pg_read_all_data', 'pg_write_all_data'] as const

interface RoleRow {
  rolname: string
  rolbypassrls: boolean
  owns_relation: boolean
  privileged_memberships: string[]
}

export const roleViolations = async (db: Db): Promise<string[]> =>
  db.withAnonymous(async (tx) => {
    const { rows } = await tx.query<RoleRow>(
      `select
         r.rolname,
         r.rolbypassrls,
         exists (select 1 from pg_class c where c.relowner = r.oid) as owns_relation,
         array(
           select g from unnest($1::text[]) as g
           where to_regrole(g) is not null and pg_has_role(r.rolname, g, 'member')
         ) as privileged_memberships
       from pg_roles r
       where r.rolname = current_user`,
      [PRIVILEGED_ROLES],
    )
    const role = rows[0]
    if (!role) return ['the connected role was not found in pg_roles']

    const violations: string[] = []
    if (role.rolbypassrls) violations.push('has BYPASSRLS')
    if (role.owns_relation) violations.push('owns a relation')
    for (const granted of role.privileged_memberships) {
      violations.push(`is a member of ${granted}`)
    }
    return violations.map((violation) => `${role.rolname} ${violation}`)
  })

export const assertSafeRole = async (db: Db): Promise<void> => {
  const violations = await roleViolations(db)
  if (violations.length > 0) {
    throw new Error(`unsafe database role: ${violations.join('; ')}`)
  }
}
