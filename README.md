# LocaMed — Backend

API REST do LocaMed (Poltronas Med), SaaS multiempresa de gestão de locação de
poltronas pós-cirúrgicas.

**Stack:** Node.js >= 20 · TypeScript 5.5 (strict) · Fastify 4 · Prisma 5 ·
PostgreSQL · Zod · Supabase Auth/Storage · Vitest.

**Arquitetura:** `Route → Schema/Validation (Zod) → Service → Repository → Prisma`.
Prisma é um singleton (`src/config/database.ts`); nenhum módulo cria seu próprio
`PrismaClient`.

## Setup local

```bash
npm install
cp .env.example .env        # preencha com as suas credenciais locais
npm run db:generate
npm run db:migrate:dev      # apenas em ambiente de desenvolvimento
npm run db:seed             # opcional
npm run dev                 # http://localhost:3333
```

> Não execute `db:reset`, `prisma migrate reset` nem migrations em produção.

## Variáveis de ambiente

Consulte `.env.example` (sem valores reais). Nunca versione o `.env`.

| Variável | Obrigatória | Uso |
|---|---|---|
| `NODE_ENV`, `PORT`, `HOST` | não | Runtime do servidor (default `3333` / `0.0.0.0`). |
| `DATABASE_URL` | sim | Conexão PostgreSQL usada pelo Prisma. |
| `SUPABASE_URL` | sim | Projeto Supabase (JWKS para validação do JWT). |
| `SUPABASE_ANON_KEY` | sim | Chave pública do projeto. |
| `SUPABASE_SERVICE_ROLE_KEY` | sim | **Somente backend.** Provisionamento no Auth e Storage. |
| `SUPABASE_STORAGE_BUCKET` | não | Bucket privado de documentos (default `documents`). |
| `CORS_ORIGINS` | sim | Origens permitidas, separadas por vírgula. |
| `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MS` | não | Rate limit global por IP. |
| `ASAAS_API_URL` | não | Default `https://www.asaas.com/api/v3`. |
| `ASAAS_API_KEY` | não | Sem ela, cobranças respondem `503 ASAAS_NOT_CONFIGURED`. |
| `ASAAS_WEBHOOK_TOKEN` | não | Sem ele, o webhook responde 503 antes de tocar o banco. |
| `SEED_ADMIN_SUPABASE_ID`, `SEED_ADMIN_EMAIL` | não | Apenas para o seed. |

## Scripts

