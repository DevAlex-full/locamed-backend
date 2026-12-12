import { Prisma, type PrismaClient } from '@prisma/client'
import { prisma } from '@/config/database'
import { auditService as defaultAuditService } from '@/modules/audit/audit.service'
import { ConflictError, NotFoundError, ValidationError } from '@/shared/errors'
import { toFinancialTransactionDto } from '../../financial.schema'
import type { FinancialTransactionDto } from '../../financial.schema'
import type { AsaasCustomer } from '../types/asaas.types'
import { AsaasService, asaasService } from './asaas.service'

type AuditLogger = Pick<typeof defaultAuditService, 'log'>
type AsaasGateway = Pick<AsaasService, 'ensureCustomer' | 'initiatePayment'>

// Emissao de cobranca no Asaas para uma transacao financeira ja persistida.
//
// Decisao de arquitetura: a chamada HTTP ao provedor acontece FORA de qualquer
// transacao de banco. O fluxo e disparado por endpoint proprio apos a reserva e
// o lancamento estarem commitados, evitando segurar locks durante a rede.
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

    // Idempotencia: a cobranca externa ja existe, nao emitir outra.
    if (transaction.asaas_id) {
      return toFinancialTransactionDto(transaction)
    }

    if (transaction.type !== 'charge') {
      throw new ValidationError('Somente transacoes do tipo cobranca podem ser emitidas no Asaas.')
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

    const customer: AsaasCustomer = {
      name: reservation.client.name,
      cpfCnpj: reservation.client.cpf,
      email: reservation.client.email ?? undefined,
      phone: reservation.client.phone,
      address: reservation.client.address ?? undefined,
      city: reservation.client.city ?? undefined,
      state: reservation.client.state ?? undefined,
      zipCode: reservation.client.zip_code ?? undefined,
    }

    const asaasCustomer = await this.asaas.ensureCustomer(customer)
    const payment = await this.asaas.initiatePayment(
      asaasCustomer.id,
      Number(new Prisma.Decimal(transaction.amount).toFixed(2)),
      transaction.due_date,
      transaction.description,
    )

    const paymentLink = payment.paymentUrl ?? payment.invoiceUrl ?? null

    // Compare-and-set: se outra requisicao gravou o identificador primeiro,
    // nao sobrescreve. A transacao devolvida e a que esta persistida.
    const claimed = await this.db.financialTransaction.updateMany({
      where: { id: transactionId, company_id: companyId, asaas_id: null },
      data: {
        asaas_id: payment.id,
        asaas_link: paymentLink,
        status: 'processing',
      },
    })

    if (claimed.count === 1) {
      await this.db.reservation.updateMany({
        where: { id: reservation.id, company_id: companyId },
        data: { asaas_charge_id: payment.id },
      })
    }

    const current = await this.db.financialTransaction.findFirst({
      where: { id: transactionId, company_id: companyId },
    })
    if (!current) {
      throw new NotFoundError('Transação financeira')
    }

    if (claimed.count === 1) {
      await this.auditService.log({
        userId,
        companyId,
        action: 'PAYMENT',
        entity: 'financial_transactions',
        entityId: transactionId,
        oldValues: toFinancialTransactionDto(transaction),
        newValues: toFinancialTransactionDto(current),
      })
    }

    return toFinancialTransactionDto(current)
  }
}
