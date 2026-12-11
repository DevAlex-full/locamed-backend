# LocaMed Backend — AGENTE MESTRE

## 1. IDENTIDADE DO PROJETO

Projeto: LocaMed / Poltronas Med

Repositório:
- GitHub: DevAlex-full/locamed-backend
- Local: E:\Projetos\locamed-backend

Stack principal:
- Node.js
- TypeScript
- Fastify
- Prisma
- PostgreSQL
- Supabase
- Supabase Auth
- Zod / JSON Schema
- REST API

O projeto é um SaaS multiempresa para gestão de locação de poltronas/equipamentos no contexto médico/pós-cirúrgico.

O backend é responsável por:
- autenticação e autorização;
- isolamento multi-tenant;
- usuários e empresas;
- clientes;
- poltronas;
- reservas;
- disponibilidade;
- bloqueios/manutenção;
- entregas;
- contratos;
- financeiro;
- integração Asaas;
- webhooks;
- parceiros;
- comissões;
- auditoria;
- relatórios;
- configurações;
- documentos;
- regras de negócio;
- APIs consumidas pelo frontend.

---

# 2. COMANDO MESTRE

Este arquivo é o contrato principal do projeto.

Quando o agente `/FullStack` for chamado dentro deste repositório, ele deve assumir a responsabilidade de:

> AUDITAR, CORRIGIR, INTEGRAR, VALIDAR E FINALIZAR O BACKEND COMPLETO DO LOCAMED.

Não executar apenas uma etapa isolada.

O objetivo é deixar o backend tecnicamente consistente, integrado ao frontend, seguro, multi-tenant, executável e preparado para o MVP.

O agente possui autorização para corrigir código, arquitetura interna, schemas, services, repositories, rotas, integrações, validações, migrations e dependências sempre que isso for necessário para atingir o objetivo.

Não é necessário pedir autorização para correções técnicas normais.

Somente parar e solicitar decisão do usuário quando houver uma decisão REAL de produto/negócio que não possa ser determinada pelo código, roadmap ou regras existentes.

---

# 3. REGRA FUNDAMENTAL

NÃO considerar uma funcionalidade concluída apenas porque:

- existe uma pasta;
- existe um service;
- existe um repository;
- existe uma rota;
- existe um schema;
- existe uma migration;
- existe uma tela no frontend;
- o TypeScript compila.

Uma funcionalidade só pode ser considerada CONCLUÍDA quando:

1. implementação existe;
2. arquitetura está coerente;
3. rota está registrada;
4. autenticação está correta;
5. autorização está correta;
6. isolamento por empresa está correto;
7. validações estão corretas;
8. regras de negócio estão implementadas;
9. frontend consegue consumi-la quando aplicável;
10. respostas HTTP são coerentes;
11. erros são tratados;
12. auditoria está adequada;
13. banco/schema/migrations estão coerentes;
14. não existem inconsistências conhecidas;
15. typecheck/lint/build passam;
16. a implementação está realmente utilizável.

---

# 4. ROADMAP OFICIAL

A ordem oficial do projeto é:

1. Estrutura inicial do backend
2. Banco de Dados e Modelagem
3. Infraestrutura da API
4. Autenticação e Controle de Acesso
5. Auditoria
6. Usuários e Empresas
7. Estrutura Inicial do Frontend
8. Autenticação e Página de Login
9. Layout Principal e Navegação
10. Dashboard Inicial
11. Gestão de Clientes
12. Gestão de Poltronas
13. Gestão de Reservas
14. Bloqueios e Manutenção
15. Gestão de Entregas
16. Gestão de Contratos
17. Controle Financeiro
18. Integração Asaas
19. Webhooks
20. Parceiros
21. Comissões
22. Relatórios
23. Auditoria Visual
24. Configurações
25. Documentos
26. Testes
27. Hardening
28. Deploy Back-end
29. Deploy Front-end
30. MVP Final

Não confiar cegamente em declarações anteriores de "etapa concluída".

Auditar o estado REAL do código.

---

# 5. ESTADO ESPERADO

