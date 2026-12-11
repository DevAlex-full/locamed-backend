// =============================================================================
// commission-calc.test.ts — calculo monetario de comissoes
// =============================================================================

import { describe, expect, it } from 'vitest'
import { calculateCommissionAmount } from '@/modules/commissions/commission.calc'

describe('calculateCommissionAmount', () => {
  it('calcula 10% sobre 250.00 como 25.00', () => {
    expect(calculateCommissionAmount('250.00', '10')).toBe('25.00')
  })

  it('arredonda para duas casas decimais', () => {
    expect(calculateCommissionAmount('100.00', '7.5')).toBe('7.50')
    expect(calculateCommissionAmount('33.33', '10')).toBe('3.33')
  })

  it('devolve 0.00 para taxa zero', () => {
    expect(calculateCommissionAmount('250.00', '0')).toBe('0.00')
  })

  it('rejeita valores negativos', () => {
    expect(() => calculateCommissionAmount('-10.00', '10')).toThrow()
    expect(() => calculateCommissionAmount('100.00', '-1')).toThrow()
  })
})
