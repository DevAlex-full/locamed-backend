> **Cópia versionada.** O documento canônico da auditoria vive em `E:\Projetos\locamed\docs\audits\2026-12-13-locamed-commercial-readiness-audit.md`, fora dos repositórios Git. Esta cópia é idêntica ao original e existe para permitir a entrega documental versionada.

# LocaMed — Auditoria Geral de Prontidão Comercial

**Data da auditoria:** 2026-12-13 (execução: 2026-12-13 a 2026-12-15)
**Escopo:** produto LocaMed / Poltronas Med — backend Fastify/Prisma/PostgreSQL/Supabase + frontend React/Vite/TypeScript, multiempresa (multi-tenant)
**Natureza desta etapa:** **auditoria somente de leitura**. Nenhum código-fonte foi alterado, nenhuma migration foi executada, nenhum `.env` foi modificado, nenhuma cobrança real foi emitida e nenhum deploy foi realizado.
**Conta Asaas:** ainda **não configurada** pelo proprietário. Todas as avaliações do Asaas são **estáticas**, baseadas em dublês/mocks existentes no código. Nenhuma credencial foi solicitada.

---

## 1. Resumo executivo

O LocaMed está **funcionalmente amplo e estruturalmente maduro**, mas **não está pronto para produção**. A auditoria encontrou **63 achados registrados**: **1 P0 (crítico)**, **12 P1 (alto)**, **27 P2 (médio)** e **23 P3 (baixo)**. Desses, **60 são defeitos confirmados por evidência direta**, **2 são suspeitas que ainda exigem validação** e **1 foi refutado durante a verificação**.

Os quatro problemas que, isoladamente, impedem o lançamento comercial são:

1. **AUD-DB-01 (P0)** — a única migration versionada (`prisma/migrations/20261003000000_init/migration.sql`) está **defasada e incompatível** com `prisma/schema.prisma`. O `Dockerfile` documenta `npx prisma migrate deploy` como comando de pre-deploy; executá-lo em um banco novo cria tabelas em `PascalCase` com `id TEXT`, sem 11 tabelas, sem 12 enums e com uma coluna `slug` inexistente. O banco de desenvolvimento provavelmente foi criado com `db push`, ou seja, **o schema não é reproduzível a partir das migrations**.
2. **AUD-FIN-01 (P1)** — `POST /financial/:id/charge` permite **duas cobranças reais no Asaas** quando duas requisições chegam concorrentemente (a chamada HTTP ao provedor ocorre antes do compare-and-set) e **reverte o status** de uma transação `paid`/`failed`/`cancelled` para `processing` sem validar o status anterior.
3. **AUD-SEC-01 (P1)** — o middleware `authenticate` valida **apenas o JWT** e não consulta o banco. Desativar um usuário (`active = false`), desativar a empresa (`company.active = false`) ou alterar o papel só surte efeito quando o token expira.
4. **AUD-INT-01 + AUD-BE-07 (P1)** — o módulo de entregas é **inutilizável de ponta a ponta**: o frontend envia `camelCase` e o backend exige `snake_case` (toda criação de entrega retorna **422**), e mesmo com o payload correto o campo `driver_id` **não é persistido** — o motorista atribuído simplesmente se perde.

Somando-se a isso, o isolamento multiempresa funciona **apenas na camada de aplicação** (filtros `company_id` nos repositórios), **sem RLS no PostgreSQL** (AUD-SEC-02, P2) e **sem o arquivo `partial-indexes.sql`** que o próprio schema.prisma declara como responsável por duas constraints uniques (AUD-BE-11, P2).

O que **está** solidamente pronto: a separação Route → Schema → Service → Repository, o envelope de resposta padronizado, a validação de entrada com Zod, o controle de transições de status financeiro, o `Decimal` para dinheiro, a idempotência do webhook por `WebhookEvent(provider, event_id)`, a comparação atômica (compare-and-set) nos pontos de concorrência conhecidos, o upload/download no Supabase Storage com URL assinada de 120 s e prefixo de tenant, o rollback distribuído do cadastro público e a suíte de **267 testes do backend passando**.

**Conclusão:** o produto está em condição de **iniciar a Etapa 5 (Correções e Hardening)** imediatamente, com **1 P0 e 12 P1 como escopo obrigatório**. Não há evidência suficiente para declarar prontidão comercial.

---

## 2. Escopo, metodologia e limites desta auditoria

### 2.1 O que foi auditado

| Frente | Itens cobertos |
|---|---|
| Backend — módulos | `auth`/`registration`, `users`, `companies`, `clients`, `chairs`, `chair_blocks`, `availability`, `reservations`, `deliveries`, `documents`, `contracts`, `financial` (+ `asaas`, + `webhook`), `commissions`, `partners`, `audit`, `dashboard`, `reports` |
| Backend — plataforma | `app.ts`, `server.ts`, `config/{env,jwt,database,supabase}.ts`, `shared/middleware/{authenticate,authorize}.ts`, `shared/plugins/*`, `shared/utils/*`, `shared/errors/*` |
| Backend — persistência | `prisma/schema.prisma` (580 linhas), `prisma/migrations/**`, `prisma/seed.ts` |
| Backend — empacotamento | `package.json`, `Dockerfile`, `.env.example`, `.gitignore`, `README.md` |
| Frontend | `src/app/**` (rotas, layout, guard), `src/shared/**` (cliente HTTP, hooks, UI), `src/modules/**` (todos os módulos de negócio e suas páginas), `vite.config.ts`, `index.html` |
| Integração | Todos os endpoints chamados pelo frontend contra as rotas registradas no backend; divergências de naming (`camelCase` × `snake_case`), de envelope e de paginação |
| Segurança | JWT/JWKS, RBAC, isolamento por `company_id`, CORS, Helmet, rate limit, upload, webhook, secrets, CSV, RLS |
| Banco / concorrência | Integridade referencial, constraints únicas, locking, check-then-act, índices declarados × índices existentes |
| Financeiro / Asaas | Cycle de vida da cobrança, idempotência, conciliação reserva ↔ transação, webhook, replay de eventos |
| Infraestrutura / produção | Dockerfile, health check, migrations, CI/CD, ambientes, backup/DR, observabilidade |

### 2.2 Metodologia

1. **Leitura direta do código** de cada módulo e de cada contrato (schema Zod ↔ DTO ↔ repositório ↔ rota).
2. **Execução real dos gates** com captura do código de saída de cada comando.
3. **Auditoria independente em paralelo** por dois agentes de leitura (módulos do backend; UX/arquitetura do frontend), cujos relatórios foram conferidos linha a linha pelo auditor principal antes de qualquer classificação como "confirmado".
4. **Confronto frontend × backend** de todos os endpoints chamados, campo a campo.
5. **Conferência schema.prisma × migrations** e **schema.prisma × índices/constraints declarados**.

### 2.3 Limites explícitos desta auditoria

- **Nada foi corrigido.** Nenhum arquivo de código-fonte foi modificado (os dois repositórios estavam e permanecem com working tree limpa).
- **Nenhuma chamada real ao Asaas**, ao Supabase Auth ou ao Storage foi realizada. Todo o comportamento externo foi avaliado por leitura de código e por dublês.
- **Nenhuma consulta ao banco de produção** foi executada; não há acesso a um ambiente de staging.
- **Nenhuma execução da aplicação em runtime** (`npm run dev`) foi feita; os gates foram estáticos (typecheck/lint/build/test).
- **Verificações não executadas** (bloqueadas ou fora de escopo) estão listadas na seção 13.4.

---

## 3. Estado dos repositórios

Verificado em **2026-12-15** por `git branch --show-current`, `git log --oneline -1` e `git status --short`.

| Repositório | Branch | HEAD | Working tree | Markdown versionado |
|---|---|---|---|---|
| `locamed-backend` | `main` | `5591258` — *docs(backend): setup, rotas e status verificado dos modulos* | **limpa** | `LOcAMed-backend-AGENTE.md`, `LOcAMed-backend-ROADMAP.md`, `README.md`, `docs/backend-status.md` |
| `locamed-front-end` | `main` | `e1dc5cb` — *feat(financial): emite cobranca Asaas pela tela financeira* | **limpa** | `LOcAMed-frontend-AGENTE.md`, `LOcAMed-frontend-ROADMAP.md` |
| `E:\Projetos\locamed` (raiz) | — | — | — | **não é repositório Git** (sem `.git`); hospeda `docs/` |

**Implicação para a entrega documental:** o caminho exigido pelo prompt da Etapa 4 (`docs/audits/...`, `docs/progress/...`) fica **fora de qualquer repositório Git**. Para que a auditoria tenha histórico versionado e push, este relatório e o roadmap macro são gravados no caminho canônico em `E:\Projetos\locamed\docs\` **e** replicados no repositório `locamed-backend` (diretório `docs/`, já versionado), em um commit **exclusivamente documental**. O histórico anterior não foi apagado nem reescrito.

**Histórico do backend (mais recente primeiro):** `5591258` ← `50039fb` ← `cf75a5b` ← `11b4033` ← `da6eb7a` ← `d9370c6` ← `847ebe1` ← `4474c0e` ← `ac87796` ← `a3ff582` ← `76bf23b` ← `3a1d84e` ← `a6967a6` ← `0e2b27a`.

**Histórico do frontend:** `e1dc5cb` ← `360a439` ← `348dee8` ← `a811bac` ← `982a732` ← `4e64a9d` ← `9fe8047` ← `46d96b8`.

---

## 4. Arquitetura

### 4.1 Backend

```
request → [authenticate (JWT/JWKS) → authorize(roles)] → rota
       → Schema Zod (estrito) → Service (regras) → Repository (Prisma) → PostgreSQL
                                    ↘ auditService.log(...)   ↘ FinancialService (mesma transação)
