// ADR 0025 §5. The sweep's early warning on Neon's quota: GET /projects/{id}
// on Neon's control plane, which does not wake the compute, read as shares of
// the Free plan's period budget. The figures lag and undercount, so they make
// a daily trend, not a meter.

export interface NeonConfig {
  readonly apiUrl: string
  // A key scoped to this environment's project, from the sweep's bundle.
  readonly apiKey: string
  readonly projectId: string
}

export interface NeonUsage {
  // The period's CU-hours used, over Free's 100.
  readonly computeShare: number
  // The period's public transfer, over Free's 5 GB.
  readonly transferShare: number
}

const COMPUTE_BUDGET_SECONDS = 100 * 3600
const TRANSFER_BUDGET_BYTES = 5_000_000_000
const TIMEOUT_MS = 5000

// NEON_API_KEY is in the sweep's bundle; NEON_PROJECT_ID is non-secret, in
// deploy/. NEON_API_URL exists so a spec can point the call at a stub.
export function readNeonConfig(env: NodeJS.ProcessEnv): NeonConfig | undefined {
  const { NEON_API_KEY: apiKey, NEON_PROJECT_ID: projectId } = env
  if (!apiKey || !projectId) return undefined
  return { apiUrl: env.NEON_API_URL || 'https://console.neon.tech/api/v2', apiKey, projectId }
}

// The project's usage, or undefined if Neon did not answer with it.
export async function readNeonUsage(config: NeonConfig): Promise<NeonUsage | undefined> {
  try {
    const res = await fetch(`${config.apiUrl}/projects/${encodeURIComponent(config.projectId)}`, {
      headers: { Authorization: `Bearer ${config.apiKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) return undefined
    const { project } = (await res.json()) as {
      project?: { compute_time_seconds?: unknown; data_transfer_bytes?: unknown }
    }
    const compute = project?.compute_time_seconds
    const transfer = project?.data_transfer_bytes
    if (typeof compute !== 'number' || typeof transfer !== 'number') return undefined
    return {
      computeShare: compute / COMPUTE_BUDGET_SECONDS,
      transferShare: transfer / TRANSFER_BUDGET_BYTES,
    }
  } catch {
    return undefined
  }
}
