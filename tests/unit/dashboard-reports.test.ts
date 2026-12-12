// =============================================================================
// dashboard-reports.test.ts — Dashboard e relatorios por empresa
// =============================================================================
//
// Todas as consultas carregam o `company_id` da empresa autenticada e o
// dinheiro trafega como string decimal (o Decimal do Prisma nunca vira float).
// O Prisma e falso: nenhuma consulta real e executada.
// =============================================================================

import { Prisma } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'
import { DashboardService } from '@/modules/dashboard/dashboard.service'
import { ReportsService } from '@/modules/reports/reports.service'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'

const FROM = new Date('2026-01-01T00:00:00.000Z')
const TO = new Date('2026-01-31T00:00:00.000Z')

interface FakeDb {
  client: { count: ReturnType<typeof vi.fn> }
  chair: { count: ReturnType<typeof vi.fn> }
  reservation: { count: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> }
  financialTransaction: {
    aggregate: ReturnType<typeof vi.fn>
    findMany: ReturnType<typeof vi.fn>
    count: ReturnType<typeof vi.fn>
  }
  auditLog: { findMany: ReturnType<typeof vi.fn> }
}

function makeDb(): FakeDb {
  return {
    client: { count: vi.fn().mockResolvedValue(10) },
    chair: { count: vi.fn().mockResolvedValue(0) },
    reservation: { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) },
    financialTransaction: {
      aggregate: vi.fn().mockResolvedValue({ _sum: { amount: null } }),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    },
    auditLog: { findMany: vi.fn().mockResolvedValue([]) },
  }
}

function asDb(db: FakeDb): Prisma.TransactionClient {
  return db as unknown as Prisma.TransactionClient
}

describe('DashboardService', () => {
  it('consulta todos os indicadores com o tenant da sessao', async () => {
    const db = makeDb()
    const service = new DashboardService(asDb(db))

    await service.getStats(COMPANY_ID)

    expect(db.client.count).toHaveBeenCalledWith({
      where: { company_id: COMPANY_ID, deleted_at: null },
    })
    expect(db.chair.count).toHaveBeenCalledWith({
      where: { company_id: COMPANY_ID, deleted_at: null },
    })
    expect(db.chair.count).toHaveBeenCalledWith({
      where: { company_id: COMPANY_ID, deleted_at: null, status: 'available' },
    })
    expect(db.chair.count).toHaveBeenCalledWith({
      where: {
        company_id: COMPANY_ID,
        deleted_at: null,
        status: { in: ['reserved', 'in_delivery', 'rented', 'in_pickup'] },
      },
    })
    expect(db.chair.count).toHaveBeenCalledWith({
      where: { company_id: COMPANY_ID, deleted_at: null, status: 'maintenance' },
    })
    expect(db.reservation.count).toHaveBeenCalledWith({
      where: { company_id: COMPANY_ID, status: 'pending' },
    })
    expect(db.reservation.count).toHaveBeenCalledWith({
      where: { company_id: COMPANY_ID, status: { in: ['confirmed', 'active'] } },
    })
    expect(db.auditLog.findMany).toHaveBeenCalledWith({
      where: { company_id: COMPANY_ID },
      orderBy: { created_at: 'desc' },
      take: 10,
      select: { id: true, action: true, entity: true, entity_id: true, created_at: true },
    })
  })

  it('formata os valores monetarios como string decimal', async () => {
    const db = makeDb()
    db.financialTransaction.aggregate
      .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal('1500.5') } })
      .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal('250') } })
      .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal('100.25') } })

    const stats = await new DashboardService(asDb(db)).getStats(COMPANY_ID)

    expect(stats.finance.received).toBe('1500.50')
    expect(stats.finance.pending).toBe('250.00')
    expect(stats.finance.overdue).toBe('100.25')
  })

  it('devolve os proximos vencimentos e a atividade recente da empresa', async () => {
    const db = makeDb()
    db.financialTransaction.findMany.mockResolvedValue([
      {
        id: 'tx-1',
        reservation_id: 'res-1',
        amount: new Prisma.Decimal('99.9'),
        due_date: new Date('2026-12-20T00:00:00.000Z'),
      },
    ])
    db.auditLog.findMany.mockResolvedValue([
      {
        id: 'log-1',
        action: 'CREATE',
        entity: 'reservations',
        entity_id: 'res-1',
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
    ])

    const stats = await new DashboardService(asDb(db)).getStats(COMPANY_ID)

    expect(stats.finance.nextDue).toEqual([
      {
        id: 'tx-1',
        reservation_id: 'res-1',
        amount: '99.90',
        due_date: '2026-12-20T00:00:00.000Z',
      },
    ])
    expect(stats.activity).toEqual([
      {
        id: 'log-1',
        action: 'CREATE',
        entity: 'reservations',
        entity_id: 'res-1',
        created_at: '2026-12-01T10:00:00.000Z',
      },
    ])
  })

  it('devolve zero quando nao ha dados na empresa', async () => {
    const stats = await new DashboardService(asDb(makeDb())).getStats(COMPANY_ID)

    expect(stats.clients).toBe(10)
    expect(stats.chairs).toEqual({ total: 0, available: 0, occupied: 0, maintenance: 0 })
    expect(stats.reservations).toEqual({ pending: 0, active: 0 })
    expect(stats.finance.received).toBe('0.00')
    expect(stats.finance.nextDue).toEqual([])
    expect(stats.activity).toEqual([])
  })
})