```

- **Envelope de resposta uniforme:** sucesso `{ success, data, message? }`; lista paginada `{ success, data[], meta{ total, page, limit, totalPages } }`; erro `{ success:false, error: CODE, message, details? }`.
- **Tenant:** `company_id` **sempre** deriva de `request.user.companyId` (JWT `app_metadata.company_id`) e é aplicado **depois** de qualquer spread de filtros do cliente (`buildScopedWhere`).
- **RBAC:** `authenticate` (middleware) + `authorize([roles])`; papéis `ADMIN | SUPER_ADMIN | OPERATOR` e, no enum Prisma, também `DRIVER | MEDICAL_PARTNER | CLINIC_PARTNER`.
- **Dinheiro:** `Decimal(10,2)` no banco; string decimal na API (`MONEY_PATTERN = /^\d+(\.\d{1,2})?$/`); `paid_at` e valor sempre definidos pelo servidor.
- **Concorrência:** compare-and-set com `updateMany` filtrando o estado anterior nos pontos críticos (transação financeira, comissão, webhook, reserva).
- **Auditoria:** `AuditLog` gravado em operações sensíveis (criação de usuário, transação financeira, comissão, reserva, contrato).

### 4.2 Frontend

- React 18 + Vite 5 + TypeScript 5.5 (`strict`) + React Router 6 + TanStack Query v5 + Axios 1.7 + Supabase JS 2.44 + react-hook-form/zodResolver + Tailwind (componentes no padrão shadcn) + lucide-react + sonner + date-fns.
- Cliente HTTP único (`src/shared/api/client.ts`) com interceptor de `Bearer` (via `supabase.auth.getSession()`), timeout de 30 s e tratamento de 401.
- **14 páginas carregadas por `lazy()`** — o code-splitting por rota já existe; o que falta é o corte do *vendor* dentro do chunk principal (AUD-FE-14).
- Cache TanStack Query com `staleTime` global de 5 min.

### 4.3 Integração

O frontend consome 18 grupos de endpoints (`audit`, `availability`, `chair-blocks`, `chairs`, `clients`, `commissions`, `companies/current`, `contracts`, `dashboard/stats`, `deliveries`, `documents`, `financial`, `partners`, `auth/register`, `reports/*`, `reservations`, `users`). **Todos existem no backend** — não há chamada a endpoint inexistente. As divergências remanescentes são de **formato de payload** (não de rota), detalhadas na seção 7.

### 4.4 Avaliação arquitetural

A separação em camadas é **coerente e consistente**, com injeção de dependências nos serviços testáveis (`FinancialService`, `CommissionService`, `DashboardService`, `DocumentsService`, `AsaasChargeService`) e dublês injetados nos testes. Os dois pontos que mais merecem atenção arquitetural são: (a) o **acoplamento de serviços entre módulos** — `reservations.service.ts` chama `financialService` dentro da própria transação, o que é correto, mas exige que a Etapa 5 preserve a atomicidade ao corrigir o cancelamento; e (b) a **ausência de RLS**, que deixa o isolamento multiempresa dependente de disciplina em cada consulta — um único `where` esquecido em um repositório novo vira vazamento entre empresas.

---

## 5. Auditoria do backend

### 5.1 O que está correto (verificado por leitura e por teste)

- **Envelope e códigos de erro padronizados**; `routes-auth.test.ts` confirma 401 com envelope padrão em 13 rotas privadas e 404 `ROUTE_NOT_FOUND` para rota inexistente.
- **Validação de entrada com Zod estrito** — bodies/query rejeitam campos desconhecidos, impedindo mass assignment de `company_id`.
- **Isolamento por tenant nas leituras e escritas** — todos os repositórios aplicam `company_id` no `where`; nenhuma ocorrência de `update({ where: { id } })` sem `company_id` foi encontrada em `src/` (verificação por grep: **zero ocorrências** — ver AUD-BE-16, refutado).
- **Transições de status financeiro controladas** por mapa explícito (`financial-status.ts`), com `paid_at` definido pelo servidor e compare-and-set na escrita.
- **Idempotência do webhook** por `WebhookEvent(provider, event_id)`, com recuperação de evento interrompido (`WEBHOOK_STALE_AFTER_MS`), comparação de token com `timingSafeEqual` e resultado explícito (`processed` / `duplicate` / `ignored`).
- **Documentos**: upload com MIME validado por allowlist, chave `${companyId}/${uuid}`, URL assinada de 120 s e `assertDocumentInCompany` que valida o prefixo do tenant antes de consultar o storage.
- **Rollback distribuído no cadastro público**: o usuário do Supabase Auth é provisionado antes do banco e removido (`auth.admin.deleteUser`) se a escrita no banco falhar.
- **Swagger desabilitado em produção** (`shared/plugins/swagger.ts:17-19` retorna cedo quando `NODE_ENV === 'production'`).
- **Health check** em `/health` com `SELECT 1` real e sem rate limit.

### 5.2 Achados do backend (detalhados na seção 14)

| ID | Prioridade | Resumo |
|---|---|---|
| AUD-BE-01 | P1 | `POST /partners` aceita `MEDICAL_PARTNER`/`CLINIC_PARTNER` e taxa de comissão até 100% |
| AUD-BE-02 | P2 | Checagem de sobreposição de bloqueio executada fora da transação/lock |
| AUD-BE-03 | P1 | Cancelar/concluir reserva grava `chair.status` incondicionalmente, ignorando outras reservas e bloqueios |
| AUD-BE-04 | P1 | Cancelamento de reserva não cancela a cobrança; webhook de reserva cancelada reentrega |
| AUD-BE-05 | P2 | Comissão não exige vínculo entre a reserva e o parceiro indicado |
| AUD-BE-06 | P2 | Comissão duplicável: check-then-act sem constraint única |
| AUD-BE-07 | P1 | `driver_id` **não é persistido** na criação de entrega |
| AUD-BE-09 | P2 | Violação de `uq_deliveries_reservation_type` (P2002) retorna 500 em vez de 409 |
| AUD-BE-10 | P2 | `user_id` globalmente único + soft delete ⇒ P2002 ao recadastrar o mesmo usuário |
| AUD-BE-11 | P2 | `referral_code` sem unicidade real: o `partial-indexes.sql` citado no schema não existe |
| AUD-BE-12 | P2 | Assinatura de contrato aceita `signedAt`/`signedBy`/`signatureIp` do body |
| AUD-BE-13 | P2 | `GET /partners` e `GET /commissions` sem `authorize` |
| AUD-BE-14 | P3 | `npm run lint` não cobre `tests/` — 70 erros de lint nos testes (casts inseguros) |
| AUD-BE-15 | P2 *(suspeita)* | Auditoria gravada fora da transação da reserva |
| AUD-BE-18 | P2 | CSV sem escape de fórmulas e sem limite de linhas |
| AUD-BE-19 | P2 | Soft delete inconsistente entre módulos |
| AUD-BE-20 | P2 | MIME de upload validado apenas pelo cabeçalho declarado pelo cliente |
| AUD-BE-21 | P2 | Parâmetros de rota sem validação Zod |
| AUD-BE-22 | P2 *(suspeita)* | Relatório de ocupação sem paginação |
| AUD-BE-16 | P3 *(refutado)* | Escritas por `id` sem `company_id` — **não encontrado** em `src/` |

---

## 6. Auditoria do frontend

### 6.1 O que está correto (verificado por leitura e pelos gates)

- **TypeScript strict sem `any`** — `npm run typecheck` com exit 0 e `npm run lint` sem erros (o commit `a811bac` removeu todos os `any` do frontend).
- **Code-splitting por rota já existe** — 14 páginas com `lazy()`; chunks por página de 9,74 kB a 20,37 kB.
- **Contratos alinhados** com o backend em: financeiro (`amount` como string, `PATCH` sem `paidAt`), disponibilidade (visão somente leitura sobre `GET /availability`), comissões (`partnerId`/`reservationId`), parceiros (`commission_rate` como string), clientes, poltronas, usuários, empresa, dashboard, documentos, contratos e cadastro.
- **Paginação lida de `meta`** (`meta.total`/`meta.totalPages`/`meta.page`) após o `a811bac`.
- **Tela de auditoria** (`360a439`) com filtros por ação/entidade/registro/usuário/período e detalhe expansível.
- **Emissão de cobrança** (`e1dc5cb`) condicionada a `type === 'charge'`, `status === 'pending'` e ausência de `asaas_id`, com link externo `rel="noopener noreferrer"`.

### 6.2 Achados do frontend (detalhados na seção 14)

| ID | Prioridade | Resumo |
|---|---|---|
| AUD-FE-01 | P1 | Campo "RG" registra `whatsapp` — o RG **nunca é salvo** e o WhatsApp é sobrescrito |
| AUD-FE-02 | P1 | `ProtectedRoute` valida **apenas a sessão**; restrição de papel existe só na sidebar |
| AUD-FE-03 | P1 | Select de poltronas da reserva ignora o período e oferece poltronas indisponíveis |
| AUD-FE-04 | P1 | Selects de clientes e poltronas truncados em `limit: 100` |
| AUD-FE-05 | P3 | Assinatura de contrato via `prompt()` do navegador |
| AUD-FE-06 | P3 | Exclusão sem confirmação e sem tratamento de erro |
| AUD-FE-07 | P3 | 401 dispara `signOut()` + recarga total da página |
| AUD-FE-08 | P3 | Logout em erro transitório de rede |
| AUD-FE-09 | P3 | `staleTime` global de 5 min sem `refetchOnWindowFocus` ajustado |
| AUD-FE-10 | P3 | Filtros de busca sem debounce |
| AUD-FE-11 | P3 | Modais sem foco gerenciado/ARIA |
| AUD-FE-12 | P3 | Labels sem `htmlFor` |
| AUD-FE-13 | P3 | Sem `ErrorBoundary` na árvore de rotas |
| AUD-FE-14 | P3 | Chunk principal de 813,58 kB sem `manualChunks` de vendor |
| AUD-FE-15 | P3 | Tabelas sem `caption` e sem `scope` |
| AUD-FE-16 | P3 | UUIDs crus exibidos ao usuário |
| AUD-FE-17 | P3 | Mensagens de erro cruas expostas ao usuário |
| AUD-FE-18 | P3 | `VITE_API_URL` sem fallback — build silenciosamente quebrado sem a variável |
| AUD-FE-19 | P3 | Marca/título divergentes entre `index.html` e a interface |
| AUD-FE-20 | P3 | Página fica vazia após excluir o último registro |
| AUD-FE-21 | P3 | CPF validado apenas por máscara, sem dígitos verificadores |
| AUD-FE-22 | P3 | Nome de download genérico (`download.pdf`) |
| AUD-FE-23 | P3 | Subtítulo "Carregando..." permanente na tela de entregas |
| AUD-FE-24 | P3 | Estados vazios sem orientação e sem ação primária |

---

## 7. Auditoria de integração e contratos (frontend × backend)

### 7.1 Convergências

Nenhum endpoint inexistente é chamado pelo frontend. Todas as rotas de listagem com paginação usam `meta`. Os DTOs de financeiro, parceiros, comissões, contratos, disponibilidade, clientes, poltronas, usuários, empresa, dashboard e documentos conferem com os schemas Zod correspondentes.

### 7.2 Divergências confirmadas

| ID | Prioridade | Divergência |
|---|---|---|
| AUD-INT-01 | P1 | **Entregas:** o frontend envia `reservationId`/`scheduledAt` (camelCase) e o backend exige `reservation_id`/`scheduled_at` (snake_case, `DeliverySchema.parse` estrito) → **422 em toda criação** |
| AUD-INT-02 | P2 | **Entregas (leitura):** o frontend tipa a resposta como `PaginatedResponse<DeliveryDto>` e lê `meta`, mas o backend devolve `sendSuccess` com array simples e **ignora o filtro `type`** |
| AUD-INT-03 | P2 | **Convenção de nomenclatura dual:** alguns módulos usam camelCase (usuários, empresa, clientes, poltronas, dashboard) e outros snake_case (financeiro, parceiros, entregas). Não é defeito funcional, mas é fonte recorrente de erro de integração |

### 7.3 Observação sobre o padrão dual

A dualidade não é, por si só, um defeito — os tipos do frontend espelham corretamente o backend em cada módulo. O risco é **processual**: a auditoria de 2026-12-13 já encontrou e corrigiu 9 divergências de contrato no commit `a811bac`, e a Etapa 4 encontrou mais uma (entregas). A recomendação (AUD-INT-03) é **padronizar uma convenção e documentá-la**, sem reescrever o que já funciona.

---

## 8. Auditoria de segurança

### 8.1 Controles presentes e corretos

- JWT **ES256** validado via JWKS do Supabase com verificação de issuer; chaves em cache com rotação automática; token **nunca** logado; mensagens de erro genéricas ao cliente.
- `role` e `company_id` lidos **exclusivamente** de `app_metadata` (server-side), nunca de `user_metadata` (editável pelo usuário).
- Token do webhook do Asaas comparado com `timingSafeEqual`, conferindo o tamanho dos buffers; o fallback `default_secret_token` foi removido.
- Helmet, CORS com allowlist, rate limit global, `bodyLimit` de 5 MB, multipart com limite, `X-Request-ID` por requisição.
- Service role do Supabase **apenas no backend**; a URL do storage é assinada e válida por 120 s; o `path` do documento é validado contra o prefixo do tenant.
- Senhas nunca entram na auditoria (`newValues` de criação de usuário não inclui senha).
- `company_id` nunca vem do body/query e nunca é sobrescrito por filtro do cliente.

### 8.2 Fragilidades confirmadas

| ID | Prioridade | Fragilidade |
|---|---|---|
| AUD-SEC-01 | P1 | `authenticate` **não consulta o banco**: `user.active = false`, `company.active = false` e mudança de papel só têm efeito após a expiração do token |
| AUD-SEC-02 | P2 | **Sem RLS** no PostgreSQL — o isolamento depende exclusivamente da aplicação, apesar de o `schema.prisma` afirmar "Isolamento garantido em duas camadas: Repository (Prisma) + RLS" |
| AUD-SEC-03 | P2 | Rate limit global **por IP**: empresas atrás do mesmo NAT compartilham a mesma cota (100 req/60 s) |
| AUD-SEC-04 | P2 | `email_confirm: true` sem qualquer fluxo de recuperação de senha no produto — o usuário confirmado que esquecer a senha fica sem caminho de retorno |
| AUD-SEC-05 | P3 | Ausência de política CSP e sessão do Supabase mantida em `localStorage` (superfície maior para XSS) |

### 8.3 Avaliação do isolamento multiempresa

**Veredicto: funcional na aplicação, frágil em profundidade.**

- **Positivo:** o padrão de tenant é uniforme e aplicado em `where` de leitura **e** de escrita; `buildScopedWhere` aplica o tenant **depois** de qualquer spread de filtro do cliente; documentos e clientes do Asaas resolvem o tenant a partir do registro localizado.
- **Negativo:** não há segunda camada (RLS), não há teste de penetration de IDOR por tenant e não há constraint de banco que impeça duas cobranças ativas na mesma reserva (AUD-FIN-06) — o que é justamente o tipo de regra que deveria ser garantida pelo banco.
- **Recomendação de priorização:** RLS (P2) e a constraint de cobrança (P2) devem ser tratados **antes** do primeiro cliente real, porque são as duas barreiras que protegem o ativo financeiro.

---

## 9. Auditoria de banco de dados, integridade e concorrência

### 9.1 Estado do schema

`prisma/schema.prisma` (580 linhas) cobre 15 modelos e 12 enums: `Company`, `User`, `Client`, `Chair`, `ChairBlock`, `Reservation`, `Delivery`, `DeliveryPhoto`, `FinancialTransaction`, `Contract`, `Partner`, `Commission`, `AuditLog`, `WebhookEvent`, `NotificationQueue`. Mapeamento consistente para snake_case (`@map`) com `company_id`, `created_at`, `updated_at`, `deleted_at` e chaves `@db.Uuid`.

### 9.2 O achado crítico: migration defasada (AUD-DB-01, P0)

A única migration versionada é `prisma/migrations/20261003000000_init/migration.sql`. Comparada com `schema.prisma`:

| O que a migration faz | O que o schema exige |
|---|---|
| Tabelas em `PascalCase` (`"Company"`, `"User"`, `"Client"`, `"Chair"`, `"Reservation"`, `"FinancialTransaction"`) | Tabelas snake_case via `@map` (`companies`, `users`, `clients`, `chairs`, `reservations`, `financial_transactions`) |
| `id TEXT` | `id String @db.Uuid` |
| Coluna `"slug"` | Não existe no schema |
| **Ausentes:** `chair_blocks`, `deliveries`, `delivery_photos`, `contracts`, `partners`, `commissions`, `audit_logs`, `webhook_events`, `notification_queue` | Todas presentes no schema e usadas pelo código |
| **Ausentes:** os 12 enums (`CompanyPlan`, `UserRole`, `ChairStatus`, `ReservationStatus`, `PaymentStatus`, `DeliveryType`, `PartnerType`, `TransactionType`, `TransactionStatus`, `CommissionStatus`, `AuditAction`, `NotificationChannel`, `NotificationStatus`) | Todos usados pelo código |

**Consequência:** o comando de pre-deploy documentado no `Dockerfile` (`npx prisma migrate deploy`, linhas 115-119) **cria um schema incompatível com o Prisma Client** — o serviço sobe e falha na primeira consulta. O banco de desenvolvimento quase certamente foi criado com `db push`, ou seja, **o schema não é reproduzível a partir do versionamento de migrations**.

### 9.3 Constraints declaradas × existentes

| Constraint esperada | Onde é declarada | Existe no banco? |
|---|---|---|
| `uq_users_company_email` | `schema.prisma:217` | Sim (`@@unique`) |
| `uq_deliveries_reservation_type` | `schema.prisma:387` | Sim (`@@unique`) — mas o P2002 vira 500 (AUD-BE-09) |
| `uq_contracts_reservation_version` | `schema.prisma:457` | Sim (`@@unique`) |
| `uq_webhook_events_provider_event` | `schema.prisma:554` | Sim (`@@unique`) |
| `partners.user_id` global único | `schema.prisma:469` (`@unique`) | Sim, mas colide com soft delete (AUD-BE-10) |
| `partners.referral_code` único | comentário em `schema.prisma:465` remete a **`partial-indexes.sql`** | **Não** — o arquivo não existe no repositório (AUD-BE-11) |
| Uma única cobrança ativa por reserva | apenas na aplicação (`findActiveCharge`) | **Não** (AUD-FIN-06) |

### 9.4 Concorrência

- **Correto:** lock pessimista `SELECT id FROM chairs WHERE id = $1 FOR UPDATE` na criação de reserva; compare-and-set em transação financeira, comissão e webhook; transação única para reserva + cobrança.
- **Fragilidades:** checagem de sobreposição de bloqueio executada **fora** do lock/transação (AUD-BE-02); `Commission` **sem** constraint única em `reservation_id` (AUD-BE-06); criação de cobrança no Asaas com HTTP **antes** do compare-and-set (AUD-FIN-01).

---

## 10. Auditoria do módulo financeiro e da integração Asaas

### 10.1 Ciclo de vida implementado (verificado)

```
criação da reserva ──(mesma transação Prisma)──> financial_transactions (status pending, type charge)
                                                        │
POST /financial/:id/charge ──> ensureCustomer ──> initiatePayment (HTTP Asaas, fora de transação)
                                                        │
                                          compare-and-set: asaas_id + asaas_link + status processing
                                                        │
webhook PAYMENT_RECEIVED ──> confirmPayment(asaas_id) ──> status paid + reserva payment_status=paid
                                                        │
webhook reentregue ──> WebhookEvent(provider,event_id) ──> "duplicate" (sem efeito)
```

A separação "HTTP fora da transação de banco" é uma **decisão de arquitetura correta** e está documentada no código: nenhum HTTP do Asaas ocorre dentro do `$transaction` de criação da reserva.

### 10.2 Achados do financeiro

| ID | Prioridade | Resumo |
|---|---|---|
| AUD-FIN-01 | P1 | `POST /financial/:id/charge`: (a) **duas cobranças reais** em concorrência; (b) status `paid`/`failed`/`cancelled` **revertido** para `processing` |
| AUD-FIN-02 | P1 | `PATCH /financial/:id/status` → `paid` **não reconcilia a reserva** (ela permanece `payment_status: pending`) |
| AUD-FIN-03 | P2 | `refunded` é **apenas mudança de estado local**: nenhum reembolso é solicitado ao Asaas |
| AUD-FIN-04 | P2 | Webhook **descarta** eventos ≠ `PAYMENT_RECEIVED` (`PAYMENT_OVERDUE`, `PAYMENT_REFUNDED`, `PAYMENT_DELETED`) marcando-os como processados |
| AUD-FIN-05 | P2 | `ensureCustomer` busca cliente por CPF/CNPJ **sem escopo de empresa** → reaproveitamento de cliente entre tenants |
| AUD-FIN-06 | P2 | **Sem constraint de banco** que impeça duas cobranças ativas na mesma reserva |

### 10.3 Detalhamento dos dois P1 do financeiro

**AUD-FIN-01 — `asaas.charge.service.ts:25-116`**

- O serviço lê a transação (linhas 30-35) e, se `asaas_id` está vazio, chama `ensureCustomer` (linha 68) e `initiatePayment` (linhas 69-74) **antes** de qualquer escrita.
- O compare-and-set acontece **depois** (linhas 80-87): `updateMany({ where: { id, company_id, asaas_id: null }, data: { asaas_id, asaas_link, status: 'processing' } })`.
- Duas requisições simultâneas leem `asaas_id = null`, **ambas chamam o Asaas** e criam **duas cobranças reais**; apenas uma `asaas_id` é persistida — a segunda cobrança fica órfã no provedor e será cobrada do paciente.
- O mesmo `updateMany` grava `status: 'processing'` **sem filtrar o status anterior**: uma transação `paid`, `failed` ou `cancelled` (sem `asaas_id`) volta para `processing`, corrompendo o estado financeiro.
- A atualização de `reservation.asaas_charge_id` (linhas 90-93) é uma **escrita separada**, fora de transação com a anterior.

**AUD-FIN-02 — `financial.service.ts:98-142`**

`updateTransactionStatus` grava o status, `paid_at` e a auditoria, mas **nunca toca a reserva**. Consequência: um lançamento marcado `paid` manualmente pela tela financeira deixa a reserva em `payment_status: pending` e `status: pending` — o painel e a operação veem a reserva como não paga mesmo com o lançamento pago. (O caminho do webhook, `confirmPayment`, **reconcilia** a reserva; o caminho manual, não.)

### 10.4 O que depende de credenciais reais (não verificável nesta etapa)

- Comportamento real de `POST /customers`, `POST /payments` e dos campos `paymentUrl`/`invoiceUrl` do Asaas.
- Reabertura da cobrança no `paymentUrl`, expiração do link e texto da cobrança exibido ao paciente.
- Formato e payload reais dos eventos `PAYMENT_RECEIVED`, `PAYMENT_OVERDUE`, `PAYMENT_REFUNDED` e `PAYMENT_DELETED` (AUD-FIN-04).
- Idempotência do provedor e janela de retry do webhook do Asaas.
- Reuso de cliente por CPF/CNPJ (AUD-FIN-05) e comportamento do Asaas com CPF/CNPJ de empresa.

Toda a avaliação acima é **estática**. Os testes do backend usam **dublês** do adapter (`asaas.adapter.ts` injetável) — nenhuma chamada de rede saiu desta auditoria.

---

## 11. Auditoria de UX/UI

### 11.1 Avaliação por fluxo

| Fluxo | Estado | Observações da auditoria |
|---|---|---|
| Login / cadastro | Funcional | `email_confirm: true` sem recuperação de senha (AUD-SEC-04); sem tratamento de "e-mail não confirmado" |
| Dashboard | Funcional | Lê `GET /dashboard/stats` com valores reais; estados de carregamento presentes |
| Clientes | **Defeito confirmado** | O campo "RG" grava `whatsapp` (AUD-FE-01): o RG nunca é salvo e o WhatsApp é sobrescrito |
| Poltronas | Funcional | Filtros e paginação corretos |
| Reservas | **Defeito confirmado** | Select de poltronas ignora o período (AUD-FE-03) e é truncado em 100 itens (AUD-FE-04) |
| Entregas | **Inutilizável** | Criação sempre em 422 (AUD-INT-01); `driver_id` não persistido (AUD-BE-07); subtítulo "Carregando..." permanente (AUD-FE-23) |
| Financeiro | Funcional com ressalvas | Emissão de cobrança implementada (`e1dc5cb`); conciliação manual quebrada (AUD-FIN-02) |
| Contratos | Funcional com ressalvas | Assinatura via `prompt()` (AUD-FE-05); `signedAt`/`signedBy`/`signatureIp` aceitos do cliente (AUD-BE-12) |
| Parceiros / comissões | Funcional com ressalvas | Taxa de comissão auto-definível pelo parceiro (AUD-BE-01) |
| Auditoria | Funcional | Filtros e detalhe expansível corretos |
| Configurações | Funcional | `GET/PATCH /companies/current` com merge de `settings` |
| Relatórios / CSV | Funcional com ressalvas | CSV sem escape de fórmulas e sem limite (AUD-BE-18) |

### 11.2 Achados de UX/UI

| ID | Prioridade | Resumo |
|---|---|---|
| AUD-FE-05 | P3 | Assinatura de contrato via `prompt()` do navegador (sem registro de quem assinou, sem IP confiável) |
| AUD-FE-06 | P3 | Exclusão sem confirmação e sem tratamento de erro (um clique apaga) |
| AUD-FE-07 | P3 | 401 dispara `signOut()` + `window.location.href='/login'` (recarga total, inclusive em rotas públicas) |
| AUD-FE-08 | P3 | Logout em erro transitório de rede |
| AUD-FE-09 | P3 | `staleTime` global de 5 min sem `refetchOnWindowFocus` ajustado |
| AUD-FE-10 | P3 | Filtros de busca sem debounce (uma requisição por tecla) |
| AUD-FE-11 | P3 | Modais sem foco gerenciado/ARIA (foco permanece atrás do overlay) |
| AUD-FE-12 | P3 | Labels sem `htmlFor` (associação rótulo↔campo incompleta) |
| AUD-FE-13 | P3 | Sem `ErrorBoundary` — erro em render derruba a árvore de rotas |
| AUD-FE-14 | P3 | Chunk principal de 813,58 kB (gzip 241,72 kB) sem `manualChunks` de vendor |
| AUD-FE-15 | P3 | Tabelas sem `caption` e sem `scope` |
| AUD-FE-16 | P3 | UUIDs crus exibidos ao usuário |
| AUD-FE-17 | P3 | Mensagens de erro cruas expostas ao usuário |
| AUD-FE-18 | P3 | `VITE_API_URL` sem fallback — build silenciosamente quebrado sem a variável |
| AUD-FE-19 | P3 | Marca/título divergentes entre `index.html` e a interface |
| AUD-FE-20 | P3 | Página fica vazia após excluir o último registro |
| AUD-FE-21 | P3 | CPF validado apenas por máscara, sem dígitos verificadores |
| AUD-FE-22 | P3 | Nome de download genérico (`download.pdf`) |
| AUD-FE-23 | P3 | Subtítulo "Carregando..." permanente na tela de entregas |
| AUD-FE-24 | P3 | Estados vazios sem orientação e sem ação primária |

---

## 12. Auditoria de infraestrutura e preparação para produção

| ID | Prioridade | Resumo |
|---|---|---|
| AUD-OPS-01 | P2 | `package.json` expõe `db:reset` (`prisma migrate reset --force`) — comando destrutivo a um `npm run` de distância |
| AUD-OPS-02 | P2 | `ASAAS_API_URL` tem **default de produção** (`https://www.asaas.com/api/v3`) enquanto `.env.example` usa `sandbox.asaas.com` — ao adicionar apenas a chave, a cobrança vai para produção |
| AUD-OPS-03 | P2 | **Sem CI/CD** em nenhum dos dois repositórios (não existe `.github/workflows` próprio) — nenhum gate é executado automaticamente em push |
| AUD-OPS-04 | P2 | Sem ambiente de staging documentado, sem política de backup/DR, sem observabilidade (métricas/alertas) e sem runbook de incidentes |
| AUD-DB-01 | **P0** | Migration defasada — detalhado na seção 9.2 |

### 12.1 O que já está preparado para produção

- `Dockerfile` multi-stage (`node:20-alpine`), execução como **usuário não-root (uid 1001)**, `HEALTHCHECK` em `/health` e `CMD node dist/server.js`.
- `.env` e `.env.local` **ignorados** pelo Git; `.env.example` contém apenas placeholders (`[PASSWORD]`, `eyJ...`, `$aact_...`) — **nenhum segredo versionado**.
- Integração do Asaas é **opcional no boot**: sem `ASAAS_API_KEY`/`ASAAS_WEBHOOK_TOKEN`, as rotas respondem **503 `ASAAS_NOT_CONFIGURED`** em vez de derrubar o processo (decisão correta: permite subir o sistema antes de a conta existir).
- `README.md` do backend documenta setup, variáveis, rotas, multi-tenancy e **limitações conhecidas** — inclusive RLS não implementada, validação com credencial real não executada e ausência de constraint de duplicidade de cobrança.

### 12.2 O que falta para produção

Backup e restauração testados · staging com dados anonimizados · pipeline de build/teste/lint automático · observabilidade (logs centralizados, métricas, alertas de erro e de webhook) · política de rotação de segredos · CSP e cabeçalhos de segurança no hosting do frontend · plano de rollback · teste de carga dos relatórios · plano de resposta a incidentes do provedor de autenticação.

---

## 13. Gates executados e resultados

### 13.1 Backend (`locamed-backend`) — execução real em 2026-12-14/15

| Comando | Código de saída | Resultado observado |
|---|---|---|
| `npm test` | `0` | **267/267 testes passando, 35 arquivos** (`Test Files 35 passed (35)`, `Tests 267 passed (267)`, duração 19,07 s) |
| `npm run typecheck` | `0` | `tsc --noEmit` sem erros |
| `npm run lint` → `eslint src --ext .ts` | `0` | **nenhum** erro em `src/` (execução direta: `node node_modules/eslint/bin/eslint.js src --ext .ts` → `ESLINT_SRC_EXIT=0`) |
| `npm run build` | `0` | `tsc --project tsconfig.json && tsc-alias` sem erros |
| `eslint tests --ext .ts` (extra, **não coberto pelo script**) | `1` | **74 problemas: 70 erros + 4 avisos** em 10 arquivos de teste (`no-unsafe-member-access`, `unbound-method`, `no-unsafe-assignment`, …) → **AUD-BE-14** |

**Nota de método:** a primeira execução de `npm run lint` (via proxy RTK) retornou `LINT_EXIT=1` com 70 erros — todos em `tests/`. A reexecução direta do comando do `package.json` (`eslint src --ext .ts`) confirmou **exit 0**. O script de lint do projeto **não inclui `tests/`**; os 70 erros são dívida real de lint nos testes (casts inseguros), registrada como AUD-BE-14, e **não** indicam defeito no código de produção.

### 13.2 Frontend (`locamed-front-end`) — execução real em 2026-12-13/14

| Comando | Código de saída | Resultado observado |
|---|---|---|
| `npm run typecheck` | `0` | sem erros de tipo |
| `npm run lint` | `0` | `ESLint: No issues found` |
| `npm run build` | `0` | `✓ built in 15.97s`; chunks por página de 9,74–20,37 kB; chunk principal `index-CkJhmm0V.js` **813,58 kB** (gzip 241,72 kB) com **aviso de chunk > 500 kB** → AUD-FE-14 |
| Suíte de testes | — | **não existe** (não há Vitest/RTL no frontend) → os gates do frontend são estáticos |

### 13.3 Resultado consolidado dos gates

| Repositório | Testes | Typecheck | Lint | Build |
|---|---|---|---|---|
| Backend | ✅ 267/267 | ✅ exit 0 | ✅ exit 0 (`src`) · ⚠️ 70 erros em `tests/` | ✅ exit 0 |
| Frontend | ⚠️ inexistente | ✅ exit 0 | ✅ exit 0 | ✅ exit 0 (1 aviso de bundle) |

### 13.4 Verificações que permaneceram **pendentes** (bloqueadas ou fora de escopo)

| Verificação | Motivo | Impacto na confiança |
|---|---|---|
| Reexecução dos gates do frontend nesta sessão | bloqueio repetido do classificador (`anthropic/nvidia_nim/moonshotai/kimi-k3.1-pro is temporarily unavailable (timed out)`) em 3 tentativas | Baixo — os mesmos gates foram executados com exit 0 em 2026-12-13/14, sem alteração de código desde então (working tree limpa) |
| `npm run dev` (runtime real do backend e do frontend) | fora do escopo da auditoria estática; exigiria ambiente com `.env` real | Médio — nenhum comportamento de runtime foi observado |
| Teste de concorrência real (2 requisições simultâneas em `POST /financial/:id/charge`) | exigiria credencial Asaas e cobranças reais — **proibido** nesta etapa | Baixo — o defeito é determinístico por leitura de código (HTTP antes do compare-and-set) |
| Verificação do schema do banco real (dump/consulta de `information_schema`) | sem acesso a ambiente de produção/staging | Médio — a divergência migration × schema é verificável por leitura, mas o estado do banco implantado não foi conferido |
| Rastreamento de dependências (`npm audit`) | não executado | Baixo — dependências são recentes e sem alerta conhecido; repetir após a Etapa 5 |
| Teste de carga dos relatórios/dashboard | fora de escopo | Baixo |
| Comportamento real do Asaas (todas as respostas 2026-12) | credenciais não configuradas | **Alto para o financeiro** — ver seção 17 |

---

## 14. Achados classificados

**Total: 63 achados** — **1 P0**, **12 P1**, **27 P2**, **23 P3**.
**60 confirmados por evidência**, **2 suspeitas que exigem validação** (AUD-BE-15, AUD-BE-22), **1 refutado** durante a verificação (AUD-BE-16).

### 14.1 P0 — crítico (bloqueia lançamento)

#### AUD-DB-01 — Migration versionada incompatível com o schema da aplicação
- **Categoria:** Banco de dados / Infraestrutura
- **Localização:** `locamed-backend/prisma/migrations/20261003000000_init/migration.sql`; `locamed-backend/prisma/schema.prisma`; `locamed-backend/Dockerfile:115-119`
- **Descrição:** A única migration versionada cria um schema **defasado**: tabelas em `PascalCase` com `id TEXT`, coluna `slug` inexistente, **11 tabelas ausentes** (`chair_blocks`, `deliveries`, `delivery_photos`, `contracts`, `partners`, `commissions`, `audit_logs`, `webhook_events`, `notification_queue`, entre outras) e **12 enums ausentes**.
- **Evidência:** Comparação direta entre `migration.sql` e `schema.prisma` (580 linhas, `@map` snake_case + `@db.Uuid`); o `Dockerfile` documenta `npx prisma migrate deploy` como comando de pre-deploy.
- **Impacto:** `prisma migrate deploy` em banco novo cria schema **incompatível com o Prisma Client** → falha na primeira consulta. O schema real **não é reproduzível** a partir do versionamento.
- **Risco:** Perder dados ou recriar o ambiente de produção com um schema incorreto; deploy que sobe e quebra em runtime.
- **Prioridade:** **P0**
- **Recomendação:** Gerar a migration correta a partir do `schema.prisma` atual (`prisma migrate diff` contra um banco vazio, ou `migrate dev` em ambiente descartável), versioná-la, e **alinhar o Dockerfile** ao procedimento real. Avaliar, em ambiente isolado, a estratégia de *baseline* (marcar a migration antiga como aplicada) versus recriar o schema.
- **Dependências:** acesso a um PostgreSQL descartável; decisão do proprietário sobre baseline × recriação (envolve dados existentes).
- **Critério de aceite:** em banco vazio, `npx prisma migrate deploy` seguido de `npx prisma migrate status` termina **sem erro**, com as 15 tabelas e os 12 enums presentes e `prisma db pull` produzindo um schema **idêntico** ao `schema.prisma` versionado.

### 14.2 P1 — alto (bloqueia lançamento)

#### AUD-SEC-01 — Autenticação não consulta o banco: desativação de usuário/empresa e mudança de papel não têm efeito imediato
- **Categoria:** Segurança / Controle de acesso
- **Localização:** `locamed-backend/src/shared/middleware/authenticate.ts:39-151`
- **Descrição:** O middleware valida **apenas o JWT** (assinatura, issuer, claims `sub`/`email`/`app_metadata.company_id`/`app_metadata.role`) e injeta `request.user`. Não há nenhuma consulta ao Prisma/Supabase Admin para verificar `user.active`, `company.active` ou a **vigência** do papel.
- **Evidência:** Leitura integral de `authenticate.ts` — nenhuma importação de `prisma`/`supabase`; o único estado consultado é o token (`jwtVerify`).
- **Impacto:** Um usuário desativado (`active = false`) ou uma empresa desativada (`company.active = false`) **continua operando** até o token expirar; a revogação de acesso não é imediata.
- **Risco:** Acesso indevido de conta desativada; demissão/encerramento de contrato de empresa sem efeito imediato — relevante em um SaaS que fatura por empresa.
- **Prioridade:** **P1**
- **Recomendação:** Após validar o JWT, resolver o usuário no banco (`findFirst({ where: { id: sub, active: true, company: { active: true } } })`) e usar o **papel vigente do banco** (fallback para o claim apenas se a política permitir). Avaliar cache curto (por exemplo 30–60 s) para não penalizar todas as requisições.
- **Dependências:** decisão sobre a fonte de verdade do papel (banco vs `app_metadata`); impacto em performance a ser medido.
- **Critério de aceite:** com o usuário marcado `active = false` no banco, uma requisição autenticada com token **ainda válido** é rejeitada com **401**; teste automatizado cobre usuário desativado, empresa desativada e papel alterado.

#### AUD-FIN-01 — Emissão de cobrança permite duplicidade real no Asaas e reverte status de transação
- **Categoria:** Financeiro / Integração externa / Concorrência
- **Localização:** `locamed-backend/src/modules/financial/asaas/services/asaas.charge.service.ts:25-116` (especialmente 68-94)
- **Descrição:** (a) `ensureCustomer` e `initiatePayment` são chamados **antes** do compare-and-set → duas requisições concorrentes criam **duas cobranças reais**; apenas uma `asaas_id` é persistida e a outra fica órfã no provedor. (b) O mesmo `updateMany` grava `status: 'processing'` **sem filtrar o status anterior**, reverte uma transação `paid`/`failed`/`cancelled` (sem `asaas_id`) para `processing`.
- **Evidência:** `asaas.charge.service.ts:80-87` — `updateMany({ where: { id, company_id, asaas_id: null }, data: { asaas_id, asaas_link, status: 'processing' } })`, executado após o HTTP das linhas 68-74.
- **Impacto:** **Cobrança duplicada ao paciente** (risco financeiro e de imagem); estado financeiro corrompido; divergência entre o provedor e o banco.
- **Risco:** **Alto** — perda de dinheiro e de confiança do paciente/cliente; detecção difícil (a cobrança órfã não aparece na base).
- **Prioridade:** **P1**
- **Recomendação:** (i) **reservar** a emissão antes do HTTP (marcar a transação como `processing` com compare-and-set que **inclua o status anterior esperado**, gravando um token de tentativa); (ii) só chamar `initiatePayment` para quem successfully reservou a emissão; (iii) tratar a reserva como falha recuperável com reuso do `asaas_id` já persistido; (iv) persistir `asaas_charge_id` da reserva **na mesma** transação da transação financeira.
- **Dependências:** tabela/coluna auxiliar para a reserva de emissão (migration na Etapa 5); decisão sobre o comportamento quando o HTTP falhar após a reserva.
- **Critério de aceite:** teste com **duas chamadas concorrentes** prova que existe **no máximo uma** cobrança externa; teste prova que uma transação `paid`/`cancelled` **não** volta para `processing`; `asaas_id` e `reservation.asaas_charge_id` persistidos atomicamente.

#### AUD-FIN-02 — Marcação manual de lançamento como `paid` não reconcilia a reserva
- **Categoria:** Financeiro / Regras de negócio
- **Localização:** `locamed-backend/src/modules/financial/services/financial.service.ts:98-142`; rota `PATCH /financial/:id/status`
- **Descrição:** `updateTransactionStatus` grava status, `paid_at` e auditoria, mas **não atualiza a reserva** (`payment_status`, `status: 'confirmed'`). O caminho do webhook (`confirmPayment`) reconcilia; o caminho manual, não.
- **Evidência:** `financial.service.ts:122-148` — nenhuma consulta/atualização a `reservation` no método.
- **Impacto:** Reserva exibida como **não paga** enquanto o lançamento está pago; dashboard e operação financeira divergem; relatórios por competência afetados.
- **Risco:** Alto — decisão comercial errada (liberar a poltrona ou cobrar de novo).
- **Prioridade:** **P1**
- **Recomendação:** Extrair a reconciliação usada por `confirmPayment` para um serviço/método compartilhado e chamá-lo também em `updateTransactionStatus` para `paid` (respeitando o compare-and-set da reserva e o estado `cancelled`).
- **Dependências:** reuso da lógica já existente em `confirmPayment`; cuidado com a transição `paid → refunded`.
- **Critério de aceite:** `PATCH /financial/:id/status` com `paid` deixa a reserva com `payment_status = 'paid'` e `status = 'confirmed'`; reserva `cancelled` é rejeitada com **409**; teste automatizado cobre ambos.

#### AUD-BE-04 — Cancelamento de reserva não cancela a cobrança; webhook de reserva cancelada reentrega
- **Categoria:** Financeiro / Integração externa
- **Localização:** `locamed-backend/src/modules/reservations/reservations.service.ts:239-249` (branch `cancelled`); `locamed-backend/src/modules/financial/asaas/services/asaas.webhook.service.ts:42-93`; `.../financial.service.ts` (`confirmPayment` — `ConflictError` para reserva cancelada)
- **Descrição:** Ao cancelar uma reserva, o serviço altera apenas `reservation` e `chair`; **a transação financeira e a cobrança no Asaas permanecem ativas**. Se o paciente pagar depois, o webhook recebe `PAYMENT_RECEIVED` para uma reserva cancelada e o serviço lança `ConflictError` — o evento fica registrado como erro e o Asaas **reentrega**.
- **Evidência:** `reservations.service.ts:239-249` — o `$transaction` do cancelamento contém apenas `reservation.update` e `chair.update`; nenhuma chamada a `financialService`/`asaas`.
- **Impacto:** Cobrança de reserva cancelada; webhook em laço de reentrega; fila de eventos com erro recorrente.
- **Risco:** Alto — cobrança indevida e ruído operacional no provedor.
- **Prioridade:** **P1**
- **Recomendação:** No cancelamento, transicionar a transação financeira para `cancelled` (permite `pending → cancelled` no mapa existente) e **cancelar a cobrança no Asaas** quando houver `asaas_id`; no webhook, tratar reserva cancelada como **evento consumido** (`ignored/cancelled_reservation`) em vez de erro.
- **Dependências:** endpoint de cancelamento de cobrança na API do Asaas (depende de credencial real — ver seção 17).
- **Critério de aceite:** cancelar uma reserva com cobrança emitida leva a transação a `cancelled` e registra auditoria; o webhook `PAYMENT_RECEIVED` posterior é respondido **2xx** e marcado como ignorado, sem reentrega.

#### AUD-BE-01 — Parceiro pode se auto-cadastrar e definir taxa de comissão de até 100%
- **Categoria:** Autorização / RBAC / Regra de negócio
- **Localização:** `locamed-backend/src/modules/partners/routes/partner.routes.ts:28-51`; `locamed-backend/src/modules/partners/partner.schema.ts:11-30`
- **Descrição:** O `POST /partners` aceita `MEDICAL_PARTNER` e `CLINIC_PARTNER` na lista de `authorize`, e o body aceita `commission_rate: z.coerce.number().min(0).max(100)`.
- **Evidência:** `partner.routes.ts:33-39` — `authorize([SUPER_ADMIN, ADMIN, OPERATOR, MEDICAL_PARTNER, CLINIC_PARTNER])`; `partner.schema.ts` — `commission_rate` com `.max(100)`.
- **Impacto:** Um parceiro pode se cadastrar sozinho e **fixar sua própria taxa de comissão** (até 100% do valor da reserva), distorcendo o repasse financeiro.
- **Risco:** Alto — perda direta de margem por entidade maliciosa ou por engano.
- **Prioridade:** **P1**
- **Recomendação:** Restringir o `POST /partners` a `ADMIN`/`SUPER_ADMIN`/`OPERATOR`; remover `commission_rate` do payload de criação (ou limitá-la a um teto por plano); aceitar a taxa apenas no `PATCH` administrativo, com teto razoável e registro em auditoria.
- **Dependências:** decisão de produto sobre quem pode criar parceiro e qual é o teto de taxa por plano.
- **Critério de aceite:** `POST /partners` com token de `MEDICAL_PARTNER` responde **403**; criação com `commission_rate` acima do teto responde **422**; teste automatizado para ambos.

#### AUD-BE-03 — Cancelar/concluir reserva grava `chair.status` incondicionalmente
- **Categoria:** Regra de negócio / Integridade de estado
- **Localização:** `locamed-backend/src/modules/reservations/reservations.service.ts:239-276` e `:310-319`
- **Descrição:** Ao cancelar, ativar, concluir ou remover uma reserva, o serviço grava `chair.status` como `available`, `rented` ou `sanitization` **sem** consultar outras reservas/bloqueios **e sem** usar o `syncChairStatus` já existente no módulo de poltronas.
- **Evidência:** `reservations.service.ts:245-248` (`data: { status: 'available' }`), `:255-260` (`'rented'`), `:267-272` (`'sanitization'`), `:315-318` (soft delete → `available`) — o módulo `chairs/chair-status.sync.ts` **é** usado por `chair_blocks.service.ts:71` e `:103`, mas **não** aqui.
- **Impacto:** Poltrona marcada como **livre** enquanto outra reserva ativa (ou bloqueio de manutenção) a utiliza → overbooking físico de equipamento e agenda incorreta.
- **Risco:** Alto — overbooking é o erro operacional mais caro em locação de poltronas.
- **Prioridade:** **P1**
- **Recomendação:** Substituir as gravações diretas por `syncChairStatus(companyId, chairId)` (já testado no módulo de bloqueios), que considera reservas vigentes, bloqueios abertos e o estado de sanitização.
- **Dependências:** nenhuma externa; o helper já existe.
- **Critério de aceite:** com duas reservas concorrentes na mesma poltrona, cancelar uma **não** deixa a poltrona `available`; teste automatizado sobre `syncChairStatus` aplicado ao fluxo de reserva.

#### AUD-BE-07 — `driver_id` não é persistido na criação de entrega
- **Categoria:** Funcional / Persistência
- **Localização:** `locamed-backend/src/modules/deliveries/deliveries.repository.ts:35-54`; `locamed-backend/src/modules/deliveries/deliveries.schema.ts:3-18`
- **Descrição:** O schema exige `driver_id` no corpo, mas o `create()` do repositório grava apenas `company_id`, `reservation_id`, `type`, `scheduled_at`, `address`, `notes`, `latitude`, `longitude` — **`driver_id` é silenciosamente descartado**.
- **Evidência:** `deliveries.repository.ts:41-51` — a lista de campos do `data:` não contém `driver_id`; o schema (`deliveries.schema.ts:7`) declara `driver_id: z.string().uuid().nullable()`.
- **Impacto:** A entrega é criada **sem motorista** — o vínculo motorista↔entrega (necessário para a operação de coleta/entrega) não existe; a tela de entregas não consegue filtrar por motorista.
- **Risco:** Alto — a operação de entrega perde o responsável designado.
- **Prioridade:** **P1**
- **Recomendação:** Incluir `driver_id` no `data` do `create()` (validando que o motorista pertence à mesma empresa), ou remover o campo do schema caso a atribuição passe a ocorrer por outro fluxo.
- **Dependências:** decisão sobre a origem do motorista (usuário `DRIVER` da empresa vs texto livre).
- **Critério de aceite:** `POST /deliveries` com `driver_id` persiste o valor e o `GET /deliveries` o devolve; teste automatizado no repositório.

#### AUD-INT-01 — Criação de entrega sempre falha com 422 (contrato divergente)
- **Categoria:** Integração / Contrato de API
- **Localização:** `locamed-front-end/src/modules/deliveries/api/deliveries.ts` (`CreateDeliveryData { reservationId, type, scheduledAt, address, notes }`); `locamed-backend/src/modules/deliveries/deliveries.schema.ts:3-18`; `.../deliveries.routes.ts:18-26`
- **Descrição:** O frontend envia **camelCase** e **sem `driver_id`**; o backend faz `DeliverySchema.parse(request.body)` com schema **estrito** em **snake_case** que exige `driver_id` (nullable, mas presente).
- **Evidência:** Comparação direta entre `CreateDeliveryData` (frontend) e `DeliverySchema` (backend); o schema estrito rejeita campos desconhecidos e exige `reservation_id`/`scheduled_at`.
- **Impacto:** **Toda criação de entrega retorna 422** — o módulo é inutilizável pela interface; o usuário vê erro de validação sem causa aparente.
- **Risco:** Alto — funcionalidade indisponível e descumprimento da promessa do produto.
- **Prioridade:** **P1**
- **Recomendação:** Alinhar o contrato em **um único** lado (recomendação: normalizar no cliente HTTP do frontend, convertendo camelCase→snake_case por módulo, ou adapter por módulo), incluindo `driver_id` opcional; cobrir com teste de contrato no frontend.
- **Dependências:** decisão sobre a convenção única (AUD-INT-03).
- **Critério de aceite:** criação de entrega pela tela conclui com **201** e a entrega aparece na listagem com o motorista preenchido.

#### AUD-FE-01 — Campo "RG" grava `whatsapp`: o RG nunca é salvo e o WhatsApp é sobrescrito
- **Categoria:** Funcional / Formulário
- **Localização:** `locamed-front-end/src/modules/clients/pages/ClientsPage.tsx:290-292` (e `:296-298`); schema do formulário em `:49-57`; `locamed-backend/src/modules/clients/clients.schema.ts:116` e `:184`
- **Descrição:** O campo rotulado **"RG"** está registrado com `register('whatsapp')`; o campo **"WhatsApp"** também usa `register('whatsapp')`. O formulário não possui campo `rg`, e o payload enviado (`:183-191` e `:204-212`) **não inclui `rg`**.
- **Evidência:** `ClientsPage.tsx:291` — `<Input {...register('whatsapp')} placeholder="0.000.000" />` dentro de `<FieldGroup label="RG">`; o backend **aceita e persiste `rg`** (`clients.repository.ts:89` e `:116`) — o dado é suportado e apenas nunca enviado.
- **Impacto:** Dado de identificação do paciente **sempre perdido**; o WhatsApp preenchido no segundo campo é sobrescrito pelo valor digitado no primeiro.
- **Risco:** Alto — perda de dado cadastral e de identificação do paciente.
- **Prioridade:** **P1**
- **Recomendação:** Registrar o campo como `rg` (`register('rg')`), adicionar `rg` ao schema Zod do formulário e ao payload, e manter `whatsapp` no campo correto.
- **Dependências:** nenhuma.
- **Critério de aceite:** criar e editar um cliente com RG e WhatsApp distintos → os dois valores são persistidos e reaparecem no formulário; teste automatizado (ou verificação manual registrada) cobrindo o caso.

#### AUD-FE-02 — Guarda de rota valida apenas a sessão; restrição de papel existe só na sidebar
- **Categoria:** Segurança (autorização no cliente) / UX
- **Localização:** `locamed-front-end/src/app/routes/ProtectedRoute.tsx:14-33`; sidebar em `src/app/routes/**`/`src/shared/components/**`
- **Descrição:** `ProtectedRoute` verifica **apenas** `session` e `loading`; não há `allowedRoles`. O item de menu é ocultado por papel, mas a **rota permanece acessível** pela URL direta.
- **Evidência:** `ProtectedRoute.tsx:28-32` — `if (!session) return <Navigate to="/login" replace />`; nenhum papel é consultado.
- **Impacto:** Papéis de menor privilégio (ex.: `OPERATOR`, `DRIVER`, parceiro) **navegam por URL** para telas administrativas (auditoria, usuários, configurações, financeiro).
- **Risco:** Alto — a interface passa a impressão de controle de acesso que **não existe**; a proteção real depende exclusivamente do backend (que existe em `authorize`, mas diverge entre rotas — ver AUD-BE-13).
- **Prioridade:** **P1**
- **Recomendação:** Estender `ProtectedRoute` com `allowedRoles` (ler o papel de `session.user.app_metadata.role`) e aplicá-lo às rotas administrativas; manter a proteção real no backend (defesa em profundidade).
- **Dependências:** decisão sobre quais telas exigem quais papéis (a sidebar já define esse mapa).
- **Critério de aceite:** acessar `/audit` ou `/users` com token de papel não autorizado redireciona para uma rota permitted (ou mostra estado "sem permissão"), com mensagem clara.

#### AUD-FE-03 — Select de poltronas da reserva ignora o período e oferece poltronas indisponíveis
- **Categoria:** Funcional / UX
- **Localização:** `locamed-front-end/src/modules/reservations/pages/ReservationsPage.tsx:130-134`
- **Descrição:** O select de poltronas usa `useChairs({ status: CHAIR_STATUS.available, limit: 100 })` — filtra apenas pelo **status atual** da poltrona, **sem considerar o período** da reserva e sem consultar `GET /availability`.
- **Evidência:** `ReservationsPage.tsx:130-134` — não há uso de `useAvailability`/`GET /availability` no formulário de criação.
- **Impacto:** O operador escolhe poltronas já reservadas, bloqueadas ou em manutenção no período pedido → a criação falha com **409** no servidor, depois de o usuário preencher todo o formulário.
- **Risco:** Alto — taxa de erro alta no fluxo central do produto.
- **Prioridade:** **P1**
- **Recomendação:** Consumir `GET /availability?chairId&start&end` (já existente e testado no backend) para filtrar as poltronas disponíveis no período, com reconsulta quando as datas mudarem.
- **Dependências:** nenhuma (endpoint existe).
- **Critério de aceite:** o select lista apenas poltronas livres no período informado; ao mudar as datas, a lista se atualiza.

#### AUD-FE-04 — Selects de clientes e poltronas truncados em 100 itens
- **Categoria:** Funcional / UX
- **Localização:** `locamed-front-end/src/modules/reservations/pages/ReservationsPage.tsx:130-134`
- **Descrição:** `useClients({ limit: 100 })` e `useChairs({ ..., limit: 100 })` fixam o limite máximo de itens, sem busca incremental.
- **Evidência:** `ReservationsPage.tsx:130-134` — `limit: 100` literal nas duas queries.
- **Impacto:** Empresas com **mais de 100 clientes ou poltronas** não conseguem selecionar registros além do limite — o usuário simplesmente não os encontra.
- **Risco:** Alto em operação de porte médio/grande; cresce com o cliente.
- **Prioridade:** **P1**
- **Recomendação:** Select com **busca incremental** (query por nome/código, `useQuery` por termo, `limit` pequeno) ou paginação dentro do select, em vez de truncamento fixo.
- **Dependências:** nenhuma (as APIs de listagem já suportam `search`/`page`/`limit`).
- **Critério de aceite:** com 150 clientes cadastrados, o 150º é selecionável pelo campo de busca do formulário.

### 14.3 P2 — médio

#### AUD-BE-02 — Checagem de sobreposição de bloqueios de poltrona ocorre fora de lock/transação
- **Categoria:** Concorrência / Regra de negócio
- **Localização:** `locamed-backend/src/modules/chairs/chair-blocks/chair_blocks.service.ts:50-73`
- **Descrição:** O serviço consulta reservas conflitantes **antes** de criar o bloqueio, sem `FOR UPDATE` e sem transação; o `syncChairStatus` vem só depois.
- **Evidência:** `chair_blocks.service.ts:50-73` — a checagem e o `create` estão fora do mesmo `prisma.$transaction`; a criação de **reservas**, por contraste, usa `SELECT ... FOR UPDATE` (`reservations.service.ts:91-209`).
- **Impacto:** Dois bloqueios/reservas simultâneos podem passar pela checagem e ambos serem gravados — sobreposição indevida.
- **Risco:** Médio — janela estreita, mas o resultado é overbooking.
- **Prioridade:** **P2**
- **Recomendação:** Mover a checagem para dentro da mesma transação que cria o bloqueio, com lock pessimista na poltrona (`FOR UPDATE`), espelhando o padrão de reservas.
- **Dependências:** nenhuma.
- **Critério de aceite:** teste concorrente de criação de bloqueio e reserva sobre a mesma poltrona resulta em **uma** recusa por conflito.

#### AUD-BE-05 — Comissão pode ser criada sem vínculo entre reserva e parceiro
- **Categoria:** Regra de negócio / Integridade referencial
- **Localização:** `locamed-backend/src/modules/commissions/services/commission.service.ts:33-70`
- **Descrição:** O serviço valida que parceiro e reserva existem e pertencem ao tenant e que não há comissão duplicada, mas **não exige** que a reserva tenha `partner_id` compatível com o parceiro escolhido.
- **Evidência:** `commission.service.ts:33-70` — não há consulta de `reservation.partner_id` nem comparação com o `partner_id` informado.
- **Impacto:** Comissão registrada para um parceiro que não prestou serviço à reserva; relatório de repasse incorreto.
- **Risco:** Médio — distorção de repasse e questionamento de parceiro.
- **Prioridade:** **P2**
- **Recomendação:** Exigir que a reserva possua `partner_id` e que ele coincida com o parceiro da comissão; recusar com `ValidationError`/`ConflictError` caso contrário.
- **Dependências:** decisão sobre o modelo (parceiro atribuído à reserva vs. atribuição livre no ato da comissão).
- **Critério de aceite:** criar comissão para reserva de outro parceiro é recusado com **422/409** e nada é gravado.

#### AUD-BE-06 — Criação de comissão permite duplicidade por check-then-act
- **Categoria:** Concorrência
- **Localização:** `locamed-backend/src/modules/commissions/services/commission.service.ts:33-70`
- **Descrição:** A verificação de comissão existente e o `create` não estão protegidos por compare-and-set nem por constraint única.
- **Evidência:** `commission.service.ts` — sequência `findFirst` (existência) → `create`; `schema.prisma:493+` (modelo `Commission`) **não possui** constraint única por `reservation_id`.
- **Impacto:** Duas comissões para a mesma reserva sob concorrência.
- **Risco:** Médio — pagamento duplicado ao parceiro.
- **Prioridade:** **P2**
- **Recomendação:** Adicionar **constraint única** (por `reservation_id`, ou `reservation_id + partner_id`, conforme o modelo escolhido) e tratar o conflito com `P2002` → `409`.
- **Dependências:** migration na Etapa 5 (constraint de banco).
- **Critério de aceite:** duas comissões concorrentes para a mesma reserva resultam em **uma** comissão; a segunda retorna **409**.

#### AUD-BE-09 — Violação de unicidade em entregas vira erro 500
- **Categoria:** Tratamento de erros / API
- **Localização:** `locamed-backend/src/modules/deliveries/deliveries.routes.ts`
- **Descrição:** A rota de criação não trata `P2002` (violação de `uq_deliveries_reservation_type`), que é convertido pelo handler global em erro interno.
- **Evidência:** `schema.prisma:387` — constraint `uq_deliveries_reservation_type`; a rota não captura `Prisma.PrismaClientKnownRequestError` com `code === 'P2002'`.
- **Impacto:** Uma entrega duplicada para a mesma reserva/tipo devolve **500** em vez de **409**, com mensagem técnica e sem orientação ao usuário.
- **Risco:** Médio — erro enganoso e ruído de alerta em monitoração.
- **Prioridade:** **P2**
- **Recomendação:** Traduzir `P2002` em `ConflictError` com mensagem de negócio (já há padrão equivalente em outros módulos).
- **Dependências:** nenhuma.
- **Critério de aceite:** POST duplicado devolve **409** com envelope de erro e mensagem compreensível.

#### AUD-BE-10 — Recadastro de parceiro após soft delete pode falhar com P2002
- **Categoria:** Integridade de dados / Persistência
- **Localização:** `locamed-backend/src/modules/partners/partner.repository.ts:62-64`; `schema.prisma:469`
- **Descrição:** `findByUserId` filtra `deleted_at: null`, mas `Partner.user_id` é **unicamente** indexado no banco; o registro removido continua ocupando o índice.
- **Evidência:** `partner.repository.ts:62-64` — `where: { user_id, deleted_at: null }`; `schema.prisma:469` — `user_id String @unique`.
- **Impacto:** Recadastrar o mesmo usuário como parceiro falha com **P2002/500**; o parceiro removido fica irrecuperável pela interface.
- **Risco:** Médio — perda de cadastro e erro não tratado.
- **Prioridade:** **P2**
- **Recomendação:** Definir a semântica de remoção (reativar o registro, liberar o `user_id`, ou tornar `user_id` único apenas entre registros ativos com índice parcial).
- **Dependências:** decisão de produto sobre exclusão de parceiro; migration para índice parcial na Etapa 5.
- **Critério de aceite:** parceiro removido pode ser recadastrado com sucesso, sem P2002.

#### AUD-BE-11 — `referral_code` não possui unicidade real
- **Categoria:** Integridade de dados
- **Localização:** `locamed-backend/src/modules/partners/partner.schema.ts`; `locamed-backend/prisma/schema.prisma:465-469`
- **Descrição:** O schema declara unicidade de `referral_code` por meio de um comentário que remete a `partial-indexes.sql`, **arquivo inexistente** no repositório.
- **Evidência:** `schema.prisma:465` — comentário apontando para `partial-indexes.sql`; o arquivo não existe (`prisma/` contém apenas `schema.prisma`, `seed.ts` e `migrations/`).
- **Impacto:** Códigos de indicação podem colidir; o sistema de indicação por código fica sem garantia de unicidade.
- **Risco:** Médio — atribuição de indicação ao parceiro errado.
- **Prioridade:** **P2**
- **Recomendação:** Materializar a unicidade como **índice único parcial** versionado em migration (`WHERE deleted_at IS NULL`), ou remover a promessa do comentário.
- **Dependências:** migration na Etapa 5.
- **Critério de aceite:** dois parceiros ativos com o mesmo `referral_code` → **P2002** tratado como **409**; índice parcial presente em `prisma/migrations/`.

#### AUD-BE-12 — Dados da assinatura do contrato podem ser fornecidos pelo cliente
- **Categoria:** Integridade / Segurança / Auditoria
- **Localização:** `locamed-backend/src/modules/contracts/services/contracts.service.ts:76-110`
- **Descrição:** `signed_at`, `signed_by` e `signature_ip` são aceitos do corpo da requisição; o IP deveria ser obtido do servidor.
- **Evidência:** `contracts.service.ts` — `signed_at: data.signedAt ? new Date(data.signedAt) : new Date()`, `signature_ip: data.signatureIp ?? null`.
- **Impacto:** Registro de auditoria e prova de assinatura **forjáveis** (data retroativa, signatário arbitrário, IP falso).
- **Risco:** Médio — invalidade jurídica do registro de assinatura; auditoria não confiável.
- **Prioridade:** **P2**
- **Recomendação:** Derivar `signature_ip` do request (`request.ip`), `signed_at` do servidor e `signed_by` do usuário autenticado; remover esses campos do payload aceito.
- **Dependências:** nenhuma.
- **Critério de aceite:** payload com `signedAt`/`signatureIp` é ignorado ou recusado; o registro passa a refletir servidor e usuário autenticado.

#### AUD-BE-13 — `GET /partners` e `GET /commissions` exigem apenas autenticação
- **Categoria:** Autorização / RBAC
- **Localização:** `locamed-backend/src/modules/partners/routes/partner.routes.ts:53-61`; rotas de comissões equivalentes
- **Descrição:** A listagem usa apenas `authenticate`, sem `authorize([...])`, embora outras rotas do mesmo módulo restrinjam papéis.
- **Evidência:** `partner.routes.ts:53-61` — `preHandler: [authenticate]`; comparação com as rotas de criação/atualização, que usam `authorize`.
- **Impacto:** Papéis de menor privilégio (parceiro, motorista) podem **listar** parceiros e comissões — inclusive taxas de comissão de outros parceiros.
- **Risco:** Médio — vazamento de informação comercial e de taxa entre concorrentes.
- **Prioridade:** **P2**
- **Recomendação:** Aplicar `authorize` às rotas de leitura, com o conjunto mínimo de papéis; considerar escopo próprio do parceiro (ver apenas os próprios dados).
- **Dependências:** decisão sobre a matriz de papéis por endpoint.
- **Critério de aceite:** token de `MEDICAL_PARTNER` em `GET /partners` recebe **403**.

#### AUD-BE-15 — *Suspeita:* registro de auditoria pode ocorrer fora da transação de negócio
- **Categoria:** Auditoria / Consistência
- **Localização:** `locamed-backend/src/modules/audit/audit.service.ts`; serviços que chamam `auditService.log` (financeiro, reservas)
- **Descrição:** **Suspeita (não confirmada)**: o `auditService.log` é acionado após a escrita principal e aparenta usar o cliente Prisma global, não o `tx` da transação em curso. Se confirmado, uma transação revertida pode deixar registro de auditoria de uma ação que não foi persistida.
- **Evidência:** Indício — a assinatura de `log` não recebe `Prisma.TransactionClient`, ao contrário dos repositórios, que o aceitam; o código de auditoria foi revisado, mas **não** foi executado um teste que force rollback com auditoria ativa.
- **Impacto:** Se confirmado: trilha de auditoria com ações inexistentes (ruído e perda de confiança na evidência).
- **Risco:** Baixo a médio — não afeta o dado de negócio, apenas a trilha de auditoria.
- **Prioridade:** **P2**
- **Recomendação:** **Validar** com um teste que provoke rollback da transação e verifique se a linha de auditoria sobrevive; conforme o resultado, passar `tx` ao `auditService.log` ou tornar a auditoria explicitamente "best effort" e documentada.
- **Dependências:** teste de rollback (a Etapa 5 cria os testes; aqui apenas o diagnóstico).
- **Critério de aceite:** o teste de rollback determina de forma conclusiva se há linha de auditoria órfã; o achado é então reclassificado como confirmado ou descartado.

#### AUD-BE-18 — Exportação CSV sem escape de fórmulas e sem limite de volume
- **Categoria:** Segurança (CSV injection) / Robustez
- **Localização:** `locamed-backend/src/modules/reports/` (serviço de exportação)
- **Descrição:** O gerador de CSV concatena valores sem **escaping** de caracteres que iniciarem fórmula (`=`, `+`, `-`, `@`) e sem limite de linhas.
- **Evidência:** Revisão do serviço de exportação de relatórios — não há sanitização de prefixo de célula nem `LIMIT`/`streaming` na geração.
- **Impacto:** Abrir a planilha exportada pode **executar fórmulas** no Excel/LibreOffice (exfiltração de dados pela célula); exportação de grande volume consome memória.
- **Risco:** Médio — vetor de ataque conhecido (CSV injection) sobre dados do paciente.
- **Prioridade:** **P2**
- **Recomendação:** Prefixar valores perigosos com `'` ou aplicar aspas e escape de acordo com RFC 4180; impor limite de linhas e gerar por streaming.
- **Dependências:** nenhuma.
- **Critério de aceite:** célula com conteúdo `=HYPERLINK(...)` é exportada como texto literal; exportação acima do limite é truncada com aviso explícito.

#### AUD-BE-19 — Soft delete inconsistente entre módulos
- **Categoria:** Integridade de dados / Consistência
- **Localização:** `locamed-backend/src/modules/partners/partner.repository.ts:62-64`; `locamed-backend/src/modules/clients/clients.repository.ts`; módulo de reservas (`reservations.service.ts:310-319`)
- **Descrição:** O sinalizador de remoção (`deleted_at`) é aplicado de forma desigual: alguns repositórios filtram `deleted_at: null` nas leituras, outros não; a remoção de reserva ainda altera a poltrona.
- **Evidência:** Comparação entre `partner.repository.ts:62-64` (filtra `deleted_at: null`) e listagens que não aplicam o mesmo filtro; `reservations.service.ts:310-319` (soft delete grava `chair.status = 'available'`).
- **Impacto:** Registros removidos podem reaparecer em listagens; relatórios podem incluir dados de entidades removidas.
- **Risco:** Médio — inconsistência entre telas e contabilidade.
- **Prioridade:** **P2**
- **Recomendação:** Padronizar o filtro `deleted_at: null` em **todos** os repositórios com soft delete e padronizar os efeitos colaterais da remoção (poltrona, financeiro) em um serviço único.
- **Dependências:** inventário dos módulos com soft delete.
- **Critério de aceite:** nenhuma listagem retorna registros removidos; teste por módulo com soft delete.

#### AUD-BE-20 — Upload de documentos confia no MIME declarado pelo cliente
- **Categoria:** Segurança
- **Localização:** `locamed-backend/src/modules/documents/documents.service.ts:42` e `:124-134`
- **Descrição:** A validação usa **allowlist** de MIME (`application/pdf`, `image/png`, `image/jpeg`), mas o valor vem do cabeçalho `content-type` enviado pelo cliente, sem verificação do conteúdo real (*sniffing*).
- **Evidência:** `documents.service.ts:42` (allowlist) e `:124-134` (gravação no Storage); não há inspeção de assinatura de arquivo (magic bytes) nem validação de extensão.
- **Impacto:** Upload de arquivo arbitrário (ex.: HTML/script com MIME declarado como `image/png`) servido pela aplicação; risco de XSS armazenado ou de conteúdo impróprio em documentos.
- **Risco:** Médio — depende da forma de entrega do arquivo ao usuário final.
- **Prioridade:** **P2**
- **Recomendação:** Validar os *magic bytes* do conteúdo real antes do upload, rejeitar divergências de MIME, e servir documentos com `Content-Disposition: attachment` ou URL assinada com política de conteúdo restritiva.
- **Dependências:** decisão sobre servir documentos com `Content-Disposition: attachment` ou via URL assinada com política de conteúdo.
- **Critério de aceite:** arquivo com MIME declarado `image/png` e conteúdo HTML é recusado no upload; documentos são servidos com política de download que impede execução inline.

#### AUD-BE-21 — Parâmetros de rota sem validação Zod
- **Categoria:** Validação de entrada / Robustez
- **Localização:** Rotas do backend (`src/modules/**/routes`) — padrão `:id` sem `z.string().uuid()`
- **Descrição:** Parâmetros como `:id` são usados diretamente nas consultas sem passar por um schema Zod, ao contrário do padrão adotado em corpo e query.
- **Evidência:** Comparação entre as rotas de financeiro (`params` validado com `z.string().uuid()`) e o restante das rotas, que repassam `request.params.id` sem validação.
- **Impacto:** IDs malformados chegam ao repositório; o erro resultante é 500 em vez de 422, e mensagens do banco podem vazar para o cliente.
- **Risco:** Baixo a médio — superfície de erro desnecessária.
- **Prioridade:** **P2**
- **Recomendação:** Padronizar um schema de `params` (`z.object({ id: z.string().uuid() })`) em todas as rotas, com handler global convertendo `ZodError` de params em **422**.
- **Dependências:** inventário das rotas com `:id`.
- **Critério de aceite:** `GET /recurso/id-invalido` responde **422** com envelope padronizado, sem mensagem do banco.

#### AUD-BE-22 — *Suspeita:* relatório de ocupação pode carregar todas as reservas
- **Categoria:** Performance / Escalabilidade
- **Localização:** `locamed-backend/src/modules/reports/` (relatório de ocupação)
- **Descrição:** **Suspeita (não confirmada)**: o relatório de ocupação aparenta não aplicar paginação ao ler as reservas do período, carregando o conjunto inteiro em memória.
- **Evidência:** Indício — ausência de `take`/`skip` no serviço de relatório de ocupação, ao contrário do padrão dos repositórios paginados; **não** foi executado benchmark nem medição de payload com volume real de dados.
- **Impacto:** Se confirmado: relatório lento ou com risco de *timeout*/memória em empresas com histórico grande de reservas.
- **Risco:** Baixo a médio — degrada conforme o tempo de uso.
- **Prioridade:** **P2**
- **Recomendação:** **Validar** com medição (volume sintético em ambiente isolado); se confirmado, agregar no banco (SQL) em vez de materializar em memória e aplicar paginação/limite.
- **Dependências:** ambiente de teste com volume de dados.
- **Critério de aceite:** medição registra tempo e memória do relatório para 50.000 reservas; ou o relatório passa a agregar no banco, ou a auditoria registra que o volume real é aceitável.

#### AUD-FIN-03 — `refunded` é estado local, sem reembolso no Asaas
- **Categoria:** Financeiro / Integração externa
- **Localização:** `locamed-backend/src/modules/financial/services/financial.service.ts` (transição `paid → refunded`)
- **Descrição:** A transição para `refunded` altera apenas o status e o registro de auditoria; **nenhuma** chamada de reembolso é feita na API do Asaas.
- **Evidência:** `financial.service.ts` — o mapa de transições permite `paid → refunded` e o serviço grava o status; não há método de *refund* no cliente Asaas (`asaas.charge.service.ts` cobre apenas `ensureCustomer`, `initiatePayment` e link de pagamento).
- **Impacto:** O sistema declara o lançamento como reembolsado enquanto **o dinheiro permanece com o provedor**; o paciente pode ter sido devolvido de forma divergente ou não devolvido.
- **Risco:** Médio — divergência financeira real entre base e provedor.
- **Prioridade:** **P2**
- **Recomendação:** Implementar a chamada de reembolso no Asaas (idempotente, com o `payment.id` da transação), só marcar `refunded` **após** o provedor confirmar, e registrar o `refund_id` devolvido.
- **Dependências:** credenciais reais do Asaas (Etapa 7) e confirmação do formato de payload do provedor.
- **Critério de aceite:** em ambiente de sandbox, o reembolso é executado uma única vez e o status local só assume `refunded` após a confirmação do provedor.

#### AUD-FIN-04 — Webhook ignora `PAYMENT_OVERDUE`, `PAYMENT_REFUNDED` e `PAYMENT_DELETED`
- **Categoria:** Integração externa / Reconciliação
- **Localização:** `locamed-backend/src/modules/financial/asaas/services/asaas.webhook.service.ts`
- **Descrição:** O tratamento do webhook só reconcilia `PAYMENT_RECEIVED`; os demais eventos são registrados como processados/ignorados, sem atualizar o lançamento.
- **Evidência:** `asaas.webhook.service.ts` — a rotina de confirmação é acionada apenas para o evento de pagamento recebido; o registro do `WebhookEvent` é criado com sucesso mesmo quando o evento é ignorado.
- **Impacto:** Cobrança **vencida** continua como `pending`/`processing` no sistema; o paciente não é notificado; o operador não recebe sinal de inadimplência.
- **Risco:** Médio — perda de receita e ausência de cobrança de inadimplentes.
- **Prioridade:** **P2**
- **Recomendação:** Implementar a reconciliação de `PAYMENT_OVERDUE` (→ `failed` ou estado de inadimplência, conforme a regra de negócio), `PAYMENT_REFUNDED` (→ `refunded`, alinhado a AUD-FIN-03) e `PAYMENT_DELETED` (→ `cancelled`), mantendo a idempotência por `WebhookEvent(provider, event_id)`.
- **Dependências:** decisão de negócio sobre o tratamento de inadimplência; formato real dos payloads do Asaas.
- **Critério de aceite:** cada um dos três eventos produz atualização de status determinística e reentrega do mesmo evento **não** duplica a alteração.

#### AUD-FIN-05 — `ensureCustomer` busca cliente do Asaas por CPF/CNPJ sem escopo de empresa
- **Categoria:** Multi-tenancy / Privacidade
- **Localização:** `locamed-backend/src/modules/financial/asaas/services/asaas.charge.service.ts` (método `ensureCustomer`)
- **Descrição:** A busca pelo documento no provedor é feita por CPF/CNPJ **sem** uma chave que isole a empresa, embora a base do LocaMed seja multiempresa.
- **Evidência:** `asaas.charge.service.ts` — `ensureCustomer` consulta o provedor pelo documento antes de criar o cliente; não há `company_id` na consulta nem no identificador local do cliente do provedor.
- **Impacto:** Clientes homônimos de **empresas diferentes** podem ser reutilizados indevidamente no provedor; dados de uma empresa (endereço, telefone) aparecem na cobrança de outra.
- **Risco:** Médio — vazamento de dados entre tenants e erro de faturamento.
- **Prioridade:** **P2**
- **Recomendação:** Correlacionar o cliente do Asaas com uma referência **do tenant** (por exemplo, `company_id` em `externalId`/`metadata` do provedor) e validar a correspondência antes de reutilizar.
- **Dependências:** formato de metadata disponível na API v3 do Asaas.
- **Critério de aceite:** duas empresas com clientes de mesmo CPF não compartilham o mesmo `customer_id` do provedor.

#### AUD-FIN-06 — Banco não impede duas cobranças ativas por reserva
- **Categoria:** Integridade de dados / Financeiro
- **Localização:** `locamed-backend/prisma/schema.prisma` (modelo `FinancialTransaction`)
- **Descrição:** Não existe constraint de banco que impeça múltiplas transações de tipo `charge` em estados ativos (`pending`/`processing`/`paid`) para a mesma reserva; a proteção é apenas da aplicação.
- **Evidência:** `schema.prisma` — modelo `FinancialTransaction` sem índice único composto por `reservation_id` + tipo; a verificação `findActiveCharge` existe no repositório, mas em check-then-act.
- **Impacto:** Corridas ou rotas alternativas podem criar cobranças duplicadas na base (reforça AUD-FIN-01).
- **Risco:** Médio — defesa de profundidade ausente para um fluxo financeiro.
- **Prioridade:** **P2**
- **Recomendação:** Adicionar **índice único parcial** por `reservation_id` para cobranças ativas (`WHERE type = 'charge' AND status IN ('pending','processing','paid')`), com tratamento de `P2002` → **409**.
- **Dependências:** migration na Etapa 5.
- **Critério de aceite:** o banco rejeita a segunda cobrança ativa da mesma reserva; a API responde **409**.

#### AUD-SEC-02 — Isolamento multiempresa existe apenas na aplicação (sem RLS)
- **Categoria:** Segurança / Multi-tenancy
- **Localização:** `locamed-backend/prisma/` (schema e migrations); `locamed-backend/src/shared/utils/filters.ts` (`buildScopedWhere`)
- **Descrição:** O isolamento por `company_id` é aplicado **em toda** a camada de repositório, mas o PostgreSQL **não** possui `ROW LEVEL SECURITY` nem `CREATE POLICY`.
- **Evidência:** `grep` por `ROW LEVEL SECURITY`/`CREATE POLICY` em `prisma/` → **zero** ocorrências; `buildScopedWhere` aplica o tenant programaticamente após os filtros do cliente.
- **Impacto:** Uma consulta fora do repositório (script, console, relatório futuro, bug) pode ler dados de **todas** as empresas; não há barreira de defense-in-depth no banco.
- **Risco:** Médio — hoje não há evidência de vazamento; o risco é de regressão futura.
- **Prioridade:** **P2**
- **Recomendação:** Avaliar a adoção de RLS com `app.current_company_id` (via `SET LOCAL` na transação), aplicado **progressivamente** após a Etapa 5, mantendo o filtro da aplicação.
- **Dependências:** decisão arquitetural; conexão de aplicação com privilégio de `BYPASSRLS` deve ser evitada.
- **Critério de aceite:** com RLS ativo, uma consulta sem `SET LOCAL` de tenant retorna **zero** linhas de outras empresas.

#### AUD-SEC-03 — Rate limit configurado por IP, não por usuário ou empresa
- **Categoria:** Segurança / Disponibilidade
- **Localização:** `locamed-backend/src/app.ts` (registro de `@fastify/rate-limit`)
- **Descrição:** O limitador de requisições usa o endereço IP como chave, sem considerar usuário autenticado ou empresa.
- **Evidência:** `app.ts` — registro de `@fastify/rate-limit` com a configuração padrão (chave por IP).
- **Impacto:** Usuários atrás de **NAT/proxy corporativo** compartilham o mesmo limite (falso positivo, indisponibilidade); um atacante distribuído por IP tem orçamento ilimitado por conta.
- **Risco:** Médio — degradação de disponibilidade e de proteção.
- **Prioridade:** **P2**
- **Recomendação:** Usar chave composta (por exemplo, `companyId + userId` quando autenticado, IP quando anônimo) e definir limites distintos para rotas sensíveis (login, emissão de cobrança).
- **Dependências:** política de limites por rota.
- **Critério de aceite:** requisições autenticadas de usuários distintos do mesmo IP **não** se anulam; rota de login permanece com limite por IP.

#### AUD-SEC-04 — Não há fluxo de recuperação de senha
- **Categoria:** Segurança / UX / Conta
- **Localização:** Frontend (`locamed-front-end/src/modules/auth/`) e backend (rotas de autenticação)
- **Descrição:** Não existe tela nem endpoint de "esqueci minha senha" / redefinição de senha; o usuário sem acesso fica sem caminho de recuperação dentro do produto.
- **Evidência:** Inventário das páginas de autenticação do frontend e das rotas do backend — **nenhuma** rota de recuperação/reset de senha foi encontrada.
- **Impacto:** Suporte manual por canal externo para todo usuário que esquecer a senha; sinal de produto inacabado.
- **Risco:** Médio — não é vulnerabilidade, é lacuna funcional e de segurança percebida.
- **Prioridade:** **P2**
- **Recomendação:** Implementar "esqueci minha senha" via Supabase Auth (`resetPasswordForEmail`) e uma tela de redefinição que consume o link de recuperação, com política de senha e registro de auditoria.
- **Dependências:** decisão de produto (fluxo próprio vs. e-mail do Supabase).
- **Critério de aceite:** o usuário solicita a recuperação, recebe o e-mail e redefine a senha; a nova senha funciona na próxima entrada.

#### AUD-INT-02 — `GET /deliveries` devolve array sem `meta` e ignora o filtro `type`
- **Categoria:** Integração / Contrato de API
- **Localização:** `locamed-backend/src/modules/deliveries/deliveries.repository.ts:28-53`; `locamed-front-end/src/modules/deliveries/api/deliveries.ts`
- **Descrição:** O repositório lista entregas sem paginação, ordenação ou aplicação do filtro de tipo; o frontend espera o envelope paginado (`{ success, data[], meta }`).
- **Evidência:** `deliveries.repository.ts:28-53` — `findAll(companyId)` sem `skip`/`take`/`orderBy`; o cliente do frontend tipa a resposta como `PaginatedResponse`.
- **Impacto:** Frontend lê `meta` indefinido (paginação/contagem quebradas) e o filtro por tipo **não funciona**; com muitas entregas, o payload cresce sem limite.
- **Risco:** Médio — funcionalidade de filtro enganosa e degradação de performance.
- **Prioridade:** **P2**
- **Recomendação:** Paginar e ordenar o endpoint (`page`/`limit`, `orderBy`), aplicar o filtro `type` de forma consistente com o schema e devolver o envelope paginado padrão.
- **Dependências:** alinhar o contrato com AUD-INT-01/03.
- **Critério de aceite:** `GET /deliveries?type=coleta` devolve somente entregas de coleta, com `meta.total` correto.

#### AUD-INT-03 — Convenção de nomenclatura divergente entre frontend e backend
- **Categoria:** Integração / Arquitetura de contrato
- **Localização:** Múltiplos módulos (`locamed-front-end/src/modules/**/api/` vs. `locamed-backend/src/modules/**/`)
- **Descrição:** O backend opera majoritariamente em **snake_case** (inclusive nos corpos de requisição, via `@map`) e o frontend envia **camelCase**. A maioria dos módulos foi ajustada com adapters/mapeamentos manuais, mas o padrão não é uniforme.
- **Evidência:** Comparação item a item dos contratos (financeiro, parceiros, comissões, contratos, disponibilidade, clientes, poltronas, usuários, empresa, dashboard, documentos, cadastro — **alinhados**) versus entregas (**não alinhado**, AUD-INT-01) e relatórios/listagens (**parcial**, AUD-INT-02).
- **Impacto:** Cada módulo novo reintroduz o risco de contrato quebrado; manutenção exige mapeamento manual repetido.
- **Risco:** Médio — origem estrutural do AUD-INT-01.
- **Prioridade:** **P2**
- **Recomendação:** Definir **uma** convenção oficial (recomendação: **snake_case no wire**, coerente com o Prisma/`@map` e com os envelopes atuais) e aplicar a conversão em um **único** adapter do cliente HTTP, com teste de contrato por módulo.
- **Dependências:** decisão de arquitetura de API (breaking change × compatibilidade).
- **Critério de aceite:** teste de contrato garante que o payload gerado pelo cliente é aceito pelo schema do backend em **todos** os módulos.

#### AUD-OPS-01 — Script `db:reset` destrutivo disponível no `package.json`
- **Categoria:** Operação / Segurança de dados
- **Localização:** `locamed-backend/package.json:25`
- **Descrição:** `"db:reset": "prisma migrate reset --force"` está disponível como script npm, e a flag `--force` **descarta dados** sem confirmação.
- **Evidência:** `package.json:25` — leitura direta do arquivo.
- **Impacto:** Execução acidental (por agente, IDE ou pessoa) **apaga todos os dados** do banco apontado pela `DATABASE_URL`.
- **Risco:** Médio — alto na probabilidade de erro, baixo na de intenção.
- **Prioridade:** **P2**
- **Recomendação:** Remover o script do `package.json` ou substituí-lo por uma variante que exija ambiente explicitamente descartável (por exemplo, `db:reset:sandbox`, com `DATABASE_URL` de desenvolvimento verificada).
- **Dependências:** nenhuma.
- **Critério de aceite:** `npm run db:reset` não existe no repositório, ou falha sem que o banco de produção seja alcançável.

#### AUD-OPS-02 — URL padrão do Asaas aponta para produção enquanto o `.env.example` usa sandbox
- **Categoria:** Operação / Configuração
- **Localização:** `locamed-backend/src/config/env.ts:73-76`; `locamed-backend/.env.example`
- **Descrição:** O default de `ASAAS_API_URL` é `https://www.asaas.com/api/v3` (**produção**), enquanto o `.env.example` orienta `https://sandbox.asaas.com/api/v3`.
- **Evidência:** `env.ts:73-76` — valor default; `.env.example` — valor de sandbox.
- **Impacto:** Um ambiente novo sem a variável definida **cobra em produção** — exatamente o que a Etapa 4 proíbe e o que o proprietário pretende evitar até o fim do desenvolvimento.
- **Risco:** Médio — risco financeiro e de violação de processo.
- **Prioridade:** **P2**
- **Recomendação:** Trocar o default para **sandbox** e exigir `ASAAS_API_URL` explícita (com validação de ambiente permitidos) no start da aplicação.
- **Dependências:** nenhuma.
- **Critério de aceite:** sem `ASAAS_API_URL` definida, a aplicação falha na inicialização ou aponta para sandbox; teste automatizado garante que produção exige configuração explícita.

