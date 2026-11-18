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
type Translate = (key: string) => string

export function walletTransitionSource(source: string, t: Translate) {
  const labels: Record<string, string> = {
    subscription: t('Historical plan balance'),
    team_wallet: t('Historical team wallet'),
    subscription_order: t('Historical plan payment'),
    task_funding: t('Historical task funding'),
  }
  return labels[source] ?? t('Historical balance')
}

export function walletTransitionReason(reason: string, t: Translate) {
  const labels: Record<string, string> = {
    'unlimited entitlement requires manual reconciliation': t(
      'Unlimited historical entitlement requires valuation.'
    ),
    'remaining reset-cycle entitlement requires manual reconciliation': t(
      'Value all remaining reset-cycle entitlements over the purchased term. The current balance is a reference and has not been credited; current plan settings do not establish the historical entitlement.'
    ),
    'invalid legacy entitlement requires manual reconciliation': t(
      'The historical entitlement amount needs verification.'
    ),
    'recipient missing or wallet capacity exceeded': t(
      'The recipient is unavailable or the wallet limit was exceeded.'
    ),
    'paid legacy order has no immutable quota snapshot': t(
      'The paid historical order requires confirmation of the purchased quota.'
    ),
    'historical task has no immutable payer; verify original payer before refund':
      t('The historical task requires verification of its original payer.'),
  }
  return labels[reason] ?? reason
}
