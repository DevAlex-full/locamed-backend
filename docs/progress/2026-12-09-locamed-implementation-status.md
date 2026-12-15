> **Cópia versionada.** O documento de progresso canônico vive em `E:\Projetos\locamed\docs\progress\2026-12-09-locamed-implementation-status.md`, fora dos repositórios Git. Esta cópia é idêntica ao original e existe para permitir a entrega documental versionada.

# LocaMed — Status da Implementação (contínuo)

> Registro de retomada. Se a sessão for interrompida, continue a partir da
> última tarefa com resultado registrado aqui.

**Plano backend:** `docs/superpowers/plans/2026-12-09-locamed-backend-finalization.md`
**Plano frontend:** executado em incrementos pequenos sobre o plano geral de
finalização (sem documento de plano separado); ver seção "Fase frontend" abaixo.
**Spec:** `docs/superpowers/specs/2026-12-09-locamed-finalization-design.md`

## Restrições permanentes

- Commits e pushes **autorizados** pelo usuário neste projeto, em commits
  pequenos e independentes, com staging apenas dos arquivos do incremento.
  Proibidos `git add .`, `git add -A` e force push. Deploy continua proibido.
- Sem `prisma migrate reset`, `db:reset`, `git reset --hard`, `git clean`.
- Sem sobrescrever `.env` / `.env.local`; sem migrations destrutivas;
  sem migrations em produção; sem resetar o banco ou apagar dados.
- Sem `any`, `@ts-ignore` ou exclusão de lint nos arquivos tocados.
- Sem cobranças reais nem chamadas reais de pagamento durante testes.
- `company_id` sempre derivado de `request.user.companyId`.

## Progresso

### Etapa 5 — Correções e Hardening (iniciada em 2026-12-15) — EM ANDAMENTO

#### Lote 1 — Banco reproduzível e constraints

- `prisma/migrations/20261003000000_init/migration.sql` reescrita: o baseline
  agora materializa o schema real (**15 tabelas, 14 enums**, UUID, snake_case).
  A versão anterior criava um modelo legado em PascalCase incompatível com o
  Prisma Client (`AUD-DB-01`, P0).
- Novas migrations versionadas, todas **aditivas** (nenhum DROP/DELETE/DML):
  - `20261215000000_hardening_constraints`: índice parcial
    `uq_financial_active_charge_reservation` (uma cobrança `charge` em
    `pending`/`processing`/`paid` por reserva — `AUD-FIN-06`),
    `uq_commissions_reservation` (`AUD-BE-06`),
    `uq_partners_referral_code_active` (`AUD-BE-11`),
    `uq_clients_company_cpf_active` e `uq_chairs_company_code_active`.
  - `20261215000001_financial_charge_lifecycle`:
    `financial_transactions.charge_attempt_id` + índice (`AUD-FIN-01`).
  - `20261215000002_asaas_customer_scope`: `clients.asaas_customer_id` +
    índice (`AUD-FIN-05`).
- `prisma/schema.prisma` sincronizado com as migrations (inclusive
  `Commission.reservation_id @unique(map: "uq_commissions_reservation")`;
  `Partner.user_id` permanece globalmente único). Comentários que remetiam a um
  `partial-indexes.sql` inexistente foram removidos.
- `prisma/migrations/README.md`: histórico, fluxo de banco novo, procedimento
  para banco existente com preflight de duplicidades e regras permanentes.
- Script `db:reset` removido do `package.json` (`AUD-OPS-01`). Nenhum reset,
  nenhuma migration executada contra banco existente ou produção.
- `tests/unit/database-migrations.test.ts`: 44 verificações estáticas — tabelas,
  enums, constraints versionadas, cobertura de **toda coluna escalar** e de
  **todo índice nomeado** do schema pelas migrations, e ausência de script
  destrutivo.
- Conferência adicional com `npx prisma migrate diff --from-empty
  --to-schema-datamodel prisma/schema.prisma --script` (exit 0): o DDL gerado
  pelo schema tem as mesmas 15 tabelas e 14 enums que o baseline; objetos e
  colunas conferidos por script, sem divergência. `uq_commissions_reservation`
  passou a ser `CREATE UNIQUE INDEX` (e não constraint nomeada) para coincidir
  com o DDL do Prisma.

**Pendente (bloqueio de ambiente):** aplicação real das migrations em
PostgreSQL descartável. O host tem apenas o cliente Docker
(`Docker version 29.7.2`), **sem daemon** (`npipe //./pipe/dockerDesktopLinuxEngine
inexistente`, sem `Docker Desktop.exe`) e **sem `psql`**. Nenhum banco foi criado,
resetado ou alterado; a validação estática acima **não** substitui a execução
real, que segue pendente até haver PostgreSQL disponível.

#### Lote 2 — Financeiro e ciclo de vida da cobrança

- `AUD-FIN-01` — emissão **reservada no banco antes de qualquer HTTP** ao Asaas
  (`charge_attempt_id`), rejeição de estados finais, recuperação de resposta
  tardia por `externalReference = transaction.id` e persistência atômica de
  `asaas_id` + `reservation.asaas_charge_id` com compare-and-set. Cobrança órfã
  fica sinalizada (`requires_reconciliation`, `orphan_asaas_payment_id`).
- `AUD-FIN-02` — reconciliação da reserva também no caminho manual
  (`PATCH /financial/:id/status`), em transação com compare-and-set; reserva
  cancelada → `ConflictError` (409).
- `AUD-FIN-03` — estorno manual executa `refundPayment` no provedor **antes** do
  CAS local; falha do provedor não altera o banco; estorno já aplicado é
  idempotente; cobrança manual sem `asaas_id` não chama o provedor.
