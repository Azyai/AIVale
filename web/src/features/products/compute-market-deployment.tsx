import { ArrowUpRight, Boxes, Terminal } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import {
  ASCEND_DEPLOYMENT_STEPS,
  ASCEND_INSTALLATION,
  ASCEND_MODEL_MATRIX,
  HUAWEI_DEPLOYMENT,
  STRATA_BENCHMARK,
  STRATA_DEPLOYMENT_STEPS,
  STRATA_MODEL_GUIDE,
  STRATA_PROJECT,
  getAscendDeployment,
} from './compute-market-deployment-data'
import { ComputeDetailLink } from './compute-market-efficiency'
import type { ComputeProfileId } from './compute-market-performance'

export function ComputeAscendDeployment(props: { id: ComputeProfileId }) {
  const { t } = useTranslation()
  const deployment = getAscendDeployment(props.id)
  if (!deployment) return null

  return (
    <section
      aria-labelledby='compute-cann-deployment'
      className='border-primary/20 bg-card space-y-5 rounded-xl border p-4 sm:p-6'
    >
      <div>
        <div className='flex items-center gap-2.5'>
          <Boxes aria-hidden='true' className='text-primary size-5 shrink-0' />
          <h3
            id='compute-cann-deployment'
            className='text-lg font-semibold tracking-tight'
          >
            {t('Ascend CANN deployment')}
          </h3>
        </div>
        <p className='text-muted-foreground mt-2 max-w-3xl text-sm leading-6'>
          {t(deployment.scopeKey)}
        </p>
      </div>
      {deployment.hdk && (
        <dl className='bg-muted/45 grid gap-4 rounded-lg p-4 text-sm sm:grid-cols-2'>
          <div>
            <dt className='text-muted-foreground text-xs'>
              {t('Version set')}
            </dt>
            <dd className='mt-1 font-semibold break-words'>
              CANN Toolkit / Ops / NNAL 9.2.1 · vLLM Ascend 0.30.0
            </dd>
            <dd className='text-muted-foreground mt-1 text-xs break-words'>
              PyTorch 2.10.0 · TorchNPU 2.10.0.post7 · Python 3.12
            </dd>
          </div>
          <div>
            <dt className='text-muted-foreground text-xs'>
              {t('Host driver and firmware')}
            </dt>
            <dd className='mt-1 font-semibold'>Ascend HDK {deployment.hdk}</dd>
          </div>
          {deployment.image && (
            <div className='sm:col-span-2'>
              <dt className='text-muted-foreground text-xs'>
                {t('Board-specific container image')}
              </dt>
              <dd className='mt-1'>
                <code className='text-xs break-all'>{deployment.image}</code>
              </dd>
            </div>
          )}
        </dl>
      )}

      <div>
        <h4 className='text-sm font-semibold'>
          {t('Documented model configurations')}
        </h4>
        <ul className='border-border divide-border mt-2 divide-y border-y'>
          {deployment.examples.map((model) => (
            <li
              key={model.name}
              className='grid gap-0.5 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)] sm:items-center sm:gap-4'
            >
              <a
                href={model.url}
                target='_blank'
                rel='noreferrer'
                className='text-primary focus-visible:ring-ring flex min-h-11 min-w-0 items-center gap-1.5 rounded-md pr-1 text-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none'
              >
                <span className='min-w-0 break-words'>{model.name}</span>
                <ArrowUpRight aria-hidden='true' className='size-4 shrink-0' />
              </a>
              <p className='text-muted-foreground text-sm leading-6'>
                {t(model.recipeKey)}
              </p>
            </li>
          ))}
        </ul>
      </div>
      <DeploymentSteps steps={ASCEND_DEPLOYMENT_STEPS} />
      {deployment.hdk && <AscendLocalCommands />}
      <div className='flex flex-wrap gap-x-4 gap-y-1'>
        {deployment.hdk && (
          <>
            <ComputeDetailLink
              href={ASCEND_INSTALLATION}
              label={t('vLLM Ascend installation')}
            />
            <ComputeDetailLink
              href={ASCEND_MODEL_MATRIX}
              label={t('Release model compatibility matrix')}
            />
          </>
        )}
        <ComputeDetailLink
          href={HUAWEI_DEPLOYMENT}
          label={t('Huawei model deployment guide')}
        />
      </div>
    </section>
  )
}

