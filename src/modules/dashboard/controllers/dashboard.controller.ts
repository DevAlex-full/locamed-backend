import { type FastifyRequest, type FastifyReply } from 'fastify'
import { sendSuccess } from '@/shared/utils/response'
import { DashboardService } from '../dashboard.service'

// =============================================================================
// Controller do Dashboard — delegador para o DashboardService
// =============================================================================
//
// A agregacao real vive em `dashboard.service.ts`; o controller apenas
// traduz a requisicao HTTP e devolve o envelope padrao da API.
// =============================================================================

export const getDashboardStats = async (
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> => {
  const { companyId } = request.user!

  const stats = await new DashboardService().getStats(companyId)

  return sendSuccess(reply, stats)
}
