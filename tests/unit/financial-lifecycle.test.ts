// =============================================================================
// financial-lifecycle.test.ts — AUD-FIN-02/03/04/05
// =============================================================================
//
// Cobre o restante do ciclo de vida da cobranca:
// - estorno manual: provedor ANTES do CAS local, reserva reconciliada e
//   idempotencia (nunca estornar duas vezes no Asaas);
// - eventos do webhook: PAYMENT_REFUNDED nao dispara novo estorno no provedor,
//   PAYMENT_OVERDUE nao torna a transacao terminal (pagamento tardio continua
//   possivel) e PAYMENT_DELETED cancela apenas cobrancas nao pagas;
// - cancelamento da reserva: cobrancas pendentes sao canceladas no provedor e
//   falhas ficam sinalizadas para reconciliacao, sem derrubar o cancelamento.
// Nenhuma chamada real ao Asaas: gateway e banco sao dubles.
// =============================================================================

import { Prisma, type FinancialTransaction, type PrismaClient } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FinancialService } from '@/modules/financial/services/financial.service'
import type { IFinancialRepository } from '@/modules/financial/repositories/financial.repository'
import { ConflictError, NotFoundError } from '@/shared/errors'

const companyId = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const transactionId = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'
const reservationId = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'
const userId = 'user-1'
const paidAt = new Date('2026-12-10T13:00:00.000Z')

function makeRecord(overrides: Partial<FinancialTransaction> = {}): FinancialTransaction {
  return {
    id: transactionId,
    company_id: companyId,
    reservation_id: reservationId,
    type: 'charge',
    amount: new Prisma.Decimal('250.00'),
    status: 'paid',
    payment_method: null,
    asaas_id: 'pay_123',
    asaas_link: null,
    charge_attempt_id: null,
    due_date: new Date('2026-12-20T00:00:00.000Z'),
    paid_at: paidAt,
    description: 'Cobranca da reserva',
    metadata: {},
    created_at: new Date('2026-12-10T12:00:00.000Z'),
    updated_at: new Date('2026-12-10T13:00:00.000Z'),
    ...overrides,
  }
}

type RepositoryDouble = Record<keyof IFinancialRepository, ReturnType<typeof vi.fn>>

function makeRepository(): RepositoryDouble {
  return {
    create: vi.fn(),
    findById: vi.fn(),
    findByAsaasId: vi.fn(),
    findActiveCharge: vi.fn().mockResolvedValue(null),
    updateStatus: vi.fn(),
    list: vi.fn(),
    listChargesByStatus: vi.fn().mockResolvedValue([]),
    updateMetadata: vi.fn().mockResolvedValue(undefined),
  }
}

