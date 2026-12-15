import { Prisma, type FinancialTransaction, type PrismaClient, type TransactionStatus } from '@prisma/client'
import { prisma } from '@/config/database'
import { auditService as defaultAuditService } from '@/modules/audit/audit.service'
import { ConflictError, NotFoundError, ValidationError } from '@/shared/errors'
import { logger } from '@/shared/utils/logger'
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
import { asaasService, type AsaasService } from '../asaas/services/asaas.service'

type AuditLogger = Pick<typeof defaultAuditService, 'log'>
// Somente as operacoes de escrita no provedor usadas pelo ciclo de vida local.
// O webhook NUNCA passa por aqui para confirmar eventos: ele apenas reflete no
// banco algo que ja aconteceu no Asaas (sem estornar/cancelar de novo).
type PaymentGateway = Pick<AsaasService, 'refundPayment' | 'cancelPayment'>

export class FinancialService {
  constructor(
    private readonly repository: IFinancialRepository,
    private readonly auditService: AuditLogger = defaultAuditService,
    private readonly db: PrismaClient = prisma,
    private readonly payments: PaymentGateway = asaasService,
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

    // Reentrega idempotente de um estorno ja aplicado: nao chama o provedor
    // de novo (evita estorno duplo no Asaas).
    if (status === 'refunded' && transaction.status === 'refunded') {
      return toFinancialTransactionDto(transaction)
    }

    assertFinancialStatusTransition(transaction.status, status)

    // Estorno no provedor ANTES da escrita local: se o Asaas falhar, o banco
    // nao muda e a operacao pode ser repetida com seguranca.
    if (status === 'refunded' && transaction.asaas_id) {
      await this.payments.refundPayment(
        transaction.asaas_id,
        Number(new Prisma.Decimal(transaction.amount).toFixed(2)),
      )
    }

    // Cancelamento de cobranca ja emitida: cancela no provedor ANTES da escrita
    // local, para o cliente nao continuar sendo cobrado de uma transacao que o
    // sistema marcou como cancelada.
    if (status === 'cancelled' && transaction.asaas_id) {
      await this.payments.cancelPayment(transaction.asaas_id)
    }

    // paid_at é definido pelo servidor, nunca aceito do cliente.
    let paidAt: Date | null = null
    if (status === 'paid') {
      paidAt = transaction.paid_at ?? new Date()
    } else if (status === 'refunded') {
      // Ao estornar, preserva a data original do pagamento.
      paidAt = transaction.paid_at
    }

    const { record: updated, changed } = await this.applyStatusChange(transaction, status, paidAt)

    if (changed) {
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
    }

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
      await this.reconcileReservationPaid(tx, transaction.reservation_id, companyId)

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

  // ---------------------------------------------------------------------------
  // Ciclo de vida da cobranca (AUD-FIN-02/03/04/05)
  // ---------------------------------------------------------------------------

  // Confirma um estorno que JA aconteceu no provedor (PAYMENT_REFUNDED).
  // Nunca chama o Asaas aqui: chamar refundPayment neste caminho estornaria
  // duas vezes a mesma cobranca.
  async confirmRefund(
    asaasPaymentId: string,
    userId: string | null = null,
  ): Promise<FinancialTransactionDto> {
    const transaction = await this.repository.findByAsaasId(asaasPaymentId)
    if (!transaction) {
      throw new NotFoundError('Transação financeira')
    }
    if (transaction.status !== 'paid' && transaction.status !== 'refunded') {
      throw new ConflictError('Somente cobranças pagas podem ser estornadas.')
    }

    const companyId = transaction.company_id
    let refundedByThisCall = false

    const updated = await this.db.$transaction(async (tx) => {
      let current = transaction

      if (transaction.status !== 'refunded') {
        const result = await this.repository.updateStatus(
          transaction.id,
          companyId,
          'paid',
          'refunded',
          transaction.paid_at,
          tx,
        )
        if (result) {
          current = result
          refundedByThisCall = true
        } else {
          const concurrent = await this.repository.findById(transaction.id, companyId, tx)
          if (concurrent?.status !== 'refunded') {
            throw new ConflictError('A transação foi alterada concorrentemente.')
          }
          current = concurrent
        }
      }

      await this.markReservationRefunded(tx, transaction.reservation_id, companyId)
      return current
    })

    if (refundedByThisCall) {
      await this.auditService.log({
        userId,
        companyId,
        action: 'PAYMENT',
        entity: 'financial_transactions',
        entityId: transaction.id,
        oldValues: toFinancialTransactionDto(transaction),
        newValues: toFinancialTransactionDto(updated),
      })
    }

    return toFinancialTransactionDto(updated)
  }

  // PAYMENT_OVERDUE: a reserva fica vencida, mas a transacao NAO vira estado
  // terminal — um pagamento tardio continua podendo ser confirmado.
  async markOverdue(
    asaasPaymentId: string,
    userId: string | null = null,
  ): Promise<FinancialTransactionDto> {
    const transaction = await this.repository.findByAsaasId(asaasPaymentId)
    if (!transaction) {
      throw new NotFoundError('Transação financeira')
    }
    if (transaction.status !== 'pending' && transaction.status !== 'processing') {
      return toFinancialTransactionDto(transaction)
    }

    const companyId = transaction.company_id
    await this.db.$transaction(async (tx) => {
      const reservation = await tx.reservation.findFirst({
        where: { id: transaction.reservation_id, company_id: companyId },
        select: { id: true, status: true, payment_status: true },
      })
      if (!reservation) {
        throw new NotFoundError('Reserva')
      }

      if (reservation.status !== 'cancelled' && reservation.payment_status === 'pending') {
        await tx.reservation.updateMany({
          where: { id: reservation.id, company_id: companyId, payment_status: 'pending' },
          data: { payment_status: 'overdue' },
        })
      }

      await this.repository.updateMetadata(
        transaction.id,
        companyId,
        {
          ...this.metadataRecord(transaction.metadata),
          payment_overdue: true,
        },
        tx,
      )
    })

    await this.auditService.log({
      userId,
      companyId,
      action: 'PAYMENT',
      entity: 'financial_transactions',
      entityId: transaction.id,
      newValues: { event: 'PAYMENT_OVERDUE', asaasPaymentId },
    })

    return toFinancialTransactionDto(transaction)
  }

  // PAYMENT_DELETED: reflete a exclusao/cancelamento feito no provedor.
  // Cobranca paga ou estornada nao e reescrita: exige reconciliacao manual.
  async confirmChargeDeletion(
    asaasPaymentId: string,
    userId: string | null = null,
  ): Promise<FinancialTransactionDto> {
    const transaction = await this.repository.findByAsaasId(asaasPaymentId)
    if (!transaction) {
      throw new NotFoundError('Transação financeira')
    }
    if (transaction.status === 'cancelled') {
      return toFinancialTransactionDto(transaction)
    }
    if (transaction.status === 'paid' || transaction.status === 'refunded') {
      throw new ConflictError(
        'Cobrança paga ou estornada foi excluída no provedor e requer reconciliação.',
      )
    }

    const { record, changed } = await this.applyStatusChange(transaction, 'cancelled', null)

    if (changed) {
      await this.auditService.log({
        userId,
        companyId: transaction.company_id,
        action: 'PAYMENT',
        entity: 'financial_transactions',
        entityId: transaction.id,
        oldValues: toFinancialTransactionDto(transaction),
        newValues: toFinancialTransactionDto(record),
      })
    }

    return toFinancialTransactionDto(record)
  }

  // Chamado DEPOIS do cancelamento da reserva: cancela as cobrancas abertas no
  // provedor e no banco. Uma falha do Asaas nao desfaz o cancelamento, mas
  // fica registrada em metadata para reconciliacao (nunca escondida).
  async cancelChargesForReservation(
    userId: string,
    companyId: string,
    reservationId: string,
  ): Promise<void> {
    const charges = await this.repository.listChargesByStatus(reservationId, companyId, [
      'pending',
      'processing',
    ])

    for (const charge of charges) {
      if (charge.asaas_id) {
        try {
          await this.payments.cancelPayment(charge.asaas_id)
        } catch (error) {
          logger.error(
            {
              reservationId,
              transactionId: charge.id,
              asaasPaymentId: charge.asaas_id,
              message: error instanceof Error ? error.message : 'unknown error',
            },
            'Falha ao cancelar cobranca no Asaas; sinalizada para reconciliacao',
          )
          await this.repository.updateMetadata(charge.id, companyId, {
            ...this.metadataRecord(charge.metadata),
            requires_reconciliation: true,
            cancellation_error: error instanceof Error ? error.message : 'unknown error',
          })
          continue
        }
      }

      const updated = await this.repository.updateStatus(
        charge.id,
        companyId,
        charge.status,
        'cancelled',
        null,
      )
      if (updated) {
        await this.auditService.log({
          userId,
          companyId,
          action: 'PAYMENT',
          entity: 'financial_transactions',
          entityId: charge.id,
          oldValues: toFinancialTransactionDto(charge),
          newValues: toFinancialTransactionDto(updated),
        })
      }
    }
  }

  // CAS da transacao + reconciliacao da reserva na MESMA transacao de banco.
  private async applyStatusChange(
    transaction: FinancialTransaction,
    status: TransactionStatus,
    paidAt: Date | null,
  ): Promise<{ record: FinancialTransaction; changed: boolean }> {
    const companyId = transaction.company_id

    return this.db.$transaction(async (tx) => {
      const updated = await this.repository.updateStatus(
        transaction.id,
        companyId,
        transaction.status,
        status,
        paidAt,
        tx,
      )

      if (!updated) {
        const current = await this.repository.findById(transaction.id, companyId, tx)
        if (current?.status === status) {
          return { record: current, changed: false }
        }
        throw new ConflictError('A transação foi alterada concorrentemente.')
      }

      if (status === 'paid') {
        await this.reconcileReservationPaid(tx, transaction.reservation_id, companyId)
      } else if (status === 'refunded') {
        await this.markReservationRefunded(tx, transaction.reservation_id, companyId)
      }

      return { record: updated, changed: true }
    })
  }

  private async reconcileReservationPaid(
    tx: Prisma.TransactionClient,
    reservationId: string,
    companyId: string,
  ): Promise<void> {
    const reservation = await tx.reservation.findFirst({
      where: { id: reservationId, company_id: companyId },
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
      return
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
  }

  private async markReservationRefunded(
    tx: Prisma.TransactionClient,
    reservationId: string,
    companyId: string,
  ): Promise<void> {
    const reservation = await tx.reservation.findFirst({
      where: { id: reservationId, company_id: companyId },
      select: { id: true, status: true, payment_status: true },
    })
    if (!reservation) {
      throw new NotFoundError('Reserva')
    }
    if (reservation.payment_status === 'refunded') {
      return
    }

    const updated = await tx.reservation.updateMany({
      where: {
        id: reservation.id,
        company_id: companyId,
        payment_status: reservation.payment_status,
      },
      data: { payment_status: 'refunded' },
    })
    if (updated.count === 0) {
      throw new ConflictError('A reserva foi alterada concorrentemente.')
    }
  }

  private metadataRecord(value: Prisma.JsonValue): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return {}
    }
    return value as Record<string, unknown>
  }
}
