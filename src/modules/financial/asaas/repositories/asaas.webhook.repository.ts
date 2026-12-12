import { Prisma, type PrismaClient, type WebhookEvent } from '@prisma/client'
import { prisma } from '@/config/database'

// Eventos sem `processed_at` e sem `error` podem ter sido interrompidos por
// um crash do processo. Depois desta janela, uma reentrega pode reivindicá-los.
export const WEBHOOK_STALE_AFTER_MS = 5 * 60 * 1000

export interface WebhookEventStore {
  findByEventId(eventId: string): Promise<WebhookEvent | null>
  create(
    eventId: string,
    eventType: string,
    payload: Prisma.JsonObject,
  ): Promise<WebhookEvent | null>
  claimRetry(id: string): Promise<boolean>
  markProcessed(id: string): Promise<void>
  markFailed(id: string, error: string): Promise<void>
}

export class AsaasWebhookRepository implements WebhookEventStore {
  constructor(
    private readonly db: PrismaClient | Prisma.TransactionClient = prisma,
  ) {}

  findByEventId(eventId: string): Promise<WebhookEvent | null> {
    return this.db.webhookEvent.findUnique({
      where: {
        provider_event_id: { provider: 'asaas', event_id: eventId },
      },
    })
  }

  async create(
    eventId: string,
    eventType: string,
    payload: Prisma.JsonObject,
  ): Promise<WebhookEvent | null> {
    try {
      return await this.db.webhookEvent.create({
        data: {
          provider: 'asaas',
          event_id: eventId,
          event_type: eventType,
          payload,
        },
      })
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return null
      }
      throw error
    }
  }

  async claimRetry(id: string): Promise<boolean> {
    const staleBefore = new Date(Date.now() - WEBHOOK_STALE_AFTER_MS)
    const result = await this.db.webhookEvent.updateMany({
      where: {
        id,
        processed_at: null,
        OR: [{ error: { not: null } }, { created_at: { lt: staleBefore } }],
      },
      data: { error: null },
    })
    return result.count === 1
  }

  async markProcessed(id: string): Promise<void> {
    await this.db.webhookEvent.update({
      where: { id },
      data: { processed_at: new Date(), error: null },
    })
  }

  async markFailed(id: string, error: string): Promise<void> {
    await this.db.webhookEvent.update({
      where: { id },
      data: { error: error.slice(0, 4000) },
    })
  }
}
