// =============================================================================
// reports-routes.test.ts — Rotas de relatorios
// =============================================================================

import Fastify, { type FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'

const mocks = vi.hoisted(() => ({
  financial: vi.fn(),
  occupancy: vi.fn(),
  financialCsv: vi.fn(),
}))

vi.mock('@/modules/reports/reports.service', () => ({
  ReportsService: class {
    financial = mocks.financial
    occupancy = mocks.occupancy
    financialCsv = mocks.financialCsv
  },
}))

vi.mock('@/shared/middleware/authenticate', () => ({
  authenticate: (
    request: { headers: { authorization?: string }; user?: unknown },
    reply: { status: (code: number) => { send: (body: unknown) => unknown } },
  ): Promise<unknown> => {
    if (!request.headers.authorization) {
      return Promise.resolve(
        reply.status(401).send({
          success: false,
          error: 'UNAUTHORIZED',
          message: 'Token não fornecido',
        }),
      )
    }
    request.user = {
      id: 'user-1',
      companyId: COMPANY_ID,
      role: 'admin',
      email: 'test@example.com',
    }
    return Promise.resolve()
  },
}))

import { reportRoutes } from '@/modules/reports/reports.routes'
import { errorHandlerPlugin } from '@/shared/plugins/error-handler'

describe('rotas de relatorios', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = Fastify()
    await app.register(errorHandlerPlugin)
    await app.register(reportRoutes, { prefix: '/reports' })
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('exige autenticacao no relatorio financeiro', async () => {
    const response = await app.inject({ method: 'GET', url: '/reports/financial' })

    expect(response.statusCode).toBe(401)
    expect(mocks.financial).not.toHaveBeenCalled()
  })

  it('devolve o relatorio financeiro do periodo com o tenant da sessao', async () => {
    mocks.financial.mockResolvedValue({
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-31T00:00:00.000Z',
      revenue: '1000.00',
      expenses: '250.50',
      balance: '749.50',
      transactions: 4,
    })

    const response = await app.inject({
      method: 'GET',
      url: '/reports/financial?from=2026-01-01&to=2026-01-31',
      headers: { authorization: 'Bearer token' },
    })

    expect(response.statusCode).toBe(200)
    const body: { success: boolean; data: { balance: string } } = response.json()
    expect(body.success).toBe(true)
    expect(body.data.balance).toBe('749.50')
    expect(mocks.financial).toHaveBeenCalledWith(
      COMPANY_ID,
      new Date('2026-01-01T00:00:00.000Z'),
      new Date('2026-01-31T00:00:00.000Z'),
    )
  })

  it('rejeita periodo invertido', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/reports/financial?from=2026-02-01&to=2026-01-01',
      headers: { authorization: 'Bearer token' },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.financial).not.toHaveBeenCalled()
  })

  it('rejeita data fora do formato ISO', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/reports/occupancy?from=01/01/2026',
      headers: { authorization: 'Bearer token' },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.occupancy).not.toHaveBeenCalled()
  })

  it('responde o relatorio financeiro em CSV', async () => {
    mocks.financialCsv.mockResolvedValue('id,amount\ntx-1,10.00')

    const response = await app.inject({
      method: 'GET',
      url: '/reports/financial.csv',
      headers: { authorization: 'Bearer token' },
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toContain('text/csv')
    expect(response.headers['content-disposition']).toContain('relatorio-financeiro.csv')
    expect(response.body).toContain('id,amount')
  })
})
