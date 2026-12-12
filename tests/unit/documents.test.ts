// =============================================================================
// documents.test.ts — Servico de documentos com Supabase Storage
// =============================================================================
//
// O storage e sempre um dublê injetado: nenhum arquivo e enviado ao Supabase e
// nenhuma credencial real e utilizada nesta suite.
// =============================================================================

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from '@/config/env'
import { DocumentsService, type DocumentStorage } from '@/modules/documents/documents.service'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const DOCUMENT_ID = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'

describe('DocumentsService', () => {
  const upload = vi.fn<DocumentStorage['upload']>()
  const createSignedUrl = vi.fn<DocumentStorage['createSignedUrl']>()
  const exists = vi.fn<DocumentStorage['exists']>()
  const storage: DocumentStorage = { upload, createSignedUrl, exists }

  let service: DocumentsService

  beforeEach(() => {
    vi.clearAllMocks()
    service = new DocumentsService(storage)
    upload.mockResolvedValue(undefined)
    createSignedUrl.mockResolvedValue('https://storage.test/signed/documento')
    exists.mockResolvedValue(true)
  })

  it('envia o documento para um caminho isolado pelo tenant', async () => {
    const result = await service.uploadDocument(COMPANY_ID, {
      fileName: 'contrato.pdf',
      mimeType: 'application/pdf',
      size: 4,
      data: Buffer.from('pdf!'),
    })

    expect(result.fileName).toBe('contrato.pdf')
    expect(result.mimeType).toBe('application/pdf')
    expect(result.size).toBe(4)
    expect(result.path).toBe(`${COMPANY_ID}/${result.id}`)
    expect(result.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(upload).toHaveBeenCalledWith(result.path, Buffer.from('pdf!'), 'application/pdf')
  })

  it('rejeita tipo de arquivo nao permitido sem enviar ao storage', async () => {
    await expect(
      service.uploadDocument(COMPANY_ID, {
        fileName: 'script.sh',
        mimeType: 'application/x-sh',
        size: 2,
        data: Buffer.from('sh'),
      }),
    ).rejects.toMatchObject({ statusCode: 422 })
    expect(upload).not.toHaveBeenCalled()
  })

  it('rejeita arquivo vazio', async () => {
    await expect(
      service.uploadDocument(COMPANY_ID, {
        fileName: 'vazio.pdf',
        mimeType: 'application/pdf',
        size: 0,
        data: Buffer.alloc(0),
      }),
    ).rejects.toMatchObject({ statusCode: 422 })
    expect(upload).not.toHaveBeenCalled()
  })

  it('gera URL assinada de curta duracao somente dentro do tenant', async () => {
    const url = await service.getDownloadUrl(COMPANY_ID, DOCUMENT_ID)

    expect(url).toBe('https://storage.test/signed/documento')
    expect(createSignedUrl).toHaveBeenCalledWith(
      `${COMPANY_ID}/${DOCUMENT_ID}`,
      expect.any(Number),
    )
    const expiresIn = createSignedUrl.mock.calls[0]?.[1] ?? 0
    expect(expiresIn).toBeGreaterThan(0)
    expect(expiresIn).toBeLessThanOrEqual(300)
  })

  it('responde 503 quando o storage nao esta configurado', async () => {
    const previousBucket = env.SUPABASE_STORAGE_BUCKET
    env.SUPABASE_STORAGE_BUCKET = ''
    try {
      await expect(service.getDownloadUrl(COMPANY_ID, DOCUMENT_ID)).rejects.toMatchObject({
        statusCode: 503,
        code: 'STORAGE_NOT_CONFIGURED',
      })
      expect(createSignedUrl).not.toHaveBeenCalled()
    } finally {
      env.SUPABASE_STORAGE_BUCKET = previousBucket
    }
  })

  describe('assertDocumentInCompany', () => {
    it('aceita o caminho de um documento existente do proprio tenant', async () => {
      const path = `${COMPANY_ID}/${DOCUMENT_ID}`

      await expect(service.assertDocumentInCompany(COMPANY_ID, path)).resolves.toBeUndefined()
      expect(exists).toHaveBeenCalledWith(path)
    })

    it('rejeita caminho de outro tenant sem consultar o storage', async () => {
      await expect(
        service.assertDocumentInCompany(
          COMPANY_ID,
          `bb5c5ea1-b3c1-4a0d-a0af-c9b2d4306710/${DOCUMENT_ID}`,
        ),
      ).rejects.toMatchObject({ statusCode: 422 })
      expect(exists).not.toHaveBeenCalled()
    })

    it('rejeita URL arbitraria sem consultar o storage', async () => {
      await expect(
        service.assertDocumentInCompany(
          COMPANY_ID,
          'https://storage.locamed.com/mock-contract.pdf',
        ),
      ).rejects.toMatchObject({ statusCode: 422 })
      expect(exists).not.toHaveBeenCalled()
    })

    it('rejeita documento inexistente no storage', async () => {
      exists.mockResolvedValue(false)

      await expect(
        service.assertDocumentInCompany(COMPANY_ID, `${COMPANY_ID}/${DOCUMENT_ID}`),
      ).rejects.toMatchObject({ statusCode: 422 })
    })
  })
})
