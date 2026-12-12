import { Prisma, type PrismaClient } from '@prisma/client'
import { prisma } from '@/config/database'

// =============================================================================
// Reports Service — relatorios financeiros e de ocupacao
// =============================================================================
//
// Periodo aplicado por competencia de vencimento (`due_date`): as receitas,
// despesas e o saldo do periodo sao os lancamentos cujo vencimento cai dentro
// de [from, to]. Toda consulta carrega o `company_id` da empresa autenticada.
// =============================================================================

const MS_PER_DAY = 24 * 60 * 60 * 1000

export interface FinancialReport {
  from: string
  to: string
  revenue: string
  expenses: string
  balance: string
  transactions: number
}

export interface OccupancyReport {
  from: string
  to: string
  days: number
  chairs: Array<{
    chairId: string
    code: string
    reservedDays: number
    occupancyRate: number
  }>
}

interface OccupancyReservation {
  chair_id: string
  start_date: Date
  end_date: Date
  chair: { code: string }
}

function toMoneyString(value: Prisma.Decimal | null): string {
  return value ? new Prisma.Decimal(value).toFixed(2) : '0.00'
}

function differenceInDaysInclusive(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / MS_PER_DAY) + 1
}

function escapeCsv(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`
  }
  return value
}

export class ReportsService {
  constructor(private readonly db: PrismaClient | Prisma.TransactionClient = prisma) {}

  async financial(
    companyId: string,
    from: Date,
    to: Date,
  ): Promise<FinancialReport> {
    const period = { gte: from, lte: to }

    const [revenue, expenses, transactions] = await Promise.all([
      this.db.financialTransaction.aggregate({
        where: {
          company_id: companyId,
          type: 'charge',
          status: 'paid',
          due_date: period,
        },
        _sum: { amount: true },
      }),
      this.db.financialTransaction.aggregate({
        where: {
          company_id: companyId,
          type: { in: ['refund', 'commission_payment'] },
          status: { in: ['paid', 'refunded'] },
          due_date: period,
        },
        _sum: { amount: true },
      }),
      this.db.financialTransaction.count({
        where: { company_id: companyId, due_date: period },
      }),
    ])

    const revenueValue = new Prisma.Decimal(revenue._sum.amount ?? 0)
    const expensesValue = new Prisma.Decimal(expenses._sum.amount ?? 0)

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      revenue: revenueValue.toFixed(2),
      expenses: expensesValue.toFixed(2),
      balance: revenueValue.minus(expensesValue).toFixed(2),
      transactions,
    }
  }

  async occupancy(
    companyId: string,
    from: Date,
    to: Date,
  ): Promise<OccupancyReport> {
    const reservations = (await this.db.reservation.findMany({
      where: {
        company_id: companyId,
        deleted_at: null,
        status: { in: ['confirmed', 'active', 'completed'] },
        start_date: { lte: to },
        end_date: { gte: from },
      },
      select: {
        chair_id: true,
        start_date: true,
        end_date: true,
        chair: { select: { code: true } },
      },
      orderBy: { start_date: 'asc' },
    })) as OccupancyReservation[]

    const days = differenceInDaysInclusive(from, to)
    const byChair = new Map<string, { code: string; reservedDays: number }>()

    for (const reservation of reservations) {
      const overlapStart =
        reservation.start_date.getTime() > from.getTime() ? reservation.start_date : from
      const overlapEnd = reservation.end_date.getTime() < to.getTime() ? reservation.end_date : to
      const reservedDays = differenceInDaysInclusive(overlapStart, overlapEnd)

      const current = byChair.get(reservation.chair_id)
      byChair.set(reservation.chair_id, {
        code: reservation.chair.code,
        reservedDays: (current?.reservedDays ?? 0) + reservedDays,
      })
    }

    return {
      from: from.toISOString(),
      to: to.toISOString(),
      days,
      chairs: [...byChair.entries()].map(([chairId, entry]) => ({
        chairId,
        code: entry.code,
        reservedDays: entry.reservedDays,
        occupancyRate: Number(((entry.reservedDays / days) * 100).toFixed(2)),
      })),
    }
  }

  async financialCsv(companyId: string, from: Date, to: Date): Promise<string> {
    const transactions = await this.db.financialTransaction.findMany({
      where: { company_id: companyId, due_date: { gte: from, lte: to } },
      orderBy: { due_date: 'asc' },
      select: {
        id: true,
        reservation_id: true,
        type: true,
        status: true,
        amount: true,
        due_date: true,
        paid_at: true,
        description: true,
      },
    })

    const header = 'id,reservation_id,type,status,amount,due_date,paid_at,description'

    const rows = transactions.map((transaction) =>
      [
        transaction.id,
        transaction.reservation_id,
        transaction.type,
        transaction.status,
        toMoneyString(transaction.amount),
        transaction.due_date.toISOString(),
        transaction.paid_at ? transaction.paid_at.toISOString() : '',
        transaction.description ?? '',
      ]
        .map((value) => escapeCsv(String(value)))
        .join(','),
    )

    return [header, ...rows].join('\n')
  }
}
