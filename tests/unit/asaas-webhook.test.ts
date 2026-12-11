import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AsaasWebhookService } from '@/modules/financial/asaas/services/asaas.webhook.service'
import type { FinancialService } from '@/modules/financial/services/financial.service'
import type { FinancialTransactionDto } from '@/modules/financial/financial.schema'
import type { AsaasWebhookPayload } from '@/modules/financial/asaas/types/asaas.types'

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
  event: 'PAYMENT_RECEIVED',
  payment: {
    id: 'pay_123',
    value: 250,
  },
}

describe('AsaasWebhookService', () => {
  let confirmPayment: ReturnType<typeof vi.fn>
  let auditLog: ReturnType<typeof vi.fn>
  let service: AsaasWebhookService

  beforeEach(() => {
    confirmPayment = vi.fn().mockResolvedValue(transaction)
    auditLog = vi.fn().mockResolvedValue(undefined)
    service = new AsaasWebhookService(
      { confirmPayment } as unknown as FinancialService,
      { log: auditLog },
    )
  })

  it('confirma pelo Asaas ID e audita com o tenant da transação', async () => {
    await service.process(payload, null)

    expect(confirmPayment).toHaveBeenCalledWith('pay_123', '250', null)
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId,
        userId: null,
        entityId: 'pay_123',
      }),
    )
  })

  it('ignora eventos sem confirmação de pagamento', async () => {
    await service.process({ ...payload, event: 'PAYMENT_UPDATED' }, null)

    expect(confirmPayment).not.toHaveBeenCalled()
    expect(auditLog).not.toHaveBeenCalled()
  })
})
