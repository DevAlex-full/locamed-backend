# Estratégia de banco de dados (Etapa 5)

Este diretório é a única fonte de verdade do schema do banco. O DDL versionado
precisa reproduzir, em banco vazio, exatamente o `prisma/schema.prisma`.

## Histórico desta pasta

| Migration | Papel |
|---|---|
| `20261003000000_init` | **Legada e INTACTA.** Cria o modelo antigo em PascalCase (`"Company"`, `"User"`, `id TEXT`, sem enums e sem 9 tabelas). Não pode ser reescrita: qualquer ambiente que a tenha aplicado guarda o checksum original em `_prisma_migrations`, e alterar o arquivo faria o `prisma migrate deploy` abortar com "migration file was modified". O Dockerfile usa `npx prisma migrate deploy` como pré-deploy, portanto não é possível afirmar que a init nunca foi aplicada — o histórico é preservado. |
| `20261214000000_schema_baseline` | **Migration adicional de baseline.** Cria o schema real (15 tabelas, 14 enums, `UUID`, `snake_case`, chaves estrangeiras e índices nomeados) com DDL defensivo (`IF NOT EXISTS`, enums protegidos por `duplicate_object`). Remove os objetos legados apenas quando comprovadamente vazios; havendo dados legados, apenas registra um aviso e preserva tudo. |
| `20261215000000_hardening_constraints` | Constraints de negócio que o `schema.prisma` não consegue expressar: uma cobrança ativa por reserva, uma comissão por reserva, `referral_code` único entre parceiros ativos, CPF por empresa e código de poltrona por empresa entre registros ativos. |
| `20261215000001_financial_charge_lifecycle` | Adiciona `financial_transactions.charge_attempt_id` e seu índice: token da tentativa de emissão que impede duas chamadas concorrentes ao Asaas e protege a gravação contra respostas tardias. |
| `20261215000002_asaas_customer_scope` | Adiciona `clients.asaas_customer_id` e seu índice: vincula o cliente criado no Asaas ao cadastro local (e ao tenant), eliminando o reaproveitamento global de paciente por CPF/CNPJ (AUD-FIN-05). |

## Por que uma baseline adicional, e não uma init reescrita

O Prisma identifica cada migration pelo nome da pasta e guarda um hash do
arquivo `migration.sql` na tabela `_prisma_migrations`. Reescrever a init seria
seguro apenas se fosse possível **provar** que nenhum ambiente a aplicou. Esse
prova não existe: a migration está publicada no Git e o deploy documentado usa
`prisma migrate deploy`. Logo:

- a init permanece byte a byte igual ao histórico (checksum preservado);
- o schema real passa a ser materializado pela baseline adicional;
- a baseline e as migrations seguintes são **idempotentes**, para tolerar
  bancos cujo schema já foi criado por `prisma db push`.

## Ambientes

### Banco novo (fluxo suportado)

```bash
npx prisma migrate deploy   # init legada + baseline real + hardening + aditivas
npx prisma migrate status   # deve indicar schema atualizado
npx prisma validate
```

Em banco vazio, a init cria as seis tabelas legadas vazias; a baseline cria o
schema real e, ao final, remove os objetos legados por estarem vazios. Nenhum
dado é apagado.

### Banco que já aplicou apenas a init legada

Basta `npx prisma migrate deploy`: a init já está registrada (checksum
inalterado), e a baseline cria o schema real. Se as tabelas legadas estiverem
vazias, são removidas. **Se contiverem dados, são preservadas** e o aviso abaixo
é emitido:

```
NOTICE: Objetos legados preservados: N linha(s) encontrada(s). Migracao de dados pendente.
```

Nesse caso o proprietário decide a migração dos dados legados para o schema
novo; a Etapa 5 não executa essa conversão automaticamente.

### Banco cujo schema real já existe (criado por `prisma db push`)

**Atenção:** `prisma migrate deploy` recusa bancos não vazios que não possuem a
tabela `_prisma_migrations` (erro **P3005**). Por isso o `resolve` abaixo é
obrigatório antes do `deploy` — ele cria o histórico e baselina a init legada.

1. Conferir que o banco contém as 15 tabelas e os 14 enums do `schema.prisma`.
2. Marcar a init legada como aplicada, sem rodar o DDL dela:

```bash
npx prisma migrate resolve --applied 20261003000000_init
npx prisma migrate deploy
```

A baseline real é defensiva (`IF NOT EXISTS`), então o `deploy` seguinte aplica
apenas o que falta, sem recriar objetos existentes. Cenário validado em
PostgreSQL descartável (ver `VALIDATION.md`).

```bash
npx prisma migrate resolve --applied 20261003000000_init
npx prisma migrate deploy
```

A baseline, por ser defensiva (`IF NOT EXISTS`), também pode ser aplicada
normalmente em vez de marcada: ela não recria objetos existentes. O `resolve`
permanece recomendado apenas para a init legada, que não é idempotente.

Esse procedimento depende de conferência manual do schema — por isso exige ação
explícita do proprietário e nunca é executado automaticamente.

### Preflight de duplicidades (antes de `20261215000000_hardening_constraints`)

Em ambiente já populado, conferir antes de aplicar o hardening:

- mais de uma cobrança `charge` em `pending`/`processing`/`paid` para a mesma reserva;
- mais de uma comissão para a mesma reserva;
- `referral_code` repetido entre parceiros com `deleted_at IS NULL`;
- CPF repetido por empresa entre clientes ativos;
- código repetido por empresa entre poltronas ativas.

Se houver duplicidade, o índice único falha e a migração não é aplicada; a
duplicidade precisa ser resolvida pelo proprietário, sem exclusão automática.

## Validação executada (PostgreSQL real e descartável)

As migrations foram aplicadas em um **PostgreSQL 19 real**, temporário, com
diretório de dados próprio, sem tocar em nenhum banco existente. Roteiro,
evidências e resultados: [`VALIDATION.md`](./VALIDATION.md). Resumo:

- banco vazio: as 5 migrations aplicam, `migrate status` fica "up to date" e
  `prisma migrate diff` (banco × `schema.prisma`) resulta em **migração vazia**
  — nenhum drift de tabela, coluna, tipo ou índice;
- banco já criado por `db push`: `resolve` da init + `deploy` defensivo funcionam;
- banco com a init legada aplicada **e com dados**: o schema real é criado e
  **nenhuma linha legada é excluída**.

As verificações estáticas de `tests/unit/database-migrations.test.ts` continuam
existindo como regressão rápida, mas a validação acima é a prova real de
aplicação do DDL.

## Regras permanentes

- Nunca `prisma migrate reset`, `db:reset` ou `DROP DATABASE` neste repositório.
- Migrations não executam DML destrutivo; apenas DDL aditivo e índices. A única
  remoção de objetos é a dos objetos legados **vazios**, protegida por contagem
  de linhas na baseline.
- Migrations já publicadas nunca são reescritas (checksum).
- Constraints novas exigem preflight de duplicidades documentado acima.
- `prisma/schema.prisma` e as migrations devem permanecer coerentes: toda
  constraint declarada no schema aparece na migration correspondente e vice-versa.
