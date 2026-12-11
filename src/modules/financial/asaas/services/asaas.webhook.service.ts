import { AsaasWebhookPayload } from '../types/asaas.types'
import { FinancialService } from '../../services/financial.service'
import { auditService as defaultAuditService } from '@/modules/audit/audit.service'

type AuditLogger = Pick<typeof defaultAuditService, 'log'>

export class AsaasWebhookService {
  constructor(
    private readonly financialService: FinancialService,
    private readonly auditService: AuditLogger = defaultAuditService,
  ) {}

  validateToken(token: string | undefined): boolean {
    const secretToken = process.env.ASAAS_WEBHOOK_TOKEN || 'default_secret_token'
    return token === secretToken
  }

  async process(payload: AsaasWebhookPayload, userId: string | null = null): Promise<void> {
    // Neste incremento somente pagamentos recebidos alteram o financeiro.
    // Demais eventos continuam fora do escopo e não geram auditoria sem tenant.
    if (payload.event !== 'PAYMENT_RECEIVED' || !payload.payment) {
      return
    }

    // O tenant NUNCA vem do payload nem de um UUID zero: a transação encontrada
    // pelo asaas_id é a fonte do company_id.
    const transaction = await this.financialService.confirmPayment(
      payload.payment.id,
      String(payload.payment.value),
      userId,
    )

    await this.auditService.log({
      userId,
      companyId: transaction.company_id,
      action: 'UPDATE',
      entity: 'AsaasWebhook',
      entityId: payload.payment.id,
      newValues: { event: payload.event, transactionId: transaction.id },
    })
  }
}
