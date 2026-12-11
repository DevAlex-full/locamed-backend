import { Prisma, type PrismaClient } from '@prisma/client'
import type { Contract, ContractFilters } from '../contracts.schema'

export interface IContractRepository {
  create(data: Prisma.ContractUncheckedCreateInput): Promise<Contract>
  findById(id: string, companyId: string): Promise<Contract | null>
  findByReservation(reservationId: string, companyId: string): Promise<Contract[]>
  findReservation(reservationId: string, companyId: string): Promise<{ id: string } | null>
  update(id: string, companyId: string, data: Prisma.ContractUpdateInput): Promise<Contract>
  list(
    companyId: string,
    filters: ContractFilters,
    skip: number,
    take: number,
  ): Promise<{ data: Contract[]; total: number }>
}

export class ContractRepository implements IContractRepository {
  constructor(private readonly db: PrismaClient | Prisma.TransactionClient) {}

  async create(data: Prisma.ContractUncheckedCreateInput): Promise<Contract> {
    return this.db.contract.create({ data })
  }

  async findById(id: string, companyId: string): Promise<Contract | null> {
    return this.db.contract.findFirst({
      where: { id, company_id: companyId },
    })
  }

  async findByReservation(reservationId: string, companyId: string): Promise<Contract[]> {
    return this.db.contract.findMany({
      where: { reservation_id: reservationId, company_id: companyId },
      orderBy: { version: 'desc' },
    })
  }

  async findReservation(
    reservationId: string,
    companyId: string,
  ): Promise<{ id: string } | null> {
    return this.db.reservation.findFirst({
      where: { id: reservationId, company_id: companyId },
      select: { id: true },
    })
  }

  async update(
    id: string,
    companyId: string,
    data: Prisma.ContractUpdateInput,
  ): Promise<Contract> {
    // O tenant participa da escrita, nao apenas da leitura anterior no service.
    return this.db.contract.update({
      where: { id, company_id: companyId },
      data,
    })
  }

  async list(
    companyId: string,
    filters: ContractFilters,
    skip: number,
    take: number,
  ): Promise<{ data: Contract[]; total: number }> {
    const where: Prisma.ContractWhereInput = {
      company_id: companyId,
      ...(filters.reservationId ? { reservation_id: filters.reservationId } : {}),
    }

    const [data, total] = await Promise.all([
      this.db.contract.findMany({
        where,
        skip,
        take,
        orderBy: { created_at: 'desc' },
      }),
      this.db.contract.count({ where }),
    ])

    return { data, total }
  }
}
