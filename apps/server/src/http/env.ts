// The Hono env every route group shares. `clientIp` is CF-Connecting-IP, set by
// the origin check only after the request has proved it came through the Worker
// (ADR 0013). It is undefined if the Worker did not send the header.
export type ApiEnv = { Variables: { clientIp: string | undefined } }

// The API group's env. `userId` is the caller's users.id, set by the bearer
// check once the token is verified and resolve_user has answered (ADR 0016 §4).
// `subject` is the token's Kinde subject, for a Management API call; it is
// never logged (ADR 0018 §7). Every API route runs after the bearer check, so
// a handler can rely on both.
export type AuthedEnv = {
  Variables: ApiEnv['Variables'] & { userId: string; subject: string }
}
