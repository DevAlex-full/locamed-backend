import type { Commission, Prisma, PrismaClient } from '@prisma/client'
import { buildScopedWhere } from '@/shared/utils/filters'
import type { CommissionDto, CommissionStatusEnum } from '../commission.schema'
import type { z } from 'zod'

// =============================================================================
// Repositorio de comissoes
// =============================================================================
//
// - Prisma singleton injetado (nenhum PrismaClient proprio).
// - `company_id` aplicado por buildScopedWhere em toda listagem.
// - `amount` e `percentage` sao Decimal no banco e strings decimais na API.
// - Nao existe campo `payment_date`: o modelo usa `paid_at`.
// =============================================================================

function mapToDto(commission: Commission): CommissionDto {
  return {
    id: commission.id,
    company_id: commission.company_id,
    partner_id: commission.partner_id,
    reservation_id: commission.reservation_id,
    amount: commission.amount.toFixed(2),
    percentage: commission.percentage.toFixed(2),
    status: commission.status,
    paid_at: commission.paid_at,
    notes: commission.notes,
    created_at: commission.created_at,
    updated_at: commission.updated_at,
  }
}

export interface CreateCommissionRecord {
  partner_id: string
  reservation_id: string
  amount: Prisma.Decimal
  percentage: Prisma.Decimal
  notes?: string
}

export class CommissionRepository {
  constructor(private readonly db: PrismaClient | Prisma.TransactionClient) {}

  async create(companyId: string, data: CreateCommissionRecord): Promise<CommissionDto> {
    const commission = await this.db.commission.create({
      data: {
        company_id: companyId,
        partner_id: data.partner_id,
        reservation_id: data.reservation_id,
        amount: data.amount,
        percentage: data.percentage,
        notes: data.notes,
      },
    })

    return mapToDto(commission)
  }

  async findById(id: string, companyId: string): Promise<CommissionDto | null> {
    const commission = await this.db.commission.findFirst({
      where: { id, company_id: companyId },
    })
    return commission ? mapToDto(commission) : null
  }

  async findByReservation(
    reservationId: string,
    companyId: string,
  ): Promise<CommissionDto | null> {
    const commission = await this.db.commission.findFirst({
      where: { reservation_id: reservationId, company_id: companyId },
    })
    return commission ? mapToDto(commission) : null
  }

  async listByCompany(
    companyId: string,
    filters: { status?: z.infer<typeof CommissionStatusEnum>; partnerId?: string },
    skip: number,
    take: number,
  ): Promise<{ data: CommissionDto[]; total: number }> {
    const where = buildScopedWhere<Prisma.CommissionWhereInput>(companyId, {}, {
      ...(filters.status !== undefined && { status: filters.status }),
      ...(filters.partnerId !== undefined && { partner_id: filters.partnerId }),
    })

    const [data, total] = await Promise.all([
      this.db.commission.findMany({ where, skip, take, orderBy: { created_at: 'desc' } }),
      this.db.commission.count({ where }),
    ])

    return { data: data.map(mapToDto), total }
  }

  async markAsPaid(
    id: string,
    companyId: string,
    paidAt: Date,
    fromStatus: Commission['status'],
  ): Promise<CommissionDto | null> {
    // Compare-and-set: o status anterior entra no WHERE para que dois
    // pagamentos concorrentes nao gravem `paid` duas vezes.
    const updated = await this.db.commission.updateMany({
      where: { id, company_id: companyId, status: fromStatus },
      data: { status: 'paid', paid_at: paidAt },
    })

    if (updated.count === 0) return null
    return this.findById(id, companyId)
  }
}
