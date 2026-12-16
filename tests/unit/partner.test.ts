// =============================================================================
// partner.test.ts — Repositorio e servico de parceiros
// =============================================================================
//
// Foco: dinheiro/comissao como Decimal -> string de 2 casas, tenant aplicado
// tambem nas escritas (update/soft delete) e duplicidades de cadastro.
// =============================================================================

import { Prisma, type Partner, type PrismaClient } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PartnerRepository } from '@/modules/partners/repositories/partner.repository'
import { PartnerService } from '@/modules/partners/services/partner.service'
import { ConflictError, NotFoundError } from '@/shared/errors'

const companyId = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const partnerId = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'
const userId = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'

const record: Partner = {
  id: partnerId,
  company_id: companyId,
  user_id: userId,
  type: 'medical',
  name: 'Dra. Helena Duarte',
  specialty: 'Fisiatria',
  referral_code: 'HEL-2026',
  commission_rate: new Prisma.Decimal('12.5'),
  active: true,
  deleted_at: null,
  created_at: new Date('2026-12-10T12:00:00.000Z'),
  updated_at: new Date('2026-12-10T12:00:00.000Z'),
}

// AUD-BE-01: a taxa NAO entra no payload de criacao — o backend aplica o
// percentual padrao e so o administrador a altera depois, via update.
const createInput = {
  name: 'Dra. Helena Duarte',
  type: 'medical' as const,
  specialty: 'Fisiatria',
  referral_code: 'HEL-2026',
}

interface PartnerDelegate {
  create: ReturnType<typeof vi.fn>
  findFirst: ReturnType<typeof vi.fn>
  findMany: ReturnType<typeof vi.fn>
  count: ReturnType<typeof vi.fn>
  update: ReturnType<typeof vi.fn>
  updateMany: ReturnType<typeof vi.fn>
}

function makeClient(): { client: PrismaClient; delegate: PartnerDelegate } {
  const delegate: PartnerDelegate = {
    create: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  }
  const client = { partner: delegate } as unknown as PrismaClient
  return { client, delegate }
}

describe('PartnerRepository', () => {
  let client: ReturnType<typeof makeClient>['client']
  let delegate: ReturnType<typeof makeClient>['delegate']
  let repository: PartnerRepository

  beforeEach(() => {
    const setup = makeClient()
    client = setup.client
    delegate = setup.delegate
    repository = new PartnerRepository(client)
  })

  it('cria com o tenant do argumento e devolve a comissao como string de 2 casas', async () => {
    delegate.create.mockResolvedValue(record)

    const dto = await repository.create(companyId, userId, createInput)
    const createArgs = delegate.create.mock.calls[0][0] as {
      data: Prisma.PartnerUncheckedCreateInput
    }
    const rate = createArgs.data.commission_rate as Prisma.Decimal

    expect(dto.commission_rate).toBe('12.50')
    expect(createArgs.data.company_id).toBe(companyId)
    expect(createArgs.data.user_id).toBe(userId)
    expect(rate).toBeInstanceOf(Prisma.Decimal)
    // AUD-BE-01: o percentual vem do padrao do backend, nunca do payload.
    expect(rate.toFixed(2)).toBe('10.00')
  })

  it('busca por id sempre com o tenant', async () => {
    delegate.findFirst.mockResolvedValue(null)

    await expect(repository.findById(partnerId, 'outra-empresa')).resolves.toBeNull()
    expect(delegate.findFirst).toHaveBeenCalledWith({
      where: { id: partnerId, company_id: 'outra-empresa', deleted_at: null },
    })
  })

  it('atualiza com updateMany filtrando o tenant e devolve null quando nada muda', async () => {
    delegate.updateMany.mockResolvedValue({ count: 0 })

    await expect(
      repository.update(partnerId, 'outra-empresa', { commission_rate: 20 }),
    ).resolves.toBeNull()

    const call = delegate.updateMany.mock.calls[0][0] as {
      where: Prisma.PartnerWhereInput
      data: Prisma.PartnerUncheckedUpdateManyInput
    }
    const rate = call.data.commission_rate as Prisma.Decimal

    expect(call.where).toEqual({ id: partnerId, company_id: 'outra-empresa' })
    expect(rate).toBeInstanceOf(Prisma.Decimal)
    expect(rate.toFixed(2)).toBe('20.00')
  })

  it('aplica o tenant e ignora company_id vindo dos filtros na listagem', async () => {
    delegate.findMany.mockResolvedValue([record])
    delegate.count.mockResolvedValue(1)

    const result = await repository.list(
      companyId,
      { active: true, type: 'medical' },
      0,
      20,
    )

    expect(result.total).toBe(1)
    expect(result.data[0].commission_rate).toBe('12.50')
    const listArgs = delegate.findMany.mock.calls[0][0] as Prisma.PartnerFindManyArgs

    expect(listArgs.where?.company_id).toBe(companyId)
    expect(listArgs.where?.active).toBe(true)
    expect(listArgs.where?.type).toBe('medical')
  })

  it('aplica o tenant tambem no soft delete', async () => {
    delegate.updateMany.mockResolvedValue({ count: 1 })

    await repository.softDelete(partnerId, companyId)

    const call = delegate.updateMany.mock.calls[0][0] as {
      where: Prisma.PartnerWhereInput
      data: Prisma.PartnerUncheckedUpdateManyInput
    }

    expect(call.where).toEqual({ id: partnerId, company_id: companyId })
    expect(call.data.active).toBe(false)
    expect(call.data.deleted_at).toBeInstanceOf(Date)
  })
})

