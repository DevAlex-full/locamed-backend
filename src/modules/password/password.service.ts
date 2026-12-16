import type { PrismaClient } from '@prisma/client'
import { prisma } from '@/config/database'
import { env } from '@/config/env'
import { AppError } from '@/shared/errors'
import { auditService as defaultAuditService } from '@/modules/audit/audit.service'
import {
  SupabasePasswordRecoveryProvider,
  type PasswordRecoveryProvider,
} from './password-recovery.provider'

// =============================================================================
// Servico de recuperacao de senha (AUD-SEC-04)
// =============================================================================
//
// Regras de seguranca:
// - a resposta e identica para e-mail existente ou inexistente (anti-enumeracao);
// - o provedor e acionado em ambos os casos, evitando pista por tempo de resposta;
// - a auditoria registra a solicitacao apenas quando ha usuario correspondente,
//   usando o tenant do proprio cadastro (nunca um tenant externo).
// =============================================================================

export class PasswordRecoveryService {
  constructor(
    private readonly db: PrismaClient = prisma,
    private readonly provider: PasswordRecoveryProvider = new SupabasePasswordRecoveryProvider(),
    private readonly audit = defaultAuditService,
  ) {}

  async requestPasswordReset(
    email: string,
    ip?: string | null,
    userAgent?: string | null,
  ): Promise<{ sent: true }> {
    const user = await this.db.user.findFirst({
      where: { email, deleted_at: null },
      select: { id: true, company_id: true, active: true },
    })

    try {
      await this.provider.sendRecoveryEmail(email, `${env.FRONTEND_URL}/reset-password`)
    } catch (error) {
      throw new AppError(
        `Servico de recuperacao de senha indisponivel no momento: ${
          error instanceof Error ? error.message : 'erro desconhecido'
        }`,
        503,
        'PASSWORD_RECOVERY_UNAVAILABLE',
      )
    }

    if (user?.active) {
      await this.audit.log({
        companyId: user.company_id,
        userId: user.id,
        action: 'UPDATE',
        entity: 'users',
        entityId: user.id,
        newValues: { password_reset_requested: true },
        ip,
        userAgent,
      })
    }

    return { sent: true }
  }
}
