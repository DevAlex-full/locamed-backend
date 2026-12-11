import { prisma } from '@/config/database'
import { recomputeChairStatus } from './chair-status.recompute'

// =============================================================================
// Sincronizacao do status da poltrona com o estado real do banco
// =============================================================================
//
// Usado apos qualquer mutacao que altere a ocupacao de uma poltrona
// (criar/cancelar/concluir reserva, criar/resolver bloqueio). A empresa e
// sempre parte do filtro, garantindo isolamento multiempresa.
// =============================================================================

export async function syncChairStatus(
  companyId: string,
  chairId: string,
): Promise<void> {
  const chair = await prisma.chair.findFirst({
    where: { id: chairId, company_id: companyId },
    select: { status: true },
  })

  if (!chair) return

  const now = new Date()

  const [activeReservations, pendingReservations, openBlocks] = await Promise.all([
    prisma.reservation.count({
      where: {
        company_id: companyId,
        chair_id: chairId,
        deleted_at: null,
        status: { in: ['confirmed', 'active'] },
        start_date: { lte: now },
        end_date: { gte: now },
      },
    }),
    prisma.reservation.count({
      where: {
        company_id: companyId,
        chair_id: chairId,
        deleted_at: null,
        status: { in: ['pending', 'confirmed'] },
        start_date: { gt: now },
      },
    }),
    prisma.chairBlock.count({
      where: {
        company_id: companyId,
        chair_id: chairId,
        resolved_at: null,
        end_date: { gte: now },
      },
    }),
  ])

  const status = recomputeChairStatus({
    manualStatus: chair.status,
    hasActiveReservation: activeReservations > 0,
    hasPendingReservation: pendingReservations > 0,
    hasOpenBlock: openBlocks > 0,
  })

  if (status !== chair.status) {
    await prisma.chair.update({ where: { id: chairId }, data: { status } })
  }
}
