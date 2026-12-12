// =============================================================================
// company-settings.test.ts — Configuracoes da empresa (Task 9)
// =============================================================================
//
// As configuracoes ficam em companies.settings (JSON ja existente no schema
// Prisma — nenhuma migration). O PATCH aceita apenas chaves conhecidas e faz
// MERGE com o conteudo atual, preservando as demais configuracoes.
// =============================================================================

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { companySettingsSchema, updateCompanyBodySchema } from '@/modules/companies/companies.schema'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  update:   vi.fn(),
  auditLog: vi.fn(),
}))

vi.mock('@/modules/companies/companies.repository', () => ({
  CompanyRepository: class {
    findById = mocks.findById
    update   = mocks.update
  },
}))

vi.mock('@/modules/audit/audit.service', () => ({
  auditService: { log: mocks.auditLog },
  AuditAction:  { UPDATE: 'UPDATE' },
}))

import { companiesService } from '@/modules/companies/companies.service'
import type { AuthenticatedUser } from '@/shared/types/common'

const ADMIN: AuthenticatedUser = {
  id:        '7d9c1f54-2b1c-4f0a-9f2b-6f0b6c1f2a01',
  companyId: COMPANY_ID,
  role:      'admin',
  email:     'admin@example.com',
}

interface FakeCompany {
  id: string
  name: string
  document: string
  email: string
  phone: string | null
  address: string | null
  number: string | null
  complement: string | null
  neighborhood: string | null
  city: string | null
  state: string | null
  zip_code: string | null
  plan: string
  active: boolean
  settings: Record<string, unknown>
  created_at: Date
  updated_at: Date
}

function makeCompany(settings: Record<string, unknown>): FakeCompany {
  return {
    id:           COMPANY_ID,
    name:         'Clinica Exemplo',
    document:     '11222333000181',
    email:        'contato@example.com',
    phone:        null,
    address:      null,
    number:       null,
    complement:   null,
    neighborhood: null,
    city:         null,
    state:        null,
    zip_code:     null,
    plan:         'free',
    active:       true,
    settings,
    created_at:   new Date('2026-12-12T00:00:00.000Z'),
    updated_at:   new Date('2026-12-12T00:00:00.000Z'),
  }
}

describe('companySettingsSchema', () => {
  it('aceita apenas chaves conhecidas', () => {
    expect(
      companySettingsSchema.safeParse({ emailNotifications: true, defaultRentalDays: 7 }).success,
    ).toBe(true)

    expect(
      companySettingsSchema.safeParse({ role: 'super_admin' }).success,
    ).toBe(false)
  })

  it('valida os valores das configuracoes', () => {
    expect(companySettingsSchema.safeParse({ defaultRentalDays: 0 }).success).toBe(false)
    expect(companySettingsSchema.safeParse({ defaultRentalDays: 1.5 }).success).toBe(false)
    expect(companySettingsSchema.safeParse({ emailNotifications: 'sim' }).success).toBe(false)
  })

  it('e aceito como campo opcional do PATCH da empresa', () => {
    const parsed = updateCompanyBodySchema.parse({
      name:     'Clinica Atualizada',
      settings: { emailNotifications: false },
    })
    expect(parsed.settings).toEqual({ emailNotifications: false })
  })
})

describe('companiesService.updateCurrent com settings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('faz merge das configuracoes preservando as existentes', async () => {
    const existing = makeCompany({ contractNotes: 'Contrato padrao', defaultRentalDays: 5 })
    mocks.findById.mockResolvedValue(existing)
    mocks.update.mockImplementation((companyId: string, data: { settings?: unknown }) =>
      Promise.resolve(makeCompany({ ...existing.settings, ...(data.settings as object) })),
    )

    const result = await companiesService.updateCurrent(
      COMPANY_ID,
      { settings: { emailNotifications: true } },
      ADMIN,
      {},
    )

    expect(mocks.update).toHaveBeenCalledWith(COMPANY_ID, {
      settings: {
        contractNotes:      'Contrato padrao',
        defaultRentalDays:  5,
        emailNotifications: true,
      },
    })
    expect(result.settings).toEqual({
      contractNotes:      'Contrato padrao',
      defaultRentalDays:  5,
      emailNotifications: true,
    })
    expect(mocks.auditLog).toHaveBeenCalledTimes(1)
  })

  it('nao envia settings ao repositorio quando o campo nao vem no body', async () => {
    const existing = makeCompany({ defaultRentalDays: 5 })
    mocks.findById.mockResolvedValue(existing)
    mocks.update.mockResolvedValue(existing)

    await companiesService.updateCurrent(COMPANY_ID, { name: 'Novo Nome' }, ADMIN, {})

    expect(mocks.update).toHaveBeenCalledWith(COMPANY_ID, { name: 'Novo Nome' })
  })
})
