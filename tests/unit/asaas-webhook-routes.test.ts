import Fastify, { type FastifyInstance } from 'fastify'
import type { Response as InjectResponse } from 'light-my-request'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import type { FinancialTransactionDto } from '@/modules/financial/financial.schema'
import { env } from '@/config/env'
import { NotFoundError } from '@/shared/errors'

const mocks = vi.hoisted(() => ({
  auditLog: vi.fn(),
  findWebhookEvent: vi.fn(),
  createWebhookEvent: vi.fn(),
  updateWebhookEvent: vi.fn(),
  updateManyWebhookEvent: vi.fn(),
}))

vi.mock('@/config/database', () => ({
  prisma: {
    webhookEvent: {
      findUnique: mocks.findWebhookEvent,
      create: mocks.createWebhookEvent,
      update: mocks.updateWebhookEvent,
      updateMany: mocks.updateManyWebhookEvent,
    },
  },
}))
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

const webhookEvent = {
  id: 'webhook-event-1',
  provider: 'asaas',
  event_id: 'evt_123',
  event_type: 'PAYMENT_RECEIVED',
  payload: {},
  processed_at: null,
  error: null,
  created_at: new Date('2026-12-10T12:00:00.000Z'),
}

describe('POST /webhooks/asaas', () => {
  let app: FastifyInstance
  let confirmPayment: MockInstance<FinancialService['confirmPayment']>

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
    mocks.auditLog.mockReset().mockResolvedValue(undefined)
    mocks.findWebhookEvent.mockReset().mockResolvedValue(null)
    mocks.createWebhookEvent.mockReset().mockResolvedValue(webhookEvent)
    mocks.updateWebhookEvent.mockReset().mockResolvedValue({
      ...webhookEvent,
      processed_at: new Date('2026-12-10T13:00:00.000Z'),
    })
    mocks.updateManyWebhookEvent.mockReset().mockResolvedValue({ count: 1 })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function inject(payload: unknown, token = 'test-webhook-token'): Promise<InjectResponse> {
    return app.inject({
      method: 'POST',
      url: '/webhooks/asaas',
      headers: { 'asaas-webhook-token': token },
      payload: payload as Record<string, unknown>,
    })
  }

  it('rejeita token inválido antes de consultar ou gravar eventos', async () => {
    const response = await inject(
      { id: 'evt_123', event: 'PAYMENT_RECEIVED', payment: { id: 'pay_123', value: 250 } },
      'invalid-token',
    )

    expect(response.statusCode).toBe(401)
    expect(mocks.findWebhookEvent).not.toHaveBeenCalled()
    expect(mocks.createWebhookEvent).not.toHaveBeenCalled()
    expect(confirmPayment).not.toHaveBeenCalled()
  })

  it('responde 503 quando a integração não está configurada', async () => {
    const previousToken = env.ASAAS_WEBHOOK_TOKEN
    env.ASAAS_WEBHOOK_TOKEN = undefined
    try {
      const response = await inject({
        id: 'evt_123',
        event: 'PAYMENT_RECEIVED',
        payment: { id: 'pay_123', value: 250 },
      })

      expect(response.statusCode).toBe(503)
      expect(response.json()).toMatchObject({
        success: false,
        error: 'ASAAS_NOT_CONFIGURED',
      })
      expect(mocks.findWebhookEvent).not.toHaveBeenCalled()
      expect(confirmPayment).not.toHaveBeenCalled()
    } finally {
      env.ASAAS_WEBHOOK_TOKEN = previousToken
    }
  })

  it('aceita evento sem cobrança para que o serviço possa ignorá-lo', async () => {
    const response = await inject({ event: 'CUSTOMER_CREATED' })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ success: true, data: { received: true } })
    expect(confirmPayment).not.toHaveBeenCalled()
  })

  it('aceita PAYMENT_RECEIVED e usa payment.id como fallback do event_id', async () => {
    const response = await inject({
      event: 'PAYMENT_RECEIVED',
      payment: { id: 'pay_123', value: 250 },
    })

    expect(response.statusCode).toBe(200)
    expect(confirmPayment).toHaveBeenCalledWith('pay_123', '250', null)
    expect(mocks.findWebhookEvent).toHaveBeenCalledWith({
      where: {
        provider_event_id: { provider: 'asaas', event_id: 'PAYMENT_RECEIVED:pay_123' },
      },
    })
  })

  it('não confirma novamente um event.id já processado', async () => {
    mocks.findWebhookEvent.mockResolvedValue({
      ...webhookEvent,
      processed_at: new Date('2026-12-10T13:00:00.000Z'),
    })

    const response = await inject({
      id: 'evt_123',
      event: 'PAYMENT_RECEIVED',
      payment: { id: 'pay_123', value: 250 },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ data: { received: true, duplicate: true } })
    expect(mocks.createWebhookEvent).not.toHaveBeenCalled()
    expect(confirmPayment).not.toHaveBeenCalled()
  })

  it('responde 202 para payment.id desconhecido sem auditar outro tenant', async () => {
    confirmPayment.mockRejectedValue(new NotFoundError('Transação financeira'))

    const response = await inject({
      id: 'evt_123',
      event: 'PAYMENT_RECEIVED',
      payment: { id: 'pay_unknown', value: 250 },
    })

    expect(response.statusCode).toBe(202)
    expect(response.json()).toMatchObject({
      data: { received: true, ignored: true, reason: 'unknown_transaction' },
    })
    expect(mocks.auditLog).not.toHaveBeenCalled()
    expect(mocks.updateWebhookEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'webhook-event-1' },
        data: expect.objectContaining({
          processed_at: expect.any(Date) as Date,
          error: null,
        }) as Record<string, unknown>,
      }),
    )
  })
})
