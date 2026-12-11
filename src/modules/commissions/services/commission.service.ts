import { Prisma } from '@prisma/client'
import { prisma } from '@/config/database'
import { ConflictError, NotFoundError } from '@/shared/errors'
import type { PaginatedResult } from '@/shared/types/common'
import { auditService as defaultAuditService } from '@/modules/audit/audit.service'
import { calculateCommissionAmount } from '../commission.calc'
import type { CommissionRepository } from '../repositories/commission.repository'
import type {
  CommissionDto,
  CreateCommissionData,
  ListCommissionQuery,
} from '../commission.schema'

// =============================================================================
// Servico de comissoes
// =============================================================================
//
// Regras:
//   1. Parceiro e reserva precisam pertencer a empresa autenticada (404 caso
//      contrario — nenhum vinculo cruzado entre tenants).
//   2. O valor e calculado no backend: final_amount * commission_rate / 100,
//      com Decimal, nunca informado pelo cliente.
//   3. Existe no maximo uma comissao por reserva.
//   4. O pagamento grava `status = paid` e `paid_at`, com auditoria.
// =============================================================================

export class CommissionService {
  constructor(
    private readonly repository: CommissionRepository,
    private readonly audit = defaultAuditService,
  ) {}

  async calculateAndCreate(
    userId: string,
    companyId: string,
    data: CreateCommissionData,
  ): Promise<CommissionDto> {
    const [partner, reservation, existing] = await Promise.all([
      prisma.partner.findFirst({
        where: {
          id: data.partnerId,
          company_id: companyId,
          active: true,
          deleted_at: null,
        },
      }),
      prisma.reservation.findFirst({
        where: { id: data.reservationId, company_id: companyId, deleted_at: null },
      }),
      this.repository.findByReservation(data.reservationId, companyId),
    ])

    if (!partner) throw new NotFoundError('Parceiro')
    if (!reservation) throw new NotFoundError('Reserva')
    if (existing) {
      throw new ConflictError('Ja existe uma comissao registrada para esta reserva.')
    }

    const amount = calculateCommissionAmount(
      reservation.final_amount,
      partner.commission_rate,
    )

    const commission = await this.repository.create(companyId, {
      partner_id: partner.id,
      reservation_id: reservation.id,
      amount: new Prisma.Decimal(amount),
      percentage: partner.commission_rate,
      notes: data.notes,
    })

    await this.audit.log({
      userId,
      companyId,
      action: 'CREATE',
      entity: 'Commission',
      entityId: commission.id,
      newValues: {
        reservation_id: commission.reservation_id,
        partner_id: commission.partner_id,
        amount: commission.amount,
        percentage: commission.percentage,
      },
    })

    return commission
  }

  async markAsPaid(
    userId: string,
    companyId: string,
    id: string,
    paymentDate: Date,
  ): Promise<CommissionDto> {
    const existing = await this.repository.findById(id, companyId)
    if (!existing) throw new NotFoundError('Comissao')
    if (existing.status === 'paid') {
      throw new ConflictError('Esta comissao ja foi paga.')
    }
    if (existing.status === 'cancelled') {
      throw new ConflictError('Uma comissao cancelada nao pode ser paga.')
    }

    const commission = await this.repository.markAsPaid(
      id,
      companyId,
      paymentDate,
      existing.status,
    )
    // O registro existia, mas outro processo mudou o status antes da escrita.
    if (!commission) {
      throw new ConflictError('A comissao foi alterada concorrentemente.')
    }

    await this.audit.log({
      userId,
      companyId,
      action: 'PAYMENT',
      entity: 'Commission',
      entityId: id,
      newValues: { status: 'paid', paid_at: paymentDate.toISOString() },
    })

    return commission
  }

  async listByCompany(
    companyId: string,
    query: ListCommissionQuery,
  ): Promise<PaginatedResult<CommissionDto>> {
    const { data, total } = await this.repository.listByCompany(
      companyId,
      { status: query.status, partnerId: query.partnerId },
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
}
