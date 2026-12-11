import type { TransactionStatus } from '@prisma/client'
import { ValidationError } from '@/shared/errors'

// =============================================================================
// Transições de status das transações financeiras
// =============================================================================
//
// Regras:
//   pending    → processing | paid | failed | cancelled
//   processing → paid | failed | cancelled
//   paid       → refunded
//   failed, refunded e cancelled são estados terminais.
//
// A validação é feita pela aplicação porque o modelo do Prisma não possui
// constraint para transições de status.
// =============================================================================

const ALLOWED_TRANSITIONS: Record<TransactionStatus, TransactionStatus[]> = {
  pending: ['processing', 'paid', 'failed', 'cancelled'],
  processing: ['paid', 'failed', 'cancelled'],
  paid: ['refunded'],
  failed: [],
  refunded: [],
  cancelled: [],
}

export function canTransition(from: TransactionStatus, to: TransactionStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to)
}

export function assertFinancialStatusTransition(
  from: TransactionStatus,
  to: TransactionStatus,
): void {
  if (!canTransition(from, to)) {
    throw new ValidationError(`Transição de status inválida: ${from} → ${to}`)
  }
}
