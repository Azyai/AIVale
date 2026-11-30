export const MODEL_CARD_LOCALES = ['en', 'zhCN', 'zhTW'] as const

export type LocalizedText = Record<(typeof MODEL_CARD_LOCALES)[number], string>

export const MODEL_CARD_FIELDS = [
  'overview',
  'strengths',
  'limitations',
  'preparation',
  'runtime',
  'evaluation',
] as const

export type ModelCardContent = Record<
  (typeof MODEL_CARD_FIELDS)[number],
  LocalizedText
> & {
  references: readonly { label: LocalizedText; href: string }[]
}
