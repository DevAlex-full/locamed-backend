/**
 * Validacao das migrations em PostgreSQL REAL e descartavel (AUD-DB-01).
 *
 * Sobe uma instancia temporaria (binarios do `embedded-postgres`), aplica as
 * migrations do repositorio em tres cenarios e encerra a instancia ao final.
 * NENHUM banco existente e tocado: todas as URLs apontam para a instancia
 * descartavel criada pelo proprio script.
 *
 * Pre-requisitos (fora do repositorio, para nao poluir as dependencias da app):
 *
 *   mkdir .tmp-pg && cd .tmp-pg
 *   npm init -y                      # nome do pacote nao pode comecar com '.'
 *   npm install embedded-postgres    # traz tambem o driver `pg`
 *
 * Execucao (a partir do diretorio do backend):
 *
 *   set LOCAMED_PG_SCRATCH=E:\Projetos\locamed\.tmp-pg
 *   node scripts/db/validate-migrations.cjs
 *
 * No Windows, o PostgreSQL recusa iniciar com token de administrador. Nesse
 * caso, execute o mesmo script com token restrito:
 *
 *   runas /trustlevel:0x20000 "node scripts\db\validate-migrations.cjs"
 *
 * Artefatos (logs, introspeccao e result.json) ficam em LOCAMED_PG_SCRATCH,
 * nunca dentro do repositorio.
 */
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const BACKEND = path.resolve(__dirname, '..', '..')
const SCRATCH = process.env.LOCAMED_PG_SCRATCH
if (!SCRATCH) {
  console.error('Defina LOCAMED_PG_SCRATCH com o diretorio temporario que contem embedded-postgres.')
  process.exit(1)
}

const { Client } = require(path.join(SCRATCH, 'node_modules', 'pg'))
const EmbeddedPostgres = require(path.join(SCRATCH, 'node_modules', 'embedded-postgres')).default

const DATA_DIR = path.join(SCRATCH, 'pgdata')
const PORT = Number(process.env.LOCAMED_PG_PORT ?? 55432)
const url = (db) => `postgresql://postgres:postgres@localhost:${PORT}/${db}`
const results = []
const transcript = []
const originalLog = console.log.bind(console)
console.log = (...args) => {
  const line = args.join(' ')
  transcript.push(line)
  originalLog(line)
}