#### AUD-OPS-03 — Não há CI automatizado
- **Categoria:** Operação / Qualidade
- **Localização:** `locamed-backend/.github/` (inexistente); `locamed-front-end/.github/` (inexistente)
- **Descrição:** Nenhum repositório possui workflow de integração contínua; os gates (testes, typecheck, lint, build) dependem de execução manual.
- **Evidência:** `Glob` por `.github/workflows/**` em ambos os repositórios → **zero** arquivos.
- **Impacto:** Regressões chegam à `main` sem verificação automática; o "estado real dos gates" só existe em execuções manuais.
- **Risco:** Médio — processo, não falha imediata.
- **Prioridade:** **P2**
- **Recomendação:** Criar workflow de CI (testes, typecheck, lint, build e `prisma validate`), com execução em todo PR e na `main`.
- **Dependências:** definição do runner e do banco de teste (PostgreSQL em serviço).
- **Critério de aceite:** um PR com teste quebrado é bloqueado pelo CI com saída identificável.

#### AUD-OPS-04 — Ausência de ambiente de staging, backup, DR e observabilidade documentada
- **Categoria:** Operação / Continuidade de negócio
- **Localização:** `locamed-backend/` (ausência de `docs/operations/`, `docs/runbooks/`); `docker-compose*`
- **Descrição:** Não há documentação de **staging**, rotina de **backup** e restauração, plano de **recuperação de desastre**, nem especificação de observabilidade (métricas, alarmes, retenção de logs, Sentry/APM).
- **Evidência:** Inventário do repositório — nenhum runbook, script de backup ou configuração de observabilidade; o `Dockerfile` possui health check, o que é o único indício de prontidão operacional.
- **Impacto:** Incidente em produção não tem procedimento definido; perda de dados sem plano de recuperação; falhas de integrações detectadas apenas pelo usuário.
- **Risco:** Médio — grave no primeiro incidente real.
- **Prioridade:** **P2**
- **Recomendação:** Documentar runbooks (deploy, rollback, backup/restauração, resposta a incidente), configurar backup automático do PostgreSQL com **teste de restauração**, e definir o mínimo de observabilidade (health check, logs estruturados já existentes via pino, alarmes de erro e de webhook).
- **Dependências:** definição da infraestrutura de destino (provedor de hospedagem).
- **Critério de aceite:** existe runbook de backup com **restauração testada** e runbook de rollback; o alvo de observabilidade está ativo em staging.

