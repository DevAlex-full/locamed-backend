// =============================================================================
// reservations-blocks.test.ts — Bloqueio de poltrona na criacao da reserva
// =============================================================================
//
// A checagem de sobreposicao de bloqueios precisa filtrar pela empresa:
// ChairBlockRepository.hasOverlap(companyId, chairId, startDate, endDate, tx).
// Sem o tenant, bloqueios de outra empresa interferem na reserva.
// =============================================================================

import { Prisma } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ConflictError } from '@/shared/errors'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const RESERVATION_ID = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'
const CLIENT_ID = '11111111-1111-4111-8111-111111111111'
const CHAIR_ID = '22222222-2222-4222-8222-222222222222'

const mocks = vi.hoisted(() => ({
  createTransaction: vi.fn(),
  reservationCreate: vi.fn(),
  hasOverlap: vi.fn(),
  hasBlock: vi.fn(),
  clientFindFirst: vi.fn(),
  chairFindFirst: vi.fn(),
  chairUpdate: vi.fn(),
  executeRaw: vi.fn(),
  auditLog: vi.fn(),
}))

const tx = {
  $executeRaw: mocks.executeRaw,
  chair: { update: mocks.chairUpdate },
}

vi.mock('@/config/database', () => ({
  prisma: {
    client: { findFirst: mocks.clientFindFirst },
    chair: { findFirst: mocks.chairFindFirst },
    $transaction: async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx),
  },
}))

vi.mock('@/modules/reservations/reservations.repository', () => ({
  ReservationRepository: vi.fn().mockImplementation(() => ({
    hasOverlap: mocks.hasOverlap,
    create: mocks.reservationCreate,
  })),
}))

vi.mock('@/modules/chair_blocks/chair_blocks.repository', () => ({
  ChairBlockRepository: vi.fn().mockImplementation(() => ({
    hasOverlap: mocks.hasBlock,
  })),
}))

vi.mock('@/modules/financial/services/financial.service', () => ({
  FinancialService: vi.fn().mockImplementation(() => ({
    createTransaction: mocks.createTransaction,
  })),
}))

vi.mock('@/modules/audit/audit.service', () => ({
  auditService: { log: mocks.auditLog },
  AuditAction: { CREATE: 'CREATE', UPDATE: 'UPDATE', DELETE: 'DELETE' },
}))

import { reservationsService } from '@/modules/reservations/reservations.service'

const reservationRecord = {
  id: RESERVATION_ID,
  company_id: COMPANY_ID,
  client_id: CLIENT_ID,
  chair_id: CHAIR_ID,
  partner_id: null,
  start_date: new Date('2026-12-15T00:00:00.000Z'),
  end_date: new Date('2026-12-16T00:00:00.000Z'),
  status: 'pending' as const,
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

const body = {
  clientId: CLIENT_ID,
  chairId: CHAIR_ID,
  startDate: '2026-12-15',
  endDate: '2026-12-16',
  dailyRate: 100,
  discount: 0,
}

const actor = {
  id: 'user-1',
  companyId: COMPANY_ID,
  role: 'admin' as const,
  email: 'test@example.com',
}

describe('checagem de bloqueios na criacao da reserva', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.clientFindFirst.mockResolvedValue({ id: CLIENT_ID, company_id: COMPANY_ID })
    mocks.chairFindFirst.mockResolvedValue({ id: CHAIR_ID, code: 'P-01', status: 'available' })
    mocks.hasOverlap.mockResolvedValue(false)
    mocks.hasBlock.mockResolvedValue(false)
    mocks.reservationCreate.mockResolvedValue(reservationRecord)
    mocks.createTransaction.mockResolvedValue({})
    mocks.auditLog.mockResolvedValue(undefined)
  })

  it('consulta bloqueios com o tenant da empresa autenticada', async () => {
    await reservationsService.create(COMPANY_ID, body, actor, {})

    expect(mocks.hasBlock).toHaveBeenCalledTimes(1)
    const [companyId, chairId, startDate, endDate, transaction] = mocks.hasBlock.mock.calls[0] as [
      string,
      string,
      Date,
      Date,
      unknown,
    ]

    expect(companyId).toBe(COMPANY_ID)
    expect(chairId).toBe(CHAIR_ID)
    expect(startDate).toBeInstanceOf(Date)
    expect(endDate).toBeInstanceOf(Date)
    expect(transaction).toBe(tx)
  })

  it('nao cria a reserva nem a cobranca quando ha bloqueio no periodo', async () => {
    mocks.hasBlock.mockResolvedValue(true)

    await expect(reservationsService.create(COMPANY_ID, body, actor, {})).rejects.toBeInstanceOf(
      ConflictError,
    )
    expect(mocks.reservationCreate).not.toHaveBeenCalled()
    expect(mocks.createTransaction).not.toHaveBeenCalled()
    expect(mocks.chairUpdate).not.toHaveBeenCalled()
  })
})
