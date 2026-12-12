import { randomUUID } from 'node:crypto'
import { env } from '@/config/env'
import { supabaseAdmin } from '@/config/supabase'
import { AppError, ValidationError } from '@/shared/errors'
import { logger } from '@/shared/utils/logger'

// =============================================================================
// Documents — upload e download de documentos no Supabase Storage
// =============================================================================
//
// Decisao de arquitetura: nenhuma tabela nova foi criada (migrations nao estao
// autorizadas nesta fase). O identificador do documento e o UUID gerado no
// upload e a chave do objeto e sempre `${company_id}/${id}`. Assim o tenant
// fica embutido no caminho: um usuario so consegue assinar URLs dentro do
// prefixo da propria empresa.
//
// A SERVICE_ROLE_KEY so existe no backend e nunca aparece em logs ou respostas.
// O download usa URL assinada de curta duracao em vez de URL publica.
// =============================================================================

export interface DocumentStorage {
  upload(path: string, data: Buffer, mimeType: string): Promise<void>
  createSignedUrl(path: string, expiresInSeconds: number): Promise<string>
  exists(path: string): Promise<boolean>
}

export interface UploadDocumentInput {
  fileName: string
  mimeType: string
  size: number
  data: Buffer
}

export interface DocumentDto {
  id: string
  path: string
  fileName: string
  size: number
  mimeType: string
}

const ALLOWED_MIME_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg'])

// Caminho de documento: `{company_id}/{document_id}`. O prefixo e sempre o
// tenant, de modo que uma referencia de outra empresa nunca e aceita.
const DOCUMENT_PATH_PATTERN =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

// URL assinada curta: suficiente para o navegador iniciar o download.
const SIGNED_URL_TTL_SECONDS = 120

export class SupabaseDocumentStorage implements DocumentStorage {
  private bucket(): ReturnType<typeof supabaseAdmin.storage.from> {
    return supabaseAdmin.storage.from(env.SUPABASE_STORAGE_BUCKET)
  }

  async upload(path: string, data: Buffer, mimeType: string): Promise<void> {
    const { error } = await this.bucket().upload(path, data, {
      contentType: mimeType,
      // Nunca sobrescrever um documento existente.
      upsert: false,
    })
    if (error) {
      // O objeto de erro nao e repassado ao cliente nem logado com o payload.
      logger.error({ path, message: error.message }, 'Falha no upload do documento')
      throw new AppError('Não foi possível enviar o documento.', 502, 'STORAGE_UPLOAD_FAILED')
    }
  }

  async createSignedUrl(path: string, expiresInSeconds: number): Promise<string> {
    const { data, error } = await this.bucket().createSignedUrl(path, expiresInSeconds)
    if (error || !data?.signedUrl) {
      logger.error(
        { path, message: error?.message ?? 'signed url ausente' },
        'Falha ao assinar URL do documento',
      )
      throw new AppError(
        'Não foi possível gerar o link do documento.',
        502,
        'STORAGE_SIGN_FAILED',
      )
    }
    return data.signedUrl
  }

  async exists(path: string): Promise<boolean> {
    const separator = path.lastIndexOf('/')
    const folder = path.slice(0, separator)
    const name = path.slice(separator + 1)

    const { data, error } = await this.bucket().list(folder, { search: name, limit: 10 })
    if (error) {
      logger.error(
        { path, message: error.message },
        'Falha ao consultar documento no storage',
      )
      throw new AppError(
        'Não foi possível consultar o documento.',
        502,
        'STORAGE_LOOKUP_FAILED',
      )
    }

    return (data ?? []).some((file) => file.name === name)
  }
}

export class DocumentsService {
  constructor(private readonly storage: DocumentStorage = new SupabaseDocumentStorage()) {}

  private ensureConfigured(): void {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.SUPABASE_STORAGE_BUCKET) {
      throw new AppError(
        'Armazenamento de documentos não configurado.',
        503,
        'STORAGE_NOT_CONFIGURED',
      )
    }
  }

  async uploadDocument(companyId: string, input: UploadDocumentInput): Promise<DocumentDto> {
    this.ensureConfigured()

    if (!ALLOWED_MIME_TYPES.has(input.mimeType)) {
      throw new ValidationError('Tipo de arquivo não permitido. Use PDF, PNG ou JPG.')
    }
    if (input.size <= 0 || input.data.length === 0) {
      throw new ValidationError('Arquivo vazio.')
    }

    const id = randomUUID()
    const path = `${companyId}/${id}`

    await this.storage.upload(path, input.data, input.mimeType)

    return {
      id,
      path,
      fileName: input.fileName,
      size: input.size,
      mimeType: input.mimeType,
    }
  }

  async getDownloadUrl(companyId: string, id: string): Promise<string> {
    this.ensureConfigured()
    // O prefixo do tenant e sempre o da sessao, nunca o do parametro.
    return this.storage.createSignedUrl(`${companyId}/${id}`, SIGNED_URL_TTL_SECONDS)
  }

  // Garante que a referencia aponte para um documento ja enviado por este
  // tenant: o caminho precisa ter o prefixo da empresa e o objeto precisa
  // existir no bucket.
  async assertDocumentInCompany(companyId: string, reference: string): Promise<void> {
    const match = DOCUMENT_PATH_PATTERN.exec(reference)
    if (!match || match[1] !== companyId) {
      throw new ValidationError(
        'Documento inválido: use o caminho retornado por POST /documents.',
      )
    }

    this.ensureConfigured()

    const found = await this.storage.exists(reference)
    if (!found) {
      throw new ValidationError('Documento não encontrado no armazenamento.')
    }
  }
}
