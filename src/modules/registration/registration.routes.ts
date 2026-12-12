import { type FastifyPluginCallback } from 'fastify'
import { sendCreated } from '@/shared/utils/response'
import { RegistrationService } from './registration.service'
import { registerBodySchema } from './registration.schema'

// =============================================================================
// Registration Routes — POST /auth/register (publico)
// =============================================================================
//
// Rota aberta, sem authenticate(): e justamente aqui que a primeira empresa
// e o primeiro administrador sao criados. Protegida por rate limit restritivo
// por IP, no mesmo padrao documentado em shared/plugins/rate-limit.ts.
// =============================================================================

export const registrationRoutes: FastifyPluginCallback = (app, _opts, done) => {
  const service = new RegistrationService()

  app.post(
    '/register',
    {
      // Cadastro publico: limite baixo por IP contra criacao em massa.
      config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
      schema: {
        tags:        ['Auth'],
        summary:     'Cadastro de empresa e administrador',
        description: 'Cria a empresa e o usuario administrador no banco e no Supabase Auth.',
        body: {
          type: 'object',
          properties: {
            companyName:     { type: 'string' },
            companyDocument: { type: 'string' },
            companyEmail:    { type: 'string' },
            userName:        { type: 'string' },
            email:           { type: 'string' },
            password:        { type: 'string' },
            phone:           { type: 'string' },
          },
        },
      },
    },
    async (request, reply) => {
      const body   = registerBodySchema.parse(request.body)
      const result = await service.register(body)
      return sendCreated(reply, result, 'Cadastro realizado com sucesso.')
    },
  )

  done()
}
