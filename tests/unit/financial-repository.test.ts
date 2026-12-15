import { Prisma, type FinancialTransaction, type PrismaClient } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FinancialRepository } from '@/modules/financial/repositories/financial.repository'
import type { FinancialTransactionFilters } from '@/modules/financial/financial.schema'

const companyId = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const transactionId = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'
const reservationId = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'

const record: FinancialTransaction = {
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
}

interface DelegateDouble {
  create: ReturnType<typeof vi.fn>
  findFirst: ReturnType<typeof vi.fn>
  findMany: ReturnType<typeof vi.fn>
  count: ReturnType<typeof vi.fn>
  updateMany: ReturnType<typeof vi.fn>
}

function makeClient(): { client: PrismaClient; delegate: DelegateDouble } {
  const delegate = {
    create: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    updateMany: vi.fn(),
  }
  const client = { financialTransaction: delegate } as unknown as PrismaClient
  return { client, delegate }
}

describe('FinancialRepository', () => {
  let client: ReturnType<typeof makeClient>['client']
  let delegate: ReturnType<typeof makeClient>['delegate']
  let repository: FinancialRepository

  beforeEach(() => {
    const made = makeClient()
    client = made.client
    delegate = made.delegate
    repository = new FinancialRepository(client)
  })

  it('busca por id sempre com o tenant informado', async () => {
    delegate.findFirst.mockResolvedValue(null)

    await expect(repository.findById(transactionId, 'outra-empresa')).resolves.toBeNull()
    expect(delegate.findFirst).toHaveBeenCalledWith({
      where: { id: transactionId, company_id: 'outra-empresa' },
    })
  })

  it('resolve pagamento externo por asaas_id sem aceitar tenant externo', async () => {
    delegate.findFirst.mockResolvedValue(record)

    await expect(repository.findByAsaasId('pay_123')).resolves.toEqual(record)
    expect(delegate.findFirst).toHaveBeenCalledWith({ where: { asaas_id: 'pay_123' } })
  })

  it('procura somente cobranças ativas ao verificar duplicidade', async () => {
    delegate.findFirst.mockResolvedValue(null)

    await repository.findActiveCharge(reservationId, companyId)

    expect(delegate.findFirst).toHaveBeenCalledWith({
      where: {
        company_id: companyId,
        reservation_id: reservationId,
        type: 'charge',
        status: { in: ['pending', 'processing', 'paid'] },
      },
    })
  })

  it('atualiza status por compare-and-set e devolve null ao perder a corrida', async () => {
    delegate.updateMany.mockResolvedValue({ count: 0 })

    await expect(
      repository.updateStatus(transactionId, companyId, 'pending', 'paid', null),
    ).resolves.toBeNull()
    expect(delegate.updateMany).toHaveBeenCalledWith({
      where: { id: transactionId, company_id: companyId, status: 'pending' },
      data: { status: 'paid', paid_at: null },
    })
    expect(delegate.findFirst).not.toHaveBeenCalled()
  })

  it('devolve a transação atualizada quando o compare-and-set é aplicado', async () => {
    delegate.updateMany.mockResolvedValue({ count: 1 })
    delegate.findFirst.mockResolvedValue({ ...record, status: 'paid' })

    const result = await repository.updateStatus(
      transactionId,
      companyId,
      'pending',
      'paid',
      new Date('2026-12-10T13:00:00.000Z'),
    )

    expect(result?.status).toBe('paid')
    expect(delegate.findFirst).toHaveBeenCalledWith({
      where: { id: transactionId, company_id: companyId },
    })
  })

  it('mapeia filtros conhecidos e impede sobrescrita do tenant', async () => {
    delegate.findMany.mockResolvedValue([record])
    delegate.count.mockResolvedValue(1)
    const filters = {
      status: 'pending',
      type: 'charge',
      reservationId,
      companyId: 'empresa-invasora',
      company_id: 'empresa-invasora',
    } as FinancialTransactionFilters

    await repository.list(companyId, filters, 20, 20)

    const expectedWhere = {
      status: 'pending',
      type: 'charge',
      reservation_id: reservationId,
      company_id: companyId,
    }
    expect(delegate.findMany).toHaveBeenCalledWith({
      where: expectedWhere,
      skip: 20,
      take: 20,
      orderBy: { due_date: 'asc' },
    })
    expect(delegate.count).toHaveBeenCalledWith({ where: expectedWhere })
  })

  it('usa a transação recebida na criação em vez do client externo', async () => {
    const transactionClient = makeClient()
    transactionClient.delegate.create.mockResolvedValue(record)
    const data: Prisma.FinancialTransactionUncheckedCreateInput = {
      company_id: companyId,
      reservation_id: reservationId,
      type: 'charge',
      amount: new Prisma.Decimal('250.00'),
      due_date: new Date('2026-12-20T00:00:00.000Z'),
      description: 'Cobrança da reserva',
      metadata: {},
    }

    await repository.create(data, transactionClient.client as Prisma.TransactionClient)

    expect(transactionClient.delegate.create).toHaveBeenCalledWith({ data })
    expect(delegate.create).not.toHaveBeenCalled()
  })
})
