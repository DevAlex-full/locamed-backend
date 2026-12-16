import { createClient } from '@supabase/supabase-js'
import { env } from '@/config/env'

// =============================================================================
// Provedor de recuperacao de senha — Supabase Auth
// =============================================================================
//
// Usa a ANON KEY (chave publica): o e-mail de recuperacao e enviado pelo
// proprio Supabase Auth. Nenhuma credencial real e registrada no codigo e o
// cliente e criado sem sessao persistida (o servidor e stateless).
// =============================================================================

export interface PasswordRecoveryProvider {
  sendRecoveryEmail(email: string, redirectTo: string): Promise<void>
}

export class SupabasePasswordRecoveryProvider implements PasswordRecoveryProvider {
  private readonly client = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })

  async sendRecoveryEmail(email: string, redirectTo: string): Promise<void> {
    const { error } = await this.client.auth.resetPasswordForEmail(email, { redirectTo })

    if (error) {
      throw new Error(`Falha ao solicitar recuperacao de senha: ${error.message}`)
    }
  }
}
