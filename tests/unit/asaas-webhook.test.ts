import { beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from '@/config/env'
import { ConflictError, NotFoundError } from '@/shared/errors'
import { AsaasWebhookService } from '@/modules/financial/asaas/services/asaas.webhook.service'
import type { FinancialService } from '@/modules/financial/services/financial.service'
import type { FinancialTransactionDto } from '@/modules/financial/financial.schema'
import type { AsaasWebhookPayload } from '@/modules/financial/asaas/types/asaas.types'
import type { WebhookEvent } from '@prisma/client'

const companyId = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'

const transaction: FinancialTransactionDto = {
  id: '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5',
  company_id: companyId,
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

const payload: AsaasWebhookPayload = {
  id: 'evt_123',
  event: 'PAYMENT_RECEIVED',
  payment: {
    id: 'pay_123',
    value: 250,
  },
}

function makeEvent(overrides: Partial<WebhookEvent> = {}): WebhookEvent {
  return {
    id: 'webhook-event-1',
    provider: 'asaas',
    event_id: 'evt_123',
    event_type: 'PAYMENT_RECEIVED',
    payload: {},
    processed_at: null,
    error: null,
    created_at: new Date('2026-12-10T12:00:00.000Z'),
    ...overrides,
  }
}

describe('AsaasWebhookService', () => {
  let confirmPayment: ReturnType<typeof vi.fn>
  let confirmRefund: ReturnType<typeof vi.fn>
  let markOverdue: ReturnType<typeof vi.fn>
  let confirmChargeDeletion: ReturnType<typeof vi.fn>
  let auditLog: ReturnType<typeof vi.fn>
  let events: {
    findByEventId: ReturnType<typeof vi.fn>
    create: ReturnType<typeof vi.fn>
    claimRetry: ReturnType<typeof vi.fn>
    markProcessed: ReturnType<typeof vi.fn>
    markFailed: ReturnType<typeof vi.fn>
  }
  let service: AsaasWebhookService

  beforeEach(() => {
    confirmPayment = vi.fn().mockResolvedValue(transaction)
    confirmRefund = vi.fn().mockResolvedValue({ ...transaction, status: 'refunded' })
    markOverdue = vi.fn().mockResolvedValue(transaction)
    confirmChargeDeletion = vi.fn().mockResolvedValue({ ...transaction, status: 'cancelled' })
    auditLog = vi.fn().mockResolvedValue(undefined)
    events = {
      findByEventId: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue(makeEvent()),
      claimRetry: vi.fn().mockResolvedValue(true),
      markProcessed: vi.fn().mockResolvedValue(undefined),
      markFailed: vi.fn().mockResolvedValue(undefined),
    }
    service = new AsaasWebhookService(
      { confirmPayment, confirmRefund, markOverdue, confirmChargeDeletion } as unknown as FinancialService,
      { log: auditLog },
      events,
    )
  })

  it('grava o evento antes de confirmar e audita com o tenant da transação', async () => {
    const result = await service.process(payload, null)

    expect(result.status).toBe('processed')
    expect(events.create).toHaveBeenCalledWith(
      'evt_123',
      'PAYMENT_RECEIVED',
      expect.objectContaining({ event: 'PAYMENT_RECEIVED' }),
    )
    expect(confirmPayment).toHaveBeenCalledWith('pay_123', '250', null)
    expect(events.markProcessed).toHaveBeenCalledWith('webhook-event-1')
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId,
        userId: null,
        entityId: 'pay_123',
      }),
    )
    expect(events.create.mock.invocationCallOrder[0]).toBeLessThan(
      confirmPayment.mock.invocationCallOrder[0],
    )
  })

  it('não reprocessa evento já concluído', async () => {
    events.findByEventId.mockResolvedValue(
      makeEvent({ processed_at: new Date('2026-12-10T13:00:00.000Z') }),
    )

    const result = await service.process(payload, null)

    expect(result.status).toBe('duplicate')
    expect(events.create).not.toHaveBeenCalled()
    expect(confirmPayment).not.toHaveBeenCalled()
    expect(auditLog).not.toHaveBeenCalled()
    expect(events.markProcessed).not.toHaveBeenCalled()
  })

  it('trata colisão da constraint única como entrega duplicada', async () => {
    events.create.mockResolvedValue(null)

    const result = await service.process(payload, null)

    expect(result.status).toBe('duplicate')
    expect(confirmPayment).not.toHaveBeenCalled()
    expect(auditLog).not.toHaveBeenCalled()
  })

  it('ignora cobrança desconhecida sem auditar outra empresa', async () => {
    confirmPayment.mockRejectedValue(new NotFoundError('Transação financeira'))

    const result = await service.process(payload, null)

    expect(result).toMatchObject({ status: 'ignored', reason: 'unknown_transaction' })
    expect(events.markProcessed).toHaveBeenCalledWith('webhook-event-1')
    expect(events.markFailed).not.toHaveBeenCalled()
    expect(auditLog).not.toHaveBeenCalled()
  })

  it('marca erro e propaga falha para permitir nova entrega', async () => {
    confirmPayment.mockRejectedValue(new Error('falha temporária'))

    await expect(service.process(payload, null)).rejects.toThrow('falha temporária')
    expect(events.markFailed).toHaveBeenCalledWith('webhook-event-1', 'falha temporária')
    expect(events.markProcessed).not.toHaveBeenCalled()
  })

  it('permite retry de evento que ficou com erro', async () => {
    events.findByEventId.mockResolvedValue(makeEvent({ error: 'falha anterior' }))

    const result = await service.process(payload, null)

    expect(result.status).toBe('processed')
    expect(events.claimRetry).toHaveBeenCalledWith('webhook-event-1')
    expect(events.create).not.toHaveBeenCalled()
    expect(confirmPayment).toHaveBeenCalledTimes(1)
  })

  it('recupera evento antigo interrompido antes de ser marcado com erro', async () => {
    events.findByEventId.mockResolvedValue(
      makeEvent({ created_at: new Date(Date.now() - 10 * 60 * 1000) }),
    )

    const result = await service.process(payload, null)

    expect(result.status).toBe('processed')
    expect(events.claimRetry).toHaveBeenCalledWith('webhook-event-1')
    expect(confirmPayment).toHaveBeenCalledTimes(1)
  })

  it('ignora eventos sem confirmação de pagamento', async () => {
    const result = await service.process({ ...payload, event: 'PAYMENT_UPDATED' }, null)

    expect(result).toMatchObject({ status: 'ignored', reason: 'unsupported_event' })
    expect(confirmPayment).not.toHaveBeenCalled()
    expect(auditLog).not.toHaveBeenCalled()
    expect(events.markProcessed).toHaveBeenCalledWith('webhook-event-1')
  })

  it('também confirma pagamento em PAYMENT_CONFIRMED', async () => {
    const result = await service.process({ ...payload, event: 'PAYMENT_CONFIRMED' }, null)

    expect(result.status).toBe('processed')
    expect(confirmPayment).toHaveBeenCalledWith('pay_123', '250', null)
    expect(events.markProcessed).toHaveBeenCalledWith('webhook-event-1')
  })

  it('marca vencimento em PAYMENT_OVERDUE sem confirmar pagamento', async () => {
    const result = await service.process({ ...payload, event: 'PAYMENT_OVERDUE' }, null)

    expect(result.status).toBe('processed')
    expect(markOverdue).toHaveBeenCalledWith('pay_123', null)
    expect(confirmPayment).not.toHaveBeenCalled()
    expect(events.markProcessed).toHaveBeenCalledWith('webhook-event-1')
  })

  it('confirma estorno em PAYMENT_REFUNDED', async () => {
    const result = await service.process({ ...payload, event: 'PAYMENT_REFUNDED' }, null)

    expect(result.status).toBe('processed')
    expect(confirmRefund).toHaveBeenCalledWith('pay_123', null)
    expect(confirmPayment).not.toHaveBeenCalled()
    expect(events.markProcessed).toHaveBeenCalledWith('webhook-event-1')
  })

  it('cancela cobrança excluída em PAYMENT_DELETED', async () => {
    const result = await service.process({ ...payload, event: 'PAYMENT_DELETED' }, null)

    expect(result.status).toBe('processed')
    expect(confirmChargeDeletion).toHaveBeenCalledWith('pay_123', null)
    expect(confirmPayment).not.toHaveBeenCalled()
    expect(events.markProcessed).toHaveBeenCalledWith('webhook-event-1')
  })

  it('conclui conflito de negócio sem gerar tempestade de reentregas', async () => {
    confirmPayment.mockRejectedValue(new ConflictError('Reserva cancelada'))

    const result = await service.process(payload, null)

    expect(result).toMatchObject({ status: 'ignored', reason: 'business_conflict' })
    expect(events.markProcessed).toHaveBeenCalledWith('webhook-event-1')
    expect(events.markFailed).not.toHaveBeenCalled()
  })

  it('ignora cobrança desconhecida também nos demais eventos', async () => {
    markOverdue.mockRejectedValue(new NotFoundError('Transação financeira'))

    const result = await service.process({ ...payload, event: 'PAYMENT_OVERDUE' }, null)

    expect(result).toMatchObject({ status: 'ignored', reason: 'unknown_transaction' })
    expect(events.markProcessed).toHaveBeenCalledWith('webhook-event-1')
    expect(events.markFailed).not.toHaveBeenCalled()
  })

  it('recusa qualquer token quando a integração não está configurada', () => {
    const previousToken = env.ASAAS_WEBHOOK_TOKEN
    env.ASAAS_WEBHOOK_TOKEN = undefined
    try {
      expect(service.isConfigured()).toBe(false)
      expect(service.validateToken('test-webhook-token')).toBe(false)
    } finally {
      env.ASAAS_WEBHOOK_TOKEN = previousToken
    }
  })
})
