import { z } from 'zod'
import { env } from '@/config/env'
import { AppError } from '@/shared/errors'
import { logger } from '@/shared/utils/logger'
import {
  AsaasPaymentStatus,
  type AsaasCustomer,
  type AsaasPaymentResponse,
  type IAsaasAdapter,
} from '../types/asaas.types'

const REQUEST_TIMEOUT_MS = 10_000

const idResponseSchema = z.object({ id: z.string().min(1) })

const paymentResponseSchema = z.object({
  id: z.string().min(1),
  paymentUrl: z.string().url().nullish(),
  invoiceUrl: z.string().url().nullish(),
})

const customerListResponseSchema = z.object({
  data: z.array(z.object({ id: z.string().min(1) })),
})

const paymentListResponseSchema = z.object({
  data: z.array(paymentResponseSchema),
})

const paymentStatusResponseSchema = z.object({
  status: z.nativeEnum(AsaasPaymentStatus),
})

const errorResponseSchema = z.object({
  errors: z.array(z.object({ description: z.string() })).optional(),
})

export interface AsaasAdapterOptions {
  apiKey?: string
  baseUrl?: string
  http?: typeof fetch
}

export class AsaasAdapter implements IAsaasAdapter {
  private readonly apiKey: string | undefined
  private readonly baseUrl: string
  private readonly http: typeof fetch

  constructor(options: AsaasAdapterOptions = {}) {
    this.apiKey = options.apiKey ?? env.ASAAS_API_KEY
    this.baseUrl = (options.baseUrl ?? env.ASAAS_API_URL).replace(/\/$/, '')
    this.http = options.http ?? globalThis.fetch
  }

  async createCustomer(customer: AsaasCustomer): Promise<{ id: string }> {
    return this.request('/customers', idResponseSchema, {
      method: 'POST',
      body: JSON.stringify(customer),
    })
  }

  async findCustomerByCpfCnpj(cpfCnpj: string): Promise<{ id: string } | null> {
    const result = await this.request(
      `/customers?cpfCnpj=${encodeURIComponent(cpfCnpj)}`,
      customerListResponseSchema,
      { method: 'GET' },
    )
    // O documento e unico no Asaas: o primeiro resultado e o cliente da cobranca.
    return result.data[0] ?? null
  }

  async createPayment(
    customerId: string,
    amount: number,
    dueDate: Date,
    description: string,
    externalReference?: string,
  ): Promise<AsaasPaymentResponse> {
    const payment = await this.request('/payments', paymentResponseSchema, {
      method: 'POST',
      body: JSON.stringify({
        customer: customerId,
        // O pagador escolhe o metodo no link da cobranca.
        billingType: 'UNDEFINED',
        value: amount,
        dueDate: dueDate.toISOString().slice(0, 10),
        description,
        // Referencia estavel: permite recuperar a cobranca apos timeout e
        // impede duplicidade quando a resposta se perde.
        ...(externalReference ? { externalReference } : {}),
      }),
    })

    return {
      id: payment.id,
      paymentUrl: payment.paymentUrl ?? payment.invoiceUrl ?? undefined,
      invoiceUrl: payment.invoiceUrl ?? undefined,
    }
  }

  async findPaymentByExternalReference(
    externalReference: string,
  ): Promise<AsaasPaymentResponse | null> {
    const result = await this.request(
      `/payments?externalReference=${encodeURIComponent(externalReference)}`,
      paymentListResponseSchema,
      { method: 'GET' },
    )
    const payment = result.data[0]
    if (!payment) return null

    return {
      id: payment.id,
      paymentUrl: payment.paymentUrl ?? payment.invoiceUrl ?? undefined,
      invoiceUrl: payment.invoiceUrl ?? undefined,
    }
  }

  async getPaymentStatus(paymentId: string): Promise<{ status: AsaasPaymentStatus }> {
    return this.request(
      `/payments/${encodeURIComponent(paymentId)}`,
      paymentStatusResponseSchema,
      { method: 'GET' },
    )
  }

  async refundPayment(paymentId: string, value: number): Promise<{ id: string }> {
    return this.request(
      `/payments/${encodeURIComponent(paymentId)}/refund`,
      idResponseSchema,
      { method: 'POST', body: JSON.stringify({ value }) },
    )
  }

  // Cancela (exclui) a cobranca no provedor. Resposta sem corpo: o contrato
  // do Asaas devolve 200 com corpo vazio na exclusao.
  async deletePayment(paymentId: string): Promise<void> {
    await this.requestVoid(`/payments/${encodeURIComponent(paymentId)}`, { method: 'DELETE' })
  }

  private async performRequest(
    path: string,
    init: { method: 'GET' | 'POST' | 'DELETE'; body?: string },
  ): Promise<Response> {
    // Sem credencial a operacao nao e simulada: o servico informa que a
    // integracao precisa ser configurada.
    if (!this.apiKey) {
      throw new AppError(
        'Integracao Asaas nao configurada.',
        503,
        'ASAAS_NOT_CONFIGURED',
      )
    }

    try {
      return await this.http(`${this.baseUrl}${path}`, {
        method: init.method,
        body: init.body,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          access_token: this.apiKey,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (error) {
      // Nao logar headers nem payload: a chave e os dados do cliente ficam fora
      // do registro. Falhas de rede/timeout nao geram nova tentativa automatica.
      logger.error(
        { path, message: error instanceof Error ? error.message : 'network error' },
        'Falha de comunicacao com o Asaas',
      )
      throw new AppError('Nao foi possivel comunicar com o Asaas.', 502, 'ASAAS_UNAVAILABLE')
    }
  }

  private async assertOk(path: string, response: Response): Promise<unknown> {
    const payload: unknown = await response.json().catch(() => null)

    if (!response.ok) {
      const parsedError = errorResponseSchema.safeParse(payload)
      const description = parsedError.success
        ? parsedError.data.errors?.[0]?.description
        : undefined
      logger.warn({ path, status: response.status }, 'Asaas recusou a operacao')
      throw new AppError(
        description ?? 'O Asaas recusou a operacao.',
        502,
        'ASAAS_API_ERROR',
      )
    }

    return payload
  }

  private async request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: { method: 'GET' | 'POST' | 'DELETE'; body?: string },
  ): Promise<T> {
    const response = await this.performRequest(path, init)
    const payload = await this.assertOk(path, response)

    const parsed = schema.safeParse(payload)
    if (!parsed.success) {
      logger.error(
        { path, issues: parsed.error.issues },
        'Resposta do Asaas fora do contrato esperado',
      )
      throw new AppError('Resposta invalida do Asaas.', 502, 'ASAAS_INVALID_RESPONSE')
    }

    return parsed.data
  }

  private async requestVoid(
    path: string,
    init: { method: 'GET' | 'POST' | 'DELETE'; body?: string },
  ): Promise<void> {
    const response = await this.performRequest(path, init)
    await this.assertOk(path, response)
  }
}
