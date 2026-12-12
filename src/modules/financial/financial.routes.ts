import { type FastifyPluginCallback } from 'fastify'
import { z } from 'zod'
import { prisma } from '@/config/database'
import { authenticate } from '@/shared/middleware/authenticate'
import { authorize } from '@/shared/middleware/authorize'
import { UserRoles } from '@/shared/types/common'
import { sendSuccess, sendCreated, sendPaginated } from '@/shared/utils/response'
import { FinancialService } from './services/financial.service'
import { FinancialRepository } from './repositories/financial.repository'
import { AsaasChargeService } from './asaas/services/asaas.charge.service'
import {
  financialListQuerySchema,
  financialStatusUpdateSchema,
  financialTransactionSchema,
  type FinancialTransactionFilters,
} from './financial.schema'

const financialParamsSchema = z.object({ id: z.string().uuid('Transação inválida') })

const financialRoles = [UserRoles.ADMIN, UserRoles.SUPER_ADMIN, UserRoles.OPERATOR]

export const financialRoutes: FastifyPluginCallback = (app, _opts, done) => {
  const repository = new FinancialRepository(prisma)
  const service = new FinancialService(repository)
  const chargeService = new AsaasChargeService()

  app.get(
    '/',
    {
      preHandler: [authenticate, authorize(financialRoles)],
      schema: {
        tags: ['Financial'],
        summary: 'Listar transações financeiras',
        security: [{ BearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const query = financialListQuerySchema.parse(request.query)

      const filters: FinancialTransactionFilters = {
        status: query.status,
        type: query.type,
        reservationId: query.reservationId,
      }

      const result = await service.listTransactions(
        request.user!.companyId,
        filters,
        query.page,
        query.limit,
      )

      return sendPaginated(reply, result)
    },
  )

  app.post(
    '/',
    {
      preHandler: [authenticate, authorize(financialRoles)],
      schema: {
        tags: ['Financial'],
        summary: 'Criar transação financeira',
        security: [{ BearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const body = financialTransactionSchema.parse(request.body)

      const result = await service.createTransaction(
        request.user!.id,
        request.user!.companyId,
        body,
      )

      return sendCreated(reply, result, 'Transação criada com sucesso.')
    },
  )

  app.patch(
    '/:id/status',
    {
      preHandler: [authenticate, authorize(financialRoles)],
      schema: {
        tags: ['Financial'],
        summary: 'Atualizar status da transação',
        security: [{ BearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const { id } = financialParamsSchema.parse(request.params)
      const body = financialStatusUpdateSchema.parse(request.body)

      const result = await service.updateTransactionStatus(
        request.user!.id,
        request.user!.companyId,
        id,
        body.status,
        request.ip ?? null,
        request.headers['user-agent'] ?? null,
      )

      return sendSuccess(reply, result)
    },
  )

  // Emissao da cobranca no Asaas. A chamada HTTP ao provedor ocorre fora de
  // transacao de banco, sobre um lancamento ja commitado.
  app.post(
    '/:id/charge',
    {
      preHandler: [authenticate, authorize(financialRoles)],
      schema: {
        tags: ['Financial'],
        summary: 'Emitir cobranca Asaas da transacao',
        security: [{ BearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const { id } = financialParamsSchema.parse(request.params)

      const result = await chargeService.createChargeForTransaction(
        request.user!.id,
        request.user!.companyId,
        id,
      )

      return sendSuccess(reply, result, 'Cobrança emitida com sucesso.')
    },
  )

  done()
}
