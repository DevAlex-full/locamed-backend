// =============================================================================
// asaas-charge.test.ts — Emissao de cobranca Asaas para transacao financeira
// =============================================================================
//
// Toda a integracao Asaas e mockada: nenhuma requisicao de rede, cobranca real
// ou credencial verdadeira e utilizada nesta suite.
//
// Contrato (AUD-FIN-01): a emissao e RESERVADA no banco antes de qualquer HTTP
// e o identificador externo so e persistido dentro de transacao atomica com a
// reserva. Os cenarios de concorrencia/timeout ficam em
// asaas-charge-lifecycle.test.ts.
// =============================================================================

import { Prisma, type Client, type FinancialTransaction } from '@prisma/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AsaasChargeService } from '@/modules/financial/asaas/services/asaas.charge.service'
import type { AsaasService } from '@/modules/financial/asaas/services/asaas.service'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const TRANSACTION_ID = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'
const RESERVATION_ID = 'c64b2ea1-4b61-4e8b-a2cb-88ce50cc20a1'
const CLIENT_ID = 'f19c1f6e-4b7c-4f6f-9f7b-1f0b3a2b8f11'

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

function makeClient(overrides: Partial<Client> = {}): Client {
  return {
    id: CLIENT_ID,
    company_id: COMPANY_ID,
    name: 'Cliente Teste',
    cpf: '000.000.000-00',
    rg: null,
    birth_date: null,
    phone: '11999999999',
    whatsapp: null,
    email: 'cliente@example.com',
    zip_code: '00000-000',
    address: 'Rua Teste',
    number: '10',
    complement: null,
    neighborhood: 'Centro',
    city: 'Sao Paulo',
    state: 'SP',
    doctor: null,
    hospital: null,
    surgery_date: null,
    notes: null,
    asaas_customer_id: null,
    deleted_at: null,
    created_at: new Date('2026-12-01T12:00:00.000Z'),
    updated_at: new Date('2026-12-01T12:00:00.000Z'),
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

describe('AsaasChargeService', () => {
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
    financialTransaction: {
      findFirst: transactionFindFirst,
      updateMany: transactionUpdateMany,
    },
    reservation: {
      findFirst: reservationFindFirst,
      updateMany: reservationUpdateMany,
    },
    client: {
      updateMany: clientUpdateMany,
      findFirst: clientFindFirst,
    },
    $transaction: transaction,
  }

  const asaas = { createCustomer, initiatePayment, findPaymentByExternalReference } as unknown as AsaasService
  const audit = { log: auditLog }

  let service: AsaasChargeService

  beforeEach(() => {
    vi.clearAllMocks()
    transaction.mockImplementation((callback: (tx: typeof db) => unknown) =>
      Promise.resolve(callback(db)),
    )
    service = new AsaasChargeService(
      db as unknown as ConstructorParameters<typeof AsaasChargeService>[0],
      asaas,
      audit,
    )

    reservationFindFirst.mockResolvedValue({
      id: RESERVATION_ID,
      company_id: COMPANY_ID,
      status: 'confirmed',
      client: makeClient(),
    })
    createCustomer.mockResolvedValue({ id: 'cus_123' })
    clientUpdateMany.mockResolvedValue({ count: 1 })
    clientFindFirst.mockResolvedValue(null)
    initiatePayment.mockResolvedValue({
      id: 'pay_123',
      paymentUrl: 'https://asaas.test/p/pay_123',
    })
    findPaymentByExternalReference.mockResolvedValue(null)
    transactionUpdateMany.mockResolvedValue({ count: 1 })
    reservationUpdateMany.mockResolvedValue({ count: 1 })
    transactionFindFirst
      .mockResolvedValueOnce(makeTransaction())
      .mockResolvedValue(
        makeTransaction({
          asaas_id: 'pay_123',
          asaas_link: 'https://asaas.test/p/pay_123',
          status: 'processing',
        }),
      )
  })

  it('reserva a emissao antes do HTTP e persiste id/link com a reserva em transacao atomica', async () => {
    const result = await service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID)

    const claim = transactionUpdateMany.mock.calls[0][0]
    expect(claim.where).toMatchObject({
      id: TRANSACTION_ID,
      company_id: COMPANY_ID,
      asaas_id: null,
      status: { in: ['pending', 'failed'] },
    })
    expect(claim.data.status).toBe('processing')
    expect(claim.data.charge_attempt_id).toEqual(expect.any(String))
    expect(transactionUpdateMany.mock.invocationCallOrder[0]).toBeLessThan(
      createCustomer.mock.invocationCallOrder[0],
    )

    expect(createCustomer).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Cliente Teste',
        cpfCnpj: '000.000.000-00',
        email: 'cliente@example.com',
        phone: '11999999999',
        // O cliente do provedor fica vinculado ao cadastro (e ao tenant).
        externalReference: CLIENT_ID,
      }),
    )
    expect(clientUpdateMany).toHaveBeenCalledWith({
      where: { id: CLIENT_ID, company_id: COMPANY_ID, asaas_customer_id: null },
      data: { asaas_customer_id: 'cus_123' },
    })
    // externalReference estavel permite recuperar resposta perdida sem duplicar.
    expect(initiatePayment).toHaveBeenCalledWith(
      'cus_123',
      250,
      new Date('2026-12-20T00:00:00.000Z'),
      'Locacao de poltrona',
      TRANSACTION_ID,
    )

    expect(transaction).toHaveBeenCalledTimes(1)
    const persist = transactionUpdateMany.mock.calls.find(
      ([arg]) => arg.data.asaas_id === 'pay_123',
    )?.[0]
    expect(persist?.where).toMatchObject({
      id: TRANSACTION_ID,
      company_id: COMPANY_ID,
      asaas_id: null,
      charge_attempt_id: claim.data.charge_attempt_id,
    })
    expect(persist?.data.status).toBe('processing')
    expect(reservationUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { asaas_charge_id: 'pay_123' } }),
    )
    expect(result.asaas_id).toBe('pay_123')
    expect(result.asaas_link).toBe('https://asaas.test/p/pay_123')
    expect(result.amount).toBe('250.00')
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        companyId: COMPANY_ID,
        entity: 'financial_transactions',
        entityId: TRANSACTION_ID,
      }),
    )
  })

  it('nao emite cobranca duplicada quando a transacao ja possui asaas_id', async () => {
    transactionFindFirst.mockReset()
    transactionFindFirst.mockResolvedValue(
      makeTransaction({ asaas_id: 'pay_123', asaas_link: 'https://asaas.test/p/pay_123' }),
    )

    const result = await service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID)

    expect(result.asaas_id).toBe('pay_123')
    expect(createCustomer).not.toHaveBeenCalled()
    expect(initiatePayment).not.toHaveBeenCalled()
    expect(transactionUpdateMany).not.toHaveBeenCalled()
  })

  it('rejeita transacao de outra empresa sem chamar o Asaas', async () => {
    transactionFindFirst.mockReset()
    transactionFindFirst.mockResolvedValue(null)

    await expect(
      service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID),
    ).rejects.toMatchObject({ statusCode: 404 })
    expect(initiatePayment).not.toHaveBeenCalled()
  })

  it('rejeita transacao que nao e cobranca', async () => {
    transactionFindFirst.mockReset()
    transactionFindFirst.mockResolvedValue(makeTransaction({ type: 'refund' }))

    await expect(
      service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID),
    ).rejects.toMatchObject({ statusCode: 422 })
    expect(initiatePayment).not.toHaveBeenCalled()
  })

  it('rejeita cobranca de reserva cancelada sem chamar o Asaas', async () => {
    reservationFindFirst.mockResolvedValue({
      id: RESERVATION_ID,
      company_id: COMPANY_ID,
      status: 'cancelled',
      client: makeClient(),
    })

    await expect(
      service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID),
    ).rejects.toMatchObject({ statusCode: 409 })
    expect(initiatePayment).not.toHaveBeenCalled()
  })

  it('marca a tentativa como falha recuperavel quando o Asaas recusa a cobranca', async () => {
    initiatePayment.mockRejectedValue(new Error('asaas indisponivel'))

    await expect(
      service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID),
    ).rejects.toThrow('asaas indisponivel')

    const failure = transactionUpdateMany.mock.calls.at(-1)?.[0]
    expect(failure?.data.status).toBe('failed')
    expect(failure?.where.asaas_id).toBeNull()
    expect(failure?.data.metadata).toMatchObject({
      charge_error: 'asaas indisponivel',
      requires_reconciliation: true,
    })
    expect(auditLog).not.toHaveBeenCalled()
  })

  it('reutiliza o cliente Asaas ja vinculado ao cadastro sem recriar no provedor', async () => {
    reservationFindFirst.mockResolvedValue({
      id: RESERVATION_ID,
      company_id: COMPANY_ID,
      status: 'confirmed',
      client: makeClient({ asaas_customer_id: 'cus_vinculado' }),
    })

    await service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID)

    expect(createCustomer).not.toHaveBeenCalled()
    expect(clientUpdateMany).not.toHaveBeenCalled()
    expect(initiatePayment).toHaveBeenCalledWith(
      'cus_vinculado',
      250,
      expect.any(Date),
      expect.any(String),
      TRANSACTION_ID,
    )
  })

  it('adota o cliente vinculado por outra requisicao ao perder o CAS do cadastro', async () => {
    clientUpdateMany.mockResolvedValue({ count: 0 })
    clientFindFirst.mockResolvedValue({ asaas_customer_id: 'cus_concorrente' })

    await service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID)

    expect(initiatePayment).toHaveBeenCalledWith(
      'cus_concorrente',
      250,
      expect.any(Date),
      expect.any(String),
      TRANSACTION_ID,
    )
  })

  it('adota cobranca ja existente no provedor em vez de emitir outra', async () => {
    findPaymentByExternalReference.mockResolvedValue({
      id: 'pay_recovered',
      paymentUrl: 'https://asaas.test/p/pay_recovered',
    })
    transactionFindFirst.mockReset()
    transactionFindFirst
      .mockResolvedValueOnce(makeTransaction())
      .mockResolvedValue(
        makeTransaction({
          status: 'processing',
          asaas_id: 'pay_recovered',
          asaas_link: 'https://asaas.test/p/pay_recovered',
        }),
      )

    const result = await service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID)

    expect(findPaymentByExternalReference).toHaveBeenCalledWith(TRANSACTION_ID)
    expect(createCustomer).not.toHaveBeenCalled()
    expect(initiatePayment).not.toHaveBeenCalled()
    expect(result.asaas_id).toBe('pay_recovered')
  })
})
