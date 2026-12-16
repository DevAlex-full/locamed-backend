// =============================================================================
// database-migrations.test.ts — Reprodutibilidade do schema versionado
// =============================================================================
//
// Verificacoes estaticas das migrations (nao substituem a validacao em banco
// descartavel, registrada como pendente enquanto nao houver PostgreSQL local):
// - a migration inicial precisa criar o schema real (15 tabelas, 14 enums),
//   e nao o modelo legado em PascalCase;
// - as constraints de integridade exigidas pela auditoria precisam existir em
//   migration versionada, nao apenas em comentarios do schema.
// =============================================================================

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

function readRepoFile(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(`../../${relativePath}`, import.meta.url)), 'utf8')
}

// A init legada NAO pode ser reescrita: qualquer ambiente que a tenha aplicado
// guarda o checksum original em _prisma_migrations. O schema real e criado pela
// migration adicional de baseline (AUD-DB-01).
const legacyInit = readRepoFile('prisma/migrations/20261003000000_init/migration.sql')
const baseline = readRepoFile('prisma/migrations/20261214000000_schema_baseline/migration.sql')
const hardening = readRepoFile('prisma/migrations/20261215000000_hardening_constraints/migration.sql')
const chargeLifecycle = readRepoFile(
  'prisma/migrations/20261215000001_financial_charge_lifecycle/migration.sql',
)
const asaasScope = readRepoFile('prisma/migrations/20261215000002_asaas_customer_scope/migration.sql')
const schema = readRepoFile('prisma/schema.prisma')
const packageJson = JSON.parse(readRepoFile('package.json')) as { scripts: Record<string, string> }

const TABLES = [
  'companies',
  'users',
  'clients',
  'chairs',
  'chair_blocks',
  'reservations',
  'deliveries',
  'delivery_photos',
  'financial_transactions',
  'contracts',
  'partners',
  'commissions',
  'audit_logs',
  'webhook_events',
  'notification_queue',
]

