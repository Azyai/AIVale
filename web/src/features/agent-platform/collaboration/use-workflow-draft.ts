import { useCallback, useReducer } from 'react'

import type { WorkflowGraph } from './api'

export type WorkflowDraft = { name: string; graph: WorkflowGraph }
type State = {
  present: WorkflowDraft
  saved: string
  past: WorkflowDraft[]
  future: WorkflowDraft[]
  group?: string
}
type Action =
  | { type: 'edit'; value: Partial<WorkflowDraft>; group?: string }
  | { type: 'reset'; value: WorkflowDraft }
  | { type: 'accept'; value: WorkflowDraft }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'end' }

function reduce(state: State, action: Action): State {
  if (action.type === 'accept') {
    return {
      ...state,
      present: action.value,
      saved: JSON.stringify(action.value),
      group: undefined,
    }
  }
  if (action.type === 'reset') {
    return {
      present: action.value,
      saved: JSON.stringify(action.value),
      past: [],
      future: [],
    }
  }
  if (action.type === 'end') return { ...state, group: undefined }
  if (action.type === 'undo') {
    const previous = state.past.at(-1)
    if (!previous) return state
    return {
      ...state,
      present: previous,
      past: state.past.slice(0, -1),
      future: [state.present, ...state.future],
      group: undefined,
    }
  }
  if (action.type === 'redo') {
    const next = state.future[0]
    if (!next) return state
    return {
      ...state,
      present: next,
      past: [...state.past, state.present],
      future: state.future.slice(1),
      group: undefined,
    }
  }
  const next = { ...state.present, ...action.value }
  if (JSON.stringify(next) === JSON.stringify(state.present)) return state
  const coalesced = action.group !== undefined && action.group === state.group
  return {
    ...state,
    present: next,
    past: coalesced ? state.past : [...state.past, state.present].slice(-50),
    future: [],
    group: action.group,
  }
}

// History belongs to this mounted, authorized editor. Never persist private drafts in browser storage.
export function useWorkflowDraft(initial: WorkflowDraft) {
  const [state, dispatch] = useReducer(reduce, initial, (present) => ({
    present,
    saved: JSON.stringify(present),
    past: [],
    future: [],
  }))
  const edit = useCallback(
    (value: Partial<WorkflowDraft>, group?: string) =>
      dispatch({ type: 'edit', value, group }),
    []
  )
  const reset = useCallback(
    (value: WorkflowDraft) => dispatch({ type: 'reset', value }),
    []
  )
  const accept = useCallback(
    (value: WorkflowDraft) => dispatch({ type: 'accept', value }),
    []
  )
  const endGroup = useCallback(() => dispatch({ type: 'end' }), [])
  const undo = useCallback(() => dispatch({ type: 'undo' }), [])
  const redo = useCallback(() => dispatch({ type: 'redo' }), [])
  return {
    ...state.present,
    dirty: JSON.stringify(state.present) !== state.saved,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    edit,
    reset,
    accept,
    endGroup,
    undo,
    redo,
  }
}
