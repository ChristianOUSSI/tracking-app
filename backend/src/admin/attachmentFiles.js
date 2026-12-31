import { resolve } from 'node:path'

export const ATTACHMENT_DIRECTORY = resolve(process.env.ATTACHMENT_DIRECTORY || 'data/attachments')
export const ATTACHMENT_BUCKET = 'atlas-private'
const STORED_NAME_PATTERN = /^[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/

export function getAttachmentPath(attachment, directory = ATTACHMENT_DIRECTORY) {
  if (!STORED_NAME_PATTERN.test(attachment?.storedName || '')) {
    throw new Error('Stored attachment name is invalid.')
  }
  return resolve(directory, attachment.storedName)
}

export function sendAttachmentFile(res, next, attachment, { directory = ATTACHMENT_DIRECTORY, inline = false } = {}) {
  const fallbackName = attachment.fileName.replace(/["\\\r\n]/g, '_').replace(/[^\x20-\x7E]/g, '_')
  const encodedName = encodeURIComponent(attachment.fileName)
  res.setHeader('Content-Type', attachment.mediaType)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
  )
  res.sendFile(getAttachmentPath(attachment, directory), (error) => {
    if (error) next(error)
  })
}

export async function createSignedAttachmentUrl(client, attachment, {
  expiresIn = 300,
  download = false,
} = {}) {
  const { data, error } = await client.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUrl(attachment.storedName, expiresIn, download ? { download: attachment.fileName } : {})
  if (error) throw new Error(`Impossible de créer le lien du document: ${error.message}`)
  return data.signedUrl
}
