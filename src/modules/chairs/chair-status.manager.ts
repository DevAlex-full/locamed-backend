import { ChairStatus } from './chairs.schema'

export const ChairStatusManager = {
  // Defines the hierarchy of status priority
  // If a chair has an active reservation, it MUST be in a reserved/rented state regardless of manual override
  calculateStatus(currentStatus: ChairStatus, hasActiveReservation: boolean, hasPendingReservation: boolean, isUnderMaintenance: boolean): ChairStatus {
    if (isUnderMaintenance) return 'maintenance'
    if (hasActiveReservation) return 'rented'
    if (hasPendingReservation) return 'reserved'
    return currentStatus
  },
  
  // Validates if a status transition is allowed
  canTransition(from: ChairStatus, to: ChairStatus): boolean {
    // Ciclo operacional completo do enum ChairStatus:
    //   available -> reserved -> in_delivery -> rented -> in_pickup -> sanitization -> available
    // O cancelamento de uma reserva libera a poltrona (reserved/in_delivery -> available).
    // 'cancelled' nao e um ChairStatus e nao pode ser alvo de transicao.
    const allowedTransitions: Record<ChairStatus, ChairStatus[]> = {
      available: ['reserved', 'maintenance', 'inactive'],
      reserved: ['in_delivery', 'rented', 'available'],
      in_delivery: ['rented', 'available'],
      rented: ['in_pickup', 'sanitization', 'maintenance'],
      in_pickup: ['sanitization', 'maintenance'],
      sanitization: ['available', 'maintenance'],
      maintenance: ['available', 'inactive'],
      inactive: ['available', 'maintenance'],
    }
    return (allowedTransitions[from] || []).includes(to)
  }
}
