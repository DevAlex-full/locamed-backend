import { z } from 'zod'

// =============================================================================
// Schema da visao de disponibilidade (somente leitura)
// =============================================================================
//
// A disponibilidade e uma VISAO sobre reservas vigentes e bloqueios abertos.
// Nao existe escrita neste modulo: criar/resolver bloqueios e responsabilidade
// de `chair_blocks`. Por isso o unico schema aqui e o da query de consulta.
// =============================================================================

const dateString = z
  .string()
  .refine((value) => !Number.isNaN(new Date(value).getTime()), {
    message: 'Data invalida. Use ISO 8601 ou YYYY-MM-DD.',
  })

export const AvailabilityQuerySchema = z
  .object({
    chairId: z.string().uuid('Poltrona invalida').optional(),
    start: dateString,
    end: dateString,
  })
  .refine((data) => new Date(data.end) >= new Date(data.start), {
    message: 'A data final deve ser igual ou posterior a data inicial.',
    path: ['end'],
  })

export type AvailabilityQuery = z.infer<typeof AvailabilityQuerySchema>
