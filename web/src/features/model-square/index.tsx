import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Layers3,
  Search,
} from 'lucide-react'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Pagination,
  PaginationContent,
  PaginationItem,
} from '@/components/ui/pagination'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'

import {
  MODEL_DOMAINS,
  MODELS,
  MODEL_TASKS,
  type ExampleModel,
  type ModelDomain,
  type ModelTask,
} from './catalog'
import { useModelLibraryCatalog, useModelLibraryDomain } from './catalog-state'
import { MODEL_SQUARE_NS } from './copy'
import { PUBLISHED_MODELS } from './published-models'

import '@/features/products/market-layout.css'
import './model-square.css'

export { ModelLibraryDetail } from './workbench'

const tasks = Object.keys(MODEL_TASKS) as ModelTask[]
const providers = [...new Set(MODELS.map((model) => model.provider))].sort()
const PAGE_SIZE = 20

function publishedInputLength(model: ExampleModel): number {
  const value = PUBLISHED_MODELS[model.id].context.replaceAll(',', '')
  return value.endsWith('K') ? Number(value.slice(0, -1)) * 1024 : Number(value)
}

function ModelCard(props: {
  model: ExampleModel
  domain: ModelDomain | 'all'
}) {
  const { t } = useTranslation(MODEL_SQUARE_NS)
  const task = MODEL_TASKS[props.model.task]
  const profile = PUBLISHED_MODELS[props.model.id]
  const Icon = task.icon

  return (
    <article className='model-square-card' data-task={props.model.task}>
      <div className='model-square-card-top'>
        <span className='model-square-task-icon'>
          <Icon aria-hidden='true' />
        </span>
        <div className='model-square-card-labels'>
          {props.model.domain && (
            <span className='model-square-domain-label'>
              {t(MODEL_DOMAINS[props.model.domain].labelKey)}
            </span>
          )}
          <span className='model-square-task-label'>{t(task.labelKey)}</span>
        </div>
      </div>
      <p className='model-square-provider'>{props.model.provider}</p>
      <h2>{props.model.name}</h2>
      <p className='model-square-card-summary'>
        {t(props.model.descriptionKey)}
      </p>
      <dl className='model-square-card-io'>
        <div>
          <dt>{t('Parameters')}</dt>
          <dd>{profile.parameters}</dd>
        </div>
        <div>
          <dt>{t(profile.inputLimit ? 'Input limit' : 'Context window')}</dt>
          <dd>{t('{{value}} tokens', { value: profile.context })}</dd>
        </div>
        <div className='model-square-card-license'>
          <dt>{t('Weight license')}</dt>
          <dd>{profile.license}</dd>
        </div>
      </dl>
      <Link
        to='/products/model-library/models/$modelId'
        params={{ modelId: props.model.id }}
        search={{ domain: props.domain === 'all' ? undefined : props.domain }}
        className={buttonVariants({
          variant: 'ghost',
          className: 'model-square-detail',
        })}
        aria-label={t('View details for {{model}}', {
          model: props.model.name,
        })}
      >
        {t('View details')}
        <ArrowRight aria-hidden='true' />
      </Link>
    </article>
  )
}

function CatalogPagination(props: {
  page: number
  totalPages: number
  onChange: (page: number) => void
}) {
  const { t, i18n } = useTranslation(MODEL_SQUARE_NS)
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  return (
    <Pagination
      className='model-square-pagination'
      aria-label={t('Model catalog pages')}
    >
      <PaginationContent>
        <PaginationItem>
          <Button
            variant='outline'
            size='icon'
            aria-label={t('Previous page')}
            disabled={props.page === 0}
            onClick={() => props.onChange(props.page - 1)}
          >
            <ChevronLeft aria-hidden='true' />
          </Button>
        </PaginationItem>
        <PaginationItem
          className='model-square-page-number'
          aria-current='page'
        >
          {t('Page {{current}} of {{total}}', {
            current: formatNumber(props.page + 1, locale),
            total: formatNumber(props.totalPages, locale),
          })}
        </PaginationItem>
        <PaginationItem>
          <Button
            variant='outline'
            size='icon'
            aria-label={t('Next page')}
            disabled={props.page === props.totalPages - 1}
            onClick={() => props.onChange(props.page + 1)}
          >
            <ChevronRight aria-hidden='true' />
          </Button>
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  )
}

