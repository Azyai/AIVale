import { IconBadge, type IconBadgeSize } from '@/components/ui/icon-badge'

import type { ResourceKind } from './catalog'
import { resourcePresentation } from './presentation'

export function ResourceIcon(props: {
  kind: ResourceKind
  size?: IconBadgeSize
}) {
  const presentation = resourcePresentation[props.kind]
  const Icon = presentation.icon
  return (
    <IconBadge
      size={props.size}
      className={`resource-kind-icon ${presentation.color} ${presentation.background}`}
    >
      <Icon />
    </IconBadge>
  )
}
