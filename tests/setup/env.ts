// =============================================================================
// Setup de ambiente para a suite de testes
// =============================================================================
//
// Define variaveis de ambiente ficticias e validas ANTES que qualquer modulo
// da aplicacao seja importado. A validacao de `src/config/env.ts` acontece no
// momento do import e encerra o processo quando falta alguma variavel.
//
// Nenhuma credencial real e usada aqui: os valores apontam para hosts
// inexistentes, portanto nenhum teste pode cobrar, enviar e-mail ou gravar
// dados reais.
// =============================================================================

process.env.NODE_ENV = 'test'
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/locamed_test'
process.env.SUPABASE_URL = 'https://example.supabase.co'
process.env.SUPABASE_ANON_KEY = 'test-anon-key'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key'
process.env.CORS_ORIGINS = 'http://localhost:5173'
process.env.ASAAS_API_URL = 'https://www.asaas.com/api/v3'
process.env.ASAAS_API_KEY = 'test-asaas-key'
process.env.ASAAS_WEBHOOK_TOKEN = 'test-webhook-token'
process.env.SUPABASE_STORAGE_BUCKET = 'documents'