- `AUD-FIN-04` — webhook roteia `PAYMENT_RECEIVED`/`PAYMENT_CONFIRMED`,
  `PAYMENT_OVERDUE` (não torna a transação terminal; marca a reserva `overdue`),
  `PAYMENT_REFUNDED` (`confirmRefund`, **sem** novo estorno no provedor) e
  `PAYMENT_DELETED` (recusa cancelar cobrança paga). Conflito de negócio passa a
  ser concluído como `business_conflict`, sem tempestade de reentregas; evento
  não suportado → `unsupported_event`; transação desconhecida →
  `unknown_transaction`.
- `AUD-FIN-05` — `ensureCustomer` (reuso global por CPF/CNPJ) **removido**. O
  cliente Asaas fica vinculado ao cadastro local via
  `clients.asaas_customer_id`, com `externalReference = client.id` e
  compare-and-set; ao perder a corrida, adota o vínculo gravado pela outra
  requisição em vez de criar terceiro cadastro.
- Cancelamento **manual** de cobrança já emitida (`status: 'cancelled'` com
  `asaas_id`) passa a chamar `cancelPayment` no provedor **antes** do CAS local
  (lacuna encontrada nesta revisão: o sistema cancelava só no banco e o cliente
  continuava sendo cobrado). Falha do provedor não altera o banco; cobrança
  manual sem `asaas_id` não chama o provedor. Testes RED→GREEN em
  `financial-lifecycle.test.ts`.
- `AUD-BE-04` — cancelamento e remoção de reserva cancelam as cobranças abertas
  no provedor e localmente, **depois do commit**; falha do provedor é registrada
  para reconciliação sem desfazer o cancelamento da reserva.
- Novos testes: `financial-lifecycle.test.ts` (19),
  `asaas-charge-lifecycle.test.ts`, `reservations-cancel.test.ts`,
  `database-migrations.test.ts`; ampliados `asaas-charge.test.ts`,
  `asaas-webhook.test.ts`, `asaas-adapter.test.ts`, `financial.service.test.ts`,
  `financial-routes.test.ts`, `financial-payment.test.ts`.
- `charge_attempt_id` é interno e **não** entra no DTO público.
- Nenhuma chamada real ao Asaas: gateway, adapter e banco são dublês em todos os
  testes. Nenhuma credencial foi solicitada e nenhum `.env` foi alterado.

#### Gates reais (backend, 2026-12-15, após os lotes 1 e 2)

| Comando | Resultado |
|---|---|
| `npm test` | **PASS — 345/345 testes, 39 arquivos** |
| `npx tsc --noEmit` (`npm run typecheck`) | **PASS**, `TYPECHECK_EXIT=0` |
| `node node_modules/eslint/bin/eslint.js src --ext .ts` | **PASS**, `ESLINT_SRC_EXIT=0` |
| `node node_modules/eslint/bin/eslint.js tests --ext .ts` | **FAIL — 33 problemas (30 erros, 3 avisos)**, apenas em testes legados não financeiros (`availability`, `chair-blocks`, `commission`, `deliveries`, `partner`, `routes-auth`); eram 74 na Etapa 4. Todos os testes financeiros tocados neste lote estão limpos. Restante = `AUD-BE-14` (lotes 6/7/9) |
| `npm run build` | **PASS**, `BUILD_EXIT=0` |
| `npx prisma validate` | **PASS** — "The schema at prisma\schema.prisma is valid" |
| `npx prisma migrate diff --from-empty --to-schema-datamodel` | **PASS**, exit 0 (15 tabelas, 14 enums) |
| `git diff --check` | **PASS**, exit 0 |
| PostgreSQL descartável (`migrate deploy` real) | **BLOQUEADO** — sem daemon Docker nem `psql` no host |

#### Pendências da Etapa 5 após os lotes 1 e 2

- Lotes 3 a 9 (autenticação/RBAC, entregas e contratos, reservas/poltronas,
  parceiros/comissões, cadastro de clientes e demais P2, operações/qualidade e
  melhorias P3 selecionadas).
- Validação real das migrations em PostgreSQL descartável (bloqueio de ambiente
  acima) e `prisma migrate status`, que exigem banco acessível.
- Conta Asaas continua **não configurada**; integração preparada para
  configuração posterior pelo proprietário.
- **Não há declaração de prontidão comercial.**

### Etapa 4 — Auditoria Geral de Prontidão Comercial (2026-12-13 a 2026-12-15) — CONCLUÍDA

**Natureza:** auditoria **somente leitura**. Nenhum código-fonte foi alterado,
nenhuma migration foi executada, nenhum `.env` foi modificado, nenhuma
cobrança real foi emitida, nenhuma credencial foi solicitada e nenhum deploy
foi realizado. A Etapa 5 **não foi iniciada**.

**Relatório principal:**
`docs/audits/2026-12-13-locamed-commercial-readiness-audit.md`
(cópia versionada em `locamed-backend/docs/audits/`, pois `E:\Projetos\locamed\docs`
fica fora de qualquer repositório Git).

**Roadmap macro:** `docs/ROADMAP.md` (Etapas 1–7), com cópia versionada em
`locamed-backend/docs/ROADMAP.md`. Os roadmaps históricos por repositório foram
preservados.

#### Resultado consolidado

**63 achados registrados: 1 P0, 12 P1, 27 P2 e 23 P3.**
60 confirmados por evidência, 2 suspeitas que exigem validação
(`AUD-BE-15`, `AUD-BE-22`) e 1 refutado (`AUD-BE-16`).

Bloqueadores de lançamento:

