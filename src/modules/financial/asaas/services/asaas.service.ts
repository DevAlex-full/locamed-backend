import { AppError } from '@/shared/errors'
import { logger } from '@/shared/utils/logger'
import { AsaasAdapter } from '../adapters/asaas.adapter'
import type {
  AsaasCustomer,
  AsaasPaymentResponse,
  AsaasPaymentStatus,
  IAsaasAdapter,
} from '../types/asaas.types'

export class AsaasService {
  constructor(private readonly adapter: IAsaasAdapter = new AsaasAdapter()) {}

  // Evita duplicar clientes no provedor: o CPF/CNPJ e a chave natural.
  async ensureCustomer(customer: AsaasCustomer): Promise<{ id: string }> {
    try {
      const existing = await this.adapter.findCustomerByCpfCnpj(customer.cpfCnpj)
      if (existing) return existing
      return await this.adapter.createCustomer(customer)
    } catch (error) {
      this.handleError(error, 'ensureCustomer')
    }
  }

  async initiatePayment(
    customerId: string,
    amount: number,
    dueDate: Date,
    description: string,
  ): Promise<AsaasPaymentResponse> {
    try {
      return await this.adapter.createPayment(customerId, amount, dueDate, description)
    } catch (error) {
      this.handleError(error, 'initiatePayment')
    }
  }

  async syncPaymentStatus(paymentId: string): Promise<{ status: AsaasPaymentStatus }> {
    try {
      return await this.adapter.getPaymentStatus(paymentId)
    } catch (error) {
      this.handleError(error, 'syncPaymentStatus')
    }
  }

  private handleError(error: unknown, operation: string): never {
    logger.error(
      { operation, message: error instanceof Error ? error.message : 'unknown error' },
      'Falha na operacao com o Asaas',
    )
    if (error instanceof AppError) throw error
    throw new AppError('Falha na operacao com o Asaas.', 502, 'ASAAS_UNAVAILABLE')
  }
}

export const asaasService = new AsaasService()
