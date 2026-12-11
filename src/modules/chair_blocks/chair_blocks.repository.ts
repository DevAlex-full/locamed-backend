import type { ChairBlock, ChairBlockType, Prisma, PrismaClient } from '@prisma/client'
import type { PaginationParams } from '@/shared/types/common'

// =============================================================================
// Repositorio de bloqueios de poltrona
// =============================================================================
//
// Regras permanentes:
//   - Toda leitura filtra por `company_id`.
//   - Sobreposicao considera apenas bloqueios NAO resolvidos.
//   - "Excluir" um bloqueio significa resolve-lo (`resolved_at`/`resolved_by`);
//     nunca ha delete fisico do historico operacional.
// =============================================================================

export type ChairBlockWithRelations = ChairBlock & {
  chair: { code: string }
}

const WITH_RELATIONS = {
  chair: { select: { code: true } },
} as const

export interface CreateChairBlockRecord {
  chair_id: string
  type: ChairBlockType
  reason: string
  start_date: Date
  end_date: Date
  notes?: string | null
}

export class ChairBlockRepository {
  constructor(private readonly db: PrismaClient | Prisma.TransactionClient) {}

  async findById(id: string, companyId: string): Promise<ChairBlockWithRelations | null> {
    return this.db.chairBlock.findFirst({
      where: { id, company_id: companyId },
      include: WITH_RELATIONS,
    })
  }

  async findAll(
    companyId: string,
    pagination: PaginationParams,
    type?: ChairBlockType,
  ): Promise<{ data: ChairBlockWithRelations[]; total: number }> {
    const where: Prisma.ChairBlockWhereInput = {
      company_id: companyId,
      ...(type !== undefined && { type }),
    }

    const [data, total] = await Promise.all([
      this.db.chairBlock.findMany({
        where,
        include: WITH_RELATIONS,
        orderBy: { start_date: 'desc' },
        skip: (pagination.page - 1) * pagination.limit,
        take: pagination.limit,
      }),
      this.db.chairBlock.count({ where }),
    ])

    return { data, total }
  }

  async hasOverlap(
    companyId: string,
    chairId: string,
    startDate: Date,
    endDate: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const db = tx ?? this.db
    const count = await db.chairBlock.count({
      where: {
        company_id: companyId,
        chair_id: chairId,
        resolved_at: null,
        start_date: { lte: endDate },
        end_date: { gte: startDate },
      },
    })
    return count > 0
  }

  async create(
    companyId: string,
    userId: string,
    data: CreateChairBlockRecord,
    tx?: Prisma.TransactionClient,
  ): Promise<ChairBlockWithRelations> {
    const db = tx ?? this.db
    return db.chairBlock.create({
      data: {
        company_id: companyId,
        chair_id: data.chair_id,
        type: data.type,
        reason: data.reason,
        blocked_by: userId,
        start_date: data.start_date,
        end_date: data.end_date,
        notes: data.notes ?? null,
      },
      include: WITH_RELATIONS,
    })
  }

  async resolve(id: string, userId: string): Promise<ChairBlockWithRelations> {
    return this.db.chairBlock.update({
      where: { id },
      data: { resolved_at: new Date(), resolved_by: userId },
      include: WITH_RELATIONS,
    })
  }
}
