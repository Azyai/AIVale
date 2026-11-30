import { ArrowUpRight, FileText, FolderOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { ExampleModel } from './catalog'
import { MODEL_CARD_NS, MODEL_CARDS } from './model-card-copy'
import { ModelSpecifications } from './model-specifications'

const CONTENTS = [
  { id: 'model-card-overview', label: 'Overview' },
  { id: 'model-card-specifications', label: 'Published specifications' },
  { id: 'model-card-uses', label: 'Uses and limitations' },
  { id: 'model-card-setup', label: 'Preparation and runtime' },
  { id: 'model-card-evaluation', label: 'Evaluation' },
  { id: 'model-card-sources', label: 'Sources and files' },
] as const

export function ModelCard(props: { model: ExampleModel }) {
  const { t } = useTranslation(MODEL_CARD_NS)
  const card = MODEL_CARDS[props.model.id]
  const repository = `https://huggingface.co/${props.model.id}`

  if (!card) {
    return <ModelSpecifications model={props.model} includeUsageGuidance />
  }

  return (
    <div className='model-square-model-card'>
      <nav
        className='model-square-card-contents'
        aria-label={t('Model card contents')}
      >
        <ul>
          {CONTENTS.map((section) => (
            <li key={section.id}>
              <a href={`#${section.id}`}>{t(section.label)}</a>
            </li>
          ))}
        </ul>
      </nav>

      <section
        className='model-square-card-section'
        aria-labelledby='model-card-overview'
      >
        <h2 id='model-card-overview'>{t('Overview')}</h2>
        <p>{t(`${props.model.id}|overview`)}</p>
      </section>
      <section
        className='model-square-card-section'
        aria-labelledby='model-card-specifications'
      >
        <h2 id='model-card-specifications'>{t('Published specifications')}</h2>
        <ModelSpecifications model={props.model} />
      </section>
      <section
        className='model-square-card-section'
        aria-labelledby='model-card-uses'
      >
        <h2 id='model-card-uses'>{t('Uses and limitations')}</h2>
        <div className='model-square-card-columns'>
          <div>
            <h3>{t('Suitable uses')}</h3>
            <p>{t(`${props.model.id}|strengths`)}</p>
          </div>
          <div>
            <h3>{t('Limitations')}</h3>
            <p>{t(`${props.model.id}|limitations`)}</p>
          </div>
        </div>
      </section>
      <section
        className='model-square-card-section'
        aria-labelledby='model-card-setup'
      >
        <h2 id='model-card-setup'>{t('Preparation and runtime')}</h2>
        <div className='model-square-card-columns'>
          <div>
            <h3>{t('Input preparation')}</h3>
            <p>{t(`${props.model.id}|preparation`)}</p>
          </div>
          <div>
            <h3>{t('Inference environment')}</h3>
            <p>{t(`${props.model.id}|runtime`)}</p>
          </div>
        </div>
      </section>
      <section
        className='model-square-card-section'
        aria-labelledby='model-card-evaluation'
      >
        <h2 id='model-card-evaluation'>{t('Evaluation')}</h2>
        <p>{t(`${props.model.id}|evaluation`)}</p>
      </section>
      <section
        className='model-square-card-section'
        aria-labelledby='model-card-sources'
      >
        <h2 id='model-card-sources'>{t('Sources and files')}</h2>
        <ul className='model-square-card-sources'>
          <li>
            <a href={repository} target='_blank' rel='noreferrer'>
              <FileText aria-hidden='true' />
              {t('Publisher model card')}
              <ArrowUpRight aria-hidden='true' />
            </a>
          </li>
          <li>
            <a
              href={`${repository}/tree/main`}
              target='_blank'
              rel='noreferrer'
            >
              <FolderOpen aria-hidden='true' />
              {t('Checkpoint files and revisions')}
              <ArrowUpRight aria-hidden='true' />
            </a>
          </li>
          {card.references.map((reference, index) => (
            <li key={reference.href}>
              <a href={reference.href} target='_blank' rel='noreferrer'>
                <FileText aria-hidden='true' />
                {t(`${props.model.id}|source|${index}`)}
                <ArrowUpRight aria-hidden='true' />
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
