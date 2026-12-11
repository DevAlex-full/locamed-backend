// =============================================================================
// dashboard.test.ts — Agregacoes do dashboard
// =============================================================================
//
// O dashboard le dados da EMPRESA do usuario autenticado e serializa o
// dinheiro como string decimal (Decimal do Prisma nunca vira float no JSON).
// =============================================================================

import { Prisma } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'

const mocks = vi.hoisted(() => ({
  clientCount: vi.fn(),
  chairCount: vi.fn(),
  reservationCount: vi.fn(),
  aggregate: vi.fn(),
  sendSuccess: vi.fn(),
}))

vi.mock('@/config/database', () => ({
  prisma: {
    client: { count: mocks.clientCount },
    chair: { count: mocks.chairCount },
    reservation: { count: mocks.reservationCount },
    financialTransaction: { aggregate: mocks.aggregate },
  },
}))

vi.mock('@/shared/utils/response', () => ({
  sendSuccess: mocks.sendSuccess,
}))

import { getDashboardStats } from '@/modules/dashboard/controllers/dashboard.controller'

const reply = {} as never
const request = { user: { id: 'user-1', companyId: COMPANY_ID, role: 'admin', email: 'a@b.c' } } as never

describe('getDashboardStats', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.clientCount.mockResolvedValue(10)
    mocks.chairCount.mockResolvedValue(20)
    mocks.reservationCount.mockResolvedValue(5)
    mocks.aggregate.mockResolvedValue({ _sum: { amount: new Prisma.Decimal('1500.5') } })
    mocks.sendSuccess.mockReturnValue(reply)
  })

  it('consulta os dados da empresa autenticada', async () => {
    await getDashboardStats(request, reply)

    expect(mocks.clientCount).toHaveBeenCalledWith({
      where: { company_id: COMPANY_ID, deleted_at: null },
    })
    expect(mocks.chairCount).toHaveBeenCalledWith({
      where: { company_id: COMPANY_ID, deleted_at: null },
    })
    expect(mocks.aggregate).toHaveBeenCalledWith({
      where: { company_id: COMPANY_ID, status: 'paid' },
      _sum: { amount: true },
    })
  })

  it('devolve a receita como string decimal e a taxa de ocupacao em inteiro', async () => {
    await getDashboardStats(request, reply)

    const payload = mocks.sendSuccess.mock.calls[0][1]
    expect(payload.totalRevenue).toBe('1500.50')
    expect(payload.occupancyRate).toBe(25)
    expect(payload.totalClients).toBe(10)
    expect(payload.totalChairs).toBe(20)
  })

  it('devolve 0.00 e ocupacao zero quando nao ha dados', async () => {
    mocks.chairCount.mockResolvedValue(0)
    mocks.reservationCount.mockResolvedValue(0)
    mocks.aggregate.mockResolvedValue({ _sum: { amount: null } })

    await getDashboardStats(request, reply)

    const payload = mocks.sendSuccess.mock.calls[0][1]
    expect(payload.totalRevenue).toBe('0.00')
    expect(payload.occupancyRate).toBe(0)
  })
})