| Comando | Descrição |
|---|---|
| `npm run dev` | Servidor com `tsx watch`. |
| `npm run build` | Compila para `dist/` (`tsc` + `tsc-alias`). |
| `npm start` | Executa `dist/server.js`. |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run lint` | ESLint type-aware sobre `src`. |
| `npx eslint tests/unit/<arquivo>.ts` | Lint dos testes (usa `tsconfig.eslint.json`). |
| `npm test` | Suíte Vitest completa. |
| `npm run test:coverage` | Cobertura. |
| `npm run db:generate` | Gera o client Prisma. |
| `npm run db:migrate:dev` | Migrations em desenvolvimento. |
| `npm run db:seed` | Seed de desenvolvimento. |

## Rotas

Todas as respostas usam envelope padronizado:
`{ success, data, message? }`, paginação em `{ success, data, meta }` e erros em
`{ success: false, error, message, details? }`.

Papéis: `super_admin`, `admin`, `operator`, `driver`, `medical_partner`,
`clinic_partner`.

| Recurso | Rotas |
|---|---|
| Saúde | `GET /health` (público, sem rate limit) |
| Cadastro | `POST /auth/register` (público, rate limit 5/15 min) |
| Usuários | `GET /me`; `GET/POST /users`; `GET/PATCH /users/:id` |
| Empresa | `GET/PATCH /companies/current` |
| Clientes | `GET/POST /clients`; `GET/PATCH/DELETE /clients/:id` |
| Poltronas | `GET/POST /chairs`; `GET/PATCH/DELETE /chairs/:id` |
| Bloqueios | `GET/POST /chair-blocks`; `DELETE /chair-blocks/:id` (resolve) |
| Disponibilidade | `GET /availability` (somente leitura) |
| Reservas | `GET/POST /reservations`; `GET/DELETE /reservations/:id`; `PATCH /reservations/:id/status` |
| Entregas | `GET/POST /deliveries`; `GET/PATCH/DELETE /deliveries/:id` |
| Parceiros | `GET/POST /partners`; `PATCH/DELETE /partners/:id` |
| Comissões | `GET/POST /commissions`; `PATCH /commissions/:id/pay` |
| Financeiro | `GET/POST /financial`; `PATCH /financial/:id/status`; `POST /financial/:id/charge` |
| Webhook Asaas | `POST /webhooks/asaas` (token próprio, sem JWT) |
| Contratos | `GET/POST /contracts`; `GET /contracts/:id`; `PATCH /contracts/:id/sign` |
| Documentos | `POST /documents` (multipart); `GET /documents/:id/download` (302 assinado) |
| Dashboard | `GET /dashboard/stats` |
| Relatórios | `GET /reports/financial`; `GET /reports/occupancy`; `GET /reports/financial.csv` |
| Auditoria | `GET /audit`; `GET /audit/entity/:entity/:entityId` |

### Cadastro e provisionamento de usuários

- `POST /auth/register` cria a empresa e o administrador no Prisma e no
  Supabase Auth. O `id` do Auth é o mesmo do banco e o `app_metadata` recebe
  `company_id` e `role = 'admin'`.
- **Rollback por compensação:** o Auth é provisionado antes do banco. Se o Auth
  falhar, nada é escrito; se o banco falhar depois, o usuário recém-criado no
  Auth é removido e o erro original é propagado.
- `POST /users` (admin/super_admin) reutiliza o mesmo helper
  (`src/modules/users/user-provisioning.ts`). `super_admin` não pode ser criado
  por esse endpoint (422 no Zod) e o e-mail duplicado na empresa retorna 409.

### Documentos e contratos

- Upload multipart no campo `file`, somente PDF/PNG/JPG, não vazio, limite
  global de 5 MB. A chave do objeto é sempre `${companyId}/${uuid}`.
- O download redireciona para URL assinada válida por 120 segundos; nenhuma URL
  pública nem a service role chegam ao cliente.
- `storageUrl` do contrato exige o caminho retornado por `POST /documents`;
  URLs arbitrárias são rejeitadas e o documento precisa existir no storage da
  mesma empresa.
- A versão do contrato é calculada no servidor (`max(version) + 1` por
  reserva/empresa) e colisões na constraint única viram 409.

### Dinheiro e datas

- Valores monetários são persistidos em `Decimal` e devolvidos como string com
  duas casas (`"250.00"`).
- Datas de calendário inexistentes (`2026-02-30`) são rejeitadas nos schemas de
  reservas, financeiro, clientes e poltronas.

## Multi-tenancy e segurança

- O tenant vem **sempre** de `request.user.companyId`, extraído do
  `app_metadata.company_id` do JWT (ES256 via JWKS). Nunca do body, query ou path.
- Repositórios aplicam `company_id` e `deleted_at: null` em todas as leituras.
- `authenticate` valida assinatura, issuer e claims; `authorize` aplica RBAC.
- A service role do Supabase existe apenas no backend, nunca em logs.
- Rate limit global por IP e limite restritivo no cadastro público.
- Webhook Asaas: token com `timingSafeEqual`, idempotência por
  `WebhookEvent(provider, event_id)` e tenant derivado da transação localizada
  por `asaas_id`.

## Testes

```bash
npm test
```

Todos os testes usam dublês (Prisma, Supabase Auth/Storage e Asaas injetáveis):
**nenhuma chamada de rede, nenhuma cobrança real e nenhum banco real**.

## Limitações conhecidas

- RLS no PostgreSQL ainda não implementada (o isolamento é da aplicação).
- Constraint adicional contra duplicidade concorrente de cobrança não criada
  (exigiria migration); a proteção atual é da aplicação.
- Validação com credencial Asaas real ainda não executada.
- Upload/download reais no Supabase Storage ainda não validados com credenciais.
- Fluxo de e-mail de confirmação do Supabase não configurado neste repositório.
- Deploy e infraestrutura de produção fora do escopo deste trabalho.

Consulte `docs/backend-status.md` para o estado verificado de cada módulo.
