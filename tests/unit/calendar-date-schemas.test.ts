// Datas de calendario inexistentes nao podem ser aceitas pelos schemas:
// Date.parse normaliza 2026-02-30 para marco, o que gravaria uma data diferente
// da informada pelo usuario.

import { describe, expect, it } from 'vitest'
import { financialTransactionSchema } from '@/modules/financial/financial.schema'
import { createReservationBodySchema } from '@/modules/reservations/reservations.schema'
import { createClientBodySchema, updateClientBodySchema } from '@/modules/clients/clients.schema'
import { createChairBodySchema } from '@/modules/chairs/chairs.schema'

describe('validacao de datas de calendario nos schemas', () => {
  it('rejeita vencimento inexistente na transacao financeira', () => {
    const result = financialTransactionSchema.safeParse({
      reservationId: 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1',
      type: 'charge',
      amount: '250.00',
      dueDate: '2026-02-30',
      description: 'Locacao de poltrona',
    })

    expect(result.success).toBe(false)
  })

  it('rejeita periodo de reserva com dia inexistente', () => {
    const result = createReservationBodySchema.safeParse({
      clientId: 'f19c1f6e-4b7c-4f6f-9f7b-1f0b3a2b8f11',
      chairId: 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710',
      startDate: '2026-02-28',
      endDate: '2026-02-30',
      dailyRate: 100,
    })

    expect(result.success).toBe(false)
  })

  it('rejeita nascimento e cirurgia em data inexistente', () => {
    const base = {
      name: 'Cliente Teste',
      cpf: '529.982.247-25',
      phone: '11999999999',
    }

    expect(
      createClientBodySchema.safeParse({ ...base, birthDate: '2026-02-30' }).success,
    ).toBe(false)
    expect(
      createClientBodySchema.safeParse({ ...base, surgeryDate: '2026-04-31' }).success,
    ).toBe(false)
    expect(updateClientBodySchema.safeParse({ birthDate: '2026-02-30' }).success).toBe(false)
    expect(updateClientBodySchema.safeParse({ surgeryDate: '2026-11-31' }).success).toBe(false)
  })

  it('rejeita aquisicao de poltrona em data inexistente', () => {
    expect(
      createChairBodySchema.safeParse({ code: 'P-01', acquisitionDate: '2026-02-30' }).success,
    ).toBe(false)
  })

  it('mantem datas validas aceitas, inclusive 29 de fevereiro em ano bissexto', () => {
    expect(
      createReservationBodySchema.safeParse({
        clientId: 'f19c1f6e-4b7c-4f6f-9f7b-1f0b3a2b8f11',
        chairId: 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710',
        startDate: '2024-02-29',
        endDate: '2024-03-01',
        dailyRate: 100,
      }).success,
    ).toBe(true)
    expect(
      financialTransactionSchema.safeParse({
        reservationId: 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1',
        type: 'charge',
        amount: '250.00',
        dueDate: '2026-12-20',
        description: 'Locacao de poltrona',
      }).success,
    ).toBe(true)
  })
})
