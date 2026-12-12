// =============================================================================
// contracts.test.ts — Contratos
// =============================================================================
//
// A reserva precisa pertencer à empresa antes da criação do contrato, a versão
// é sempre a próxima da reserva (max+1), definida pelo servidor, e contrato
// assinado é imutável. O campo `notes` aceito pelo frontend não é persistido:
// o modelo Contract ainda não tem essa coluna. O storageUrl precisa ser o
// caminho de um documento enviado pelo próprio tenant (POST /documents).
// =============================================================================

import Fastify, { type FastifyInstance } from 'fastify'
import { Prisma, type Contract } from '@prisma/client'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConflictError, NotFoundError, ValidationError } from '@/shared/errors'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const OTHER_COMPANY_ID = 'bb5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const CONTRACT_ID = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'
const DOCUMENT_ID = '1b4d3a2c-57a1-4c7f-b83a-e72b18ef01c5'
const RESERVATION_ID = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'

const mocks = vi.hoisted(() => ({
  contractFindFirst: vi.fn(),
  contractFindMany: vi.fn(),
  contractCreate: vi.fn(),
  contractUpdate: vi.fn(),
  contractCount: vi.fn(),
  reservationFindFirst: vi.fn(),
  auditLog: vi.fn(),
  assertDocument: vi.fn(),
}))

vi.mock('@/modules/documents/documents.service', () => ({
  DocumentsService: class {
    assertDocumentInCompany = mocks.assertDocument
  },
}))

vi.mock('@/config/database', () => ({
  prisma: {
    contract: {
      findFirst: mocks.contractFindFirst,
      findMany: mocks.contractFindMany,
      create: mocks.contractCreate,
      update: mocks.contractUpdate,
      count: mocks.contractCount,
    },
    reservation: { findFirst: mocks.reservationFindFirst },
  },
}))

vi.mock('@/modules/audit/audit.service', () => ({
  auditService: { log: mocks.auditLog },
}))

vi.mock('@/shared/middleware/authenticate', () => ({
  authenticate: (
    request: { headers: { authorization?: string }; user?: unknown },
    reply: { status: (code: number) => { send: (body: unknown) => unknown } },
  ): Promise<unknown> => {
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

import { prisma } from '@/config/database'
import { contractRoutes } from '@/modules/contracts/contracts.routes'
import { ContractRepository } from '@/modules/contracts/repositories/contracts.repository'
import { ContractService } from '@/modules/contracts/services/contracts.service'
import { errorHandlerPlugin } from '@/shared/plugins/error-handler'

function makeContract(overrides: Partial<Contract> = {}): Contract {
  return {
    id: CONTRACT_ID,
    company_id: COMPANY_ID,
    reservation_id: RESERVATION_ID,
    version: 1,
    storage_url: 'https://storage.example.com/contrato.pdf',
    signed_at: null,
    signed_by: null,
    signature_ip: null,
    created_at: new Date('2026-12-01T10:00:00.000Z'),
    updated_at: new Date('2026-12-01T10:00:00.000Z'),
    ...overrides,
  }
}

const createBody = {
  reservationId: RESERVATION_ID,
  storageUrl: `${COMPANY_ID}/${DOCUMENT_ID}`,
}

describe('ContractService', () => {
  const service = new ContractService(new ContractRepository(prisma))

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.reservationFindFirst.mockResolvedValue({ id: RESERVATION_ID })
    mocks.contractFindFirst.mockResolvedValue(null)
    mocks.contractFindMany.mockResolvedValue([])
    mocks.contractCreate.mockResolvedValue(makeContract())
    mocks.contractUpdate.mockResolvedValue(makeContract())
    mocks.contractCount.mockResolvedValue(0)
    mocks.assertDocument.mockResolvedValue(undefined)
  })

  it('não cria contrato para reserva de outra empresa', async () => {
    mocks.reservationFindFirst.mockResolvedValue(null)

    await expect(
      service.createContract('user-1', COMPANY_ID, createBody),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(mocks.contractCreate).not.toHaveBeenCalled()
  })

  it('cria a próxima versão da reserva (max+1), sem aceitar versão do cliente', async () => {
    mocks.contractFindMany.mockResolvedValue([
      makeContract({ version: 3 }),
      makeContract({ version: 1 }),
    ])
    mocks.contractCreate.mockResolvedValue(makeContract({ version: 4 }))

    const contract = await service.createContract('user-1', COMPANY_ID, createBody)

    expect(contract.version).toBe(4)
    expect(mocks.contractCreate).toHaveBeenCalledWith({
      data: {
        company_id: COMPANY_ID,
        reservation_id: RESERVATION_ID,
        version: 4,
        storage_url: createBody.storageUrl,
      },
    })
  })

  it('exige documento do próprio tenant já enviado ao storage', async () => {
    await service.createContract('user-1', COMPANY_ID, createBody)

    expect(mocks.assertDocument).toHaveBeenCalledWith(COMPANY_ID, createBody.storageUrl)
  })

  it('não cria contrato quando o documento não existe no storage', async () => {
    mocks.assertDocument.mockRejectedValue(new ValidationError('Documento não encontrado.'))

    await expect(
      service.createContract('user-1', COMPANY_ID, createBody),
    ).rejects.toBeInstanceOf(ValidationError)
    expect(mocks.contractCreate).not.toHaveBeenCalled()
  })

  it('converte colisão de versão concorrente em ConflictError', async () => {
    mocks.contractCreate.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '5.0.0',
      }),
    )

    await expect(
      service.createContract('user-1', COMPANY_ID, createBody),
    ).rejects.toBeInstanceOf(ConflictError)
  })

  it('cria contrato com o tenant da sessão', async () => {
    const contract = await service.createContract('user-1', COMPANY_ID, createBody)

    expect(contract.id).toBe(CONTRACT_ID)
    expect(mocks.contractCreate).toHaveBeenCalledWith({
      data: {
        company_id: COMPANY_ID,
        reservation_id: RESERVATION_ID,
        version: 1,
        storage_url: createBody.storageUrl,
      },
    })
  })

  it('devolve NotFoundError ao buscar contrato inexistente', async () => {
    await expect(service.getContract(COMPANY_ID, CONTRACT_ID)).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })

  it('devolve NotFoundError ao assinar contrato de outra empresa', async () => {
    await expect(
      service.signContract('user-1', COMPANY_ID, CONTRACT_ID, {
        signedBy: 'Cliente',
      }),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(mocks.contractUpdate).not.toHaveBeenCalled()
  })

  it('não permite assinar contrato já assinado', async () => {
    mocks.contractFindFirst.mockResolvedValue(
      makeContract({ signed_at: new Date('2026-12-02T10:00:00.000Z') }),
    )

    await expect(
      service.signContract('user-1', COMPANY_ID, CONTRACT_ID, {
        signedBy: 'Cliente',
      }),
    ).rejects.toBeInstanceOf(ConflictError)
    expect(mocks.contractUpdate).not.toHaveBeenCalled()
  })

  it('filtra o tenant na assinatura e não envia notes ao Prisma', async () => {
    mocks.contractFindFirst.mockResolvedValue(makeContract())

    await service.signContract('user-1', COMPANY_ID, CONTRACT_ID, {
      signedAt: '2026-12-03T10:00:00.000Z',
      signedBy: 'Cliente',
      signatureIp: '127.0.0.1',
      notes: 'Assinatura presencial',
    })

    expect(mocks.contractUpdate).toHaveBeenCalledWith({
      where: { id: CONTRACT_ID, company_id: COMPANY_ID },
      data: {
        signed_at: new Date('2026-12-03T10:00:00.000Z'),
        signed_by: 'Cliente',
        signature_ip: '127.0.0.1',
      },
    })
  })

  it('lista contratos somente da empresa autenticada', async () => {
    mocks.contractFindMany.mockResolvedValue([makeContract()])
    mocks.contractCount.mockResolvedValue(1)

    const result = await service.listContracts(
      COMPANY_ID,
      { reservationId: RESERVATION_ID },
      0,
      20,
    )

    expect(result.total).toBe(1)
    expect(result.totalPages).toBe(1)
    expect(mocks.contractFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { company_id: COMPANY_ID, reservation_id: RESERVATION_ID },
      }),
    )
  })
})

