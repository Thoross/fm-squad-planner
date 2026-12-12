// Any RFC 4122 layout, case-insensitive. Checked before an id reaches SQL, where
// a malformed uuid would be a cast error (a 500) rather than "not found".
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID.test(value)
