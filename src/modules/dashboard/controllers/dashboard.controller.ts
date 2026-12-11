import { type FastifyRequest, type FastifyReply } from 'fastify'
import { prisma } from '@/config/database'
import { sendSuccess } from '@/shared/utils/response'

// =============================================================================
// Controller do Dashboard — agregações reais, sempre filtradas por empresa
// =============================================================================
//
// Todos os dados retornados são calculados a partir das tabelas de negócio,
// usando `company_id` extraído do JWT. Valores monetários são serializados
// como strings decimais (Prisma Decimal nunca vira float no JSON).
// =============================================================================

export const getDashboardStats = async (
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> => {
  const { companyId } = request.user!

  const [totalClients, totalChairs, activeReservations, pendingReservations, paidRevenue] =
    await Promise.all([
      prisma.client.count({ where: { company_id: companyId, deleted_at: null } }),
      prisma.chair.count({ where: { company_id: companyId, deleted_at: null } }),
      prisma.reservation.count({
        where: { company_id: companyId, status: { in: ['confirmed', 'active'] } },
      }),
      prisma.reservation.count({ where: { company_id: companyId, status: 'pending' } }),
      prisma.financialTransaction.aggregate({
        where: { company_id: companyId, status: 'paid' },
        _sum: { amount: true },
      }),
    ])

  const totalRevenue = paidRevenue._sum.amount
  const occupancyRate =
    totalChairs > 0 ? Math.round((activeReservations / totalChairs) * 100) : 0

  return sendSuccess(reply, {
    totalClients,
    totalChairs,
    activeReservations,
    pendingReservations,
    totalRevenue: totalRevenue?.toFixed(2) ?? '0.00',
    occupancyRate,
  })
}
