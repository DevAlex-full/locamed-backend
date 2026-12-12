import { type FastifyPluginCallback } from 'fastify'
import { prisma } from '@/config/database'
import { AppError, UnauthorizedError } from '@/shared/errors'
import { sendSuccess } from '@/shared/utils/response'
import { AsaasWebhookSchema } from '../types/asaas.types'
import { AsaasWebhookService } from '../services/asaas.webhook.service'
import { FinancialService } from '../../services/financial.service'
import { FinancialRepository } from '../../repositories/financial.repository'

// Plugin com callback `done()`: o Fastify/avvio aguarda a promessa retornada ou
// a chamada de `done()`. Uma função síncrona que retorna `void` sem `done()`
// nunca sinaliza o término e trava `app.ready()`.
export const asaasWebhookRoutes: FastifyPluginCallback = (app, _opts, done) => {
  const financialRepo = new FinancialRepository(prisma)
  const financialService = new FinancialService(financialRepo)
  const service = new AsaasWebhookService(financialService)

  app.post('/', async (request, reply) => {
    if (!service.isConfigured()) {
      throw new AppError('Integracao Asaas nao configurada.', 503, 'ASAAS_NOT_CONFIGURED')
    }

    const headerToken = request.headers['asaas-webhook-token']
    const token = Array.isArray(headerToken) ? headerToken[0] : headerToken

    if (!service.validateToken(token)) {
      throw new UnauthorizedError('Token de webhook inválido')
    }

    const payload = AsaasWebhookSchema.parse(request.body)

    // Não há usuário autenticado nem empresa no payload. O usuário de sistema é
    // null e o tenant é derivado da transação localizada pelo Asaas ID.
    const result = await service.process(payload, null)

    if (result.status === 'duplicate') {
      return sendSuccess(reply, { received: true, duplicate: true })
    }

    if (result.status === 'ignored') {
      return sendSuccess(
        reply,
        { received: true, ignored: true, reason: result.reason },
        'Evento ignorado',
        result.reason === 'unknown_transaction' ? 202 : 200,
      )
    }

    return sendSuccess(reply, { received: true })
  })

  done()
}
