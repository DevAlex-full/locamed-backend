import { NotFoundError } from '@/shared/errors'
import type {
  AvailabilityBlock,
  AvailabilityReservation,
  AvailabilityRepository,
} from '../repositories/availability.repository'
import type { AvailabilityQuery } from '../availability.schema'

// =============================================================================
// Servico da visao de disponibilidade
// =============================================================================
//
// Agrega reservas vigentes e bloqueios abertos da empresa no periodo pedido.
// Quando uma poltrona e informada, a existencia dela NA EMPRESA e validada
// antes da consulta — evita consultar dados de outro tenant.
// =============================================================================

export interface AvailabilityView {
  reservations: AvailabilityReservation[]
  blocks: AvailabilityBlock[]
}

export class AvailabilityService {
  constructor(private readonly repository: AvailabilityRepository) {}

  async getCalendar(companyId: string, query: AvailabilityQuery): Promise<AvailabilityView> {
    if (query.chairId) {
      await this.assertChairBelongsToCompany(companyId, query.chairId)
    }

    const start = new Date(query.start)
    const end = new Date(query.end)

    const [reservations, blocks] = await Promise.all([
      this.repository.findReservations(companyId, query.chairId, start, end),
      this.repository.findBlocks(companyId, query.chairId, start, end),
    ])

    return { reservations, blocks }
  }

  private async assertChairBelongsToCompany(
    companyId: string,
    chairId: string,
  ): Promise<void> {
    const chair = await this.repository.findChair(companyId, chairId)
    if (!chair) throw new NotFoundError('Poltrona')
  }
}
