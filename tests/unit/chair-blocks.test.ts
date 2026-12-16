// =============================================================================
// chair-blocks.test.ts — Bloqueios de poltrona
// =============================================================================
//
// Regras: tenant em toda consulta, nenhum bloqueio sobre reserva vigente,
// resolucao (nao exclusao fisica) e recalculo do status da poltrona.
// =============================================================================

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ConflictError, NotFoundError } from '@/shared/errors'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const CHAIR_ID = '22222222-2222-4222-8222-222222222222'
const BLOCK_ID = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'

const mocks = vi.hoisted(() => ({
  chairFindFirst: vi.fn(),
  reservationCount: vi.fn(),
  chairBlockCount: vi.fn(),
  chairBlockCreate: vi.fn(),
  chairBlockFindFirst: vi.fn(),
  chairBlockUpdate: vi.fn(),
  chairBlockFindMany: vi.fn(),
  syncChairStatus: vi.fn(),
}))

vi.mock('@/config/database', () => ({
  prisma: {
    chair: { findFirst: mocks.chairFindFirst },
    reservation: { count: mocks.reservationCount },
    chairBlock: {
      count: mocks.chairBlockCount,
      create: mocks.chairBlockCreate,
      findFirst: mocks.chairBlockFindFirst,
      findMany: mocks.chairBlockFindMany,
      update: mocks.chairBlockUpdate,
    },
  },
}))

vi.mock('@/modules/chairs/chair-status.sync', () => ({
  syncChairStatus: mocks.syncChairStatus,
}))

import { chairBlockService } from '@/modules/chair_blocks/chair_blocks.service'
import { ChairBlockRepository } from '@/modules/chair_blocks/chair_blocks.repository'
import type { Prisma, PrismaClient } from '@prisma/client'

const body = {
  chairId: CHAIR_ID,
  type: 'maintenance' as const,
  reason: 'Troca do pistao',
  startDate: '2026-12-15',
  endDate: '2026-12-16',
}

describe('ChairBlockRepository', () => {
  it('filtra sobreposicao pelo tenant e ignora bloqueios ja resolvidos', async () => {
    const delegate = { count: vi.fn().mockResolvedValue(0) }
    const repository = new ChairBlockRepository({ chairBlock: delegate } as unknown as PrismaClient)
    const start = new Date('2026-12-15T00:00:00.000Z')
    const end = new Date('2026-12-16T00:00:00.000Z')

    await expect(repository.hasOverlap(COMPANY_ID, CHAIR_ID, start, end)).resolves.toBe(false)

    expect(delegate.count).toHaveBeenCalledWith({
      where: {
        company_id: COMPANY_ID,
        chair_id: CHAIR_ID,
        resolved_at: null,
        start_date: { lte: end },
        end_date: { gte: start },
      },
    })
  })
})

describe('chairBlockService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.chairFindFirst.mockResolvedValue({ id: CHAIR_ID })
    mocks.chairBlockCount.mockResolvedValue(0)
    mocks.reservationCount.mockResolvedValue(0)
    mocks.chairBlockCreate.mockResolvedValue({ id: BLOCK_ID, chair_id: CHAIR_ID })
    mocks.syncChairStatus.mockResolvedValue(undefined)
  })

  it('rejeita poltrona de outra empresa', async () => {
    mocks.chairFindFirst.mockResolvedValue(null)

    await expect(chairBlockService.create(COMPANY_ID, 'user-1', body)).rejects.toBeInstanceOf(
      NotFoundError,
    )
    expect(mocks.chairBlockCreate).not.toHaveBeenCalled()
    expect(mocks.syncChairStatus).not.toHaveBeenCalled()
  })

  it('rejeita bloqueio duplicado no periodo', async () => {
    mocks.chairBlockCount.mockResolvedValue(1)

    await expect(chairBlockService.create(COMPANY_ID, 'user-1', body)).rejects.toBeInstanceOf(
      ConflictError,
    )
    expect(mocks.chairBlockCreate).not.toHaveBeenCalled()
  })

  it('rejeita bloqueio sobre reserva vigente', async () => {
    mocks.reservationCount.mockResolvedValue(1)

    await expect(chairBlockService.create(COMPANY_ID, 'user-1', body)).rejects.toBeInstanceOf(
      ConflictError,
    )

    const countArgs = mocks.reservationCount.mock.calls[0][0] as Prisma.ReservationCountArgs
    expect(countArgs.where).toEqual(
      expect.objectContaining({ company_id: COMPANY_ID, chair_id: CHAIR_ID }),
    )
    expect(mocks.chairBlockCreate).not.toHaveBeenCalled()
  })

  it('cria o bloqueio com o tenant e recalcula o status da poltrona', async () => {
    await chairBlockService.create(COMPANY_ID, 'user-1', body)

    const createArgs = mocks.chairBlockCreate.mock.calls[0][0] as {
      data: Prisma.ChairBlockUncheckedCreateInput
    }
    expect(createArgs.data).toEqual(
      expect.objectContaining({
        company_id: COMPANY_ID,
        chair_id: CHAIR_ID,
        blocked_by: 'user-1',
      }),
    )
    expect(mocks.syncChairStatus).toHaveBeenCalledWith(COMPANY_ID, CHAIR_ID)
  })

  it('nao resolve duas vezes o mesmo bloqueio', async () => {
    mocks.chairBlockFindFirst.mockResolvedValue({
      id: BLOCK_ID,
      chair_id: CHAIR_ID,
      resolved_at: new Date('2026-12-10T12:00:00.000Z'),
    })

    await expect(chairBlockService.resolve(BLOCK_ID, COMPANY_ID, 'user-1')).rejects.toBeInstanceOf(
      ConflictError,
    )
    expect(mocks.chairBlockUpdate).not.toHaveBeenCalled()
  })

  it('nao resolve bloqueio de outra empresa', async () => {
    mocks.chairBlockFindFirst.mockResolvedValue(null)

    await expect(chairBlockService.resolve(BLOCK_ID, COMPANY_ID, 'user-1')).rejects.toBeInstanceOf(
      NotFoundError,
    )
    expect(mocks.chairBlockUpdate).not.toHaveBeenCalled()
  })

  it('resolve o bloqueio e recalcula o status', async () => {
    mocks.chairBlockFindFirst.mockResolvedValue({
      id: BLOCK_ID,
      chair_id: CHAIR_ID,
      resolved_at: null,
    })
    mocks.chairBlockUpdate.mockResolvedValue({ id: BLOCK_ID, resolved_at: new Date() })

    await chairBlockService.resolve(BLOCK_ID, COMPANY_ID, 'user-1')

    expect(mocks.syncChairStatus).toHaveBeenCalledWith(COMPANY_ID, CHAIR_ID)
  })
})
