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

  // Cria o cliente no provedor. A idempotencia por CPF/CNPJ foi REMOVIDA de
  // proposito: reutilizar o cadastro por documento misturava pacientes de
  // empresas diferentes (AUD-FIN-05). O vinculo com o cadastro local (por
  // tenant) e feito em clients.asaas_customer_id.
  async createCustomer(customer: AsaasCustomer): Promise<{ id: string }> {
    try {
      return await this.adapter.createCustomer(customer)
    } catch (error) {
      this.handleError(error, 'createCustomer')
    }
  }

  async initiatePayment(
    customerId: string,
    amount: number,
    dueDate: Date,
    description: string,
    externalReference?: string,
  ): Promise<AsaasPaymentResponse> {
    try {
      return await this.adapter.createPayment(customerId, amount, dueDate, description, externalReference)
    } catch (error) {
      this.handleError(error, 'initiatePayment')
    }
  }

  async findPaymentByExternalReference(
    externalReference: string,
  ): Promise<AsaasPaymentResponse | null> {
    try {
      return await this.adapter.findPaymentByExternalReference(externalReference)
    } catch (error) {
      this.handleError(error, 'findPaymentByExternalReference')
    }
  }

  async cancelPayment(paymentId: string): Promise<void> {
    try {
      await this.adapter.deletePayment(paymentId)
    } catch (error) {
      this.handleError(error, 'cancelPayment')
    }
  }

  async refundPayment(paymentId: string, value: number): Promise<{ id: string }> {
    try {
      return await this.adapter.refundPayment(paymentId, value)
    } catch (error) {
      this.handleError(error, 'refundPayment')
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
