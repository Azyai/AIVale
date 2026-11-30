import i18n from '@/i18n/config'

import { MODEL_SQUARE_NS } from './copy'

export const overviewChapters = [
  {
    id: 'code',
    title: 'Work through code with context',
    description:
      'Follow an error through multiple files, explain what changed, and check a proposed fix against existing behavior.',
    input: 'Repository, change set and error log',
    output: 'Cause, affected files and a testable patch',
  },
  {
    id: 'document',
    title: 'Read a document as a page',
    description:
      'Keep text, tables and figures in their layout. Extract the fields you need and keep the original page available for review.',
    input: 'Reports, scans and tables',
    output: 'Structured fields with page references',
    image: '/visuals/model-library-documents.webp',
    alt: 'Layers of paper and glass with Amber highlights marking an area on the page',
  },
  {
    id: 'research',
    title: 'Search within a field',
    description:
      'Find related literature, match specialist terms and trace the source of a claim. Each sector needs its own vocabulary and validation set.',
    input: 'Public literature and subject terminology',
    output: 'Related sources and traceable passages',
    image: '/visuals/model-library-research.webp',
    alt: 'Overlapping glass slides with illuminated edges',
  },
  {
    id: 'deployment',
    title: 'Plan how it will run',
    description:
      'Read the weight license and runtime requirements. Estimate memory with real input lengths, then check latency, throughput and error handling.',
    input: 'Runtime, hardware and traffic profile',
    output: 'An environment and a measurable rollout plan',
    image: '/visuals/model-library-deployment.webp',
    alt: 'Separated graphite hardware modules with visible cooling fins',
  },
] as const

export const overviewSteps = [
  {
    title: 'Define the task',
    description:
      'Prepare representative inputs and write down what a correct output must contain.',
  },
  {
    title: 'Check deployment requirements',
    description:
      'Review license terms, context length, input formats, hardware and the inference framework.',
  },
  {
    title: 'Validate with your own material',
    description:
      'Include difficult and incomplete inputs. Check accuracy and resource use, and decide when a result needs human review.',
  },
] as const

export const overviewQuestions = [
  {
    question: 'What is in a model profile?',
    answer:
      'Profiles bring together published architecture and context limits, suitable tasks, known limitations, weight terms and publisher references.',
  },
  {
    question: 'Where should I start if I only know the task?',
    answer:
      'Open the selection guide and choose a scenario close to yours. Write down the input, output and acceptance criteria before browsing the catalog.',
  },
  {
    question: 'How do I tell whether a model can read a scan?',
    answer:
      'Check the accepted input formats and how image size is handled. Verify fields on clear, blurred and cropped pages, and flag fields that cannot be read.',
  },
  {
    question: 'Can a longer context replace retrieval?',
    answer:
      'Use longer context when a task needs related passages together. Use retrieval when the source collection is large or frequently updated, and retain references to the retrieved passages.',
  },
  {
    question: 'How should I check weight permissions?',
    answer:
      'Read the publisher terms for the exact weight revision. Check whether your intended use, redistribution and modifications are covered before deployment.',
  },
  {
    question: 'What should I measure before deployment?',
    answer:
      'Use representative request sizes and concurrency. Record quality, first response latency, sustained throughput, memory and the errors that matter to your users.',
  },
] as const

