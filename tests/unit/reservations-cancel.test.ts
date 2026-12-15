// =============================================================================
// reservations-cancel.test.ts — AUD-BE-04
// =============================================================================
//
// Cancelar/remover uma reserva precisa cancelar tambem as cobrancas abertas:
// sem isso o cliente continua recebendo cobranca de uma reserva cancelada.
// A chamada ao servico financeiro acontece DEPOIS do commit da reserva.
// =============================================================================

import { Prisma, type Reservation } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const RESERVATION_ID = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'
const CLIENT_ID = '11111111-1111-4111-8111-111111111111'
const CHAIR_ID = '22222222-2222-4222-8222-222222222222'

const mocks = vi.hoisted(() => ({
  cancelChargesForReservation: vi.fn(),
  reservationFindById: vi.fn(),
  reservationUpdateStatus: vi.fn(),
  reservationUpdate: vi.fn(),
  chairUpdate: vi.fn(),
  transaction: vi.fn(),
  auditLog: vi.fn(),
}))

vi.mock('@/config/database', () => ({
  prisma: {
    reservation: { update: mocks.reservationUpdate },
    chair: { update: mocks.chairUpdate },
    $transaction: mocks.transaction,
  },
}))

vi.mock('@/modules/reservations/reservations.repository', () => ({
  ReservationRepository: vi.fn().mockImplementation(() => ({
    findById: mocks.reservationFindById,
    updateStatus: mocks.reservationUpdateStatus,
  })),
}))

vi.mock('@/modules/financial/services/financial.service', () => ({
  FinancialService: vi.fn().mockImplementation(() => ({
    cancelChargesForReservation: mocks.cancelChargesForReservation,
  })),
}))

vi.mock('@/modules/audit/audit.service', () => ({
  auditService: { log: mocks.auditLog },
  AuditAction: { CREATE: 'CREATE', UPDATE: 'UPDATE', DELETE: 'DELETE' },
}))

import { reservationsService } from '@/modules/reservations/reservations.service'

function makeReservation(status: 'pending' | 'confirmed' | 'cancelled'): Reservation {
  return {
    id: RESERVATION_ID,
    company_id: COMPANY_ID,
    client_id: CLIENT_ID,
    chair_id: CHAIR_ID,
    partner_id: null,
    start_date: new Date('2026-12-15T00:00:00.000Z'),
    end_date: new Date('2026-12-16T00:00:00.000Z'),
    status,
    payment_status: 'pending' as const,
    daily_rate: new Prisma.Decimal('100'),
    total_days: 2,
    total_amount: new Prisma.Decimal('200'),
    discount: new Prisma.Decimal('0'),
    final_amount: new Prisma.Decimal('200'),
    payment_method: null,
    notes: null,
    asaas_charge_id: null,
    referral_code: null,
    deleted_at: null,
    created_at: new Date('2026-12-10T12:00:00.000Z'),
    updated_at: new Date('2026-12-10T12:00:00.000Z'),
  }
}

const actor = {
  id: 'user-1',
  companyId: COMPANY_ID,
  role: 'admin' as const,
  email: 'test@example.com',
}

describe('cancelamento de reserva e cobrancas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.reservationFindById
      .mockResolvedValueOnce(makeReservation('confirmed'))
      .mockResolvedValue(makeReservation('cancelled'))
    mocks.reservationUpdate.mockResolvedValue(makeReservation('cancelled'))
    mocks.chairUpdate.mockResolvedValue({ id: CHAIR_ID, status: 'available' })
    mocks.transaction.mockImplementation((input: unknown) =>
      Promise.resolve(
        Array.isArray(input) ? Promise.all(input) : (input as (tx: unknown) => unknown)({}),
      ),
    )
    mocks.cancelChargesForReservation.mockResolvedValue(undefined)
    mocks.auditLog.mockResolvedValue(undefined)
  })

  it('cancela as cobrancas da reserva depois do commit', async () => {
    await reservationsService.updateStatus(RESERVATION_ID, COMPANY_ID, { status: 'cancelled' }, actor, {})

    expect(mocks.cancelChargesForReservation).toHaveBeenCalledWith(
      actor.id,
      COMPANY_ID,
      RESERVATION_ID,
    )
    expect(mocks.cancelChargesForReservation.mock.invocationCallOrder[0]).toBeGreaterThan(
      mocks.transaction.mock.invocationCallOrder[0],
    )
    expect(mocks.auditLog).toHaveBeenCalled()
  })

  it('cancela as cobrancas tambem na remocao de reserva pendente', async () => {
    mocks.reservationFindById.mockReset()
    mocks.reservationFindById.mockResolvedValue(makeReservation('pending'))

    await reservationsService.remove(RESERVATION_ID, COMPANY_ID, actor, {})

    expect(mocks.cancelChargesForReservation).toHaveBeenCalledWith(
      actor.id,
      COMPANY_ID,
      RESERVATION_ID,
    )
  })
})
