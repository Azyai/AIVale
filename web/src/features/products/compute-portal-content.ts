import i18n from '@/i18n/config'

import type { ComputeProfileId } from './compute-market-performance'

export const COMPUTE_PORTAL_NS = 'compute-portal'

type Workload = {
  id: string
  label: string
  title: string
  description: string
  metric: string
  resources: readonly ComputeProfileId[]
}

export const PORTAL_WORKLOADS: readonly Workload[] = [
  {
    id: 'inference',
    label: 'Model inference',
    title: 'Serving starts with the request',
    description:
      'Use realistic input lengths and concurrent requests to size your serving setup. Reserve memory for model weights and the KV cache, then verify the software stack.',
    metric: 'Measure first token latency and output tokens per second.',
    resources: ['h200', 'atlas-300i-a2'],
  },
  {
    id: 'training',
    label: 'Model training',
    title: 'Size memory before adding cards',
    description:
      'Budget for weights, gradients, activations and optimizer state. For distributed runs, verify the interconnect and confirm that your framework supports the target precision.',
    metric: 'Measure step time and collective communication separately.',
    resources: ['h100', 'mlu370-x8'],
  },
  {
    id: 'creative',
    label: 'Creative production',
    title: 'Plan around the finished image or clip',
    description:
      'Specify your model, resolution, duration and generation settings. Check peak memory and decide whether a workflow can run entirely on one card.',
    metric:
      'Keep generation settings fixed when comparing time per image or clip.',
    resources: ['rtx-5090', 'rtx-a6000'],
  },
]

export const PORTAL_CRITERIA = [
  {
    title: 'Memory and throughput',
    body: 'Check whether the model, cache and intermediates fit on the selected device. Compare published figures at the same precision and sparsity, then measure the workload you plan to run.',
  },
  {
    title: 'Runtime and drivers',
    body: 'Match CUDA, CANN or the MLU stack to your exact board, framework version and operators. Review the model compatibility notes before choosing an image.',
  },
  {
    title: 'License and deployment',
    body: 'Check the original weight license and any runtime restrictions for your deployment. Also confirm storage, data location, and how the environment will be delivered.',
  },
]

export const PORTAL_STEPS = [
  {
    title: 'Define the workload',
    body: 'List the model and framework versions, target concurrency or batch size, storage, and planned runtime.',
  },
  {
    title: 'Review a configuration',
    body: 'Pick an accelerator, review its full specifications and size the required card count. Use the directory to estimate cost from your own quoted rate.',
  },
  {
    title: 'Confirm delivery terms',
    body: 'Confirm the available hardware, interconnect, launch timing and final quote through offline consultation.',
  },
]

export const PORTAL_FAQS = [
  {
    question: 'Which accelerator families are covered?',
    answer:
      'The directory covers NVIDIA GPUs, Huawei Ascend NPUs and Cambricon MLUs. Open a specification for the recorded memory, performance scope and runtime details.',
  },
  {
    question: 'How much memory should I plan for?',
    answer:
      'Start with the model weight format, then add memory for context, cache and intermediates. Training also needs room for gradients, activations and optimizer state.',
  },
  {
    question: 'How do I compare speed correctly?',
    answer:
      'Hold the model revision, precision, batch and input size constant. For inference, record first token latency and output rate. For rendering, compare time for the same output.',
  },
  {
    question: 'Which software versions should I match?',
    answer:
      'Match the device driver, platform runtime, framework and operator library. Ascend specification pages link to CANN model compatibility and board specific deployment instructions.',
  },
  {
    question: 'How are storage and access delivered?',
    answer:
      'Specify the storage size and retention period, along with your preferred access method. Confirm access credentials, storage retention and release terms in the agreed delivery plan.',
  },
  {
    question: 'How do I confirm price and availability?',
    answer:
      'Use the directory to review specifications and estimate cost from a rate you supply. Confirm available configurations and the final quote through offline consultation.',
  },
]

