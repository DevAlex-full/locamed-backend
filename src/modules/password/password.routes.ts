import { type FastifyPluginCallback } from 'fastify'
import { sendSuccess } from '@/shared/utils/response'
import { forgotPasswordSchema } from './password.schema'
import { PasswordRecoveryService } from './password.service'

// =============================================================================
// Rotas de recuperacao de senha — POST /auth/password/forgot (publico)
// =============================================================================
//
// Limite restritivo por IP contra enumeracao/abuso. A resposta nunca revela se
// o e-mail esta cadastrado.
// =============================================================================

export const passwordRoutes: FastifyPluginCallback = (app, _opts, done) => {
  const service = new PasswordRecoveryService()

  app.post(
    '/password/forgot',
    {
      config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
      schema: {
        tags: ['Auth'],
        summary: 'Solicitar recuperacao de senha',
        description:
          'Envia as instrucoes de redefinicao de senha para o e-mail informado, quando houver cadastro.',
        body: {
          type: 'object',
          // Sem required/format: a validacao de entrada fica no Zod e mantem
          // o envelope 422 do error-handler global.
          properties: { email: { type: 'string' } },
        },
      },
    },
    async (request, reply) => {
      const { email } = forgotPasswordSchema.parse(request.body)

      await service.requestPasswordReset(
        email,
        request.ip,
        request.headers['user-agent'] ?? null,
      )

      return sendSuccess(
        reply,
        { sent: true },
        'Se o e-mail estiver cadastrado, enviaremos as instrucoes de redefinicao de senha.',
      )
    },
  )

  done()
}