function AscendLocalCommands() {
  const { t } = useTranslation()

  return (
    <div className='border-border bg-muted/35 rounded-lg border p-4'>
      <h4 className='text-sm font-semibold'>
        {t('Validate Qwen3-0.6B locally')}
      </h4>
      <p className='text-muted-foreground mt-2 max-w-3xl text-sm leading-6'>
        {t(
          'In the board-specific container, verify TorchNPU and then start the model bound to loopback.'
        )}
      </p>
      <pre className='bg-background mt-2 rounded-md p-3 text-xs leading-6 break-words whitespace-pre-wrap'>
        <code>
          {
            'python -c "import torch, torch_npu; print(torch.npu.is_available())"\nVLLM_WORKER_MULTIPROC_METHOD=spawn vllm serve Qwen/Qwen3-0.6B --host 127.0.0.1'
          }
        </code>
      </pre>
      <p className='text-muted-foreground mt-3 max-w-3xl text-sm leading-6'>
        {t(
          'Once the server starts, check registration in another terminal in the same container. Verify one nonempty completion before increasing concurrency.'
        )}
      </p>
      <pre className='bg-background mt-2 rounded-md p-3 text-xs leading-6 break-words whitespace-pre-wrap'>
        <code>curl --fail http://127.0.0.1:8000/v1/models</code>
      </pre>
    </div>
  )
}

const strataRows = [
  { key: 'Single RTX 3090 · Strata 0.1.13', prompt: 1361, output: 46.2 },
  { key: 'Dual RTX 3090 + NVLink · SF3.7 fork', prompt: 3231, output: 113 },
]

export function ComputeStrataDeployment() {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  return (
    <section
      aria-labelledby='compute-strata-deployment'
      className='border-primary/20 bg-card space-y-5 rounded-xl border p-4 sm:p-6'
    >
      <div>
        <div className='flex items-center gap-2.5'>
          <Terminal
            aria-hidden='true'
            className='text-primary size-5 shrink-0'
          />
          <h3
            id='compute-strata-deployment'
            className='text-lg font-semibold tracking-tight'
          >
            {t('Strata on RTX 3090')}
          </h3>
        </div>
        <p className='text-muted-foreground mt-2 max-w-3xl text-sm leading-6'>
          {t(
            'Strata is an open-source local inference engine. The upstream project documents RTX 30-series GPUs and model packs including Qwen3.8-Flash-Next and Qwen3.6-35B-A3B.'
          )}
        </p>
      </div>
      <DeploymentSteps steps={STRATA_DEPLOYMENT_STEPS} />
      <div className='border-border bg-muted/30 rounded-lg border p-3 sm:p-4'>
        <h4 id='compute-strata-measurements' className='text-sm font-semibold'>
          {t('Reported measurements')}
        </h4>
        <table
          aria-labelledby='compute-strata-measurements'
          className='mt-3 w-full table-fixed text-left text-xs sm:text-sm'
        >
          <thead className='border-border text-muted-foreground border-b'>
            <tr>
              <th scope='col' className='w-[47%] px-1 py-2 font-medium sm:px-2'>
                {t('External benchmark setup')}
              </th>
              <th scope='col' className='px-1 py-2 font-medium sm:px-2'>
                {t('Prompt processing')}
              </th>
              <th scope='col' className='px-1 py-2 font-medium sm:px-2'>
                {t('Output generation')}
              </th>
            </tr>
          </thead>
          <tbody className='divide-border divide-y'>
            {strataRows.map((row) => (
              <tr key={row.key}>
                <th
                  scope='row'
                  className='px-1 py-2 font-medium break-words sm:px-2'
                >
                  {t(row.key)}
                </th>
                <td className='px-1 py-2 font-medium tabular-nums sm:px-2'>
                  {formatNumber(row.prompt, locale)} tok/s
                </td>
                <td className='px-1 py-2 font-medium tabular-nums sm:px-2'>
                  {formatNumber(row.output, locale)} tok/s
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className='text-muted-foreground mt-3 max-w-3xl text-xs leading-5'>
          {t(
            'Qwen3.8-Flash-Next IQ3_S, 32K input, 262K context limit, greedy decoding, median of three runs. The publisher used Ryzen 9 3950X, 121 GB RAM and CUDA 13. The two rows also use different software builds.'
          )}
        </p>
        <ComputeDetailLink
          href={STRATA_BENCHMARK}
          label={t('3090 measurement source')}
        />
      </div>
      <div className='flex flex-wrap gap-x-4 gap-y-1'>
        <ComputeDetailLink
          href={STRATA_PROJECT}
          label={t('Strata upstream and installation')}
        />
        <ComputeDetailLink
          href={STRATA_MODEL_GUIDE}
          label={t('Strata model sizing guide')}
        />
      </div>
    </section>
  )
}

function DeploymentSteps(props: {
  steps: readonly { titleKey: string; bodyKey: string }[]
}) {
  const { t } = useTranslation()

  return (
    <div>
      <h4 className='text-sm font-semibold'>{t('Deployment steps')}</h4>
      <ol className='mt-3 space-y-4'>
        {props.steps.map((step, index) => (
          <li key={step.titleKey} className='flex min-w-0 items-start gap-3'>
            <span
              aria-hidden='true'
              className='bg-primary/12 text-primary flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums'
            >
              {index + 1}
            </span>
            <div className='min-w-0'>
              <p className='text-sm font-semibold'>{t(step.titleKey)}</p>
              <p className='text-muted-foreground mt-1 max-w-3xl text-sm leading-6'>
                {t(step.bodyKey)}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
