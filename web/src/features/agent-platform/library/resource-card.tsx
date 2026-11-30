import { ArrowRight, Globe, Lock } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

import type { UserResource } from './api'
import { ResourceIcon } from './resource-icon'

export function ResourceCard(props: {
  item: UserResource
  panelId?: string
  onOpen: (trigger: HTMLButtonElement) => void
}) {
  const { t } = useTranslation()
  const official = props.item.origin === 'official'
  const privateResource = props.item.visibility === 'private'

  return (
    <Button
      variant='ghost'
      className='resource-row'
      aria-expanded={Boolean(props.panelId)}
      aria-controls={props.panelId}
      onClick={(event) => props.onOpen(event.currentTarget)}
    >
      <span className='resource-card-title'>
        <ResourceIcon kind={props.item.kind} size='lg' />
        <strong>{official ? t(props.item.name) : props.item.name}</strong>
      </span>
      <small className='resource-card-description'>
        {official ? t(props.item.description) : props.item.description}
      </small>
      <span className='resource-card-publisher'>
        <Badge variant={official ? 'secondary' : 'outline'}>
          {t(official ? 'Official resources' : 'Community uploads')}
        </Badge>
        <span>{props.item.publisher}</span>
      </span>
      <span className='resource-card-footer'>
        <span className='resource-state'>
          {privateResource ? (
            <Lock aria-hidden='true' />
          ) : (
            <Globe aria-hidden='true' />
          )}
          {t(privateResource ? 'Private' : 'Public')}
        </span>
        <span className='resource-card-action'>
          {t('View details')}
          <ArrowRight aria-hidden='true' />
        </span>
      </span>
    </Button>
  )
}