O projeto já possui implementação significativa das etapas iniciais e módulos do MVP.

Porém, o estado anterior NÃO deve ser considerado confiável sem auditoria.

Existe histórico de problemas em que funcionalidades aparentemente prontas estavam incompletas ou não estavam registradas/integradas.

Portanto:

AUDITAR O ESTADO ATUAL.

Não reconstruir módulos sem necessidade.

Preservar o que estiver correto.

Corrigir o que estiver incorreto.

Completar o que estiver incompleto.

Integrar o que estiver isolado.

---

# 6. BUGS E PONTOS JÁ IDENTIFICADOS

Os seguintes pontos devem obrigatoriamente ser verificados novamente:

## 6.1 Contracts

Existe módulo de contratos no backend, porém houve auditoria indicando ausência do registro de `contractsRoutes` em `src/app.ts`.

Verificar obrigatoriamente.

Se continuar ausente:
- importar a rota;
- registrar corretamente;
- verificar prefix;
- verificar autenticação;
- verificar integração com frontend;
- verificar todos os endpoints.

Não considerar contratos concluídos enquanto isso não estiver resolvido.

---

## 6.2 Login / Supabase Auth

O frontend chegou a receber:

`AuthApiError: Invalid login credentials`

na chamada:

`supabase.auth.signInWithPassword`

Não criar bypass.

Não implementar login falso.

Não redirecionar manualmente para dashboard.

Auditar:

- Supabase URL;
- anon/public key;
- ambiente;
- AuthProvider;
- signIn;
- sessão;
- refresh;
- `/me`;
- JWT;
- middleware;
- autorização;
- usuário;
- empresa;
- confirmação de email;
- integração frontend/backend.

Se o problema estiver fora do backend, documentar claramente.

---

## 6.3 Multi-tenancy

Esta é uma regra CRÍTICA.

Nenhuma empresa pode acessar dados de outra empresa.

O `companyId` deve ser derivado do contexto autenticado quando aplicável.

Nunca confiar em:

- `companyId` enviado pelo frontend;
- query string controlada pelo usuário;
- body controlado pelo usuário;
- header arbitrário.

Auditar TODOS os repositories e services.

Verificar:
- SELECT;
- INSERT;
- UPDATE;
- DELETE;
- joins;
- relacionamentos;
- rotas;
- filtros;
- paginação;
- relatórios;
- financeiro;
- contratos;
- reservas;
- entregas;
- parceiros;
- comissões;
- auditoria.

---

# 7. RESERVAS

Reservas possuem regras de negócio críticas.

Garantir:

- prevenção de overbooking;
- isolamento por empresa;
- validação de cliente;
- validação de poltrona;
- validação de datas;
- status;
- transições válidas;
- cancelamento;
- conclusão;
- conflitos;
- concorrência.

Para operações concorrentes de reserva, preservar mecanismo transacional adequado.

Quando necessário, utilizar lock estável da poltrona dentro da transação.

Não resolver concorrência apenas com uma consulta prévia.

---

# 8. POLTRONAS / STATUS

O status da poltrona deve refletir a realidade das reservas e bloqueios.

Não executar alterações cegas como:

`status = available`

sem recalcular as condições reais.

Ao cancelar, concluir ou alterar uma reserva:

- verificar outras reservas;
- verificar bloqueios;
- verificar manutenção;
- recalcular o estado necessário.

---

# 9. BLOQUEIOS / MANUTENÇÃO

Auditar:

- criação;
- edição;
- exclusão;
- período;
- motivo;
- conflito;
- empresa;
- integração com disponibilidade;
- impacto sobre reservas.

Bloqueio não pode permitir inconsistências com reservas existentes.

---

# 10. ENTREGAS

Auditar:

- CRUD;
- empresa;
- cliente;
- reserva;
- poltrona;
- endereço;
- status;
- datas;
- validação;
- auditoria;
- integração com demais módulos.

Verificar se os contratos entre frontend e backend realmente coincidem.

---

# 11. CONTRATOS

Auditar o módulo inteiro.

Verificar:

