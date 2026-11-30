import { Link, useSearch } from '@tanstack/react-router'
import {
  ArrowDown,
  ArrowLeft,
  ChevronUp,
  ExternalLink,
  Eye,
  Terminal,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button, buttonVariants } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import {
  MODELS,
  MODEL_TASKS,
  makeRequestBody,
  modelEndpoint,
  type ExampleModel,
  type RequestAttachment,
} from './catalog'
import { MODEL_SQUARE_NS } from './copy'
import { ModelCard } from './model-card'
import { PUBLISHED_MODELS } from './published-models'
import { RelatedModels } from './related-models'

import './detail-navigation.css'

function AttachmentPreview(props: { attachment: RequestAttachment }) {
  const { t } = useTranslation(MODEL_SQUARE_NS)
  return (
    <figure className='model-square-attachment'>
      <figcaption>{t(props.attachment.captionKey)}</figcaption>
      <dl>
        {props.attachment.rows.map(([label, value]) => (
          <div key={label}>
            <dt>{t(label)}</dt>
            <dd>{t(value)}</dd>
          </div>
        ))}
      </dl>
    </figure>
  )
}

function ExampleRequest(props: { model: ExampleModel }) {
  const { t } = useTranslation(MODEL_SQUARE_NS)
  const [showResponse, setShowResponse] = useState(false)
  const responseId = useId()

  return (
    <>
      <div className='model-square-example-header'>
        <h3>{t(props.model.scenarioKey)}</h3>
      </div>
      <div className='model-square-example-io'>
        <div>
          <h4>{t('Example input')}</h4>
          <p>{t(props.model.promptKey)}</p>
          {props.model.attachment && (
            <AttachmentPreview attachment={props.model.attachment} />
          )}
        </div>
        <div
          className='model-square-result'
          id={responseId}
          aria-live='polite'
          aria-atomic='true'
        >
          <h4>{t('Response example')}</h4>
          {showResponse ? (
            <>
              <p>{t(props.model.resultKey)}</p>
              {props.model.task === 'embedding' && (
                <small>{t('This response shows a shortened vector.')}</small>
              )}
            </>
          ) : (
            <p className='model-square-result-placeholder'>
              {t('View the response to see what the result looks like.')}
            </p>
          )}
        </div>
      </div>
      <div className='model-square-response-actions'>
        <Button
          className='model-square-primary'
          onClick={() => setShowResponse(!showResponse)}
          aria-expanded={showResponse}
          aria-controls={responseId}
        >
          {showResponse ? (
            <ChevronUp aria-hidden='true' />
          ) : (
            <Eye aria-hidden='true' />
          )}
          {t(showResponse ? 'Hide response' : 'View response')}
        </Button>
      </div>
    </>
  )
}

function ApiIntegration(props: { model: ExampleModel }) {
  const { t } = useTranslation(MODEL_SQUARE_NS)
  const body = makeRequestBody(props.model, t(props.model.promptKey))
  const steps = [
    [
      'Choose a serving environment',
      'Confirm your inference provider or local runtime supports the published checkpoint and its input types.',
    ],
    [
      'Confirm the model ID',
      'Use the model ID and context limits reported by your inference service.',
    ],
    [
      'Use the service’s request format',
      'For an OpenAI-compatible service, fill in its endpoint and authentication and adapt the JSON below.',
    ],
  ]

  return (
    <div className='model-square-api'>
      <ol>
        {steps.map(([title, text]) => (
          <li key={title}>
            <h3>{t(title)}</h3>
            <p>{t(text)}</p>
          </li>
        ))}
      </ol>
      <figure className='model-square-code'>
        <figcaption>
          <div>
            <span>
              <Terminal aria-hidden='true' />
              {t('Example JSON body')}
            </span>
            <code>POST {modelEndpoint(props.model)}</code>
          </div>
          <CopyButton value={body} aria-label={t('Copy request body')} />
        </figcaption>
        <pre>
          <code>{body}</code>
        </pre>
      </figure>
      <p className='model-square-api-note'>
        {t(
          'The request body uses the publisher’s repository ID. Use your inference service’s model ID if it differs.'
        )}
      </p>
      {props.model.attachment && (
        <p className='model-square-api-note'>
          {t(
            'Replace the image URL with an address that your model service can access.'
          )}
        </p>
      )}
    </div>
  )
}