describe('rotas de contratos', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = Fastify({ logger: false })
    await app.register(errorHandlerPlugin)
    await app.register(contractRoutes, { prefix: '/contracts' })
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.reservationFindFirst.mockResolvedValue({ id: RESERVATION_ID })
    mocks.contractFindMany.mockResolvedValue([])
    mocks.contractCreate.mockResolvedValue(makeContract())
    mocks.assertDocument.mockResolvedValue(undefined)
  })

  it('POST /contracts cria contrato com payload válido', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/contracts',
      headers: { authorization: 'Bearer token' },
      payload: createBody,
    })

    expect(response.statusCode).toBe(201)
    const body: { data: { id: string } } = response.json()
    expect(body.data.id).toBe(CONTRACT_ID)
  })

  it('POST /contracts rejeita company_id enviado pelo cliente', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/contracts',
      headers: { authorization: 'Bearer token' },
      payload: { ...createBody, company_id: OTHER_COMPANY_ID },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.contractCreate).not.toHaveBeenCalled()
  })

  it('POST /contracts rejeita version enviado pelo cliente', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/contracts',
      headers: { authorization: 'Bearer token' },
      payload: { ...createBody, version: 7 },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.contractCreate).not.toHaveBeenCalled()
  })

  it('POST /contracts rejeita URL arbitraria como documento', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/contracts',
      headers: { authorization: 'Bearer token' },
      payload: { ...createBody, storageUrl: 'https://storage.locamed.com/mock-contract.pdf' },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.contractCreate).not.toHaveBeenCalled()
  })

  it('GET /contracts aplica paginação validada', async () => {
    mocks.contractFindMany.mockResolvedValue([makeContract()])
    mocks.contractCount.mockResolvedValue(1)

    const response = await app.inject({
      method: 'GET',
      url: '/contracts?page=2&limit=5',
      headers: { authorization: 'Bearer token' },
    })

    expect(response.statusCode).toBe(200)
    expect(mocks.contractFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 5, take: 5 }),
    )
  })
})
