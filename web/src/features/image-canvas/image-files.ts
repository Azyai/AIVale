import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { handleServerError } from '@/lib/handle-server-error'

import { imageQuery } from './cloud'

export const imageTypes = ['image/png', 'image/jpeg', 'image/webp']
export function validImage(file: Blob): boolean {
  return (
    imageTypes.includes(file.type) &&
    file.size > 0 &&
    file.size <= 10 * 1024 * 1024
  )
}

export function asFile(blob: Blob) {
  return new File([blob], `canvas.${blob.type.split('/')[1]}`, {
    type: blob.type,
  })
}

export function downloadImage(blob: Blob) {
  const anchor = document.createElement('a')
  const url = URL.createObjectURL(blob)
  anchor.href = url
  anchor.download = `canvas.${blob.type.split('/')[1]}`
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export function useDownload(userId: number) {
  const { t } = useTranslation()
  const client = useQueryClient()
  return async (asset: string) => {
    try {
      downloadImage(await client.fetchQuery(imageQuery(userId, asset)))
    } catch (error) {
      handleServerError(error, t('Could not load the image.'))
    }
  }
}