| ID | Problema | Evidência principal |
|---|---|---|
| `AUD-DB-01` (P0) | Migration versionada defasada/incompatível com `schema.prisma`; `Dockerfile` prevê `prisma migrate deploy` | `prisma/migrations/20261003000000_init/migration.sql` × `schema.prisma`; `Dockerfile:115-119` |
| `AUD-FIN-01` (P1) | Emissão de cobrança permite duplicidade real no Asaas e reverte status resolvido | `asaas.charge.service.ts:25-116` (HTTP antes do compare-and-set) |
| `AUD-SEC-01` (P1) | `authenticate` valida só o JWT; desativar usuário/empresa não tem efeito imediato | `shared/middleware/authenticate.ts:39-151` (sem consulta ao banco) |
| `AUD-INT-01` + `AUD-BE-07` (P1) | Entregas inutilizáveis: 422 por contrato divergente e `driver_id` não persistido | `deliveries.schema.ts:3-18`; `deliveries.repository.ts:28-53`; frontend `modules/deliveries/api/deliveries.ts` |
| Demais P1 | Reconciliação manual do financeiro, cancelamento sem cancelar cobrança, auto-cadastro de parceiro com taxa arbitrária, status de poltrona incondicional, RG/WhatsApp, guarda de rota, selects de reserva | seção 14.2 do relatório |

#### Gates realmente executados nesta etapa

| Repositório | Comando | Resultado observado |
|---|---|---|
| backend | `npm test` | **PASS — 267/267 testes, 35 arquivos**, `TEST_EXIT=0` (19,07 s) |
| backend | `npm run typecheck` | **PASS**, `TYPECHECK_EXIT=0` |
| backend | `node node_modules/eslint/bin/eslint.js src --ext .ts` | **PASS**, `ESLINT_SRC_EXIT=0` |
| backend | `npm run build` | **PASS**, `BUILD_EXIT=0` |
| backend | `node node_modules/eslint/bin/eslint.js tests --ext .ts` | **FAIL — 74 problemas (70 erros, 4 avisos)**, exit 1 → `AUD-BE-14` (P3) |
| frontend | `npm run typecheck` | **PASS**, `FE_TYPECHECK_EXIT=0` |
| frontend | `npm run lint` | **PASS**, `FE_LINT_EXIT=0` |
| frontend | `npm run build` | **PASS**, `FE_BUILD_EXIT=0` — `✓ built in 15.97s`; `index-CkJhmm0V.js` 813,58 kB (gzip 241,72 kB), aviso >500 kB |

Nota de método: o proxy RTK havia reescrito a execução do lint e gerado
leitura equivocada (70 erros atribuídos a `src`). A execução direta do binário
do ESLint confirmou que **o lint de `src` está verde** e que os 74 problemas
estão exclusivamente em `tests/`, que não é coberto pelo script
`"lint": "eslint src --ext .ts"` (`package.json:16`).

#### Verificações pendentes / não executadas

- Reexecução fresca dos gates do frontend nesta sessão ficou bloqueada pelo
  classificador do Auto Mode; foram preservados os resultados válidos obtidos
  anteriormente na mesma Etapa 4 (tabela acima).
- Nenhuma execução de runtime (`npm run dev`), nenhuma consulta ao banco de
  produção e nenhum teste de carga foram feitos.
- Nenhuma chamada real ao Asaas/Supabase; a conta Asaas continua **não
  configurada** e será configurada pelo proprietário somente após a conclusão
  do desenvolvimento.

#### Estado dos repositórios no início da auditoria

| Repositório | Branch | HEAD | Working tree |
|---|---|---|---|
| `locamed-backend` | `main` | `5591258` | limpa |
| `locamed-front-end` | `main` | `e1dc5cb` | limpa |

A raiz `E:\Projetos\locamed` **não** é um repositório Git (`ROOT_NO_GIT`); por
isso os documentos canônicos em `docs/` são mantidos fora do Git e replicados em
`locamed-backend/docs/` para a entrega versionada.

#### Encerramento da Etapa 4

- Relatório de 20 seções concluído, com registro individual dos 63 achados
  (categoria, localização, descrição, evidência, impacto, risco, prioridade,
  recomendação, dependências e critério de aceite), matriz de gates, riscos de
  lançamento, pendências de credenciais reais e plano da Etapa 5.
- **Não há evidência suficiente para declarar prontidão comercial.**
- **Entrega Git da Etapa 4 (exclusivamente documental):** commit **`9c29926`**
  (`docs(auditoria): etapa 4 de prontidao comercial e roadmap macro`) no
  repositório `locamed-backend`, com `git diff --cached --check` exit 0 e push
  confirmado **`5591258..9c29926 main -> main`**. Arquivos versionados:
  `docs/ROADMAP.md`,
  `docs/audits/2026-12-13-locamed-commercial-readiness-audit.md` e
  `docs/progress/2026-12-09-locamed-implementation-status.md` (cópias dos
  documentos canônicos, que ficam fora do Git). O frontend permanece em
  `e1dc5cb`, sem alterações; nenhum código-fonte foi incluído.
- Recomendação: iniciar a **Etapa 5 — Correções e Hardening** pelos lotes 1
  (banco reproduzível), 2 (financeiro) e 3 (autenticação/RBAC), conforme
  seção 18 do relatório de auditoria.

### Incremento concluído (2026-12-13) — emissão de cobrança Asaas no frontend

Commit **`e1dc5cb`** (`feat(financial): emite cobranca Asaas pela tela
financeira`), enviado para `origin/main` do repositório `locamed-front-end`
(push confirmado: `360a439..e1dc5cb main -> main`).

#### Arquivos modificados (somente estes três)

- `locamed-front-end/src/modules/financial/api/financial.ts` — nova função
  `issueFinancialCharge(id): Promise<FinancialTransaction>` →
  `POST /financial/:id/charge`, usando o cliente HTTP compartilhado (`api`) e
  o envelope real da API (`ApiSuccess<FinancialTransaction>`).
- `locamed-front-end/src/modules/financial/hooks/useFinancial.ts` — nova
  mutação `issueChargeMutation` (`mutationFn: (id: string)`), com estado de
  carregamento (`isPending`) e erro expostos pelo TanStack Query e
  invalidação de `financialKeys.all` no sucesso — o mesmo padrão de
  `createMutation`/`updateStatusMutation`.