const ENUMS: Record<string, string[]> = {
  CompanyPlan: ['free', 'basic', 'pro', 'enterprise'],
  UserRole: ['super_admin', 'admin', 'operator', 'driver', 'medical_partner', 'clinic_partner'],
  ChairStatus: [
    'available',
    'reserved',
    'in_delivery',
    'rented',
    'in_pickup',
    'sanitization',
    'maintenance',
    'inactive',
  ],
  ChairBlockType: ['maintenance', 'sanitization', 'manual', 'administrative'],
  ReservationStatus: ['pending', 'confirmed', 'active', 'completed', 'cancelled'],
  PaymentStatus: ['pending', 'awaiting', 'paid', 'overdue', 'refunded'],
  DeliveryType: ['delivery', 'pickup'],
  PartnerType: ['medical', 'clinic'],
  TransactionType: ['charge', 'refund', 'commission_payment'],
  TransactionStatus: ['pending', 'processing', 'paid', 'failed', 'refunded', 'cancelled'],
  CommissionStatus: ['pending', 'approved', 'paid', 'cancelled'],
  AuditAction: ['CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'LOGOUT', 'PAYMENT', 'CONTRACT', 'VIEW', 'EXPORT'],
  NotificationChannel: ['whatsapp', 'email', 'sms'],
  NotificationStatus: ['pending', 'sent', 'failed', 'cancelled'],
}

describe('historico de migrations preservado (AUD-DB-01)', () => {
  it('mantem a init legada intacta para nao invalidar o checksum de quem ja a aplicou', () => {
    expect(legacyInit).toContain('CREATE TABLE "Company"')
    expect(legacyInit).toContain('CREATE TABLE "FinancialTransaction"')
    expect(legacyInit).toContain('CREATE UNIQUE INDEX "uq_company_slug"')
    expect(legacyInit).not.toContain('CREATE TABLE "companies"')
    expect(legacyInit).not.toContain('CREATE TYPE')
  })

  it('cria o schema real em migration adicional, sem reescrever a init', () => {
    expect(baseline).toContain('CREATE TABLE IF NOT EXISTS "companies"')
    expect(baseline).not.toContain('CREATE TABLE "Company"')
  })

  it('e defensiva para bancos que ja possuem o schema criado por db push', () => {
    expect(baseline).toContain('WHEN duplicate_object THEN NULL')
    expect(baseline).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "companies_document_key"')
    expect(baseline).toContain('CREATE INDEX IF NOT EXISTS "idx_users_company_role"')
  })

  it('cria as chaves estrangeiras exigidas pelas relacoes do Prisma', () => {
    expect(baseline).toContain('"users_company_id_fkey"')
    expect(baseline).toContain('"reservations_chair_id_fkey"')
    expect(baseline).toContain('"commissions_reservation_id_fkey"')
    expect(baseline).toContain('"delivery_photos_delivery_id_fkey"')
  })

  it('so remove objetos legados quando estao vazios, sem excluir dados existentes', () => {
    expect(baseline).toContain('to_regclass')
    expect(baseline).toContain('legacy_rows = 0')
    // Nenhum DROP fora do bloco protegido por contagem de linhas.
    const drops = baseline.match(/DROP TABLE/g) ?? []
    const guardedDrops = baseline.match(/EXECUTE format\('DROP TABLE %I CASCADE', legacy_table\)/g) ?? []
    expect(drops).toHaveLength(guardedDrops.length)
    expect(guardedDrops.length).toBeGreaterThan(0)
    expect(baseline).not.toContain('DELETE FROM')
    expect(baseline).not.toContain('TRUNCATE')
  })
})

describe('migration de baseline reproduz o schema atual', () => {
  it.each(TABLES)('cria a tabela %s', (table) => {
    expect(baseline).toContain(`CREATE TABLE IF NOT EXISTS "${table}"`)
  })

  it('cria exatamente as 15 tabelas do schema', () => {
    expect(baseline.match(/CREATE TABLE IF NOT EXISTS "/g)).toHaveLength(15)
  })

  it.each(Object.keys(ENUMS))('cria o enum %s com todos os valores', (name) => {
    const createType = new RegExp(`CREATE TYPE "${name}" AS ENUM \\(([^)]+)\\)`)
    const match = baseline.match(createType)
    expect(match, `enum ${name} ausente na migration`).not.toBeNull()
    const values = match?.[1].split(',').map((value) => value.trim().replaceAll("'", ''))
    expect(values).toEqual(ENUMS[name])
  })

  it('cria exatamente os 14 enums do schema', () => {
    expect(baseline.match(/CREATE TYPE "/g)).toHaveLength(14)
  })

  it('nao recria o modelo legado em PascalCase', () => {
    expect(baseline).not.toContain('CREATE TABLE "Company"')
    expect(baseline).not.toContain('"slug"')
    expect(baseline).not.toContain('"totalAmount"')
  })

  it('nao altera nem remove colunas com dados existentes', () => {
    expect(baseline).not.toMatch(/ALTER COLUMN/i)
    expect(baseline).not.toMatch(/DROP COLUMN/i)
  })

  it('usa UUID e snake_case alinhados ao Prisma Client', () => {
    expect(baseline).toContain('"company_id" UUID NOT NULL')
    expect(baseline).toContain('"updated_at" TIMESTAMPTZ(6) NOT NULL')
  })
})

describe('constraints de integridade versionadas', () => {
  it('permite no maximo uma cobranca ativa por reserva (AUD-FIN-06)', () => {
    expect(hardening).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "uq_financial_active_charge_reservation"')
    expect(hardening).toMatch(/ON "financial_transactions" \("reservation_id"\)/)
    expect(hardening).toContain("'pending', 'processing', 'paid'")
    expect(hardening).toContain("'charge'")
  })

  it('garante uma comissao por reserva no banco e no schema (AUD-BE-06)', () => {
    expect(hardening).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS "uq_commissions_reservation"\s+ON "commissions" \("reservation_id"\)/,
    )
    expect(schema).toContain('@unique(map: "uq_commissions_reservation")')
  })

  it('torna referral_code unico entre parceiros ativos (AUD-BE-11)', () => {
    expect(hardening).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "uq_partners_referral_code_active"')
    expect(hardening).toMatch(/ON "partners" \("referral_code"\)\s+WHERE "deleted_at" IS NULL/)
  })

  it('materializa CPF por empresa e codigo de poltrona por empresa entre registros ativos', () => {
    expect(hardening).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "uq_clients_company_cpf_active"')
    expect(hardening).toContain('CREATE UNIQUE INDEX IF NOT EXISTS "uq_chairs_company_code_active"')
  })

  it('mantem user_id de parceiro globalmente unico (recadastro por reativacao)', () => {
    expect(baseline).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "partners_user_id_key" ON "partners"("user_id")',
    )
    expect(hardening).not.toContain('DROP CONSTRAINT "partners_user_id_key"')
  })

  it('nao remete constraints a um arquivo inexistente', () => {
    expect(schema).not.toContain('partial-indexes.sql')
  })

  it('materializa o token de tentativa de cobranca (AUD-FIN-01)', () => {
    expect(chargeLifecycle).toContain('ADD COLUMN IF NOT EXISTS "charge_attempt_id" VARCHAR(64)')
    expect(schema).toContain('charge_attempt_id')
  })

  it('materializa o vinculo do cliente Asaas com o cadastro local (AUD-FIN-05)', () => {
    expect(asaasScope).toContain('ADD COLUMN IF NOT EXISTS "asaas_customer_id" VARCHAR(64)')
    expect(schema).toContain('asaas_customer_id')
  })
})

describe('cobertura do schema pelas migrations', () => {
  const migrations = [baseline, hardening, chargeLifecycle, asaasScope].join('\n')
  const modelNames = [...schema.matchAll(/^model (\w+) \{/gm)].map((match) => match[1])

  it('materializa toda coluna escalar declarada no schema', () => {
    const missing: string[] = []
    for (const block of schema.matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)) {
      const [, model, body] = block
      for (const line of body.split('\n')) {
        if (line.includes('@relation(') || line.trimStart().startsWith('@@')) continue
        const field = line.match(/^\s*(\w+)\s+(\w+)(\[\])?\??/)?.[1]
        const type = line.match(/^\s*\w+\s+(\w+)/)?.[1]
        if (!field || !type || modelNames.includes(type)) continue
        if (!migrations.includes(`"${field}"`)) missing.push(`${model}.${field}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('materializa todo indice nomeado no schema', () => {
    const named = [...schema.matchAll(/map: "(\w+)"/g)].map((match) => match[1])
    const missing = named.filter((name) => !migrations.includes(`"${name}"`))
    expect(missing).toEqual([])
  })
})

describe('scripts destrutivos', () => {
  it('nao expoe db:reset no package.json', () => {
    expect(packageJson.scripts['db:reset']).toBeUndefined()
    expect(Object.values(packageJson.scripts).join(' ')).not.toContain('migrate reset')
  })
})
