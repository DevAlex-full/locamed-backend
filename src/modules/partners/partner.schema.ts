import { z } from 'zod'

// =============================================================================
// Schemas de parceiros (medicos e clinicas)
// =============================================================================
//
// `user_id` e `company_id` nao fazem parte do body: o parceiro e sempre
// vinculado ao usuario autenticado e a empresa dele.
// =============================================================================

export const CreatePartnerSchema = z.object({
  name: z.string().min(2, 'Nome e obrigatorio').max(255),
  type: z.enum(['medical', 'clinic']),
  specialty: z.string().max(255).optional(),
  referral_code: z.string().min(3, 'Codigo de indicacao e obrigatorio').max(50),
  commission_rate: z.coerce.number().min(0).max(100),
  active: z.boolean().optional(),
})

export const UpdatePartnerSchema = CreatePartnerSchema.partial()

export type CreatePartnerData = z.infer<typeof CreatePartnerSchema>
export type UpdatePartnerData = z.infer<typeof UpdatePartnerSchema>

export const ListPartnerQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  active: z.coerce.boolean().optional(),
  type: z.enum(['medical', 'clinic']).optional(),
})

export type ListPartnerQuery = z.infer<typeof ListPartnerQuerySchema>

export interface PartnerDto {
  id: string
  company_id: string
  user_id: string
  type: 'medical' | 'clinic'
  name: string
  specialty: string | null
  referral_code: string
  commission_rate: string
  active: boolean
  deleted_at: Date | null
  created_at: Date
  updated_at: Date
}
