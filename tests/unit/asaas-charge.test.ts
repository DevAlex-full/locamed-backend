// =============================================================================
// asaas-charge.test.ts — Emissao de cobranca Asaas para transacao financeira
// =============================================================================
//
// Toda a integracao Asaas e mockada: nenhuma requisicao de rede, cobranca real
// ou credencial verdadeira e utilizada nesta suite.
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
    deleted_at: null,
    created_at: new Date('2026-12-01T12:00:00.000Z'),
    updated_at: new Date('2026-12-01T12:00:00.000Z'),
    ...overrides,
  }
}

describe('AsaasChargeService', () => {
  const transactionFindFirst = vi.fn()
  const transactionUpdateMany = vi.fn()
  const reservationFindFirst = vi.fn()
  const reservationUpdateMany = vi.fn()
  const auditLog = vi.fn()

  const ensureCustomer = vi.fn()
  const initiatePayment = vi.fn()

  const db = {
    financialTransaction: {
      findFirst: transactionFindFirst,
      updateMany: transactionUpdateMany,
    },
    reservation: {
      findFirst: reservationFindFirst,
      updateMany: reservationUpdateMany,
    },
  }

  const asaas = { ensureCustomer, initiatePayment } as unknown as AsaasService
  const audit = { log: auditLog }

  let service: AsaasChargeService

  beforeEach(() => {
    vi.clearAllMocks()
    service = new AsaasChargeService(
      db as unknown as ConstructorParameters<typeof AsaasChargeService>[0],
      asaas,
      audit,
    )

    transactionFindFirst.mockResolvedValue(makeTransaction())
    reservationFindFirst.mockResolvedValue({
      id: RESERVATION_ID,
      company_id: COMPANY_ID,
      status: 'confirmed',
      client: makeClient(),
    })
    ensureCustomer.mockResolvedValue({ id: 'cus_123' })
    initiatePayment.mockResolvedValue({
      id: 'pay_123',
      paymentUrl: 'https://asaas.test/p/pay_123',
    })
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

  it('emite a cobranca com os dados do cliente da reserva e persiste id e link', async () => {
    const result = await service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID)

    expect(transactionFindFirst).toHaveBeenCalledWith({
      where: { id: TRANSACTION_ID, company_id: COMPANY_ID },
    })
    expect(ensureCustomer).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Cliente Teste',
        cpfCnpj: '000.000.000-00',
        email: 'cliente@example.com',
        phone: '11999999999',
      }),
    )
    expect(initiatePayment).toHaveBeenCalledWith(
      'cus_123',
      250,
      new Date('2026-12-20T00:00:00.000Z'),
      'Locacao de poltrona',
    )
    expect(transactionUpdateMany).toHaveBeenCalledWith({
      where: { id: TRANSACTION_ID, company_id: COMPANY_ID, asaas_id: null },
      data: {
        asaas_id: 'pay_123',
        asaas_link: 'https://asaas.test/p/pay_123',
        status: 'processing',
      },
    })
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
    expect(ensureCustomer).not.toHaveBeenCalled()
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

  it('nao sobrescreve o identificador gravado por outra requisicao concorrente', async () => {
    transactionUpdateMany.mockResolvedValue({ count: 0 })

    const result = await service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID)

    expect(result.asaas_id).toBe('pay_123')
    expect(transactionUpdateMany).toHaveBeenCalledTimes(1)
    expect(reservationUpdateMany).not.toHaveBeenCalled()
  })

  it('nao persiste nada quando o Asaas recusa a cobranca', async () => {
    initiatePayment.mockRejectedValue(new Error('asaas indisponivel'))

    await expect(
      service.createChargeForTransaction('user-1', COMPANY_ID, TRANSACTION_ID),
    ).rejects.toThrow('asaas indisponivel')
    expect(transactionUpdateMany).not.toHaveBeenCalled()
    expect(auditLog).not.toHaveBeenCalled()
  })
})
