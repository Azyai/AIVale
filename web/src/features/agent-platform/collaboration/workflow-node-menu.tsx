import {
  BookOpen,
  Bot,
  GitBranch,
  GitMerge,
  Plus,
  UserRoundCheck,
  Wrench,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const nodeChoices = [
  { kind: 'agent', label: 'Agent', icon: Bot },
  { kind: 'router', label: 'Intent router', icon: GitBranch },
  { kind: 'join', label: 'Merge results', icon: GitMerge },
  { kind: 'tool', label: 'Tool', icon: Wrench },
  { kind: 'knowledge', label: 'Knowledge retrieval', icon: BookOpen },
  { kind: 'review', label: 'Human review', icon: UserRoundCheck },
] as const

export function WorkflowNodeMenu(props: {
  disabled: boolean
  onAdd: (kind: (typeof nodeChoices)[number]['kind']) => void
}) {
  const { t } = useTranslation()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={props.disabled}
        render={<Button variant='outline' />}
      >
        <Plus aria-hidden='true' />
        {t('Add a workflow node')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align='start' className='min-w-44'>
        {nodeChoices.map((choice) => (
          <DropdownMenuItem
            key={choice.kind}
            className='min-h-11'
            onClick={() => props.onAdd(choice.kind)}
          >
            <choice.icon aria-hidden='true' />
            {t(choice.label)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
