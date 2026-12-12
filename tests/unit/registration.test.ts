// =============================================================================
// registration.test.ts — Rotas de cadastro publico e criacao de usuarios
// =============================================================================
//
// Servicos mockados: aqui o foco e o contrato HTTP (status, envelope, validacao
// Zod e autenticacao). As regras de rollback do servico real sao cobertas em
// registration-service.test.ts, sem mock de modulo.
// =============================================================================

import Fastify, { type FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'

const mocks = vi.hoisted(() => ({
  register:        vi.fn(),
  usersCreateUser: vi.fn(),
}))

vi.mock('@/modules/registration/registration.service', () => ({
  RegistrationService: class {
    register = mocks.register
  },
}))

vi.mock('@/modules/users/users.service', () => ({
  usersService: {
    getMe:      vi.fn(),
    findAll:    vi.fn(),
    findById:   vi.fn(),
    update:     vi.fn(),
    createUser: mocks.usersCreateUser,
  },
}))

vi.mock('@/shared/middleware/authenticate', () => ({
  authenticate: (
    request: { headers: { authorization?: string }; user?: unknown },
    reply: { status: (code: number) => { send: (body: unknown) => unknown } },
  ): Promise<unknown> => {
    if (!request.headers.authorization) {
      return Promise.resolve(
        reply.status(401).send({
          success: false,
          error:   'UNAUTHORIZED',
          message: 'Token não fornecido',
        }),
      )
    }
    request.user = {
      id:        'user-1',
      companyId: COMPANY_ID,
      role:      'admin',
      email:     'test@example.com',
    }
    return Promise.resolve()
  },
}))

import { registrationRoutes } from '@/modules/registration/registration.routes'
import { userRoutes } from '@/modules/users/users.routes'
import { errorHandlerPlugin } from '@/shared/plugins/error-handler'

const VALID_BODY = {
  companyName:     'Clínica Exemplo',
  companyDocument: '11222333000181',
  userName:        'Ana Souza',
  email:           'ana@example.com',
  password:        'Senha1234',
}

describe('POST /auth/register', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = Fastify()
    await app.register(errorHandlerPlugin)
    await app.register(registrationRoutes, { prefix: '/auth' })
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('cadastra a empresa e devolve os identificadores', async () => {
    mocks.register.mockResolvedValue({
      companyId: COMPANY_ID,
      userId:    '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5',
      email:     VALID_BODY.email,
    })

    const response = await app.inject({
      method:  'POST',
      url:     '/auth/register',
      payload: VALID_BODY,
    })

    expect(response.statusCode).toBe(201)
    const body: { success: boolean; data: { companyId: string; email: string } } = response.json()
    expect(body.success).toBe(true)
    expect(body.data.companyId).toBe(COMPANY_ID)
    expect(body.data.email).toBe(VALID_BODY.email)
  })

  it('rejeita payload invalido', async () => {
    const response = await app.inject({
      method:  'POST',
      url:     '/auth/register',
      payload: { email: 'nao-e-email' },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.register).not.toHaveBeenCalled()
  })

  it('rejeita tentativa de definir tenant ou papel pelo payload', async () => {
    const response = await app.inject({
      method:  'POST',
      url:     '/auth/register',
      payload: { ...VALID_BODY, companyId: COMPANY_ID, role: 'super_admin' },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.register).not.toHaveBeenCalled()
  })
})

describe('POST /users', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = Fastify()
    await app.register(errorHandlerPlugin)
    await app.register(userRoutes, { prefix: '/users' })
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('exige autenticacao', async () => {
    const response = await app.inject({
      method:  'POST',
      url:     '/users',
      payload: { name: 'Operador', email: 'op@example.com', password: 'Senha1234', role: 'operator' },
    })

    expect(response.statusCode).toBe(401)
    expect(mocks.usersCreateUser).not.toHaveBeenCalled()
  })

  it('cria o usuario na empresa do administrador autenticado', async () => {
    mocks.usersCreateUser.mockResolvedValue({
      id:        '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5',
      companyId: COMPANY_ID,
      name:      'Operador',
      email:     'op@example.com',
      role:      'operator',
      phone:     null,
      avatarUrl: null,
      active:    true,
      createdAt: '2026-12-12T00:00:00.000Z',
      updatedAt: '2026-12-12T00:00:00.000Z',
    })

    const response = await app.inject({
      method:  'POST',
      url:     '/users',
      headers: { authorization: 'Bearer token' },
      payload: { name: 'Operador', email: 'op@example.com', password: 'Senha1234', role: 'operator' },
    })

    expect(response.statusCode).toBe(201)
    expect(mocks.usersCreateUser).toHaveBeenCalledTimes(1)
    const call = mocks.usersCreateUser.mock.calls[0]
    expect(call[0]).toBe(COMPANY_ID)
    expect(call[2]).toMatchObject({ email: 'op@example.com', role: 'operator' })
  })

  it('rejeita criacao de super_admin', async () => {
    const response = await app.inject({
      method:  'POST',
      url:     '/users',
      headers: { authorization: 'Bearer token' },
      payload: {
        name:     'Root',
        email:    'root@example.com',
        password: 'Senha1234',
        role:     'super_admin',
      },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.usersCreateUser).not.toHaveBeenCalled()
  })
})
