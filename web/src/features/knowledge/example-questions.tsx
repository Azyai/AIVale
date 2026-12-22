import { CornerDownLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

export function ExampleQuestions(props: {
  questions: string[]
  disabled: boolean
  onChoose: (question: string) => void
}) {
  const { t } = useTranslation()
  if (props.questions.length === 0) return null
  return (
    <div
      className='mt-4 grid w-full max-w-xl gap-1 text-left'
      role='group'
      aria-label={t('Sample questions')}
    >
      {props.questions.map((question) => (
        <Button
          key={question}
          type='button'
          variant='ghost'
          className='text-primary h-auto min-h-9 w-full min-w-0 justify-between py-2 text-start font-normal whitespace-normal'
          disabled={props.disabled}
          onClick={() => props.onChoose(question)}
        >
          {question}
          <CornerDownLeft aria-hidden='true' className='size-3.5' />
        </Button>
      ))}
    </div>
  )
}
