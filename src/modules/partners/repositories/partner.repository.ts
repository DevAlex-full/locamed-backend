import { Prisma, type Partner, type PrismaClient } from '@prisma/client'
import { buildScopedWhere } from '@/shared/utils/filters'
import type { CreatePartnerData, PartnerDto, UpdatePartnerData } from '../partner.schema'
import { DEFAULT_COMMISSION_RATE } from '../partner.schema'

// =============================================================================
// Repositorio de parceiros
// =============================================================================
//
// Usa o Prisma singleton injetado e nunca aceita `company_id` de fora: o
// filtro de tenant e aplicado por `buildScopedWhere`, que ignora qualquer
// tentativa de sobrescreve-lo via filtros.
// =============================================================================

function mapToDto(partner: Partner): PartnerDto {
  return {
    id: partner.id,
    company_id: partner.company_id,
    user_id: partner.user_id,
    type: partner.type,
    name: partner.name,
    specialty: partner.specialty,
    referral_code: partner.referral_code,
    commission_rate: partner.commission_rate.toFixed(2),
    active: partner.active,
    deleted_at: partner.deleted_at,
    created_at: partner.created_at,
    updated_at: partner.updated_at,
  }
}

export class PartnerRepository {
  constructor(private readonly db: PrismaClient | Prisma.TransactionClient) {}

  async create(
    companyId: string,
    userId: string,
    data: CreatePartnerData,
  ): Promise<PartnerDto> {
    const partner = await this.db.partner.create({
      data: {
        company_id: companyId,
        user_id: userId,
        name: data.name,
        type: data.type,
        specialty: data.specialty,
        referral_code: data.referral_code,
        commission_rate: new Prisma.Decimal(DEFAULT_COMMISSION_RATE),
        active: data.active ?? true,
      },
    })

    return mapToDto(partner)
  }

  async findById(id: string, companyId: string): Promise<PartnerDto | null> {
    const partner = await this.db.partner.findFirst({
      where: { id, company_id: companyId, deleted_at: null },
    })
    return partner ? mapToDto(partner) : null
  }

  async findByUserId(userId: string): Promise<PartnerDto | null> {
    const partner = await this.db.partner.findFirst({
      where: { user_id: userId, deleted_at: null },
    })
    return partner ? mapToDto(partner) : null
  }

  async findByReferralCode(code: string, companyId: string): Promise<PartnerDto | null> {
    const partner = await this.db.partner.findFirst({
      where: { referral_code: code, company_id: companyId, deleted_at: null },
    })
    return partner ? mapToDto(partner) : null
  }

  async update(
    id: string,
    companyId: string,
    data: UpdatePartnerData,
  ): Promise<PartnerDto | null> {
    // updateMany com `company_id` no WHERE: o tenant e parte da escrita,
    // nao apenas de uma checagem anterior no service.
    const updated = await this.db.partner.updateMany({
      where: { id, company_id: companyId },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.type !== undefined && { type: data.type }),
        ...(data.specialty !== undefined && { specialty: data.specialty }),
        ...(data.referral_code !== undefined && { referral_code: data.referral_code }),
        ...(data.commission_rate !== undefined && {
          commission_rate: new Prisma.Decimal(data.commission_rate),
        }),
        ...(data.active !== undefined && { active: data.active }),
      },
    })

    if (updated.count === 0) return null
    return this.findById(id, companyId)
  }

  async list(
    companyId: string,
    filters: { active?: boolean; type?: 'medical' | 'clinic' },
    skip: number,
    take: number,
  ): Promise<{ data: PartnerDto[]; total: number }> {
    const where = buildScopedWhere<Prisma.PartnerWhereInput>(
      companyId,
      { deleted_at: null },
      {
        ...(filters.active !== undefined && { active: filters.active }),
        ...(filters.type !== undefined && { type: filters.type }),
      },
    )

    const [data, total] = await Promise.all([
      this.db.partner.findMany({ where, skip, take, orderBy: { name: 'asc' } }),
      this.db.partner.count({ where }),
    ])

    return { data: data.map(mapToDto), total }
  }

  async softDelete(id: string, companyId: string): Promise<void> {
    // updateMany com `company_id` no WHERE: o tenant e parte da escrita,
    // nao apenas de uma checagem anterior no service.
    await this.db.partner.updateMany({
      where: { id, company_id: companyId },
      data: { active: false, deleted_at: new Date() },
    })
  }
}
