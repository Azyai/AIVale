import { createFileRoute } from '@tanstack/react-router'

import { PersonalEntry } from '@/features/agent-platform/components/personal-entry'

export const Route = createFileRoute('/agent-platform/agents')({
  component: () => <PersonalEntry destination='agents' />,
})
