// What stands between the browser and the API image in the conformance stack
// (ADR 0020 §2): the test issuer, which mints a token for any subject and
// serves its JWKS, and the Worker's one job, proving a request came through it
// (server ADR 0013). Node runs this file as it is, so it has no dependencies.
import { generateKeyPairSync, sign } from 'node:crypto'
import { createServer, request } from 'node:http'

const { API, ISSUER, AUDIENCE, ORIGIN_SECRET } = process.env
const KID = 'conformance'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwks = JSON.stringify({
  keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }],
})

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

function mint(sub: string): string {
  const now = Math.floor(Date.now() / 1000)
  const claims = { iss: ISSUER, aud: [AUDIENCE], sub, iat: now, exp: now + 3600 }
  const signed = `${part({ alg: 'RS256', typ: 'JWT', kid: KID })}.${part(claims)}`
  return `${signed}.${sign('sha256', Buffer.from(signed), privateKey).toString('base64url')}`
}

createServer((req, res) => {
  const url = new URL(req.url!, ISSUER)
  if (url.pathname === '/.well-known/jwks') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(jwks)
    return
  }
  if (url.pathname === '/test-token') {
    // For any page: it signs in to nothing but this stack.
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*' })
    res.end(mint(url.searchParams.get('sub')!))
    return
  }
  const headers = { ...req.headers, 'x-origin-auth': ORIGIN_SECRET }
  const upstream = request(new URL(req.url!, API), { method: req.method, headers }, (answer) => {
    res.writeHead(answer.statusCode!, answer.headers)
    answer.pipe(res)
  })
  upstream.on('error', () => res.writeHead(502).end())
  req.pipe(upstream)
}).listen(8080)
