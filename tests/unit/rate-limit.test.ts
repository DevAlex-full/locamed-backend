// =============================================================================
// rate-limit.test.ts — AUD-SEC-03
// =============================================================================
// A chave usa conta+empresa somente depois de verificar o JWT. Token ausente,
// invalido ou rota publica de autenticacao permanece limitado por IP.
// =============================================================================

import type { FastifyRequest } from 'fastify'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ jwtVerify: vi.fn() }))

vi.mock('jose', async (importOriginal) => {
  const actual = await importOriginal<typeof import('jose')>()
  return { ...actual, jwtVerify: mocks.jwtVerify }
})

vi.mock('@/config/jwt', () => ({
  SUPABASE_JWKS: {},
  SUPABASE_JWT_ISSUER: 'https://example.supabase.co/auth/v1',
}))

import { buildRateLimitKey } from '@/shared/plugins/rate-limit'

const USER_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const OTHER_USER_ID = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'
const COMPANY_ID = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'

function makeRequest(options: {
  authorization?: string
  ip?: string
  url?: string
} = {}): FastifyRequest {
  return {
    headers: { authorization: options.authorization },
    ip: options.ip ?? '203.0.113.10',
    routeOptions: { url: options.url ?? '/financial' },
  } as FastifyRequest
}

function mockValidToken(sub = USER_ID): void {
  mocks.jwtVerify.mockResolvedValue({
    payload: {
      sub,
      email: 'usuario@example.com',
      app_metadata: { company_id: COMPANY_ID, role: 'operator' },
    },
  })
}

describe('buildRateLimitKey', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('separa usuarios autenticados distintos que compartilham o mesmo IP', async () => {
    mockValidToken()
    const first = await buildRateLimitKey(makeRequest({ authorization: 'Bearer token-a' }))
    mockValidToken(OTHER_USER_ID)
    const second = await buildRateLimitKey(makeRequest({ authorization: 'Bearer token-b' }))

    expect(first).toBe(`account:${COMPANY_ID}:${USER_ID}`)
    expect(second).toBe(`account:${COMPANY_ID}:${OTHER_USER_ID}`)
    expect(first).not.toBe(second)
  })

  it('usa IP quando o token esta ausente', async () => {
    await expect(buildRateLimitKey(makeRequest())).resolves.toBe('ip:203.0.113.10')
    expect(mocks.jwtVerify).not.toHaveBeenCalled()
  })

  it('usa IP quando o token e invalido, sem confiar nas claims', async () => {
    mocks.jwtVerify.mockRejectedValue(new Error('assinatura invalida'))

    await expect(
      buildRateLimitKey(makeRequest({ authorization: 'Bearer falso' })),
    ).resolves.toBe('ip:203.0.113.10')
  })

  it('usa IP quando o JWT valido nao possui conta e empresa', async () => {
    mocks.jwtVerify.mockResolvedValue({ payload: { sub: USER_ID } })

    await expect(
      buildRateLimitKey(makeRequest({ authorization: 'Bearer token' })),
    ).resolves.toBe('ip:203.0.113.10')
  })

  it('mantem rotas publicas de autenticacao limitadas por IP', async () => {
    mockValidToken()

    await expect(
      buildRateLimitKey(
        makeRequest({ authorization: 'Bearer token', url: '/auth/password/forgot' }),
      ),
    ).resolves.toBe('ip:203.0.113.10')
    expect(mocks.jwtVerify).not.toHaveBeenCalled()
  })
})
