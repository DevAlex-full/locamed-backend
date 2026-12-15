import { Prisma, type FinancialTransaction, type PrismaClient } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FinancialService } from '@/modules/financial/services/financial.service'
import type { IFinancialRepository } from '@/modules/financial/repositories/financial.repository'
import { ConflictError, NotFoundError, ValidationError } from '@/shared/errors'

const companyId = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const transactionId = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'
const reservationId = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'
const userId = 'user-1'

function makeRecord(overrides: Partial<FinancialTransaction> = {}): FinancialTransaction {
  return {
    id: transactionId,
    company_id: companyId,
    reservation_id: reservationId,
    type: 'charge',
    amount: new Prisma.Decimal('250.00'),
    status: 'pending',
    payment_method: null,
    asaas_id: null,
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

const validInput = {
  reservationId,
  type: 'charge' as const,
  amount: '250.00',
  dueDate: '2026-12-20',
  description: 'Cobrança da reserva',
  metadata: {},
}

describe('FinancialService', () => {
  let repository: ReturnType<typeof makeRepository>
  let reservationFindFirst: ReturnType<typeof vi.fn>
  let reservationUpdateMany: ReturnType<typeof vi.fn>
  let db: PrismaClient
  let auditLog: ReturnType<typeof vi.fn>
  let service: FinancialService

  beforeEach(() => {
    repository = makeRepository()
    reservationFindFirst = vi.fn()
    reservationUpdateMany = vi.fn().mockResolvedValue({ count: 1 })
    db = {
      reservation: { findFirst: reservationFindFirst, updateMany: reservationUpdateMany },
      $transaction: vi.fn((callback: (tx: PrismaClient) => unknown) => Promise.resolve(callback(db))),
    } as unknown as PrismaClient
    auditLog = vi.fn().mockResolvedValue(undefined)
    service = new FinancialService(repository, { log: auditLog }, db)
  })

  it('rejeita reserva de outra empresa sem criar lançamento', async () => {
    reservationFindFirst.mockResolvedValue(null)

    await expect(
      service.createTransaction(userId, 'outra-empresa', validInput),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(repository.create).not.toHaveBeenCalled()
    expect(reservationFindFirst).toHaveBeenCalledWith({
      where: { id: reservationId, company_id: 'outra-empresa' },
      select: { id: true },
    })
  })

  it('cria cobrança com Decimal e devolve amount como string', async () => {
    reservationFindFirst.mockResolvedValue({ id: reservationId })
    repository.create.mockResolvedValue(makeRecord())

    const result = await service.createTransaction(userId, companyId, validInput)

    expect(result.amount).toBe('250.00')
    const createData = repository.create.mock.calls[0]?.[0] as
      | Prisma.FinancialTransactionUncheckedCreateInput
      | undefined
    expect(createData?.company_id).toBe(companyId)
    expect(createData?.amount).toBeInstanceOf(Prisma.Decimal)
    expect(createData?.amount.toString()).toBe('250')
    expect(createData?.status).toBe('pending')
  })

  it('rejeita segunda cobrança ativa para a mesma reserva', async () => {
    reservationFindFirst.mockResolvedValue({ id: reservationId })
    repository.findActiveCharge.mockResolvedValue(makeRecord())

    await expect(
      service.createTransaction(userId, companyId, validInput),
    ).rejects.toBeInstanceOf(ConflictError)
    expect(repository.create).not.toHaveBeenCalled()
  })

  it('permite nova cobrança quando não há cobrança ativa', async () => {
    reservationFindFirst.mockResolvedValue({ id: reservationId })
    repository.create.mockResolvedValue(makeRecord())

    await expect(
      service.createTransaction(userId, companyId, validInput),
    ).resolves.toMatchObject({ status: 'pending', amount: '250.00' })
    expect(repository.findActiveCharge).toHaveBeenCalledWith(reservationId, companyId, undefined)
  })

  it('marca como paga definindo paid_at no servidor e reconciliando a reserva', async () => {
    repository.findById.mockResolvedValue(makeRecord())
    repository.updateStatus.mockImplementation(
      (_id: string, _companyId: string, _from: string, _to: string, paidAt: Date | null) =>
        Promise.resolve(makeRecord({ status: 'paid', paid_at: paidAt })),
    )
    reservationFindFirst.mockResolvedValue({
      id: reservationId,
      status: 'pending',
      payment_status: 'pending',
    })

    const result = await service.updateTransactionStatus(userId, companyId, transactionId, 'paid')

    expect(result.status).toBe('paid')
    expect(result.paid_at).not.toBeNull()
    expect(repository.updateStatus).toHaveBeenCalledWith(
      transactionId,
      companyId,
      'pending',
      'paid',
      expect.any(Date),
      expect.anything(),
    )
    expect(reservationUpdateMany).toHaveBeenCalledWith({
      where: { id: reservationId, company_id: companyId, status: 'pending' },
      data: { payment_status: 'paid', status: 'confirmed' },
    })
  })

  it('nao marca como paga quando a reserva esta cancelada', async () => {
    repository.findById.mockResolvedValue(makeRecord())
    repository.updateStatus.mockResolvedValue(
      makeRecord({ status: 'paid', paid_at: new Date('2026-12-10T13:00:00.000Z') }),
    )
    reservationFindFirst.mockResolvedValue({
      id: reservationId,
      status: 'cancelled',
      payment_status: 'pending',
    })

    await expect(
      service.updateTransactionStatus(userId, companyId, transactionId, 'paid'),
    ).rejects.toBeInstanceOf(ConflictError)
    expect(reservationUpdateMany).not.toHaveBeenCalled()
  })

  it('rejeita transição inválida sem escrever', async () => {
    repository.findById.mockResolvedValue(makeRecord({ status: 'cancelled' }))

    await expect(
      service.updateTransactionStatus(userId, companyId, transactionId, 'paid'),
    ).rejects.toBeInstanceOf(ValidationError)
    expect(repository.updateStatus).not.toHaveBeenCalled()
  })

  it('devolve NotFound ao atualizar transação de outra empresa', async () => {
    repository.findById.mockResolvedValue(null)

    await expect(
      service.updateTransactionStatus(userId, 'outra-empresa', transactionId, 'paid'),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(repository.updateStatus).not.toHaveBeenCalled()
  })

  it('lista com tenant, paginação e DTO', async () => {
    repository.list.mockResolvedValue({ data: [makeRecord()], total: 41 })

    const result = await service.listTransactions(companyId, { status: 'pending' }, 2, 20)

    expect(repository.list).toHaveBeenCalledWith(companyId, { status: 'pending' }, 20, 20)
    expect(result).toMatchObject({ total: 41, page: 2, limit: 20, totalPages: 3 })
    expect(result.data[0]?.amount).toBe('250.00')
  })
})