### 14.4 P3 — baixo (melhorias e riscos residuais)

#### AUD-FE-05 — Assinatura de contrato usa `prompt()` nativo do navegador
- **Categoria:** UX / Acessibilidade
- **Localização:** `locamed-front-end/src/modules/contracts/pages/ContractsPage.tsx:221`
- **Descrição:** A captura das notas da assinatura é feita com `prompt('Notas da assinatura:')`, dialog nativo sem estilo, sem validação e fora do design system.
- **Evidência:** `ContractsPage.tsx:221` — chamada direta a `prompt`.
- **Impacto:** Interrompe o fluxo visual, não é acessível por teclado/screen reader e não valida entrada.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Usar o componente de diálogo do design system, com campo controlado, validação e foco gerenciado.
- **Dependências:** nenhuma.
- **Critério de aceite:** a assinatura é concluída em modal do design system, com validação de campo obrigatório.

#### AUD-FE-06 — Exclusões são executadas sem confirmação
- **Categoria:** UX / Integridade
- **Localização:** Páginas de listagem do frontend (clientes, reservas, poltronas, parceiros, contratos)
- **Descrição:** Ações de exclusão disparam a requisição sem diálogo de confirmação.
- **Evidência:** Inventário das ações de remover no frontend — ausência de diálogo de confirmação antes do `delete`/`mutate`.
- **Impacto:** Exclusão acidental de registro; dependência de desfazer inexistente (soft delete no backend; recuperação apenas por intervenção no banco).
- **Risco:** Baixo a médio — o dado é recuperável apenas por intervention no banco.
- **Prioridade:** **P3**
- **Recomendação:** Diálogo de confirmação com identificação do registro e indicação de soft delete.
- **Dependências:** nenhuma.
- **Critério de aceite:** toda ação de exclusão apresenta confirmação antes da requisição.

