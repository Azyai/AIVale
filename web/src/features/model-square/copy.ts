import i18n from '@/i18n/config'

import additionalZhTW from './additional-models.zh-TW.json'
import additionalZh from './additional-models.zh.json'
import { MODELS } from './catalog'
import zhTW from './copy.zh-TW.json'
import publishedModelsZhTW from './published-models.zh-TW.json'
import publishedModelsZh from './published-models.zh.json'
import { verticalModelMessages } from './vertical-models'

export const MODEL_SQUARE_NS = 'model-square'

const zh = {
  'Model Library': '模型库',
  'Browse models': '浏览模型',
  'Read the selection guide': '查看选型指南',
  'Model catalog': '模型目录',
  'Filter by task, industry, or publisher. Search names, uses, or weight licenses.':
    '按任务、行业或发布方筛选，或搜索模型名称、使用场景和权重许可。',
  'Search models': '搜索模型',
  'Search models, uses, or licenses': '搜索模型、场景或许可',
  'Filter by publisher': '按发布方筛选',
  'All publishers': '全部发布方',
  'Filter by domain': '按行业筛选',
  'All domains': '全部行业',
  Healthcare: '医疗健康',
  Finance: '金融',
  Legal: '法律',
  'Sort models': '模型排序',
  'Catalog order': '目录顺序',
  'Model name A–Z': '名称 A–Z',
  'Longest input first': '输入上限优先',
  'Model tasks': '模型任务',
  'All models': '全部模型',
  'Text generation': '文本生成',
  Reasoning: '深度推理',
  Code: '代码生成',
  'Vision understanding': '图像理解',
  Embeddings: '向量嵌入',
  Text: '文本',
  'Image and text': '图像和文本',
  Vector: '向量',
  'Matching models: {{total}}': '共 {{total}} 个模型',
  'Model catalog pages': '模型目录分页',
  'Page {{current}} of {{total}}': '第 {{current}} 页，共 {{total}} 页',
  'Previous page': '上一页',
  'Next page': '下一页',
  'View details': '查看详情',
  'View details for {{model}}': '查看 {{model}} 详情',
  'No matching models': '没有找到匹配的模型',
  'Try a different term or clear the filters.':
    '换个关键词，或清除筛选后重试。',
  'Clear filters': '清除筛选',
  Input: '输入',
  Output: '输出',
  'Best for': '适用场景',
  'Before using': '使用前检查',
  'Back to model catalog': '返回模型目录',
  'Related models': '同类模型',
  'Model capabilities': '模型能力',
  'Publisher repository': '发布方仓库',
  'Official model card': '官方模型卡',
  Specifications: '规格与场景',
  Parameters: '参数量',
  'Context window': '上下文窗口',
  'Input limit': '输入上限',
  'Output limit': '输出上限',
  'Weight license': '权重许可',
  'Dense vector dimensions': '稠密向量维度',
  'Usage guidance': '使用建议',
  'Specification source': '规格来源',
  '{{value}} tokens': '{{value}} token',
  '{{value}} active': '{{value}} 激活参数',
  'Request example': '请求示例',
  'Deployment and integration': '部署与接入',
  'Example input': '示例输入',
  'Response example': '响应示例',
  'View response': '查看响应',
  'Hide response': '收起响应',
  'View the response to see what the result looks like.':
    '展开后可查看响应的内容与格式。',
  'Device label image': '设备标签图片',
  Device: '设备',
  Inspected: '已检查',
  'This response shows a shortened vector.': '此处仅展示向量片段。',
  'Replace the image URL with an address that your model service can access.':
    '将图片链接替换为模型服务可以访问的地址。',
  'Choose a serving environment': '选择推理环境',
  'Confirm your inference provider or local runtime supports the published checkpoint and its input types.':
    '确认推理服务或本地框架支持对应权重和所需输入类型。',
  'Confirm the model ID': '确认模型 ID',
  'Use the model ID and context limits reported by your inference service.':
    '使用推理服务公布的模型 ID 与上下文限制。',
  'Use the service’s request format': '按服务格式发起请求',
  'For an OpenAI-compatible service, fill in its endpoint and authentication and adapt the JSON below.':
    '使用兼容 OpenAI 的服务时，填入其接口地址和鉴权信息，再调整下面的 JSON。',
  'Example JSON body': '请求体示例',
  'The request body uses the publisher’s repository ID. Use your inference service’s model ID if it differs.':
    '请求体使用发布方的仓库 ID。如推理服务使用其他 ID，请替换为该服务的模型 ID。',
  'Copy request body': '复制请求体',
  'Model selection guide': '模型选型指南',
  'Match the task and the input': '明确任务和输入',
  'Start with what you will send and what you need back. Use vision models for images and embedding models for semantic retrieval.':
    '先明确要提交的内容和所需结果。处理图像可选视觉模型，构建语义检索可选嵌入模型。',
  'Check the effective limits': '核对实际限制',
  'Compare context, model size, and license terms. For self-hosting, account for the full weights and memory used by long requests.':
    '对比上下文、参数规模和许可条款。自托管时，还要估算完整权重与长请求占用的内存。',
  'Choose how to serve the model': '确定部署方式',
  'Use a provider that supports the exact model or deploy the published checkpoint. Confirm the model ID and request format before integration.':
    '选择支持该模型的推理服务，也可以自行部署公开权重。接入前确认实际模型 ID 与请求格式。',
  'Turn source material into clear summaries, drafts, and support replies.':
    '把已有资料整理为清晰的摘要、草稿和客服回复。',
  'Document summaries and support replies': '资料摘要与客服回复',
  'Verify dates, amounts, and commitments against the source material.':
    '对照原文核实日期、金额和承诺事项。',
  'Summarize a support ticket': '归纳客服工单',
  'Summarize this support ticket in three fields: issue, impact, and next step. Two clients could not download their reports after 10:00. The support team can reproduce the issue, and the file service owner has been notified.':
    '将工单整理成「问题、影响、下一步」三项。10:00 后，两位客户无法下载报表。客服团队已复现问题，并已通知文件服务负责人。',
  'Issue: Report downloads fail after 10:00.\nImpact: Two clients reported the issue. Support reproduced it.\nNext step: The file service owner should investigate the download path and share an update.':
    '问题：10:00 后报表下载失败。\n影响：两位客户反馈遇到问题，客服已复现。\n下一步：由文件服务负责人排查下载链路并反馈进展。',
  'Work through structured constraints and return a decision with its basis.':
    '梳理结构化条件，给出方案及判断依据。',
  'Planning and constraint analysis': '排期与约束分析',
  'Check assumptions and arithmetic before acting on a result.':
    '采纳结果前，核对假设、计算和约束。',
  'Choose a feasible review time': '为联合评审排期',
  'Find the first 30-minute slot for a joint review. Mia is available from 14:00 to 15:30. Chen is available from 14:45 to 16:00. The room is free from 15:00 to 16:00.':
    '找出最早可安排的 30 分钟联合评审时段。小米 14:00–15:30 有空，小陈 14:45–16:00 有空，会议室 15:00–16:00 可用。',
  'Suggested slot: 15:00–15:30.\nBasis: This interval is the overlap between both participants’ availability and the room’s availability.':
    '建议时段：15:00–15:30。\n依据：该时段同时满足两位参会人和会议室的空闲时间。',
  'Extract fields from natural language and organize the result for a downstream workflow.':
    '从自然语言中提取字段，为后续工作流提供结构化数据。',
  'Field extraction and structured replies': '字段提取与结构化回复',
  'Validate the response against your schema and handle missing values.':
    '按预期字段结构校验响应，并处理缺失值。',
  'Extract meeting fields': '提取会议字段',
  'Return JSON with title, start_time, and location. Source: The weekly design review starts at 10:00 in Room 3.':
    '用 JSON 返回 title、start_time 和 location。原文：设计周会在 3 号会议室于 10:00 开始。',
  '{\n  "title": "Weekly design review",\n  "start_time": "10:00",\n  "location": "Room 3"\n}':
    '{\n  "title": "设计周会",\n  "start_time": "10:00",\n  "location": "3 号会议室"\n}',
  'Draft small functions, explain existing code, and identify edge cases.':
    '编写函数草稿、解释现有代码，或识别边界情况。',
  'Code drafting and explanation': '代码编写与解释',
  'Verify the behavior and edge cases before integrating generated code.':
    '接入生成代码前，核对行为和边界条件。',
  'Write a deduplication function': '编写去重函数',
  'Write a Python function that removes duplicate strings while preserving their original order.':
    '编写一个 Python 函数，去除重复字符串并保留它们首次出现的顺序。',
  'Read visible details in images, document screenshots, and forms.':
    '读取图片、文档截图和表单中可见的信息。',
  'Screenshot and form understanding': '截图与表单理解',
  'Cross-check unreadable, cropped, or ambiguous fields against the original.':
    '对模糊、裁剪或含义不明确的字段回查原图。',
  'Read a device label': '读出设备标签',
  'Read the device identifier and its inspection status from the image.':
    '从图片中读出设备编号和检查状态。',
  'Device identifier: LAB-04.\nInspection status: Inspected.':
    '设备编号：LAB-04。\n检查状态：已检查。',
  'Represent text as numeric vectors for similarity matching and search.':
    '将文本表示为数值向量，用于相似度匹配和检索。',
  'Semantic search and RAG retrieval': '语义搜索与 RAG 检索',
  'Use the same embedding setup for indexing and queries. Verify retrieval quality on your own corpus.':
    '索引和查询使用同一向量配置，并用自身语料验证检索质量。',
  'Encode a knowledge-base question': '对知识库问题生成向量',
  'How do I export a monthly report?': '如何导出月报？',
}

const english = Object.fromEntries(
  [
    ...Object.keys(zh),
    ...Object.keys(additionalZh),
    ...Object.keys(publishedModelsZh),
    ...MODELS.flatMap((model) => [
      model.resultKey,
      ...(model.attachment?.rows.flat() ?? []),
    ]),
  ].map((key) => [key, key])
)

i18n.addResourceBundle('en', MODEL_SQUARE_NS, {
  ...english,
  ...verticalModelMessages('en'),
})
i18n.addResourceBundle('zhCN', MODEL_SQUARE_NS, {
  ...zh,
  ...additionalZh,
  ...publishedModelsZh,
  ...verticalModelMessages('zhCN'),
})
i18n.addResourceBundle('zhTW', MODEL_SQUARE_NS, {
  ...(zhTW satisfies Record<keyof typeof zh, string>),
  ...(additionalZhTW satisfies Record<keyof typeof additionalZh, string>),
  ...(publishedModelsZhTW satisfies Record<
    keyof typeof publishedModelsZh,
    string
  >),
  ...verticalModelMessages('zhTW'),
})
