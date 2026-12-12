import { z } from 'zod'

// =============================================================================
// Reports Schema — periodo dos relatorios
// =============================================================================
//
// `from` e `to` sao datas de calendario (YYYY-MM-DD) e `from` nunca pode ser
// posterior a `to`. Ambos sao opcionais: sem o cliente, o periodo cobre os
// ultimos 30 dias.
// =============================================================================

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export const reportPeriodQuerySchema = z
  .object({
    from: z.string().regex(DATE_ONLY_PATTERN, 'Data inicial invalida').optional(),
    to: z.string().regex(DATE_ONLY_PATTERN, 'Data final invalida').optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.from || !value.to) return
    if (value.from > value.to) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['from'],
        message: 'Data inicial deve ser anterior ou igual a data final',
      })
    }
  })

export type ReportPeriodQuery = z.infer<typeof reportPeriodQuerySchema>

export interface ReportPeriod {
  from: Date
  to: Date
}

const MS_PER_DAY = 24 * 60 * 60 * 1000

// As datas do periodo sao tratadas como UTC para que o fuso do servidor nao
// altere o dia da competencia.
export function resolveReportPeriod(query: ReportPeriodQuery): ReportPeriod {
  const to = query.to ? new Date(`${query.to}T00:00:00.000Z`) : startOfTodayUtc()
  const from = query.from
    ? new Date(`${query.from}T00:00:00.000Z`)
    : new Date(to.getTime() - 29 * MS_PER_DAY)

  return { from, to }
}

function startOfTodayUtc(): Date {
  const now = new Date()
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0),
  )
}
