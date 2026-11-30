import { ArrowRight, CirclePause, Play, Terminal, Unplug } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import type { ComputeAccelerator } from './compute-market-data'
import type { ComputeConfiguration } from './compute-market-settings'

const lifecycle = [
  {
    id: 'delivery',
    labelKey: 'Instance delivery',
    descriptionKey:
      'After delivery, open the instance details for JupyterLab or SSH access.',
    icon: Terminal,
  },
  {
    id: 'stop',
    labelKey: 'Instance stop',
    descriptionKey:
      'Stop the instance to pause its workload. Check the rental terms for storage retention.',
    icon: CirclePause,
  },
  {
    id: 'start',
    labelKey: 'Instance startup',
    descriptionKey:
      'Start a stopped instance and reconnect to the runtime environment when it is ready.',
    icon: Play,
  },
  {
    id: 'release',
    labelKey: 'Instance release',
    descriptionKey:
      'Export required files and checkpoints before releasing the instance and returning the accelerator resources.',
    icon: Unplug,
  },
] as const

export function ComputeInstancePreview(props: {
  accelerator: ComputeAccelerator
  configuration: ComputeConfiguration
  onBack: () => void
}) {
  const { t } = useTranslation()

  return (
    <div className='mt-4'>
      <dl className='bg-muted/45 grid gap-4 rounded-xl p-4 text-sm sm:grid-cols-2'>
        <div>
          <dt className='text-muted-foreground'>{t('Accelerator')}</dt>
          <dd className='mt-1 font-medium'>
            {t('{{name}} × {{count}}', {
              name: props.accelerator.name,
              count: props.configuration.cards,
            })}
          </dd>
        </div>
        <div>
          <dt className='text-muted-foreground'>{t('Runtime image')}</dt>
          <dd className='mt-1 font-medium'>{props.configuration.image}</dd>
        </div>
      </dl>

      <Tabs defaultValue='delivery' className='mt-5'>
        <TabsList
          aria-label={t('Instance management steps')}
          className='grid h-auto! w-full grid-cols-2 gap-1 p-1 md:grid-cols-4'
        >
          {lifecycle.map((step) => (
            <TabsTrigger
              key={step.id}
              value={step.id}
              className='min-h-11 justify-center px-2 text-center whitespace-normal'
            >
              {t(step.labelKey)}
            </TabsTrigger>
          ))}
        </TabsList>
        {lifecycle.map((step) => (
          <TabsContent
            key={step.id}
            value={step.id}
            className='border-border flex min-h-24 items-start gap-3 rounded-xl border p-4'
          >
            <step.icon
              className='text-primary mt-0.5 size-5 shrink-0'
              aria-hidden='true'
            />
            <p className='text-muted-foreground leading-6'>
              {t(step.descriptionKey)}
            </p>
          </TabsContent>
        ))}
      </Tabs>

      <div className='border-border mt-5 flex justify-end border-t pt-4'>
        <Button
          type='button'
          variant='outline'
          className='min-h-11 px-3.5'
          onClick={props.onBack}
        >
          {t('Browse more configurations')}
          <ArrowRight aria-hidden='true' />
        </Button>
      </div>
    </div>
  )
}
