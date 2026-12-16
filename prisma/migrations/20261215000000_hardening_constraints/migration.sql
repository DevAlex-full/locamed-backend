-- =============================================================================
-- Hardening de integridade — Etapa 5
-- =============================================================================
-- Constraints de negocio que nao podem ser expressas no schema.prisma:
--
-- [1] AUD-FIN-06: no maximo UMA cobranca ativa por reserva.
--     Cobrancas failed/refunded/cancelled liberam a criacao de nova cobranca.
-- [2] AUD-BE-06: uma comissao por reserva (modelo de um parceiro por reserva).
--     Tambem declarada no schema via @unique(map: "uq_commissions_reservation")
--     para manter o Prisma Client tipado.
-- [3] AUD-BE-11: referral_code globalmente unico entre parceiros ATIVOS.
--     Registros removidos (soft delete) mantem o codigo no historico sem
--     impedir reativacao/novo cadastro.
-- [4] CPF de cliente por empresa e codigo de poltrona por empresa entre
--     registros ativos — unicidade ja anunciada nos comentarios do schema,
--     ate entao sem nenhuma migration correspondente.
--
-- Nao ha DROP/DELETE de dados. Em ambiente existente, a aplicacao exige
-- preflight de duplicidades (ver prisma/migrations/README.md).
--
-- Os indices sao criados com IF NOT EXISTS para tolerar bancos em que o
-- schema real ja foi criado por `prisma db push` (nesse caso o indice ja
-- existe com o mesmo nome e a migration nao pode falhar).
-- =============================================================================

-- [1] Uma cobranca ativa por reserva
CREATE UNIQUE INDEX IF NOT EXISTS "uq_financial_active_charge_reservation"
    ON "financial_transactions" ("reservation_id")
    WHERE "type" = 'charge'::"TransactionType"
      AND "status" IN ('pending', 'processing', 'paid');

-- [2] Uma comissao por reserva
-- Indice (e nao constraint nomeada) para coincidir exatamente com o DDL que o
-- Prisma gera para `@unique(map: "uq_commissions_reservation")` no schema.
CREATE UNIQUE INDEX IF NOT EXISTS "uq_commissions_reservation"
    ON "commissions" ("reservation_id");

-- [3] referral_code unico entre parceiros ativos
CREATE UNIQUE INDEX IF NOT EXISTS "uq_partners_referral_code_active"
    ON "partners" ("referral_code")
    WHERE "deleted_at" IS NULL;

-- [4] CPF por empresa e codigo de poltrona por empresa entre registros ativos
CREATE UNIQUE INDEX IF NOT EXISTS "uq_clients_company_cpf_active"
    ON "clients" ("company_id", "cpf")
    WHERE "deleted_at" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "uq_chairs_company_code_active"
    ON "chairs" ("company_id", "code")
    WHERE "deleted_at" IS NULL;
