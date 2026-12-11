import { describe, expect, it } from 'vitest'
import {
  assertFinancialStatusTransition,
  canTransition,
} from '@/modules/financial/financial-status'
import { ValidationError } from '@/shared/errors'
import type { TransactionStatus } from '@prisma/client'

describe('financial-status transitions', () => {
  const allowed: Array<[TransactionStatus, TransactionStatus]> = [
    ['pending', 'processing'],
    ['pending', 'paid'],
    ['pending', 'failed'],
    ['pending', 'cancelled'],
    ['processing', 'paid'],
    ['processing', 'failed'],
    ['processing', 'cancelled'],
    ['paid', 'refunded'],
  ]

  it.each(allowed)('permite %s → %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true)
    expect(() => assertFinancialStatusTransition(from, to)).not.toThrow()
  })

  const forbidden: Array<[TransactionStatus, TransactionStatus]> = [
    ['cancelled', 'paid'],
    ['refunded', 'paid'],
    ['paid', 'pending'],
    ['failed', 'paid'],
    ['pending', 'pending'],
    ['paid', 'paid'],
  ]

  it.each(forbidden)('rejeita %s → %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false)
    expect(() => assertFinancialStatusTransition(from, to)).toThrow(ValidationError)
  })
})
