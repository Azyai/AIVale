import { useTranslation } from 'react-i18next'

export function useKindLabels() {
  const { t } = useTranslation()
  return {
    person: t('Mannequin'),
    box: t('Cube'),
    sphere: t('Sphere'),
    cylinder: t('Cylinder'),
    cone: t('Cone'),
  }
}