- `locamed-front-end/src/modules/financial/pages/FinancialPage.tsx` — ação
  "Emitir Cobrança" (ícone `CreditCard`) exibida somente para lançamentos
  `type === 'charge'`, `status === 'pending'` e **sem** `asaas_id`; link
  "Abrir cobrança" (`ExternalLink`) quando existe `asaas_link`, com
  `target="_blank"` e `rel="noopener noreferrer"`. Erros são exibidos via
  `toast.error(getApiErrorMessage(err))`, sem esconder a falha.

#### Regras verificadas

- **Sem emissão indevida:** o botão não aparece para `refund`/
  `commission_payment`, para status different de `pending` nem para lançamentos
  que já têm `asaas_id`.
- **Sem cobrança duplicada:** a rota do backend reutiliza o `asaas_id`
  existente e não emite uma segunda cobrança no provedor; o frontend apenas
  reflete o `asaas_link` devolvido.
- **Sem chamadas duplicadas no cliente:** uma mutação por clique, com
  invalidação única da listagem financeira.

#### Resultados reais dos gates (frontend, 2026-12-13)

| Comando | Resultado |
|---|---|
| `npm run typecheck` | PASS — exit code 0 |
| `npm run lint` | PASS — exit code 0 (`ESLint: No issues found`) |
| `npm run build` | PASS — exit code 0 (`✓ built in 16.77s`; único aviso: chunk `index` > 500 kB) |
| `git diff --check` / `git diff --cached --check` | PASS — sem problemas de whitespace |
| `git push origin main` | PASS — `360a439..e1dc5cb main -> main` |

Nenhuma chamada real ao Asaas foi feita: a verificação é estática
(typecheck/lint/build) e a rota só é acionada por clique do usuário.

### Atualização 2026-12-13 — Fase frontend concluída (React/Vite) e auditoria habilitada

Fase frontend do LocaMed executada em incrementos independentes, todos
commitados e enviados para `origin/main` do repositório `locamed-front-end`
(branch `main`, working tree limpo após cada push).

#### Commits do frontend (ordem cronológica)

| Commit | Conteúdo |
|---|---|
| `46d96b8` | Base do frontend: cliente HTTP (Axios + interceptor de Bearer), `useAuth`, layout, rotas e UI compartilhada |
| `9fe8047` | Relatórios financeiro e de ocupação com exportação CSV (`GET /reports/*`) |
| `4e64a9d` | Telas de usuários (`GET/POST/PATCH /users`) e de configurações da empresa (`GET/PATCH /companies/current`) |
| `982a732` | Limpeza de duplicatas (arquivos com crase no nome e cópia não referenciada do `LoginPage`) e correção do `LoginPage` (hooks condicionais, `any`, `console.error`) |
| `a811bac` | Alinhamento dos módulos financeiro, disponibilidade, comissões, parceiros e entregas aos contratos do backend; remoção de todos os `any` |
| `348dee8` | Extração das variantes de `Button`/`Badge` para arquivos próprios (lint sem warnings) |
| `360a439` | Tela de Auditoria: `GET /audit` e `GET /audit/entity/:entity/:entityId`, filtros por ação/entidade/registro/usuário/período, paginação e detalhe expansível; rota `/audit` e item de nav habilitados |
| `e1dc5cb` | Emissão de cobrança no Asaas pela tela financeira (`POST /financial/:id/charge`) e link para a cobrança emitida |

#### Divergências de contrato corrigidas (`a811bac`)

achados ao comparar o frontend com o backend (todos quebrariam chamadas reais):

- Financeiro: `amount` ia como número (o schema exige string decimal
  `MONEY_PATTERN`) e `paidAt` era enviado no body (schema estrito rejeita) —
  agora `PATCH /financial/:id/status` envia apenas `{ status }`.
- Disponibilidade: o frontend chamava `POST /availability`,
  `GET /availability/poltrona/:id` e `DELETE /availability/:id`, endpoints
  **inexistentes** — a tela virou visão somente leitura sobre `GET /availability`.
- Comissões: payload usava `partner_id/reservation_id/amount` e status em
  maiúsculas — agora `partnerId/reservationId` (sem valor, calculado no
  servidor) e status minúsculo do enum Prisma.
- Parceiros: filtro `name` e `commission_rate` numérico — o backend não tem
  filtro por nome e devolve a taxa como string.
- Paginação: várias páginas liam `data.total`/`data.totalPages` fora de `meta`
  — agora todas leem `meta.total`/`meta.totalPages`/`meta.page`.

#### Auditoria (`360a439`)

- Novo módulo `src/modules/audit/` (`api/audit.ts`, `hooks/useAudit.ts`,
  `pages/AuditPage.tsx`) consumindo `GET /audit` (filtros `action`, `entity`,
  `userId`, `entityId`, `dateFrom`, `dateTo`, `page`, `limit`) e
  `GET /audit/entity/:entity/:entityId`.
- `dateFrom`/`dateTo` são convertidos para ISO 8601 completo
  (`T00:00:00.000Z`/`T23:59:59.999Z`), como exige `auditFiltersSchema`.
- `AuditLogDto` do backend é camelCase (`companyId`, `userId`, `oldValues`,
  `newValues`, `createdAt`) — o tipo do frontend espelha esse formato.
- `TableRow` passou a aceitar atributos de `<tr>` (`React.HTMLAttributes<HTMLTableRowElement>`),
  permitindo linha clicável que expande valores anteriores/novos e User-Agent.
- Item de nav "Auditoria" habilitado (admin/super_admin) e rota `/audit`
  registrada em `src/app/routes/router.tsx`.

