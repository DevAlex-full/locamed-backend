import type { Prisma, PrismaClient } from '@prisma/client'

// =============================================================================
// Repositorio da visao de disponibilidade — SOMENTE LEITURA
// =============================================================================
//
// Usa o Prisma singleton injetado (nunca cria um PrismaClient proprio) e
// filtra TODAS as consultas por `company_id`.
// =============================================================================

export interface AvailabilityReservation {
  id: string
  chair_id: string
  start_date: Date
  end_date: Date
  status: string
  client: { name: string }
}

export interface AvailabilityBlock {
  id: string
  chair_id: string
  type: string
  reason: string
  start_date: Date
  end_date: Date
}

export class AvailabilityRepository {
  constructor(private readonly db: PrismaClient | Prisma.TransactionClient) {}

  async findChair(companyId: string, chairId: string): Promise<{ id: string } | null> {
    return this.db.chair.findFirst({
      where: { id: chairId, company_id: companyId, deleted_at: null },
      select: { id: true },
    })
  }

  async findReservations(
    companyId: string,
    chairId: string | undefined,
    start: Date,
    end: Date,
  ): Promise<AvailabilityReservation[]> {
    return this.db.reservation.findMany({
      where: {
        company_id: companyId,
        deleted_at: null,
        status: { notIn: ['cancelled', 'completed'] },
        start_date: { lte: end },
        end_date: { gte: start },
        ...(chairId !== undefined && { chair_id: chairId }),
      },
      select: {
        id: true,
        chair_id: true,
        start_date: true,
        end_date: true,
        status: true,
        client: { select: { name: true } },
      },
      orderBy: { start_date: 'asc' },
    })
  }

  async findBlocks(
    companyId: string,
    chairId: string | undefined,
    start: Date,
    end: Date,
  ): Promise<AvailabilityBlock[]> {
    return this.db.chairBlock.findMany({
      where: {
        company_id: companyId,
        resolved_at: null,
        start_date: { lte: end },
        end_date: { gte: start },
        ...(chairId !== undefined && { chair_id: chairId }),
      },
      select: {
        id: true,
        chair_id: true,
        type: true,
        reason: true,
        start_date: true,
        end_date: true,
      },
      orderBy: { start_date: 'asc' },
    })
  }
}
