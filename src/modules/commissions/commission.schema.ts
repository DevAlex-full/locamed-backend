import { z } from 'zod'

// =============================================================================
// Schemas de comissoes
// =============================================================================
//
// O VALOR da comissao nao e informado pelo cliente: ele e calculado no
// backend a partir do valor final da reserva e da taxa do parceiro.
// O body carrega apenas os vinculos (parceiro + reserva) e observacoes.
// Status segue o enum Prisma CommissionStatus: pending/approved/paid/cancelled.
// =============================================================================

export const CommissionStatusEnum = z.enum(['pending', 'approved', 'paid', 'cancelled'])

export const CreateCommissionSchema = z.object({
  partnerId: z.string().uuid('Parceiro invalido'),
  reservationId: z.string().uuid('Reserva invalida'),
  notes: z.string().max(2000).optional(),
})

export type CreateCommissionData = z.infer<typeof CreateCommissionSchema>

export const ListCommissionQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: CommissionStatusEnum.optional(),
  partnerId: z.string().uuid().optional(),
})

export type ListCommissionQuery = z.infer<typeof ListCommissionQuerySchema>

export const PayCommissionSchema = z.object({
  paymentDate: z
    .string()
    .refine((value) => !Number.isNaN(new Date(value).getTime()), {
      message: 'Data de pagamento invalida.',
    })
    .optional(),
})

export type PayCommissionData = z.infer<typeof PayCommissionSchema>

export interface CommissionDto {
  id: string
  company_id: string
  partner_id: string
  reservation_id: string
  amount: string
  percentage: string
  status: z.infer<typeof CommissionStatusEnum>
  paid_at: Date | null
  notes: string | null
  created_at: Date
  updated_at: Date
}
