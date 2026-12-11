import { type FastifyPluginCallback } from 'fastify'
import { authenticate } from '@/shared/middleware/authenticate'
import { authorize } from '@/shared/middleware/authorize'
import { UserRoles } from '@/shared/types/common'
import { sendCreated, sendPaginated, sendSuccess } from '@/shared/utils/response'
import { chairBlockService } from './chair_blocks.service'
import {
  ChairBlockIdParamsSchema,
  CreateChairBlockSchema,
  ListChairBlockQuerySchema,
} from './chair_blocks.schema'

// =============================================================================
// Rotas de bloqueios de poltrona
// =============================================================================
//
// DELETE /chair-blocks/:id resolve o bloqueio (soft delete operacional) e
// devolve o registro resolvido — nenhum dado historico e apagado.
// =============================================================================

export const chairBlockRoutes: FastifyPluginCallback = (fastify, _opts, done) => {
  fastify.post(
    '/',
    {
      preHandler: [
        authenticate,
        authorize([UserRoles.SUPER_ADMIN, UserRoles.ADMIN, UserRoles.OPERATOR]),
      ],
    },
    async (request, reply) => {
      const body = CreateChairBlockSchema.parse(request.body)
      const block = await chairBlockService.create(
        request.user!.companyId,
        request.user!.id,
        body,
      )
      return sendCreated(reply, block, 'Bloqueio criado com sucesso')
    },
  )

  fastify.get(
    '/',
    {
      preHandler: [
        authenticate,
        authorize([
          UserRoles.SUPER_ADMIN,
          UserRoles.ADMIN,
          UserRoles.OPERATOR,
          UserRoles.DRIVER,
          UserRoles.MEDICAL_PARTNER,
          UserRoles.CLINIC_PARTNER,
        ]),
      ],
    },
    async (request, reply) => {
      const query = ListChairBlockQuerySchema.parse(request.query)
      const result = await chairBlockService.findAll(request.user!.companyId, query)
      return sendPaginated(reply, result)
    },
  )

  fastify.delete(
    '/:id',
    {
      preHandler: [
        authenticate,
        authorize([UserRoles.SUPER_ADMIN, UserRoles.ADMIN, UserRoles.OPERATOR]),
      ],
    },
    async (request, reply) => {
      const { id } = ChairBlockIdParamsSchema.parse(request.params)
      const block = await chairBlockService.resolve(
        id,
        request.user!.companyId,
        request.user!.id,
      )
      return sendSuccess(reply, block, 'Bloqueio resolvido com sucesso')
    },
  )

  done()
}
