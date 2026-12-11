// =============================================================================
// Filtros com isolamento de tenant
// =============================================================================
//
// Regra de seguranca: `company_id` e aplicado DEPOIS de qualquer spread de
// filtros vindos da requisicao. Assim, mesmo que um cliente envie
// `?company_id=outra-empresa`, o filtro final continua sendo a empresa do
// usuario autenticado.
// =============================================================================

export function buildScopedWhere<T extends object>(
  companyId: string,
  base: T,
  filters?: Partial<T>,
): T & { company_id: string } {
  return {
    ...base,
    ...(filters ?? {}),
    company_id: companyId,
  }
}
