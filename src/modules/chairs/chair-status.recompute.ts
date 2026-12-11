import type { ChairStatus } from '@prisma/client'

// =============================================================================
// Recalculo puro do status da poltrona
// =============================================================================
//
// O status e uma PROJECAO do estado real (reservas + bloqueios), nunca um
// valor atribuido cegamente. Os booleanos ja sao calculados pelo chamador
// com base na data atual, o que mantem esta funcao deterministica e testavel
// sem banco de dados.
//
// Regras, em ordem de precedencia:
//   1. `inactive` e um estado administrativo e nunca muda sozinho.
//   2. Bloqueio aberto  -> maintenance
//   3. Reserva ativa    -> rented
//   4. Reserva futura   -> reserved
//   5. Caso contrario   -> available
// =============================================================================

export interface ChairStatusInput {
  manualStatus: ChairStatus
  hasActiveReservation: boolean
  hasPendingReservation: boolean
  hasOpenBlock: boolean
}

export function recomputeChairStatus(input: ChairStatusInput): ChairStatus {
  if (input.manualStatus === 'inactive') return 'inactive'
  if (input.hasOpenBlock) return 'maintenance'
  if (input.hasActiveReservation) return 'rented'
  if (input.hasPendingReservation) return 'reserved'
  return 'available'
}
