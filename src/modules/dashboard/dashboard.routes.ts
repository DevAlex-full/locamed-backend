import { type FastifyPluginCallback } from 'fastify'
import { authenticate } from '@/shared/middleware/authenticate'
import { authorize } from '@/shared/middleware/authorize'
import { UserRoles } from '@/shared/types/common'
import { getDashboardStats } from './controllers/dashboard.controller'

// =============================================================================
// Rotas do Dashboard — visão operacional da empresa autenticada
// =============================================================================
//
// O dashboard é uma leitura agregada dos dados da EMPRESA do usuário.
// O `companyId` vem exclusivamente do JWT (request.user.companyId): nunca do
// body, da query ou de um header.
// =============================================================================

export const dashboardRoutes: FastifyPluginCallback = (fastify, _opts, done) => {
  fastify.get(
    '/stats',
    {
      preHandler: [
        authenticate,
        authorize([UserRoles.SUPER_ADMIN, UserRoles.ADMIN, UserRoles.OPERATOR]),
      ],
    },
    getDashboardStats,
  )

  done()
}
