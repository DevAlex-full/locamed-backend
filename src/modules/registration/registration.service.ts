import { randomUUID } from 'node:crypto'
import { type PrismaClient } from '@prisma/client'
import { prisma } from '@/config/database'
import { ConflictError } from '@/shared/errors'
import {
  SupabaseAuthUserProvisioner,
  type UserProvisioner,
} from '@/modules/users/user-provisioning'
import type { RegisterBody, RegistrationResult } from './registration.schema'

// =============================================================================
// Registration Service — cadastro publico de empresa + administrador
// =============================================================================
//
// Ordem das operacoes (garante ausencia de estado parcial):
//
//   1. Verifica se o e-mail ja existe no banco  → ConflictError (409)
//   2. Cria o usuario no Supabase Auth          → falha aqui: nada no banco
//   3. Cria empresa + usuario no banco (transacao)
//   4. Se a transacao falhar, remove o usuario do Auth (compensacao)
//
// A remocao do Auth e uma compensacao best-effort: se ela falhar, o erro
// original da transacao continua sendo propagado ao cliente.
// =============================================================================

export class RegistrationService {
  constructor(
    private readonly db: PrismaClient = prisma,
    private readonly auth: UserProvisioner = new SupabaseAuthUserProvisioner(),
  ) {}

  async register(input: RegisterBody): Promise<RegistrationResult> {
    const existing = await this.db.user.findFirst({
      where: { email: input.email, deleted_at: null },
      select: { id: true },
    })

    if (existing) {
      throw new ConflictError('Já existe um usuário com este e-mail.')
    }

    const companyId = randomUUID()
    const userId    = randomUUID()

    // 2. Auth primeiro — se falhar, nenhuma escrita no banco acontece.
    await this.auth.createUser({
      id:        userId,
      email:     input.email,
      password:  input.password,
      name:      input.userName,
      companyId,
      role:      'admin',
    })

    // 3. Empresa + usuario no banco, na mesma transacao.
    try {
      await this.db.$transaction(async (tx) => {
        await tx.company.create({
          data: {
            id:       companyId,
            name:     input.companyName,
            document: input.companyDocument,
            email:    input.companyEmail ?? input.email,
            ...(input.phone !== undefined && { phone: input.phone }),
          },
        })

        await tx.user.create({
          data: {
            id:         userId,
            company_id: companyId,
            name:       input.userName,
            email:      input.email,
            role:       'admin',
            ...(input.phone !== undefined && { phone: input.phone }),
          },
        })
      })
    } catch (error) {
      // 4. Compensacao: remove o usuario recem-criado no Auth.
      await this.auth.deleteUser(userId)
      throw error
    }

    return { companyId, userId, email: input.email }
  }
}
