import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'

import { imageQuery } from './cloud'

export function CanvasImage(props: {
  userId: number
  asset: string
  alt: string
  className?: string
}) {
  const { t } = useTranslation()
  const { data, isError, refetch } = useQuery(
    imageQuery(props.userId, props.asset)
  )
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (!data) return
    const url = URL.createObjectURL(data)
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [data])
  if (isError) {
    return (
      <Button
        size='sm'
        className='nodrag'
        variant='outline'
        onClick={() => void refetch()}
      >
        {t('Retry')}
      </Button>
    )
  }
  if (!src) return <LoadingState inline size='sm' />
  return (
    <img
      alt={props.alt}
      src={src}
      className={props.className}
      draggable={false}
    />
  )
}
