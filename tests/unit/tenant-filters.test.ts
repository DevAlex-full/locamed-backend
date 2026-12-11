// =============================================================================
// tenant-filters.test.ts — o tenant nunca pode ser sobrescrito por filtros
// =============================================================================

import { describe, expect, it } from 'vitest'
import { buildScopedWhere } from '@/shared/utils/filters'

describe('buildScopedWhere', () => {
  it('ignora company_id enviado pelo cliente e mantem a empresa da sessao', () => {
    const where = buildScopedWhere(
      'empresa-a',
      {},
      { company_id: 'empresa-b' } as Partial<{ company_id: string }>,
    )

    expect(where.company_id).toBe('empresa-a')
  })

  it('preserva os demais filtros junto com a empresa', () => {
    const where = buildScopedWhere('empresa-a', {}, { active: false })

    expect(where).toEqual({ active: false, company_id: 'empresa-a' })
  })

  it('sobrescreve company_id da base pela empresa da sessao', () => {
    const where = buildScopedWhere('empresa-a', { company_id: 'empresa-b' })

    expect(where.company_id).toBe('empresa-a')
  })
})
