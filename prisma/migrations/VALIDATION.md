# Validação das migrations em PostgreSQL descartável

**Status (2026-12-16): 15/15 verificações aprovadas em PostgreSQL real.**
Complementa — não substitui — as verificações estáticas de
`tests/unit/database-migrations.test.ts`.

## Ambiente usado

- Docker Desktop instalado, porém **daemon indisponível** no host; sem `psql`/`pg_ctl`.
- Alternativa real adotada: **PostgreSQL 19** via `embedded-postgres`
  (binários oficiais do PostgreSQL, não emulador), instalado em diretório
  temporário **fora** dos repositórios (`E:\Projetos\locamed\.tmp-pg`).
- Diretório de dados temporário, criado e destruído a cada execução.
- Nenhum banco existente foi acessado, alterado ou removido; nenhuma migration
  foi executada contra produção; nenhum `.env` foi modificado (a URL do banco
  descartável foi passada por variável de ambiente do processo).
- No Windows, o PostgreSQL recusa iniciar com token de administrador; a
  validação foi executada com token restrito (`runas /trustlevel:0x20000`).

## Como reproduzir

```bash
# 1) dependencias em diretorio temporario, fora do repositorio
mkdir E:\Projetos\locamed\.tmp-pg
cd E:\Projetos\locamed\.tmp-pg
#   (package.json com nome valido, sem '.' inicial)
npm install embedded-postgres

# 2) executar o roteiro versionado
cd E:\Projetos\locamed\locamed-backend
set LOCAMED_PG_SCRATCH=E:\Projetos\locamed\.tmp-pg
node scripts/db/validate-migrations.cjs
# Windows com token administrativo:
runas /trustlevel:0x20000 "node scripts\db\validate-migrations.cjs"
```

Artefatos gerados no diretório temporário: `validation.log` (transcrição),
`result.json` (veredito), `A-db-pull.prisma` (introspecção) e `A-diff.sql`
(drift banco × schema).

## Cenário A — banco novo e vazio

Comandos: `prisma migrate deploy`, `migrate status`, `db pull --print`,
`migrate diff --from-url <banco> --to-schema-datamodel prisma/schema.prisma`.

| Verificação | Resultado |
|---|---|
| As 5 migrations aplicam em banco vazio | OK |
| `migrate status` → "Database schema is up to date" | OK |
| Introspecção (`db pull`) executada | OK |
| Drift banco × `schema.prisma` | **Nenhum** (`-- This is an empty migration.`) |
| 5 índices de negócio presentes (incluindo os 4 parciais) | OK |
| Objetos legados vazios removidos pela baseline | OK |
| 16 tabelas (15 do schema + `_prisma_migrations`) e 14 enums | OK |

**Correção encontrada por esta validação:** a baseline criava
`idx_notifications_company_status` com três colunas (`company_id, status,
created_at DESC`), enquanto o schema declara `@@index([company_id, status])`.
O `migrate diff` apontou o drift e o DDL foi corrigido para duas colunas; a
validação foi repetida até o drift zerar.

## Cenário B — schema real já criado por `prisma db push`

Sequência: `db push --skip-generate` → `migrate resolve --applied
20261003000000_init` → `migrate deploy` → `migrate status`.

| Verificação | Resultado |
|---|---|
| `db push` cria o schema real sem histórico de migrations | OK |
| Baseline da init via `migrate resolve` | OK |
| `migrate deploy` defensivo sobre schema existente | OK |
| `migrate status` → "up to date" | OK |

**Achado importante:** sem a tabela `_prisma_migrations`, `migrate deploy`
aborta com **P3005** ("The database schema is not empty"). Isso é comportamento
do Prisma, não defeito do DDL: o `migrate resolve` é obrigatório nesse cenário e
está documentado no `README.md` desta pasta.

## Cenário C — init legada aplicada e com dados

Sequência: cria o banco, aplica o SQL original da init legada, insere uma linha
em `"Company"`, `migrate resolve --applied 20261003000000_init` e
`migrate deploy`.

| Verificação | Resultado |
|---|---|
| Init legada marcada como aplicada (checksum original preservado) | OK |
| `migrate deploy` sobre legado com dados | OK |
| **Nenhuma linha legada excluída** (`count(*) = 1` após o deploy) | OK |
| Schema real (`companies`) criado ao lado do legado preservado | OK |

A baseline emite `NOTICE: Objetos legados preservados: N linha(s)...` e segue
sem apagar nada, deixando a conversão dos dados legados a cargo do proprietário.

## Conclusão

AUD-DB-01 deixa de ser uma verificação apenas estática: o DDL versionado
reproduz o `schema.prisma` em banco vazio, tolera bancos criados por `db push` e
não destrói dados legados.
