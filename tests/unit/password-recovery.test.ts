// =============================================================================
// password-recovery.test.ts — AUD-SEC-04
// =============================================================================
// Recuperacao de senha pelo Supabase Auth sem revelar quais e-mails existem.
// =============================================================================

import Fastify, { type FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  sendRecoveryEmail: vi.fn(),
  auditLog: vi.fn(),
}))

vi.mock('@/config/database', () => ({
  prisma: { user: { findFirst: mocks.userFindFirst } },
}))

vi.mock('@/modules/audit/audit.service', () => ({
  auditService: { log: mocks.auditLog },
  AuditAction: { UPDATE: 'UPDATE' },
}))

vi.mock('@/modules/password/password-recovery.provider', () => ({
  SupabasePasswordRecoveryProvider: class {
    sendRecoveryEmail = mocks.sendRecoveryEmail
  },
}))

import { passwordRoutes } from '@/modules/password/password.routes'
import { PasswordRecoveryService } from '@/modules/password/password.service'
import type { PasswordRecoveryProvider } from '@/modules/password/password-recovery.provider'
import { errorHandlerPlugin } from '@/shared/plugins/error-handler'

const USER_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const COMPANY_ID = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'

function makeProvider(): PasswordRecoveryProvider {
  return { sendRecoveryEmail: mocks.sendRecoveryEmail }
}

describe('PasswordRecoveryService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.sendRecoveryEmail.mockResolvedValue(undefined)
    mocks.auditLog.mockResolvedValue(undefined)
    mocks.userFindFirst.mockResolvedValue({
      id: USER_ID,
      company_id: COMPANY_ID,
      active: true,
    })
  })

  it('pede o e-mail de recuperacao com o link de redefinicao da aplicacao', async () => {
    const service = new PasswordRecoveryService(
      { user: { findFirst: mocks.userFindFirst } } as never,
      makeProvider(),
      { log: mocks.auditLog } as never,
    )

    await service.requestPasswordReset('usuario@example.com')

    expect(mocks.sendRecoveryEmail).toHaveBeenCalledWith(
      'usuario@example.com',
      expect.stringContaining('/reset-password'),
    )
  })

  it('registra a solicitacao na auditoria do usuario encontrado', async () => {
    const service = new PasswordRecoveryService(
      { user: { findFirst: mocks.userFindFirst } } as never,
      makeProvider(),
      { log: mocks.auditLog } as never,
    )

    await service.requestPasswordReset('usuario@example.com', '203.0.113.10', 'vitest')

    expect(mocks.auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: COMPANY_ID,
        userId: USER_ID,
        entity: 'users',
        entityId: USER_ID,
        newValues: { password_reset_requested: true },
      }),
    )
  })

  it('nao revela nem audita e-mails inexistentes, mas ainda aciona o provedor', async () => {
    mocks.userFindFirst.mockResolvedValue(null)
    const service = new PasswordRecoveryService(
      { user: { findFirst: mocks.userFindFirst } } as never,
      makeProvider(),
      { log: mocks.auditLog } as never,
    )

    await expect(
      service.requestPasswordReset('desconhecido@example.com'),
    ).resolves.toEqual({ sent: true })

    expect(mocks.sendRecoveryEmail).toHaveBeenCalled()
    expect(mocks.auditLog).not.toHaveBeenCalled()
  })
})

describe('POST /auth/password/forgot', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = Fastify({ logger: false })
    await app.register(errorHandlerPlugin)
    await app.register(passwordRoutes, { prefix: '/auth' })
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue(null)
    mocks.sendRecoveryEmail.mockResolvedValue(undefined)
    mocks.auditLog.mockResolvedValue(undefined)
  })

  it('responde 200 com mensagem generica para e-mail valido', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/password/forgot',
      payload: { email: 'usuario@example.com' },
    })

    expect(response.statusCode).toBe(200)
    expect(response.json<{ success: boolean; message: string }>().message).toMatch(
      /instru/i,
    )
  })

  it('responde 422 para e-mail invalido', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/password/forgot',
      payload: { email: 'nao-e-email' },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.sendRecoveryEmail).not.toHaveBeenCalled()
  })
})
