import { type FastifyPluginCallback } from 'fastify'
import { authenticate } from '@/shared/middleware/authenticate'
import { authorize } from '@/shared/middleware/authorize'
import { UserRoles } from '@/shared/types/common'
import { sendSuccess } from '@/shared/utils/response'
import { ReportsService } from './reports.service'
import { reportPeriodQuerySchema, resolveReportPeriod } from './reports.schema'

// =============================================================================
// Reports Routes — relatorios da empresa autenticada
// =============================================================================
//
// O tenant vem exclusivamente do JWT. O relatorio CSV responde como anexo
// (text/csv) e nunca expoe dados de outra empresa.
// =============================================================================

const reportRoles = [UserRoles.ADMIN, UserRoles.SUPER_ADMIN, UserRoles.OPERATOR]

export const reportRoutes: FastifyPluginCallback = (app, _opts, done) => {
  const service = new ReportsService()

  app.get(
    '/financial',
    {
      preHandler: [authenticate, authorize(reportRoles)],
      schema: {
        tags: ['Reports'],
        summary: 'Relatorio financeiro do periodo',
        security: [{ BearerAuth: [] }],
        // A validacao do periodo e feita por Zod (422), nao por JSON Schema.
        querystring: {
          type: 'object',
          properties: {
            from: { type: 'string' },
            to: { type: 'string' },
          },
        },
      },
    },
    async (request, reply) => {
      const query = reportPeriodQuerySchema.parse(request.query)
      const { from, to } = resolveReportPeriod(query)

      const result = await service.financial(request.user!.companyId, from, to)

      return sendSuccess(reply, result)
    },
  )

  app.get(
    '/occupancy',
    {
      preHandler: [authenticate, authorize(reportRoles)],
      schema: {
        tags: ['Reports'],
        summary: 'Relatorio de ocupacao por poltrona',
        security: [{ BearerAuth: [] }],
        // A validacao do periodo e feita por Zod (422), nao por JSON Schema.
        querystring: {
          type: 'object',
          properties: {
            from: { type: 'string' },
            to: { type: 'string' },
          },
        },
      },
    },
    async (request, reply) => {
      const query = reportPeriodQuerySchema.parse(request.query)
      const { from, to } = resolveReportPeriod(query)

      const result = await service.occupancy(request.user!.companyId, from, to)

      return sendSuccess(reply, result)
    },
  )

  app.get(
    '/financial.csv',
    {
      preHandler: [authenticate, authorize(reportRoles)],
      schema: {
        tags: ['Reports'],
        summary: 'Relatorio financeiro em CSV',
        security: [{ BearerAuth: [] }],
        // A validacao do periodo e feita por Zod (422), nao por JSON Schema.
        querystring: {
          type: 'object',
          properties: {
            from: { type: 'string' },
            to: { type: 'string' },
          },
        },
      },
    },
    async (request, reply) => {
      const query = reportPeriodQuerySchema.parse(request.query)
      const { from, to } = resolveReportPeriod(query)

      const csv = await service.financialCsv(request.user!.companyId, from, to)

      return reply
        .type('text/csv; charset=utf-8')
        .header('content-disposition', 'attachment; filename="relatorio-financeiro.csv"')
        .send(csv)
    },
  )

  done()
}
