import {
  Prisma,
  type FinancialTransaction,
  type PrismaClient,
  type TransactionStatus,
} from '@prisma/client'
import { prisma } from '@/config/database'
import { buildScopedWhere } from '@/shared/utils/filters'
import type { FinancialTransactionFilters } from '../financial.schema'

type FinancialDbClient = PrismaClient | Prisma.TransactionClient

export interface IFinancialRepository {
  create(
    data: Prisma.FinancialTransactionUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransaction>
  findById(
    id: string,
    companyId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransaction | null>
  findByAsaasId(
    asaasId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransaction | null>
  findActiveCharge(
    reservationId: string,
    companyId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransaction | null>
  updateStatus(
    id: string,
    companyId: string,
    from: TransactionStatus,
    to: TransactionStatus,
    paidAt: Date | null,
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransaction | null>
  list(
    companyId: string,
    filters: FinancialTransactionFilters,
    skip: number,
    take: number,
    tx?: Prisma.TransactionClient,
  ): Promise<{ data: FinancialTransaction[]; total: number }>
  listChargesByStatus(
    reservationId: string,
    companyId: string,
    statuses: TransactionStatus[],
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransaction[]>
  updateMetadata(
    id: string,
    companyId: string,
    metadata: Prisma.InputJsonValue,
    tx?: Prisma.TransactionClient,
  ): Promise<void>
}

export class FinancialRepository implements IFinancialRepository {
  constructor(private readonly db: FinancialDbClient = prisma) {}

  private client(tx?: Prisma.TransactionClient): FinancialDbClient {
    return tx ?? this.db
  }

  async create(
    data: Prisma.FinancialTransactionUncheckedCreateInput,
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransaction> {
    return this.client(tx).financialTransaction.create({ data })
  }

  async findById(
    id: string,
    companyId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransaction | null> {
    return this.client(tx).financialTransaction.findFirst({
      where: { id, company_id: companyId },
    })
  }

  async findByAsaasId(
    asaasId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransaction | null> {
    return this.client(tx).financialTransaction.findFirst({
      where: { asaas_id: asaasId },
    })
  }

  async findActiveCharge(
    reservationId: string,
    companyId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransaction | null> {
    return this.client(tx).financialTransaction.findFirst({
      where: {
        company_id: companyId,
        reservation_id: reservationId,
        type: 'charge',
        status: { in: ['pending', 'processing', 'paid'] },
      },
    })
  }

  async updateStatus(
    id: string,
    companyId: string,
    from: TransactionStatus,
    to: TransactionStatus,
    paidAt: Date | null,
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransaction | null> {
    const result = await this.client(tx).financialTransaction.updateMany({
      where: { id, company_id: companyId, status: from },
      data: { status: to, paid_at: paidAt },
    })

    if (result.count === 0) {
      return null
    }

    return this.findById(id, companyId, tx)
  }

  async list(
    companyId: string,
    filters: FinancialTransactionFilters,
    skip: number,
    take: number,
    tx?: Prisma.TransactionClient,
  ): Promise<{ data: FinancialTransaction[]; total: number }> {
    const baseWhere: Prisma.FinancialTransactionWhereInput = {
      ...(filters.status !== undefined && { status: filters.status }),
      ...(filters.type !== undefined && { type: filters.type }),
      ...(filters.reservationId !== undefined && { reservation_id: filters.reservationId }),
    }
    const where = buildScopedWhere(companyId, baseWhere)
    const client = this.client(tx)

    const [data, total] = await Promise.all([
      client.financialTransaction.findMany({
        where,
        skip,
        take,
        orderBy: { due_date: 'asc' },
      }),
      client.financialTransaction.count({ where }),
    ])

    return { data, total }
  }

  async listChargesByStatus(
    reservationId: string,
    companyId: string,
    statuses: TransactionStatus[],
    tx?: Prisma.TransactionClient,
  ): Promise<FinancialTransaction[]> {
    return this.client(tx).financialTransaction.findMany({
      where: {
        company_id: companyId,
        reservation_id: reservationId,
        type: 'charge',
        status: { in: statuses },
      },
      orderBy: { created_at: 'asc' },
    })
  }

  async updateMetadata(
    id: string,
    companyId: string,
    metadata: Prisma.InputJsonValue,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await this.client(tx).financialTransaction.updateMany({
      where: { id, company_id: companyId },
      data: { metadata },
    })
  }
}
