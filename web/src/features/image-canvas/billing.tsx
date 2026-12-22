import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Coins } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { ModelPriceCell } from '@/features/pricing/components/model-price-cell'
import { useStatus } from '@/hooks/use-status'

import {
  applicablePrice,
  operation,
  stepInputs,
  resolveVideo,
  type Options,
  type Plan,
} from './workflow'

export function Billing({
  plan,
  options,
  review,
}: {
  plan: Plan
  options: Options
  review?: { close: () => void; run: () => void; disabled: boolean }
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const { status } = useStatus()
  const key = options.keys.find((item) => item.id === plan.keyId)
  return (
    <>
      {!review && (
        <Button
          variant='ghost'
          size='sm'
          className='ic-cost'
          aria-label={t('AIToken billing')}
          onClick={() => setOpen(true)}
        >
          <Coins /> <span>AIToken</span>
        </Button>
      )}
      <Dialog
        open={!!review || open}
        onOpenChange={(next) => {
          if (review && !next) review.close()
          else setOpen(next)
        }}
        title={t('AIToken billing')}
        description={t(
          'Each model call uses the selected personal Key. The canvas and workflow add no extra fee.'
        )}
        footer={
          review ? (
            <>
              <Button variant='outline' onClick={review.close}>
                {t('Cancel')}
              </Button>
              <Button disabled={review.disabled} onClick={review.run}>
                {t('Confirm and run')} · {plan.steps.length}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant='outline'
                render={
                  <Link
                    to='/usage-logs/$section'
                    params={{ section: 'task' }}
                    target='_blank'
                    rel='noopener'
                  />
                }
              >
                {t('Task Logs')}
                <ArrowUpRight />
              </Button>
              <Button
                render={
                  <Link
                    to='/usage-logs/$section'
                    params={{ section: 'common' }}
                    target='_blank'
                    rel='noopener'
                  />
                }
              >
                {t('Usage Logs')}
                <ArrowUpRight />
              </Button>
            </>
          )
        }
      >
        <p className='mb-3 text-sm font-medium'>
          {key?.name} · {options.selectedGroup ?? t('Automatic group')}
        </p>
        <ol className='divide-y border-y'>
          {plan.steps.map((step, index) => {
            const price = applicablePrice(step, options)
            const { images, videos, videoUrl } = stepInputs(plan, step)
            const clips = videos.length + Number(!!videoUrl)
            const video = step.kind === 'video' ? resolveVideo(step) : undefined
            return (
              <li key={step.id} className='space-y-2 py-3'>
                <div className='flex flex-wrap items-center justify-between gap-1 text-sm font-semibold'>
                  {index + 1} ·{' '}
                  {operation(step, !!images, videoUrl || videos[0]?.source)}
                  {step.model && (
                    <Link
                      className='text-primary flex min-w-0 items-center gap-1 font-medium hover:underline'
                      to='/pricing/$modelId'
                      params={{ modelId: step.model }}
                      target='_blank'
                      rel='noopener'
                    >
                      <span className='truncate'>{step.model}</span>
                      <ArrowUpRight size={14} />
                    </Link>
                  )}
                </div>
                {(images > 0 || clips > 0) && (
                  <div className='text-muted-foreground flex gap-3 text-xs'>
                    {images > 0 && (
                      <span>
                        {t('Reference image')} × {images}
                      </span>
                    )}
                    {clips > 0 && (
                      <span>
                        {t('Full video')} × {clips}
                      </span>
                    )}
                  </div>
                )}
                {review && (
                  <p className='text-muted-foreground truncate text-xs'>
                    {video && (
                      <span>
                        {video.resolution} · {video.seconds}
                        {t('s')} · {video.ratio}　
                      </span>
                    )}
                    {step.prompt || t('Use connected text')}
                  </p>
                )}
                {price &&
                (!price.video_pricing ||
                  price.video_pricing.tiers.length > 0) ? (
                  <ModelPriceCell
                    model={price}
                    options={{
                      selectedGroup: options.selectedGroup,
                      priceRate:
                        typeof status?.price === 'number'
                          ? status.price
                          : undefined,
                      usdExchangeRate:
                        typeof status?.usd_exchange_rate === 'number'
                          ? status.usd_exchange_rate
                          : undefined,
                    }}
                  />
                ) : (
                  <p className='text-muted-foreground text-sm'>
                    {t('Price unavailable')}
                  </p>
                )}
                {step.kind === 'scene' && (
                  <p className='text-muted-foreground text-xs'>
                    {t(
                      'One model request creates an editable scene. Adjusting the pose, camera and rendering again are free. A model response that cannot be used may still incur charges.'
                    )}
                  </p>
                )}
                {step.kind === 'video' && (
                  <p className='text-muted-foreground text-xs'>
                    {price?.video_pricing
                      ? t(
                          'A fixed video tier covers one generation, including references.'
                        )
                      : t(
                          'Video jobs reserve quota at submission. References can affect the reserve and the final usage.'
                        )}
                  </p>
                )}
              </li>
            )
          })}
        </ol>
        <p className='text-muted-foreground mt-4 text-xs leading-relaxed'>
          {t(
            'Catalog rates are shown for reference. Final charges depend on the selected channel, group and usage. Completed steps remain billable if a later step fails.'
          )}
        </p>
      </Dialog>
    </>
  )
}