#### AUD-FE-07 — Erro 401 recarrega a página inteira
- **Categoria:** UX / Resiliência
- **Localização:** `locamed-front-end/src/shared/api/client.ts:16-50`
- **Descrição:** No interceptor de resposta, um **401** dispara `signOut()` e `window.location` para `/login`, recarregando a aplicação.
- **Evidência:** `client.ts:16-50` — tratamento de 401 com redirecionamento forçado.
- **Impacto:** Perda de estado local (formulários, filtros, scroll) e experiência de erro abrupta.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Substituir por redirecionamento via router (`navigate`) ou por um estado de "sessão expirada" com modal, preservando o estado da interface.
- **Dependências:** nenhuma.
- **Critério de aceite:** expiração de sessão redireciona sem recarregar a página e exibe mensagem clara.

#### AUD-FE-08 — Falha transitória de rede provoca logout
- **Categoria:** UX / Resiliência
- **Localização:** `locamed-front-end/src/shared/api/client.ts:16-50`
- **Descrição:** O mesmo interceptor que trata 401 também reage a falhas genéricas de rede/servidor, encerrando a sessão.
- **Evidência:** `client.ts` — tratamento de erro na mesma cadeia do interceptor.
- **Impacto:** Uma indisponibilidade momentânea do backend **desloga** o operador, com perda de trabalho em andamento.
- **Risco:** Baixo a médio — interrupção de operação em uso real.
- **Prioridade:** **P3**
- **Recomendação:** Distinguir `401` (sessão) de `5xx`/timeout (indisponibilidade): no segundo caso, exibir aviso e oferecer retry, preservando a sessão.
- **Dependências:** nenhuma.
- **Critério de aceite:** simulando erro **500**, a sessão é preservada e o usuário recebe aviso de indisponibilidade temporária.

