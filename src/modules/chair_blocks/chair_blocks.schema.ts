import { z } from 'zod'

// =============================================================================
// Schemas do modulo de bloqueios de poltrona
// =============================================================================
//
// `company_id` e `blocked_by` NUNCA vem do body: sao derivados da sessao
// autenticada (request.user.companyId / request.user.id).
// As datas aceitam tanto ISO completo quanto `YYYY-MM-DD` (input type=date).
// =============================================================================

const dateString = z
  .string()
  .refine((value) => !Number.isNaN(new Date(value).getTime()), {
    message: 'Data invalida. Use ISO 8601 ou YYYY-MM-DD.',
  })

export const ChairBlockTypeEnum = z.enum([
  'maintenance',
  'sanitization',
  'manual',
  'administrative',
])

export const CreateChairBlockSchema = z
  .object({
    chairId: z.string().uuid('Poltrona invalida'),
    type: ChairBlockTypeEnum,
    reason: z.string().min(3, 'Informe um motivo com pelo menos 3 caracteres').max(2000),
    startDate: dateString,
    endDate: dateString,
    notes: z.string().max(2000).nullish(),
  })
  .refine((data) => new Date(data.endDate) >= new Date(data.startDate), {
    message: 'A data final deve ser igual ou posterior a data inicial.',
    path: ['endDate'],
  })

export type CreateChairBlockBody = z.infer<typeof CreateChairBlockSchema>

export const ListChairBlockQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  type: ChairBlockTypeEnum.optional(),
})

export type ListChairBlockQuery = z.infer<typeof ListChairBlockQuerySchema>

export const ChairBlockIdParamsSchema = z.object({
  id: z.string().uuid('Identificador de bloqueio invalido'),
})
