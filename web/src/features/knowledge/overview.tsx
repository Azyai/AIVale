import { Link } from '@tanstack/react-router'
import { ArrowUpRight, BookOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import type { ProductDefinition } from '@/features/platform-catalog'
import { ProductPortal } from '@/features/products/product-portal'

import { useSplitModes } from './use-split-modes'

export function KnowledgeOverview(props: { product: ProductDefinition }) {
  const { t } = useTranslation()
  const modes = useSplitModes()
  return (
    <ProductPortal product={props.product} noWash>
      <div className='mx-auto max-w-6xl py-8 sm:py-16'>
        <BookOpen className='mb-6 size-8' aria-hidden='true' />
        <h1 className='max-w-3xl text-4xl leading-tight font-semibold tracking-tight sm:text-5xl'>
          {t('Knowledge your Agents can work with.')}
        </h1>
        <p className='text-muted-foreground mt-6 max-w-2xl text-lg leading-relaxed'>
          {t(
            'Bring your documents into a personal or team knowledge base. Inspect the split passages and test retrieval before connecting them to your Agent workflows.'
          )}
        </p>
        <Button
          className='bg-foreground text-background [a]:hover:bg-foreground/90 mt-8 h-12 px-6'
          render={<Link to='/knowledge' search={{}} />}
        >
          {t('Open RAG system')}
          <ArrowUpRight size={18} aria-hidden='true' />
        </Button>
        <section className='mt-20 border-t pt-10'>
          <h2 className='text-2xl font-semibold'>
            {t('Choose how your sources are split')}
          </h2>
          <dl className='mt-6 grid gap-x-12 md:grid-cols-2'>
            {modes.map((mode) => (
              <div key={mode.value} className='border-b py-6'>
                <dt className='font-semibold'>{mode.label}</dt>
                <dd className='text-muted-foreground mt-2 text-sm leading-relaxed'>
                  {mode.description}
                </dd>
              </div>
            ))}
          </dl>
        </section>
        <p className='text-muted-foreground mt-10 max-w-3xl text-sm leading-relaxed'>
          {t(
            'Import TXT, Markdown or DOCX, choose a splitting strategy and inspect matching source passages with keyword retrieval.'
          )}
        </p>
      </div>
    </ProductPortal>
  )
}