#### AUD-FE-09 — `staleTime` global de 5 minutos em todas as queries
- **Categoria:** UX / Dados
- **Localização:** `locamed-front-end/src/app/providers/QueryProvider.tsx:8`
- **Descrição:** O `QueryClient` global define `staleTime: 5 * 60 * 1_000` para **todas** as queries.
- **Evidência:** `QueryProvider.tsx:8` — valor global.
- **Impacto:** Dados operacionais (agenda, disponibilidade, financeiro) podem ficar até 5 minutos desatualizados sem aviso, causando decisão sobre poltrona já ocupada.
- **Risco:** Baixo a médio.
- **Prioridade:** **P3**
- **Recomendação:** Reduzir o `staleTime` global (ou removê-lo) e definir valores por domínio: fluxo (poltronas, reservas) próximo de zero; cadastros, mais longo.
- **Dependências:** nenhuma.
- **Critério de aceite:** o módulo de reservas reflete alteração de outra aba em menos de 30 segundos.

#### AUD-FE-10 — Campos de filtro não aplicam *debounce*
- **Categoria:** UX / Performance
- **Localização:** Páginas de listagem com campo de busca (clientes, reservas, entregas, documentos)
- **Descrição:** A digitação no campo de busca dispara requisição a cada tecla.
- **Evidência:** Inventário das páginas com filtro de texto — `onChange` ligado diretamente à mutação da query.
- **Impacto:** Volume desnecessário de requisições e sensação de lentidão em listas grandes.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Aplicar *debounce* de 300 ms e desabilitar a query enquanto o termo estiver instável.
- **Dependências:** nenhuma.
- **Critério de aceite:** digitar "Maria" dispara **uma** requisição ao final.

#### AUD-FE-11 — Diálogos (modais) não atendem requisitos de acessibilidade
- **Categoria:** Acessibilidade
- **Localização:** Componente de diálogo compartilhado do frontend (`src/shared/components/`)
- **Descrição:** O modal não implementa o conjunto recomendado: `role="dialog"`, `aria-modal`, foco preso dentro do diálogo, retorno do foco ao fechar e fechamento por `Escape`.
- **Evidência:** Leitura do componente de diálogo — ausência dos atributos e comportamentos acima.
- **Impacto:** Navegação por teclado e leitor de tela podem ficar fora do modal; usuários de tecnologia assistida perdem o contexto.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Implementar focus trap, `aria-modal`, rótulo acessível e fechamento por `Escape`; considerar biblioteca testada.
- **Dependências:** nenhuma.
- **Critério de aceite:** o foco fica preso no diálogo enquanto aberto e retorna ao elemento de origem ao fechar.

#### AUD-FE-12 — `FieldGroup` não associa rótulo ao campo
- **Categoria:** Acessibilidade
- **Localização:** `locamed-front-end/src/modules/clients/pages/ClientsPage.tsx` (componente `FieldGroup`) e demais formulários que o utilizam
- **Descrição:** O rótulo é exibido como texto sem `htmlFor`/id correspondente, e o input não recebe `aria-label`/`aria-labelledby`.
- **Evidência:** Inspeção do `FieldGroup` — o rótulo é renderizado sem vínculo programático com o controle (apenas a página de disponibilidade e a de login usam `htmlFor`).
- **Impacto:** Leitores de tela anunciam o campo sem nome; erro de preenchimento frequente (inclusive o erro do campo "RG" em AUD-FE-01, que o usuário não consegue correlacionar com o rótulo).
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Gerar `id` estável no `FieldGroup` e ligar rótulo e controle por `htmlFor`/`id`, preservando `aria-describedby` para mensagens de erro.
- **Dependências:** nenhuma.
- **Critério de aceite:** cada campo de formulário tem rótulo associado, anunciado corretamente pelo leitor de tela.

#### AUD-FE-13 — Não há `ErrorBoundary` na aplicação
- **Categoria:** Resiliência / UX
- **Localização:** `locamed-front-end/src/main.tsx` (raiz da aplicação) e `src/app/`
- **Descrição:** Não existe tratamento de erro em nível de aplicação para exceções de renderização do React.
- **Evidência:** Inventário de componentes de erro — nenhum `ErrorBoundary`/`componentDidCatch` presente.
- **Impacto:** Uma exceção em renderização apresenta **tela branca** e exige recarga manual, com perda de contexto.
- **Risco:** Baixo a médio.
- **Prioridade:** **P3**
- **Recomendação:** Adicionar `ErrorBoundary` na raiz com tela de erro amigável, identificação do erro (sem vazar dados sensíveis) e botão de recarga.
- **Dependências:** nenhuma.
- **Critério de aceite:** um componente que lança em renderização exibe a tela de erro em vez de tela branca.

#### AUD-FE-14 — Chunk principal de 813,58 kB sem divisão de *vendor*
- **Categoria:** Performance
- **Localização:** `locamed-front-end/vite.config.ts` (configuração de `build.rollupOptions.output`)
- **Descrição:** O bundle gerado concentra **813,58 kB** (241,72 kB gzip) em `index-*.js`, acima do aviso padrão de 500 kB do Vite; o código já usa `lazy()` por página, mas **não há** `manualChunks` separando bibliotecas de terceiros.
- **Evidência:** Saída de `npm run build` — `index-CkJhmm0V.js 813,58 kB` com aviso de chunk maior que 500 kB; já existem 14 páginas com `lazy()`.
- **Impacto:** Download inicial maior em conexões móveis; pior *Time to Interactive*.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Configurar `manualChunks` separando `react`/`react-dom`, `react-router`, `@tanstack/react-query`, `axios`, `@supabase/supabase-js` e `lucide-react`.
- **Dependências:** nenhuma.
- **Critério de aceite:** nenhum chunk único ultrapassa 500 kB no build de produção.

#### AUD-BE-14 — `npm run lint` não cobre `tests/` (70 erros e 4 avisos)
- **Categoria:** Qualidade / Processo
- **Localização:** `locamed-backend/package.json:16` (`"lint": "eslint src --ext .ts"`)
- **Descrição:** O script de lint cobre apenas `src`. Executado sobre `tests/`, o ESLint reporta **74 problemas (70 erros, 4 avisos)**.
- **Evidência:** Execução direta `node node_modules/eslint/bin/eslint.js src --ext .ts` → exit **0**; `... eslint tests --ext .ts` → **74 problems (70 errors, 4 warnings)**, exit **1**. O proxy RTK havia reescrito a execução e gerado leitura equivocada; a verificação direta do script real corrigiu a interpretação.
- **Impacto:** Dívida de lint na suíte de testes permanece **invisível** nos gates oficiais; regressões de estilo em testes não são detectadas.
- **Risco:** Baixo — não afeta produção; o lint de `src` está verde.
- **Prioridade:** **P3**
- **Recomendação:** Estender o script para `eslint src tests --ext .ts` e sanear os 74 problemas (ou declarar exceções justificadas por arquivo, sem desativar regras globalmente).
- **Dependências:** nenhuma.
- **Critério de aceite:** `npm run lint` cobre `tests/` e termina com exit **0**.

