import type { Context } from 'hono'

// The request body as JSON, or undefined when it does not parse. The caller
// answers a malformed body with its own refusal rather than a 500.
export const jsonBody = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)
