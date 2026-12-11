import { ConflictError, NotFoundError } from '@/shared/errors'
import type { PaginatedResult } from '@/shared/types/common'
import { auditService as defaultAuditService } from '@/modules/audit/audit.service'
import type {
  Contract,
  ContractFilters,
  CreateContractData,
  UpdateContractData,
} from '../contracts.schema'
import type { IContractRepository } from '../repositories/contracts.repository'

export class ContractService {
  constructor(
    private readonly repository: IContractRepository,
    private readonly audit = defaultAuditService,
  ) {}

  async createContract(
    userId: string,
    companyId: string,
    data: CreateContractData,
  ): Promise<Contract> {
    // Impede vincular um contrato da empresa a uma reserva de outro tenant.
    const reservation = await this.repository.findReservation(data.reservationId, companyId)
    if (!reservation) throw new NotFoundError('Reserva')

    const version = data.version ?? 1
    const existing = await this.repository.findByReservation(data.reservationId, companyId)
    if (existing.some((contract) => contract.version === version)) {
      throw new ConflictError('Ja existe um contrato com esta versao para a reserva.')
    }

    const contract = await this.repository.create({
      company_id: companyId,
      reservation_id: data.reservationId,
      version,
      storage_url: data.storageUrl,
    })

    await this.audit.log({
      userId,
      companyId,
      action: 'CREATE',
      entity: 'Contract',
      entityId: contract.id,
      newValues: {
        reservation_id: contract.reservation_id,
        version: contract.version,
        storage_url: contract.storage_url,
      },
    })

    return contract
  }

  async getContract(companyId: string, id: string): Promise<Contract> {
    const contract = await this.repository.findById(id, companyId)
    if (!contract) throw new NotFoundError('Contrato')
    return contract
  }

  async signContract(
    userId: string,
    companyId: string,
    id: string,
    data: UpdateContractData,
  ): Promise<Contract> {
    const contract = await this.repository.findById(id, companyId)
    if (!contract) throw new NotFoundError('Contrato')
    if (contract.signed_at) {
      throw new ConflictError('Contrato ja assinado e nao pode ser alterado.')
    }

    const updated = await this.repository.update(id, companyId, {
      signed_at: data.signedAt ? new Date(data.signedAt) : new Date(),
      signed_by: data.signedBy ?? null,
      signature_ip: data.signatureIp ?? null,
      // `notes` nao e repassado: a coluna nao existe no modelo Contract.
    })

    await this.audit.log({
      userId,
      companyId,
      action: 'UPDATE',
      entity: 'Contract',
      entityId: id,
      oldValues: { signed_at: contract.signed_at },
      newValues: {
        signed_at: updated.signed_at,
        signed_by: updated.signed_by,
        signature_ip: updated.signature_ip,
      },
    })

    return updated
  }

  async listContracts(
    companyId: string,
    filters: ContractFilters,
    skip: number,
    take: number,
  ): Promise<PaginatedResult<Contract>> {
    const result = await this.repository.list(companyId, filters, skip, take)

    return {
      data: result.data,
      total: result.total,
      page: Math.floor(skip / take) + 1,
      limit: take,
      totalPages: Math.ceil(result.total / take),
    }
  }
}