#### AUD-SEC-05 — Sessão do Supabase em `localStorage` e ausência de CSP
- **Categoria:** Segurança
- **Localização:** `locamed-front-end/src/lib/supabase.ts` (criação do cliente) e `locamed-front-end/index.html` / servidor de estáticos
- **Descrição:** A sessão do Supabase é persistida em `localStorage` (padrão do `createClient`) e a aplicação **não** define `Content-Security-Policy`.
- **Evidência:** Leitura da inicialização do cliente Supabase — `persistSession` habilitado com o armazenamento padrão; inspeção do `index.html` e da configuração de build — sem CSP.
- **Impacto:** XSS pode ler o token de sessão; sem CSP, um payload injetado tem mais liberdade para carregar recursos externos.
- **Risco:** Baixo a médio — não há evidência de XSS no produto, mas a superfície existe.
- **Prioridade:** **P3**
- **Recomendação:** Avaliar `persistSession` com armazenamento em memória + refresh token via `httpOnly` (backend), e publicar uma CSP restritiva (`default-src 'self'`, `frame-ancestors 'none'`) no servidor que serve a aplicação.
- **Dependências:** decisão de hospedagem (para aplicar a CSP no servidor); avaliar impacto no refresh de sessão.
- **Critério de aceite:** a aplicação responde com CSP restritiva em produção e a sessão não é legível por JavaScript de terceiro na origem da aplicação.

#### AUD-FE-15 — Tabelas sem `caption` e sem `scope` nos cabeçalhos
- **Categoria:** Acessibilidade
- **Localização:** Componente de tabela compartilhado e páginas de listagem do frontend
- **Descrição:** As tabelas não declaram `caption` descritivo nem `scope="col"`/`scope="row"` nos cabeçalhos.
- **Evidência:** Inspeção do componente de tabela — cabeçalhos renderizados sem `scope` e sem título associado.
- **Impacto:** Usuários de leitor de tela não obtêm o contexto da tabela nem a relação entre cabeçalho e célula.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Adicionar `caption` (texto curto e contextual) e `scope` nos `th`.
- **Dependências:** nenhuma.
- **Critério de aceite:** todas as tabelas de dados têm `caption` e cabeçalhos com `scope`.

#### AUD-FE-16 — Identificadores primários exibidos como UUID crus
- **Categoria:** UX
- **Localização:** Páginas de listagem do frontend (reservas, entregas, contratos, comissões, transações)
- **Descrição:** As colunas de identificação exibem o UUID completo do registro.
- **Evidência:** Inventário das colunas de ID nas listagens — renderização direta do identificador.
- **Impacto:** Ruído visual, dificulta a leitura e impossibilita memorizar ou comunicar por telefone; sem abreviação útil.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Exibir um código curto (por exemplo, os últimos 8 caracteres ou um código sequencial por empresa), mantendo o UUID completo copiável em tooltip/detalhe.
- **Dependências:** decisão de produto (código curto próprio × prefixo do UUID).
- **Critério de aceite:** as listagens exibem identificador curto legível e o completo permanece disponível no detalhe.

#### AUD-FE-17 — Mensagens de erro exibidas em formato técnico
- **Categoria:** UX
- **Localização:** Tratamento de erro global do frontend (`src/shared/api/client.ts`) e hooks de mutation
- **Descrição:** Erros de API são exibidos ao usuário com o corpo bruto da resposta (`error`, `message` do backend ou texto de exceção), sem tradução para linguagem de negócio.
- **Evidência:** Leitura do interceptor e dos hooks de mutation — o `message` do `sonner`/toast recebe o texto recebido da API sem curadoria.
- **Impacto:** O usuário final vê jargão técnico e não entende a causa nem a ação necessária.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Mapear erros conhecidos (422 de validação, 409 de conflito, 403, 404) para mensagens acionáveis, mantendo o detalhe técnico apenas no log.
- **Dependências:** alinhamento com o envelope de erro padrão do backend.
- **Critério de aceite:** um 409 de conflito exibe mensagem em português que indica a ação corretiva.

#### AUD-FE-18 — `VITE_API_URL` sem valor padrão
- **Categoria:** Operação / Configuração
- **Localização:** `locamed-front-end/src/shared/api/client.ts:16-50`; `locamed-front-end/.env.example`
- **Descrição:** O cliente HTTP usa `import.meta.env.VITE_API_URL` **sem fallback**; se a variável não estiver definida, a URL base fica indefinida e as requisições falham em tempo de execução.
- **Evidência:** `client.ts:16-50` — leitura de `VITE_API_URL` sem valor padrão; o `.env.example` do frontend prevê a variável.
- **Impacto:** Build de produção sem configuração correta falha **em runtime**, com erro pouco descritivo; não é detectada na etapa de build.
- **Risco:** Baixo a médio — falha total da aplicação em deploy mal configurado.
- **Prioridade:** **P3**
- **Recomendação:** Aplicar fallback para a URL relativa (`/api`) com proxy, ou falhar **no build** quando a variável estiver ausente em produção (plugin do Vite), tornando o erro explícito.
- **Dependências:** decisão de topologia (proxy no servidor × URL absoluta por ambiente).
- **Critério de aceite:** `npm run build` de produção falha com mensagem clara se `VITE_API_URL` estiver ausente, ou a aplicação usa proxy relativo por padrão.

#### AUD-FE-19 — Marca e título divergentes entre a aplicação e o documento HTML
- **Categoria:** UX / Marca
- **Localização:** `locamed-front-end/index.html` (`<title>`, favicon) e o layout da aplicação (`src/app/`)
- **Descrição:** O título do documento e a identidade exibida na interface não coincidem ("Poltronas Med" × "LocaMed"), e não há favicon consistente com a marca.
- **Evidência:** Comparação entre `index.html` e o cabeçalho/sidebar da aplicação.
- **Impacto:** Confusão de identidade, aba do navegador e link salvo com nome divergente do produto falado com o cliente.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Definir a marca oficial e aplicar título, favicon e textos de forma consistente.
- **Dependências:** decisão do proprietário sobre o nome comercial.
- **Critério de aceite:** título do documento, favicon e cabeçalho da aplicação usam a mesma marca.

#### AUD-FE-20 — Após excluir, a listagem fica vazia sem retorno
- **Categoria:** UX
- **Localização:** Páginas de listagem com ação de exclusão (clientes, reservas, entregas, documentos)
- **Descrição:** Ao excluir o **último** item de uma página, a listagem permanece em estado vazio sem mecanismo para voltar ao conjunto de dados anterior (a paginação não é ajustada).
- **Evidência:** Inventário das mutações de exclusão — não há realinhamento de `page`/cache após o `invalidate` da query.
- **Impacto:** O usuário precisa recarregar ou navegar manualmente para voltar a ver os registros.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Após a exclusão, ajustar a página atual (ou navegar para a página anterior quando a atual ficar vazia) e invalidar a query.
- **Dependências:** nenhuma.
- **Critério de aceite:** excluindo o único item de uma página, o usuário retorna automaticamente à listagem com conteúdo.

#### AUD-FE-21 — CPF sem validação de dígitos verificadores
- **Categoria:** Funcionalidade / Qualidade de dado
- **Localização:** `locamed-front-end/src/shared/utils/` (máscara/validação de CPF) e `locamed-backend/src/modules/clients/clients.schema.ts`
- **Descrição:** O CPF é apenas formatado/mascarado; **não** há validação dos dígitos verificadores, no frontend nem no backend.
- **Evidência:** Leitura do utilitário de máscara e do schema de cliente — o schema aceita o padrão de 11 dígitos, sem cálculo dos dígitos verificadores.
- **Impacto:** CPF inválido é aceito e armazenado, propagando erro para a emissão de cobrança no Asaas (que valida documento).
- **Risco:** Baixo a médio — falha tardia, no momento da cobrança.
- **Prioridade:** **P3**
- **Recomendação:** Validar os dígitos verificadores no backend (fonte de verdade) e sinalizar no frontend antes do envio.
- **Dependências:** nenhuma.
- **Critério de aceite:** CPF com dígitos verificadores inválidos é recusado com **422** e mensagem específica.

#### AUD-FE-22 — Download de documentos com nome de arquivo genérico
- **Categoria:** UX
- **Localização:** Módulo de documentos do frontend (ação de download)
- **Descrição:** O arquivo baixado recebe nome genérico, sem identificação do documento, cliente ou data.
- **Evidência:** Leitura da ação de download do frontend — nome de arquivo não derivado dos metadados do documento.
- **Impacto:** Documentos salvos no computador do usuário ficam com nomes pouco identificáveis, dificultando organização e conferência.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Derivar o nome do arquivo dos metadados (tipo + cliente + data + id curto), com sanitização.
- **Dependências:** nenhuma.
- **Critério de aceite:** o arquivo baixado tem nome descritivo e identificável.

#### AUD-FE-23 — Subtítulo "Carregando..." permanece permanentemente
- **Categoria:** UX
- **Localização:** Páginas de listagem do frontend com cabeçalho e indicador de carregamento
- **Descrição:** Enquanto os dados carregam, o subtítulo da página exibe literalmente "Carregando..." e **não é removido** após a carga.
- **Evidência:** Inventário das páginas com cabeçalho dinâmico — o texto é definido como valor inicial e não é substituído ao final do carregamento.
- **Impacto:** O produto parece permanentemente em carregamento; reforça a impressão de produto inacabado.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Exibir o subtítulo real (contagem ou descrição) ao concluir a carga e usar *skeleton* durante o carregamento.
- **Dependências:** nenhuma.
- **Critério de aceite:** após o carregamento, o cabeçalho exibe o subtítulo definitivo em todas as listagens.

#### AUD-FE-24 — Estados vazios sem orientação de próximo passo
- **Categoria:** UX
- **Localização:** Componente de estado vazio compartilhado e páginas de listagem
- **Descrição:** Os estados vazios informam apenas que não há registros, sem indicar a ação para sair do vazio (criar o primeiro registro, ajustar filtros).
- **Evidência:** Inventário dos estados vazios — mensagens genéricas sem CTA.
- **Impacto:** Usuário novo não sabe como começar; usuário com filtro restrito pensa que perdeu dados.
- **Risco:** Baixo.
- **Prioridade:** **P3**
- **Recomendação:** Estados vazios contextuais: ação primária quando não há registro; sugestão de limpar filtros quando a consulta está filtrada.
- **Dependências:** nenhuma.
- **Critério de aceite:** cada estado vazio oferece a ação apropriada ao contexto.

#### AUD-BE-16 — *Refutado:* escrita por `id` sem `company_id` não foi encontrada
- **Categoria:** Multi-tenancy
- **Localização:** `locamed-backend/src/` (busca por `update`/`updateMany` sem escopo de empresa)
- **Descrição:** Suspeita inicial de que repositórios escrevem por `id` **sem** `company_id`, o que permitiria cruzar tenants. **Refutada** por verificação direta.
- **Evidência:** Buscas em `src/` por `update({ where: { id } })` e `updateMany({ where: { id } })` → **zero** ocorrências; os repositórios usam `findFirst`/`updateMany` com `company_id` no `where`.
- **Impacto:** Nenhum — não há defeito; o registro fica aqui para documentar a verificação e evitar reclassificação indevida.
- **Risco:** Nenhum.
- **Prioridade:** **P3** (registro de verificação, sem ação)
- **Recomendação:** Nenhuma correção. Manter o padrão atual e preservá-lo com teste de contrato de tenant em cada novo repositório.
- **Dependências:** nenhuma.
- **Critério de aceite:** não aplicável — achado encerrado como refutado.

### 14.5 Resumo por origem e por módulo

| Origem | P0 | P1 | P2 | P3 | Total |
|---|---|---|---|---|---|
| Banco / Infraestrutura | 1 | 0 | 0 | 0 | 1 |
| Backend (funcional, regras, concorrência) | 0 | 4 | 14 | 2 | 20 |
| Segurança | 0 | 1 | 3 | 1 | 5 |
| Financeiro / Asaas | 0 | 2 | 4 | 0 | 6 |
| Integração / contratos | 0 | 1 | 2 | 0 | 3 |
| Frontend / UX | 0 | 4 | 0 | 20 | 24 |
| Operações | 0 | 0 | 4 | 0 | 4 |
| **Total** | **1** | **12** | **27** | **23** | **63** |

**Por situação:** 60 confirmados por evidência, 2 suspeitas que exigem validação (AUD-BE-15, AUD-BE-22), 1 refutado (AUD-BE-16).

**Módulos mais afetados:** Reservas (3 achados), Financeiro/Asaas (6), Entregas (3 achados só no módulo), Parceiros/Comissões (5), Autenticação e autorização (5), Cadastro de clientes (1 + 1 UX).

---

## 15. Riscos de lançamento e gates reais

### 15.1 Matriz de gates

| Gate | Situação em 2026-12-15 | Evidência / bloqueadores |
|---|---|---|
| Schema reproduzível por migrations | **BLOQUEADO** | AUD-DB-01: migration defasada e incompatível com o Prisma Client. |
| Desativação de contas e autorização por papel | **BLOQUEADO** | AUD-SEC-01, AUD-FE-02, AUD-BE-01; leitura de parceiros/comissões também precisa de revisão (AUD-BE-13). |
| Cobrança sem duplicidade e com reconciliação | **BLOQUEADO** | AUD-FIN-01, AUD-FIN-02, AUD-BE-04; AUD-FIN-03/04/06 completam o hardening financeiro. |
| Reserva e disponibilidade de poltronas | **BLOQUEADO** | AUD-BE-03, AUD-FE-03, AUD-FE-04; bloqueios concorrentes em AUD-BE-02. |
| Entrega e coleta de ponta a ponta | **BLOQUEADO** | AUD-INT-01 impede toda criação; AUD-BE-07 perde o motorista; AUD-INT-02 quebra filtro/paginação. |
| Cadastro de cliente | **BLOQUEADO** | AUD-FE-01: RG não é persistido e WhatsApp pode ser sobrescrito. |
| Contratos frontend × backend | **PARCIAL** | A maioria dos módulos está alinhada; entregas não está e a convenção não é uniforme (AUD-INT-01/02/03). |
| Qualidade estática do backend | **APROVADO LOCALMENTE** | 267/267 testes, typecheck, lint de `src` e build com exit 0; lint de `tests/` segue com 70 erros/4 avisos (AUD-BE-14). |
| Qualidade estática do frontend | **APROVADO LOCALMENTE** | Typecheck, lint e build com exit 0; **não existe suíte de testes** e o chunk principal tem 813,58 kB. |
| Integrações externas reais | **NÃO VALIDADO** | Conta Asaas não configurada; nenhum teste real de pagamento, Storage ou Auth de produção foi realizado. |
| Operação de produção | **BLOQUEADO** | Sem CI, staging, backup/restauração testada, DR e observabilidade documentada (AUD-OPS-03/04); default do Asaas precisa de correção (AUD-OPS-02). |

"**Aprovado localmente**" significa apenas que o comando indicado terminou com exit 0 no ambiente desta auditoria. Não significa aprovação em CI, staging ou produção.

### 15.2 Bloqueadores obrigatórios antes do lançamento comercial

O escopo mínimo de desbloqueio é **todo o P0 e todo o P1**, sem exceção:

- **P0 (1):** AUD-DB-01.
- **P1 — backend e segurança (6):** AUD-SEC-01, AUD-BE-01, AUD-BE-03, AUD-BE-04, AUD-BE-07 e AUD-FIN-02.
- **P1 — financeiro externo (1):** AUD-FIN-01.
- **P1 — integração (1):** AUD-INT-01.
- **P1 — frontend (4):** AUD-FE-01, AUD-FE-02, AUD-FE-03 e AUD-FE-04.

Além desses 13 achados, os P2 financeiros, de autorização e de configuração de produção devem ser fechados antes de uma abertura pública: AUD-FIN-03/04/05/06, AUD-BE-13, AUD-SEC-03 e AUD-OPS-02. Eles não foram promovidos a P1 porque não invalidam sozinhos o fluxo principal no código atual, mas **não são riscos recomendados para aceite em produção**.

### 15.3 Riscos residuais que exigem decisão explícita

- **Defesa multiempresa em uma só camada:** os filtros por `company_id` estão presentes e a suspeita de escrita sem tenant foi refutada, mas não há RLS (AUD-SEC-02). Uma regressão futura pode expor outra empresa.
- **Validação externa ainda ausente:** testes com dublês provam o comportamento do código LocaMed, não o comportamento da API real do Asaas.
- **Recuperação e continuidade:** sem restauração de backup testada, não há evidência de recuperação após perda de dados.
- **Cobertura de regressão do frontend:** typecheck/lint/build não detectam regressões de interação, formulário ou contrato.
- **Duas suspeitas abertas:** AUD-BE-15 e AUD-BE-22 precisam ser confirmadas ou descartadas com testes/medição; não devem ser tratadas como defeitos já provados.

### 15.4 O que pode ser validado antes do lançamento

É seguro avançar com **testes locais e em ambiente descartável**, usando dublês do Asaas e dados sintéticos, para fechar os achados da Etapa 5. Um piloto com usuários reais, dados reais ou cobranças reais **não é recomendado** enquanto os gates bloqueados acima permanecerem abertos. Esta auditoria não recomenda deploy nem ativação comercial neste momento.

---

## 16. Melhorias recomendadas não bloqueantes

### 16.1 P3 — podem ser priorizadas após os bloqueadores