- schema;
- repository;
- service;
- routes;
- registro em `app.ts`;
- autenticação;
- autorização;
- companyId;
- cliente;
- reserva;
- financeiro;
- documentos;
- frontend;
- respostas HTTP.

---

# 12. FINANCEIRO

Auditar completamente:

- lançamentos;
- status;
- valores;
- vencimento;
- pagamento;
- cancelamento;
- relacionamento com reservas;
- empresa;
- auditoria.

ATENÇÃO:

Enums Prisma são case-sensitive.

Não utilizar valores como:

`PAID`

se o enum/schema utiliza:

`paid`

Verificar todas as inconsistências desse tipo.

---

# 13. ASAAS

A integração Asaas deve possuir arquitetura preparada para integração real.

O usuário fará posteriormente a configuração da conta/chaves/webhooks reais.

Não bloquear o projeto por ausência das credenciais reais.

Preparar:

- adapter;
- service;
- interfaces;
- criação de cobrança;
- consulta;
- cancelamento;
- identificação;
- customer mapping;
- payment mapping;
- tratamento de erros;
- idempotência.

Não simular uma integração real como se estivesse funcionando.

Distinguir claramente:

- infraestrutura preparada;
- integração configurada;
- integração realmente validada.

---

# 14. WEBHOOKS

Auditar:

- autenticação do webhook;
- validação;
- idempotência;
- eventos duplicados;
- atualização financeira;
- relacionamento com cliente;
- relacionamento com cobrança;
- segurança;
- logs;
- auditoria.

Nunca confiar cegamente no payload externo.

---

# 15. PARCEIROS

Auditar:

- CRUD;
- company isolation;
- validação;
- relacionamentos;
- paginação;
- filtros;
- auditoria.

---

# 16. COMISSÕES

Auditar:

- cálculo;
- status;
- parceiro;
- financeiro;
- empresa;
- regras;
- valores;
- enum;
- auditoria.

Verificar especificamente inconsistências entre Prisma e services.

---

# 17. AUDITORIA

Toda operação sensível deve possuir rastreabilidade adequada.

Verificar:

- usuário;
- empresa;
- ação;
- entidade;
- identificador;
- timestamp;
- contexto relevante.

Não registrar secrets, tokens ou dados sensíveis desnecessários.

---

# 18. BANCO / PRISMA

Auditar:

- schema.prisma;
- migrations;
- índices;
- foreign keys;
- enums;
- unique constraints;
- relações;
- cascade;
- nullable;
- defaults;
- timestamps;
- companyId;
- integridade referencial.

Não executar comandos destrutivos.

PROIBIDO:

- prisma migrate reset
- db reset
- git reset --hard
- git clean -fd
- apagar banco
- apagar dados reais

---

# 19. RLS

Não assumir que RLS existe apenas porque há comentários ou intenção arquitetural.

Verificar migrations e políticas PostgreSQL reais.

Se RLS estiver planejado mas não implementado, classificar corretamente.

Não criar uma falsa conclusão de que o banco está protegido por RLS.

A aplicação também deve manter isolamento multi-tenant independentemente disso.

---

# 20. API

Auditar todas as rotas.

Para cada módulo verificar:

- rota existe;
- rota é registrada;
- prefix correto;
- auth;
- permissionamento;
- schema;
- body;
- params;
- query;
- response;
- status codes;
- erros;
- service;
- repository.

Procurar rotas mortas e módulos não registrados.

---

# 21. HTTP

Tratar adequadamente:

- 400
- 401
- 403
- 404
- 409
- 422
- 500

409 deve ser utilizado para conflitos de negócio quando apropriado.

Não retornar 500 para erro previsível de regra de negócio.

---

# 22. TYPESCRIPT

REGRA:

Não utilizar `any` para esconder problemas.

Remover:

- `any`
- `as any`
- casts desnecessários
- tipos genéricos sem necessidade

Foram identificados anteriormente casos em:

- LoginPage;
- PartnerService;
- CommissionService;
- Contracts.

Verificar novamente no estado atual.

---

# 23. ARQUITETURA