#### Resultados reais dos comandos (frontend, 2026-12-13)

| Comando | Resultado |
|---|---|
| `npm run typecheck` | PASS — exit 0 |
| `npm run lint` | PASS — 0 erros, 0 avisos |
| `npm run build` | PASS — exit 0 (`✓ built in 6.32s`; único aviso: chunk `index` > 500 kB) |
| `git diff --cached --check` | PASS — sem problemas de whitespace |

#### Contratos verificados entre frontend e backend

Conferência de todos os endpoints chamados pelo frontend contra as rotas
registradas no backend (prefixo por módulo): `audit`, `availability`,
`chair-blocks`, `chairs`, `clients`, `commissions`, `companies/current`,
`contracts`, `dashboard/stats`, `deliveries`, `documents`, `financial`,
`partners`, `auth/register`, `reports/*`, `reservations`, `users`. Todos
existem no backend e nenhum frontend chama endpoint inexistente.

#### Pendências do frontend

- Sem suíte de testes automatizados no frontend (não existe Vitest no projeto);
  os gates são `typecheck`, `lint` e `build`.
- O bundle inicial tem um chunk de ~813 kB (avisó do Vite); code-splitting
  manual não foi feito neste incremento.
- `POST /financial/:id/charge` (emissão de cobrança no Asaas) agora tem tela
  no frontend (commit `e1dc5cb`); nenhuma pendência funcional restante neste
  item.

### Atualização 2026-12-12 — Asaas real, webhook idempotente e datas de calendário

Commits enviados para `origin/main` (branch `main`, working tree limpo após
cada push). Autorização explícita do usuário para `git add`/`commit`/`push`,
sempre com staging apenas dos arquivos do incremento, sem `git add .`/`-A` e
sem force push.

| Commit | Conteúdo |
|---|---|
| `0e2b27a` | Plugins de rota convertidos para `FastifyPluginCallback` |
| `a6967a6` | Tipagem, tenant e regras de contratos |
| `3a1d84e` | Adapter Asaas simulado substituído por client HTTP real injetável |
| `76bf23b` | `tsconfig.eslint.json` dedicado, permitindo lint type-aware dos testes |
| `a3ff582` | Webhook Asaas idempotente (`WebhookEvent`), retry e token seguro |
| `ac87796` | Credenciais Asaas ausentes → 503 `ASAAS_NOT_CONFIGURED`, sem derrubar o processo |
| `4474c0e` | Emissão de cobrança Asaas com `asaas_id`/`asaas_link` persistidos |
| `847ebe1` | Rejeição de datas de calendário inexistentes (`2026-02-30`) |
| `d9370c6` | Upload multipart e download assinado de documentos no Supabase Storage |
| `da6eb7a` | Contratos com versão automática e documento real do tenant |
| `11b4033` | Dashboard com indicadores reais e relatórios financeiros/ocupação/CSV |
| `cf75a5b` | Cadastro público, criação administrativa de usuários e rollback com Supabase Auth |
| `50039fb` | Configurações da empresa com merge no `PATCH /companies/current` |
| `5591258` | `docs(backend)`: setup, rotas e status verificado dos módulos |

#### Webhook idempotente (`a3ff582`)

- Novo `asaas.webhook.repository.ts` sobre o modelo Prisma `WebhookEvent`
  (já existente; **nenhuma migration criada**), com chave única
  `(provider, event_id)`, criação antes do processamento, colisão `P2002`
  tratada como reentrega concorrente e `claimRetry` atômico via `updateMany`.
- Eventos interrompidos sem `processed_at` e sem `error` podem ser recuperados
  após 5 minutos (`WEBHOOK_STALE_AFTER_MS`).
- Token validado com `timingSafeEqual`, conferindo o tamanho dos buffers;
  o fallback `default_secret_token` foi removido.
- Cobrança desconhecida responde 202 `ignored/unknown_transaction`, sem
  tocar nem auditar dados de outra empresa. Tenant sempre derivado da
  transação localizada por `asaas_id`.
- Resultados explícitos: `processed`, `duplicate`, `ignored`.

#### Integração não configurada (`ac87796`)

- `ASAAS_API_KEY` e `ASAAS_WEBHOOK_TOKEN` passaram a ser opcionais no boot;
  `ASAAS_API_URL` tem default `https://www.asaas.com/api/v3`.
  **Nenhum `.env`/`.env.local` foi alterado.**
- Adapter sem chave lança `AppError` 503 `ASAAS_NOT_CONFIGURED` antes de
  qualquer HTTP — não há simulação de cobrança.
- Webhook sem token configurado responde 503 antes de acessar o banco.

#### Emissão de cobrança (`4474c0e`)

- `asaas.adapter.ts`: novo `findCustomerByCpfCnpj(cpfCnpj)`
  (`GET /customers?cpfCnpj=...`), devolvendo o primeiro resultado ou `null`.
- `asaas.service.ts`: novo `ensureCustomer(customer)` — reutiliza o cliente
  Asaas com o mesmo CPF/CNPJ e só cria quando não existe, evitando clientes
  duplicados no provedor.
- Novo `asaas.charge.service.ts` (`AsaasChargeService.createChargeForTransaction`):
  resolve a transação por `id` + `company_id`, reutiliza `asaas_id` existente
  (não emite cobrança duplicada), rejeita transação que não é `charge` e
  reserva cancelada, monta o cliente a partir da reserva do tenant, emite a
  cobrança e grava `asaas_id`/`asaas_link` com compare-and-set
  (`updateMany` filtrando `asaas_id: null`), além de `reservation.asaas_charge_id`.
- Nova rota `POST /financial/:id/charge` (roles admin/super_admin/operator).
- **Decisão de arquitetura:** a chamada HTTP ao Asaas ocorre **fora** de
  qualquer transação de banco, sobre um lançamento já commitado. Nenhum HTTP
  foi inserido no `$transaction` de criação da reserva.
