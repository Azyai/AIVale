import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Plug } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { LoadingState } from '@/components/loading-state'
import { Button } from '@/components/ui/button'

import { useAgentPlatformCapabilities, useAgentWorkspaces } from '../queries'

export function MCPWorkspacePicker() {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const capability = useAgentPlatformCapabilities()
  const workspaces = useAgentWorkspaces({
    page,
    page_size: 20,
    sort: 'created_at:desc,id:desc',
    q: '',
  })
  return (
    <section className='mcp-page'>
      <header className='mcp-heading'>
        <div>
          <span className='mcp-eyebrow'>{t('Team workspace')}</span>
          <h1>{t('MCP connections')}</h1>
          <p>
            {t(
              'Choose a team workspace to manage connections and review calls.'
            )}
          </p>
        </div>
      </header>
      <p className='mcp-notice'>
        {t('MCP connections are available in team workspaces only.')}{' '}
        {t(
          'Only workspace administrators can manage MCP connections and view call history.'
        )}
      </p>
      {(capability.data?.enabled === false ||
        capability.data?.mcp_enabled === false) && (
        <EmptyState
          icon={Plug}
          title={t('MCP unavailable')}
          description={t('MCP is not enabled on this installation.')}
        />
      )}
      {(capability.isError || workspaces.query.isError) && (
        <ErrorState
          title={t('Unable to load workspaces')}
          onRetry={() => {
            void capability.refetch()
            void workspaces.query.refetch()
          }}
        />
      )}
      {(capability.isPending || workspaces.query.isPending) && <LoadingState />}
      {capability.isSuccess &&
        capability.data.enabled &&
        capability.data.mcp_enabled &&
        workspaces.query.isSuccess && (
          <>
            {workspaces.query.data.items.length === 0 && (
              <EmptyState
                icon={Plug}
                title={t('No workspaces found')}
                action={
                  <Button
                    variant='outline'
                    render={<Link to='/agent-platform/workspaces' />}
                  >
                    {t('Workspaces')}
                  </Button>
                }
              />
            )}
            <div className='mcp-workspace-list'>
              {workspaces.query.data.items.map((workspace) => {
                const eligible =
                  !workspace.personal &&
                  workspace.status === 'active' &&
                  workspace.current_role === 'admin' &&
                  workspace.effective_permissions.includes('mcp:manage')
                return (
                  <div key={workspace.id} className='mcp-workspace-option'>
                    <div>
                      <strong>{workspace.name}</strong>
                      <p>
                        {t(
                          workspace.personal
                            ? 'Personal workspace'
                            : 'Team workspace'
                        )}
                      </p>
                    </div>
                    {eligible ? (
                      <Button
                        variant='outline'
                        render={
                          <Link
                            to='/agent-platform/w/$workspace_id/mcp'
                            params={{ workspace_id: workspace.id }}
                          />
                        }
                      >
                        {t('Open connections')}
                        <ArrowUpRight size={16} aria-hidden='true' />
                      </Button>
                    ) : (
                      <span className='mcp-status'>{t('Unavailable')}</span>
                    )}
                  </div>
                )
              })}
            </div>
            <div className='flex gap-2'>
              <Button
                variant='ghost'
                disabled={page === 1 || workspaces.query.isFetching}
                onClick={() => setPage((value) => value - 1)}
              >
                {t('Previous')}
              </Button>
              <Button
                variant='ghost'
                disabled={
                  page * 20 >= workspaces.query.data.total ||
                  workspaces.query.isFetching
                }
                onClick={() => setPage((value) => value + 1)}
              >
                {t('Next')}
              </Button>
            </div>
          </>
        )}
    </section>
  )
}
