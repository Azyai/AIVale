export const statusKeys: Record<string, string> = {
  waiting_review: 'Awaiting your review',
  rejected: 'Declined',
  pending: 'Waiting for upstream',
  ready: 'Ready to run',
  queued: 'Queued',
  running: 'Running',
  succeeded: 'Completed',
  failed: 'Failed',
  skipped: 'Branch not selected',
  cancelling: 'Stopping',
  cancelled: 'Cancelled',
  timed_out: 'Timed out',
}
