// =============================================================================
// chair-status.test.ts — Recalculo de status da poltrona
// =============================================================================
//
// O status de uma poltrona NUNCA e devolvido cegamente para `available`.
// Ele e derivado do estado real: bloqueios abertos, reservas ativas e
// reservas futuras. Este teste fixa a tabela de decisao.
// =============================================================================

import { describe, expect, it } from 'vitest'
import { recomputeChairStatus } from '@/modules/chairs/chair-status.recompute'

describe('recomputeChairStatus', () => {
  it('mantem poltrona inativa mesmo com reservas', () => {
    const status = recomputeChairStatus({
      manualStatus: 'inactive',
      hasActiveReservation: true,
      hasPendingReservation: true,
      hasOpenBlock: true,
    })

    expect(status).toBe('inactive')
  })

  it('devolve maintenance quando existe bloqueio aberto', () => {
    const status = recomputeChairStatus({
      manualStatus: 'available',
      hasActiveReservation: false,
      hasPendingReservation: false,
      hasOpenBlock: true,
    })

    expect(status).toBe('maintenance')
  })

  it('devolve rented quando existe reserva ativa', () => {
    const status = recomputeChairStatus({
      manualStatus: 'available',
      hasActiveReservation: true,
      hasPendingReservation: false,
      hasOpenBlock: false,
    })

    expect(status).toBe('rented')
  })

  it('devolve reserved quando existe reserva futura', () => {
    const status = recomputeChairStatus({
      manualStatus: 'available',
      hasActiveReservation: false,
      hasPendingReservation: true,
      hasOpenBlock: false,
    })

    expect(status).toBe('reserved')
  })

  it('libera a poltrona quando nao ha reserva nem bloqueio', () => {
    const status = recomputeChairStatus({
      manualStatus: 'maintenance',
      hasActiveReservation: false,
      hasPendingReservation: false,
      hasOpenBlock: false,
    })

    expect(status).toBe('available')
  })
})
