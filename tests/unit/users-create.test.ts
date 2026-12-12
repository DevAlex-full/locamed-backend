// =============================================================================
// users-create.test.ts — Criacao administrativa de usuarios (POST /users)
// =============================================================================
//
// Dubles injetados no construtor: repositorio, provisionador do Auth e auditoria.
// Nenhuma chamada real ao Supabase Auth ou ao banco.
// =============================================================================

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { type User } from '@prisma/client'
import { AppError, ConflictError } from '@/shared/errors'
import { UsersService } from '@/modules/users/users.service'
import { createUserBodySchema } from '@/modules/users/users.schema'
import type { UserRepository } from '@/modules/users/users.repository'
import type { UserProvisioner } from '@/modules/users/user-provisioning'
import type { AuthenticatedUser } from '@/shared/types/common'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'

const ADMIN: AuthenticatedUser = {
  id:        '7d9c1f54-2b1c-4f0a-9f2b-6f0b6c1f2a01',
  companyId: COMPANY_ID,
  role:      'admin',
  email:     'admin@example.com',
}

const BODY = {
  name:     'Operador',
  email:    'op@example.com',
  password: 'Senha1234',
  role:     'operator',
} as const

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id:         '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5',
    company_id: COMPANY_ID,
    name:       BODY.name,
    email:      BODY.email,
    role:       'operator',
    phone:      null,
    avatar_url: null,
    active:     true,
    deleted_at: null,
    created_at: new Date('2026-12-12T00:00:00.000Z'),
    updated_at: new Date('2026-12-12T00:00:00.000Z'),
    ...overrides,
  }
}

interface FakeRepository {
  findByEmail: ReturnType<typeof vi.fn>
  create:      ReturnType<typeof vi.fn>
}

interface FakeAuth {
  createUser: ReturnType<typeof vi.fn>
  deleteUser: ReturnType<typeof vi.fn>
}

interface FakeAudit {
  log: ReturnType<typeof vi.fn>
}

function makeRepository(): FakeRepository {
  return {
    findByEmail: vi.fn().mockResolvedValue(null),
    create:      vi.fn().mockImplementation((data: { id: string }) =>
      Promise.resolve(makeUser({ id: data.id })),
    ),
  }
}

function makeAuth(): FakeAuth {
  return {
    createUser: vi.fn().mockResolvedValue(undefined),
    deleteUser: vi.fn().mockResolvedValue(undefined),
  }
}

function makeService(): {
  service: UsersService
  repository: FakeRepository
  auth: FakeAuth
  audit: FakeAudit
} {
  const repository = makeRepository()
  const auth       = makeAuth()
  const audit      = { log: vi.fn().mockResolvedValue(undefined) }

  const service = new UsersService(
    repository as unknown as UserRepository,
    auth as unknown as UserProvisioner,
    audit,
  )

  return { service, repository, auth, audit }
}

describe('UsersService.createUser', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('provisiona no Auth com a empresa do administrador e audita a criacao', async () => {
    const { service, repository, auth, audit } = makeService()

    const result = await service.createUser(COMPANY_ID, ADMIN, BODY, {
      ip:        '127.0.0.1',
      userAgent: 'vitest',
    })

    expect(auth.createUser).toHaveBeenCalledTimes(1)
    const authInput = auth.createUser.mock.calls[0][0] as {
      id: string
      companyId: string
      role: string
      password: string
    }
    expect(authInput.companyId).toBe(COMPANY_ID)
    expect(authInput.role).toBe('operator')
    expect(authInput.password).toBe(BODY.password)
    expect(authInput.id).toBe(result.id)

    expect(repository.create).toHaveBeenCalledWith({
      id:         result.id,
      company_id: COMPANY_ID,
      name:       BODY.name,
      email:      BODY.email,
      role:       'operator',
    })

    expect(audit.log).toHaveBeenCalledTimes(1)
    const auditInput = audit.log.mock.calls[0][0] as {
      companyId: string
      userId: string
      entity: string
      entityId: string
      newValues: { password?: string }
    }
    expect(auditInput.companyId).toBe(COMPANY_ID)
    expect(auditInput.userId).toBe(ADMIN.id)
    expect(auditInput.entity).toBe('users')
    expect(auditInput.entityId).toBe(result.id)
    // Senha nunca entra na auditoria
    expect(auditInput.newValues.password).toBeUndefined()

    expect(result.companyId).toBe(COMPANY_ID)
    expect(result.email).toBe(BODY.email)
  })

  it('rejeita e-mail duplicado sem chamar o Auth', async () => {
    const { service, repository, auth } = makeService()
    repository.findByEmail.mockResolvedValue(makeUser())

    await expect(
      service.createUser(COMPANY_ID, ADMIN, BODY, {}),
    ).rejects.toBeInstanceOf(ConflictError)

    expect(auth.createUser).not.toHaveBeenCalled()
    expect(repository.create).not.toHaveBeenCalled()
  })

  it('nao grava no banco quando o Auth falha', async () => {
    const { service, repository, auth } = makeService()
    auth.createUser.mockRejectedValue(
      new AppError('Falha ao provisionar.', 502, 'AUTH_PROVISION_FAILED'),
    )

    await expect(
      service.createUser(COMPANY_ID, ADMIN, BODY, {}),
    ).rejects.toMatchObject({ statusCode: 502 })

    expect(repository.create).not.toHaveBeenCalled()
    expect(auth.deleteUser).not.toHaveBeenCalled()
  })

  it('remove o usuario do Auth quando o banco falha', async () => {
    const { service, repository, auth } = makeService()
    repository.create.mockRejectedValue(new Error('falha no banco'))

    await expect(
      service.createUser(COMPANY_ID, ADMIN, BODY, {}),
    ).rejects.toThrow('falha no banco')

    expect(auth.deleteUser).toHaveBeenCalledTimes(1)
  })
})

describe('createUserBodySchema', () => {
  it('rejeita super_admin e aceita os papeis operacionais', () => {
    expect(
      createUserBodySchema.safeParse({ ...BODY, role: 'super_admin' }).success,
    ).toBe(false)

    for (const role of ['admin', 'operator', 'driver', 'medical_partner', 'clinic_partner']) {
      expect(createUserBodySchema.safeParse({ ...BODY, role }).success).toBe(true)
    }
  })

  it('rejeita campos desconhecidos e normaliza o e-mail', () => {
    expect(
      createUserBodySchema.safeParse({ ...BODY, companyId: 'outra-empresa' }).success,
    ).toBe(false)

    const parsed = createUserBodySchema.parse({ ...BODY, email: 'OP@Example.com' })
    expect(parsed.email).toBe('op@example.com')
  })
})
