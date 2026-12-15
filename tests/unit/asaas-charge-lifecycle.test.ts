// =============================================================================
// asaas-charge-lifecycle.test.ts — AUD-FIN-01: concorrencia e falhas externas
// =============================================================================
//
// Provas exigidas pela auditoria:
// - duas requisicoes concorrentes geram no maximo UMA cobranca externa;
// - transacao paga/cancelada nunca volta para processing;
// - timeout/falha externa fica recuperavel e a resposta tardia e adotada pelo
//   externalReference, sem segunda cobranca;
// - perda da corrida na gravacao nao sobrescreve o identificador de outra
//   requisicao nem deixa cobranca orfa invisivel.
// Nenhuma chamada real ao Asaas: gateway e banco sao dubles.
// =============================================================================

import { Prisma, type FinancialTransaction } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AsaasChargeService } from '@/modules/financial/asaas/services/asaas.charge.service'
import type { AsaasService } from '@/modules/financial/asaas/services/asaas.service'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const TRANSACTION_ID = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'
const RESERVATION_ID = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'

function makeTransaction(overrides: Partial<FinancialTransaction> = {}): FinancialTransaction {
  return {
    id: TRANSACTION_ID,
    company_id: COMPANY_ID,
    reservation_id: RESERVATION_ID,
    type: 'charge',
    amount: new Prisma.Decimal('250.00'),
    status: 'pending',
    payment_method: null,
    asaas_id: null,
    asaas_link: null,
    charge_attempt_id: null,
    due_date: new Date('2026-12-20T00:00:00.000Z'),
    paid_at: null,
    description: 'Locacao de poltrona',
    metadata: {},
    created_at: new Date('2026-12-10T12:00:00.000Z'),
    updated_at: new Date('2026-12-10T12:00:00.000Z'),
    ...overrides,
  }
}

interface UpdateManyInput {
  where: Record<string, unknown>
  data: {
    status?: string
    asaas_id?: string | null
    charge_attempt_id?: string
    metadata?: Record<string, unknown>
  }
}

