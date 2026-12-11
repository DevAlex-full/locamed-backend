import { type FastifyPluginCallback } from 'fastify'
import { prisma } from '@/config/database'
import { authenticate } from '@/shared/middleware/authenticate'
import { authorize } from '@/shared/middleware/authorize'
import { UserRoles } from '@/shared/types/common'
import { sendSuccess } from '@/shared/utils/response'
import { AvailabilityQuerySchema } from '../availability.schema'
import { AvailabilityRepository } from '../repositories/availability.repository'
import { AvailabilityService } from '../services/availability.service'

// =============================================================================
// Rota da visao de disponibilidade
// =============================================================================
//
// Registrada em `src/app.ts` com prefixo `/availability`; a rota interna e
// apenas `/`, portanto o endpoint real e `GET /availability?start&end&chairId`.
// =============================================================================

export const availabilityRoutes: FastifyPluginCallback = (fastify, _opts, done) => {
  const repository = new AvailabilityRepository(prisma)
  const service = new AvailabilityService(repository)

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
      const query = AvailabilityQuerySchema.parse(request.query)
      const calendar = await service.getCalendar(request.user!.companyId, query)
      return sendSuccess(reply, calendar)
    },
  )

  done()
}
