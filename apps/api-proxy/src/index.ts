// The API's front door: a dumb pipe from api.<domain> to the Cloud Run
// service (server ADR 0013). It proves the request came through Cloudflare and
// does nothing else. CORS, auth, caching and limits are the API's.

export interface Env {
  // The Cloud Run service's run.app origin, from wrangler.jsonc.
  UPSTREAM: string
  // Matches the API's origin secret. A Worker secret, see wrangler.jsonc.
  ORIGIN_SECRET: string
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const headers = new Headers(request.headers)
    // set, not append, so a value the browser sent never reaches the API.
    headers.set('X-Origin-Auth', env.ORIGIN_SECRET)
    headers.set('X-Forwarded-Host', url.host)
    // manual: following would send Cookie and Authorization to the redirect
    // target. The response goes back as it came, streamed.
    return fetch(new URL(url.pathname + url.search, env.UPSTREAM), {
      method: request.method,
      headers,
      body: request.body,
      redirect: 'manual',
    })
  },
}
