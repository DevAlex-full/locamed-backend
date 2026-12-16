import Fastify, { type FastifyInstance } from 'fastify'
import { randomUUID } from 'node:crypto'
import { env } from '@/config/env'
import { prisma } from '@/config/database'
import { pinoConfig } from '@/shared/utils/logger'
import { corsPlugin } from '@/shared/plugins/cors'
import { helmetPlugin } from '@/shared/plugins/helmet'
import { rateLimitPlugin } from '@/shared/plugins/rate-limit'
import { swaggerPlugin } from '@/shared/plugins/swagger'
import { errorHandlerPlugin } from '@/shared/plugins/error-handler'
import { multipartPlugin } from '@/shared/plugins/multipart'
import { auditRoutes } from '@/modules/audit/audit.routes'
import { meRoutes, userRoutes } from '@/modules/users/users.routes'
import { registrationRoutes } from '@/modules/registration/registration.routes'
import { passwordRoutes } from '@/modules/password/password.routes'
import { companyRoutes } from '@/modules/companies/companies.routes'
import { clientRoutes } from '@/modules/clients/clients.routes'
import { chairRoutes } from '@/modules/chairs/chairs.routes'
import { reservationRoutes } from '@/modules/reservations/reservations.routes'
import { availabilityRoutes } from '@/modules/availability/routes/availability.routes'
import { deliveryRoutes } from '@/modules/deliveries/deliveries.routes'
import { partnerRoutes } from '@/modules/partners/routes/partner.routes'
import { contractRoutes } from '@/modules/contracts/contracts.routes'
import { documentRoutes } from '@/modules/documents/documents.routes'
import { reportRoutes } from '@/modules/reports/reports.routes'
import { financialRoutes } from '@/modules/financial/financial.routes'
import { commissionRoutes } from '@/modules/commissions/routes/commission.routes'
import { chairBlockRoutes } from '@/modules/chair_blocks/chair_blocks.routes'
import { dashboardRoutes } from '@/modules/dashboard/dashboard.routes'
import { asaasWebhookRoutes } from '@/modules/financial/asaas/routes/asaas.webhook.routes'


export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger:            pinoConfig,
    genReqId:          () => randomUUID(),
    trustProxy:        true,
    connectionTimeout: 30_000,
    bodyLimit:         5 * 1024 * 1024,
  })

  await app.register(helmetPlugin)
  await app.register(corsPlugin)
  await app.register(rateLimitPlugin)
  await app.register(multipartPlugin)
  await app.register(swaggerPlugin)
  await app.register(errorHandlerPlugin)

  app.addHook('onSend', (_request, reply, _payload, done) => {
    void reply.header('X-Request-ID', _request.id)
    done()
  })

  app.get(
    '/health',
    {
      config: { rateLimit: false },
      schema: {
        description: 'Health check da aplicacao e conexao com o banco',
        tags:        ['Health'],
        security:    [],
        response: {
          200: {
            type: 'object',
            properties: {
              success:     { type: 'boolean' },
              status:      { type: 'string' },
              database:    { type: 'string' },
              environment: { type: 'string' },
              timestamp:   { type: 'string' },
            },
          },
          503: {
            type: 'object',
            properties: {
              success:     { type: 'boolean' },
              status:      { type: 'string' },
              database:    { type: 'string' },
              environment: { type: 'string' },
              timestamp:   { type: 'string' },
            },
          },
        },
      },
    },
    async (_request, reply) => {
      let databaseStatus = 'healthy'
      let httpStatus     = 200

      try {
        await prisma.$queryRaw`SELECT 1`
      } catch (error) {
        databaseStatus = 'unhealthy'
        httpStatus     = 503
        app.log.error({ err: error }, 'Health check: falha na conexao com o banco de dados.')
      }

      return reply.status(httpStatus).send({
        success:     httpStatus === 200,
        status:      httpStatus === 200 ? 'healthy' : 'degraded',
        database:    databaseStatus,
        environment: env.NODE_ENV,
        timestamp:   new Date().toISOString(),
      })
    },
  )

  await app.register(auditRoutes,   { prefix: '/audit' })
  await app.register(registrationRoutes, { prefix: '/auth' })
  await app.register(passwordRoutes, { prefix: '/auth' })
  await app.register(meRoutes)
  await app.register(userRoutes,    { prefix: '/users' })
  await app.register(companyRoutes, { prefix: '/companies' })
  await app.register(clientRoutes,      { prefix: '/clients' })
  await app.register(chairRoutes,       { prefix: '/chairs' })
  await app.register(reservationRoutes, { prefix: '/reservations' })
  await app.register(availabilityRoutes, { prefix: '/availability' })
  await app.register(deliveryRoutes,    { prefix: '/deliveries' })
  await app.register(partnerRoutes,     { prefix: '/partners' })
  await app.register(contractRoutes,    { prefix: '/contracts' })
  await app.register(documentRoutes,    { prefix: '/documents' })
  await app.register(reportRoutes,      { prefix: '/reports' })
  await app.register(commissionRoutes, { prefix: '/commissions' })
  await app.register(financialRoutes,   { prefix: '/financial' })
  await app.register(chairBlockRoutes,  { prefix: '/chair-blocks' })
  await app.register(dashboardRoutes,   { prefix: '/dashboard' })
  await app.register(asaasWebhookRoutes, { prefix: '/webhooks/asaas' })

  return app
}
