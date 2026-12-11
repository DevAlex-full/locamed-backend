import { prisma } from '@/config/database'
import { ConflictError, NotFoundError } from '@/shared/errors'
import type { PaginatedResult } from '@/shared/types/common'
import { syncChairStatus } from '@/modules/chairs/chair-status.sync'
import { ChairBlockRepository, type ChairBlockWithRelations } from './chair_blocks.repository'
import type { CreateChairBlockBody, ListChairBlockQuery } from './chair_blocks.schema'

// =============================================================================
// Servico de bloqueios de poltrona (modulo canonico)
// =============================================================================
//
// Um bloqueio so pode ser criado quando:
//   1. A poltrona pertence a empresa do usuario autenticado.
//   2. Nao existe outro bloqueio aberto sobre o mesmo periodo.
//   3. Nao existe reserva vigente sobre o mesmo periodo.
//
// Apos criar ou resolver um bloqueio, o status da poltrona e recalculado
// a partir do estado real (reservas + bloqueios).
// =============================================================================

export const chairBlockService = {
  async create(
    companyId: string,
    userId: string,
    body: CreateChairBlockBody,
  ): Promise<ChairBlockWithRelations> {
    const startDate = new Date(body.startDate)
    const endDate = new Date(body.endDate)

    const chair = await prisma.chair.findFirst({
      where: { id: body.chairId, company_id: companyId, deleted_at: null },
      select: { id: true },
    })
    if (!chair) throw new NotFoundError('Poltrona')

    const repository = new ChairBlockRepository(prisma)

    const hasBlockOverlap = await repository.hasOverlap(
      companyId,
      body.chairId,
      startDate,
      endDate,
    )
    if (hasBlockOverlap) {
      throw new ConflictError('A poltrona ja possui um bloqueio aberto no periodo informado.')
    }

    const conflictingReservations = await prisma.reservation.count({
      where: {
        company_id: companyId,
        chair_id: body.chairId,
        deleted_at: null,
        status: { notIn: ['cancelled', 'completed'] },
        start_date: { lte: endDate },
        end_date: { gte: startDate },
      },
    })
    if (conflictingReservations > 0) {
      throw new ConflictError('A poltrona possui reservas no periodo informado.')
    }

    const block = await repository.create(companyId, userId, {
      chair_id: body.chairId,
      type: body.type,
      reason: body.reason,
      start_date: startDate,
      end_date: endDate,
      notes: body.notes ?? null,
    })

    await syncChairStatus(companyId, body.chairId)

    return block
  },

  async findAll(
    companyId: string,
    query: ListChairBlockQuery,
  ): Promise<PaginatedResult<ChairBlockWithRelations>> {
    const repository = new ChairBlockRepository(prisma)
    const { data, total } = await repository.findAll(
      companyId,
      { page: query.page, limit: query.limit },
      query.type,
    )

    return {
      data,
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    }
  },

  async resolve(id: string, companyId: string, userId: string) {
    const repository = new ChairBlockRepository(prisma)
    const block = await repository.findById(id, companyId)
    if (!block) throw new NotFoundError('Bloqueio')
    if (block.resolved_at) throw new ConflictError('Este bloqueio ja foi resolvido.')

    const resolved = await repository.resolve(id, userId)
    await syncChairStatus(companyId, block.chair_id)

    return resolved
  },
}
