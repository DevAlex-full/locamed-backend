// =============================================================================
// registration-service.test.ts — Regras do cadastro publico (servico real)
// =============================================================================
//
// Este arquivo NAO mocka registration.service: o servico real e exercitado com
// dubles de banco e de Auth injetados no construtor. Os testes de rota, que
// mockam o servico, ficam em registration.test.ts — separados porque o vi.mock
// de modulo vale para o arquivo inteiro.
// =============================================================================

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ConflictError } from '@/shared/errors'
import { RegistrationService } from '@/modules/registration/registration.service'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'

const VALID_BODY = {
  companyName:     'Clínica Exemplo',
  companyDocument: '11222333000181',
  userName:        'Ana Souza',
  email:           'ana@example.com',
  password:        'Senha1234',
}

const mocks = vi.hoisted(() => ({
  companyCreate: vi.fn(),
  userCreate:    vi.fn(),
}))

interface FakeDb {
  user: { findFirst: ReturnType<typeof vi.fn> }
  $transaction: ReturnType<typeof vi.fn>
}

interface FakeAuth {
  createUser: ReturnType<typeof vi.fn>
  deleteUser: ReturnType<typeof vi.fn>
}

function makeDb(): FakeDb {
  return {
    user:        { findFirst: vi.fn().mockResolvedValue(null) },
    $transaction: vi.fn(),
  }
}

function makeAuth(): FakeAuth {
  return {
    createUser: vi.fn().mockResolvedValue(undefined),
    deleteUser: vi.fn().mockResolvedValue(undefined),
  }
}

describe('RegistrationService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('cria empresa e usuario com o company_id no app_metadata do Auth', async () => {
    const db   = makeDb()
    const auth = makeAuth()
    const tx   = {
      company: { create: mocks.companyCreate },
      user:    { create: mocks.userCreate },
    }
    db.$transaction.mockImplementation(async (callback: (client: unknown) => Promise<unknown>) =>
      callback(tx),
    )
    mocks.companyCreate.mockResolvedValue({ id: COMPANY_ID })
    mocks.userCreate.mockResolvedValue({ id: 'user-created' })

    const service = new RegistrationService(
      db as unknown as never,
      auth as unknown as never,
    )

    const result = await service.register(VALID_BODY)

    expect(auth.createUser).toHaveBeenCalledTimes(1)
    const authInput = auth.createUser.mock.calls[0][0] as {
      email: string
      companyId: string
      role: string
    }
    expect(authInput.email).toBe(VALID_BODY.email)
    expect(authInput.companyId).toBe(result.companyId)
    expect(authInput.role).toBe('admin')

    expect(mocks.companyCreate).toHaveBeenCalledWith({
      data: {
        id:       result.companyId,
        name:     VALID_BODY.companyName,
        document: VALID_BODY.companyDocument,
        email:    VALID_BODY.email,
      },
    })
    expect(mocks.userCreate).toHaveBeenCalledWith({
      data: {
        id:         result.userId,
        company_id: result.companyId,
        name:       VALID_BODY.userName,
        email:      VALID_BODY.email,
        role:       'admin',
      },
    })
    expect(result.email).toBe(VALID_BODY.email)
  })

  it('nao persiste nada quando o Auth falha', async () => {
    const db   = makeDb()
    const auth = makeAuth()
    auth.createUser.mockRejectedValue(
      new AppError('Falha ao criar usuario no Auth.', 502, 'AUTH_PROVISION_FAILED'),
    )

    const service = new RegistrationService(
      db as unknown as never,
      auth as unknown as never,
    )

    await expect(service.register(VALID_BODY)).rejects.toMatchObject({
      statusCode: 502,
    })
    expect(db.$transaction).not.toHaveBeenCalled()
  })

  it('rejeita e-mail ja cadastrado antes de chamar o Auth', async () => {
    const db = makeDb()
    db.user.findFirst.mockResolvedValue({ id: 'existing' })
    const auth = makeAuth()

    const service = new RegistrationService(
      db as unknown as never,
      auth as unknown as never,
    )

    await expect(service.register(VALID_BODY)).rejects.toBeInstanceOf(ConflictError)
    expect(auth.createUser).not.toHaveBeenCalled()
  })

  it('remove o usuario do Auth quando o banco falha', async () => {
    const db   = makeDb()
    const auth = makeAuth()
    const tx   = {
      company: { create: mocks.companyCreate.mockRejectedValue(new Error('falha no banco')) },
      user:    { create: mocks.userCreate },
    }
    db.$transaction.mockImplementation(async (callback: (client: unknown) => Promise<unknown>) =>
      callback(tx),
    )

    const service = new RegistrationService(
      db as unknown as never,
      auth as unknown as never,
    )

    await expect(service.register(VALID_BODY)).rejects.toThrow('falha no banco')
    expect(auth.deleteUser).toHaveBeenCalledTimes(1)
  })
})
