import { Braces } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Checkbox } from '@/components/ui/checkbox'
import { Combobox } from '@/components/ui/combobox'
import { Field, FieldLabel } from '@/components/ui/field'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'

import type { WorkflowGraph, WorkflowNode } from './api'
import { checkInputTemplate, inputSources } from './input-variables'

export function WorkflowInputMapping({
  node,
  graph,
  disabled,
  onChange,
}: {
  node: WorkflowNode
  graph: WorkflowGraph
  disabled: boolean
  onChange: (changes: Partial<WorkflowNode>) => void
}) {
  const { t } = useTranslation()
  const editor = useRef<HTMLTextAreaElement>(null)
  const selection = useRef<{ start: number; end: number } | null>(null)
  const nextCaret = useRef<number | null>(null)
  const [optional, setOptional] = useState(false)
  const knowledge = node.kind === 'knowledge'
  const [editingTemplate, setEditingTemplate] = useState(false)
  const original =
    knowledge && node.input_template === '{{input}}' && !editingTemplate
  const custom = node.input_template !== undefined && !original
  const fixed = node.tool_input !== undefined
  const defaultMode = fixed ? 'fixed' : 'auto'
  let mode = defaultMode
  if (original) mode = 'original'
  if (custom) mode = 'template'
  const issue = checkInputTemplate(graph, node)
  const sources = inputSources(graph, node.id)
  useLayoutEffect(() => {
    if (nextCaret.current !== null && editor.current && !disabled) {
      editor.current.focus()
      editor.current.setSelectionRange(nextCaret.current, nextCaret.current)
      nextCaret.current = null
    }
  }, [node.input_template, disabled])
  return (
    <section className='workflow-input-mapping' aria-label={t('Node input')}>
      <div className='workflow-input-heading'>
        <Braces size={18} aria-hidden='true' />
        <h4>{t(node.kind === 'output' ? 'Answer format' : 'Node input')}</h4>
      </div>
      <Field>
        <FieldLabel htmlFor='workflow-input-mode'>
          {knowledge ? t('Search query source') : t('Input mode')}
        </FieldLabel>
        <NativeSelect
          id='workflow-input-mode'
          value={mode}
          disabled={disabled}
          onChange={(event) => {
            selection.current = null
            if (knowledge) {
              const mode = event.target.value
              setEditingTemplate(mode === 'template')
              let input_template: string | undefined
              if (mode === 'original') input_template = '{{input}}'
              if (mode === 'template') {
                input_template = node.input_template ?? '{{input}}'
              }
              onChange({ input_template })
              return
            }
            onChange({
              tool_input: event.target.value === 'fixed' ? '' : undefined,
              input_template:
                event.target.value === 'template'
                  ? graph.edges
                      .filter((edge) => edge.target === node.id)
                      .map((edge) => `{{nodes.${edge.source}.output}}`)
                      .join('\n\n') || '{{input}}'
                  : undefined,
            })
          }}
        >
          {knowledge && (
            <NativeSelectOption value='original'>
              {t('Original task input')}
            </NativeSelectOption>
          )}
          <NativeSelectOption value='auto'>
            {knowledge
              ? t('Upstream results')
              : t('Automatically combine upstream results')}
          </NativeSelectOption>
          <NativeSelectOption value='template'>
            {knowledge ? t('Custom search query') : t('Custom input template')}
          </NativeSelectOption>
          {node.kind === 'tool' && (
            <NativeSelectOption value='fixed'>
              {t('Use fixed input')}
            </NativeSelectOption>
          )}
        </NativeSelect>
      </Field>
      {!original && !custom && !fixed && (
        <p className='workflow-input-hint'>
          {t(
            'Selected branches are combined in connection order. Skipped branches contribute no text.'
          )}
        </p>
      )}
      {fixed && (
        <Textarea
          aria-label={t('Tool input')}
          rows={6}
          value={node.tool_input}
          disabled={disabled}
          onChange={(event) => onChange({ tool_input: event.target.value })}
        />
      )}
      {custom && (
        <>
          <p className='workflow-input-hint'>
            {t(
              'Compose text with task input and upstream outputs. Only this selection is passed to the node.'
            )}
          </p>
          <Field>
            <FieldLabel htmlFor='workflow-input-variable'>
              {t('Insert variable')}
            </FieldLabel>
            <Combobox
              id='workflow-input-variable'
              className='w-full'
              value=''
              disabled={disabled}
              placeholder={t('Search upstream nodes')}
              options={[
                { value: 'input', label: t('Original task input') },
                ...sources
                  .filter((source) => source.kind !== 'start')
                  .map((source) => ({
                    value: `nodes.${source.id}.output`,
                    label: `${source.name} · ${t('Output')}`,
                  })),
              ]}
              onValueChange={(value) => {
                if (!value) return
                const marker = `{{${value}${value !== 'input' && optional ? '?' : ''}}}`
                const text = node.input_template ?? ''
                const start = Math.min(
                  selection.current?.start ?? text.length,
                  text.length
                )
                const end = Math.min(
                  selection.current?.end ?? start,
                  text.length
                )
                nextCaret.current = start + marker.length
                onChange({
                  input_template:
                    text.slice(0, start) + marker + text.slice(end),
                })
              }}
            />
          </Field>
          <label className='workflow-input-optional'>
            <Checkbox
              checked={optional}
              disabled={disabled}
              onCheckedChange={(value) => setOptional(value === true)}
            />
            <span>
              {t('Allow a skipped branch to be empty')}
              <small>
                {t(
                  'Applies to the next node variable you insert. Missing or unfinished results still stop execution.'
                )}
              </small>
            </span>
          </label>
          <Field>
            <FieldLabel htmlFor='workflow-input-template'>
              {t(node.kind === 'output' ? 'Answer template' : 'Input template')}
            </FieldLabel>
            <Textarea
              ref={editor}
              id='workflow-input-template'
              className='workflow-template-editor'
              rows={7}
              spellCheck={false}
              value={node.input_template}
              disabled={disabled}
              aria-invalid={Boolean(issue)}
              aria-describedby='workflow-input-help'
              onSelect={(event) => {
                selection.current = {
                  start: event.currentTarget.selectionStart,
                  end: event.currentTarget.selectionEnd,
                }
              }}
              onChange={(event) =>
                onChange({ input_template: event.target.value })
              }
            />
            <p
              id='workflow-input-help'
              className={
                issue ? 'text-destructive text-sm' : 'workflow-input-hint'
              }
              role={issue ? 'alert' : undefined}
            >
              {issue
                ? t(issue)
                : t(
                    'Variables are replaced with text at run time. Markdown is supported in the final answer.'
                  )}
            </p>
          </Field>
        </>
      )}
    </section>
  )
}