describe('AsaasChargeService — ciclo de vida da emissao', () => {
  const transactionFindFirst = vi.fn()
  const transactionUpdateMany = vi.fn<(input: UpdateManyInput) => Promise<{ count: number }>>()
  const reservationFindFirst = vi.fn()
  const reservationUpdateMany = vi.fn()
  const clientUpdateMany = vi.fn()
  const clientFindFirst = vi.fn()
  const transaction = vi.fn()
  const auditLog = vi.fn()
  const createCustomer = vi.fn()
  const initiatePayment = vi.fn()
  const findPaymentByExternalReference = vi.fn()

  const db = {
    financialTransaction: { findFirst: transactionFindFirst, updateMany: transactionUpdateMany },
    reservation: { findFirst: reservationFindFirst, updateMany: reservationUpdateMany },
    client: { updateMany: clientUpdateMany, findFirst: clientFindFirst },
    $transaction: transaction,
  }
  const asaas = { createCustomer, initiatePayment, findPaymentByExternalReference } as unknown as AsaasService

  let service: AsaasChargeService

  beforeEach(() => {
    vi.clearAllMocks()
    transaction.mockImplementation((callback: (tx: typeof db) => unknown) =>
      Promise.resolve(callback(db)),
    )
    service = new AsaasChargeService(
      db as unknown as ConstructorParameters<typeof AsaasChargeService>[0],
      asaas,
      { log: auditLog },
    )
    reservationFindFirst.mockResolvedValue({
      id: RESERVATION_ID,
      company_id: COMPANY_ID,
      status: 'confirmed',
      client: {
        name: 'Cliente Teste',
        cpf: '000.000.000-00',
        email: null,
        phone: '11999999999',
        address: null,
        city: null,
        state: null,
        zip_code: null,
        asaas_customer_id: null,
      },
    })
    createCustomer.mockResolvedValue({ id: 'cus_123' })
    clientUpdateMany.mockResolvedValue({ count: 1 })
    clientFindFirst.mockResolvedValue(null)
    initiatePayment.mockResolvedValue({ id: 'pay_123', paymentUrl: 'https://asaas.test/p/pay_123' })
    findPaymentByExternalReference.mockResolvedValue(null)
    transactionUpdateMany.mockResolvedValue({ count: 1 })
    reservationUpdateMany.mockResolvedValue({ count: 1 })
    transactionFindFirst.mockResolvedValue(
      makeTransaction({ status: 'processing', asaas_id: 'pay_123' }),
    )
  })

  it('permite no maximo uma cobranca externa em duas requisicoes concorrentes', async () => {
    transactionFindFirst.mockReset()
    transactionFindFirst
      // leitura inicial das duas requisicoes
      .mockResolvedValueOnce(makeTransaction())
      .mockResolvedValueOnce(makeTransaction({ status: 'processing', asaas_id: 'pay_123' }))
      // segunda requisicao le a transacao antes da corrida e depois recarrega
      .mockResolvedValueOnce(makeTransaction())
      .mockResolvedValue(makeTransaction({ status: 'processing', charge_attempt_id: 'outra-tentativa' }))
    transactionUpdateMany
      .mockResolvedValueOnce({ count: 1 }) // primeira reserva a emissao
      .mockResolvedValueOnce({ count: 1 }) // primeira persiste o asaas_id
      .mockResolvedValue({ count: 0 }) // segunda perde a reserva

    const first = await service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID)
    expect(first.asaas_id).toBe('pay_123')

    await expect(
      service.createChargeForTransaction('user-2', COMPANY_ID, TRANSACTION_ID),
    ).rejects.toMatchObject({ statusCode: 409 })

    expect(createCustomer).toHaveBeenCalledTimes(1)
    expect(initiatePayment).toHaveBeenCalledTimes(1)
  })

  it.each(['paid', 'cancelled', 'refunded'] as const)(
    'nao reverte transacao %s para processing nem chama o Asaas',
    async (status) => {
      transactionFindFirst.mockReset()
      transactionFindFirst.mockResolvedValue(makeTransaction({ status }))

      await expect(
        service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID),
      ).rejects.toMatchObject({ statusCode: 409 })

      expect(transactionUpdateMany).not.toHaveBeenCalled()
      expect(initiatePayment).not.toHaveBeenCalled()
    },
  )

  it('nao sobrescreve o identificador de outra requisicao ao perder a corrida na gravacao', async () => {
    transactionFindFirst.mockReset()
    transactionFindFirst
      .mockResolvedValueOnce(makeTransaction())
      .mockResolvedValue(
        makeTransaction({ status: 'processing', asaas_id: 'pay_de_outra_requisicao' }),
      )
    transactionUpdateMany
      .mockResolvedValueOnce({ count: 1 }) // reserva da emissao
      .mockResolvedValue({ count: 0 }) // gravacao perde a corrida

    await expect(
      service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID),
    ).rejects.toMatchObject({ statusCode: 409 })

    expect(reservationUpdateMany).not.toHaveBeenCalled()
    const flagged = transactionUpdateMany.mock.calls.at(-1)?.[0]
    expect(flagged?.data.metadata).toMatchObject({
      requires_reconciliation: true,
      orphan_asaas_payment_id: 'pay_123',
    })
  })

  it('recupera resposta tardia pelo externalReference sem emitir segunda cobranca', async () => {
    // 1a tentativa: timeout depois de o provedor ter criado a cobranca.
    transactionFindFirst.mockReset()
    transactionFindFirst
      .mockResolvedValueOnce(makeTransaction()) // 1a tentativa
      .mockResolvedValueOnce(makeTransaction({ status: 'failed' })) // 2a tentativa
      .mockResolvedValue(
        makeTransaction({
          status: 'processing',
          asaas_id: 'pay_tardio',
          asaas_link: 'https://asaas.test/p/pay_tardio',
        }),
      )
    initiatePayment.mockRejectedValueOnce(new Error('timeout'))

    await expect(
      service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID),
    ).rejects.toThrow('timeout')

    // 2a tentativa: o provedor ja possui a cobranca da 1a tentativa.
    findPaymentByExternalReference.mockResolvedValue({
      id: 'pay_tardio',
      paymentUrl: 'https://asaas.test/p/pay_tardio',
    })

    const result = await service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID)

    expect(result.asaas_id).toBe('pay_tardio')
    expect(initiatePayment).toHaveBeenCalledTimes(1)
    expect(findPaymentByExternalReference).toHaveBeenCalledWith(TRANSACTION_ID)
  })
})
