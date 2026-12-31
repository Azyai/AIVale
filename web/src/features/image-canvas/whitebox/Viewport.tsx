import { Crosshair, Eye, Focus, Grid3X3, ImagePlus } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

import { validImage } from '../image-files'
import { ReferenceImage, ReferenceControls } from './Reference'

type Props = {
  reference?: Blob
  referenceAsset?: string
  uploadReference?: (file: File) => Promise<void>
  host: (element: HTMLDivElement | null) => void
  empty: boolean
  grid: boolean
  preview: boolean
  toggleGrid: () => void
  togglePreview: () => void
  fit: (selected: boolean) => void
}

export function Viewport(props: Props) {
  const { t } = useTranslation()
  const [overlay, setOverlay] = useState(true)
  const [opacity, setOpacity] = useState(35)
  const input = useRef<HTMLInputElement>(null)
  const reference =
    props.reference && validImage(props.reference) ? props.reference : null
  return (
    <div className='flex h-[34dvh] min-h-52 min-w-0 shrink-0 flex-col rounded-xl bg-neutral-800 md:h-full md:min-h-0'>
      <div
        ref={props.host}
        role='img'
        aria-label={t('3D white model')}
        className='relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-t-xl'
      >
        {reference && overlay && (
          <ReferenceImage source={reference} opacity={opacity} />
        )}
      </div>
      <div className='flex items-center gap-1 p-1.5 text-neutral-100 md:gap-2'>
        <Button
          variant='ghost'
          size='icon-sm'
          title={t('Hide editing guides')}
          aria-label={t('Hide editing guides')}
          aria-pressed={props.preview}
          className='aria-pressed:bg-white/15'
          onClick={props.togglePreview}
        >
          <Eye />
        </Button>
        <Button
          variant='ghost'
          size='icon-sm'
          title={t('Floor grid')}
          aria-label={t('Floor grid')}
          aria-pressed={props.grid && !props.preview}
          disabled={props.preview}
          onClick={props.toggleGrid}
          className='aria-pressed:bg-white/15'
        >
          <Grid3X3 />
        </Button>
        <Button
          variant='ghost'
          size='icon-sm'
          title={t('Frame all')}
          aria-label={t('Frame all')}
          disabled={props.empty}
          onClick={() => props.fit(false)}
        >
          <Focus />
        </Button>
        <Button
          variant='ghost'
          size='icon-sm'
          title={t('Frame selected')}
          aria-label={t('Frame selected')}
          disabled={props.empty}
          onClick={() => props.fit(true)}
        >
          <Crosshair />
        </Button>
        {reference ? (
          <ReferenceControls
            shown={overlay}
            opacity={opacity}
            toggle={() => setOverlay(!overlay)}
            change={setOpacity}
          />
        ) : (
          <>
            {props.uploadReference && (
              <>
                <Button
                  variant='ghost'
                  size='sm'
                  className='ms-auto'
                  title={t('Upload reference image')}
                  onClick={() => input.current?.click()}
                >
                  <ImagePlus />
                  <span className='hidden sm:inline'>
                    {t('Reference image')}
                  </span>
                </Button>
                <input
                  ref={input}
                  hidden
                  type='file'
                  accept='image/png,image/jpeg,image/webp'
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.target.value = ''
                    if (file) void props.uploadReference?.(file)
                  }}
                />
              </>
            )}
            <span className='ms-auto me-1 text-end text-[11px] leading-tight text-neutral-200'>
              {t('Drag to orbit · Right-drag to pan · Scroll to zoom')}
            </span>
          </>
        )}
      </div>
    </div>
  )
}
