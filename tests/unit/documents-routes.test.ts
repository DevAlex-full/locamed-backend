// =============================================================================
// documents-routes.test.ts — Rotas de upload e download de documentos
// =============================================================================

import Fastify, { type FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const COMPANY_ID = 'aa5c5ea1-b3c1-4a0d-a0af-c9b2d4306710'
const DOCUMENT_ID = '9bc4d3a2-47a1-4c7f-b83a-e72b18ef01c5'

const mocks = vi.hoisted(() => ({
  uploadDocument: vi.fn(),
  getDownloadUrl: vi.fn(),
}))

vi.mock('@/modules/documents/documents.service', () => ({
  DocumentsService: class {
    uploadDocument = mocks.uploadDocument
    getDownloadUrl = mocks.getDownloadUrl
  },
}))

vi.mock('@/shared/middleware/authenticate', () => ({
  authenticate: (
    request: { headers: { authorization?: string }; user?: unknown },
    reply: { status: (code: number) => { send: (body: unknown) => unknown } },
  ): Promise<unknown> => {
    if (!request.headers.authorization) {
      return Promise.resolve(
        reply.status(401).send({
          success: false,
          error: 'UNAUTHORIZED',
          message: 'Token não fornecido',
        }),
      )
    }
    request.user = {
      id: 'user-1',
      companyId: COMPANY_ID,
      role: 'admin',
      email: 'test@example.com',
    }
    return Promise.resolve()
  },
}))

import { documentRoutes } from '@/modules/documents/documents.routes'
import { errorHandlerPlugin } from '@/shared/plugins/error-handler'
import { multipartPlugin } from '@/shared/plugins/multipart'

function multipartBody(
  fileName: string,
  mimeType: string,
  content: string,
): { payload: Buffer; headers: Record<string, string> } {
  const boundary = '----locamedtestboundary'
  const head =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n` +
    `${content}\r\n` +
    `--${boundary}--\r\n`

  return {
    payload: Buffer.from(head, 'utf-8'),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  }
}

describe('rotas de documentos', () => {
  let app: FastifyInstance

  beforeAll(async () => {
    app = Fastify()
    await app.register(errorHandlerPlugin)
    await app.register(multipartPlugin)
    await app.register(documentRoutes, { prefix: '/documents' })
    await app.ready()
  })

  afterAll(async () => {
    await app.close()
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('exige autenticacao no upload', async () => {
    const { payload, headers } = multipartBody('contrato.pdf', 'application/pdf', 'pdf')

    const response = await app.inject({
      method: 'POST',
      url: '/documents',
      headers,
      payload,
    })

    expect(response.statusCode).toBe(401)
    expect(mocks.uploadDocument).not.toHaveBeenCalled()
  })

  it('envia o arquivo e devolve id, caminho, nome, tamanho e tipo', async () => {
    mocks.uploadDocument.mockResolvedValue({
      id: DOCUMENT_ID,
      path: `${COMPANY_ID}/${DOCUMENT_ID}`,
      fileName: 'contrato.pdf',
      size: 4,
      mimeType: 'application/pdf',
    })

    const { payload, headers } = multipartBody('contrato.pdf', 'application/pdf', 'pdf!')

    const response = await app.inject({
      method: 'POST',
      url: '/documents',
      headers: { ...headers, authorization: 'Bearer token' },
      payload,
    })

    expect(response.statusCode).toBe(201)
    expect(mocks.uploadDocument).toHaveBeenCalledWith(
      COMPANY_ID,
      expect.objectContaining({
        fileName: 'contrato.pdf',
        mimeType: 'application/pdf',
        data: Buffer.from('pdf!'),
      }),
    )
    const body: {
      success: boolean
      data: { id: string; path: string; fileName: string; size: number; mimeType: string }
    } = response.json()
    expect(body.success).toBe(true)
    expect(body.data.id).toBe(DOCUMENT_ID)
    expect(body.data.path).toBe(`${COMPANY_ID}/${DOCUMENT_ID}`)
    expect(body.data.fileName).toBe('contrato.pdf')
    expect(body.data.size).toBe(4)
    expect(body.data.mimeType).toBe('application/pdf')
  })

  it('rejeita requisicao sem arquivo', async () => {
    const boundary = '----locamedtestboundary'
    const response = await app.inject({
      method: 'POST',
      url: '/documents',
      headers: {
        authorization: 'Bearer token',
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="fileName"\r\n\r\nsem arquivo\r\n--${boundary}--\r\n`,
        'utf-8',
      ),
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.uploadDocument).not.toHaveBeenCalled()
  })

  it('redireciona para a URL assinada no download', async () => {
    mocks.getDownloadUrl.mockResolvedValue('https://storage.test/signed/documento')

    const response = await app.inject({
      method: 'GET',
      url: `/documents/${DOCUMENT_ID}/download`,
      headers: { authorization: 'Bearer token' },
    })

    expect(response.statusCode).toBe(302)
    expect(response.headers.location).toBe('https://storage.test/signed/documento')
    expect(mocks.getDownloadUrl).toHaveBeenCalledWith(COMPANY_ID, DOCUMENT_ID)
  })

  it('exige autenticacao no download', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/documents/${DOCUMENT_ID}/download`,
    })

    expect(response.statusCode).toBe(401)
    expect(mocks.getDownloadUrl).not.toHaveBeenCalled()
  })

  it('rejeita identificador de documento invalido', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/documents/nao-e-uuid/download',
      headers: { authorization: 'Bearer token' },
    })

    expect(response.statusCode).toBe(422)
    expect(mocks.getDownloadUrl).not.toHaveBeenCalled()
  })
})
