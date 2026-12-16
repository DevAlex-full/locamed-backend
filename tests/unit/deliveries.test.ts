// =============================================================================
// deliveries.test.ts — Entregas
// =============================================================================
//
// Isolamento multiempresa: a reserva e a entrega precisam pertencer a empresa
// do usuario, e a escrita (update/soft delete) tambem filtra por company_id —
// nao basta checar antes e escrever depois por `id`.
// =============================================================================

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NotFoundError } from '@/shared/errors'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const DELIVERY_ID = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'
const RESERVATION_ID = '11111111-1111-4111-8111-111111111111'

const mocks = vi.hoisted(() => ({
  reservationFindFirst: vi.fn(),
  deliveryFindFirst: vi.fn(),
  deliveryFindMany: vi.fn(),
  deliveryCreate: vi.fn(),
  deliveryUpdate: vi.fn(),
}))

vi.mock('@/config/database', () => ({
  prisma: {
    reservation: { findFirst: mocks.reservationFindFirst },
    delivery: {
      findFirst: mocks.deliveryFindFirst,
      findMany: mocks.deliveryFindMany,
      create: mocks.deliveryCreate,
      update: mocks.deliveryUpdate,
    },
  },
}))

import { DeliveryRepository } from '@/modules/deliveries/deliveries.repository'
import { deliveryService } from '@/modules/deliveries/deliveries.service'

const body = {
  reservation_id: RESERVATION_ID,
  type: 'delivery' as const,
  scheduled_at: '2026-12-15T10:00:00.000Z',
  address: 'Rua das Flores, 100',
}

describe('DeliveryRepository', () => {
  interface DeliveryDelegate {
    delivery: {
      findFirst: ReturnType<typeof vi.fn>
      findMany: ReturnType<typeof vi.fn>
      create: ReturnType<typeof vi.fn>
      update: ReturnType<typeof vi.fn>
    }
  }

  function makeDb(): { db: never; delegate: DeliveryDelegate } {
    const delegate: DeliveryDelegate = {
      delivery: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
    }
    return { db: delegate as never, delegate }
  }

  it('atualiza filtrando o tenant na propria escrita', async () => {
    const { db, delegate } = makeDb()
    delegate.delivery.update.mockResolvedValue({ id: DELIVERY_ID })
    const repository = new DeliveryRepository(db)

    await repository.update(DELIVERY_ID, COMPANY_ID, { notes: 'entregue' })

    expect(delegate.delivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: DELIVERY_ID, company_id: COMPANY_ID },
      }),
    )
  })

  it('aplica o tenant no soft delete', async () => {
    const { db, delegate } = makeDb()
    delegate.delivery.update.mockResolvedValue({ id: DELIVERY_ID })
    const repository = new DeliveryRepository(db)

    await repository.softDelete(DELIVERY_ID, COMPANY_ID)

    expect(delegate.delivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: DELIVERY_ID, company_id: COMPANY_ID },
      }),
    )
  })
})

describe('deliveryService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.reservationFindFirst.mockResolvedValue({ id: RESERVATION_ID })
    mocks.deliveryFindFirst.mockResolvedValue({ id: DELIVERY_ID, chair_id: undefined })
  })

  it('nao cria entrega para reserva de outra empresa', async () => {
    mocks.reservationFindFirst.mockResolvedValue(null)

    await expect(deliveryService.create(COMPANY_ID, body)).rejects.toBeInstanceOf(NotFoundError)
  })

  it('nao atualiza entrega de outra empresa', async () => {
    mocks.deliveryFindFirst.mockResolvedValue(null)

    await expect(
      deliveryService.update(DELIVERY_ID, COMPANY_ID, { notes: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundError)
  })

  it('nao cancela entrega de outra empresa', async () => {
    mocks.deliveryFindFirst.mockResolvedValue(null)

    await expect(deliveryService.remove(DELIVERY_ID, COMPANY_ID)).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })
})
