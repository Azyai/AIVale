import i18n from '@/i18n/config'

import { ADDITIONAL_MODEL_CARDS } from './model-card-additional'
import { CORE_MODEL_CARDS } from './model-card-core'
import {
  MODEL_CARD_FIELDS,
  MODEL_CARD_LOCALES,
  type LocalizedText,
} from './model-card-types'
import { VERTICAL_MODEL_CARDS } from './vertical-models'

export const MODEL_CARD_NS = 'model-library-card'
export const MODEL_CARDS = {
  ...CORE_MODEL_CARDS,
  ...ADDITIONAL_MODEL_CARDS,
  ...VERTICAL_MODEL_CARDS,
}

const labels = {
  'Model card contents': {
    en: 'Model card contents',
    zhCN: '本页目录',
    zhTW: '本頁目錄',
  },
  Overview: { en: 'Overview', zhCN: '模型概览', zhTW: '模型概覽' },
  'Published specifications': {
    en: 'Published specifications',
    zhCN: '公开规格',
    zhTW: '公開規格',
  },
  'Uses and limitations': {
    en: 'Uses and limitations',
    zhCN: '适用场景与边界',
    zhTW: '適用情境與邊界',
  },
  'Preparation and runtime': {
    en: 'Preparation and runtime',
    zhCN: '准备与部署',
    zhTW: '準備與部署',
  },
  Evaluation: { en: 'Evaluation', zhCN: '评估与验证', zhTW: '評估與驗證' },
  'Sources and files': {
    en: 'Sources and files',
    zhCN: '资料与文件',
    zhTW: '資料與檔案',
  },
  'Suitable uses': { en: 'Suitable uses', zhCN: '适用任务', zhTW: '適用任務' },
  Limitations: { en: 'Limitations', zhCN: '使用限制', zhTW: '使用限制' },
  'Input preparation': {
    en: 'Input preparation',
    zhCN: '输入准备',
    zhTW: '輸入準備',
  },
  'Inference environment': {
    en: 'Inference environment',
    zhCN: '推理环境',
    zhTW: '推理環境',
  },
  'Publisher model card': {
    en: 'Publisher model card',
    zhCN: '发布方模型卡',
    zhTW: '發布方模型卡',
  },
  'Checkpoint files and revisions': {
    en: 'Checkpoint files and revisions',
    zhCN: '权重文件与版本',
    zhTW: '權重檔案與版本',
  },
} satisfies Record<string, LocalizedText>

export const MODEL_CARD_MESSAGES = Object.fromEntries(
  MODEL_CARD_LOCALES.map((language) => {
    const translations = Object.fromEntries(
      Object.entries(labels).map(([key, value]) => [key, value[language]])
    )

    for (const [id, card] of Object.entries(MODEL_CARDS)) {
      for (const field of MODEL_CARD_FIELDS) {
        translations[`${id}|${field}`] = card[field][language]
      }
      card.references.forEach((reference, index) => {
        translations[`${id}|source|${index}`] = reference.label[language]
      })
    }

    return [language, translations]
  })
)

for (const language of MODEL_CARD_LOCALES) {
  i18n.addResourceBundle(language, MODEL_CARD_NS, MODEL_CARD_MESSAGES[language])
}
