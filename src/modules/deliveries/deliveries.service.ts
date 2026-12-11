import { prisma } from '@/config/database'
import { NotFoundError } from '@/shared/errors'
import { DeliveryRepository } from './deliveries.repository'
import type { DeliveryBody, UpdateDeliveryBody } from './deliveries.schema'

// =============================================================================
// Serviço de Entregas
// =============================================================================
//
// Toda operação verifica que o recurso pertence à empresa do usuário antes
// de ler ou escrever: uma reserva de outra empresa gera NotFoundError (404),
// nunca um registro cruzado.
// =============================================================================

export const deliveryService = {
  async create(companyId: string, body: DeliveryBody) {
    const reservation = await prisma.reservation.findFirst({
      where: { id: body.reservation_id, company_id: companyId },
      select: { id: true },
    })
    if (!reservation) throw new NotFoundError('Reserva')

    const repository = new DeliveryRepository(prisma)
    return repository.create(companyId, body)
  },

  async findAll(companyId: string) {
    const repository = new DeliveryRepository(prisma)
    return repository.findAll(companyId)
  },

  async findById(id: string, companyId: string) {
    const repository = new DeliveryRepository(prisma)
    const delivery = await repository.findById(id, companyId)
    if (!delivery) throw new NotFoundError('Entrega')
    return delivery
  },

  async update(id: string, companyId: string, body: UpdateDeliveryBody) {
    const repository = new DeliveryRepository(prisma)
    const existing = await repository.findById(id, companyId)
    if (!existing) throw new NotFoundError('Entrega')
    return repository.update(id, companyId, body)
  },

  async remove(id: string, companyId: string) {
    const repository = new DeliveryRepository(prisma)
    const existing = await repository.findById(id, companyId)
    if (!existing) throw new NotFoundError('Entrega')
    return repository.softDelete(id, companyId)
  },
}
