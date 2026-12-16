// =============================================================================
// availability.test.ts — Visao de disponibilidade (somente leitura)
// =============================================================================
//
// A disponibilidade agrega reservas vigentes e bloqueios abertos da EMPRESA.
// Poltrona de outra empresa precisa ser rejeitada antes da consulta.
// =============================================================================

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Prisma } from '@prisma/client'
import { NotFoundError } from '@/shared/errors'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const CHAIR_ID = '22222222-2222-4222-8222-222222222222'

vi.mock('@/config/database', () => ({
  prisma: {},
}))

import { AvailabilityRepository } from '@/modules/availability/repositories/availability.repository'
import { AvailabilityService } from '@/modules/availability/services/availability.service'
import { AvailabilityQuerySchema } from '@/modules/availability/availability.schema'

const query = { start: '2026-12-15', end: '2026-12-16' }

describe('AvailabilityQuerySchema', () => {
  it('exige o periodo e aceita a poltrona opcional', () => {
    const parsed = AvailabilityQuerySchema.parse({ ...query, chairId: CHAIR_ID })
    expect(parsed.start).toBe('2026-12-15')
    expect(parsed.chairId).toBe(CHAIR_ID)
  })

  it('rejeita periodo invertido', () => {
    expect(() =>
      AvailabilityQuerySchema.parse({ start: '2026-12-16', end: '2026-12-15' }),
    ).toThrow()
  })

  it('rejeita data invalida', () => {
    expect(() => AvailabilityQuerySchema.parse({ start: 'nao-e-data', end: '2026-12-16' })).toThrow()
  })
})

describe('AvailabilityRepository', () => {
  interface AvailabilityDelegate {
    chair: { findFirst: ReturnType<typeof vi.fn> }
    reservation: { findMany: ReturnType<typeof vi.fn> }
    chairBlock: { findMany: ReturnType<typeof vi.fn> }
  }

  function makeDb(): { db: never; delegate: AvailabilityDelegate } {
    const delegate: AvailabilityDelegate = {
      chair: { findFirst: vi.fn() },
      reservation: { findMany: vi.fn() },
      chairBlock: { findMany: vi.fn() },
    }
    return { db: delegate as never, delegate }
  }

  it('filtra reservas e bloqueios pelo tenant da empresa', async () => {
    const { db, delegate } = makeDb()
    delegate.reservation.findMany.mockResolvedValue([])
    delegate.chairBlock.findMany.mockResolvedValue([])
    const repository = new AvailabilityRepository(db)

    const start = new Date('2026-12-15T00:00:00.000Z')
    const end = new Date('2026-12-16T00:00:00.000Z')
    await repository.findReservations(COMPANY_ID, CHAIR_ID, start, end)
    await repository.findBlocks(COMPANY_ID, CHAIR_ID, start, end)

    const reservationArgs = delegate.reservation.findMany.mock.calls[0][0] as Prisma.ReservationFindManyArgs
    const blockArgs = delegate.chairBlock.findMany.mock.calls[0][0] as Prisma.ChairBlockFindManyArgs

    expect(reservationArgs.where?.company_id).toBe(COMPANY_ID)
    expect(blockArgs.where?.company_id).toBe(COMPANY_ID)
    expect(blockArgs.where?.resolved_at).toBeNull()
  })
})

describe('AvailabilityService', () => {
  const repository = {
    findChair: vi.fn(),
    findReservations: vi.fn(),
    findBlocks: vi.fn(),
  }
  let service: AvailabilityService

  beforeEach(() => {
    vi.clearAllMocks()
    service = new AvailabilityService(repository as unknown as AvailabilityRepository)
    repository.findChair.mockResolvedValue({ id: CHAIR_ID })
    repository.findReservations.mockResolvedValue([])
    repository.findBlocks.mockResolvedValue([])
  })

  it('rejeita poltrona de outra empresa antes de consultar o calendario', async () => {
    repository.findChair.mockResolvedValue(null)

    await expect(
      service.getCalendar(COMPANY_ID, { ...query, chairId: CHAIR_ID }),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(repository.findReservations).not.toHaveBeenCalled()
    expect(repository.findBlocks).not.toHaveBeenCalled()
  })

  it('consulta reservas e bloqueios com o tenant e o periodo pedidos', async () => {
    await service.getCalendar(COMPANY_ID, { ...query, chairId: CHAIR_ID })

    expect(repository.findReservations).toHaveBeenCalledWith(
      COMPANY_ID,
      CHAIR_ID,
      new Date('2026-12-15T00:00:00.000Z'),
      new Date('2026-12-16T00:00:00.000Z'),
    )
    expect(repository.findBlocks).toHaveBeenCalledWith(
      COMPANY_ID,
      CHAIR_ID,
      expect.any(Date),
      expect.any(Date),
    )
  })
})
