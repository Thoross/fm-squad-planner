// The Hono env every route group shares. `clientIp` is CF-Connecting-IP, set by
// the origin check only after the request has proved it came through the Worker
// (ADR 0013). It is undefined if the Worker did not send the header.
export type ApiEnv = { Variables: { clientIp: string | undefined } }