export function ModelLibraryDetail(props: { model: ExampleModel }) {
  const { t } = useTranslation(MODEL_SQUARE_NS)
  const domain = useSearch({ strict: false, select: (search) => search.domain })
  const task = MODEL_TASKS[props.model.task]
  const profile = PUBLISHED_MODELS[props.model.id]
  const Icon = task.icon
  const heading = useRef<HTMLHeadingElement>(null)
  const modelDomain = props.model.domain
  const relatedModels = MODELS.filter(
    (model) =>
      model.id !== props.model.id &&
      (model.task === props.model.task ||
        (modelDomain && model.domain === modelDomain))
  )
    .sort(
      (left, right) =>
        Number(right.domain === modelDomain) -
        Number(left.domain === modelDomain)
    )
    .slice(0, 3)

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [props.model.id])

  return (
    <article
      className='model-square model-square-detail-page'
      aria-labelledby='model-library-detail-title'
    >
      <header className='model-square-detail-hero' data-task={props.model.task}>
        <div className='model-square-width'>
          <div className='model-square-detail-navigation'>
            <Link
              to='/products/model-library/catalog'
              search={{ domain }}
              className={buttonVariants({
                variant: 'ghost',
                className: 'model-square-back',
              })}
            >
              <ArrowLeft aria-hidden='true' />
              {t('Back to model catalog')}
            </Link>
            {relatedModels.length > 0 && (
              <a
                href='#related-models'
                className={buttonVariants({
                  variant: 'ghost',
                  className: 'model-square-related-jump',
                })}
              >
                {t('Related models')}
                <ArrowDown aria-hidden='true' />
              </a>
            )}
          </div>
          <div className='model-square-detail-overview'>
            <div className='model-square-detail-identity'>
              <span className='model-square-task-icon'>
                <Icon aria-hidden='true' />
              </span>
              <div>
                <p className='model-square-detail-provider'>
                  {props.model.provider}
                  <span className='model-square-task-label'>
                    {t(task.labelKey)}
                  </span>
                </p>
                <h1 id='model-library-detail-title' ref={heading} tabIndex={-1}>
                  {props.model.name}
                </h1>
                <p className='model-square-detail-description'>
                  {t(props.model.descriptionKey)}
                </p>
              </div>
            </div>
            <div className='model-square-detail-source'>
              <p>{t('Publisher repository')}</p>
              <code>{props.model.id}</code>
              <a
                href={`https://huggingface.co/${props.model.id}`}
                target='_blank'
                rel='noreferrer'
                className={buttonVariants({ variant: 'outline' })}
              >
                {t('Official model card')} <ExternalLink aria-hidden='true' />
              </a>
            </div>
          </div>
        </div>
      </header>
      <div className='model-square-detail-body model-square-width'>
        <div className='model-square-workbench-frame'>
          <aside
            className='model-square-profile'
            aria-labelledby='model-square-capabilities'
          >
            <div className='model-square-profile-details'>
              <h2 id='model-square-capabilities'>{t('Model capabilities')}</h2>
              <dl>
                <div>
                  <dt>{t('Best for')}</dt>
                  <dd>{t(props.model.useKey)}</dd>
                </div>
                <div>
                  <dt>{t('Input')}</dt>
                  <dd>{t(profile.inputKey ?? task.inputKey)}</dd>
                </div>
                <div>
                  <dt>{t('Output')}</dt>
                  <dd>{t(profile.outputKey ?? task.outputKey)}</dd>
                </div>
              </dl>
            </div>
          </aside>
          <Tabs
            className='model-square-workbench-tabs'
            key={props.model.id}
            defaultValue='specifications'
          >
            <TabsList variant='line'>
              <TabsTrigger value='specifications'>
                {t('Specifications')}
              </TabsTrigger>
              <TabsTrigger value='example'>{t('Request example')}</TabsTrigger>
              <TabsTrigger value='api'>
                {t('Deployment and integration')}
              </TabsTrigger>
            </TabsList>
            <TabsContent
              value='specifications'
              className='model-square-example'
            >
              <ModelCard model={props.model} />
            </TabsContent>
            <TabsContent
              value='example'
              className='model-square-example'
              keepMounted
            >
              <ExampleRequest model={props.model} />
            </TabsContent>
            <TabsContent value='api' className='model-square-example'>
              <ApiIntegration model={props.model} />
            </TabsContent>
          </Tabs>
        </div>
        {relatedModels.length > 0 && (
          <RelatedModels models={relatedModels} catalogDomain={domain} />
        )}
      </div>
    </article>
  )
}
