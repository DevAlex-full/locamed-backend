import { z } from 'zod'

// =============================================================================
// Registration — Schema do cadastro publico de empresa + administrador
// =============================================================================
//
// Regras:
//   - Schema estrito: chaves desconhecidas (incluindo companyId/role) sao
//     rejeitadas. O tenant e o papel administrativo sao definidos pelo servidor.
//   - Documento aceita CPF/CNPJ com ou sem mascara; apenas digitos persistidos.
//   - Senha forte: 8 a 72 caracteres, com letras e numeros.
// =============================================================================

export const passwordSchema = z
  .string()
  .min(8, 'Senha deve ter no mínimo 8 caracteres')
  .max(72, 'Senha deve ter no máximo 72 caracteres')
  .regex(/^(?=.*[A-Za-z])(?=.*\d).+$/, 'Senha deve conter letras e números')

export const emailSchema = z
  .string()
  .trim()
  .email('E-mail inválido')
  .max(255)
  .transform((value) => value.toLowerCase())

export const registerBodySchema = z
  .object({
    companyName: z.string().trim().min(2, 'Nome da empresa obrigatório').max(255),
    companyDocument: z
      .string()
      .trim()
      .transform((value) => value.replace(/\D/g, ''))
      .refine((value) => value.length === 11 || value.length === 14, {
        message: 'Documento deve ser um CPF ou CNPJ válido',
      }),
    companyEmail: emailSchema.optional(),
    userName: z.string().trim().min(2, 'Nome do usuário obrigatório').max(255),
    email: emailSchema,
    password: passwordSchema,
    phone: z.string().trim().max(20).optional(),
  })
  .strict('Campos desconhecidos não são permitidos')

export type RegisterBody = z.infer<typeof registerBodySchema>

export interface RegistrationResult {
  companyId: string
  userId: string
  email: string
}
