import { ImagePlus, Lightbulb } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty'

export function Starter(props: {
  upload: () => void
  fill: (text: string) => void
}) {
  const { t } = useTranslation()
  return (
    <Empty className='ic-starter'>
      <img alt='' src='/visuals/canvas-postcards.svg' draggable={false} />
      <EmptyHeader>
        <EmptyTitle className='text-2xl font-semibold sm:text-3xl'>
          {t('Infinite canvas')}
        </EmptyTitle>
        <EmptyDescription>
          {t('Drop images here or generate images, videos and copy below.')}
        </EmptyDescription>
      </EmptyHeader>
      <div className='flex items-center gap-2'>
        <Button className='ic-primary' size='lg' onClick={props.upload}>
          <ImagePlus />
          {t('Upload images')}
        </Button>
        <Button
          variant='outline'
          size='lg'
          onClick={() =>
            props.fill(
              t(
                'A tiny red cabin beside a winding river, layers of indigo mountains at sunset, warm window light, grainy travel poster illustration'
              )
            )
          }
        >
          <Lightbulb />
          {t('Try a prompt')}
        </Button>
      </div>
    </Empty>
  )
}
