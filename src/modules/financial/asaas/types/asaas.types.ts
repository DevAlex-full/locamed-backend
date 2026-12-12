export enum AsaasPaymentStatus {
  PENDING = 'PENDING',
  RECEIVED = 'RECEIVED',
  OVERDUE = 'OVERDUE',
  CONFIRMED = 'CONFIRMED',
  REFUNDED = 'REFUNDED'
}

export interface AsaasCustomer {
  id?: string
  name: string
  cpfCnpj: string
  email?: string
  phone: string
  address?: string
  city?: string
  state?: string
  zipCode?: string
}

export interface AsaasPayment {
  id: string
  paymentMethod: string
  value: number
  dueDate: string
  status: AsaasPaymentStatus
  paymentUrl?: string
  invoiceUrl?: string
}

export interface AsaasPaymentResponse {
  id: string
  paymentUrl?: string
  invoiceUrl?: string
}

export interface IAsaasAdapter {
  createCustomer(customer: AsaasCustomer): Promise<{ id: string }>
  findCustomerByCpfCnpj(cpfCnpj: string): Promise<{ id: string } | null>
  createPayment(customerId: string, amount: number, dueDate: Date, description: string): Promise<AsaasPaymentResponse>
  getPaymentStatus(paymentId: string): Promise<{ status: AsaasPaymentStatus }>
  refundPayment(paymentId: string, value: number): Promise<{ id: string }>
}

import { z } from 'zod';

// Contrato do webhook validado na rota. Só os campos consumidos pela
// confirmação são exigidos: o Asaas envia muitos outros campos e eventos sem
// cobrança (ex.: CUSTOMER_CREATED) precisam ser aceitos e ignorados, não
// rejeitados com 422.
export const AsaasWebhookSchema = z.object({
  id: z.string().min(1).max(255).optional(),
  event: z.string().min(1).max(100),
  payment: z
    .object({
      id: z.string().min(1).max(150),
      value: z.coerce.number().finite(),
    })
    .optional(),
});

export type AsaasWebhookPayload = z.infer<typeof AsaasWebhookSchema>;