describe('FinancialService — ciclo de vida da cobranca', () => {
  let repository: RepositoryDouble
  let reservationFindFirst: ReturnType<typeof vi.fn>
  let reservationUpdateMany: ReturnType<typeof vi.fn>
  let db: PrismaClient
  let auditLog: ReturnType<typeof vi.fn>
  let refundPayment: ReturnType<typeof vi.fn>
  let cancelPayment: ReturnType<typeof vi.fn>
  let service: FinancialService

  beforeEach(() => {
    repository = makeRepository()
    reservationFindFirst = vi.fn().mockResolvedValue({
      id: reservationId,
      status: 'confirmed',
      payment_status: 'paid',
    })
    reservationUpdateMany = vi.fn().mockResolvedValue({ count: 1 })
    db = {
      reservation: { findFirst: reservationFindFirst, updateMany: reservationUpdateMany },
      $transaction: vi.fn((callback: (tx: PrismaClient) => unknown) => Promise.resolve(callback(db))),
    } as unknown as PrismaClient
    auditLog = vi.fn().mockResolvedValue(undefined)
    refundPayment = vi.fn().mockResolvedValue({ id: 'pay_123' })
    cancelPayment = vi.fn().mockResolvedValue(undefined)
    service = new FinancialService(repository, { log: auditLog }, db, {
      refundPayment,
      cancelPayment,
    })
  })

  describe('estorno manual', () => {
    it('estorna no provedor antes do CAS local e reconcilia a reserva', async () => {
      repository.findById.mockResolvedValue(makeRecord())
      repository.updateStatus.mockResolvedValue(
        makeRecord({ status: 'refunded', paid_at: paidAt }),
      )

      const result = await service.updateTransactionStatus(userId, companyId, transactionId, 'refunded')

      expect(refundPayment).toHaveBeenCalledWith('pay_123', 250)
      expect(result.status).toBe('refunded')
      expect(result.paid_at).toBe(paidAt.toISOString())
      expect(reservationUpdateMany).toHaveBeenCalledWith({
        where: { id: reservationId, company_id: companyId, payment_status: 'paid' },
        data: { payment_status: 'refunded' },
      })
      expect(refundPayment.mock.invocationCallOrder[0]).toBeLessThan(
        repository.updateStatus.mock.invocationCallOrder[0],
      )
    })

    it('nao estorna no provedor novamente quando a transacao ja esta reembolsada', async () => {
      repository.findById.mockResolvedValue(makeRecord({ status: 'refunded' }))
      reservationFindFirst.mockResolvedValue({
        id: reservationId,
        status: 'confirmed',
        payment_status: 'refunded',
      })

      const result = await service.updateTransactionStatus(userId, companyId, transactionId, 'refunded')

      expect(result.status).toBe('refunded')
      expect(refundPayment).not.toHaveBeenCalled()
      expect(repository.updateStatus).not.toHaveBeenCalled()
    })

    it('nao altera o status local quando o provedor falha no estorno', async () => {
      repository.findById.mockResolvedValue(makeRecord())
      refundPayment.mockRejectedValue(new Error('asaas indisponivel'))

      await expect(
        service.updateTransactionStatus(userId, companyId, transactionId, 'refunded'),
      ).rejects.toThrow('asaas indisponivel')

      expect(repository.updateStatus).not.toHaveBeenCalled()
      expect(reservationUpdateMany).not.toHaveBeenCalled()
    })

    it('estorna cobranca manual sem asaas_id sem chamar o provedor', async () => {
      repository.findById.mockResolvedValue(makeRecord({ asaas_id: null }))
      repository.updateStatus.mockResolvedValue(makeRecord({ status: 'refunded' }))

      const result = await service.updateTransactionStatus(userId, companyId, transactionId, 'refunded')

      expect(result.status).toBe('refunded')
      expect(refundPayment).not.toHaveBeenCalled()
    })
  })

  describe('cancelamento manual de cobranca emitida', () => {
    it('cancela no provedor antes do CAS local', async () => {
      repository.findById.mockResolvedValue(makeRecord({ status: 'pending', paid_at: null }))
      repository.updateStatus.mockResolvedValue(
        makeRecord({ status: 'cancelled', paid_at: null }),
      )

      const result = await service.updateTransactionStatus(
        userId,
        companyId,
        transactionId,
        'cancelled',
      )

      expect(result.status).toBe('cancelled')
      expect(cancelPayment).toHaveBeenCalledWith('pay_123')
      expect(cancelPayment.mock.invocationCallOrder[0]).toBeLessThan(
        repository.updateStatus.mock.invocationCallOrder[0],
      )
    })

    it('nao altera o status local quando o provedor falha no cancelamento', async () => {
      repository.findById.mockResolvedValue(makeRecord({ status: 'pending', paid_at: null }))
      cancelPayment.mockRejectedValue(new Error('asaas indisponivel'))

      await expect(
        service.updateTransactionStatus(userId, companyId, transactionId, 'cancelled'),
      ).rejects.toThrow('asaas indisponivel')

      expect(repository.updateStatus).not.toHaveBeenCalled()
    })

    it('nao chama o provedor para cobranca manual sem asaas_id', async () => {
      repository.findById.mockResolvedValue(
        makeRecord({ status: 'pending', asaas_id: null, paid_at: null }),
      )
      repository.updateStatus.mockResolvedValue(
        makeRecord({ status: 'cancelled', asaas_id: null, paid_at: null }),
      )

      await service.updateTransactionStatus(userId, companyId, transactionId, 'cancelled')

      expect(cancelPayment).not.toHaveBeenCalled()
    })
  })

  describe('confirmRefund (webhook PAYMENT_REFUNDED)', () => {
    it('confirma o estorno sem disparar novo estorno no provedor', async () => {
      repository.findByAsaasId.mockResolvedValue(makeRecord())
      repository.updateStatus.mockResolvedValue(makeRecord({ status: 'refunded' }))

      const result = await service.confirmRefund('pay_123', null)

      expect(result.status).toBe('refunded')
      expect(refundPayment).not.toHaveBeenCalled()
      expect(repository.updateStatus).toHaveBeenCalledWith(
        transactionId,
        companyId,
        'paid',
        'refunded',
        paidAt,
        expect.anything(),
      )
      expect(reservationUpdateMany).toHaveBeenCalledWith({
        where: { id: reservationId, company_id: companyId, payment_status: 'paid' },
        data: { payment_status: 'refunded' },
      })
    })

    it('e idempotente para estorno ja confirmado', async () => {
      repository.findByAsaasId.mockResolvedValue(makeRecord({ status: 'refunded' }))
      reservationFindFirst.mockResolvedValue({
        id: reservationId,
        status: 'confirmed',
        payment_status: 'refunded',
      })

      const result = await service.confirmRefund('pay_123', null)

      expect(result.status).toBe('refunded')
      expect(repository.updateStatus).not.toHaveBeenCalled()
      expect(reservationUpdateMany).not.toHaveBeenCalled()
    })

    it('rejeita estorno de cobranca que nao foi paga', async () => {
      repository.findByAsaasId.mockResolvedValue(
        makeRecord({ status: 'pending', paid_at: null }),
      )

      await expect(service.confirmRefund('pay_123', null)).rejects.toBeInstanceOf(ConflictError)
      expect(repository.updateStatus).not.toHaveBeenCalled()
    })

    it('lanca NotFound para cobranca desconhecida', async () => {
      repository.findByAsaasId.mockResolvedValue(null)

      await expect(service.confirmRefund('pay_inexistente', null)).rejects.toBeInstanceOf(
        NotFoundError,
      )
    })
  })

  describe('markOverdue (webhook PAYMENT_OVERDUE)', () => {
    it('marca a reserva como vencida sem tornar a transacao terminal', async () => {
      repository.findByAsaasId.mockResolvedValue(
        makeRecord({ status: 'pending', paid_at: null }),
      )
      reservationFindFirst.mockResolvedValue({
        id: reservationId,
        status: 'confirmed',
        payment_status: 'pending',
      })

      const result = await service.markOverdue('pay_123', null)

      expect(result.status).toBe('pending')
      expect(repository.updateStatus).not.toHaveBeenCalled()
      expect(reservationUpdateMany).toHaveBeenCalledWith({
        where: { id: reservationId, company_id: companyId, payment_status: 'pending' },
        data: { payment_status: 'overdue' },
      })
      expect(repository.updateMetadata).toHaveBeenCalledWith(
        transactionId,
        companyId,
        expect.objectContaining({ payment_overdue: true }),
        expect.anything(),
      )
    })

    it('nao altera reserva nem transacao quando a cobranca ja foi paga', async () => {
      repository.findByAsaasId.mockResolvedValue(makeRecord())

      const result = await service.markOverdue('pay_123', null)

      expect(result.status).toBe('paid')
      expect(reservationUpdateMany).not.toHaveBeenCalled()
      expect(repository.updateMetadata).not.toHaveBeenCalled()
    })
  })

  describe('confirmChargeDeletion (webhook PAYMENT_DELETED)', () => {
    it('cancela cobranca pendente excluida no provedor', async () => {
      repository.findByAsaasId.mockResolvedValue(
        makeRecord({ status: 'pending', paid_at: null }),
      )
      repository.updateStatus.mockResolvedValue(
        makeRecord({ status: 'cancelled', paid_at: null }),
      )

      const result = await service.confirmChargeDeletion('pay_123', null)

      expect(result.status).toBe('cancelled')
      expect(cancelPayment).not.toHaveBeenCalled()
      expect(repository.updateStatus).toHaveBeenCalledWith(
        transactionId,
        companyId,
        'pending',
        'cancelled',
        null,
        expect.anything(),
      )
    })

    it('nao cancela uma cobranca ja paga', async () => {
      repository.findByAsaasId.mockResolvedValue(makeRecord())

      await expect(service.confirmChargeDeletion('pay_123', null)).rejects.toBeInstanceOf(
        ConflictError,
      )
      expect(repository.updateStatus).not.toHaveBeenCalled()
    })

    it('e idempotente para cobranca ja cancelada', async () => {
      repository.findByAsaasId.mockResolvedValue(
        makeRecord({ status: 'cancelled', paid_at: null }),
      )

      const result = await service.confirmChargeDeletion('pay_123', null)

      expect(result.status).toBe('cancelled')
      expect(repository.updateStatus).not.toHaveBeenCalled()
    })
  })

  describe('cancelChargesForReservation', () => {
    it('cancela no provedor e localmente as cobrancas pendentes da reserva', async () => {
      repository.listChargesByStatus.mockResolvedValue([
        makeRecord({ id: 'charge-1', status: 'pending', asaas_id: 'pay_1', paid_at: null }),
        makeRecord({ id: 'charge-2', status: 'processing', asaas_id: null, paid_at: null }),
      ])
      repository.updateStatus.mockResolvedValue(
        makeRecord({ status: 'cancelled', paid_at: null }),
      )

      await service.cancelChargesForReservation(userId, companyId, reservationId)

      expect(repository.listChargesByStatus).toHaveBeenCalledWith(reservationId, companyId, [
        'pending',
        'processing',
      ])
      expect(cancelPayment).toHaveBeenCalledTimes(1)
      expect(cancelPayment).toHaveBeenCalledWith('pay_1')
      expect(repository.updateStatus.mock.calls.map((call: unknown[]) => call[3])).toEqual([
        'cancelled',
        'cancelled',
      ])
    })

    it('sinaliza reconciliacao quando o provedor falha sem derrubar o cancelamento', async () => {
      repository.listChargesByStatus.mockResolvedValue([
        makeRecord({ id: 'charge-1', status: 'pending', asaas_id: 'pay_1', paid_at: null }),
      ])
      cancelPayment.mockRejectedValue(new Error('asaas indisponivel'))

      await expect(
        service.cancelChargesForReservation(userId, companyId, reservationId),
      ).resolves.toBeUndefined()

      expect(repository.updateStatus).not.toHaveBeenCalled()
      expect(repository.updateMetadata).toHaveBeenCalledWith(
        'charge-1',
        companyId,
        expect.objectContaining({ requires_reconciliation: true }),
      )
    })
  })
})
