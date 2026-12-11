import { type FastifyPluginCallback } from 'fastify'
import { prisma } from '@/config/database'
import { authenticate } from '@/shared/middleware/authenticate'
import { authorize } from '@/shared/middleware/authorize'
import { UserRoles } from '@/shared/types/common'
import { sendCreated, sendNoContent, sendPaginated, sendSuccess } from '@/shared/utils/response'
import {
  CreatePartnerSchema,
  ListPartnerQuerySchema,
  UpdatePartnerSchema,
} from '../partner.schema'
import { PartnerRepository } from '../repositories/partner.repository'
import { PartnerService } from '../services/partner.service'

// =============================================================================
// Rotas de parceiros
// =============================================================================
//
// Autenticacao obrigatoria em todas as rotas; o usuario e a empresa vem do
// JWT, nunca do body. Erros de validacao e de negocio sao tratados pelo
// error-handler global (422/404/409), sem try/catch local que devolva 400.
// =============================================================================

export const partnerRoutes: FastifyPluginCallback = (fastify, _opts, done) => {
  const repository = new PartnerRepository(prisma)
  const service = new PartnerService(repository)

  fastify.post(
    '/',
    {
      preHandler: [
        authenticate,
        authorize([
          UserRoles.SUPER_ADMIN,
          UserRoles.ADMIN,
          UserRoles.OPERATOR,
          UserRoles.MEDICAL_PARTNER,
          UserRoles.CLINIC_PARTNER,
        ]),
      ],
    },
    async (request, reply) => {
      const data = CreatePartnerSchema.parse(request.body)
      const partner = await service.createPartner(
        request.user!.id,
        request.user!.companyId,
        data,
      )
      return sendCreated(reply, partner, 'Parceiro criado com sucesso')
    },
  )

  fastify.get(
    '/',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const query = ListPartnerQuerySchema.parse(request.query)
      const result = await service.listPartners(request.user!.companyId, query)
      return sendPaginated(reply, result)
    },
  )

  fastify.patch(
    '/:id',
    {
      preHandler: [
        authenticate,
        authorize([UserRoles.SUPER_ADMIN, UserRoles.ADMIN, UserRoles.OPERATOR]),
      ],
    },
    async (request, reply) => {
      const { id } = request.params as { id: string }
      const data = UpdatePartnerSchema.parse(request.body)
      const partner = await service.updatePartner(
        request.user!.id,
        request.user!.companyId,
        id,
        data,
      )
      return sendSuccess(reply, partner, 'Parceiro atualizado com sucesso')
    },
  )

  fastify.delete(
    '/:id',
    {
      preHandler: [
        authenticate,
        authorize([UserRoles.SUPER_ADMIN, UserRoles.ADMIN]),
      ],
    },
    async (request, reply) => {
      const { id } = request.params as { id: string }
      await service.deletePartner(request.user!.id, request.user!.companyId, id)
      return sendNoContent(reply)
    },
  )

  done()
}
