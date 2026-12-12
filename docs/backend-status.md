# LocaMed — Status do Backend

> Estado verificado em **2026-12-12**, na branch `main`.
> Nada aqui substitui a execução dos comandos: os resultados abaixo são os
> observados na última verificação completa.

## Verificação

| Comando | Resultado |
|---|---|
| `npm test` | PASS — 267 testes em 35 arquivos |
| `npm run typecheck` | PASS (exit 0) |
| `npm run lint` (`eslint src`) | PASS (exit 0) |
| `npx eslint` nos arquivos de teste desta fase | PASS (exit 0) |
| `npm run build` | PASS (exit 0, `dist/` gerado) |
| `git diff --check` | PASS (exit 0) |

## Módulos

| Módulo | Estado | Observações |
|---|---|---|
| Fundação (`app.ts`, JWT/JWKS, RBAC, erros, rate limit, CORS, multipart) | Implementado | Todas as rotas registradas; respostas com envelope único. |
| Isolamento multi-tenant | Implementado | `company_id` do JWT em todos os repositórios; soft delete nas leituras. |
| Clientes, poltronas, bloqueios, disponibilidade | Implementado | Disponibilidade é somente leitura; bloqueios têm resolução lógica. |
| Reservas | Implementado | Lock pessimista contra reservas concorrentes e cobrança na mesma transação. |
| Entregas e parceiros | Implementado | Autenticação e escopo por empresa. |
| Financeiro | Implementado | Transições de status controladas, compare-and-set, `Decimal` → string. |
| Asaas (cliente HTTP, cobrança, webhook) | Implementado | Sem credencial: 503. Webhook idempotente e com token seguro. Sem cobrança real nos testes. |
| Comissões | Implementado | Cálculo com duas casas e pagamento auditado. |
| Contratos | Implementado | Versão automática por reserva e documento real do tenant. |
| Documentos (Storage) | Implementado | Upload multipart e download assinado de 120 s; validação real ainda pendente. |
| Dashboard | Implementado | Indicadores reais por empresa. |
| Relatórios | Implementado | Financeiro, ocupação e CSV com período validado. |
| Configurações | Implementado | `companies.settings` (JSON existente) com schema estrito e merge no PATCH. |
| Cadastro e usuários | Implementado | Cadastro público e criação administrativa com rollback no Supabase Auth. |
| Auditoria | Implementado | Logs por empresa e histórico por entidade; nunca bloqueia a operação. |

## Pendências reais

- **RLS no PostgreSQL:** não implementada; o isolamento depende da aplicação.
- **Duplicidade concorrente de cobrança:** a constraint adicional de banco não
  foi criada (exigiria migration, não autorizada nesta fase).
- **Asaas com credencial real:** integração não validada externamente.
- **Supabase Storage:** upload/download reais ainda não validados com credenciais.
- **E-mail de confirmação do Supabase:** fluxo não configurado neste repositório.
- **Lint dos testes antigos:** `npm run lint` analisa apenas `src`; os testes
  desta fase foram verificados individualmente, mas há dívida nos demais.
- **Frontend:** integração das novas respostas (dashboard, contratos com
  `POST /documents`, relatórios e cadastro) ainda pendente no React/Vite.
- **Deploy e infraestrutura de produção:** fora do escopo.

**O projeto não está 100% concluído:** os itens acima permanecem abertos.