const zh = {
  'Model inference': '模型推理',
  'Serving starts with the request': '从实际请求估算推理资源',
  'Use realistic input lengths and concurrent requests to size your serving setup. Reserve memory for model weights and the KV cache, then verify the software stack.':
    '按实际输入长度和并发请求数估算资源。为模型权重和 KV 缓存预留显存，再核对推理框架。',
  'Measure first token latency and output tokens per second.':
    '记录首字延迟与每秒输出 Token 数。',
  'Model training': '模型训练',
  'Size memory before adding cards': '先估算显存，再决定卡数',
  'Budget for weights, gradients, activations and optimizer state. For distributed runs, verify the interconnect and confirm that your framework supports the target precision.':
    '把权重、梯度、激活和优化器状态计入显存。跨卡训练前确认互联拓扑，以及所用框架是否支持目标精度。',
  'Measure step time and collective communication separately.':
    '分别记录单步耗时和集合通信耗时。',
  'Creative production': '内容创作',
  'Plan around the finished image or clip': '按成图或成片的要求选卡',
  'Specify your model, resolution, duration and generation settings. Check peak memory and decide whether a workflow can run entirely on one card.':
    '先明确模型、分辨率、时长和生成参数。记录峰值显存，确认整个工作流是否能在单卡完成。',
  'Keep generation settings fixed when comparing time per image or clip.':
    '固定生成参数，再比较单张图片或单段视频的耗时。',
  'Memory and throughput': '显存与吞吐',
  'Check whether the model, cache and intermediates fit on the selected device. Compare published figures at the same precision and sparsity, then measure the workload you plan to run.':
    '先确认模型、缓存和中间数据能否放入设备。比较厂商数值时统一精度和稀疏口径，再测量自己的任务。',
  'Runtime and drivers': '运行环境与驱动',
  'Match CUDA, CANN or the MLU stack to your exact board, framework version and operators. Review the model compatibility notes before choosing an image.':
    '按板卡、框架版本和所需算子匹配 CUDA、CANN 或 MLU 软件栈。选镜像前核对模型兼容性记录。',
  'License and deployment': '许可与部署',
  'Check the original weight license and any runtime restrictions for your deployment. Also confirm storage, data location, and how the environment will be delivered.':
    '查阅模型权重的原始许可证及运行环境的使用条款。同时确认存储、数据位置和环境交付方式。',
  'Define the workload': '整理任务需求',
  'List the model and framework versions, target concurrency or batch size, storage, and planned runtime.':
    '列出模型与框架版本、目标并发或批大小、存储和预计运行时长。',
  'Review a configuration': '核对卡型与配置',
  'Pick an accelerator, review its full specifications and size the required card count. Use the directory to estimate cost from your own quoted rate.':
    '选定加速卡，查看完整规格并估算卡数。可在目录中填入已有报价，测算费用。',
  'Confirm delivery terms': '线下确认交付条件',
  'Confirm the available hardware, interconnect, launch timing and final quote through offline consultation.':
    '通过线下咨询确认可用硬件、互联方式、开通时间和最终报价。',
  'Which accelerator families are covered?': '目录覆盖哪些加速卡？',
  'The directory covers NVIDIA GPUs, Huawei Ascend NPUs and Cambricon MLUs. Open a specification for the recorded memory, performance scope and runtime details.':
    '目录覆盖 NVIDIA GPU、华为昇腾 NPU 和寒武纪 MLU。进入规格详情可查看显存、性能口径和运行环境。',
  'How much memory should I plan for?': '怎样估算显存？',
  'Start with the model weight format, then add memory for context, cache and intermediates. Training also needs room for gradients, activations and optimizer state.':
    '先按模型权重格式估算，再为上下文、缓存和中间数据留空间。训练还需给梯度、激活和优化器状态预留显存。',
  'How do I compare speed correctly?': '怎样比较不同卡型的实际速度？',
  'Hold the model revision, precision, batch and input size constant. For inference, record first token latency and output rate. For rendering, compare time for the same output.':
    '固定模型版本、精度、批次与输入规模。推理记录首字延迟和输出速率，渲染则比较同一产物的完成时间。',
  'Which software versions should I match?': '运行环境要核对哪些版本？',
  'Match the device driver, platform runtime, framework and operator library. Ascend specification pages link to CANN model compatibility and board specific deployment instructions.':
    '核对设备驱动、平台运行时、框架与算子库。昇腾规格页附带 CANN 模型兼容性和对应板卡部署说明。',
  'How are storage and access delivered?': '存储和连接方式如何交付？',
  'Specify the storage size and retention period, along with your preferred access method. Confirm access credentials, storage retention and release terms in the agreed delivery plan.':
    '提供存储容量、保留时长和所需连接方式。交付方案中确认访问凭证、存储保留和释放条件。',
  'How do I confirm price and availability?': '怎样确认报价与可用资源？',
  'Use the directory to review specifications and estimate cost from a rate you supply. Confirm available configurations and the final quote through offline consultation.':
    '先在目录核对规格，再按已有单价估算费用。可用配置和最终报价通过线下咨询确认。',
  'Compute market': '算力市场',
  'Choose GPU, NPU and MLU resources around your model, workload and runtime.':
    '围绕模型、任务和运行环境，选择适合的 GPU、NPU 与 MLU。',
  'Explore compute resources': '查看算力资源',
  '{{count}} resource configurations': '{{count}} 款资源规格',
  'Final pricing and availability are confirmed offline.':
    '最终报价和可用资源以线下确认为准。',
  'Accelerator hardware illustration': '算力加速模组结构示意',
  'Choose by workload': '从任务出发选算力',
  'Start with the result you need. Then check the resources and metrics that affect it.':
    '先明确任务要交付什么，再核对真正影响结果的资源和指标。',
  'Workload categories': '算力应用场景',
  'Specifications to review': '相关规格',
  'View specifications for {{name}}': '查看 {{name}} 的规格',
  'Start with the workload.': '先弄清任务的负载。',
  'Match the hardware to it.': '再选能跑稳的配置。',
  'What to check before choosing': '选型前要核对什么',
  'From specification to delivery': '从规格选型到交付',
  'Common questions': '常见问题',
  'Find the configuration you need': '找到适合任务的算力规格',
  'Open the directory to review individual boards, performance notes and deployment references.':
    '进入资源目录，查看板卡规格、性能说明和部署参考。',
} as const

