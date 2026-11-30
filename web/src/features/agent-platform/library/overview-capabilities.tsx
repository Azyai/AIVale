import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  Check,
  FileCheck2,
  FileInput,
  Workflow,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { resourceLabels } from './catalog'
import { resourcePresentation } from './presentation'
import { ResourceIcon } from './resource-icon'

const capabilities = [
  {
    kind: 'skill',
    ground: 'bg-blue-50/70 dark:bg-blue-950/25',
    headline: 'Give your Agent a reusable way to work.',
    description:
      'Skills capture instructions, steps and output requirements in reusable text. Add them to an Agent or a workflow Agent node so recurring tasks follow the same approach.',
    uses: [
      'Structure research, requirements and meeting notes.',
      'Apply consistent review criteria and writing conventions.',
      'Reuse your own expertise without rewriting instructions.',
    ],
    fact: 'Combine up to 4 Skills per Agent.',
    factDetail:
      'Selected Skill instructions become part of the Agent instructions. Model execution uses the configured model and Key.',
    examples: 'Meeting notes · Requirements analysis · Code review',
    scenario: 'Example: turn meeting notes into an action plan',
    input: 'Meeting transcript and the desired report format',
    action:
      'A meeting-note Skill guides the Agent to identify decisions, owners and next steps.',
    output: 'A structured summary with decisions and an action list',
  },
  {
    kind: 'tool',
    ground: 'bg-amber-50/70 dark:bg-amber-950/20',
    headline: 'Make repeatable operations explicit and reliable.',
    description:
      'Tools perform defined text and data transformations. Test a single operation, compose existing steps, then use the saved tool in a workflow.',
    uses: [
      'Clean text with trimming, deduplication and sorting.',
      'Format JSON, convert CSV and handle text encoding.',
      'Chain built-in operations into your own reusable tool.',
    ],
    fact: 'Compose 1–8 built-in steps in a custom tool.',
    factDetail:
      'Built-in text tools run without model or network calls. Text input and output are limited to 32 KiB each.',
    examples: 'Deduplicate lines · Format JSON · CSV to JSON',
    scenario: 'Example: clean a repeated list',
    input: 'alpha\nbeta\nalpha',
    action: 'Deduplicate lines → Sort lines',
    output: 'alpha\nbeta',
  },
  {
    kind: 'mcp',
    ground: 'bg-emerald-50/70 dark:bg-emerald-950/20',
    headline: 'Prepare an authorized connection to an external service.',
    description:
      'MCP templates describe how to connect to a service. Configure the remote endpoint and your own authorization in a workspace, inspect its tool catalog, then call a tool manually.',
    uses: [
      'Discover connection templates for development and collaboration services.',
      'Keep service credentials in your workspace connection.',
      'Inspect discovered tools before making an explicit call.',
    ],
    fact: 'HTTPS connections, with your own authorization.',
    factDetail:
      'A catalog entry is a connection template. Available tools depend on the connected service and the access you grant.',
    examples: 'Context7 · Figma · Linear',
    scenario: 'Example: prepare a design-service connection',
    input: 'A service template and your authorized account',
    action:
      'Configure the connection → Check the tool catalog → Choose a tool to call',
    output: 'The result returned by the authorized service',
  },
] as const

