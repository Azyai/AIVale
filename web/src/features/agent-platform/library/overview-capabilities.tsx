import { Link } from '@tanstack/react-router'
import { ArrowRight, BookOpen, Check, Plug, Wrench } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

const capabilities = [
  {
    kind: 'skill',
    title: 'Skills',
    role: 'Reusable methods',
    icon: BookOpen,
    color: 'text-blue-700 dark:text-blue-300',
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
    title: 'Tools',
    role: 'Precise operations',
    icon: Wrench,
    color: 'text-amber-800 dark:text-amber-300',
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
    title: 'MCP',
    role: 'Service connections',
    icon: Plug,
    color: 'text-emerald-800 dark:text-emerald-300',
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
      className='scroll-mt-28 border-t pt-10 pb-12 sm:pt-12 sm:pb-16'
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
      <Tabs defaultValue='skill' className='mt-8 gap-0 [overflow-anchor:none]'>
        <TabsList
          aria-label={t('Explore resource types')}
          variant='line'
          className='grid w-full grid-cols-3 gap-2 border-b p-0 group-data-horizontal/tabs:h-auto'
        >
          {capabilities.map((capability) => {
            const Icon = capability.icon
            return (
              <TabsTrigger
                key={capability.kind}
                value={capability.kind}
                className='data-active:bg-muted/30 min-h-24 flex-col gap-1.5 rounded-none px-2 py-4 after:bottom-0'
              >
                <span className='flex items-center gap-2 text-lg font-semibold'>
                  <Icon
                    className={`size-5 ${capability.color}`}
                    aria-hidden='true'
                  />
                  {capability.title}
                </span>
                <span className='text-muted-foreground text-xs font-normal sm:text-sm'>
                  {t(capability.role)}
                </span>
              </TabsTrigger>
            )
          })}
        </TabsList>
        {capabilities.map((capability) => (
          <TabsContent
            key={capability.kind}
            value={capability.kind}
            className='pt-8 sm:pt-10'
          >
            <div className='grid gap-8 lg:grid-cols-[1.1fr_1fr] lg:gap-12'>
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
                        className={`mt-0.5 size-4 shrink-0 ${capability.color}`}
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
                  {t('Browse {{category}}', { category: capability.title })}
                  <ArrowRight className='size-4' aria-hidden='true' />
                </Link>
              </div>
              <div className={`rounded-xl p-6 sm:p-8 ${capability.ground}`}>
                <h4 className='text-base font-semibold'>
                  {t(capability.scenario)}
                </h4>
                <p className='text-muted-foreground mt-2 text-xs leading-relaxed'>
                  {t('Usage illustration')}
                </p>
                <dl className='mt-6 space-y-5'>
                  <div>
                    <dt className='text-muted-foreground text-xs font-medium'>
                      {t('Input')}
                    </dt>
                    <dd className='mt-2 leading-relaxed'>
                      {capability.kind === 'tool' ? (
                        <pre className='font-mono text-sm'>
                          {capability.input}
                        </pre>
                      ) : (
                        t(capability.input)
                      )}
                    </dd>
                  </div>
                  <div className='border-y border-current/10 py-5'>
                    <dt className='text-muted-foreground text-xs font-medium'>
                      {t('How it works')}
                    </dt>
                    <dd className='mt-2 leading-loose'>
                      {t(capability.action)}
                    </dd>
                  </div>
                  <div>
                    <dt className='text-muted-foreground text-xs font-medium'>
                      {t('Output')}
                    </dt>
                    <dd className='mt-2 leading-relaxed font-medium'>
                      {capability.kind === 'tool' ? (
                        <pre className='font-mono text-sm'>
                          {capability.output}
                        </pre>
                      ) : (
                        t(capability.output)
                      )}
                    </dd>
                  </div>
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