- Todos os testes usam adapter/serviço mockados: nenhuma chamada de rede e
  nenhuma cobrança real foram feitas.

#### Datas de calendário (`847ebe1`)

- Nova função `isValidCalendarDate` em `src/shared/utils/date.ts`
  (**acrescentada** ao utilitário existente, preservando `toDateOnly`,
  `compareDate`, `isDateOverlap` e demais funções).
  `Date.parse` normaliza `2026-02-30` para março; a validação confere os
  componentes UTC após a conversão.
- Aplicada em `financial.schema.ts` (`dueDate`), `reservations.schema.ts`
  (`startDate`/`endDate`), `clients.schema.ts` (`birthDate`/`surgeryDate`,
  criação e atualização) e `chairs.schema.ts` (`acquisitionDate`).
- Cobre ano bissexto: `2024-02-29` válido, `2026-02-29` rejeitado.

#### Documentos (`d9370c6`)

- Novo `DocumentsService` com storage injetável e implementação Supabase.
  Upload somente de PDF/PNG/JPG, rejeição de arquivo vazio e UUID gerado pelo
  servidor. A chave é sempre `${company_id}/${id}`, com o tenant do JWT.
- Download por redirecionamento para URL assinada válida por 120 segundos;
  nenhuma URL pública nem service role é exposta ao cliente.
- Novas rotas autenticadas `POST /documents` (multipart, limite global de 5 MB)
  e `GET /documents/:id/download`, para admin/super_admin/operator.
- Ausência de configuração do storage responde 503 `STORAGE_NOT_CONFIGURED`.
- Nenhuma tabela ou migration nova; nenhuma chamada real ao Supabase nos testes.

#### Contratos com versão automática (`da6eb7a`)

- `contracts.schema.ts`: o campo `version` saiu do payload (o schema é estrito e
  rejeita `version` enviado pelo cliente). `storageUrl` deixou de aceitar URLs
  arbitrárias e passou a exigir o caminho devolvido por `POST /documents`
  (`<uuid>/<uuid>`).
- `contracts.service.ts`: a versão é calculada pelo servidor
  (`max(version) + 1` por reserva/empresa); `P2002` da constraint única
  `(reservation_id, version)` vira `ConflictError` (colisão concorrente).
- `DocumentsService.assertDocumentInCompany(companyId, reference)`: valida o
  prefixo do tenant e a existência do objeto no storage; documento de outra
  empresa é rejeitado **sem** consultar o storage.
- **Mudança de contrato da API:** o frontend ainda envia
  `https://storage.locamed.com/mock-contract.pdf` e precisará passar a usar
  `POST /documents` + o `path` retornado.

#### Dashboard e relatórios (`11b4033`)

- `DashboardService.getStats(companyId)`: clientes, poltronas por status
  (ocupadas = `reserved`, `in_delivery`, `rented`, `in_pickup`), reservas
  pendentes/ativas, financeiro (recebido, pendente, vencido, próximos
  vencimentos) e os últimos 10 registros de auditoria. Agregações nulas viram
  `'0.00'`.
- `ReportsService`: `financial(companyId, from, to)` por competência de
  `due_date`, `occupancy(companyId, from, to)` com dias inclusivos e
  `financialCsv(...)` com escaping de aspas/vírgulas/quebras de linha.
- `GET /reports/financial`, `GET /reports/occupancy` e
  `GET /reports/financial.csv` (admin/super_admin/operator). Período validado
  em `YYYY-MM-DD`; `from > to` é 422. O CSV responde `text/csv` com
  `content-disposition: attachment; filename="relatorio-financeiro.csv"`.
- **Mudança de contrato da API:** o formato antigo do dashboard
  (`{ totalClients, totalChairs, ... }`) não foi mantido; o frontend ainda
  exibe zeros estáticos.

#### Cadastro, usuários e rollback com Supabase Auth (`cf75a5b`)

- `POST /auth/register` (público, rate limit 5/15 min por IP): cria a empresa
  e o administrador `admin` no Prisma e no Supabase Auth. O `id` do Auth é o
  mesmo do banco e o `app_metadata` recebe `company_id` e `role`.
- **Rollback distribuído por compensação:** o Auth é provisionado **antes** do
  banco — falha do Auth não deixa nenhuma escrita; falha do banco depois do
  Auth remove o usuário recém-criado (`auth.admin.deleteUser`) e propaga o
  erro original.
- `POST /users` (admin/super_admin, tenant vindo do JWT): reutiliza o mesmo
  helper de provisionamento; `super_admin` é rejeitado no schema Zod (422);
  e-mail duplicado na empresa vira `ConflictError`.
- Novo helper único `src/modules/users/user-provisioning.ts`
  (`UserProvisioner`): a service role fica somente no backend e o e-mail
  duplicado no Auth vira `ConflictError`.
- `users.service.ts` passou de objeto literal para a classe `UsersService`, com
  repositório, provisionador e auditoria injetáveis (mesmo padrão de
  `DashboardService`/`ReportsService`).
- Auditoria de criação registra `companyId`, `userId`, `entity: 'users'` e
  `newValues` sem senha.
- Nenhuma chamada real ao Supabase Auth ou ao banco nos testes — tudo com
  dublês.

#### Resultados reais dos comandos (2026-12-12)

