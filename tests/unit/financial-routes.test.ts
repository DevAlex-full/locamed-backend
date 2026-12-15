import Fastify, { type FastifyInstance } from 'fastify'
import { Prisma, type FinancialTransaction } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const TRANSACTION_ID = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'
const RESERVATION_ID = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'

const mocks = vi.hoisted(() => ({
  reservationFindFirst: vi.fn(),
  reservationUpdateMany: vi.fn(),
  create: vi.fn(),
  findFirst: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
  updateMany: vi.fn(),
  auditLog: vi.fn(),
}))

vi.mock('@/config/database', () => {
  const prisma = {
    reservation: {
      findFirst: mocks.reservationFindFirst,
      updateMany: mocks.reservationUpdateMany,
    },
    financialTransaction: {
      create: mocks.create,
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      count: mocks.count,
      updateMany: mocks.updateMany,
    },
    $transaction: (callback: (tx: unknown) => unknown) => Promise.resolve(callback(prisma)),
  }
  return { prisma }
})

vi.mock('@/modules/audit/audit.service', () => ({
  auditService: { log: mocks.auditLog },
  AuditAction: {},
}))

vi.mock('@/shared/middleware/authenticate', () => ({
  authenticate: (
    request: { headers: { authorization?: string }; user?: unknown },
    reply: { status: (code: number) => { send: (body: unknown) => unknown } },
  ) => {
    if (!request.headers.authorization) {
      return Promise.resolve(
        reply.status(401).send({
          success: false,
          error: 'UNAUTHORIZED',
          message: 'Token não fornecido',
        }),
      )
    }
    request.user = {
      id: 'user-1',
      companyId: COMPANY_ID,
      role: 'admin',
      email: 'test@example.com',
    }
    return Promise.resolve()
  },
}))

import { financialRoutes } from '@/modules/financial/financial.routes'
import { errorHandlerPlugin } from '@/shared/plugins/error-handler'

function makeRecord(overrides: Partial<FinancialTransaction> = {}): FinancialTransaction {
  return {
    id: TRANSACTION_ID,
    company_id: COMPANY_ID,
    reservation_id: RESERVATION_ID,
    type: 'charge',
    amount: new Prisma.Decimal('250.00'),
    status: 'pending',
    payment_method: null,
    asaas_id: null,
    asaas_link: null,
    charge_attempt_id: null,
    due_date: new Date('2026-12-20T00:00:00.000Z'),
    paid_at: null,
    description: 'Cobrança da reserva',
    metadata: {},
    created_at: new Date('2026-12-10T12:00:00.000Z'),
    updated_at: new Date('2026-12-10T12:00:00.000Z'),
    ...overrides,
  }
}

const validBody = {
  reservationId: RESERVATION_ID,
  type: 'charge',
  amount: '250.00',
  dueDate: '2026-12-20',
  description: 'Cobrança da reserva',
}

describe('financial routes', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = Fastify({ logger: false })
    await app.register(errorHandlerPlugin)
    await app.register(financialRoutes, { prefix: '/financial' })
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.reservationFindFirst.mockResolvedValue({
      id: RESERVATION_ID,
      status: 'pending',
      payment_status: 'pending',
    })
    mocks.reservationUpdateMany.mockResolvedValue({ count: 1 })
  })

  it('responde 401 com envelope padrão quando não há token', async () => {
    const response = await app.inject({ method: 'POST', url: '/financial', payload: validBody })

    expect(response.statusCode).toBe(401)
    expect(response.json()).toMatchObject({ success: false })
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('rejeita amount inválido com 422', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/financial',
      headers: { authorization: 'Bearer token' },
      payload: { ...validBody, amount: 'abc' },
    })

    expect(response.statusCode).toBe(422)
    expect(response.json()).toMatchObject({ success: false })
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('rejeita company_id enviado no body sem criar lançamento', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/financial',
      headers: { authorization: 'Bearer token' },
      payload: { ...validBody, company_id: 'empresa-invasora' },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('cria transação com 201 e amount como string decimal', async () => {
    mocks.create.mockResolvedValue(makeRecord())

    const response = await app.inject({
      method: 'POST',
      url: '/financial',
      headers: { authorization: 'Bearer token' },
      payload: validBody,
    })

    expect(response.statusCode).toBe(201)
    const body = response.json<{ success: boolean; data: { amount: unknown } }>()
    expect(body.success).toBe(true)
    expect(body.data.amount).toBe('250.00')

    const createArgs = mocks.create.mock.calls[0]?.[0] as {
      data: { company_id: string; amount: Prisma.Decimal }
    }
    expect(createArgs.data.company_id).toBe(COMPANY_ID)
    expect(createArgs.data.amount.toFixed(2)).toBe('250.00')
  })

  it('lista transações com paginação e DTO', async () => {
    mocks.findMany.mockResolvedValue([makeRecord()])
    mocks.count.mockResolvedValue(1)

    const response = await app.inject({
      method: 'GET',
      url: '/financial?status=pending',
      headers: { authorization: 'Bearer token' },
    })

    expect(response.statusCode).toBe(200)
    const body = response.json<{
      data: Array<{ amount: unknown }>
      meta: { total: number; page: number; limit: number; totalPages: number }
    }>()
    expect(body.meta).toEqual({ total: 1, page: 1, limit: 20, totalPages: 1 })
    expect(body.data[0]?.amount).toBe('250.00')

    const listArgs = mocks.findMany.mock.calls[0]?.[0] as { where: { company_id: string } }
    expect(listArgs.where.company_id).toBe(COMPANY_ID)
  })

  it('atualiza status para paid com 200', async () => {
    mocks.findFirst
      .mockResolvedValueOnce(makeRecord())
      .mockResolvedValueOnce(
        makeRecord({ status: 'paid', paid_at: new Date('2026-12-10T13:00:00.000Z') }),
      )
    mocks.updateMany.mockResolvedValue({ count: 1 })

    const response = await app.inject({
      method: 'PATCH',
      url: `/financial/${TRANSACTION_ID}/status`,
      headers: { authorization: 'Bearer token' },
      payload: { status: 'paid' },
    })

    expect(response.statusCode).toBe(200)
    const body = response.json<{ data: { status: string; paid_at: string | null } }>()
    expect(body.data.status).toBe('paid')
    expect(body.data.paid_at).not.toBeNull()

    const updateArgs = mocks.updateMany.mock.calls[0]?.[0] as {
      where: { company_id: string; status: string }
      data: { paid_at: Date | null }
    }
    expect(updateArgs.where.company_id).toBe(COMPANY_ID)
    expect(updateArgs.where.status).toBe('pending')
    expect(updateArgs.data.paid_at).toBeInstanceOf(Date)
    // A marcacao manual tambem reconcilia a reserva (AUD-FIN-02).
    expect(mocks.reservationUpdateMany).toHaveBeenCalledWith({
      where: { id: RESERVATION_ID, company_id: COMPANY_ID, status: 'pending' },
      data: { payment_status: 'paid', status: 'confirmed' },
    })
  })

  it('rejeita status fora do enum com 422', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: `/financial/${TRANSACTION_ID}/status`,
      headers: { authorization: 'Bearer token' },
      payload: { status: 'inexistente' },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.updateMany).not.toHaveBeenCalled()
  })
})
