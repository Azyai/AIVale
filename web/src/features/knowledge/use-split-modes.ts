import { useTranslation } from 'react-i18next'

export function useSplitModes() {
  const { t } = useTranslation()
  return [
    {
      value: 'recursive',
      label: t('Recursive splitting'),
      description: t(
        'Recommended for mixed documents. Split by paragraphs, sentences and characters in order, keeping nearby context together.'
      ),
    },
    {
      value: 'heading',
      label: t('Split by headings'),
      description: t(
        'Use Markdown or DOCX headings as section boundaries. Long sections are split recursively.'
      ),
    },
    {
      value: 'paragraph',
      label: t('Split by paragraphs'),
      description: t(
        'Keep blank-line paragraphs together. Long paragraphs are split to the configured size.'
      ),
    },
    {
      value: 'fixed',
      label: t('Fixed-size splitting'),
      description: t(
        'Use a predictable character window with overlap. Suitable for uniform text without clear structure.'
      ),
    },
    {
      value: 'qa',
      label: t('Question and answer pairs'),
      description: t(
        'Keep existing Q/A pairs together. This mode parses prepared FAQs; it does not generate new questions.'
      ),
    },
    {
      value: 'parent_child',
      label: t('Parent-child splitting'),
      description: t(
        'Retrieve small child chunks and return their larger parent passage for context.'
      ),
    },
  ]
}
