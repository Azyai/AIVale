import { Check, ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import type { AgentModelOptions } from '../schemas'

export function ModelPickerItem(props: {
  item: AgentModelOptions['items'][number]
  selected: boolean
  disabled: boolean
  onSelect: () => void
}) {
  const { t } = useTranslation()
  const item = props.item
  const reasons = {
    pricing_unconfigured: t(
      'Text channel connected. Configure pricing for this exact model name in AIToken before using it in an Agent.'
    ),
    text_model_required: t(
      'This model serves a specialized task, such as reranking or media generation. Choose a text generation model for the Agent.'
    ),
    route_unavailable: t(
      'No compatible text route is enabled for your current access. Check the channel, model catalog and access group in AIToken.'
    ),
    unavailable: t(
      'Check the text channel, access group and pricing in AIToken.'
    ),
  }
  const summary =
    item.description ||
    t(
      'Connected through AIToken. A detailed model introduction has not been added yet.'
    )
  const content = (
    <>
      <span className='min-w-0 flex-1 space-y-2'>
        <span className='flex flex-wrap items-center gap-x-3 gap-y-1'>
          <span className='text-foreground text-sm font-semibold break-all'>
            {item.model}
          </span>
          {props.selected && (
            <span className='text-primary inline-flex items-center gap-1 text-xs'>
              <Check className='size-3.5' aria-hidden='true' />
              {t('Selected')}
            </span>
          )}
        </span>
        <span
          className='text-muted-foreground line-clamp-2 text-sm leading-6 font-normal break-words whitespace-normal'
          title={summary}
        >
          {summary}
        </span>
        {!item.available && (
          <span className='block text-xs leading-5 font-normal whitespace-normal text-amber-700 dark:text-amber-300'>
            {reasons[item.unavailable_reason ?? 'unavailable']}
          </span>
        )}
      </span>
      {item.available && (
        <ChevronRight
          className='text-muted-foreground mt-1 size-4'
          aria-hidden='true'
        />
      )}
    </>
  )
  if (!item.available) {
    return <div className='flex gap-4 px-3 py-5'>{content}</div>
  }
  return (
    <Button
      type='button'
      variant='ghost'
      aria-label={t('Choose {{model}}', { model: item.model })}
      aria-pressed={props.selected}
      disabled={props.disabled}
      onClick={props.onSelect}
      className={cn(
        'h-auto min-h-24 w-full items-start justify-start gap-4 rounded-md px-3 py-5 text-left',
        props.selected && 'bg-accent/60'
      )}
    >
      {content}
    </Button>
  )
}
