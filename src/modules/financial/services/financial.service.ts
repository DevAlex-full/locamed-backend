import { Prisma, type PrismaClient, type TransactionStatus } from '@prisma/client'
import { prisma } from '@/config/database'
import { auditService as defaultAuditService } from '@/modules/audit/audit.service'
import { ConflictError, NotFoundError, ValidationError } from '@/shared/errors'
import { buildPaginatedResult } from '@/shared/utils/pagination'
import type { PaginatedResult } from '@/shared/types/common'
import type { IFinancialRepository } from '../repositories/financial.repository'
import {
  toFinancialTransactionDto,
  type CreateFinancialTransactionData,
  type FinancialTransactionDto,
  type FinancialTransactionFilters,
} from '../financial.schema'
import { assertFinancialStatusTransition } from '../financial-status'

type AuditLogger = Pick<typeof defaultAuditService, 'log'>

export class FinancialService {
  constructor(
    private readonly repository: IFinancialRepository,
    private readonly auditService: AuditLogger = defaultAuditService,
    private readonly db: PrismaClient = prisma,
  ) {}

  async createTransaction(
    userId: string,
    companyId: string,
    data: CreateFinancialTransactionData,
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransactionDto> {
    const client = tx ?? this.db

    // A reserva deve pertencer à empresa do usuário autenticado.
    const reservation = await client.reservation.findFirst({
      where: { id: data.reservationId, company_id: companyId },
      select: { id: true },
    })
    if (!reservation) {
      throw new NotFoundError('Reserva')
    }

    // Regra de negócio: não criar segunda cobrança ativa para a mesma reserva.
    // Nota: a concorrência extrema seria resolvida com uma constraint no banco,
    // o que exigiria migration (fora do escopo autorizado nesta fase).
    if (data.type === 'charge') {
      const existingCharge = await this.repository.findActiveCharge(
        data.reservationId,
        companyId,
        tx,
      )
      if (existingCharge) {
        throw new ConflictError('Já existe uma cobrança ativa para esta reserva.')
      }
    }

    const transaction = await this.repository.create(
      {
        company_id: companyId,
        reservation_id: data.reservationId,
        type: data.type,
        amount: new Prisma.Decimal(data.amount),
        payment_method: data.paymentMethod,
        due_date: new Date(`${data.dueDate}T00:00:00.000Z`),
        description: data.description,
        metadata: data.metadata as Prisma.InputJsonValue,
        status: 'pending',
      },
      tx,
    )

    await this.auditService.log({
      userId,
      companyId,
      action: 'PAYMENT',
      entity: 'financial_transactions',
      entityId: transaction.id,
      newValues: toFinancialTransactionDto(transaction),
    })

    return toFinancialTransactionDto(transaction)
  }

  async listTransactions(
    companyId: string,
    filters: FinancialTransactionFilters,
    page: number,
    limit: number,
  ): Promise<PaginatedResult<FinancialTransactionDto>> {
    const result = await this.repository.list(companyId, filters, (page - 1) * limit, limit)

    return buildPaginatedResult(
      result.data.map(toFinancialTransactionDto),
      result.total,
      { page, limit },
    )
  }

  async updateTransactionStatus(
    userId: string,
    companyId: string,
    id: string,
    status: TransactionStatus,
    ip?: string | null,
    userAgent?: string | null,
  ): Promise<FinancialTransactionDto> {
    const transaction = await this.repository.findById(id, companyId)
    if (!transaction) {
      throw new NotFoundError('Transação financeira')
    }

    assertFinancialStatusTransition(transaction.status, status)

    // paid_at é definido pelo servidor, nunca aceito do cliente.
    let paidAt: Date | null = null
    if (status === 'paid') {
      paidAt = transaction.paid_at ?? new Date()
    } else if (status === 'refunded') {
      // Ao estornar, preserva a data original do pagamento.
      paidAt = transaction.paid_at
    }

    const updated = await this.repository.updateStatus(
      id,
      companyId,
      transaction.status,
      status,
      paidAt,
    )

    if (!updated) {
      // Compare-and-set perdeu a corrida: outra requisição mudou o status.
      const current = await this.repository.findById(id, companyId)
      if (current?.status === status) {
        return toFinancialTransactionDto(current)
      }
      throw new ConflictError('A transação foi alterada concorrentemente.')
    }

    await this.auditService.log({
      userId,
      companyId,
      action: 'PAYMENT',
      entity: 'financial_transactions',
      entityId: id,
      oldValues: toFinancialTransactionDto(transaction),
      newValues: toFinancialTransactionDto(updated),
      ip: ip ?? null,
      userAgent: userAgent ?? null,
    })

    return toFinancialTransactionDto(updated)
  }

  async confirmPayment(
    asaasPaymentId: string,
    amount: string,
    userId: string | null = null,
    ip?: string | null,
    userAgent?: string | null,
  ): Promise<FinancialTransactionDto> {
    // Resolve pela chave externa Asaas — não pelo UUID interno.
    const transaction = await this.repository.findByAsaasId(asaasPaymentId)
    if (!transaction) {
      throw new NotFoundError('Transação financeira')
    }

    let receivedAmount: Prisma.Decimal
    try {
      receivedAmount = new Prisma.Decimal(amount)
    } catch {
      throw new ValidationError('Valor do pagamento inválido.')
    }
    if (!receivedAmount.isFinite() || !receivedAmount.gt(0)) {
      throw new ValidationError('Valor do pagamento inválido.')
    }
    if (!receivedAmount.equals(new Prisma.Decimal(transaction.amount))) {
      throw new ValidationError('Valor do pagamento diverge do valor da transação.')
    }

    if (transaction.status !== 'paid') {
      assertFinancialStatusTransition(transaction.status, 'paid')
    }

    const companyId = transaction.company_id
    let confirmedByThisCall = false

    const updated = await this.db.$transaction(async (tx) => {
      let current = transaction

      if (transaction.status !== 'paid') {
        const result = await this.repository.updateStatus(
          transaction.id,
          companyId,
          transaction.status,
          'paid',
          new Date(),
          tx,
        )
        if (result) {
          current = result
          confirmedByThisCall = true
        } else {
          const concurrent = await this.repository.findById(transaction.id, companyId, tx)
          if (concurrent?.status !== 'paid') {
            throw new ConflictError('A transação foi alterada concorrentemente.')
          }
          current = concurrent
        }
      }

      // Mesmo quando a transação já está paga, reconcilia a reserva. Isso cobre
      // uma marcação manual anterior e reentregas que encontraram a reserva
      // ainda pendente, sem regravar uma reserva já sincronizada.
      const reservation = await tx.reservation.findFirst({
        where: { id: transaction.reservation_id, company_id: companyId },
        select: { id: true, status: true, payment_status: true },
      })
      if (!reservation) {
        throw new NotFoundError('Reserva')
      }
      if (reservation.status === 'cancelled') {
        throw new ConflictError('Não é possível confirmar o pagamento de uma reserva cancelada.')
      }

      const nextStatus = reservation.status === 'pending' ? 'confirmed' : reservation.status
      if (reservation.payment_status === 'paid' && nextStatus === reservation.status) {
        return current
      }

      // Compare-and-set: se um cancelamento ou outra mudança vencer a corrida,
      // aborta a transação em vez de sobrescrever o estado mais recente.
      const reconciled = await tx.reservation.updateMany({
        where: { id: reservation.id, company_id: companyId, status: reservation.status },
        data: {
          payment_status: 'paid',
          ...(reservation.status === 'pending' ? { status: 'confirmed' as const } : {}),
        },
      })
      if (reconciled.count === 0) {
        throw new ConflictError('A reserva foi alterada concorrentemente.')
      }

      return current
    })

    // Reentregas e corridas perdidas não geram uma nova confirmação financeira.
    if (confirmedByThisCall) {
      await this.auditService.log({
        userId: userId ?? null,
        companyId,
        action: 'PAYMENT',
        entity: 'financial_transactions',
        entityId: transaction.id,
        newValues: toFinancialTransactionDto(updated),
        ip: ip ?? null,
        userAgent: userAgent ?? null,
      })
    }

    return toFinancialTransactionDto(updated)
  }
}
