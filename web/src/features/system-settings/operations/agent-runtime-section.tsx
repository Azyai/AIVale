/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import {
  SettingsControlGroup,
  SettingsSwitchField,
} from '../components/settings-form-layout'
import { SettingsSection } from '../components/settings-section'
import { useUpdateOption } from '../hooks/use-update-option'

export function AgentRuntimeSection(props: {
  enabled: boolean
  workerEnabled: boolean
}) {
  const { t } = useTranslation()
  const platformId = useId()
  const workerId = useId()
  const updateOption = useUpdateOption()

  return (
    <SettingsSection title={t('Agent runtime')}>
      <SettingsControlGroup>
        <SettingsSwitchField
          controlId={platformId}
          label={t('Workbench and knowledge')}
          description={t(
            'Allow workspace members to use the agent workbench and knowledge bases.'
          )}
          checked={props.enabled}
          disabled={updateOption.isPending}
          onCheckedChange={(checked) =>
            updateOption.mutate({
              key: 'agent_setting.enabled',
              value: checked,
            })
          }
        />
        <SettingsSwitchField
          controlId={workerId}
          label={t('Agent and workflow execution')}
          description={
            props.enabled
              ? t(
                  'Allow new runs. Workflows that call models also require a deployed worker and a usable text model channel.'
                )
              : t('Enable Workbench and knowledge first.')
          }
          checked={props.workerEnabled}
          disabled={!props.enabled || updateOption.isPending}
          onCheckedChange={(checked) =>
            updateOption.mutate({
              key: 'agent_setting.worker_enabled',
              value: checked,
            })
          }
        />
      </SettingsControlGroup>
    </SettingsSection>
  )
}