describe('ReportsService — financeiro', () => {
  it('filtra o periodo e a empresa e devolve receita, despesas e saldo', async () => {
    const db = makeDb()
    db.financialTransaction.aggregate
      .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal('1000') } })
      .mockResolvedValueOnce({ _sum: { amount: new Prisma.Decimal('250.5') } })
    db.financialTransaction.count.mockResolvedValue(4)

    const report = await new ReportsService(asDb(db)).financial(COMPANY_ID, FROM, TO)

    expect(db.financialTransaction.aggregate).toHaveBeenNthCalledWith(1, {
      where: {
        company_id: COMPANY_ID,
        type: 'charge',
        status: 'paid',
        due_date: { gte: FROM, lte: TO },
      },
      _sum: { amount: true },
    })
    expect(db.financialTransaction.aggregate).toHaveBeenNthCalledWith(2, {
      where: {
        company_id: COMPANY_ID,
        type: { in: ['refund', 'commission_payment'] },
        status: { in: ['paid', 'refunded'] },
        due_date: { gte: FROM, lte: TO },
      },
      _sum: { amount: true },
    })
    expect(report.revenue).toBe('1000.00')
    expect(report.expenses).toBe('250.50')
    expect(report.balance).toBe('749.50')
    expect(report.transactions).toBe(4)
    expect(report.from).toBe(FROM.toISOString())
    expect(report.to).toBe(TO.toISOString())
  })

  it('devolve zero quando nao ha lancamentos no periodo', async () => {
    const report = await new ReportsService(asDb(makeDb())).financial(COMPANY_ID, FROM, TO)

    expect(report.revenue).toBe('0.00')
    expect(report.expenses).toBe('0.00')
    expect(report.balance).toBe('0.00')
  })
})

describe('ReportsService — ocupacao', () => {
  it('calcula os dias reservados por poltrona dentro do periodo', async () => {
    const db = makeDb()
    db.reservation.findMany.mockResolvedValue([
      {
        chair_id: 'chair-1',
        start_date: new Date('2026-01-05T00:00:00.000Z'),
        end_date: new Date('2026-01-10T00:00:00.000Z'),
        chair: { code: 'P-001' },
      },
      {
        chair_id: 'chair-1',
        start_date: new Date('2026-01-20T00:00:00.000Z'),
        end_date: new Date('2026-01-21T00:00:00.000Z'),
        chair: { code: 'P-001' },
      },
      {
        chair_id: 'chair-2',
        start_date: new Date('2026-01-01T00:00:00.000Z'),
        end_date: new Date('2026-01-31T00:00:00.000Z'),
        chair: { code: 'P-002' },
      },
    ])

    const report = await new ReportsService(asDb(db)).occupancy(COMPANY_ID, FROM, TO)

    expect(db.reservation.findMany).toHaveBeenCalledWith({
      where: {
        company_id: COMPANY_ID,
        deleted_at: null,
        status: { in: ['confirmed', 'active', 'completed'] },
        start_date: { lte: TO },
        end_date: { gte: FROM },
      },
      select: {
        chair_id: true,
        start_date: true,
        end_date: true,
        chair: { select: { code: true } },
      },
      orderBy: { start_date: 'asc' },
    })
    expect(report.days).toBe(31)
    expect(report.chairs).toEqual([
      { chairId: 'chair-1', code: 'P-001', reservedDays: 8, occupancyRate: 25.81 },
      { chairId: 'chair-2', code: 'P-002', reservedDays: 31, occupancyRate: 100 },
    ])
  })

  it('devolve lista vazia quando nao ha reservas no periodo', async () => {
    const report = await new ReportsService(asDb(makeDb())).occupancy(COMPANY_ID, FROM, TO)

    expect(report.chairs).toEqual([])
  })
})

describe('ReportsService — CSV financeiro', () => {
  it('gera o cabecalho e as linhas dos lancamentos do periodo', async () => {
    const db = makeDb()
    db.financialTransaction.findMany.mockResolvedValue([
      {
        id: 'tx-1',
        reservation_id: 'res-1',
        type: 'charge',
        status: 'paid',
        amount: new Prisma.Decimal('250'),
        due_date: new Date('2026-01-10T00:00:00.000Z'),
        paid_at: new Date('2026-01-09T12:00:00.000Z'),
        description: 'Aluguel,一月',
      },
    ])

    const csv = await new ReportsService(asDb(db)).financialCsv(COMPANY_ID, FROM, TO)

    expect(db.financialTransaction.findMany).toHaveBeenCalledWith({
      where: { company_id: COMPANY_ID, due_date: { gte: FROM, lte: TO } },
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
    const lines = csv.split('\n')
    expect(lines[0]).toBe(
      'id,reservation_id,type,status,amount,due_date,paid_at,description',
    )
    expect(lines[1]).toBe(
      'tx-1,res-1,charge,paid,250.00,2026-01-10T00:00:00.000Z,2026-01-09T12:00:00.000Z,"Aluguel,一月"',
    )
  })
})