| Comando | Resultado |
|---|---|
| `npm test` (suíte completa, após `d9370c6`) | **PASS — 225/225 testes, 29 arquivos** |
| `npm test` (suíte completa, após `da6eb7a`) | **PASS — 234/234 testes, 29 arquivos** |
| `npm test` (suíte completa, após `11b4033`) | **PASS — 246/246 testes, 31 arquivos** |
| `npm test` (suíte completa, após `cf75a5b`) | **PASS — 262/262 testes, 34 arquivos** |
| `npm test` (suíte completa, após `5591258`, reexecutada em 2026-12-13) | **PASS — 267/267 testes, 35 arquivos** |
| `npm run typecheck` | PASS — exit 0 |
| `npm run lint` (`eslint src`) | PASS — exit 0 |
| `npx eslint` nos testes tocados (Asaas, datas, documentos, contratos, dashboard/relatórios, cadastro) | PASS — exit 0 |
| `npm run build` | PASS — exit 0 |
| `git diff --check` | PASS — exit 0 |

Os erros de typecheck/build/lint listados nas seções antigas deste documento
foram resolvidos em incrementos anteriores e **não** refletem o estado atual.

#### Pendências que permanecem abertas

- Validação real de upload/download com credenciais Supabase (somente mocks até aqui).
- Configurações: o módulo de settings dedicado não existe; o frontend usa
  `GET/PATCH /companies/current` (configurações da empresa, commit `50039fb`).
- Frontend React/Vite: **integrado** (dashboard com indicadores reais,
  contratos usando `POST /documents` + `path`, relatórios, cadastro,
  configurações e emissão de cobrança no Asaas). Ver a seção "Fase frontend"
  de 2026-12-13. Restam apenas o bundle inicial sem code-splitting manual e
  a ausência de suíte de testes automatizados no frontend.
- Dívida de lint nos demais arquivos de teste antigos (o script `npm run lint`
  analisa apenas `src`; os testes Asaas e de datas tocados estão limpos).
- Constraint de banco contra duplicidade concorrente de cobrança (exige
  migration, não autorizada nesta fase).
- RLS no PostgreSQL (adiada).
- Validação externa com credencial Asaas real (dependência externa; todos os
  testes atuais usam mocks).
- Deploy e infraestrutura de produção (fora do escopo).

**O projeto NÃO está 100% concluído:** os itens acima permanecem pendentes.

### Módulo financeiro do backend — IMPLEMENTADO E VERIFICADO (escopo do plano aprovado)

Plano executado: `C:\Users\alexb\.claude\plans\synchronous-cuddling-perlis.md`
(`Módulo Financeiro do Backend — Plano de Implementação`).

#### Arquivos implementados

- `locamed-backend/src/modules/financial/financial.schema.ts` — schemas Zod
  estritos (`financialTransactionSchema`, `financialListQuerySchema`,
  `financialStatusUpdateSchema`), DTO `FinancialTransactionDto` e
  `toFinancialTransactionDto` (Decimal → string com 2 casas; datas em ISO).
- `locamed-backend/src/modules/financial/repositories/financial.repository.ts` —
  repositório tipado sobre `PrismaClient | Prisma.TransactionClient`, com
  `create`, `findById(id, companyId)`, `findByAsaasId(asaasId)`,
  `findActiveCharge(reservationId, companyId)`, `list(companyId, filters, skip, take)`
  e `updateStatus(...)` por compare-and-set (`updateMany` filtrando o status
  anterior).
- `locamed-backend/src/modules/financial/financial-status.ts` (novo) — mapa de
  transições permitidas, `canTransition` e `assertFinancialStatusTransition`.
- `locamed-backend/src/modules/financial/services/financial.service.ts` —
  `createTransaction`, `listTransactions`, `updateTransactionStatus` e
  `confirmPayment(asaasPaymentId, amount, ...)`. Dependência circular com
  `reservationsService` removida; `paid_at` e valor são definidos pelo servidor.
- `locamed-backend/src/modules/financial/financial.routes.ts` — `GET /financial`,
  `POST /financial`, `PATCH /financial/:id/status`, sem `any`, com paginação por
  página/limite e tenant vindo do JWT.
- `locamed-backend/src/modules/financial/asaas/services/asaas.webhook.service.ts`
  — `process(payload, userId = null)` sem `companyId` externo; tenant derivado
  da transação localizada pelo `asaas_id`.
- `locamed-backend/src/modules/financial/asaas/routes/asaas.webhook.routes.ts` —
  token validado, `UnauthorizedError` no fluxo de erro global, sem UUID zero e
  sem `catch (error: any)`. Registrado como `FastifyPluginCallback` com
  `done()`: uma função síncrona que retorna `void` nunca sinaliza o término
  para o avvio e travava `app.ready()` (achado nesta verificação, corrigido).
- `locamed-backend/src/modules/financial/asaas/types/asaas.types.ts` —
  `AsaasWebhookSchema` validado apenas no contrato consumido: `event`
  obrigatório e `payment` opcional com `id`/`value`. Eventos sem cobrança
  (ex.: `CUSTOMER_CREATED`) passam a ser aceitos e ignorados pelo serviço em
  vez de retornarem 422.
- `locamed-backend/src/modules/reservations/reservations.service.ts` — apenas a
  integração financeira: a cobrança passa a ser criada **na mesma transação
  Prisma** da reserva, com `amount` em string decimal (`toFixed(2)`) e
  `dueDate` em `YYYY-MM-DD`.

#### Achados da revisão independente e correções aplicadas

A revisão independente (somente leitura) do incremento não encontrou achados
críticos. Os três achados importantes foram corrigidos com teste de regressão
RED→GREEN:

1. **Reconciliação da reserva com transação já paga** — `confirmPayment`
   retornava imediatamente quando a transação já estava `paid`, deixando a
   reserva `pending`/`payment_status: pending` para sempre (por exemplo,
   quando a transação foi marcada por um `PATCH` manual). Agora a reserva é
   reconciliada dentro da transação mesmo quando a transação já está paga, e
   uma reserva já sincronizada não é reescrita.
