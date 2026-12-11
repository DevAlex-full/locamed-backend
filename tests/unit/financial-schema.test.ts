import { describe, expect, it } from 'vitest'
import {
  financialListQuerySchema,
  financialStatusUpdateSchema,
  financialTransactionSchema,
} from '@/modules/financial/financial.schema'

const validInput = {
  reservationId: '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5',
  type: 'charge',
  amount: '250.00',
  dueDate: '2026-12-20',
  description: 'Cobrança da reserva',
} as const

describe('financialTransactionSchema', () => {
  it('aceita valor decimal e data ISO como strings', () => {
    const result = financialTransactionSchema.parse(validInput)

    expect(result.amount).toBe('250.00')
    expect(result.dueDate).toBe('2026-12-20')
  })

  it.each(['-1.00', '0.00', 'abc', '10.999'])(
    'rejeita valor monetário inválido: %s',
    (amount) => {
      expect(financialTransactionSchema.safeParse({ ...validInput, amount }).success).toBe(false)
    },
  )

  it('rejeita data fora do formato YYYY-MM-DD', () => {
    expect(
      financialTransactionSchema.safeParse({ ...validInput, dueDate: '20/12/2026' }).success,
    ).toBe(false)
  })

  it('rejeita company_id enviado pelo cliente', () => {
    expect(
      financialTransactionSchema.safeParse({
        ...validInput,
        company_id: 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710',
      }).success,
    ).toBe(false)
  })
})

describe('financialStatusUpdateSchema', () => {
  it('aceita um status do enum Prisma', () => {
    expect(financialStatusUpdateSchema.parse({ status: 'paid' })).toEqual({ status: 'paid' })
  })

  it.each([{ paidAt: '2026-12-10' }, { company_id: 'outra-empresa' }])(
    'rejeita campos controlados pelo servidor: %j',
    (extra) => {
      expect(financialStatusUpdateSchema.safeParse({ status: 'paid', ...extra }).success).toBe(false)
    },
  )
})

describe('financialListQuerySchema', () => {
  it('aplica paginação padrão e valida os enums', () => {
    expect(financialListQuerySchema.parse({})).toMatchObject({ page: 1, limit: 20 })
    expect(financialListQuerySchema.safeParse({ status: 'PAID' }).success).toBe(false)
  })
})
