import fp from 'fastify-plugin'
import rateLimit from '@fastify/rate-limit'
import { jwtVerify } from 'jose'
import { type FastifyInstance, type FastifyRequest } from 'fastify'
import { env } from '@/config/env'
import { SUPABASE_JWKS, SUPABASE_JWT_ISSUER, type SupabaseJWTPayload } from '@/config/jwt'

// =============================================================================
// Plugin Rate Limiting
// =============================================================================
//
// Protege a API contra abuso e ataques de força bruta.
// A chave de rate limit e conta+empresa para JWT valido e IP para anonimos.
// Rotas publicas de autenticacao permanecem sempre limitadas por IP.
//
// O rate limit roda antes do preHandler authenticate(). Por isso a chave verifica
// o JWT aqui: decodificar claims sem validar a assinatura permitiria ao cliente
// escolher o proprio bucket. O JWKS continua cacheado pelo jose.
//
//
// Em rotas específicas (ex: /auth/login), um limite mais restritivo
// será configurado diretamente na definição da rota com:
//   config: { rateLimit: { max: 5, timeWindow: '15 minutes' } }
//
// A rota /health não aplica rate limit (ver app.ts).
//
// `trustProxy: true` no Fastify (configurado em app.ts) garante que
// o IP real do cliente seja lido do header X-Forwarded-For no Render.
// =============================================================================

export async function buildRateLimitKey(request: FastifyRequest): Promise<string> {
  const ipKey = `ip:${request.ip}`
  const routeUrl = request.routeOptions.url ?? ''

  // Recuperacao de senha/cadastro nao ganham orcamento extra por Bearer token.
  if (routeUrl.startsWith('/auth/')) return ipKey

  const authorization = request.headers.authorization
  if (!authorization?.startsWith('Bearer ')) return ipKey

  const token = authorization.slice(7)
  if (!token) return ipKey

  try {
    const { payload } = await jwtVerify<SupabaseJWTPayload>(token, SUPABASE_JWKS, {
      issuer: SUPABASE_JWT_ISSUER,
    })
    const companyId = payload.app_metadata?.company_id

    if (!payload.sub || !companyId) return ipKey
    return `account:${companyId}:${payload.sub}`
  } catch {
    // Token invalido/expirado nao pode escolher uma chave de conta arbitraria.
    return ipKey
  }
}

export const rateLimitPlugin = fp(async (app: FastifyInstance) => {
  await app.register(rateLimit, {
    max: env.RATE_LIMIT_MAX,
    timeWindow: env.RATE_LIMIT_WINDOW_MS,
    keyGenerator: buildRateLimitKey,

    // Resposta padronizada quando o limite é excedido
    errorResponseBuilder: (_request, context) => ({
      success: false,
      error: 'RATE_LIMIT_EXCEEDED',
      message: `Limite de requisições excedido. Tente novamente em ${Math.ceil(context.ttl / 1_000)} segundo(s).`,
      retryAfter: Math.ceil(context.ttl / 1_000),
    }),

    // Adiciona headers informativos na resposta:
    // X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset
    addHeadersOnExceeding: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
    },
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
    },
  })
})