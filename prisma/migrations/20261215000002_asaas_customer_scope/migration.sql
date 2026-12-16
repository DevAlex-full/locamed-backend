-- AUD-FIN-05: vincula o cliente do Asaas ao cadastro local (por tenant).
--
-- Sem esse vinculo, ensureCustomer buscava o paciente por CPF/CNPJ no provedor
-- e reaproveitava o mesmo cadastro entre empresas, misturando dados de
-- pacientes de tenants distintos.
-- IF NOT EXISTS: a coluna e o indice podem ja existir em bancos criado por
-- `prisma db push`; a migration precisa ser reexecutavel sem falhar.
ALTER TABLE "clients"
    ADD COLUMN IF NOT EXISTS "asaas_customer_id" VARCHAR(64);

CREATE INDEX IF NOT EXISTS "idx_clients_asaas_customer"
    ON "clients" ("asaas_customer_id");
