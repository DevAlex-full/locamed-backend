import Fastify, { type FastifyInstance } from 'fastify'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FinancialTransactionDto } from '@/modules/financial/financial.schema'

const mocks = vi.hoisted(() => ({ auditLog: vi.fn() }))

vi.mock('@/config/database', () => ({ prisma: {} }))
vi.mock('@/modules/audit/audit.service', () => ({
  auditService: { log: mocks.auditLog },
  AuditAction: {},
}))

import { asaasWebhookRoutes } from '@/modules/financial/asaas/routes/asaas.webhook.routes'
import { FinancialService } from '@/modules/financial/services/financial.service'
import { errorHandlerPlugin } from '@/shared/plugins/error-handler'

const transaction: FinancialTransactionDto = {
  id: '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5',
  company_id: 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710',
  reservation_id: 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1',
  type: 'charge',
  amount: '250.00',
  status: 'paid',
  payment_method: null,
  asaas_id: 'pay_123',
  asaas_link: null,
  due_date: '2026-12-20T00:00:00.000Z',
  paid_at: '2026-12-10T13:00:00.000Z',
  description: 'Cobrança da reserva',
  metadata: {},
  created_at: '2026-12-10T12:00:00.000Z',
  updated_at: '2026-12-10T13:00:00.000Z',
}

describe('POST /webhooks/asaas', () => {
  let app: FastifyInstance
  let confirmPayment: ReturnType<typeof vi.spyOn>

  beforeAll(async () => {
    app = Fastify()
    await app.register(errorHandlerPlugin)
    await app.register(asaasWebhookRoutes, { prefix: '/webhooks/asaas' })
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(() => {
    confirmPayment = vi
      .spyOn(FinancialService.prototype, 'confirmPayment')
      .mockResolvedValue(transaction)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function inject(payload: unknown) {
    return app.inject({
      method: 'POST',
      url: '/webhooks/asaas',
      headers: { 'asaas-webhook-token': 'test-webhook-token' },
      payload: payload as Record<string, unknown>,
    })
  }

  it('aceita evento sem cobrança para que o serviço possa ignorá-lo', async () => {
    const response = await inject({ event: 'CUSTOMER_CREATED' })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ success: true, data: { received: true } })
    expect(confirmPayment).not.toHaveBeenCalled()
  })

  it('aceita PAYMENT_RECEIVED somente com os campos usados na confirmação', async () => {
    const response = await inject({
      event: 'PAYMENT_RECEIVED',
      payment: { id: 'pay_123', value: 250 },
    })

    expect(response.statusCode).toBe(200)
    expect(confirmPayment).toHaveBeenCalledWith('pay_123', '250', null)
  })
})