2. **Corrida entre confirmação e cancelamento da reserva** — a leitura do
   status da reserva e a escrita não eram atômicas: um cancelamento
   concorrente podia ser sobrescrito por `status: 'confirmed'`. Agora a
   escrita usa compare-and-set
   (`updateMany({ where: { id, company_id, status } })`); se outra mudança
   vencer a corrida, a transação inteira é abortada com `ConflictError`.
3. **Payload do webhook Asaas** — o schema compartilhado exigia `status`,
   `paymentMethod` e `dueDate`, rejeitando eventos legítimos com 422. O
   schema passou a validar apenas `event` e `payment.id`/`payment.value`.

Achados menores registrados e **não** corrigidos neste incremento:

- Duas entregas concorrentes do mesmo pagamento podem gerar duas auditorias
  genéricas de webhook (a auditoria financeira `PAYMENT` só ocorre quando esta
  chamada performs a transição, o que já foi garantido na correção 1).
- `dueDate` como `2026-02-30` passa pela validação de formato e é normalizada
  pelo `Date` para março; a correção exigiria validar o dia de calendário.

#### Testes criados (`locamed-backend/tests/unit`)

`financial-schema.test.ts` (11), `financial-repository.test.ts` (7),
`financial-status.test.ts` (14), `financial.service.test.ts` (8),
`financial-routes.test.ts` (7), `reservations-financial.test.ts` (2),
`financial-payment.test.ts` (8), `asaas-webhook.test.ts` (2),
`asaas-webhook-routes.test.ts` (2).

#### Resultados reais dos comandos (2026-12-11)

| Comando | Resultado |
|---|---|
| `npm test` (suíte completa do backend) | **PASS — 87/87 testes, 13 arquivos** |
| `npm test -- tests/unit/financial-payment.test.ts tests/unit/asaas-webhook-routes.test.ts tests/unit/asaas-webhook.test.ts` | PASS — 12/12 (antes das correções: 5 falhas, RED confirmado) |
| `npm run typecheck` | FAIL — 4 erros, todos fora do núcleo financeiro (abaixo) |
| `npm run lint` | FAIL — 45 problemas (36 erros, 9 warnings); **nenhum** nos arquivos do financeiro alterados neste incremento |
| `npm run build` | FAIL — os mesmos 4 erros de TypeScript do typecheck |
| `git diff --check` | PASS — exit code 0 (apenas avisos de normalização LF→CRLF) |

Erros de typecheck/build restantes (preexistentes, fora do escopo autorizado
deste plano):

- `src/modules/chairs/chair-status.manager.ts(17,41)` — `"cancelled"` não é
  atribuível a `ChairStatus`.
- `src/modules/partners/repositories/partner.repository.ts(47,30)` e `(91,32)` —
  `Prisma` importado com `import type` usado como valor.
- `src/modules/reservations/reservations.service.ts(135,65)` — chamada a
  `ChairBlockRepository.hasOverlap` omite `companyId` e desloca os argumentos
  (`Date` enviado onde se espera `string`). Confirmado por leitura do diff:
  a linha não foi alterada por este incremento. Correção proposta para a
  próxima etapa de reservas: `hasOverlap(companyId, body.chairId, startDate,
  endDate, tx)`. Não foi aplicada aqui para não misturar escopos.

Arquivos com problemas de lint restantes: `availability.routes.ts`,
`chair_blocks.routes.ts`, `commission.routes.ts`, `contracts.ts`,
`contracts.repository.ts`, `contracts.service.ts`, `dashboard.routes.ts`,
`deliveries.routes.ts`, `asaas.adapter.ts`, `asaas.service.ts`,
`partner.routes.ts`.

#### Pendências do módulo financeiro (fora do escopo deste plano)

- Adapter HTTP real do Asaas e criação real de cobranças (`asaas_link`).
- Idempotência do webhook por `WebhookEvent(provider, event_id)`.
- Token definitivo do webhook (hoje há fallback preexistente).
- Constraint de banco contra duas cobranças concorrentes da mesma reserva
  (a proteção atual é da aplicação; exigiria migration, não autorizada).
- RLS no PostgreSQL.

**O módulo financeiro NÃO está 100% concluído:** o núcleo testado está
implementado e verde, mas os itens acima e o build global ainda vermelho
permanecem abertos.

### Task 1 (backend) — Fundação: rotas, auth e prisma singleton — EM ANDAMENTO

- Infra de testes criada:
  - `locamed-backend/tests/setup/env.ts` (novo) — variáveis fictícias válidas.
  - `locamed-backend/tests/unit/routes-auth.test.ts` (novo) — 13 rotas privadas
    devem responder 401 sem token; rota inexistente → 404 `ROUTE_NOT_FOUND`.
  - `locamed-backend/vitest.config.ts` — pendente: `setupFiles` + alias `@`.
- Diagnóstico confirmado por leitura (antes das correções):
  - `src/app.ts` não registra `chairBlockRoutes`, `dashboardRoutes` nem
    `asaasWebhookRoutes`; `availabilityRoutes` recebe prefixo `/availability`
    e as rotas internas repetem `/availability`.
  - `partner.routes.ts`, `commission.routes.ts`, `deliveries.routes.ts`,
    `chair_blocks.routes.ts` não aplicam `authenticate`/`authorize`;
    `commission.routes.ts` usa `AuthenticatedUser` sem import e
    `request.user.userId` (o middleware injeta `id`).
  - `dashboard/dashboard.routes.ts` usa `request.user as any` e status
    `'active'` (inexistente no enum de reservas).
  - `availability.routes.ts` usa `error.message` sobre `unknown`.

## Bloqueios do Auto Mode

- `git status` (Bash): bloqueado por indisponibilidade do classificador
  (`claude-sonnet-5 is temporarily unavailable`). Nenhuma operação destrutiva
  foi executada; alterações locais preservadas por construção.

## Registro por tarefa

(appêndiar aqui ao concluding cada tarefa: arquivos alterados, comandos
executados, saída observada e pendências)