const copy = {
  'Browse the model catalog': ['浏览模型目录', '瀏覽模型目錄'],
  'Find the right capability for real work, from reading a document to preparing a deployment.':
    [
      '从读懂一份文档到准备部署，按真实任务选择模型能力。',
      '從讀懂一份文件到準備部署，依實際任務選擇模型能力。',
    ],
  'Published specifications, weight terms and deployment references in one place.':
    [
      '集中查阅公开规格、权重许可和部署资料。',
      '集中查閱公開規格、權重授權與部署資料。',
    ],
  'An exploded optical instrument with layers of glass, copper and machined metal':
    [
      '由玻璃、铜光路和机加工金属组成的分层光学装置',
      '由玻璃、銅光路和機加工金屬組成的分層光學裝置',
    ],
  'From input to useful output': ['从输入到可用结果', '從輸入到可用結果'],
  'Start with what arrives on your desk, then decide what a useful result should look like.':
    [
      '先看手上的材料，再明确你希望得到什么结果。',
      '先看手上的材料，再釐清你希望得到什麼結果。',
    ],
  'Typical input': ['典型输入', '典型輸入'],
  'Useful output': ['预期产出', '預期產出'],
  'Work through code with context': ['沿着上下文读代码', '沿著脈絡讀程式碼'],
  'Follow an error through multiple files, explain what changed, and check a proposed fix against existing behavior.':
    [
      '沿着报错追到相关文件，解释改动影响，并检查修复是否保留现有行为。',
      '沿著錯誤追到相關檔案，說明變更影響，並檢查修正是否保留現有行為。',
    ],
  'Repository, change set and error log': [
    '代码仓库、变更和报错日志',
    '程式碼儲存庫、變更和錯誤記錄',
  ],
  'Cause, affected files and a testable patch': [
    '故障原因、受影响文件和可验证的补丁',
    '故障原因、受影響檔案和可驗證的修補',
  ],
  'Read a document as a page': ['读懂一整页文档', '讀懂一整頁文件'],
  'Keep text, tables and figures in their layout. Extract the fields you need and keep the original page available for review.':
    [
      '保留文字、表格和图示的版面关系，提取所需字段，并保留原页供复核。',
      '保留文字、表格和圖示的版面關係，擷取所需欄位，並保留原頁供複核。',
    ],
  'Reports, scans and tables': ['报告、扫描件和表格', '報告、掃描檔和表格'],
  'Structured fields with page references': [
    '附页码的结构化字段',
    '附頁碼的結構化欄位',
  ],
  'Layers of paper and glass with Amber highlights marking an area on the page':
    [
      '层叠的纸张和玻璃，琥珀色标记圈出页面区域',
      '層疊的紙張和玻璃，琥珀色標記圈出頁面區域',
    ],
  'Search within a field': ['走进垂域研究', '走進垂直領域研究'],
  'Find related literature, match specialist terms and trace the source of a claim. Each sector needs its own vocabulary and validation set.':
    [
      '查找相关文献、对齐专业术语，并回到原文核对结论。医疗健康、金融和法律任务各自需要对应的术语和验证材料。',
      '查找相關文獻、對齊專業術語，並回到原文核對結論。醫療健康、金融和法律任務各自需要對應的術語與驗證材料。',
    ],
  'Public literature and subject terminology': [
    '公开文献和领域术语',
    '公開文獻和領域術語',
  ],
  'Related sources and traceable passages': [
    '相关来源与可追溯的原文片段',
    '相關來源與可追溯的原文片段',
  ],
  'Overlapping glass slides with illuminated edges': [
    '边缘透光的层叠玻片',
    '邊緣透光的層疊玻片',
  ],
  'Plan how it will run': ['把能力落到部署', '把能力落到部署'],
  'Read the weight license and runtime requirements. Estimate memory with real input lengths, then check latency, throughput and error handling.':
    [
      '先核对权重许可和运行环境，再按实际输入长度估算内存，验证延迟、吞吐和异常处理。',
      '先核對權重授權和執行環境，再按實際輸入長度估算記憶體，驗證延遲、吞吐量和例外處理。',
    ],
  'Runtime, hardware and traffic profile': [
    '运行框架、硬件和请求规模',
    '執行框架、硬體和請求規模',
  ],
  'An environment and a measurable rollout plan': [
    '可复现的环境与可验证的上线方案',
    '可重現的環境與可驗證的上線方案',
  ],
  'Separated graphite hardware modules with visible cooling fins': [
    '分层展开的石墨色硬件模块，露出散热鳍片',
    '分層展開的石墨色硬體模組，露出散熱鰭片',
  ],
  'Start with the job.': ['从任务出发。', '從任務出發。'],
  'Judge by the result.': ['用结果验证。', '用結果驗證。'],
  'A clear path to selection': ['从需求走到选型', '從需求走到選型'],
  'Give engineers, product teams and researchers the same checklist for choosing and validating a capability.':
    [
      '让研发、产品和研究团队用同一套检查项选择并验证模型能力。',
      '讓研發、產品和研究團隊用同一套檢查項選擇並驗證模型能力。',
    ],
  'Define the task': ['定义任务', '定義任務'],
  'Prepare representative inputs and write down what a correct output must contain.':
    [
      '准备代表性输入，明确正确结果需要包含什么。',
      '準備具代表性的輸入，明確正確結果需要包含什麼。',
    ],
  'Check deployment requirements': ['核对部署条件', '核對部署條件'],
  'Review license terms, context length, input formats, hardware and the inference framework.':
    [
      '检查许可条款、上下文长度、输入格式、硬件和推理框架。',
      '檢查授權條款、上下文長度、輸入格式、硬體與推論框架。',
    ],
  'Validate with your own material': ['用自己的材料验证', '用自己的材料驗證'],
  'Include difficult and incomplete inputs. Check accuracy and resource use, and decide when a result needs human review.':
    [
      '纳入复杂和缺失信息的输入，核对准确度与资源消耗，明确何时需要人工复核。',
      '納入複雜和缺失資訊的輸入，核對準確度與資源消耗，明確何時需要人工複核。',
    ],
  'Before you choose': ['选型前常见问题', '選型前常見問題'],
  'What is in a model profile?': [
    '模型详情能查到什么？',
    '模型詳情能查到什麼？',
  ],
  'Profiles bring together published architecture and context limits, suitable tasks, known limitations, weight terms and publisher references.':
    [
      '详情包括已公开的架构和上下文限制、适用任务、已知局限、权重许可和发布方资料。',
      '詳情包括已公開的架構和上下文限制、適用任務、已知限制、權重授權和發布方資料。',
    ],
  'Where should I start if I only know the task?': [
    '只有任务需求，该从哪里开始？',
    '只有任務需求，該從哪裡開始？',
  ],
  'Open the selection guide and choose a scenario close to yours. Write down the input, output and acceptance criteria before browsing the catalog.':
    [
      '在选型指南里找一个最接近的场景。写清输入、输出和验收标准，再去目录找支持该任务的模型。',
      '在選型指南裡找一個最接近的情境。寫清輸入、輸出與驗收標準，再到目錄找支援該任務的模型。',
    ],
  'How do I tell whether a model can read a scan?': [
    '怎么确定模型能读扫描件？',
    '怎麼確定模型能讀掃描檔？',
  ],
  'Check the accepted input formats and how image size is handled. Verify fields on clear, blurred and cropped pages, and flag fields that cannot be read.':
    [
      '先看支持的输入格式和图片尺寸规则。用清晰、模糊和裁切的页面分别验证字段，并标出无法辨认的内容。',
      '先看支援的輸入格式和圖片尺寸規則。用清晰、模糊和裁切的頁面分別驗證欄位，並標出無法辨認的內容。',
    ],
  'Can a longer context replace retrieval?': [
    '上下文更长就能替代检索吗？',
    '上下文更長就能取代檢索嗎？',
  ],
  'Use longer context when a task needs related passages together. Use retrieval when the source collection is large or frequently updated, and retain references to the retrieved passages.':
    [
      '任务需要同时处理多个相关段落时，可以使用长上下文。资料库规模较大或频繁更新时，适合先检索，再保留引用片段的出处。',
      '任務需要同時處理多個相關段落時，可以使用長上下文。資料庫規模較大或頻繁更新時，適合先檢索，再保留引用片段的出處。',
    ],
  'How should I check weight permissions?': [
    '如何确认权重许可？',
    '如何確認權重授權？',
  ],
  'Read the publisher terms for the exact weight revision. Check whether your intended use, redistribution and modifications are covered before deployment.':
    [
      '打开对应权重版本的发布方条款，确认使用用途、再分发和修改是否在授权范围内，再安排部署。',
      '開啟對應權重版本的發布方條款，確認使用用途、再分發和修改是否在授權範圍內，再安排部署。',
    ],
  'What should I measure before deployment?': [
    '上线前需要测什么？',
    '上線前需要量測什麼？',
  ],
  'Use representative request sizes and concurrency. Record quality, first response latency, sustained throughput, memory and the errors that matter to your users.':
    [
      '按代表性的请求长度和并发量，记录输出质量、首响应延迟、持续吞吐、内存占用和影响用户的错误。',
      '依具代表性的請求長度和並行量，記錄輸出品質、首回應延遲、持續吞吐量、記憶體用量和影響使用者的錯誤。',
    ],
  'Bring your task to the library': [
    '带着任务浏览模型库',
    '帶著任務瀏覽模型庫',
  ],
} as const

for (const [locale, index] of [
  ['en', -1],
  ['zhCN', 0],
  ['zhTW', 1],
] as const) {
  i18n.addResourceBundle(
    locale,
    MODEL_SQUARE_NS,
    Object.fromEntries(
      Object.entries(copy).map(([key, labels]) => [
        key,
        index === -1 ? key : labels[index],
      ])
    ),
    true
  )
}
