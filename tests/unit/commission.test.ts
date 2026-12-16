// =============================================================================
// commission.test.ts — Servico e repositorio de comissoes
// =============================================================================
//
// Regras: valor calculado no backend (Decimal), uma comissao por reserva,
// parceiro/reserva do mesmo tenant e pagamento sem dupla gravacao em corrida.
// =============================================================================

import { Prisma, type Commission, type PrismaClient } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  partnerFindFirst: vi.fn(),
  reservationFindFirst: vi.fn(),
}))

vi.mock('@/config/database', () => ({
  prisma: {
    partner: { findFirst: mocks.partnerFindFirst },
    reservation: { findFirst: mocks.reservationFindFirst },
  },
}))

import { CommissionRepository } from '@/modules/commissions/repositories/commission.repository'
import { CommissionService } from '@/modules/commissions/services/commission.service'
import { ConflictError, NotFoundError } from '@/shared/errors'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const COMMISSION_ID = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'
const PARTNER_ID = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'
const RESERVATION_ID = '11111111-1111-4111-8111-111111111111'

const record: Commission = {
  id: COMMISSION_ID,
  company_id: COMPANY_ID,
  partner_id: PARTNER_ID,
  reservation_id: RESERVATION_ID,
  amount: new Prisma.Decimal('25.00'),
  percentage: new Prisma.Decimal('10'),
  status: 'pending',
  paid_at: null,
  notes: null,
  created_at: new Date('2026-12-10T12:00:00.000Z'),
  updated_at: new Date('2026-12-10T12:00:00.000Z'),
}

describe('CommissionRepository', () => {
  it('serializa amount e percentage como strings de 2 casas', async () => {
    const delegate = { findFirst: vi.fn().mockResolvedValue(record) }
    const repository = new CommissionRepository({ commission: delegate } as unknown as PrismaClient)

    const dto = await repository.findById(COMMISSION_ID, COMPANY_ID)

    expect(dto?.amount).toBe('25.00')
    expect(dto?.percentage).toBe('10.00')
    expect(delegate.findFirst).toHaveBeenCalledWith({
      where: { id: COMMISSION_ID, company_id: COMPANY_ID },
    })
  })

  it('paga somente quando o status atual ainda e o esperado', async () => {
    const delegate = {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findFirst: vi.fn().mockResolvedValue(record),
    }
    const repository = new CommissionRepository({ commission: delegate } as unknown as PrismaClient)
    const paidAt = new Date('2026-12-11T10:00:00.000Z')

    await repository.markAsPaid(COMMISSION_ID, COMPANY_ID, paidAt, 'pending')

    expect(delegate.updateMany).toHaveBeenCalledWith({
      where: { id: COMMISSION_ID, company_id: COMPANY_ID, status: 'pending' },
      data: { status: 'paid', paid_at: paidAt },
    })
  })

  it('devolve null quando outro processo ja pagou a comissao', async () => {
    const delegate = {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      findFirst: vi.fn(),
    }
    const repository = new CommissionRepository({ commission: delegate } as unknown as PrismaClient)

    await expect(
      repository.markAsPaid(COMMISSION_ID, COMPANY_ID, new Date(), 'pending'),
    ).resolves.toBeNull()
    expect(delegate.findFirst).not.toHaveBeenCalled()
  })
})

describe('CommissionService', () => {
  const repository = {
    create: vi.fn(),
    findById: vi.fn(),
    findByReservation: vi.fn(),
    listByCompany: vi.fn(),
    markAsPaid: vi.fn(),
  }
  const audit = { log: vi.fn().mockResolvedValue(undefined) }
  let service: CommissionService

  const dto = { ...record, amount: '25.00', percentage: '10.00' }

  beforeEach(() => {
    vi.clearAllMocks()
    service = new CommissionService(repository as unknown as CommissionRepository, audit)
  })

  it('calcula o valor no backend a partir da reserva e do parceiro', async () => {
    mocks.partnerFindFirst.mockResolvedValue({
      id: PARTNER_ID,
      commission_rate: new Prisma.Decimal('10'),
    })
    mocks.reservationFindFirst.mockResolvedValue({
      id: RESERVATION_ID,
      final_amount: new Prisma.Decimal('250.00'),
    })
    repository.findByReservation.mockResolvedValue(null)
    repository.create.mockResolvedValue(dto)

    await service.calculateAndCreate('user-1', COMPANY_ID, {
      partnerId: PARTNER_ID,
      reservationId: RESERVATION_ID,
    })

    const call = repository.create.mock.calls[0] as [string, Prisma.CommissionUncheckedCreateInput]
    const amount = call[1].amount as Prisma.Decimal

    expect(call[0]).toBe(COMPANY_ID)
    expect(amount).toBeInstanceOf(Prisma.Decimal)
    expect(amount.toFixed(2)).toBe('25.00')
  })

  it('rejeita parceiro de outra empresa', async () => {
    mocks.partnerFindFirst.mockResolvedValue(null)
    mocks.reservationFindFirst.mockResolvedValue({ id: RESERVATION_ID })
    repository.findByReservation.mockResolvedValue(null)

    await expect(
      service.calculateAndCreate('user-1', COMPANY_ID, {
        partnerId: PARTNER_ID,
        reservationId: RESERVATION_ID,
      }),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(repository.create).not.toHaveBeenCalled()
  })

  it('rejeita segunda comissao para a mesma reserva', async () => {
    mocks.partnerFindFirst.mockResolvedValue({ id: PARTNER_ID, commission_rate: new Prisma.Decimal('10') })
    mocks.reservationFindFirst.mockResolvedValue({
      id: RESERVATION_ID,
      final_amount: new Prisma.Decimal('250.00'),
    })
    repository.findByReservation.mockResolvedValue(dto)

    await expect(
      service.calculateAndCreate('user-1', COMPANY_ID, {
        partnerId: PARTNER_ID,
        reservationId: RESERVATION_ID,
      }),
    ).rejects.toBeInstanceOf(ConflictError)
    expect(repository.create).not.toHaveBeenCalled()
  })

  it('nao paga comissao ja paga', async () => {
    repository.findById.mockResolvedValue({ ...dto, status: 'paid' })

    await expect(
      service.markAsPaid('user-1', COMPANY_ID, COMMISSION_ID, new Date()),
    ).rejects.toBeInstanceOf(ConflictError)
    expect(repository.markAsPaid).not.toHaveBeenCalled()
  })

  it('informa conflito quando a comissao e paga concorrentemente', async () => {
    repository.findById.mockResolvedValue(dto)
    repository.markAsPaid.mockResolvedValue(null)

    await expect(
      service.markAsPaid('user-1', COMPANY_ID, COMMISSION_ID, new Date()),
    ).rejects.toBeInstanceOf(ConflictError)
    expect(audit.log).not.toHaveBeenCalled()
  })

  it('paga e audita quando a escrita acontece', async () => {
    repository.findById.mockResolvedValue(dto)
    repository.markAsPaid.mockResolvedValue({ ...dto, status: 'paid' })

    await service.markAsPaid('user-1', COMPANY_ID, COMMISSION_ID, new Date())

    expect(repository.markAsPaid).toHaveBeenCalledWith(
      COMMISSION_ID,
      COMPANY_ID,
      expect.any(Date),
      'pending',
    )
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'PAYMENT', entityId: COMMISSION_ID }),
    )
  })
})
