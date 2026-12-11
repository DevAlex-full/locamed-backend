import { type FastifyInstance } from 'fastify'
import { authenticate } from '@/shared/middleware/authenticate'
import { authorize } from '@/shared/middleware/authorize'
import { UserRoles } from '@/shared/types/common'
import { sendCreated, sendNoContent, sendSuccess } from '@/shared/utils/response'
import { deliveryService } from './deliveries.service'
import {
  DeliverySchema,
  UpdateDeliverySchema,
  type DeliveryBody,
  type UpdateDeliveryBody,
} from './deliveries.schema'

// =============================================================================
// Rotas de Entregas
// =============================================================================
//
// Isolamento multiempresa: o `companyId` vem do JWT (request.user.companyId).
// O frontend consome `GET /deliveries` (lista), `POST /deliveries` (cria),
// `DELETE /deliveries/:id` (cancela) e `PATCH /deliveries/:id` (atualiza).
// =============================================================================

const READ_ROLES = [
  UserRoles.SUPER_ADMIN,
  UserRoles.ADMIN,
  UserRoles.OPERATOR,
  UserRoles.DRIVER,
]

const WRITE_ROLES = [UserRoles.SUPER_ADMIN, UserRoles.ADMIN, UserRoles.OPERATOR]

export async function deliveryRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post(
    '/',
    { preHandler: [authenticate, authorize(WRITE_ROLES)] },
    async (request, reply) => {
      const body = DeliverySchema.parse(request.body) as DeliveryBody
      const delivery = await deliveryService.create(request.user!.companyId, body)
      return sendCreated(reply, delivery, 'Entrega criada com sucesso')
    },
  )

  fastify.get(
    '/',
    { preHandler: [authenticate, authorize(READ_ROLES)] },
    async (request, reply) => {
      const deliveries = await deliveryService.findAll(request.user!.companyId)
      return sendSuccess(reply, deliveries)
    },
  )

  fastify.get(
    '/:id',
    { preHandler: [authenticate, authorize(READ_ROLES)] },
    async (request, reply) => {
      const { id } = request.params as { id: string }
      const delivery = await deliveryService.findById(id, request.user!.companyId)
      return sendSuccess(reply, delivery)
    },
  )

  fastify.patch(
    '/:id',
    { preHandler: [authenticate, authorize(WRITE_ROLES)] },
    async (request, reply) => {
      const { id } = request.params as { id: string }
      const body = UpdateDeliverySchema.parse(request.body) as UpdateDeliveryBody
      const delivery = await deliveryService.update(id, request.user!.companyId, body)
      return sendSuccess(reply, delivery, 'Entrega atualizada com sucesso')
    },
  )

  fastify.delete(
    '/:id',
    { preHandler: [authenticate, authorize(WRITE_ROLES)] },
    async (request, reply) => {
      const { id } = request.params as { id: string }
      await deliveryService.remove(id, request.user!.companyId)
      return sendNoContent(reply)
    },
  )
}
