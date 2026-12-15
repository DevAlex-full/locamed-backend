import { randomUUID } from 'node:crypto'
import { Prisma, type Client, type FinancialTransaction, type PrismaClient, type Reservation } from '@prisma/client'
import { prisma } from '@/config/database'
import { auditService as defaultAuditService } from '@/modules/audit/audit.service'
import { ConflictError, NotFoundError, ValidationError } from '@/shared/errors'
import { logger } from '@/shared/utils/logger'
import { toFinancialTransactionDto } from '../../financial.schema'
import type { FinancialTransactionDto } from '../../financial.schema'
import type { AsaasCustomer, AsaasPaymentResponse } from '../types/asaas.types'
import { AsaasService, asaasService } from './asaas.service'

type AuditLogger = Pick<typeof defaultAuditService, 'log'>
type AsaasGateway = Pick<
  AsaasService,
  'createCustomer' | 'initiatePayment' | 'findPaymentByExternalReference'
>
type ReservationWithClient = Reservation & { client: Client }

// Emissao de cobranca no Asaas para uma transacao financeira ja persistida.
//
// Decisoes de arquitetura (AUD-FIN-01):
// 1. A emissao e RESERVADA no banco antes de qualquer HTTP: updateMany com
//    status anterior esperado (pending/failed) grava processing + token de
//    tentativa. Duas requisicoes concorrentes nao passam as duas dessa etapa,
//    logo no maximo uma chama o provedor.
// 2. Estados finais (paid/cancelled/refunded) nunca voltam para processing.
// 3. O externalReference enviado ao Asaas e o id da transacao: se a resposta
//    se perder (timeout), a tentativa seguinte ADOTA a cobranca ja criada em
//    vez de emitir outra.
// 4. asaas_id e reservation.asaas_charge_id sao gravados na MESMA transacao,
//    condicionados ao token da tentativa — resposta tardia nao sobrescreve
//    outra tentativa.
// 5. Qualquer cobranca criada no provedor que nao consiga ser vinculada fica
//    sinalizada em metadata (requires_reconciliation + orphan_asaas_payment_id)
//    para reconciliacao, em vez de desaparecer silenciosamente.
export class AsaasChargeService {
  constructor(
    private readonly db: PrismaClient = prisma,
    private readonly asaas: AsaasGateway = asaasService,
    private readonly auditService: AuditLogger = defaultAuditService,
  ) {}

  async createChargeForTransaction(
    userId: string,
    companyId: string,
    transactionId: string,
  ): Promise<FinancialTransactionDto> {
    const transaction = await this.db.financialTransaction.findFirst({
      where: { id: transactionId, company_id: companyId },
    })
    if (!transaction) {
      throw new NotFoundError('Transação financeira')
    }
    if (transaction.type !== 'charge') {
      throw new ValidationError('Somente transacoes do tipo cobranca podem ser emitidas no Asaas.')
    }

    // Idempotencia: a cobranca externa ja existe, nao emitir outra.
    if (transaction.asaas_id) {
      return toFinancialTransactionDto(transaction)
    }

    if (transaction.status === 'paid' || transaction.status === 'cancelled' || transaction.status === 'refunded') {
      throw new ConflictError('Transação em estado final não pode gerar nova cobrança.')
    }

    const reservation = await this.db.reservation.findFirst({
      where: { id: transaction.reservation_id, company_id: companyId },
      include: { client: true },
    })
    if (!reservation) {
      throw new NotFoundError('Reserva')
    }
    if (reservation.status === 'cancelled') {
      throw new ConflictError('Não é possível emitir cobrança para uma reserva cancelada.')
    }

    // 1. Reservar a emissao ANTES de qualquer chamada de rede.
    const attempt = randomUUID()
    const claimed = await this.db.financialTransaction.updateMany({
      where: {
        id: transactionId,
        company_id: companyId,
        asaas_id: null,
        status: { in: ['pending', 'failed'] },
      },
      data: { status: 'processing', charge_attempt_id: attempt },
    })

    if (claimed.count === 0) {
      const current = await this.mustGet(transactionId, companyId)
      if (current.asaas_id) {
        return toFinancialTransactionDto(current)
      }
      if (current.status === 'processing') {
        throw new ConflictError('Já existe uma emissão de cobrança em andamento para esta transação.')
      }
      throw new ConflictError('O estado atual da transação não permite emitir cobrança.')
    }

    // 2. Obter a cobranca no provedor (recuperando uma ja existente, se houver).
    let payment: AsaasPaymentResponse
    try {
      payment = await this.obtainPayment(transaction, reservation)
    } catch (error) {
      await this.markAttemptFailed(transaction, attempt, error)
      throw error
    }

    // 3. Persistir identificador e vinculo com a reserva de forma atomica.
    try {
      await this.persistPayment(transactionId, companyId, reservation, payment, attempt)
    } catch (error) {
      await this.flagForReconciliation(transaction, payment.id, error)
      throw error instanceof ConflictError
        ? error
        : new ConflictError('Não foi possível vincular a cobrança emitida; ela foi sinalizada para reconciliação.')
    }

    const current = await this.mustGet(transactionId, companyId)

    await this.auditService.log({
      userId,
      companyId,
      action: 'PAYMENT',
      entity: 'financial_transactions',
      entityId: transactionId,
      oldValues: toFinancialTransactionDto(transaction),
      newValues: toFinancialTransactionDto(current),
    })

    return toFinancialTransactionDto(current)
  }