Preservar os padrões existentes.

Preferir:

Route
→ Schema/Validation
→ Service
→ Repository
→ Database

Não colocar regra de negócio complexa dentro das rotas.

Não duplicar regra em múltiplos lugares.

Não criar abstrações desnecessárias.

Não reestruturar o projeto apenas por preferência pessoal.

---

# 24. FRONTEND CONTRACT

O backend deve ser auditado em conjunto com:

`E:\Projetos\locamed-front-end`

Quando uma inconsistência depender do frontend, inspecionar o frontend.

Verificar:

- endpoint;
- método HTTP;
- payload;
- response;
- enum;
- status;
- filtros;
- paginação;
- autenticação;
- mensagens de erro.

Não corrigir apenas um lado quando o contrato exige alteração nos dois.

---

# 25. TESTES

Executar, quando disponíveis:

- npm run typecheck
- npm run lint
- npm run build
- testes automatizados existentes.

Se houver scripts adicionais, identificar e executar os relevantes.

Não afirmar que algo foi testado se não foi realmente executado.

---

# 26. VALIDAÇÃO FINAL

Antes de declarar o backend concluído:

1. verificar todos os módulos;
2. verificar todas as rotas;
3. verificar `app.ts`;
4. verificar auth;
5. verificar multi-tenancy;
6. verificar Prisma;
7. verificar migrations;
8. verificar enums;
9. verificar `any`;
10. verificar contratos frontend/backend;
11. executar typecheck;
12. executar lint;
13. executar build;
14. corrigir erros;
15. repetir até estabilizar.

---

# 27. GIT

O agente pode criar commits locais quando isso fizer sentido para organizar o trabalho.

NÃO fazer push para GitHub.

Push só pode ser realizado quando o usuário solicitar explicitamente.

Nunca commitar:

- `.env`;
- secrets;
- tokens;
- credenciais;
- chaves privadas.

Não apagar histórico.

---

# 28. CRITÉRIO DE CONCLUSÃO

O trabalho só estará concluído quando o backend estiver:

- compilando;
- lintando;
- buildando;
- integrado;
- coerente;
- multi-tenant;
- autenticado;
- autorizado;
- com módulos registrados;
- com regras críticas implementadas;
- sem `any` indevido;
- sem rotas mortas conhecidas;
- sem inconsistências conhecidas entre Prisma e código;
- com contratos frontend/backend coerentes;
- com documentação atualizada quando necessário.

Se alguma dependência externa impedir validação real, marcar explicitamente:

`BLOQUEADO POR DEPENDÊNCIA EXTERNA`

e explicar exatamente o que falta.

---

# 29. RELATÓRIO FINAL

Ao terminar, apresentar:

## Auditoria
- situação encontrada;
- problemas encontrados;
- severidade.

## Corrigido
- correções realizadas.

## Integração
- módulos;
- rotas;
- frontend/backend.

## Banco
- Prisma;
- migrations;
- RLS;
- integridade.

## Segurança
- Auth;
- autorização;
- multi-tenancy;
- webhooks.

## Validação
- typecheck;
- lint;
- build;
- testes.

## Pendências
Somente pendências reais.

Classificar:

- P0 — crítico;
- P1 — alto;
- P2 — médio;
- P3 — baixo;
- BLOQUEADO — dependência externa.

## Arquivos alterados
Listar arquivos relevantes.

## Git
Informar commits locais criados, se houver.

NÃO informar "concluído" enquanto existirem problemas críticos conhecidos.

---

# 30. PRINCÍPIO FINAL

Você não está executando uma tarefa isolada.

Você está finalizando o backend completo do LocaMed.

Pense como engenheiro responsável pelo sistema inteiro.

Audite antes de alterar.

Corrija antes de declarar concluído.

Integre antes de considerar implementado.

Valide antes de considerar pronto.

Não invente resultados.

Não esconda problemas.

Não faça bypass de regras.

Não reduza escopo apenas para terminar mais rápido.

O objetivo é entregar um backend realmente utilizável e consistente com o frontend e com o roadmap completo do LocaMed.