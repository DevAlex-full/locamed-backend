// =============================================================================
// dashboard.test.ts — Controller do dashboard delegando para o service
// =============================================================================
//
// A agregacao real e testada em `dashboard-reports.test.ts`; aqui verificamos
// que o controller usa o `company_id` da sessao e devolve o envelope padrao.
// =============================================================================

import { beforeEach, describe, expect, it, vi } from 'vitest'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'

const mocks = vi.hoisted(() => ({
  getStats: vi.fn(),
  sendSuccess: vi.fn(),
}))

vi.mock('@/modules/dashboard/dashboard.service', () => ({
  DashboardService: class {
    getStats = mocks.getStats
  },
}))

vi.mock('@/shared/utils/response', () => ({
  sendSuccess: mocks.sendSuccess,
}))

import { getDashboardStats } from '@/modules/dashboard/controllers/dashboard.controller'

const reply = {} as never
const request = {
  user: { id: 'user-1', companyId: COMPANY_ID, role: 'admin', email: 'a@b.c' },
} as never

describe('getDashboardStats', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getStats.mockResolvedValue({ clients: 1 })
    mocks.sendSuccess.mockReturnValue(reply)
  })

  it('consulta os indicadores da empresa autenticada', async () => {
    await getDashboardStats(request, reply)

    expect(mocks.getStats).toHaveBeenCalledWith(COMPANY_ID)
    expect(mocks.sendSuccess).toHaveBeenCalledWith(reply, { clients: 1 })
  })
})
