// =============================================================================
// chair-status-manager.test.ts — Transicoes permitidas entre ChairStatus
// =============================================================================
//
// O mapa precisa cobrir TODOS os valores do enum Prisma ChairStatus.
// 'cancelled' e status de reserva, nao de poltrona: cancelar uma reserva
// devolve a poltrona para 'available'.
// =============================================================================

import { describe, expect, it } from 'vitest'
import { ChairStatusManager } from '@/modules/chairs/chair-status.manager'

describe('ChairStatusManager.canTransition', () => {
  it.each([
    ['available', 'reserved'],
    ['available', 'maintenance'],
    ['available', 'inactive'],
    ['reserved', 'in_delivery'],
    ['reserved', 'rented'],
    ['reserved', 'available'],
    ['in_delivery', 'rented'],
    ['in_delivery', 'available'],
    ['rented', 'in_pickup'],
    ['rented', 'sanitization'],
    ['rented', 'maintenance'],
    ['in_pickup', 'sanitization'],
    ['in_pickup', 'maintenance'],
    ['sanitization', 'available'],
    ['maintenance', 'available'],
    ['maintenance', 'inactive'],
    ['inactive', 'available'],
  ] as const)('permite %s -> %s', (from, to) => {
    expect(ChairStatusManager.canTransition(from, to)).toBe(true)
  })

  it.each([
    ['available', 'rented'],
    ['available', 'in_delivery'],
    ['reserved', 'sanitization'],
    ['in_delivery', 'sanitization'],
    ['rented', 'available'],
    ['in_pickup', 'available'],
    ['inactive', 'rented'],
    ['sanitization', 'rented'],
    ['available', 'available'],
  ] as const)('rejeita %s -> %s', (from, to) => {
    expect(ChairStatusManager.canTransition(from, to)).toBe(false)
  })
})