describe('PartnerService', () => {
  const repository = {
    create: vi.fn(),
    findById: vi.fn(),
    findByUserId: vi.fn(),
    findByReferralCode: vi.fn(),
    update: vi.fn(),
    list: vi.fn(),
    softDelete: vi.fn(),
  }
  const audit = { log: vi.fn().mockResolvedValue(undefined) }
  let service: PartnerService

  const dto = { ...record, commission_rate: '12.50' }

  beforeEach(() => {
    vi.clearAllMocks()
    service = new PartnerService(repository as unknown as PartnerRepository, audit)
  })

  it('rejeita segundo cadastro para o mesmo usuario', async () => {
    repository.findByUserId.mockResolvedValue(dto)

    await expect(
      service.createPartner(userId, companyId, createInput),
    ).rejects.toBeInstanceOf(ConflictError)
    expect(repository.create).not.toHaveBeenCalled()
  })

  it('rejeita codigo de indicacao repetido na empresa', async () => {
    repository.findByUserId.mockResolvedValue(null)
    repository.findByReferralCode.mockResolvedValue(dto)

    await expect(
      service.createPartner(userId, companyId, createInput),
    ).rejects.toBeInstanceOf(ConflictError)
    expect(repository.findByReferralCode).toHaveBeenCalledWith('HEL-2026', companyId)
    expect(repository.create).not.toHaveBeenCalled()
  })

  it('cria e audita quando nao ha duplicidade', async () => {
    repository.findByUserId.mockResolvedValue(null)
    repository.findByReferralCode.mockResolvedValue(null)
    repository.create.mockResolvedValue(dto)

    await expect(service.createPartner(userId, companyId, createInput)).resolves.toEqual(dto)
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ companyId, userId, action: 'CREATE', entityId: partnerId }),
    )
  })

  it('nao atualiza parceiro de outra empresa', async () => {
    repository.findById.mockResolvedValue(null)

    await expect(
      service.updatePartner(userId, companyId, partnerId, { active: false }),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(repository.update).not.toHaveBeenCalled()
  })

  it('nao exclui parceiro de outra empresa', async () => {
    repository.findById.mockResolvedValue(null)

    await expect(
      service.deletePartner(userId, companyId, partnerId),
    ).rejects.toBeInstanceOf(NotFoundError)
    expect(repository.softDelete).not.toHaveBeenCalled()
  })

  it('exclui com o tenant do contexto autenticado', async () => {
    repository.findById.mockResolvedValue(dto)

    await service.deletePartner(userId, companyId, partnerId)

    expect(repository.softDelete).toHaveBeenCalledWith(partnerId, companyId)
  })
})
