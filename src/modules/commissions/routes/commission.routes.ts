import { type FastifyPluginCallback } from 'fastify'
import { prisma } from '@/config/database'
import { authenticate } from '@/shared/middleware/authenticate'
import { authorize } from '@/shared/middleware/authorize'
import { UserRoles } from '@/shared/types/common'
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response'
import {
  CreateCommissionSchema,
  ListCommissionQuerySchema,
  PayCommissionSchema,
} from '../commission.schema'
import { CommissionRepository } from '../repositories/commission.repository'
import { CommissionService } from '../services/commission.service'

// =============================================================================
// Rotas de comissoes
// =============================================================================
//
// Todas autenticadas. O valor da comissao e calculado no servidor; o cliente
// envia apenas parceiro/reserva. Erros seguem o error-handler global.
// =============================================================================

export const commissionRoutes: FastifyPluginCallback = (fastify, _opts, done) => {
  const repository = new CommissionRepository(prisma)
  const service = new CommissionService(repository)

  fastify.post(
    '/',
    {
      preHandler: [
        authenticate,
        authorize([UserRoles.SUPER_ADMIN, UserRoles.ADMIN, UserRoles.OPERATOR]),
      ],
    },
    async (request, reply) => {
      const data = CreateCommissionSchema.parse(request.body)
      const commission = await service.calculateAndCreate(
        request.user!.id,
        request.user!.companyId,
        data,
      )
      return sendCreated(reply, commission, 'Comissao calculada com sucesso')
    },
  )

  fastify.get(
    '/',
    {
      preHandler: [
        authenticate,
        authorize([UserRoles.SUPER_ADMIN, UserRoles.ADMIN, UserRoles.OPERATOR]),
      ],
    },
    async (request, reply) => {
      const query = ListCommissionQuerySchema.parse(request.query)
      const result = await service.listByCompany(request.user!.companyId, query)
      return sendPaginated(reply, result)
    },
  )

  fastify.patch(
    '/:id/pay',
    {
      preHandler: [
        authenticate,
        authorize([UserRoles.SUPER_ADMIN, UserRoles.ADMIN]),
      ],
    },
    async (request, reply) => {
      const { id } = request.params as { id: string }
      const { paymentDate } = PayCommissionSchema.parse(request.body ?? {})
      const commission = await service.markAsPaid(
        request.user!.id,
        request.user!.companyId,
        id,
        paymentDate ? new Date(paymentDate) : new Date(),
      )
      return sendSuccess(reply, commission, 'Comissao marcada como paga')
    },
  )

  done()
}