function record(name, ok, detail) {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

function prisma(args, database, input) {
  const result = spawnSync('npx', ['prisma', ...args], {
    cwd: BACKEND,
    env: { ...process.env, DATABASE_URL: url(database) },
    shell: true,
    encoding: 'utf8',
    input,
    maxBuffer: 32 * 1024 * 1024,
  })
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim()
  console.log(`\n$ npx prisma ${args.join(' ')}  [db=${database}] (exit ${result.status})\n${output}`)
  return { status: result.status, output }
}

async function query(database, sql) {
  const client = new Client({ connectionString: url(database) })
  await client.connect()
  try {
    return await client.query(sql)
  } finally {
    await client.end()
  }
}

async function main() {
  const pg = new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    port: PORT,
    user: 'postgres',
    password: 'postgres',
    persistent: false,
  })

  try {
    console.log('> initdb + start (PostgreSQL descartavel)')
    await pg.initialise()
    await pg.start()

    // ---------------------------------------------------------------- A
    console.log('\n===== CENARIO A: banco novo e vazio =====')
    const deployA = prisma(['migrate', 'deploy'], 'locamed_validation')
    record('A: migrate deploy em banco vazio', deployA.status === 0 && /All migrations have been successfully applied/.test(deployA.output))

    const statusA = prisma(['migrate', 'status'], 'locamed_validation')
    record('A: migrate status = up to date', statusA.status === 0 && /Database schema is up to date/.test(statusA.output))

    const pullA = prisma(['db', 'pull', '--print'], 'locamed_validation')
    fs.writeFileSync(path.join(SCRATCH, 'A-db-pull.prisma'), pullA.output, 'utf8')
    record('A: db pull (introspeccao) executado', pullA.status === 0)

    const diffA = prisma(
      ['migrate', 'diff', '--from-url', url('locamed_validation'), '--to-schema-datamodel', 'prisma/schema.prisma', '--script'],
      'locamed_validation',
    )
    fs.writeFileSync(path.join(SCRATCH, 'A-diff.sql'), diffA.output, 'utf8')
    // Drift esperado: NENHUM. O banco construido pelas migrations deve ser
    // identico ao schema.prisma (os indices parciais de negocio, que o Prisma
    // nao expressa, sao verificados separadamente abaixo).
    const unexpected = diffA.output
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !s.startsWith('--'))
    record('A: sem drift entre banco migrado e schema.prisma', unexpected.length === 0, unexpected.join(' | ').slice(0, 800))

    const businessIndexes = await query(
      'locamed_validation',
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname IN (
         'uq_financial_active_charge_reservation', 'uq_commissions_reservation',
         'uq_partners_referral_code_active', 'uq_clients_company_cpf_active',
         'uq_chairs_company_code_active') ORDER BY indexname`,
    )
    record(
      'A: 5 indices de negocio (inclui parciais) presentes no banco',
      businessIndexes.rows.length === 5,
      businessIndexes.rows.map((r) => r.indexname).join(', '),
    )

    const legacyDropped = await query('locamed_validation', `SELECT to_regclass('"Company"') AS legacy_company`)
    record('A: objetos legados vazios removidos', legacyDropped.rows[0].legacy_company === null)

    const tables = await query(
      'locamed_validation',
      `SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
    )
    const enums = await query('locamed_validation', `SELECT count(*)::int AS n FROM pg_type WHERE typtype = 'e'`)
    record('A: 16 tabelas (15 do schema + _prisma_migrations) e 14 enums', tables.rows[0].n === 16 && enums.rows[0].n === 14, `tabelas=${tables.rows[0].n}, enums=${enums.rows[0].n}`)

    // ---------------------------------------------------------------- B
    console.log('\n===== CENARIO B: schema real ja criado por db push =====')
    await query('postgres', 'CREATE DATABASE locamed_dbpush')
    const pushB = prisma(['db', 'push', '--skip-generate'], 'locamed_dbpush')
    record('B: db push cria o schema real sem historico de migrations', pushB.status === 0)

    // Sem _prisma_migrations, o Prisma recusa deploy em banco nao vazio (P3005).
    // O procedimento documentado para esse caso e o baseline via `resolve`.
    const resolveB = prisma(['migrate', 'resolve', '--applied', '20261003000000_init'], 'locamed_dbpush')
    record('B: baseline da init legada via migrate resolve (P3005)', resolveB.status === 0)

    const deployB = prisma(['migrate', 'deploy'], 'locamed_dbpush')
    record('B: migrate deploy defensivo nao falha sobre schema existente', deployB.status === 0)

    const statusB = prisma(['migrate', 'status'], 'locamed_dbpush')
    record('B: migrate status = up to date', statusB.status === 0 && /Database schema is up to date/.test(statusB.output))

    // ---------------------------------------------------------------- C
    console.log('\n===== CENARIO C: init legada aplicada COM dados =====')
    await query('postgres', 'CREATE DATABASE locamed_legacy')
    const legacySql = fs.readFileSync(
      path.join(BACKEND, 'prisma', 'migrations', '20261003000000_init', 'migration.sql'),
      'utf8',
    )
    await query('locamed_legacy', legacySql)
    await query('locamed_legacy', `INSERT INTO "Company" ("id", "name", "slug") VALUES ('legacy-1', 'Empresa Legada', 'legacy-1')`)

    const resolveC = prisma(['migrate', 'resolve', '--applied', '20261003000000_init'], 'locamed_legacy')
    record('C: init legada marcada como aplicada (checksum original)', resolveC.status === 0)

    const deployC = prisma(['migrate', 'deploy'], 'locamed_legacy')
    record('C: migrate deploy sobre legado com dados', deployC.status === 0)

    const preserved = await query('locamed_legacy', `SELECT count(*)::int AS n FROM "Company"`)
    record('C: dados legados preservados (nenhuma linha excluida)', preserved.rows[0].n === 1)

    const newSchema = await query('locamed_legacy', `SELECT to_regclass('companies') AS companies`)
    record('C: schema real criado ao lado do legado preservado', newSchema.rows[0].companies === 'companies')
  } catch (error) {
    console.error('> FALHA:', error)
    record('execucao sem excecao', false, String(error && error.message ? error.message : error))
  } finally {
    try {
      await pg.stop()
    } catch (stopError) {
      console.error('> erro ao encerrar:', stopError?.message ?? stopError)
    }
    const failed = results.filter((r) => !r.ok)
    fs.writeFileSync(path.join(SCRATCH, 'validation.log'), transcript.join('\n'), 'utf8')
    fs.writeFileSync(
      path.join(SCRATCH, 'result.json'),
      JSON.stringify({ total: results.length, failed: failed.length, results }, null, 2),
      'utf8',
    )
    console.log(`\n> ${results.length - failed.length}/${results.length} verificacoes aprovadas`)
    process.exitCode = failed.length === 0 ? 0 : 1
  }
}

main()
