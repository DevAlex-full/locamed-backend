// =============================================================================
// authenticate.test.ts — AUD-SEC-01
// =============================================================================
//
// Um JWT valido NAO basta: a revogacao precisa ser imediata.
// - usuario com active = false nao pode operar, mesmo com token valido;
// - empresa com active = false bloqueia todos os usuarios dela;
// - usuario removido (soft delete) ou inexistente no banco e rejeitado;
// - o papel e o tenant vigentes vem do BANCO, nao do app_metadata congelado
//   no token (mudanca de papel tem efeito imediato).
// Nenhuma chamada de rede: jwtVerify e Prisma sao dubles.
// =============================================================================

import type { FastifyReply, FastifyRequest } from 'fastify'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UnauthorizedError } from '@/shared/errors'

const mocks = vi.hoisted(() => ({
  jwtVerify: vi.fn(),
  userFindFirst: vi.fn(),
}))

vi.mock('jose', async (importOriginal) => {
  const actual = await importOriginal<typeof import('jose')>()
  return { ...actual, jwtVerify: mocks.jwtVerify }
})

vi.mock('@/config/database', () => ({
  prisma: { user: { findFirst: mocks.userFindFirst } },
}))

import { authenticate } from '@/shared/middleware/authenticate'

const USER_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const COMPANY_ID = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'

interface AccountDouble {
  id: string
  company_id: string
  role: string
  active: boolean
  deleted_at: Date | null
  company: { id: string; active: boolean }
}

function makeAccount(overrides: Partial<AccountDouble> = {}): AccountDouble {
  return {
    id: USER_ID,
    company_id: COMPANY_ID,
    role: 'operator',
    active: true,
    deleted_at: null,
    company: { id: COMPANY_ID, active: true },
    ...overrides,
  }
}

function makeRequest(): FastifyRequest & { user?: unknown } {
  return {
    headers: { authorization: 'Bearer token-valido' },
    log: { error: vi.fn(), warn: vi.fn() },
    id: 'req-1',
    url: '/financial',
    method: 'GET',
  } as unknown as FastifyRequest & { user?: unknown }
}

describe('authenticate — revogacao imediata e papel vigente', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.jwtVerify.mockResolvedValue({
      payload: {
        sub: USER_ID,
        email: 'operador@example.com',
        app_metadata: { company_id: COMPANY_ID, role: 'admin' },
      },
    })
    mocks.userFindFirst.mockResolvedValue(makeAccount())
  })

  it('injeta papel e tenant vigentes do banco, nao os claims congelados do token', async () => {
    const request = makeRequest()

    await authenticate(request, {} as FastifyReply)

    expect(mocks.userFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: USER_ID } }),
    )
    // O token diz admin; o banco diz operator — vale o banco.
    expect(request.user).toEqual({
      id: USER_ID,
      companyId: COMPANY_ID,
      role: 'operator',
      email: 'operador@example.com',
    })
  })

  it('rejeita com 401 um usuario desativado mesmo com token valido', async () => {
    mocks.userFindFirst.mockResolvedValue(makeAccount({ active: false }))
    const request = makeRequest()

    await expect(authenticate(request, {} as FastifyReply)).rejects.toBeInstanceOf(
      UnauthorizedError,
    )
    expect(request.user).toBeUndefined()
  })

  it('rejeita com 401 quando a empresa esta desativada', async () => {
    mocks.userFindFirst.mockResolvedValue(
      makeAccount({ company: { id: COMPANY_ID, active: false } }),
    )
    const request = makeRequest()

    await expect(authenticate(request, {} as FastifyReply)).rejects.toBeInstanceOf(
      UnauthorizedError,
    )
    expect(request.user).toBeUndefined()
  })

  it('rejeita com 401 um usuario removido (soft delete)', async () => {
    mocks.userFindFirst.mockResolvedValue(makeAccount({ deleted_at: new Date() }))

    await expect(authenticate(makeRequest(), {} as FastifyReply)).rejects.toBeInstanceOf(
      UnauthorizedError,
    )
  })

  it('rejeita com 401 um token valido sem usuario correspondente no banco', async () => {
    mocks.userFindFirst.mockResolvedValue(null)

    await expect(authenticate(makeRequest(), {} as FastifyReply)).rejects.toBeInstanceOf(
      UnauthorizedError,
    )
  })

  it('nao consulta o banco quando o token esta ausente', async () => {
    const request = makeRequest()
    request.headers.authorization = undefined

    await expect(authenticate(request, {} as FastifyReply)).rejects.toBeInstanceOf(
      UnauthorizedError,
    )
    expect(mocks.userFindFirst).not.toHaveBeenCalled()
  })
})
