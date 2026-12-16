import { ConflictError, NotFoundError } from '@/shared/errors'
import type { PaginatedResult } from '@/shared/types/common'
import { auditService as defaultAuditService } from '@/modules/audit/audit.service'
import type { PartnerRepository } from '../repositories/partner.repository'
import type {
  CreatePartnerData,
  ListPartnerQuery,
  PartnerDto,
  UpdatePartnerData,
} from '../partner.schema'

// =============================================================================
// Servico de parceiros
// =============================================================================
//
// O parceiro pertence ao usuario autenticado e a empresa dele. Um mesmo
// usuario nao pode ter dois cadastros de parceiro, e o codigo de indicacao
// nao pode se repetir dentro da empresa.
// =============================================================================

export class PartnerService {
  constructor(
    private readonly repository: PartnerRepository,
    private readonly audit = defaultAuditService,
  ) {}

  async createPartner(
    userId: string,
    companyId: string,
    data: CreatePartnerData,
  ): Promise<PartnerDto> {
    const existingForUser = await this.repository.findByUserId(userId)
    if (existingForUser) {
      throw new ConflictError('Este usuario ja possui um cadastro de parceiro.')
    }

    const existingCode = await this.repository.findByReferralCode(
      data.referral_code,
      companyId,
    )
    if (existingCode) {
      throw new ConflictError('Este codigo de indicacao ja esta em uso na empresa.')
    }

    const partner = await this.repository.create(companyId, userId, data)

    await this.audit.log({
      userId,
      companyId,
      action: 'CREATE',
      entity: 'Partner',
      entityId: partner.id,
      newValues: { name: partner.name, referral_code: partner.referral_code },
    })

    return partner
  }

  async updatePartner(
    userId: string,
    companyId: string,
    id: string,
    data: UpdatePartnerData,
  ): Promise<PartnerDto> {
    const existing = await this.repository.findById(id, companyId)
    if (!existing) throw new NotFoundError('Parceiro')

    const partner = await this.repository.update(id, companyId, data)
    if (!partner) throw new NotFoundError('Parceiro')

    await this.audit.log({
      userId,
      companyId,
      action: 'UPDATE',
      entity: 'Partner',
      entityId: id,
      // Preserva a taxa anterior quando houver reajuste comercial.
      oldValues:
        data.commission_rate !== undefined
          ? { commission_rate: existing.commission_rate }
          : undefined,
      newValues: data,
    })

    return partner
  }

  async listPartners(
    companyId: string,
    query: ListPartnerQuery,
  ): Promise<PaginatedResult<PartnerDto>> {
    const { data, total } = await this.repository.list(
      companyId,
      { active: query.active, type: query.type },
      (query.page - 1) * query.limit,
      query.limit,
    )

    return {
      data,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    }
  }

  async deletePartner(userId: string, companyId: string, id: string): Promise<void> {
    const existing = await this.repository.findById(id, companyId)
    if (!existing) throw new NotFoundError('Parceiro')

    await this.repository.softDelete(id, companyId)

    await this.audit.log({
      userId,
      companyId,
      action: 'DELETE',
      entity: 'Partner',
      entityId: id,
    })
  }
}
