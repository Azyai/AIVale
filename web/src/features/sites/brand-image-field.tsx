/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useQuery } from '@tanstack/react-query'
import { Upload } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useAuthStore } from '@/stores/auth-store'

import { getManagedBrandImage } from './api'
import { checkBrandImage, publishedBrandImage, type ImageSelectionError } from './brand-images'
import type { BrandImageDraft, BrandImageKind, Site } from './types'

function useObjectUrl(blob?: Blob | null): string | undefined {
  const [image, setImage] = useState<{ blob: Blob; src: string }>()
  useEffect(() => {
    if (!blob) return
    const src = URL.createObjectURL(blob)
    setImage({ blob, src })
    return () => URL.revokeObjectURL(src)
  }, [blob])
  return image?.blob === blob ? image?.src : undefined
}

type BrandImageFieldProps = {
  kind: BrandImageKind
  label: string
  published: string
  draft: BrandImageDraft
  managedSite?: Pick<Site, 'id' | 'domain'>
  disabled: boolean
  onChange: (draft: BrandImageDraft) => void
  onCheckingChange: (checking: boolean) => void
}

export function BrandImageField(props: BrandImageFieldProps) {
  const { t } = useTranslation()
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const selection = useRef(0)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<ImageSelectionError>()
  const [failedSrc, setFailedSrc] = useState<string>()
  const userId = useAuthStore((s) => s.auth.user?.id)
  const target = props.managedSite
  const published = publishedBrandImage(props.published, props.kind, target?.domain)
  const query = useQuery({
    queryKey: ['managed-site-image', userId, target?.id, props.kind, published.version],
    queryFn: ({ signal }) => getManagedBrandImage(target!.id, props.kind, published.version!, signal),
    enabled: Boolean(target && published.version),
    gcTime: 0, staleTime: Infinity, retry: false, meta: { errorToast: false },
  })
  const publishedUrl = useObjectUrl(query.data) ?? published.src
  const localUrl = useObjectUrl(props.draft)
  const src = props.draft === undefined ? publishedUrl : localUrl
  const publishedVideo = props.kind === 'login_media' && /\.(mp4|webm)(?:\?|$)/i.test(props.published)
  const errors = {
    format: t('Choose a PNG or JPEG image.'),
    size: t('Choose an image no larger than 2 MiB.'),
    dimensions: t('Resize the image to at most 4096 pixels per side and 4 megapixels in total.'),
    unreadable: t('This image could not be read. Choose another file.'),
  }
  const describedBy = `${id}-limits${error ? ` ${id}-error` : ''}`
  useEffect(() => () => { selection.current++ }, [])

  async function selectFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const attempt = ++selection.current
    setChecking(true)
    props.onCheckingChange(true)
    const issue = await checkBrandImage(file)
    if (selection.current !== attempt) return
    setError(issue)
    if (!issue) props.onChange(file)
    setChecking(false)
    props.onCheckingChange(false)
  }

  let preview
  if (src && src !== failedSrc) {
    preview = props.draft === undefined && publishedVideo ? (
      <video src={src} aria-label={props.label} controls playsInline preload='none' className='max-h-48 rounded-md' onError={() => setFailedSrc(src)} />
    ) : (
      <div className='grid grid-cols-2 overflow-hidden rounded-md border'>
        {(['light', 'dark'] as const).map((surface) => (
          <figure key={surface} className={surface === 'light' ? 'bg-[#F6F7FB] text-[#192037]' : 'bg-[#0B0E1B] text-[#F1F3FA]'}>
            <div className='flex h-20 items-center justify-center px-4 pt-2'>
              <img src={src} alt={props.label} referrerPolicy='no-referrer' className='max-h-full max-w-full object-contain' onError={() => setFailedSrc(src)} />
            </div>
            <figcaption className='px-2 py-1.5 text-center text-xs'>{surface === 'light' ? t('Light background') : t('Dark background')}</figcaption>
          </figure>
        ))}
      </div>
    )
  } else if (props.published && props.draft === undefined) {
    preview = <p className='text-muted-foreground text-sm' role='status'>
      {query.isFetching ? t('Loading preview…') : t('Published preview unavailable')}
      {query.isError && <Button type='button' size='sm' variant='link' onClick={() => void query.refetch()}>{t('Retry')}</Button>}
    </p>
  }

  return (
    <Field aria-labelledby={`${id}-label`} data-invalid={!!error} data-disabled={props.disabled} className='min-w-0'>
      <FieldLabel id={`${id}-label`} htmlFor={id}>{props.label}</FieldLabel>
      {preview}
      {props.draft !== undefined && <div role='status' className='text-muted-foreground flex min-w-0 flex-wrap items-center gap-2 text-sm'>
        {publishedUrl && !publishedVideo && <img src={publishedUrl} alt={t('Published image')} referrerPolicy='no-referrer' className='size-8 rounded border object-contain' />}
        <span className='min-w-0 break-all'>{props.draft ? t('Selected: {{file}}', { file: props.draft.name }) : t('Will be removed on save')}</span>
      </div>}
      <div className='flex flex-wrap items-center gap-2'>
        <Input ref={input} id={id} type='file' accept='image/png,image/jpeg,.png,.jpg,.jpeg' className='hidden' disabled={props.disabled} aria-invalid={!!error} aria-describedby={describedBy} onChange={(event) => void selectFile(event)} />
        <Button type='button' variant='outline' size='sm' disabled={props.disabled} aria-describedby={describedBy} aria-invalid={!!error} onClick={() => input.current?.click()}>
          <Upload aria-hidden='true' data-icon='inline-start' />
          {checking ? t('Checking image…') : (props.draft || props.published ? t('Replace image') : t('Choose image'))}
        </Button>
        {props.draft !== undefined && <Button type='button' size='sm' variant='ghost' disabled={props.disabled} onClick={() => { setError(undefined); props.onChange(undefined) }}>{t('Undo')}</Button>}
        {(props.draft || (props.published && props.draft !== null)) && <Button type='button' size='sm' variant='ghost' disabled={props.disabled} onClick={() => { setError(undefined); props.onChange(props.published ? null : undefined) }}>{t('Remove')}</Button>}
      </div>
      <FieldDescription id={`${id}-limits`} className='text-xs'>{t('PNG or JPEG, up to 2 MiB, 4096 pixels per side and 4 megapixels in total.')}</FieldDescription>
      {error && <FieldError id={`${id}-error`}>{errors[error]}</FieldError>}
    </Field>
  )
}
