import { BookOpen, Plug, Wrench } from 'lucide-react'

export const resourceKinds = ['skill', 'tool', 'mcp'] as const

export const resourcePresentation = {
  skill: {
    icon: BookOpen,
    role: 'Reusable methods',
    introduction:
      'Reusable instructions for research, writing and review. Add expertise to your Agents.',
    color: 'text-blue-700 dark:text-blue-300',
    background: 'bg-blue-100 dark:bg-blue-950',
  },
  tool: {
    icon: Wrench,
    role: 'Precise operations',
    introduction:
      'Predictable text operations and reusable pipelines. Try them here, then use them in a workflow.',
    color: 'text-amber-800 dark:text-amber-300',
    background: 'bg-amber-100 dark:bg-amber-950',
  },
  mcp: {
    icon: Plug,
    role: 'Service connections',
    introduction:
      'Discover connection templates for external services. Configure and authorize each connection in your workspace.',
    color: 'text-emerald-800 dark:text-emerald-300',
    background: 'bg-emerald-100 dark:bg-emerald-950',
  },
} as const