export function ModelLibraryCatalog() {
  const { t, i18n } = useTranslation(MODEL_SQUARE_NS)
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const catalog = useModelLibraryCatalog()
  const { domain, setDomain } = useModelLibraryDomain()
  const catalogHeading = useRef<HTMLHeadingElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const term = catalog.query.trim().normalize('NFKC').toLowerCase()
  const filtersActive =
    Boolean(term) ||
    catalog.task !== 'all' ||
    domain !== 'all' ||
    catalog.provider !== 'all' ||
    catalog.sort !== 'catalog'
  const matches = MODELS.filter((model) => {
    if (catalog.task !== 'all' && model.task !== catalog.task) return false
    if (domain !== 'all' && model.domain !== domain) return false
    if (catalog.provider !== 'all' && model.provider !== catalog.provider) {
      return false
    }
    const fields = [
      model.name,
      model.provider,
      model.id,
      PUBLISHED_MODELS[model.id].license,
      t(model.useKey),
      t(model.descriptionKey),
      t(MODEL_TASKS[model.task].labelKey),
      model.domain ? t(MODEL_DOMAINS[model.domain].labelKey) : '',
    ]
    return fields.some((field) =>
      field.normalize('NFKC').toLowerCase().includes(term)
    )
  })
  if (catalog.sort === 'input-length') {
    matches.sort(
      (left, right) => publishedInputLength(right) - publishedInputLength(left)
    )
  }
  if (catalog.sort === 'name') {
    matches.sort((left, right) => left.name.localeCompare(right.name, locale))
  }
  const providerOptions = [
    { value: 'all', label: t('All publishers') },
    ...providers.map((provider) => ({ value: provider, label: provider })),
  ]
  const domainOptions = [
    { value: 'all' as const, label: t('All domains') },
    ...(Object.keys(MODEL_DOMAINS) as ModelDomain[]).map((value) => ({
      value,
      label: t(MODEL_DOMAINS[value].labelKey),
    })),
  ]
  const sortOptions = [
    { value: 'catalog', label: t('Catalog order') },
    { value: 'name', label: t('Model name A–Z') },
    { value: 'input-length', label: t('Longest input first') },
  ] as const
  const totalPages = Math.ceil(matches.length / PAGE_SIZE)
  const currentPage = Math.min(catalog.page, Math.max(0, totalPages - 1))
  const visibleModels = matches.slice(
    currentPage * PAGE_SIZE,
    (currentPage + 1) * PAGE_SIZE
  )

  function changePage(nextPage: number) {
    catalog.setPage(nextPage)
    catalogHeading.current?.focus({ preventScroll: true })
    catalogHeading.current?.scrollIntoView({ block: 'start' })
  }

  function clearFilters() {
    catalog.clearFilters()
    if (domain !== 'all') setDomain('all')
    searchInput.current?.focus()
  }

  return (
    <div className='model-square'>
      <section
        className='model-square-catalog'
        id='model-catalog'
        aria-labelledby='model-catalog-heading'
      >
        <div className='model-square-width'>
          <header className='model-square-catalog-heading'>
            <div>
              <h1 id='model-catalog-heading' ref={catalogHeading} tabIndex={-1}>
                {t('Model catalog')}
              </h1>
              <p>
                {t(
                  'Filter by task, industry, or publisher. Search names, uses, or weight licenses.'
                )}
              </p>
            </div>
            <div className='model-square-search'>
              <Search aria-hidden='true' />
              <Input
                ref={searchInput}
                type='search'
                aria-label={t('Search models')}
                placeholder={t('Search models, uses, or licenses')}
                value={catalog.query}
                onChange={(event) =>
                  catalog.setQuery(event.currentTarget.value)
                }
              />
            </div>
          </header>
          <div
            className='model-square-filters'
            role='group'
            aria-label={t('Model tasks')}
          >
            <Button
              variant='ghost'
              aria-pressed={catalog.task === 'all'}
              onClick={() => catalog.setTask('all')}
            >
              <Layers3 aria-hidden='true' />
              {t('All models')}
            </Button>
            {tasks.map((key) => {
              const Icon = MODEL_TASKS[key].icon
              return (
                <Button
                  key={key}
                  variant='ghost'
                  aria-pressed={catalog.task === key}
                  onClick={() => catalog.setTask(key)}
                >
                  <Icon aria-hidden='true' />
                  {t(MODEL_TASKS[key].labelKey)}
                </Button>
              )
            })}
          </div>
          <div className='model-square-catalog-toolbar'>
            <div className='model-square-catalog-selects'>
              <Select
                value={domain}
                items={domainOptions}
                onValueChange={(value) => value && setDomain(value)}
              >
                <SelectTrigger
                  className='model-square-catalog-select'
                  aria-label={t('Filter by domain')}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align='start' alignItemWithTrigger={false}>
                  {domainOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={catalog.provider}
                items={providerOptions}
                onValueChange={(value) => value && catalog.setProvider(value)}
              >
                <SelectTrigger
                  className='model-square-catalog-select'
                  aria-label={t('Filter by publisher')}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align='start' alignItemWithTrigger={false}>
                  {providerOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={catalog.sort}
                items={sortOptions}
                onValueChange={(value) => value && catalog.setSort(value)}
              >
                <SelectTrigger
                  className='model-square-catalog-select'
                  aria-label={t('Sort models')}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align='start' alignItemWithTrigger={false}>
                  {sortOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className='model-square-catalog-status'>
              <p role='status'>
                {t('Matching models: {{total}}', {
                  total: formatNumber(matches.length, locale),
                })}
              </p>
              {filtersActive && matches.length > 0 && (
                <Button
                  variant='ghost'
                  className='model-square-clear-filters'
                  onClick={clearFilters}
                >
                  {t('Clear filters')}
                </Button>
              )}
            </div>
          </div>
          {matches.length ? (
            <div
              className='product-market-grid model-square-grid'
              key={currentPage}
            >
              {visibleModels.map((model) => (
                <ModelCard key={model.id} model={model} domain={domain} />
              ))}
            </div>
          ) : (
            <EmptyState
              bordered
              icon={Search}
              title={t('No matching models')}
              description={t('Try a different term or clear the filters.')}
              action={
                <Button variant='outline' onClick={clearFilters}>
                  {t('Clear filters')}
                </Button>
              }
            />
          )}
          {totalPages > 1 && (
            <CatalogPagination
              page={currentPage}
              totalPages={totalPages}
              onChange={changePage}
            />
          )}
        </div>
      </section>
    </div>
  )
}
