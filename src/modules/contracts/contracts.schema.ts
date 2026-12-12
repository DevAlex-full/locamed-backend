import { z } from 'zod'
import type { Contract as PrismaContract } from '@prisma/client'

export type Contract = PrismaContract

// O tenant nunca entra no payload: company_id vem exclusivamente do JWT e a
// versao e sempre calculada pelo servidor (max+1 da reserva).
// storageUrl e o caminho do documento retornado por POST /documents
// (`{company_id}/{document_id}`); o formato e validado aqui e a existencia do
// objeto no bucket e verificada no servico, com o tenant do JWT.
const DOCUMENT_PATH_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const contractSchema = z
  .object({
    reservationId: z.string().uuid('Reserva obrigatoria'),
    storageUrl: z
      .string()
      .max(1000)
      .regex(DOCUMENT_PATH_PATTERN, 'Caminho do documento invalido'),
  })
  .strict()

export const signContractSchema = z
  .object({
    signedAt: z.string().datetime().optional(),
    signedBy: z.string().min(3, 'Nome do assinante obrigatorio').optional(),
    signatureIp: z.string().ip().optional(),
    // Mantido por compatibilidade com o frontend. Nao e persistido porque o
    // modelo Contract ainda nao possui coluna notes; envia-lo ao Prisma causaria
    // erro de argumento desconhecido.
    notes: z.string().max(2000).optional(),
  })
  .strict()

export const listContractQuerySchema = z
  .object({
    reservationId: z.string().uuid().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()

export const contractIdParamsSchema = z.object({
  id: z.string().uuid('Contrato invalido'),
})

export type CreateContractData = z.input<typeof contractSchema>
export type UpdateContractData = z.infer<typeof signContractSchema>

export interface ContractFilters {
  reservationId?: string
}
