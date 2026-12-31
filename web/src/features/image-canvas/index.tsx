import { ReactFlowProvider } from '@xyflow/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { useAuthStore } from '@/stores/auth-store'

import '@/styles/image-canvas.css'

import { useAutoSave, useCanvas } from './cloud'
import type { Editor } from './document'
import type { GenerationKind } from './use-generation-options'
import { Workspace } from './workspace'

export function ImageCanvas(
  props: {
    workflow?: boolean
    quickOnly?: boolean
    initialKind?: GenerationKind
  } = {}
) {
  const userId = useAuthStore((state) => state.auth.user?.id)
  const sid = useAuthStore((state) => state.auth.session?.sid)
  if (!userId || !sid) return <LoadingState />
  return (
    <CanvasLoader
      key={`${sid}/${props.workflow ? 'workflow' : 'quick'}`}
      userId={userId}
      workflow={props.workflow}
      quickOnly={props.quickOnly}
      initialKind={props.initialKind}
    />
  )
}

function CanvasLoader(props: {
  userId: number
  workflow?: boolean
  quickOnly?: boolean
  initialKind?: GenerationKind
}) {
  const { t } = useTranslation()
  const query = useCanvas(props.userId)
  if (query.isError) {
    return (
      <ErrorState
        className='min-h-dvh'
        title={t('Could not open your canvases.')}
        onRetry={() => void query.refetch()}
      />
    )
  }
  if (!query.data) return <LoadingState className='min-h-dvh' />
  return (
    <Studio
      key={query.dataUpdatedAt}
      initial={query.data}
      workflow={props.workflow}
      quickOnly={props.quickOnly}
      initialKind={props.initialKind}
      reload={() => void query.refetch()}
    />
  )
}

function Studio(props: {
  initial: { state: Editor; revision: number; userId: number }
  workflow?: boolean
  quickOnly?: boolean
  initialKind?: GenerationKind
  reload: () => void
}) {
  const [state, setState] = useState(props.initial.state)
  const save = useAutoSave(props.initial, state)
  return (
    <ReactFlowProvider key={state.album.active}>
      <Workspace
        userId={props.initial.userId}
        state={state}
        setState={setState}
        workflow={props.workflow}
        quickOnly={props.quickOnly}
        initialKind={props.initialKind}
        save={save}
        reload={props.reload}
      />
    </ReactFlowProvider>
  )
}
