// The hostname picks the API and its Kinde environment (ADR 0025 §1), so the
// bytes tested on staging are the bytes production serves (ADR 0011 §5). A
// PKCE client id is public.
export interface KindeConfig {
  readonly domain: string
  readonly clientId: string
  readonly audience: string
  readonly useLocalStorage: boolean
}

export interface Environment {
  readonly apiOrigin: string
  readonly kinde: KindeConfig
}

const PROD: Environment = {
  apiOrigin: 'https://api.fmsquad.app',
  kinde: {
    domain: 'https://auth.fmsquad.app',
    clientId: 'da2bfdc15ee3401e8c9402288fb276a5',
    audience: 'https://api.fmsquad.app',
    // Never true here: the token stays in memory (server ADR 0015 §1).
    useLocalStorage: false,
  },
}

const STAGING: Environment = {
  apiOrigin: 'https://api.staging.fmsquad.app',
  kinde: {
    domain: 'https://auth.staging.fmsquad.app',
    clientId: 'b0bae54d6efa453cb3f36a2d2d46db38',
    audience: 'https://api.staging.fmsquad.app',
    useLocalStorage: false,
  },
}

/** `null` means no API on this host, so local mode only. */
export function environmentFor(hostname: string): Environment | null {
  // Local dev runs its own API against staging's Kinde (server ADR 0015 §6),
  // reached through the dev server's `/v1` proxy (vite.config.ts).
  if (import.meta.env.DEV && hostname === 'localhost') {
    return { apiOrigin: 'http://localhost:5173', kinde: STAGING.kinde }
  }
  switch (hostname) {
    case 'fmsquad.app':
      return PROD
    case 'staging.fmsquad.app':
      return STAGING
    default:
      return null
  }
}