export function ResourceCapabilities() {
  const { t } = useTranslation()
  return (
    <section
      id='resource-categories'
      aria-labelledby='resource-categories-heading'
      className='scroll-mt-28 pt-11 pb-12 sm:pt-16 sm:pb-18'
    >
      <h2
        id='resource-categories-heading'
        className='text-2xl font-semibold tracking-tight sm:text-3xl'
      >
        {t('Three resource types. A clear role for each.')}
      </h2>
      <p className='text-muted-foreground mt-4 max-w-3xl leading-loose'>
        {t(
          'Skills define how to approach a task. Tools perform specific operations. MCP prepares connections to external services. Explore their capabilities and choose what your task needs.'
        )}
      </p>
      <Tabs defaultValue='skill' className='mt-7 gap-0 [overflow-anchor:none]'>
        <TabsList
          aria-label={t('Explore resource types')}
          variant='line'
          className='grid w-full grid-cols-3 gap-1 border-b p-0 group-data-horizontal/tabs:h-auto sm:gap-3'
        >
          {capabilities.map((capability) => (
            <TabsTrigger
              key={capability.kind}
              value={capability.kind}
              className='group-data-[variant=line]/tabs-list:data-active:bg-muted/50 min-h-18 min-w-0 gap-2 rounded-none px-2 py-3 after:bottom-0 motion-reduce:transition-none sm:justify-start sm:px-4'
            >
              <span className='hidden sm:block'>
                <ResourceIcon kind={capability.kind} />
              </span>
              <span className='min-w-0 text-start'>
                <span className='block font-semibold sm:text-base'>
                  {t(resourceLabels[capability.kind])}
                </span>
                <span className='text-muted-foreground mt-0.5 hidden text-xs font-normal whitespace-normal sm:block'>
                  {t(resourcePresentation[capability.kind].role)}
                </span>
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
        {capabilities.map((capability) => (
          <TabsContent
            key={capability.kind}
            value={capability.kind}
            className='pt-8 sm:pt-10'
          >
            <div className='grid items-start gap-7 lg:grid-cols-[1.1fr_1fr] lg:gap-12'>
              <div>
                <h3 className='text-2xl leading-snug font-semibold tracking-tight text-balance'>
                  {t(capability.headline)}
                </h3>
                <p className='text-muted-foreground mt-4 leading-loose'>
                  {t(capability.description)}
                </p>
                <ul className='mt-5 space-y-3'>
                  {capability.uses.map((use) => (
                    <li key={use} className='flex gap-3 leading-relaxed'>
                      <Check
                        className={`mt-0.5 size-4 shrink-0 ${resourcePresentation[capability.kind].color}`}
                        aria-hidden='true'
                      />
                      <span>{t(use)}</span>
                    </li>
                  ))}
                </ul>
                <div className='mt-6 border-t pt-5'>
                  <p className='font-semibold'>{t(capability.fact)}</p>
                  <p className='text-muted-foreground mt-2 text-xs leading-loose'>
                    {t(capability.factDetail)}
                  </p>
                </div>
                <Link
                  to='/resources/$kind'
                  params={{ kind: capability.kind }}
                  className='focus-visible:ring-ring mt-6 inline-flex min-h-11 items-center gap-3 rounded-sm font-semibold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none'
                >
                  {t('Browse {{category}}', {
                    category: t(resourceLabels[capability.kind]),
                  })}
                  <ArrowRight className='size-4' aria-hidden='true' />
                </Link>
              </div>
              <div
                className={`rounded-xl border p-5 sm:p-7 ${capability.ground}`}
              >
                <h4 className='text-base leading-snug font-semibold'>
                  {t(capability.scenario)}
                </h4>
                <p className='text-muted-foreground mt-2 text-xs leading-relaxed'>
                  {t('Usage illustration')}
                </p>
                <dl className='resource-usage-flow mt-5'>
                  <ResourceUsageStep icon={FileInput} label={t('Input')}>
                    {capability.kind === 'tool' ? (
                      <pre>{capability.input}</pre>
                    ) : (
                      t(capability.input)
                    )}
                  </ResourceUsageStep>
                  <ResourceUsageStep icon={Workflow} label={t('How it works')}>
                    {t(capability.action)}
                  </ResourceUsageStep>
                  <ResourceUsageStep icon={FileCheck2} label={t('Output')}>
                    {capability.kind === 'tool' ? (
                      <pre>{capability.output}</pre>
                    ) : (
                      t(capability.output)
                    )}
                  </ResourceUsageStep>
                </dl>
                <div className='mt-7 border-t border-current/10 pt-5'>
                  <p className='text-muted-foreground text-xs'>
                    {t('Typical resources')}
                  </p>
                  <p className='mt-2 text-xs leading-loose'>
                    {t(capability.examples)}
                  </p>
                </div>
              </div>
            </div>
          </TabsContent>
        ))}
      </Tabs>
    </section>
  )
}

function ResourceUsageStep(props: {
  icon: LucideIcon
  label: string
  children: ReactNode
}) {
  const Icon = props.icon
  return (
    <div className='resource-usage-step'>
      <dt className='text-muted-foreground flex items-center gap-2 text-xs font-medium'>
        <Icon size={16} aria-hidden='true' />
        {props.label}
      </dt>
      <dd className='mt-1.5 ps-6 leading-relaxed'>{props.children}</dd>
    </div>
  )
}
