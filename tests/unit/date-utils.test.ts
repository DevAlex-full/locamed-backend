import { describe, expect, it } from 'vitest'
import { isValidCalendarDate } from '@/shared/utils/date'

describe('isValidCalendarDate', () => {
  it('aceita datas de calendario existentes', () => {
    expect(isValidCalendarDate('2026-12-20')).toBe(true)
    expect(isValidCalendarDate('2026-01-31')).toBe(true)
    expect(isValidCalendarDate('2024-02-29')).toBe(true)
  })

  it('rejeita dias que nao existem no mes', () => {
    expect(isValidCalendarDate('2026-02-30')).toBe(false)
    expect(isValidCalendarDate('2026-02-29')).toBe(false)
    expect(isValidCalendarDate('2026-04-31')).toBe(false)
    expect(isValidCalendarDate('2026-06-31')).toBe(false)
    expect(isValidCalendarDate('2026-11-31')).toBe(false)
  })

  it('rejeita meses e dias fora do intervalo', () => {
    expect(isValidCalendarDate('2026-13-01')).toBe(false)
    expect(isValidCalendarDate('2026-00-10')).toBe(false)
    expect(isValidCalendarDate('2026-01-00')).toBe(false)
    expect(isValidCalendarDate('2026-01-32')).toBe(false)
  })

  it('rejeita valores fora do formato YYYY-MM-DD', () => {
    expect(isValidCalendarDate('20/12/2026')).toBe(false)
    expect(isValidCalendarDate('2026-12-20T00:00:00Z')).toBe(false)
    expect(isValidCalendarDate('2026-2-3')).toBe(false)
    expect(isValidCalendarDate('')).toBe(false)
    expect(isValidCalendarDate('abcdefgh')).toBe(false)
  })
})
