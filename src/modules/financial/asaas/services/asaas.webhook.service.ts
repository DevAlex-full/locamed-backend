import { timingSafeEqual } from 'node:crypto'
import type { Prisma, WebhookEvent } from '@prisma/client'
import { env } from '@/config/env'
import { ConflictError, NotFoundError } from '@/shared/errors'
import { auditService as defaultAuditService } from '@/modules/audit/audit.service'
import type { FinancialTransactionDto } from '@/modules/financial/financial.schema'
import { FinancialService } from '../../services/financial.service'
import type { AsaasWebhookPayload } from '../types/asaas.types'
import {
  AsaasWebhookRepository,
  WEBHOOK_STALE_AFTER_MS,
  type WebhookEventStore,
} from '../repositories/asaas.webhook.repository'

type AuditLogger = Pick<typeof defaultAuditService, 'log'>

export type AsaasWebhookProcessResult =
  | { status: 'processed' }
  | { status: 'duplicate' }
  | { status: 'ignored'; reason: 'unknown_transaction' | 'unsupported_event' | 'business_conflict' }

type PaymentEvent = NonNullable<AsaasWebhookPayload['payment']>
type PaymentHandler = (
  payment: PaymentEvent,
  userId: string | null,
) => Promise<FinancialTransactionDto>

export class AsaasWebhookService {
  constructor(
    private readonly financialService: FinancialService,
    private readonly auditService: AuditLogger = defaultAuditService,
    private readonly events: WebhookEventStore = new AsaasWebhookRepository(),
  ) {}

  isConfigured(): boolean {
    return Boolean(env.ASAAS_WEBHOOK_TOKEN)
  }

  validateToken(token: string | undefined): boolean {
    const secret = env.ASAAS_WEBHOOK_TOKEN
    if (!secret || !token) return false

    const received = Buffer.from(token)
    const expected = Buffer.from(secret)
    return received.length === expected.length && timingSafeEqual(received, expected)
  }

  async process(
    payload: AsaasWebhookPayload,
    userId: string | null = null,
  ): Promise<AsaasWebhookProcessResult> {
    const eventId = this.eventId(payload)
    if (!eventId) {
      return { status: 'ignored', reason: 'unsupported_event' }
    }

    const event = await this.claimEvent(eventId, payload)
    if (!event) return { status: 'duplicate' }

    try {
      const handler = this.handlerFor(payload.event)
      if (!handler || !payload.payment) {
        await this.events.markProcessed(event.id)
        return { status: 'ignored', reason: 'unsupported_event' }
      }

      let transaction: FinancialTransactionDto
      try {
        // O tenant é derivado exclusivamente da transação localizada pelo Asaas ID.
        transaction = await handler(payload.payment, userId)
      } catch (error) {
        if (error instanceof NotFoundError) {
          await this.events.markProcessed(event.id)
          return { status: 'ignored', reason: 'unknown_transaction' }
        }
        if (error instanceof ConflictError) {
          // Conflito de negocio (ex.: reserva cancelada, cobranca paga excluida
          // no provedor) nao se resolve com reentrega: concluir o evento evita
          // tempestade de retries. Erros temporarios continuam propagando.
          await this.events.markProcessed(event.id)
          return { status: 'ignored', reason: 'business_conflict' }
        }
        throw error
      }

      await this.auditService.log({
        userId,
        companyId: transaction.company_id,
        action: 'UPDATE',
        entity: 'AsaasWebhook',
        entityId: payload.payment.id,
        newValues: { event: payload.event, transactionId: transaction.id },
      })
      await this.events.markProcessed(event.id)
      return { status: 'processed' }
    } catch (error) {
      await this.events.markFailed(
        event.id,
        error instanceof Error ? error.message : 'Erro desconhecido no webhook Asaas',
      )
      throw error
    }
  }

  private handlerFor(event: string): PaymentHandler | null {
    switch (event) {
      case 'PAYMENT_RECEIVED':
      case 'PAYMENT_CONFIRMED':
        return (payment, userId) =>
          this.financialService.confirmPayment(payment.id, String(payment.value), userId)
      case 'PAYMENT_OVERDUE':
        return (payment, userId) => this.financialService.markOverdue(payment.id, userId)
      case 'PAYMENT_REFUNDED':
        // Confirmacao de um estorno ja ocorrido: o servico nao chama o provedor.
        return (payment, userId) => this.financialService.confirmRefund(payment.id, userId)
      case 'PAYMENT_DELETED':
        return (payment, userId) => this.financialService.confirmChargeDeletion(payment.id, userId)
      default:
        return null
    }
  }

  private eventId(payload: AsaasWebhookPayload): string | null {
    if (payload.id) return payload.id
    if (payload.payment) return `${payload.event}:${payload.payment.id}`
    return null
  }

  private async claimEvent(
    eventId: string,
    payload: AsaasWebhookPayload,
  ): Promise<WebhookEvent | null> {
    const existing = await this.events.findByEventId(eventId)
    if (existing) {
      if (existing.processed_at) return null

      const stale =
        Date.now() - existing.created_at.getTime() > WEBHOOK_STALE_AFTER_MS
      if (!existing.error && !stale) return null

      return (await this.events.claimRetry(existing.id)) ? existing : null
    }

    const jsonPayload: Prisma.JsonObject = { event: payload.event }
    if (payload.id) jsonPayload.id = payload.id
    if (payload.payment) {
      jsonPayload.payment = {
        id: payload.payment.id,
        value: payload.payment.value,
      }
    }

    // Uma reentrega concorrente perde a constraint (provider, event_id) e não
    // executa a confirmação. Eventos com erro podem ser reivindicados no retry.
    return this.events.create(eventId, payload.event, jsonPayload)
  }
}
