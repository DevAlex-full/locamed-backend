import { type FastifyPluginCallback } from 'fastify'
import { z } from 'zod'
import { authenticate } from '@/shared/middleware/authenticate'
import { authorize } from '@/shared/middleware/authorize'
import { UserRoles } from '@/shared/types/common'
import { ValidationError } from '@/shared/errors'
import { sendCreated } from '@/shared/utils/response'
import { DocumentsService } from './documents.service'

const documentIdParamsSchema = z.object({
  id: z.string().uuid('Documento invalido'),
})

const documentRoles = [UserRoles.ADMIN, UserRoles.SUPER_ADMIN, UserRoles.OPERATOR]

export const documentRoutes: FastifyPluginCallback = (app, _opts, done) => {
  const service = new DocumentsService()

  // Upload multipart no campo `file`. O tamanho maximo (5MB) e o numero de
  // arquivos sao limitados pelo plugin multipart registrado em app.ts.
  app.post(
    '/',
    {
      preHandler: [authenticate, authorize(documentRoles)],
      schema: {
        tags: ['Documents'],
        summary: 'Enviar documento',
        security: [{ BearerAuth: [] }],
        consumes: ['multipart/form-data'],
      },
    },
    async (request, reply) => {
      const file = await request.file()
      if (!file) {
        throw new ValidationError('Arquivo é obrigatório.')
      }

      const data = await file.toBuffer()

      const result = await service.uploadDocument(request.user!.companyId, {
        fileName: file.filename,
        mimeType: file.mimetype,
        size: data.length,
        data,
      })

      return sendCreated(reply, result, 'Documento enviado com sucesso.')
    },
  )

  // Download por URL assinada de curta duracao: o arquivo nunca fica publico.
  app.get(
    '/:id/download',
    {
      preHandler: [authenticate, authorize(documentRoles)],
      schema: {
        tags: ['Documents'],
        summary: 'Baixar documento',
        security: [{ BearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const { id } = documentIdParamsSchema.parse(request.params)

      const url = await service.getDownloadUrl(request.user!.companyId, id)

      return reply.redirect(url, 302)
    },
  )

  done()
}
