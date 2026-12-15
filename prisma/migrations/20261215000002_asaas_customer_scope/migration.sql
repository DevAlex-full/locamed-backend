-- AUD-FIN-05: vincula o cliente do Asaas ao cadastro local (por tenant).
--
-- Sem esse vinculo, ensureCustomer buscava o paciente por CPF/CNPJ no provedor
-- e reaproveitava o mesmo cadastro entre empresas, misturando dados de
-- pacientes de tenants distintos.
ALTER TABLE "clients"
    ADD COLUMN "asaas_customer_id" VARCHAR(64);

CREATE INDEX "idx_clients_asaas_customer"
    ON "clients" ("asaas_customer_id");
