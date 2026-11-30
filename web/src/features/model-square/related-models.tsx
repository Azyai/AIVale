import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { buttonVariants } from '@/components/ui/button'

import type { ExampleModel, ModelDomain } from './catalog'
import { MODEL_SQUARE_NS } from './copy'
import { PUBLISHED_MODELS } from './published-models'

export function RelatedModels(props: {
  models: readonly ExampleModel[]
  catalogDomain?: ModelDomain
}) {
  const { t } = useTranslation(MODEL_SQUARE_NS)

  return (
    <section
      className='model-square-related'
      id='related-models'
      aria-labelledby='related-models-heading'
    >
      <div className='model-square-related-heading'>
        <h2 id='related-models-heading'>{t('Related models')}</h2>
        <Link
          to='/products/model-library/catalog'
          search={{ domain: props.catalogDomain }}
          className={buttonVariants({
            variant: 'ghost',
            className: 'model-square-related-browse',
          })}
        >
          {t('Browse models')}
          <ArrowRight aria-hidden='true' />
        </Link>
      </div>
      <ul className='model-square-related-list'>
        {props.models.map((model) => (
          <li key={model.id}>
            <Link
              to='/products/model-library/models/$modelId'
              params={{ modelId: model.id }}
              search={{ domain: props.catalogDomain }}
              className='model-square-related-model'
              aria-label={t('View details for {{model}}', {
                model: model.name,
              })}
            >
              <span className='model-square-related-provider'>
                {model.provider}
              </span>
              <h3>{model.name}</h3>
              <p>{t(model.useKey)}</p>
              <dl className='model-square-related-spec'>
                <dt>{t('Parameters')}</dt>
                <dd>{PUBLISHED_MODELS[model.id].parameters}</dd>
              </dl>
              <ArrowRight
                aria-hidden='true'
                className='model-square-related-arrow'
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
