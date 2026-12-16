// =============================================================================
// partner-access.test.ts — AUD-BE-01 e AUD-BE-13
// =============================================================================
// Parceiro nao se autocadastra nem escolhe a propria comissao. As listagens
// comerciais ficam restritas a administracao/operacao, inclusive por URL direta.
// =============================================================================

import Fastify, { type FastifyInstance } from 'fastify'
import { Prisma, type Partner } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { UserRoles, type UserRole } from '@/shared/types/common'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const USER_ID = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'
const PARTNER_ID = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'

const mocks = vi.hoisted(() => ({
  partnerCreate: vi.fn(),
  partnerFindFirst: vi.fn(),
  partnerFindMany: vi.fn(),
  partnerCount: vi.fn(),
  commissionFindMany: vi.fn(),
  commissionCount: vi.fn(),
  auditLog: vi.fn(),
}))

vi.mock('@/config/database', () => ({
  prisma: {
    partner: {
      create: mocks.partnerCreate,
      findFirst: mocks.partnerFindFirst,
      findMany: mocks.partnerFindMany,
      count: mocks.partnerCount,
    },
    commission: {
      findMany: mocks.commissionFindMany,
      count: mocks.commissionCount,
    },
  },
}))

vi.mock('@/modules/audit/audit.service', () => ({
  auditService: { log: mocks.auditLog },
  AuditAction: {},
}))

vi.mock('@/shared/middleware/authenticate', () => ({
  authenticate: (request: {
    headers: { 'x-test-role'?: string }
    user?: unknown
  }) => {
    const role = (request.headers['x-test-role'] ?? UserRoles.ADMIN) as UserRole
    request.user = {
      id: USER_ID,
      companyId: COMPANY_ID,
      role,
      email: 'teste@example.com',
    }
    return Promise.resolve()
  },
}))

import { partnerRoutes } from '@/modules/partners/routes/partner.routes'
import { commissionRoutes } from '@/modules/commissions/routes/commission.routes'
import { errorHandlerPlugin } from '@/shared/plugins/error-handler'
import { CreatePartnerSchema, UpdatePartnerSchema } from '@/modules/partners/partner.schema'

const validCreateBody = {
  name: 'Dra. Helena Duarte',
  type: 'medical',
  specialty: 'Fisiatria',
  referral_code: 'HEL-2026',
}

function makePartner(): Partner {
  return {
    id: PARTNER_ID,
    company_id: COMPANY_ID,
    user_id: USER_ID,
    type: 'medical',
    name: validCreateBody.name,
    specialty: validCreateBody.specialty,
    referral_code: validCreateBody.referral_code,
    commission_rate: new Prisma.Decimal('10.00'),
    active: true,
    deleted_at: null,
    created_at: new Date('2026-12-10T12:00:00.000Z'),
    updated_at: new Date('2026-12-10T12:00:00.000Z'),
  }
}

describe('contrato de comissao do parceiro', () => {
  it('rejeita commission_rate no payload de criacao, mesmo dentro do teto', () => {
    expect(() =>
      CreatePartnerSchema.parse({ ...validCreateBody, commission_rate: 10 }),
    ).toThrow()
  })

  it('rejeita taxa administrativa acima do teto de 30%', () => {
    expect(() => UpdatePartnerSchema.parse({ commission_rate: 30.01 })).toThrow()
  })

  it('aceita ajuste administrativo de ate 30%', () => {
    expect(UpdatePartnerSchema.parse({ commission_rate: 30 }).commission_rate).toBe(30)
  })
})

describe('RBAC de parceiros e comissoes', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = Fastify({ logger: false })
    await app.register(errorHandlerPlugin)
    await app.register(partnerRoutes, { prefix: '/partners' })
    await app.register(commissionRoutes, { prefix: '/commissions' })
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.partnerFindFirst.mockResolvedValue(null)
    mocks.partnerFindMany.mockResolvedValue([])
    mocks.partnerCount.mockResolvedValue(0)
    mocks.commissionFindMany.mockResolvedValue([])
    mocks.commissionCount.mockResolvedValue(0)
    mocks.partnerCreate.mockResolvedValue(makePartner())
    mocks.auditLog.mockResolvedValue(undefined)
  })

  it('responde 403 quando MEDICAL_PARTNER tenta se autocadastrar', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/partners',
      headers: { 'x-test-role': UserRoles.MEDICAL_PARTNER },
      payload: validCreateBody,
    })

    expect(response.statusCode).toBe(403)
    expect(mocks.partnerCreate).not.toHaveBeenCalled()
  })

  it('responde 422 se commission_rate for enviado na criacao', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/partners',
      payload: { ...validCreateBody, commission_rate: 100 },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.partnerCreate).not.toHaveBeenCalled()
  })

  it('responde 422 para ajuste administrativo acima do teto', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/partners/${PARTNER_ID}`,
      payload: { commission_rate: 31 },
    })

    expect(response.statusCode).toBe(422)
  })

  it('responde 403 para MEDICAL_PARTNER listando parceiros', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/partners',
      headers: { 'x-test-role': UserRoles.MEDICAL_PARTNER },
    })

    expect(response.statusCode).toBe(403)
    expect(mocks.partnerFindMany).not.toHaveBeenCalled()
  })

  it('responde 403 para DRIVER listando comissoes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/commissions',
      headers: { 'x-test-role': UserRoles.DRIVER },
    })

    expect(response.statusCode).toBe(403)
    expect(mocks.commissionFindMany).not.toHaveBeenCalled()
  })

  it('permite operador criar parceiro sem informar a taxa', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/partners',
      headers: { 'x-test-role': UserRoles.OPERATOR },
      payload: validCreateBody,
    })

    expect(response.statusCode).toBe(201)
    const input = mocks.partnerCreate.mock.calls[0]?.[0] as {
      data: { commission_rate: Prisma.Decimal }
    }
    expect(input.data.commission_rate.toFixed(2)).toBe('10.00')
  })
})
