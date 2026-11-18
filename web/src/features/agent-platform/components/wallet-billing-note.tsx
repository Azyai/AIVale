import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

export function WalletBillingNote() {
  const { t } = useTranslation()
  return (
    <p className='text-muted-foreground text-xs leading-5'>
      {t(
        'Model usage is charged to your personal wallet. No API Key is needed.'
      )}{' '}
      <Link
        to='/wallet'
        className='text-foreground underline underline-offset-4'
      >
        {t('Wallet')}
      </Link>
    </p>
  )
}
