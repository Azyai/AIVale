import { Image } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

// Keep the source pixels out of the WebGL surface and the exported PNG.
export function ReferenceImage(props: { source: Blob; opacity: number }) {
  const { t } = useTranslation()
  const image = useRef<HTMLImageElement>(null)
  const [invalid, setInvalid] = useState(false)
  useEffect(() => {
    const element = image.current
    if (!element) return
    const url = URL.createObjectURL(props.source)
    element.src = url
    setInvalid(false)
    return () => {
      element.removeAttribute('src')
      URL.revokeObjectURL(url)
    }
  }, [props.source])
  return (
    <>
      <img
        ref={image}
        alt=''
        draggable={false}
        onError={() => setInvalid(true)}
        className='pointer-events-none absolute inset-0 z-10 m-auto h-[var(--shot-height)] w-[var(--shot-width)] object-contain select-none'
        style={{ opacity: props.opacity / 100 }}
      />
      {invalid && (
        <span
          role='alert'
          className='bg-background text-destructive pointer-events-none absolute top-2 rounded-md px-2 py-1 text-xs'
        >
          {t('Could not load the image.')}
        </span>
      )}
    </>
  )
}

export function ReferenceControls(props: {
  shown: boolean
  opacity: number
  toggle: () => void
  change: (v: number) => void
}) {
  const { t, i18n } = useTranslation()
  const label = useId()
  return (
    <>
      <Button
        size='icon-sm'
        variant='ghost'
        title={t('Reference image')}
        aria-label={t('Reference image')}
        aria-pressed={props.shown}
        onClick={props.toggle}
        className='aria-pressed:bg-white/15'
      >
        <Image />
      </Button>
      <span id={label} className='sr-only text-xs md:not-sr-only'>
        {t('Reference opacity')}
      </span>
      <Slider
        aria-labelledby={label}
        value={[props.opacity]}
        min={1}
        max={100}
        disabled={!props.shown}
        className='mx-1 max-w-40 min-w-9 flex-1 **:data-[slot=slider-indicator]:bg-violet-400'
        onValueChange={(value) =>
          props.change(typeof value === 'number' ? value : value[0])
        }
      />
      <span className='w-9 shrink-0 text-end text-xs tabular-nums'>
        {formatNumber(
          props.opacity,
          toIntlLocale(i18n.resolvedLanguage || i18n.language)
        )}
        %
      </span>
    </>
  )
}
