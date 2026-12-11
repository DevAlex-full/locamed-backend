// =============================================================================
// routes-auth.test.ts — Registro de rotas e protecao de autenticacao
// =============================================================================
//
// Reproduz dois problemas reais encontrados na auditoria:
//
//   1. Rotas privadas sem o middleware `authenticate` (deliveries, partners,
//      commissions, chair_blocks) — o handler recebia `request.user`
//      indefinido e respondia 500/401 fora do envelope padrao.
//   2. Modulos nunca registrados em `src/app.ts` (chair_blocks, dashboard,
//      availability com prefixo duplicado) — o frontend chamava endpoints que
//      o backend nao servia.
//
// Nenhuma conexao com banco e feita: as requisicoes sem token sao
// interceptadas pelo `authenticate` antes de qualquer acesso a dados.
// =============================================================================

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '@/app'

const PROTECTED_ROUTES = [
  '/clients',
  '/chairs',
  '/reservations',
  '/deliveries',
  '/partners',
  '/commissions',
  '/financial',
  '/contracts',
  '/chair-blocks',
  '/dashboard/stats',
  '/availability',
  '/users',
  '/audit',
] as const

describe('registro de rotas e autenticacao', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = await buildApp()
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  it.each(PROTECTED_ROUTES)(
    'GET %s responde 401 com envelope padrao quando nao ha token',
    async (route) => {
      const response = await app.inject({ method: 'GET', url: route })

      expect(response.statusCode).toBe(401)

      const body = response.json() as {
        success?: boolean
        error?: string
        message?: string
      }

      expect(body.success).toBe(false)
      expect(typeof body.error).toBe('string')
      expect(typeof body.message).toBe('string')
    },
  )

  it('rota inexistente responde 404 com erro ROUTE_NOT_FOUND', async () => {
    const response = await app.inject({ method: 'GET', url: '/rota-inexistente' })

    expect(response.statusCode).toBe(404)

    const body = response.json() as { success?: boolean; error?: string }
    expect(body.success).toBe(false)
    expect(body.error).toBe('ROUTE_NOT_FOUND')
  })
})
