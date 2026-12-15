> **Cópia versionada.** O roadmap macro canônico vive em `E:\Projetos\locamed\docs\ROADMAP.md`, fora dos repositórios Git. Esta cópia é idêntica ao original e existe para permitir a entrega documental versionada.

# LocaMed — Roadmap Macro do Produto

**Atualizado em:** 2026-12-15
**Escopo:** LocaMed / Poltronas Med — SaaS multiempresa de locação de poltronas.
Backend Fastify/Prisma/PostgreSQL/Supabase; frontend React/Vite/TypeScript.

Este é o roadmap **macro e oficial** das etapas do projeto. Ele **não substitui**
os roadmaps históricos por repositório (`locamed-backend/LOcAMed-backend-ROADMAP.md`
e `locamed-front-end/LOcAMed-frontend-ROADMAP.md`), que permanecem preservados
como registro detalhado das fases anteriores.

**Regra permanente:** uma etapa só é marcada como concluída quando há evidência
real (código + testes + saída de comandos). A fonte de verdade é o código atual
e os gates executados, nunca a intenção ou a estimativa.

**Restrições permanentes:** sem reset de banco, sem `db:reset`, sem migrations
em produção, sem alteração de `.env`, sem cobranças reais durante testes, sem
force push e sem deploy sem autorização explícita.

---

## Etapa 1 — Auditoria e planejamento arquitetural — CONCLUÍDA

- Diagnóstico do estado real de backend e frontend.
- Definição da arquitetura Route → Schema Zod → Service → Repository → Prisma.
- Decisões de multi-tenancy (`company_id` derivado do JWT), envelopes de resposta,
  dinheiro em `Decimal`, idempotência do webhook e rollback do cadastro público.
- Artefatos: `docs/superpowers/specs/2026-12-09-locamed-finalization-design.md`
  e `docs/superpowers/plans/2026-12-09-locamed-backend-finalization.md`.

## Etapa 2 — Finalização do backend — CONCLUÍDA

- Fundação de rotas, autenticação e Prisma singleton.
- Módulos de clientes, poltronas, bloqueios, disponibilidade, reservas, entregas,
  documentos, contratos, financeiro, comissões, parceiros, auditoria, dashboard
  e relatórios.
- Módulo financeiro com transições controladas, cobrança atômica junto da reserva,
  confirmação por `asaas_id`, webhook idempotente e datas de calendário.
- **HEAD de encerramento:** `5591258` (`docs(backend): setup, rotas e status
  verificado dos modulos`).
- Suíte local verificada na Etapa 4: **267/267 testes**, typecheck, lint de `src`
  e build verdes.

## Etapa 3 — Finalização do frontend — CONCLUÍDA

- Aplicação React/Vite com rotas protegidas por sessão, layout, cliente HTTP,
  TanStack Query, formulários com React Hook Form + Zod e design system.
- Módulos de dashboard, clientes, poltronas, disponibilidade, reservas, entregas,
  documentos, contratos, financeiro, parceiros, comissões, usuários, empresa e
  auditoria.
- Emissão de cobrança Asaas pela tela financeira.
- **HEAD de encerramento:** `e1dc5cb` (`feat(financial): emite cobranca Asaas
  pela tela financeira`), push confirmado `360a439..e1dc5cb main -> main`.
- Gates locais: typecheck, lint e build verdes; **não existe suíte de testes**.

## Etapa 4 — Auditoria geral de prontidão comercial — CONCLUÍDA (2026-12-15)

Auditoria **somente leitura**, sem correções, sem migrations, sem credenciais e
sem deploy.

- **63 achados: 1 P0, 12 P1, 27 P2 e 23 P3** (60 confirmados, 2 suspeitas, 1 refutado).
- Bloqueadores de lançamento: migration incompatível (`AUD-DB-01`), risco de
  cobrança duplicada (`AUD-FIN-01`), desativação sem efeito imediato
  (`AUD-SEC-01`) e módulo de entregas inutilizável (`AUD-INT-01` + `AUD-BE-07`).
- **Relatório:** `docs/audits/2026-12-13-locamed-commercial-readiness-audit.md`
  (cópia versionada em `locamed-backend/docs/audits/`).
- **Progresso detalhado:** `docs/progress/2026-12-09-locamed-implementation-status.md`.
- **Conclusão:** não há evidência suficiente para declarar prontidão comercial.

## Etapa 5 — Correções e hardening — NÃO INICIADA (próxima)

Escopo obrigatório: **todo o P0 e todo o P1**, seguidos dos P2 de maior risco.
Ordem recomendada (seção 18 do relatório de auditoria):

1. Banco reproduzível por migrations e constraints de integridade.
2. Financeiro e ciclo da cobrança (idempotência, reconciliação, cancelamento,
   reembolso e eventos do webhook).
3. Autenticação, RBAC, conta e guarda de rotas.
4. Entregas e contrato de API.
5. Reservas, poltronas e disponibilidade.
6. Parceiros, comissões e contratos.
7. Cadastro de clientes e demais P2 de robustez.
8. Operação e qualidade contínua (CI, staging, backup/restauração, observabilidade).
9. Melhorias P3 selecionadas, sem misturar refatoração ampla com correção.

**Regras da etapa:** TDD, commits pequenos e independentes com staging explícito,
gates verdes antes de cada commit, nenhuma credencial real, nenhuma cobrança real
e nenhuma migration em produção.

## Etapa 6 — Validação integrada e preparação para produção — NÃO INICIADA

- Suíte de testes do frontend cobrindo os fluxos críticos corrigidos.
- Testes de contrato frontend × backend em todos os módulos.
- Validação integrada em **staging com dados sintéticos**, incluindo concorrência,
  soft delete, auditoria e permissões por papel.
- `prisma migrate deploy` validado em banco vazio e procedimento de rollback
  ensaiado.
- Backup com **restauração testada**, runbooks operacionais, observabilidade
  mínima e CI verde em todo PR e na `main`.
- Revisão dos critérios de aceite da seção 19 do relatório de auditoria.

## Etapa 7 — Ativação das integrações reais e lançamento — NÃO INICIADA

**A conta Asaas será configurada pelo proprietário somente depois que todo o
desenvolvimento estiver concluído.** Nenhuma credencial deve ser solicitada antes.

- Configuração da conta e do ambiente Asaas pelo proprietário, com
  `ASAAS_API_URL` explícita e segredos fora do Git.
- Validação real em **sandbox**: cliente, cobrança, pagamento, vencimento,
  cancelamento, reembolso e webhook (token, idempotência, reentrega).
- Conferência de Supabase Auth/Storage de produção, políticas de bucket e
  recuperação de senha por e-mail.
- Checklist final de banco, backup, restauração, observabilidade e rollback.
- Lançamento somente com evidência de todos os itens e aprovação do proprietário.

---

## Situação resumida

| Etapa | Situação | Evidência principal |
|---|---|---|
| 1 — Auditoria e planejamento | Concluída | Spec e plano em `docs/superpowers/` |
| 2 — Backend | Concluída | HEAD `5591258`; 267 testes verdes |
| 3 — Frontend | Concluída | HEAD `e1dc5cb`; typecheck/lint/build verdes |
| 4 — Prontidão comercial | Concluída | Relatório de auditoria com 63 achados |
| 5 — Correções e hardening | **Não iniciada — próxima** | Plano na seção 18 do relatório |
| 6 — Validação integrada | Não iniciada | Depende da Etapa 5 |
| 7 — Integrações reais e lançamento | Não iniciada | Depende das Etapas 5 e 6 e da configuração do proprietário |
