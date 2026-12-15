# Estratégia de banco de dados (Etapa 5)

Este diretório é a única fonte de verdade do schema do banco. O DDL versionado
precisa reproduzir, em banco vazio, exatamente o `prisma/schema.prisma`.

## Histórico desta pasta

| Migration | Papel |
|---|---|
| `20261003000000_init` | **Baseline atual.** Reescrita na Etapa 5 para materializar o schema real (15 tabelas, 14 enums, `UUID`, `snake_case`). A versão anterior criava um modelo legado (`"Company"`, `"User"`, `id TEXT`, sem enums e sem 9 tabelas) que **nunca** produziu um banco compatível com o Prisma Client. |
| `20261215000000_hardening_constraints` | Constraints de negócio que o `schema.prisma` não consegue expressar: uma cobrança ativa por reserva, uma comissão por reserva, `referral_code` único entre parceiros ativos, CPF por empresa e código de poltrona por empresa entre registros ativos. |
| `20261215000001_financial_charge_lifecycle` | Adiciona `financial_transactions.charge_attempt_id` e seu índice: token da tentativa de emissão que impede duas chamadas concorrentes ao Asaas e protege a gravação contra respostas tardias. |
| `20261215000002_asaas_customer_scope` | Adiciona `clients.asaas_customer_id` e seu índice: vincula o cliente criado no Asaas ao cadastro local (e ao tenant), eliminando o reaproveitamento global de paciente por CPF/CNPJ (AUD-FIN-05). |

## Ambientes

### Banco novo (fluxo suportado)

```bash
npx prisma migrate deploy   # aplica baseline + hardening
npx prisma migrate status   # deve indicar schema atualizado
npx prisma validate
```

### Banco já existente

Um ambiente que aplicou a **migration init legada** (PascalCase) não é um
baseline válido: ele não contém o schema da aplicação. A Etapa 5 não executa
reset, `db:reset` nem qualquer operação destrutiva, e não existe ambiente de
produção configurado. Para ambiente local já populado, o procedimento seguro
— a ser executado pelo proprietário, fora desta sessão — é:

1. Criar um banco PostgreSQL descartável vazio e apontar `DATABASE_URL` para ele.
2. `npx prisma migrate deploy` e `npx prisma migrate status`.
3. Migrar os dados necessários do ambiente antigo para o novo, conferindo
   duplicidades antes de aplicar `20261215000000_hardening_constraints`:
   - mais de uma cobrança `charge` em `pending`/`processing`/`paid` para a mesma reserva;
   - mais de uma comissão para a mesma reserva;
   - `referral_code` repetido entre parceiros com `deleted_at IS NULL`;
   - CPF repetido por empresa entre clientes ativos;
   - código repetido por empresa entre poltronas ativas.

Se um ambiente já estiver com o schema atual (15 tabelas, 14 enums) e ainda
registrar a init legada, marque a baseline como aplicada **sem** rodar o
DDL novamente:

```bash
npx prisma migrate resolve --applied 20261003000000_init
npx prisma migrate deploy
```

Esse procedimento evita reaplicar DDL existente, mas depende de conferência
manual do schema — por isso exige ação explícita do proprietário e nunca é
executado automaticamente.

## Regras permanentes

- Nunca `prisma migrate reset`, `db:reset` ou `DROP DATABASE` neste repositório.
- Migrations não executam DML destrutivo; apenas DDL aditivo e índices.
- Constraints novas exigem preflight de duplicidades documentado acima.
- `prisma/schema.prisma` e as migrations devem permanecer coerentes: toda
  constraint declarada no schema aparece na migration correspondente e vice-versa.