  private async obtainPayment(
    transaction: FinancialTransaction,
    reservation: ReservationWithClient,
  ): Promise<AsaasPaymentResponse> {
    // Recuperacao de resposta tardia: a cobranca desta transacao ja pode ter
    // sido criada por uma tentativa anterior cuja resposta se perdeu.
    const existing = await this.asaas.findPaymentByExternalReference(transaction.id)
    if (existing) {
      return existing
    }

    const customerId = await this.ensureScopedCustomer(reservation)

    return this.asaas.initiatePayment(
      customerId,
      Number(new Prisma.Decimal(transaction.amount).toFixed(2)),
      transaction.due_date,
      transaction.description,
      transaction.id,
    )
  }

  // AUD-FIN-05: o cliente do Asaas e vinculado ao cadastro local. Buscar por
  // CPF/CNPJ reaproveitaria o paciente de outra empresa; aqui cada cadastro tem
  // o seu proprio cliente no provedor, com externalReference = client.id.
  private async ensureScopedCustomer(reservation: ReservationWithClient): Promise<string> {
    const client = reservation.client
    if (client.asaas_customer_id) {
      return client.asaas_customer_id
    }

    const customer: AsaasCustomer = {
      name: client.name,
      cpfCnpj: client.cpf,
      email: client.email ?? undefined,
      phone: client.phone,
      address: client.address ?? undefined,
      city: client.city ?? undefined,
      state: client.state ?? undefined,
      zipCode: client.zip_code ?? undefined,
      externalReference: client.id,
    }

    const created = await this.asaas.createCustomer(customer)

    // Compare-and-set: se outra requisicao vinculou o cliente primeiro, adota o
    // identificador vencedor em vez de manter dois clientes ativos por cadastro.
    const claimed = await this.db.client.updateMany({
      where: { id: client.id, company_id: reservation.company_id, asaas_customer_id: null },
      data: { asaas_customer_id: created.id },
    })
    if (claimed.count === 1) {
      return created.id
    }

    const current = await this.db.client.findFirst({
      where: { id: client.id, company_id: reservation.company_id },
      select: { asaas_customer_id: true },
    })
    return current?.asaas_customer_id ?? created.id
  }

  private async persistPayment(
    transactionId: string,
    companyId: string,
    reservation: ReservationWithClient,
    payment: AsaasPaymentResponse,
    attempt: string,
  ): Promise<void> {
    const paymentLink = payment.paymentUrl ?? payment.invoiceUrl ?? null

    await this.db.$transaction(async (tx) => {
      const persisted = await tx.financialTransaction.updateMany({
        where: {
          id: transactionId,
          company_id: companyId,
          asaas_id: null,
          charge_attempt_id: attempt,
        },
        data: { asaas_id: payment.id, asaas_link: paymentLink, status: 'processing' },
      })

      if (persisted.count !== 1) {
        const concurrent = await tx.financialTransaction.findFirst({
          where: { id: transactionId, company_id: companyId },
          select: { asaas_id: true },
        })
        if (concurrent?.asaas_id === payment.id) {
          // Mesma cobranca ja gravada pela outra requisicao: nada a fazer.
          return
        }
        throw new ConflictError('A transação foi alterada concorrentemente durante a emissão da cobrança.')
      }

      const linked = await tx.reservation.updateMany({
        where: {
          id: reservation.id,
          company_id: companyId,
          OR: [{ asaas_charge_id: null }, { asaas_charge_id: payment.id }],
        },
        data: { asaas_charge_id: payment.id },
      })
      if (linked.count !== 1) {
        throw new ConflictError('A reserva já possui outra cobrança vinculada.')
      }
    })
  }

  private async markAttemptFailed(
    transaction: FinancialTransaction,
    attempt: string,
    error: unknown,
  ): Promise<void> {
    // A tentativa fica como falha recuperavel: a proxima chamada pode reservar
    // novamente (status failed) e vai recuperar pelo externalReference qualquer
    // cobranca que o provedor tenha criado apesar do erro/timeout.
    await this.db.financialTransaction.updateMany({
      where: {
        id: transaction.id,
        company_id: transaction.company_id,
        charge_attempt_id: attempt,
        asaas_id: null,
      },
      data: {
        status: 'failed',
        metadata: {
          ...this.metadataRecord(transaction.metadata),
          charge_error: error instanceof Error ? error.message : 'unknown error',
          charge_attempt_id: attempt,
          requires_reconciliation: true,
        },
      },
    })
  }

  private async flagForReconciliation(
    transaction: FinancialTransaction,
    paymentId: string,
    cause: unknown,
  ): Promise<void> {
    // Nunca esconder uma cobranca criada no provedor: registra o identificador
    // orfao para reconciliacao manual/automatizada.
    try {
      await this.db.financialTransaction.updateMany({
        where: { id: transaction.id, company_id: transaction.company_id },
        data: {
          metadata: {
            ...this.metadataRecord(transaction.metadata),
            requires_reconciliation: true,
            orphan_asaas_payment_id: paymentId,
          },
        },
      })
    } catch (flagError) {
      logger.error(
        {
          transactionId: transaction.id,
          orphanAsaasPaymentId: paymentId,
          cause: cause instanceof Error ? cause.message : 'unknown error',
          flagError: flagError instanceof Error ? flagError.message : 'unknown error',
        },
        'Falha ao sinalizar cobranca orfa para reconciliacao',
      )
    }
  }

  private async mustGet(id: string, companyId: string): Promise<FinancialTransaction> {
    const current = await this.db.financialTransaction.findFirst({
      where: { id, company_id: companyId },
    })
    if (!current) {
      throw new NotFoundError('Transação financeira')
    }
    return current
  }

  private metadataRecord(value: Prisma.JsonValue): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return {}
    }
    return value as Record<string, unknown>
  }
}
