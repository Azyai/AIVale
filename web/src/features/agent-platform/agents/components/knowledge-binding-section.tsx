import { useState, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'

import { AgentKnowledgeField } from './knowledge-field'

export function KnowledgeBindingSection(
  props: ComponentProps<typeof AgentKnowledgeField>
) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(props.value.length > 0)
  return (
    <Collapsible open={open || props.invalid} onOpenChange={setOpen}>
      <CollapsibleTrigger render={<Button type='button' variant='outline' />}>
        {t('Knowledge bases')}
        {props.value.length > 0 && (
          <span className='text-muted-foreground'>
            {t('{{count}} selected', { count: props.value.length })}
          </span>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className='mt-4'>
        <AgentKnowledgeField {...props} />
      </CollapsibleContent>
    </Collapsible>
  )
}
