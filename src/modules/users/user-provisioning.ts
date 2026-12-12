import { type UserRole } from '@prisma/client'
import { supabaseAdmin } from '@/config/supabase'
import { AppError, ConflictError } from '@/shared/errors'
import { logger } from '@/shared/utils/logger'

// =============================================================================
// User Provisioning — criacao de usuarios no Supabase Auth
// =============================================================================
//
// Helper unico usado pelo cadastro publico (registration) e pela criacao
// administrativa (POST /users). A service role fica somente no backend e o
// `app_metadata` carrega `company_id` e `role`, usados pelo middleware de
// autenticacao para derivar o tenant do JWT.
// =============================================================================

export interface AuthUserInput {
  id: string
  email: string
  password: string
  name: string
  companyId: string
  role: UserRole
}

export interface UserProvisioner {
  createUser(input: AuthUserInput): Promise<void>
  deleteUser(id: string): Promise<void>
}

function isDuplicateEmail(message: string): boolean {
  return /already been registered|already exists|duplicate key/i.test(message)
}

export class SupabaseAuthUserProvisioner implements UserProvisioner {
  async createUser(input: AuthUserInput): Promise<void> {
    const { error } = await supabaseAdmin.auth.admin.createUser({
      // O id do banco e o id do Auth precisam ser o mesmo: o JWT `sub` e o
      // identificador usado em `request.user.id`.
      id: input.id,
      email: input.email,
      password: input.password,
      email_confirm: true,
      user_metadata: { name: input.name },
      app_metadata: { company_id: input.companyId, role: input.role },
    })

    if (error) {
      logger.error(
        { email: input.email, companyId: input.companyId, message: error.message },
        'Falha ao provisionar usuario no Auth',
      )

      if (isDuplicateEmail(error.message)) {
        throw new ConflictError('Já existe um usuário com este e-mail.')
      }

      throw new AppError(
        'Não foi possível criar o usuário na autenticação.',
        502,
        'AUTH_PROVISION_FAILED',
      )
    }
  }

  // Compensacao: remove o usuario do Auth quando o banco falhou depois da
  // criacao. Falha aqui nao mascara o erro original.
  async deleteUser(id: string): Promise<void> {
    const { error } = await supabaseAdmin.auth.admin.deleteUser(id)
    if (error) {
      logger.error({ userId: id, message: error.message }, 'Falha ao remover usuario do Auth')
    }
  }
}
