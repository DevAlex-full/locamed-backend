import { Prisma } from '@prisma/client'
import { ValidationError } from '@/shared/errors'

// =============================================================================
// Calculo do valor da comissao
// =============================================================================
//
// Funcao pura (sem banco, sem I/O) para que o calculo financeiro possa ser
// testado isoladamente. O dinheiro e manipulado com Decimal do Prisma e
// serializado como string decimal de duas casas — nunca float.
// =============================================================================

export function calculateCommissionAmount(
  finalAmount: string | Prisma.Decimal,
  commissionRate: string | Prisma.Decimal,
): string {
  const amount = new Prisma.Decimal(finalAmount)
  const rate = new Prisma.Decimal(commissionRate)

  if (amount.isNegative() || rate.isNegative()) {
    throw new ValidationError('Valor da reserva e taxa de comissao devem ser positivos.')
  }

  return amount.mul(rate).div(100).toDecimalPlaces(2).toFixed(2)
}
