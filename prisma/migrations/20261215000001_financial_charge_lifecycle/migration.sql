-- =============================================================================
-- Ciclo de vida da emissao de cobranca (AUD-FIN-01)
-- =============================================================================
-- charge_attempt_id identifica a tentativa que reservou a emissao ANTES de
-- qualquer chamada HTTP ao Asaas. A gravacao do asaas_id exige o mesmo token,
-- de modo que uma resposta tardia ou uma requisicao concorrente nao sobrescreva
-- o identificador de outra tentativa. Coluna aditiva e nullable: nenhum dado
-- existente e alterado ou removido.
-- =============================================================================

ALTER TABLE "financial_transactions"
    ADD COLUMN "charge_attempt_id" VARCHAR(64);

CREATE INDEX "idx_financial_charge_attempt"
    ON "financial_transactions" ("charge_attempt_id");
