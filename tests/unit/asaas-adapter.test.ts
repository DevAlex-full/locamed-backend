// =============================================================================
// asaas-adapter.test.ts — Adapter HTTP do Asaas
// =============================================================================
//
// O client HTTP é injetado e todos os testes usam mock. Nenhuma requisição de
// rede, cobrança real ou credencial verdadeira é utilizada nesta suíte.
// =============================================================================

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from '@/config/env'
import { AppError } from '@/shared/errors'
import { AsaasAdapter } from '@/modules/financial/asaas/adapters/asaas.adapter'
import { AsaasService } from '@/modules/financial/asaas/services/asaas.service'
import {
  AsaasPaymentStatus,
  type IAsaasAdapter,
} from '@/modules/financial/asaas/types/asaas.types'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('AsaasAdapter', () => {
  const http = vi.fn<typeof fetch>()
  let adapter: AsaasAdapter

  beforeEach(() => {
    vi.clearAllMocks()
    adapter = new AsaasAdapter({
      apiKey: 'test-key',
      baseUrl: 'https://asaas.test/api/v3/',
      http,
    })
  })

  it('cria cliente pela API usando a chave somente no cabeçalho', async () => {
    http.mockResolvedValue(jsonResponse({ id: 'cus_123' }))
    const customer = {
      name: 'Cliente Teste',
      cpfCnpj: '00000000000',
      email: 'cliente@example.com',
      phone: '11999999999',
    }

    await expect(adapter.createCustomer(customer)).resolves.toEqual({ id: 'cus_123' })
    expect(http).toHaveBeenCalledWith(
      'https://asaas.test/api/v3/customers',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          access_token: 'test-key',
          'Content-Type': 'application/json',
        }) as Record<string, unknown>,
        body: JSON.stringify(customer),
      }),
    )
  })

  it('cria cobrança com valor e vencimento e devolve os links do provedor', async () => {
    http.mockResolvedValue(
      jsonResponse({
        id: 'pay_123',
        invoiceUrl: 'https://asaas.test/i/pay_123',
        paymentUrl: 'https://asaas.test/p/pay_123',
      }),
    )

    const result = await adapter.createPayment(
      'cus_123',
      250,
      new Date('2026-12-20T12:00:00.000Z'),
      'Locação de poltrona',
    )

    expect(result).toEqual({
      id: 'pay_123',
      invoiceUrl: 'https://asaas.test/i/pay_123',
      paymentUrl: 'https://asaas.test/p/pay_123',
    })
    const init = http.mock.calls[0]?.[1]
    expect(JSON.parse(String(init?.body))).toEqual({
      customer: 'cus_123',
      billingType: 'UNDEFINED',
      value: 250,
      dueDate: '2026-12-20',
      description: 'Locação de poltrona',
    })
  })

  it('busca cliente por CPF/CNPJ e devolve o primeiro resultado', async () => {
    http.mockResolvedValue(jsonResponse({ data: [{ id: 'cus_123' }] }))

    await expect(adapter.findCustomerByCpfCnpj('000.000.000-00')).resolves.toEqual({
      id: 'cus_123',
    })
    expect(http).toHaveBeenCalledWith(
      'https://asaas.test/api/v3/customers?cpfCnpj=000.000.000-00',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('devolve null quando nao existe cliente com o CPF/CNPJ informado', async () => {
    http.mockResolvedValue(jsonResponse({ data: [] }))

    await expect(adapter.findCustomerByCpfCnpj('00000000000')).resolves.toBeNull()
  })

  it('consulta o status da cobrança pelo identificador externo', async () => {
    http.mockResolvedValue(jsonResponse({ status: 'RECEIVED' }))

    await expect(adapter.getPaymentStatus('pay_123')).resolves.toEqual({
      status: AsaasPaymentStatus.RECEIVED,
    })
    expect(http).toHaveBeenCalledWith(
      'https://asaas.test/api/v3/payments/pay_123',
      expect.objectContaining({ method: 'GET' }),
    )
  })

  it('solicita estorno com o valor informado', async () => {
    http.mockResolvedValue(jsonResponse({ id: 'pay_123' }))

    await expect(adapter.refundPayment('pay_123', 100)).resolves.toEqual({ id: 'pay_123' })
    expect(http).toHaveBeenCalledWith(
      'https://asaas.test/api/v3/payments/pay_123/refund',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ value: 100 }) }),
    )
  })

  it('converte erro HTTP do provedor em erro operacional 502', async () => {
    http.mockResolvedValue(
      jsonResponse({ errors: [{ description: 'Cobrança não encontrada.' }] }, 404),
    )

    const promise = adapter.getPaymentStatus('pay_inexistente')
    await expect(promise).rejects.toBeInstanceOf(AppError)
    await expect(promise).rejects.toMatchObject({
      statusCode: 502,
      code: 'ASAAS_API_ERROR',
    })
  })

  it('converte falha de rede em erro operacional sem chamar a API novamente', async () => {
    http.mockRejectedValue(new Error('socket indisponível'))

    const promise = adapter.getPaymentStatus('pay_123')
    await expect(promise).rejects.toMatchObject({
      statusCode: 502,
      code: 'ASAAS_UNAVAILABLE',
    })
    expect(http).toHaveBeenCalledTimes(1)
  })

  it('rejeita resposta de sucesso com formato inválido', async () => {
    http.mockResolvedValue(jsonResponse({ id: 123 }))

    await expect(adapter.createCustomer({
      name: 'Cliente Teste',
      cpfCnpj: '00000000000',
      email: 'cliente@example.com',
      phone: '11999999999',
    })).rejects.toMatchObject({
      statusCode: 502,
      code: 'ASAAS_INVALID_RESPONSE',
    })
  })

  it('responde 503 sem chamar a API quando a credencial não está configurada', async () => {
    const previousKey = env.ASAAS_API_KEY
    env.ASAAS_API_KEY = undefined
    try {
      const unconfigured = new AsaasAdapter({ http })

      await expect(unconfigured.getPaymentStatus('pay_123')).rejects.toMatchObject({
        statusCode: 503,
        code: 'ASAAS_NOT_CONFIGURED',
      })
      expect(http).not.toHaveBeenCalled()
    } finally {
      env.ASAAS_API_KEY = previousKey
    }
  })
})