const zhTW = {
  'Model inference': '模型推論',
  'Serving starts with the request': '從實際請求估算推論資源',
  'Use realistic input lengths and concurrent requests to size your serving setup. Reserve memory for model weights and the KV cache, then verify the software stack.':
    '依實際輸入長度與並行請求數估算資源。為模型權重與 KV 快取預留顯存，再核對推論框架。',
  'Measure first token latency and output tokens per second.':
    '記錄首字延遲與每秒輸出 Token 數。',
  'Model training': '模型訓練',
  'Size memory before adding cards': '先估算顯存，再決定卡數',
  'Budget for weights, gradients, activations and optimizer state. For distributed runs, verify the interconnect and confirm that your framework supports the target precision.':
    '把權重、梯度、激活值與最佳化器狀態計入顯存。跨卡訓練前確認互連拓撲，以及所用框架是否支援目標精度。',
  'Measure step time and collective communication separately.':
    '分別記錄單步耗時與集合通訊耗時。',
  'Creative production': '內容創作',
  'Plan around the finished image or clip': '依成圖或成片的要求選卡',
  'Specify your model, resolution, duration and generation settings. Check peak memory and decide whether a workflow can run entirely on one card.':
    '先確認模型、解析度、時長和生成參數。記錄峰值顯存，確認整個工作流程是否可在單卡完成。',
  'Keep generation settings fixed when comparing time per image or clip.':
    '固定生成參數，再比較單張圖片或單段影片的耗時。',
  'Memory and throughput': '顯存與吞吐量',
  'Check whether the model, cache and intermediates fit on the selected device. Compare published figures at the same precision and sparsity, then measure the workload you plan to run.':
    '先確認模型、快取與中間資料能否放入裝置。比較廠商數值時統一精度與稀疏口徑，再量測自己的作業。',
  'Runtime and drivers': '執行環境與驅動程式',
  'Match CUDA, CANN or the MLU stack to your exact board, framework version and operators. Review the model compatibility notes before choosing an image.':
    '依板卡、框架版本與所需算子配對 CUDA、CANN 或 MLU 軟體堆疊。選擇映像檔前核對模型相容性紀錄。',
  'License and deployment': '授權與部署',
  'Check the original weight license and any runtime restrictions for your deployment. Also confirm storage, data location, and how the environment will be delivered.':
    '查閱模型權重的原始授權條款與執行環境使用條件。同時確認儲存、資料位置與環境交付方式。',
  'Define the workload': '整理作業需求',
  'List the model and framework versions, target concurrency or batch size, storage, and planned runtime.':
    '列出模型與框架版本、目標並行數或批次大小、儲存與預計執行時長。',
  'Review a configuration': '核對卡型與配置',
  'Pick an accelerator, review its full specifications and size the required card count. Use the directory to estimate cost from your own quoted rate.':
    '選定加速卡，查看完整規格並估算卡數。可在目錄中填入既有報價，試算費用。',
  'Confirm delivery terms': '線下確認交付條件',
  'Confirm the available hardware, interconnect, launch timing and final quote through offline consultation.':
    '透過線下諮詢確認可用硬體、互連方式、開通時間與最終報價。',
  'Which accelerator families are covered?': '目錄涵蓋哪些加速卡？',
  'The directory covers NVIDIA GPUs, Huawei Ascend NPUs and Cambricon MLUs. Open a specification for the recorded memory, performance scope and runtime details.':
    '目錄涵蓋 NVIDIA GPU、華為昇騰 NPU 和寒武紀 MLU。進入規格詳情可查看顯存、效能口徑與執行環境。',
  'How much memory should I plan for?': '怎麼估算顯存？',
  'Start with the model weight format, then add memory for context, cache and intermediates. Training also needs room for gradients, activations and optimizer state.':
    '先依模型權重格式估算，再為上下文、快取與中間資料保留空間。訓練還需為梯度、激活值與最佳化器狀態預留顯存。',
  'How do I compare speed correctly?': '怎麼比較不同卡型的實際速度？',
  'Hold the model revision, precision, batch and input size constant. For inference, record first token latency and output rate. For rendering, compare time for the same output.':
    '固定模型版本、精度、批次和輸入規模。推論記錄首字延遲與輸出速率，算圖則比較相同產物的完成時間。',
  'Which software versions should I match?': '執行環境要核對哪些版本？',
  'Match the device driver, platform runtime, framework and operator library. Ascend specification pages link to CANN model compatibility and board specific deployment instructions.':
    '核對裝置驅動程式、平台執行環境、框架與算子庫。昇騰規格頁附有 CANN 模型相容性與對應板卡部署說明。',
  'How are storage and access delivered?': '儲存和連線方式如何交付？',
  'Specify the storage size and retention period, along with your preferred access method. Confirm access credentials, storage retention and release terms in the agreed delivery plan.':
    '提供儲存容量、保留時長和所需連線方式。在交付方案中確認存取憑證、儲存保留與釋放條件。',
  'How do I confirm price and availability?': '怎麼確認報價與可用資源？',
  'Use the directory to review specifications and estimate cost from a rate you supply. Confirm available configurations and the final quote through offline consultation.':
    '先在目錄核對規格，再依既有單價試算費用。可用配置與最終報價透過線下諮詢確認。',
  'Compute market': '算力市場',
  'Choose GPU, NPU and MLU resources around your model, workload and runtime.':
    '圍繞模型、作業與執行環境，選擇適合的 GPU、NPU 與 MLU。',
  'Explore compute resources': '查看算力資源',
  '{{count}} resource configurations': '{{count}} 款資源規格',
  'Final pricing and availability are confirmed offline.':
    '最終報價與可用資源以線下確認為準。',
  'Accelerator hardware illustration': '算力加速模組結構示意',
  'Choose by workload': '從作業出發選算力',
  'Start with the result you need. Then check the resources and metrics that affect it.':
    '先明確作業要交付什麼，再核對實際影響結果的資源與指標。',
  'Workload categories': '算力應用情境',
  'Specifications to review': '相關規格',
  'View specifications for {{name}}': '查看 {{name}} 的規格',
  'Start with the workload.': '先釐清作業的負載。',
  'Match the hardware to it.': '再選能穩定執行的配置。',
  'What to check before choosing': '選型前要核對什麼',
  'From specification to delivery': '從規格選型到交付',
  'Common questions': '常見問題',
  'Find the configuration you need': '找到適合作業的算力規格',
  'Open the directory to review individual boards, performance notes and deployment references.':
    '進入資源目錄，查看板卡規格、效能說明與部署參考。',
} satisfies Record<keyof typeof zh, string>

export const computePortalMessages = {
  en: Object.fromEntries(Object.keys(zh).map((key) => [key, key])),
  zhCN: zh,
  zhTW,
}

for (const [language, messages] of Object.entries(computePortalMessages)) {
  i18n.addResourceBundle(language, COMPUTE_PORTAL_NS, messages)
}
