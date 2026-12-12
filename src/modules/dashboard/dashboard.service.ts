import { Prisma, type PrismaClient } from '@prisma/client'
import { prisma } from '@/config/database'

// =============================================================================
// Dashboard Service — indicadores operacionais da empresa autenticada
// =============================================================================
//
// Todas as consultas carregam o `company_id` da empresa do JWT. Os valores
// monetarios sao serializados como string decimal (o Decimal do Prisma nunca
// vira float no JSON).
// =============================================================================

export interface DashboardStats {
  clients: number
  chairs: {
    total: number
    available: number
    occupied: number
    maintenance: number
  }
  reservations: {
    pending: number
    active: number
  }
  finance: {
    received: string
    pending: string
    overdue: string
    nextDue: Array<{
      id: string
      reservation_id: string
      amount: string
      due_date: string
    }>
  }
  activity: Array<{
    id: string
    action: string
    entity: string
    entity_id: string | null
    created_at: string
  }>
}

// Status de poltrona que significa "em uso" pela operacao.
const OCCUPIED_CHAIR_STATUSES = ['reserved', 'in_delivery', 'rented', 'in_pickup'] as const

// Status de lancamento que ainda esta em aberto.
const OPEN_TRANSACTION_STATUSES = ['pending', 'processing'] as const

const NEXT_DUE_LIMIT = 5
const ACTIVITY_LIMIT = 10

function toMoneyString(value: Prisma.Decimal | null): string {
  return value ? new Prisma.Decimal(value).toFixed(2) : '0.00'
}

export class DashboardService {
  constructor(private readonly db: PrismaClient | Prisma.TransactionClient = prisma) {}

  async getStats(companyId: string): Promise<DashboardStats> {
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)

    const [
      clients,
      chairsTotal,
      chairsAvailable,
      chairsOccupied,
      chairsMaintenance,
      reservationsPending,
      reservationsActive,
      received,
      pending,
      overdue,
      nextDue,
      activity,
    ] = await Promise.all([
      this.db.client.count({ where: { company_id: companyId, deleted_at: null } }),
      this.db.chair.count({ where: { company_id: companyId, deleted_at: null } }),
      this.db.chair.count({
        where: { company_id: companyId, deleted_at: null, status: 'available' },
      }),
      this.db.chair.count({
        where: {
          company_id: companyId,
          deleted_at: null,
          status: { in: [...OCCUPIED_CHAIR_STATUSES] },
        },
      }),
      this.db.chair.count({
        where: { company_id: companyId, deleted_at: null, status: 'maintenance' },
      }),
      this.db.reservation.count({ where: { company_id: companyId, status: 'pending' } }),
      this.db.reservation.count({
        where: { company_id: companyId, status: { in: ['confirmed', 'active'] } },
      }),
      this.db.financialTransaction.aggregate({
        where: { company_id: companyId, type: 'charge', status: 'paid' },
        _sum: { amount: true },
      }),
      this.db.financialTransaction.aggregate({
        where: {
          company_id: companyId,
          type: 'charge',
          status: { in: [...OPEN_TRANSACTION_STATUSES] },
        },
        _sum: { amount: true },
      }),
      this.db.financialTransaction.aggregate({
        where: {
          company_id: companyId,
          type: 'charge',
          status: { in: [...OPEN_TRANSACTION_STATUSES] },
          due_date: { lt: startOfToday },
        },
        _sum: { amount: true },
      }),
      this.db.financialTransaction.findMany({
        where: {
          company_id: companyId,
          type: 'charge',
          status: { in: [...OPEN_TRANSACTION_STATUSES] },
          due_date: { gte: startOfToday },
        },
        orderBy: { due_date: 'asc' },
        take: NEXT_DUE_LIMIT,
        select: { id: true, reservation_id: true, amount: true, due_date: true },
      }),
      this.db.auditLog.findMany({
        where: { company_id: companyId },
        orderBy: { created_at: 'desc' },
        take: ACTIVITY_LIMIT,
        select: { id: true, action: true, entity: true, entity_id: true, created_at: true },
      }),
    ])

    return {
      clients,
      chairs: {
        total: chairsTotal,
        available: chairsAvailable,
        occupied: chairsOccupied,
        maintenance: chairsMaintenance,
      },
      reservations: {
        pending: reservationsPending,
        active: reservationsActive,
      },
      finance: {
        received: toMoneyString(received._sum.amount),
        pending: toMoneyString(pending._sum.amount),
        overdue: toMoneyString(overdue._sum.amount),
        nextDue: nextDue.map((transaction) => ({
          id: transaction.id,
          reservation_id: transaction.reservation_id,
          amount: toMoneyString(transaction.amount),
          due_date: transaction.due_date.toISOString(),
        })),
      },
      activity: activity.map((log) => ({
        id: log.id,
        action: log.action,
        entity: log.entity,
        entity_id: log.entity_id,
        created_at: log.created_at.toISOString(),
      })),
    }
  }
}
