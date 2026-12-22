import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
  type Edge,
} from '@xyflow/react'
import { ArrowRight, ChevronDown, Unlink } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

import type { InputLink } from './document'
import type { Workflow } from './use-workflow'

export type ConnectionData = {
  mode?: InputLink['mode']
  allowVideo: boolean
  flow: Workflow
}

export function Connection(props: EdgeProps<Edge<ConnectionData>>) {
  const { t } = useTranslation()
  const { data, source, target, sourceX, sourceY, targetX, targetY } = props
  if (!data) return null
  const { mode, flow, allowVideo } = data
  const names = {
    video: t('Full video'),
    first: t('First frame'),
    last: t('Last frame'),
    auto: t('Connection'),
  }
  let [path, x, y] = getBezierPath(props)
  const span = targetX - sourceX
  if (
    (span > 460 || span < (mode ? 118 : 38)) &&
    Math.abs(targetY - sourceY) < 290
  ) {
    // Keep the label accessible on long connections or tightly spaced cards.
    x = (sourceX + targetX) / 2
    y =
      Math.min(sourceY, targetY) -
      280 -
      Math.min(144, Math.max(0, Math.round((span - 640) / 500)) * 36)
    if (span > 460) {
      path = `M${sourceX} ${sourceY} C${sourceX + 110} ${sourceY} ${sourceX} ${y} ${sourceX + 155} ${y} H${targetX - 155} C${targetX} ${y} ${targetX - 110} ${targetY} ${targetX} ${targetY}`
    } else {
      path = `M${sourceX} ${sourceY} C${sourceX + 96} ${sourceY} ${sourceX + 96} ${y} ${sourceX} ${y} H${targetX} C${targetX - 96} ${y} ${targetX - 96} ${targetY} ${targetX} ${targetY}`
    }
  }
  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        markerEnd={props.markerEnd}
        style={{ stroke: 'var(--ic-action)', strokeWidth: 2 }}
      />
      <EdgeLabelRenderer>
        <div
          className='ic-line-control nodrag nopan'
          onClick={(event) => event.stopPropagation()}
          style={{
            transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`,
          }}
        >
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={flow.locked}
              render={
                <Button
                  variant='outline'
                  size='sm'
                  aria-label={mode ? names[mode] : t('Connection')}
                />
              }
            >
              {mode ? (
                <>
                  {names[mode]}
                  <ChevronDown />
                </>
              ) : (
                <ArrowRight />
              )}
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuGroup>
                {mode &&
                  (['first', 'last', 'video'] as const)
                    .filter((value) => allowVideo || value !== 'video')
                    .map((value) => (
                      <DropdownMenuItem
                        key={value}
                        disabled={value === mode}
                        onClick={() => flow.link(source, target, value)}
                      >
                        {names[value]}
                      </DropdownMenuItem>
                    ))}
                <DropdownMenuItem onClick={() => flow.link(source, target)}>
                  <Unlink />
                  {t('Disconnect')}
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </EdgeLabelRenderer>
    </>
  )
}
