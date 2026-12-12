import { TEST_LIMITS } from './limits.ts'

export const defaultConfig = {
  originSecrets: { current: 'current-origin-secret' },
  allowedOrigins: ['https://example.test'],
  limits: TEST_LIMITS,
}
