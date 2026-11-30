import { ArrowUpRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { ExampleModel } from './catalog'
import { MODEL_SQUARE_NS } from './copy'
import { PUBLISHED_MODELS } from './published-models'

export function ModelSpecifications(props: {
  model: ExampleModel
  includeUsageGuidance?: boolean
}) {
  const { t } = useTranslation(MODEL_SQUARE_NS)
  const profile = PUBLISHED_MODELS[props.model.id]

  return (
    <div className='model-square-specifications'>
      <dl className='model-square-spec-grid'>
        <div>
          <dt>{t('Parameters')}</dt>
          <dd>{profile.parameters}</dd>
          {profile.active && (
            <dd className='model-square-spec-hint'>
              {t('{{value}} active', { value: profile.active })}
            </dd>
          )}
        </div>
        <div>
          <dt>{t(profile.inputLimit ? 'Input limit' : 'Context window')}</dt>
          <dd>{t('{{value}} tokens', { value: profile.context })}</dd>
          {profile.contextKey && (
            <dd className='model-square-spec-hint'>{t(profile.contextKey)}</dd>
          )}
        </div>
        <div>
          <dt>{t('Weight license')}</dt>
          <dd>
            {profile.licenseHref ? (
              <a href={profile.licenseHref} target='_blank' rel='noreferrer'>
                {profile.license}
                <ArrowUpRight aria-hidden='true' />
              </a>
            ) : (
              profile.license
            )}
          </dd>
        </div>
        {profile.outputLimit && (
          <div>
            <dt>{t('Output limit')}</dt>
            <dd>{t('{{value}} tokens', { value: profile.outputLimit })}</dd>
          </div>
        )}
        {profile.dimensions && (
          <div>
            <dt>{t('Dense vector dimensions')}</dt>
            <dd>{profile.dimensions}</dd>
          </div>
        )}
      </dl>
      {props.includeUsageGuidance && (
        <div className='model-square-guidance'>
          <div>
            <h3>{t('Usage guidance')}</h3>
            <p>{t(profile.guidanceKey)}</p>
          </div>
          <div>
            <h3>{t('Before using')}</h3>
            <p>{t(props.model.reviewKey)}</p>
          </div>
        </div>
      )}
      {profile.specHref && (
        <a
          className='model-square-spec-source'
          href={profile.specHref}
          target='_blank'
          rel='noreferrer'
        >
          {t('Specification source')}
          <ArrowUpRight aria-hidden='true' />
        </a>
      )}
    </div>
  )
}
