import { Prisma, type FinancialTransaction, type PrismaClient } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FinancialService } from '@/modules/financial/services/financial.service'
import type { IFinancialRepository } from '@/modules/financial/repositories/financial.repository'
import { ConflictError, NotFoundError, ValidationError } from '@/shared/errors'

const companyId = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const transactionId = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'
const reservationId = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'

type RepositoryDouble = Record<keyof IFinancialRepository, ReturnType<typeof vi.fn>>

function makeRecord(overrides: Partial<FinancialTransaction> = {}): FinancialTransaction {
  return {
    id: transactionId,
    company_id: companyId,
    reservation_id: reservationId,
    type: 'charge',
    amount: new Prisma.Decimal('250.00'),
    status: 'pending',
    payment_method: null,
    asaas_id: 'pay_123',
    asaas_link: null,
    charge_attempt_id: null,
    due_date: new Date('2026-12-20T00:00:00.000Z'),
    paid_at: null,
    description: 'Cobrança da reserva',
    metadata: {},
    created_at: new Date('2026-12-10T12:00:00.000Z'),
    updated_at: new Date('2026-12-10T12:00:00.000Z'),
    ...overrides,
  }
}

describe('FinancialService.confirmPayment', () => {
  let repository: RepositoryDouble
  let reservationFindFirst: ReturnType<typeof vi.fn>
  let reservationUpdate: ReturnType<typeof vi.fn>
  let reservationUpdateMany: ReturnType<typeof vi.fn>
  let txClient: {
    reservation: { findFirst: unknown; update: unknown; updateMany: unknown }
  }
  let db: PrismaClient
  let service: FinancialService

  beforeEach(() => {
    repository = {
      create: vi.fn(),
      findById: vi.fn(),
      findByAsaasId: vi.fn(),
      findActiveCharge: vi.fn().mockResolvedValue(null),
      updateStatus: vi.fn(),
      list: vi.fn(),
      listChargesByStatus: vi.fn().mockResolvedValue([]),
      updateMetadata: vi.fn().mockResolvedValue(undefined),
    }
    reservationFindFirst = vi.fn().mockResolvedValue({
      id: reservationId,
      status: 'pending',
      payment_status: 'pending',
    })
    // Mantido no mock para o teste de corrida provar que a escrita antiga,
    // incondicional, não é mais usada.
    reservationUpdate = vi.fn().mockResolvedValue({})
    reservationUpdateMany = vi.fn().mockResolvedValue({ count: 1 })
    txClient = {
      reservation: {
        findFirst: reservationFindFirst,
        update: reservationUpdate,
        updateMany: reservationUpdateMany,
      },
    }
    db = {
      $transaction: vi.fn((callback: (tx: typeof txClient) => Promise<unknown>) =>
        Promise.resolve(callback(txClient)),
      ),
    } as unknown as PrismaClient
    service = new FinancialService(repository, { log: vi.fn() }, db)
  })

  it('resolve a transação pelo asaas_id e confirma reserva pendente', async () => {
    repository.findByAsaasId.mockResolvedValue(makeRecord())
    repository.updateStatus.mockResolvedValue(
      makeRecord({ status: 'paid', paid_at: new Date('2026-12-10T13:00:00.000Z') }),
    )

    const result = await service.confirmPayment('pay_123', '250.00', null)

    expect(repository.findByAsaasId).toHaveBeenCalledWith('pay_123')
    expect(repository.updateStatus).toHaveBeenCalledWith(
      transactionId,
      companyId,
      'pending',
      'paid',
      expect.any(Date),
      txClient,
    )
    expect(reservationUpdateMany).toHaveBeenCalledWith({
      where: { id: reservationId, company_id: companyId, status: 'pending' },
      data: { payment_status: 'paid', status: 'confirmed' },
    })
    expect(result.status).toBe('paid')
    expect(result.paid_at).not.toBeNull()
  })

  it('não confirma quando o valor diverge', async () => {
    repository.findByAsaasId.mockResolvedValue(makeRecord())

    await expect(service.confirmPayment('pay_123', '300.00', null)).rejects.toBeInstanceOf(
      ValidationError,
    )
    expect(repository.updateStatus).not.toHaveBeenCalled()
  })

  it('não confirma valor inválido', async () => {
    repository.findByAsaasId.mockResolvedValue(makeRecord())

    await expect(service.confirmPayment('pay_123', 'abc', null)).rejects.toBeInstanceOf(
      ValidationError,
    )
    expect(repository.updateStatus).not.toHaveBeenCalled()
  })

  it('lança NotFound quando o asaas_id não existe', async () => {
    repository.findByAsaasId.mockResolvedValue(null)

    await expect(service.confirmPayment('pay_inexistente', '250.00', null)).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })

  it('recusa confirmar reserva cancelada', async () => {
    repository.findByAsaasId.mockResolvedValue(makeRecord())
    reservationFindFirst.mockResolvedValue({
      id: reservationId,
      status: 'cancelled',
      payment_status: 'pending',
    })
    repository.updateStatus.mockResolvedValue(
      makeRecord({ status: 'paid', paid_at: new Date('2026-12-10T13:00:00.000Z') }),
    )

    await expect(service.confirmPayment('pay_123', '250.00', null)).rejects.toBeInstanceOf(
      ConflictError,
    )
    expect(reservationUpdateMany).not.toHaveBeenCalled()
  })

  it('é idempotente quando a transação e a reserva já estão reconciliadas', async () => {
    repository.findByAsaasId.mockResolvedValue(
      makeRecord({ status: 'paid', paid_at: new Date('2026-12-10T13:00:00.000Z') }),
    )
    reservationFindFirst.mockResolvedValue({
      id: reservationId,
      status: 'confirmed',
      payment_status: 'paid',
    })

    const result = await service.confirmPayment('pay_123', '250.00', null)

    expect(result.status).toBe('paid')
    expect(repository.updateStatus).not.toHaveBeenCalled()
    expect(reservationUpdateMany).not.toHaveBeenCalled()
  })

  it('reconcilia a reserva quando a transação já estava paga', async () => {
    repository.findByAsaasId.mockResolvedValue(
      makeRecord({ status: 'paid', paid_at: new Date('2026-12-10T13:00:00.000Z') }),
    )

    const result = await service.confirmPayment('pay_123', '250.00', null)

    expect(result.status).toBe('paid')
    expect(repository.updateStatus).not.toHaveBeenCalled()
    expect(reservationUpdateMany).toHaveBeenCalledWith({
      where: { id: reservationId, company_id: companyId, status: 'pending' },
      data: { payment_status: 'paid', status: 'confirmed' },
    })
  })

  it('aborta a confirmação quando a reserva muda antes da escrita', async () => {
    repository.findByAsaasId.mockResolvedValue(makeRecord())
    repository.updateStatus.mockResolvedValue(
      makeRecord({ status: 'paid', paid_at: new Date('2026-12-10T13:00:00.000Z') }),
    )
    reservationUpdateMany.mockResolvedValue({ count: 0 })

    await expect(service.confirmPayment('pay_123', '250.00', null)).rejects.toBeInstanceOf(
      ConflictError,
    )
    expect(reservationUpdate).not.toHaveBeenCalled()
  })
})
