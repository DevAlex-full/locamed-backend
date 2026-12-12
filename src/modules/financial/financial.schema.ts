import { Prisma, type FinancialTransaction, type TransactionStatus, type TransactionType } from '@prisma/client'
import { z } from 'zod'
import { isValidCalendarDate } from '@/shared/utils/date'

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/

export const financialTransactionSchema = z
  .object({
    reservationId: z.string().uuid('Reserva obrigatoria'),
    type: z.enum(['charge', 'refund', 'commission_payment']),
    amount: z
      .string()
      .regex(MONEY_PATTERN, 'Valor deve ter no maximo duas casas decimais')
      .refine((value) => {
        try {
          return new Prisma.Decimal(value).gt(0)
        } catch {
          return false
        }
      }, 'Valor deve ser positivo'),
    paymentMethod: z.string().max(50).optional(),
    dueDate: z
      .string()
      .regex(ISO_DATE_PATTERN, 'Data de vencimento deve estar no formato YYYY-MM-DD')
      .refine(isValidCalendarDate, 'Data de vencimento inexistente no calendario'),
    description: z.string().min(3, 'Descricao muito curta').max(500),
    metadata: z.record(z.unknown()).optional().default({}),
  })
  .strict()

export const financialStatusUpdateSchema = z
  .object({
    status: z.enum(['pending', 'processing', 'paid', 'failed', 'refunded', 'cancelled']),
  })
  .strict()

export const financialListQuerySchema = z
  .object({
    status: z.enum(['pending', 'processing', 'paid', 'failed', 'refunded', 'cancelled']).optional(),
    type: z.enum(['charge', 'refund', 'commission_payment']).optional(),
    reservationId: z.string().uuid().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()

export type CreateFinancialTransactionData = z.infer<typeof financialTransactionSchema>
export type FinancialStatusUpdateData = z.infer<typeof financialStatusUpdateSchema>
export type FinancialListQuery = z.infer<typeof financialListQuerySchema>

export interface FinancialTransactionFilters {
  status?: TransactionStatus
  type?: TransactionType
  reservationId?: string
}

export type FinancialTransactionDto = {
  id: string
  company_id: string
  reservation_id: string
  type: TransactionType
  amount: string
  status: TransactionStatus
  payment_method: string | null
  asaas_id: string | null
  asaas_link: string | null
  due_date: string
  paid_at: string | null
  description: string
  metadata: Record<string, unknown>
  created_at: string
  updated_at: string
}

function toJsonRecord(value: Prisma.JsonValue): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {}
  }

  return value as Record<string, unknown>
}

export function toFinancialTransactionDto(transaction: FinancialTransaction): FinancialTransactionDto {
  return {
    id: transaction.id,
    company_id: transaction.company_id,
    reservation_id: transaction.reservation_id,
    type: transaction.type,
    amount: new Prisma.Decimal(transaction.amount).toFixed(2),
    status: transaction.status,
    payment_method: transaction.payment_method,
    asaas_id: transaction.asaas_id,
    asaas_link: transaction.asaas_link,
    due_date: transaction.due_date.toISOString(),
    paid_at: transaction.paid_at ? transaction.paid_at.toISOString() : null,
    description: transaction.description,
    metadata: toJsonRecord(transaction.metadata),
    created_at: transaction.created_at.toISOString(),
    updated_at: transaction.updated_at.toISOString(),
  }
}