describe('AsaasService', () => {
  function makeAdapter(overrides: Partial<IAsaasAdapter> = {}): IAsaasAdapter {
    return {
      createCustomer: vi.fn(),
      createPayment: vi.fn(),
      findCustomerByCpfCnpj: vi.fn(),
      getPaymentStatus: vi.fn(),
      refundPayment: vi.fn(),
      ...overrides,
    }
  }

  it('devolve o resultado tipado da criação de cobrança', async () => {
    const createPayment = vi.fn().mockResolvedValue({ id: 'pay_123' })
    const service = new AsaasService(makeAdapter({ createPayment }))
    const dueDate = new Date('2026-12-20T00:00:00.000Z')

    await expect(
      service.initiatePayment('cus_123', 250, dueDate, 'Locação'),
    ).resolves.toEqual({ id: 'pay_123' })
    expect(createPayment).toHaveBeenCalledWith('cus_123', 250, dueDate, 'Locação')
  })

  it('devolve o status consultado sem alterar o contrato', async () => {
    const adapter = makeAdapter({
      getPaymentStatus: vi.fn().mockResolvedValue({ status: AsaasPaymentStatus.CONFIRMED }),
    })
    const service = new AsaasService(adapter)

    await expect(service.syncPaymentStatus('pay_123')).resolves.toEqual({
      status: AsaasPaymentStatus.CONFIRMED,
    })
  })

  it('reutiliza o cliente Asaas ja existente para o mesmo CPF/CNPJ', async () => {
    const createCustomer = vi.fn()
    const findCustomerByCpfCnpj = vi.fn().mockResolvedValue({ id: 'cus_existente' })
    const service = new AsaasService(makeAdapter({ createCustomer, findCustomerByCpfCnpj }))
    const customer = {
      name: 'Cliente Teste',
      cpfCnpj: '00000000000',
      email: 'cliente@example.com',
      phone: '11999999999',
    }

    await expect(service.ensureCustomer(customer)).resolves.toEqual({ id: 'cus_existente' })
    expect(findCustomerByCpfCnpj).toHaveBeenCalledWith('00000000000')
    expect(createCustomer).not.toHaveBeenCalled()
  })

  it('cria o cliente Asaas quando o CPF/CNPJ ainda nao existe', async () => {
    const createCustomer = vi.fn().mockResolvedValue({ id: 'cus_novo' })
    const findCustomerByCpfCnpj = vi.fn().mockResolvedValue(null)
    const service = new AsaasService(makeAdapter({ createCustomer, findCustomerByCpfCnpj }))
    const customer = {
      name: 'Cliente Teste',
      cpfCnpj: '00000000000',
      email: 'cliente@example.com',
      phone: '11999999999',
    }

    await expect(service.ensureCustomer(customer)).resolves.toEqual({ id: 'cus_novo' })
    expect(createCustomer).toHaveBeenCalledWith(customer)
  })
})