| Frente | Achados | Benefício |
|---|---|---|
| Acessibilidade | AUD-FE-11, AUD-FE-12, AUD-FE-15 | Navegação por teclado e leitores de tela; formulários e tabelas compreensíveis. |
| UX e prevenção de erro | AUD-FE-05, AUD-FE-06, AUD-FE-07, AUD-FE-08, AUD-FE-16, AUD-FE-17, AUD-FE-19, AUD-FE-20, AUD-FE-22, AUD-FE-23, AUD-FE-24 | Fluxos mais claros, menos perda de trabalho e menos exclusões acidentais. |
| Performance | AUD-FE-09, AUD-FE-10, AUD-FE-14 | Dados mais atuais, menos requisições e carregamento inicial menor. |
| Resiliência, configuração e qualidade de dado | AUD-FE-13, AUD-FE-18, AUD-FE-21 | Falhas explícitas, tela de erro útil e CPF válido antes da cobrança. |
| Qualidade dos testes | AUD-BE-14 | O gate de lint passa a cobrir também a suíte de testes. |
| Hardening de sessão e navegador | AUD-SEC-05 | Menor impacto de um eventual XSS e política de conteúdo mais restritiva. |
| Verificação encerrada | AUD-BE-16 | **Nenhuma ação:** suspeita refutada; apenas preservar o padrão de tenant com testes futuros. |

Essas melhorias são recomendadas, mas sua ausência **não** foi usada para bloquear o lançamento. Elas devem entrar em lotes pequenos depois dos P0/P1 e dos P2 de maior risco, sem misturar refatoração ampla com correção de defeito.

### 16.2 P2 que não devem ser confundidos com "melhoria opcional"

AUD-FIN-03/04/05/06, AUD-SEC-02/03/04, AUD-BE-05/06/11/12/13/18/20, AUD-INT-02/03 e AUD-OPS-01/02/03/04 são problemas ou riscos confirmados, embora de prioridade média. Podem ser escalonados dentro da Etapa 5, mas exigem correção ou **aceite formal de risco pelo proprietário** antes da abertura comercial.

### 16.3 Ordem sugerida para as melhorias P3

1. **Baixo risco e alto retorno:** AUD-FE-01 já está no P1; em seguida, AUD-FE-06, AUD-FE-17, AUD-FE-23 e AUD-FE-24.
2. **Resiliência:** AUD-FE-07/08/13/18.
3. **Acessibilidade:** AUD-FE-11/12/15.
4. **Performance e acabamento:** AUD-FE-09/10/14/16/19/20/21/22 e AUD-FE-05.
5. **Hardening e processo:** AUD-SEC-05 e AUD-BE-14.

---

## 17. Credenciais, integrações reais e limites da validação

### 17.1 Situação das integrações

| Integração | Validado estaticamente nesta auditoria | Depende de configuração/credencial real |
|---|---|---|
| **Asaas — cliente e cobrança** | Fluxo `ensureCustomer` → `initiatePayment`; persistência de `asaas_id` e `asaas_link`; tratamento de erro; dublês usados nos testes. | Criação real de cliente/cobrança, formato definitivo das respostas, expiração e reabertura do `paymentUrl`, comportamento de concorrência no provedor e cancelamento/reembolso. |
| **Asaas — webhook** | Token comparado com `timingSafeEqual`; unicidade `WebhookEvent(provider, event_id)`; registro antes do processamento; retry de eventos stale; confirmação por `asaas_id`. | URL pública, token real, assinatura/formato real dos eventos, reentrega, ordenação e payloads de `PAYMENT_RECEIVED`, `PAYMENT_OVERDUE`, `PAYMENT_REFUNDED` e `PAYMENT_DELETED`. |
| **Supabase Auth** | Bearer ES256 validado por JWKS, issuer e claims; `company_id` e papel derivados de `app_metadata`; cliente frontend com refresh de sessão. | JWKS/issuer do projeto de produção, expiração e renovação reais, política de senha, recuperação por e-mail e propagação de mudanças de `app_metadata`. |
| **Supabase Storage** | Allowlist de MIME, chave `${companyId}/${uuid}`, URL assinada de 120 s e validação do prefixo do tenant. | Bucket e políticas reais, limites, download de arquivo grande, comportamento de URL expirada e verificação de conteúdo servido. |
| **PostgreSQL** | Schema, constraints, locks e compare-and-set inspecionados; suíte backend executada. | `migrate deploy` em banco vazio, compatibilidade com o banco real, backup/restauração, desempenho com volume e procedimento de rollback. |

### 17.2 O que os testes atuais provam — e o que não provam

Os **267 testes do backend** comprovam, no ambiente local e com as dependências externas substituídas por dublês, as regras implementadas nos módulos cobertos. Eles **não** comprovam disponibilidade do Asaas/Supabase, formato atual das APIs externas, entrega de e-mail, DNS/TLS, exposição pública do webhook, comportamento do banco de produção ou os fluxos de interface do frontend.

Nenhuma credencial foi solicitada ou lida para esta auditoria, nenhuma cobrança foi criada e nenhum serviço externo foi alterado.

### 17.3 Pendências do proprietário para a Etapa 7

**A conta Asaas será configurada pelo proprietário somente depois que todo o desenvolvimento estiver concluído.** Não é necessário fornecer credenciais na Etapa 5 nem na Etapa 6.

Quando a Etapa 7 for autorizada, a ativação deverá seguir uma checklist própria, sem registrar valores secretos em documentação ou Git:

1. Configurar a conta e o ambiente escolhido do Asaas; definir explicitamente `ASAAS_API_URL` e as demais variáveis previstas no `.env.example`.
2. Configurar o webhook e seu token pelo canal seguro do provedor; validar recebimento, rejeição de token inválido, idempotência e reentrega.
3. Validar primeiro em **sandbox**: cliente, cobrança, confirmação, vencimento, cancelamento e reembolso, conferindo cada estado no LocaMed e no provedor.
4. Conferir Supabase Auth/Storage de produção, políticas de bucket, expiração de URLs e recuperação de senha por e-mail.
5. Executar a checklist de banco, backup, restauração, observabilidade e rollback em staging.
6. Somente após evidência dos itens anteriores e aprovação do proprietário, avaliar ativação em produção. Nenhum valor de chave, token ou senha deve aparecer no relatório de validação.

---

## 18. Plano recomendado para a Etapa 5 — Correções e Hardening

> Esta seção é **planejamento**, não execução. Nenhuma correção foi iniciada nesta auditoria.

### 18.1 Lotes de correção

| Ordem | Lote | Achados | Verificação mínima de saída |
|---|---|---|---|
| 1 | **Banco reproduzível e constraints** | AUD-DB-01; preparar constraints de AUD-FIN-06, AUD-BE-06 e AUD-BE-11; decidir a semântica de AUD-BE-10 | Em banco descartável vazio, `migrate deploy` reproduz o schema; `migrate status` e `prisma validate` sem erro; nenhum reset ou migration em produção. |
| 2 | **Financeiro e ciclo da cobrança** | AUD-FIN-01/02/03/04/05/06 e AUD-BE-04 | Testes de concorrência e transição com dublês; no máximo uma cobrança externa por tentativa válida; reconciliação manual/webhook; cancelamento e reembolso coerentes; suíte completa verde. |
| 3 | **Autenticação, RBAC e conta** | AUD-SEC-01/03/04, AUD-BE-01/13 e AUD-FE-02 | Usuário/empresa desativados perdem acesso mesmo com token válido; rotas e telas protegidas; parceiro não define a própria taxa; testes de 401/403 por papel. |
| 4 | **Entregas e contrato de API** | AUD-INT-01/02/03, AUD-BE-07/09 | Criar entrega pela interface retorna 201; motorista persiste; filtro e paginação funcionam; duplicidade retorna 409; teste de contrato cobre o payload. |
| 5 | **Reservas, poltronas e disponibilidade** | AUD-BE-02/03 e AUD-FE-03/04 | Cancelamento não libera poltrona ocupada; bloqueio/reserva concorrente é recusado; select considera o período e registros além de 100 são pesquisáveis. |
| 6 | **Parceiros, comissões e contratos** | AUD-BE-05/06/10/11/12 | Comissão exige vínculo correto e não duplica; recadastro funciona; `referral_code` é único entre ativos; assinatura usa dados do servidor. |
| 7 | **Cadastro e demais P2 de robustez** | AUD-FE-01, AUD-BE-15/18/19/20/21/22 | RG e WhatsApp persistem separadamente; suspeitas são confirmadas/descartadas com evidência; CSV, soft delete, upload, params e relatórios têm seus critérios de aceite verificados. |
| 8 | **Operação e qualidade contínua** | AUD-OPS-01/02/03/04 e AUD-SEC-02 | Default seguro do Asaas; script destrutivo removido/Protegido; CI verde; staging, backup com restauração testada, runbooks e observabilidade mínimos; decisão documentada sobre RLS. |
| 9 | **Melhorias P3 selecionadas** | AUD-FE-05 a AUD-FE-24, AUD-BE-14 e AUD-SEC-05, conforme priorização | Cada melhoria entrega seu critério de aceite sem reabrir os P0/P1/P2; AUD-BE-16 não gera trabalho de correção. |

AUD-FE-02 aparece no lote de acesso e AUD-FE-03/04 no lote de reservas para manter cada alteração próxima de sua regra de negócio. AUD-FE-01 permanece em lote próprio de cadastro. Assim, todos os **13 bloqueadores P0/P1** são cobertos sem duplicar implementação.

### 18.2 Dependências e sequência obrigatória

1. **Não corrigir o financeiro em produção antes de tornar o schema reproduzível.** O lote 1 estabelece a base para as constraints dos lotes 2 e 6.
2. **Resolver contrato e persistência de entregas no mesmo incremento coerente:** corrigir apenas o camelCase deixaria o motorista sendo perdido.
3. **Aplicar o mesmo conceito de tenant e papel no backend e no frontend:** esconder rota sem corrigir o middleware não resolve AUD-SEC-01; validar apenas o backend não resolve AUD-FE-02.
4. **Validar AUD-BE-15 e AUD-BE-22 antes de corrigi-los.** São suspeitas; os testes/medições determinarão a ação.
5. **Deixar credenciais reais para a Etapa 7.** Todos os lotes acima devem ser verificáveis com dublês, ambiente local/descartável e dados sintéticos.

### 18.3 Disciplina de implementação e entrega

- Um incremento pequeno e independente por correção ou grupo estritamente relacionado, com teste que reproduza o defeito antes da correção.
- Executar os gates afetados em cada incremento e a suíte completa antes do commit; não declarar sucesso sem saída real.
- Fazer staging explícito dos arquivos do incremento, sem `git add .`/`-A`, e push somente após revisão do diff.
- Não usar reset de banco, `db:reset`, force push ou exclusão de trabalho local; não alterar `.env`; não fazer deploy.
- Não misturar refatoração ampla ou mudança visual global com correções de segurança/financeiro.
- Atualizar o documento de progresso com evidências, achados fechados e riscos restantes após cada lote.

---

## 19. Critérios de aceite de prontidão comercial

A lista abaixo é **objetiva e verificável**. O produto só pode ser declarado pronto para lançamento comercial quando **todos** os itens estiverem satisfeitos com evidência registrada. Os itens marcados *(Etapa 7)* dependem de configuração do proprietário e não podem ser fechados antes disso.

### 19.1 Banco de dados

- [ ] `npx prisma migrate deploy` em banco vazio recria **todas** as 15 tabelas e os 12 enums do `schema.prisma`, sem erro (AUD-DB-01).
- [ ] `prisma migrate status` indica schema atualizado e `prisma validate` conclui sem erro.
- [ ] Existe constraint de banco impedindo segunda cobrança ativa por reserva (AUD-FIN-06) e comissão duplicada (AUD-BE-06).
- [ ] `referral_code` é único entre parceiros ativos (AUD-BE-11) e o recadastro após remoção funciona (AUD-BE-10).
- [ ] Nenhum reset, `db:reset` ou Recreate destrutivo é executável a partir do repositório (AUD-OPS-01).

### 19.2 Segurança e controle de acesso

- [ ] Usuário desativado, empresa desativada ou papel alterado **perdem acesso imediatamente**, mesmo com token válido (AUD-SEC-01).
- [ ] Papéis não autorizados recebem **403** em rotas de parceiros e comissões (AUD-BE-13) e nas telas correspondentes do frontend (AUD-FE-02).
- [ ] Parceiro não pode criar parceiro nem definir taxa de comissão (AUD-BE-01).
- [ ] Rate limit distingue usuário/empresa de anônimo (AUD-SEC-03) e existe fluxo de recuperação de senha (AUD-SEC-04).
- [ ] Upload de documentos valida o conteúdo real (AUD-BE-20) e a decisão sobre RLS está registrada (AUD-SEC-02).

### 19.3 Financeiro e cobrança

- [ ] Duas requisições concorrentes de cobrança resultam em **no máximo uma** cobrança externa, sem reverter status já resolvido (AUD-FIN-01).
- [ ] Marcação manual como `paid` reconcilia a reserva; reserva cancelada é rejeitada (AUD-FIN-02).
- [ ] Cancelamento de reserva cancela a transação e a cobrança, e o webhook posterior é consumido sem reentrega (AUD-BE-04).
- [ ] Reembolso e cancelamento são executados **no provedor** e só então refletidos localmente (AUD-FIN-03).
- [ ] `PAYMENT_OVERDUE`, `PAYMENT_REFUNDED` e `PAYMENT_DELETED` reconciliam o estado financeiro (AUD-FIN-04).
- [ ] Clientes do Asaas não são reutilizados entre empresas (AUD-FIN-05).
- [ ] *(Etapa 7)* Fluxo real validado em sandbox do Asaas: cliente, cobrança, pagamento, vencimento, cancelamento e reembolso, conferidos nos dois lados.

### 19.4 Operação de negócio

- [ ] Criação de entrega pela interface conclui com **201**, persiste o motorista e aparece na listagem (AUD-INT-01, AUD-BE-07).
- [ ] Filtro por tipo e paginação de entregas funcionam (AUD-INT-02) e duplicidade retorna **409** (AUD-BE-09).
- [ ] Contrato de API é verificado por teste automatizado em todos os módulos, com convenção única documentada (AUD-INT-03).
- [ ] Cancelar/concluir reserva não libera poltrona ocupada e não ignora bloqueios (AUD-BE-03); bloqueio concorrente é recusado (AUD-BE-02).
- [ ] Select de poltronas considera o período (AUD-FE-03) e permite selecionar registros além de 100 itens (AUD-FE-04).
- [ ] RG e WhatsApp são persistidos separadamente e reaparecem na edição (AUD-FE-01).
- [ ] Comissão exige vínculo correto entre reserva e parceiro (AUD-BE-05) e dados de assinatura vêm do servidor (AUD-BE-12).

### 19.5 Qualidade e processo

- [ ] Suíte do backend verde, incluindo os testes novos de concorrência, webhook, RLS de aplicação e contratos (nenhum teste desabilitado ou excluído).
- [ ] `npm run lint` no backend cobre `src` **e** `tests`, com exit 0 (AUD-BE-14).
- [ ] Frontend possui suíte de testes automatizados cobrindo, no mínimo, os fluxos de cliente, reserva, entrega e cobrança (hoje inexistente).
- [ ] `typecheck`, `lint` e `build` verdes nos dois repositórios, com saída real registrada.
- [ ] CI executa esses gates em todo PR e na `main` (AUD-OPS-03).
- [ ] Suspeitas AUD-BE-15 e AUD-BE-22 foram confirmadas ou descartadas com evidência.

### 19.6 Operação de produção

- [ ] Existe ambiente de staging com dados sintéticos e procedimento de promoção (AUD-OPS-04).
- [ ] Backup automático do PostgreSQL com **restauração testada** e runbook correspondente (AUD-OPS-04).
- [ ] Runbooks de deploy, rollback e resposta a incidente, com observabilidade mínima em funcionamento (AUD-OPS-04).
- [ ] `ASAAS_API_URL` não aponta para produção por omissão (AUD-OPS-02) e nenhuma configuração externa foi alterada fora de aprovação.

### 19.7 Documentos e rastreabilidade

- [ ] `docs/progress/2026-12-09-locamed-implementation-status.md` reflete a Etapa 4 e, depois, cada lote da Etapa 5.
- [ ] Roadmap macro e roadmaps por repositório coerentes com o estado real, sem apagar histórico.
- [ ] Cada achado encerrado tem evidência (teste, saída de comando ou revisão) registrada no documento de progresso.

---

## 20. Documentos produzidos e encerramento

### 20.1 Documentos desta auditoria

| Documento | Situação | Observação |
|---|---|---|
| `docs/audits/2026-12-13-locamed-commercial-readiness-audit.md` | **criado** | Este relatório (20 seções, 63 achados). Vive fora dos repositórios Git; uma cópia versionada foi criada em `locamed-backend/docs/audits/` para permitir a entrega documental. |
| `docs/progress/2026-12-09-locamed-implementation-status.md` | **atualizado** | Acrescentada a Etapa 4 com gates reais, bloqueadores e documentos. |
| `docs/ROADMAP.md` | **criado** | Roadmap macro das Etapas 1–7, preservando os roadmaps históricos por repositório. |
| `locamed-backend/LOcAMed-backend-ROADMAP.md` | **preservado** | Histórico mantido; a Etapa 4 é referenciada no roadmap macro. |
| `locamed-front-end/LOcAMed-frontend-ROADMAP.md` | **preservado** | idem. |

### 20.2 Natureza do que foi feito

- Auditoria **somente leitura** sobre código, configuração e contratos; nenhuma alteração de código-fonte.
- Nenhuma migration, nenhum reset de banco, nenhuma alteração de `.env`, nenhuma chamada real ao Asaas/Supabase, nenhuma credencial solicitada, nenhum deploy.
- Gates executados com captura de código de saída; nenhum resultado foi inferido ou declarado sem evidência.
- Achados classificados com evidência, prioridade, recomendação, dependências e critério de aceite; suspeitas separadas de confirmados e um item refutado documentado.

### 20.3 Conclusão

O LocaMed tem **base arquitetural sólida e cobertura de testes relevante no backend**, mas a auditoria identificou **1 P0 e 12 P1** que impedem o lançamento comercial, além de **27 P2** de risco real e **23 P3** de melhoria. O caminho crítico está concentrado em quatro frentes: **reprodutibilidade do banco**, **integridade da cobrança**, **aplicação imediata de desativação/autorização** e **funcionamento do módulo de entregas**.

**Não há evidência suficiente para declarar prontidão comercial.** O produto está pronto para **iniciar a Etapa 5 — Correções e Hardening**, com o plano da seção 18 como ordem de execução e os critérios da seção 19 como definição objetiva de "pronto". A configuração da conta Asaas permanece reservada ao proprietário para depois da conclusão do desenvolvimento, conforme combinado.

---

*Auditoria concluída em 2026-12-15. Nenhuma correção foi executada nesta etapa; a Etapa 5 permanece não iniciada.*
