import { ArrowUpRight, Boxes, CircuitBoard, Cpu, Gauge } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export function ComputeSelectionGuide() {
  const { t } = useTranslation()
  const dimensions = [
    {
      icon: Cpu,
      title: t('Peak compute and precision'),
      detail: t(
        'Compare TFLOPS or TOPS only at the same precision and sparsity. FP32, BF16, FP16, and INT8 measure different operations or precision levels.'
      ),
    },
    {
      icon: CircuitBoard,
      title: t('Memory capacity'),
      detail: t(
        'A 7B model needs roughly 14 GB for BF16 weights alone. Leave room for the runtime, attention cache, and training state as applicable.'
      ),
    },
    {
      icon: Gauge,
      title: t('Memory bandwidth'),
      detail: t(
        'Bandwidth measures how quickly data moves between memory and the processor. It matters when generation repeatedly reads model weights or a large attention cache.'
      ),
    },
    {
      icon: Boxes,
      title: t('Multi-card interconnect'),
      detail: t(
        'When a model is split across cards, communication affects performance. Check the server topology, interconnect, and parallel strategy together.'
      ),
    },
  ]
  const scenarios = [
    {
      id: 'training',
      label: t('Training and fine-tuning'),
      detail: t(
        'Start with the model version, sequence length, and training method. LoRA and full-parameter training have different memory requirements, even on the same model.'
      ),
      measure: t(
        'Check peak memory, training tokens per second, and scaling across cards.'
      ),
    },
    {
      id: 'inference',
      label: t('Online and batch inference'),
      detail: t(
        'For a chat service, estimate prompt length and concurrent requests. For offline jobs, estimate the number of documents or tokens and the time available.'
      ),
      measure: t(
        'Measure time to first token and throughput for interactive service. For batch jobs, measure items completed per hour.'
      ),
    },
    {
      id: 'creative',
      label: t('Image and video workloads'),
      detail: t(
        'Choose the rendering or generation pipeline first. Output resolution, frame count, and simultaneous jobs determine the memory and runtime you need.'
      ),
      measure: t(
        'Compare peak memory, time per image or clip, and the supported operators or encoders.'
      ),
    },
  ]

  return (
    <section
      id='compute-selection-guide'
      aria-labelledby='compute-selection-heading'
      className='scroll-mt-24 py-12 sm:py-16 md:scroll-mt-32'
    >
      <div className='grid gap-7 xl:grid-cols-[1fr_0.85fr] xl:gap-12'>
        <div>
          <h2
            id='compute-selection-heading'
            className='text-2xl font-semibold tracking-tight sm:text-3xl'
          >
            {t('How to choose compute resources')}
          </h2>
          <dl className='border-border mt-5 divide-y border-y'>
            {dimensions.map((dimension) => (
              <div
                key={dimension.title}
                className='grid gap-2 py-4 sm:grid-cols-[minmax(9rem,0.5fr)_minmax(0,1fr)] sm:gap-5'
              >
                <dt className='flex items-start gap-2.5 font-medium'>
                  <dimension.icon
                    aria-hidden='true'
                    className='text-primary mt-0.5 size-4 shrink-0'
                  />
                  {dimension.title}
                </dt>
                <dd className='text-muted-foreground text-sm leading-relaxed'>
                  {dimension.detail}
                </dd>
              </div>
            ))}
          </dl>
          <a
            href='https://docs.nvidia.com/cuda/cuda-c-best-practices-guide/index.html#bandwidth'
            target='_blank'
            rel='noreferrer'
            className='text-primary mt-3 inline-flex min-h-11 items-center gap-2 text-sm underline-offset-4 hover:underline'
          >
            {t('Bandwidth measurement guide')}{' '}
            <ArrowUpRight aria-hidden='true' className='size-4' />
          </a>
        </div>

        <div className='border-border bg-card min-w-0 rounded-2xl border p-5 sm:p-7'>
          <h3 className='text-lg font-semibold'>
            {t('Size the workload first')}
          </h3>
          <Tabs defaultValue='training' className='mt-3'>
            <TabsList
              variant='line'
              aria-label={t('Workload planning')}
              className='flex h-auto! w-full flex-wrap justify-start'
            >
              {scenarios.map((scenario) => (
                <TabsTrigger
                  key={scenario.id}
                  value={scenario.id}
                  className='min-h-11 flex-none whitespace-normal'
                >
                  {scenario.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {scenarios.map((scenario) => (
              <TabsContent
                key={scenario.id}
                value={scenario.id}
                className='min-w-0 pt-3'
              >
                <p className='text-muted-foreground text-sm leading-relaxed'>
                  {scenario.detail}
                </p>
                <p className='mt-3 text-sm leading-relaxed font-medium'>
                  {scenario.measure}
                </p>
              </TabsContent>
            ))}
          </Tabs>
          <div className='border-border mt-5 border-t pt-4'>
            <h4 className='text-sm font-semibold'>
              {t('Match the software environment')}
            </h4>
            <p className='text-muted-foreground mt-2 text-sm leading-relaxed'>
              {t(
                'Confirm framework, driver, and operator support for the exact version you plan to run. NVIDIA uses CUDA, Huawei Ascend uses CANN, and Cambricon uses its MLU software stack.'
              )}
            </p>
          </div>
        </div>
      </div>
      <div className='border-border bg-muted/55 mt-7 grid gap-2 rounded-xl border px-5 py-4 sm:grid-cols-[minmax(10rem,0.4fr)_1fr] sm:gap-6'>
        <h3 className='font-semibold'>
          {t('Prepare for offline consultation')}
        </h3>
        <p className='text-muted-foreground text-sm leading-relaxed'>
          {t(
            'Bring the model and framework versions, target concurrency, runtime, and storage requirements. Confirm card model, topology, delivery, and price through offline consultation.'
          )}
        </p>
      </div>
    </section>
  )
}
