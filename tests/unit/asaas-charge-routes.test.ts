// =============================================================================
// asaas-charge-routes.test.ts — Endpoint de emissao de cobranca Asaas
// =============================================================================

import Fastify, { type FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '@/shared/errors'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const TRANSACTION_ID = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'

const mocks = vi.hoisted(() => ({
  createChargeForTransaction: vi.fn(),
}))

vi.mock('@/modules/financial/asaas/services/asaas.charge.service', () => ({
  AsaasChargeService: class {
    createChargeForTransaction = mocks.createChargeForTransaction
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

import { financialRoutes } from '@/modules/financial/financial.routes'
import { errorHandlerPlugin } from '@/shared/plugins/error-handler'

describe('POST /financial/:id/charge', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = Fastify()
    await app.register(errorHandlerPlugin)
    await app.register(financialRoutes, { prefix: '/financial' })
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('exige autenticacao', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/financial/${TRANSACTION_ID}/charge`,
    })

    expect(response.statusCode).toBe(401)
    expect(mocks.createChargeForTransaction).not.toHaveBeenCalled()
  })

  it('emite a cobranca usando o tenant do token e devolve id e link', async () => {
    mocks.createChargeForTransaction.mockResolvedValue({
      id: TRANSACTION_ID,
      company_id: COMPANY_ID,
      asaas_id: 'pay_123',
      asaas_link: 'https://asaas.test/p/pay_123',
      amount: '250.00',
      status: 'processing',
    })

    const response = await app.inject({
      method: 'POST',
      url: `/financial/${TRANSACTION_ID}/charge`,
      headers: { authorization: 'Bearer token' },
    })

    expect(response.statusCode).toBe(200)
    expect(mocks.createChargeForTransaction).toHaveBeenCalledWith(
      'user-1',
      COMPANY_ID,
      TRANSACTION_ID,
    )
    const body: {
      success: boolean
      data: { asaas_id: string; asaas_link: string; amount: string }
    } = response.json()
    expect(body.success).toBe(true)
    expect(body.data.asaas_id).toBe('pay_123')
    expect(body.data.asaas_link).toBe('https://asaas.test/p/pay_123')
    expect(body.data.amount).toBe('250.00')
  })

  it('devolve 503 quando a integracao nao esta configurada', async () => {
    mocks.createChargeForTransaction.mockRejectedValue(
      new AppError('Integracao Asaas nao configurada.', 503, 'ASAAS_NOT_CONFIGURED'),
    )

    const response = await app.inject({
      method: 'POST',
      url: `/financial/${TRANSACTION_ID}/charge`,
      headers: { authorization: 'Bearer token' },
    })

    expect(response.statusCode).toBe(503)
    expect(response.json()).toMatchObject({ success: false, error: 'ASAAS_NOT_CONFIGURED' })
  })

  it('devolve 404 para transacao de outra empresa', async () => {
    mocks.createChargeForTransaction.mockRejectedValue(
      new AppError('Transação financeira não encontrado', 404, 'NOT_FOUND'),
    )

    const response = await app.inject({
      method: 'POST',
      url: `/financial/${TRANSACTION_ID}/charge`,
      headers: { authorization: 'Bearer token' },
    })

    expect(response.statusCode).toBe(404)
  })

  it('rejeita identificador de transacao invalido', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/financial/nao-e-uuid/charge',
      headers: { authorization: 'Bearer token' },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.createChargeForTransaction).not.toHaveBeenCalled()
  })
})
