const part = (value: object) =>
  btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

/** An unsigned token, shaped as Kinde's are. Lasts 15 minutes by default. */
export function jwt(claims: object, secondsLeft = 900): string {
  const exp = Math.floor(Date.now() / 1000) + secondsLeft
  return [part({ alg: 'RS256', typ: 'JWT' }), part({ exp, ...claims }), 'unsigned'].join('.')
}
