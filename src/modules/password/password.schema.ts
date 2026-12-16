import { z } from 'zod'

// =============================================================================
// Schemas de recuperacao de senha (AUD-SEC-04)
// =============================================================================

export const forgotPasswordSchema = z
  .object({
    email: z.string().trim().min(1, 'E-mail e obrigatorio').email('Digite um e-mail valido'),
  })
  .strict()

export type ForgotPasswordData = z.infer<typeof forgotPasswordSchema>
