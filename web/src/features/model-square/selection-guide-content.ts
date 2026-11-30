import i18n from '@/i18n/config'

import { MODEL_CARD_LOCALES, type LocalizedText } from './model-card-types'

export const SELECTION_GUIDE_NS = 'model-library-guide'

function copy(en: string, zhCN: string, zhTW: string): LocalizedText {
  return { en, zhCN, zhTW }
}

const labels = [
  copy('Model Library', '模型库', '模型庫'),
  copy('Model selection guide', '模型选型指南', '模型選型指南'),
  copy(
    'Turn a real task into a model decision.',
    '从一个具体任务出发，选出合适的模型。',
    '從一個具體任務出發，選出合適的模型。'
  ),
  copy(
    'Start with a representative input. Define the result your team can use, then set the checks it must pass.',
    '从一个代表性输入开始，明确团队需要怎样的结果，再定下验收标准。',
    '從一個代表性輸入開始，明確團隊需要怎樣的結果，再訂定驗收標準。'
  ),
  copy('Explore the cases', '查看选型案例', '查看選型案例'),
  copy('Guide sections', '指南章节', '指南章節'),
  copy('Use cases', '场景案例', '情境案例'),
  copy('Selection criteria', '选型条件', '選型條件'),
  copy('Rollout and validation', '验证与上线', '驗證與上線'),
  copy('Common questions', '常见问题', '常見問題'),
  copy('Jump to a case', '跳转至案例', '跳轉至案例'),
  copy('Open model catalog', '打开模型目录', '開啟模型目錄'),
  copy('Browse healthcare models', '查看医疗健康模型', '查看醫療健康模型'),
  copy('Browse finance models', '查看金融模型', '查看金融模型'),
  copy('Browse legal models', '查看法律模型', '查看法律模型'),
  copy('Task', '任务', '任務'),
  copy('Example input', '输入示例', '輸入範例'),
  copy('Expected output', '预期输出', '預期輸出'),
  copy('Acceptance check', '验收方法', '驗收方法'),
  copy('Research abstracts', '研究摘要', '研究摘要'),
  copy('Population and methods', '研究人群与方法', '研究族群與方法'),
  copy('Traceable to the source', '可回查到原文', '可回查至原始資料'),
  copy(
    'What each model needs to deliver',
    '看懂模型在业务里要交付什么',
    '看懂模型在業務裡要交付什麼'
  ),
  copy(
    'Use these cases as input and output contracts. Adapt the checks to your own workflow before choosing a checkpoint.',
    '用下面的案例梳理输入和输出约定，先按自己的流程调整验收方法，再选模型权重。',
    '用下列案例梳理輸入與輸出約定，先依自己的流程調整驗收方法，再選擇模型權重。'
  ),
  copy(
    'Make the output useful.',
    '让输出可以直接使用。',
    '讓輸出可以直接使用。'
  ),
  copy('Make the result verifiable.', '让结果有据可查。', '讓結果有據可查。'),
  copy(
    'Six checks before you pick a checkpoint',
    '选择模型权重前，先核对这六项',
    '選擇模型權重前，先核對這六項'
  ),
  copy('Move from evaluation to rollout', '从评估走到上线', '從評估走到上線'),
  copy(
    'Ready to narrow your shortlist?',
    '现在可以按业务条件挑模型了',
    '現在可以依業務條件挑選模型了'
  ),
  copy(
    'Filter by task, industry and publisher. Open a model card to verify its documented limits and runtime.',
    '按任务、行业和发布方筛选，再打开模型详情核对适用范围与部署环境。',
    '依任務、產業和發布方篩選，再開啟模型詳情核對適用範圍與部署環境。'
  ),
  copy('Text generation', '文本生成', '文字生成'),
  copy('Embeddings and retrieval', '向量嵌入与检索', '向量嵌入與檢索'),
  copy('Code understanding', '代码理解', '程式碼理解'),
  copy('Vision understanding', '图像理解', '影像理解'),
  copy('Reasoning', '推理', '推理'),
]

type GuideCase = {
  id: string
  name: LocalizedText
  capability: string
  task: LocalizedText
  input: LocalizedText
  output: LocalizedText
  acceptance: LocalizedText
  domain?: 'medical' | 'finance' | 'legal'
}

export const GUIDE_CASES: readonly GuideCase[] = [
  {
    id: 'support',
    name: copy('Customer support', '客户支持', '客戶支援'),
    capability: 'Text generation',
    task: copy(
      'Turn a long ticket into a handoff that another support agent can act on.',
      '把长工单整理成下一位客服能接手的交接记录。',
      '將長工單整理成下一位客服能接手的交接記錄。'
    ),
    input: copy(
      'Export failed at 14:17. Two workspace members reported the error. Support reproduced it. The reporting team has been notified.',
      '14:17 导出失败，两位工作区成员报告了错误。客服已复现，并通知报表团队。',
      '14:17 匯出失敗，兩位工作區成員回報錯誤。客服已重現，並通知報表團隊。'
    ),
    output: copy(
      'Issue: Export failure at 14:17\nImpact: 2 members\nStatus: Reproduced by support\nNext step: Reporting team investigates',
      '问题：14:17 导出失败\n影响：2 位成员\n状态：客服已复现\n下一步：报表团队调查',
      '問題：14:17 匯出失敗\n影響：2 位成員\n狀態：客服已重現\n下一步：報表團隊調查'
    ),
    acceptance: copy(
      'Require all four fields. Check time and reported impact against the ticket, and reject an invented deadline or completed fix.',
      '四项字段都要齐全。回查时间与报告人数，拦截凭空出现的解决时间或修复结论。',
      '四項欄位都要齊全。回查時間與回報人數，攔截憑空出現的解決時間或修復結論。'
    ),
  },
  {
    id: 'knowledge',
    name: copy('Knowledge retrieval', '知识库检索', '知識庫檢索'),
    capability: 'Embeddings and retrieval',
    task: copy(
      'Find the correct policy passage before drafting an answer with a citation.',
      '先找对制度段落，再撰写可回查出处的答案。',
      '先找到正確的制度段落，再撰寫可回查出處的答案。'
    ),
    input: copy(
      'Who approves a subscription renewal? The index contains procurement, access and travel policies.',
      '订阅续费由谁审批？索引收录了采购、权限和差旅制度。',
      '訂閱續費由誰審核？索引收錄了採購、權限與差旅制度。'
    ),
    output: copy(
      'Top match: Procurement policy, §4.2\nApprover: The department budget owner\nEvidence: Approval matrix for recurring subscriptions',
      '首条命中：采购制度 §4.2\n审批人：部门预算负责人\n依据：周期订阅审批矩阵',
      '首筆命中：採購制度 §4.2\n審核人：部門預算負責人\n依據：定期訂閱審核矩陣'
    ),
    acceptance: copy(
      'Score retrieval separately from answer quality. The correct passage must rank in the top three and support the named approver. Return a missing source state when nothing matches.',
      '分别验收召回与答案质量。正确段落应进入前三条，且足以支持审批人结论。没有匹配材料时返回缺少来源状态。',
      '分別驗收召回與答案品質。正確段落應進入前三筆，且足以支持審核人結論。沒有相符資料時回傳缺少來源狀態。'
    ),
  },
  {
    id: 'engineering',
    name: copy('Engineering review', '工程评审', '工程審查'),
    capability: 'Code understanding',
    task: copy(
      'Explain a small change and identify a behavior that needs a regression check.',
      '解释一处小改动，并指出需要回归验证的行为。',
      '解釋一處小改動，並找出需要回歸驗證的行為。'
    ),
    input: copy(
      'The update changes sortOrders(items) to sortOrders(items, direction). With no direction, preserve ascending order. Equal dates must keep their original order.',
      '更新将 sortOrders(items) 改为 sortOrders(items, direction)。省略 direction 时保持升序，相同日期要保留原排列。',
      '更新將 sortOrders(items) 改為 sortOrders(items, direction)。省略 direction 時維持升冪，相同日期需保留原排序。'
    ),
    output: copy(
      'Default: Ascending\nRegression cases: Omitted direction, descending, equal dates\nExpected for ties: Original order',
      '默认：升序\n回归用例：省略方向、降序、日期相同\n同值预期：保留原顺序',
      '預設：升冪\n回歸案例：省略方向、降冪、日期相同\n同值預期：保留原順序'
    ),
    acceptance: copy(
      'Run the suggested cases in the existing suite and verify public call sites. Ask the model to flag any behavior that the supplied diff leaves ambiguous.',
      '在现有测试集中运行建议用例，并核查原有调用方。要求模型标出差异文件里无法确认的行为。',
      '在現有測試集中執行建議案例，並核查原有呼叫端。要求模型標出差異文件裡無法確認的行為。'
    ),
  },
  {
    id: 'documents',
    name: copy('Document extraction', '文档抽取', '文件擷取'),
    capability: 'Vision understanding',
    task: copy(
      'Read visible fields from a photographed delivery note into a receiving register.',
      '从拍摄的送货单中读取可见字段，整理到收货登记表。',
      '從拍攝的送貨單中讀取可見欄位，整理至收貨登記表。'
    ),
    input: copy(
      'Delivery note image. Visible fields read PO 80741, 17 cartons and 12 March. The recipient box is partly obscured.',
      '送货单照片中可见订单号 PO 80741、17 箱和 3 月 12 日。收货人一栏部分被遮挡。',
      '送貨單照片可見訂單號 PO 80741、17 箱和 3 月 12 日。收貨人欄位部分遭遮擋。'
    ),
    output: copy(
      'Order: PO 80741\nQuantity: 17 cartons\nDate: 12 March\nRecipient: Unknown',
      '订单：PO 80741\n数量：17 箱\n日期：3 月 12 日\n收货人：未知',
      '訂單：PO 80741\n數量：17 箱\n日期：3 月 12 日\n收貨人：未知'
    ),
    acceptance: copy(
      'Check field values against the same image, including units and date format. An obscured field must stay unknown and enter review.',
      '用同一张图逐字段核对，包含单位和日期格式。遮挡字段应保留未知，并转入人工核对。',
      '用同一張圖逐欄位核對，包含單位與日期格式。遮擋欄位應保留未知，並轉入人工核對。'
    ),
  },
  {
    id: 'planning',
    name: copy('Operations planning', '运营排程', '營運排程'),
    capability: 'Reasoning',
    task: copy(
      'Pick the first slot that meets all constraints in a dispatch request.',
      '根据调度请求中的约束，找出最早符合全部条件的时段。',
      '根據調度請求中的限制，找出最早符合所有條件的時段。'
    ),
    input: copy(
      'The load needs 35 minutes. Lane A opens from 14:20 to 14:50. Lane B opens from 14:45 to 15:30. Finish before 15:25.',
      '装载需 35 分钟。A 通道 14:20–14:50 可用，B 通道 14:45–15:30 可用，要求在 15:25 前完成。',
      '裝載需 35 分鐘。A 通道 14:20–14:50 可用，B 通道 14:45–15:30 可用，須於 15:25 前完成。'
    ),
    output: copy(
      'Lane: B\nWindow: 14:45 to 15:20\nFinish: 5 minutes before the deadline',
      '通道：B\n窗口：14:45–15:20\n结束：比截止时间早 5 分钟',
      '通道：B\n區間：14:45–15:20\n結束：比截止時間早 5 分鐘'
    ),
    acceptance: copy(
      'Check duration, resource availability and deadline independently. If they cannot all be satisfied, require an explicit no slot result.',
      '分别校验作业时长、资源可用时间和截止时间。三者无法同时满足时，应明确返回无可用时段。',
      '分別驗證作業時長、資源可用時間和截止時間。三者無法同時符合時，應明確回傳無可用時段。'
    ),
  },
  {
    id: 'medical',
    name: copy('Medical literature', '医学文献', '醫學文獻'),
    capability: 'Text generation',
    domain: 'medical',
    task: copy(
      'Extract research design facts and link each field to the original abstract.',
      '提取研究设计信息，将字段与原始摘要中的出处关联。',
      '擷取研究設計資訊，將欄位與原始摘要中的出處建立關聯。'
    ),
    input: copy(
      'Methods: two reviewers independently assessed 127 anonymized reports. An adjudicator resolved disagreements.',
      '方法：两名审阅者分别评价 127 份去标识报告，由第三方审阅者裁定分歧。',
      '方法：兩名審閱者分別評估 127 份去識別報告，由第三方審閱者裁定分歧。'
    ),
    output: copy(
      'Material: 127 anonymized reports\nReview method: Two independent reviewers\nDisagreements: Adjudication\nSource: Methods',
      '材料：127 份去标识报告\n审阅方法：双人独立审阅\n分歧处理：第三方裁定\n来源：方法段',
      '資料：127 份去識別報告\n審閱方法：雙人獨立審閱\n分歧處理：第三方裁定\n來源：方法段'
    ),
    acceptance: copy(
      'Review every number and attribution in the original. Use authorized research material and send uncertain fields to the research team for review.',
      '逐一核对原文的数量和出处。使用获准处理的研究材料，将不确定字段交给研究团队复核。',
      '逐一核對原文的數量與出處。使用獲准處理的研究資料，將不確定欄位交由研究團隊複核。'
    ),
  },
  {
    id: 'finance',
    name: copy('Financial disclosures', '财务披露', '財務揭露'),
    capability: 'Text generation',
    domain: 'finance',
    task: copy(
      'Capture a reporting figure with the period, currency and unit that give it meaning.',
      '提取财务数值，同时保留报告期间、币种和计量单位。',
      '擷取財務數值，同時保留報告期間、幣別與計量單位。'
    ),
    input: copy(
      'Statement note 7, amounts in millions of USD. Operating expenses for the quarter ended 30 June 2025 were 12.7.',
      '财务报表附注 7，单位为百万美元。截至 2025 年 6 月 30 日的季度，运营费用为 12.7。',
      '財務報表附註 7，單位為百萬美元。截至 2025 年 6 月 30 日的季度，營運費用為 12.7。'
    ),
    output: copy(
      'Metric: Operating expenses\nPeriod end: 2025/06/30\nAmount: 12.7 million USD\nSource: Note 7',
      '指标：运营费用\n期间截止：2025/06/30\n金额：1,270 万美元\n来源：附注 7',
      '指標：營運費用\n期間截止：2025/06/30\n金額：1,270 萬美元\n來源：附註 7'
    ),
    acceptance: copy(
      'Verify the amount, scale and period against the disclosure. Use a deterministic calculation for unit conversions, totals and comparisons.',
      '对照披露文件核查金额、数量级和期间。单位换算、汇总与比较使用确定性计算。',
      '對照揭露文件核查金額、數量級與期間。單位換算、彙總與比較使用確定性計算。'
    ),
  },
  {
    id: 'legal',
    name: copy('Contract clauses', '合同条款', '契約條款'),
    capability: 'Text generation',
    domain: 'legal',
    task: copy(
      'Prepare a clause index that keeps conditions and exceptions visible for review.',
      '整理条款索引，保留适用条件与例外供复核。',
      '整理條款索引，保留適用條件與例外供複核。'
    ),
    input: copy(
      '§7.2: Either party may end the agreement with 45 days of written notice. Annex A sets a separate notice period for scheduled renewals.',
      '§7.2：任一方可提前 45 天书面通知终止协议。附件 A 对计划续期规定了单独的通知期限。',
      '§7.2：任一方可提前 45 天書面通知終止協議。附件 A 對計畫續期規定了個別的通知期限。'
    ),
    output: copy(
      'Clause: §7.2\nNotice: 45 days, in writing\nException: Check Annex A for renewals',
      '条款：§7.2\n通知：提前 45 天，书面形式\n例外：续期规则见附件 A',
      '條款：§7.2\n通知：提前 45 天，書面形式\n例外：續期規則見附件 A'
    ),
    acceptance: copy(
      'Open both cited sections during review. Keep the renewal exception intact and require a reviewer to resolve applicability before use.',
      '复核时同时查看引用的两处内容。保留续期例外，并由审阅人员在使用前确认适用性。',
      '複核時同時查看引用的兩處內容。保留續期例外，並由審閱人員於使用前確認適用性。'
    ),
  },
]

export const GUIDE_CRITERIA = [
  {
    title: copy('Input types', '输入形态', '輸入形式'),
    body: copy(
      'List every input the workflow needs. OCR may suffice for plain printed text. Use image understanding when the answer depends on layout, marks, charts or positional relationships.',
      '列出流程中的每种输入。只读印刷文字时可以先考虑 OCR，答案依赖版式、标记、图表或相对位置时再选择图像理解模型。',
      '列出流程中的每種輸入。僅讀取印刷文字時可先考慮 OCR，答案依賴版面、標記、圖表或相對位置時再選擇影像理解模型。'
    ),
  },
  {
    title: copy('Output contract', '输出约定', '輸出約定'),
    body: copy(
      'Define fields, allowed values and what happens when information is absent. Validate JSON with a schema and keep citations tied to source identifiers.',
      '先确定字段、允许值和缺项处理方式。使用 Schema 校验 JSON，并把引用绑定到原始材料编号。',
      '先確定欄位、允許值和缺項處理方式。使用 Schema 驗證 JSON，並將引文綁定至原始資料編號。'
    ),
  },
  {
    title: copy('Effective context', '实际上下文', '實際上下文'),
    body: copy(
      'Count the request template, source passages, image tokens and reserved output together. Confirm the effective limit in the serving configuration and try a boundary case.',
      '合计请求模板、引用段落、图像 token 和预留输出，核对实际服务上限，再验证一次接近上限的输入。',
      '合計請求範本、引用段落、影像 token 與預留輸出，核對實際服務上限，再驗證一次接近上限的輸入。'
    ),
  },
  {
    title: copy('Rights and data', '授权与数据', '授權與資料'),
    body: copy(
      'Read the checkpoint terms for your use and distribution plan. Confirm whether the serving environment can access the files, and document retention and access rules.',
      '按使用与分发范围阅读该权重的许可条款。确认推理环境能否访问所需文件，并记录留存时间和访问规则。',
      '依使用與散布範圍閱讀該權重的授權條款。確認推論環境能否存取所需檔案，並記錄保存時間和存取規則。'
    ),
  },
  {
    title: copy('Serving budget', '服务开销', '服務開銷'),
    body: copy(
      'Measure first token latency, full response latency and sustained throughput at the planned request lengths and concurrency. Reserve memory for weights and working state.',
      '按预计请求长度和并发量测量首 token 延迟、完整响应延迟和持续吞吐，并为权重及运行状态预留内存。',
      '依預計請求長度與併發量量測首 token 延遲、完整回應延遲及持續吞吐，並為權重及執行狀態預留記憶體。'
    ),
  },
  {
    title: copy('Failure behavior', '失败处理', '失敗處理'),
    body: copy(
      'Define when the workflow should omit a value, ask for missing evidence or queue work for a person. Include unreadable inputs and conflicting evidence in acceptance testing.',
      '约定何时留空、请求补充证据或转人工。验收应覆盖输入不可读、证据冲突等情况。',
      '約定何時留空、請求補充證據或轉人工。驗收應涵蓋輸入無法讀取、證據衝突等情況。'
    ),
  },
]

export const GUIDE_ROLLOUT = [
  {
    title: copy('Freeze a task set', '固定评估集', '固定評估集'),
    body: copy(
      'Collect ordinary requests, boundary cases and predictable failure cases. Record the source, expected fields and grading rule for each request. Keep an unseen set for the final check.',
      '收集日常请求、边界输入和已知易错场景。为每条记录来源、预期字段和评分规则，并保留一组未参与调试的材料做最终验证。',
      '收集日常請求、邊界輸入和已知易錯情境。為每筆記錄來源、預期欄位及評分規則，並保留一組未參與調整的資料做最終驗證。'
    ),
  },
  {
    title: copy(
      'Measure on the target runtime',
      '在目标环境测量',
      '在目標環境量測'
    ),
    body: copy(
      'Record the checkpoint revision, template, precision, hardware and request limits. Track programmatic checks, human review, latency and cost using the same conditions.',
      '记录权重版本、模板、精度、硬件和请求上限。在同一条件下统计自动校验、人工复核、延迟与成本。',
      '記錄權重版本、範本、精度、硬體與請求上限。在相同條件下統計自動驗證、人工複核、延遲與成本。'
    ),
  },
  {
    title: copy('Release in stages', '分阶段上线', '分階段上線'),
    body: copy(
      'Begin with internal review and limited traffic. Watch invalid outputs, unsupported claims and timeouts. Keep the prior approved configuration available if the new one misses its threshold.',
      '从内部复核和少量流量开始，监测无效输出、无来源结论和超时。保留此前通过验收的配置，以便新配置低于阈值时恢复。',
      '從內部複核與少量流量開始，監測無效輸出、無來源結論與逾時。保留先前通過驗收的設定，以便新設定低於門檻時恢復。'
    ),
  },
]

export const GUIDE_FAQ = [
  {
    title: copy(
      'When do I need an embedding model?',
      '什么情况下需要嵌入模型？',
      '什麼情況下需要嵌入模型？'
    ),
    body: copy(
      'Use embeddings when the immediate output is a set of relevant passages or similar records. A generation model can write the answer after retrieval. Measure the quality of each stage.',
      '当当前步骤需要返回相关段落或相似记录时，可以用嵌入模型。需要撰写答案时可在检索后接生成模型，并分别度量两步质量。',
      '當目前步驟需要回傳相關段落或相似記錄時，可使用嵌入模型。需要撰寫答案時可在檢索後接生成模型，並分別衡量兩步品質。'
    ),
  },
  {
    title: copy(
      'When should a document workflow use vision?',
      '文档流程什么时候该用视觉模型？',
      '文件流程何時該用視覺模型？'
    ),
    body: copy(
      'Choose vision if relationships between cells, marks, shapes or regions affect the answer. For digital text, preserve the source text and page anchors where your extractor already provides them.',
      '当答案取决于单元格、标记、形状或页面区域间的关系时，选择视觉模型。如果提取工具已经提供电子文本和页码锚点，应留存这些来源。',
      '當答案取決於儲存格、標記、形狀或頁面區域間的關係時，選擇視覺模型。如擷取工具已提供電子文字與頁碼定位，應保留這些來源。'
    ),
  },
  {
    title: copy(
      'How much context do long documents need?',
      '长文档需要多大的上下文？',
      '長文件需要多大的上下文？'
    ),
    body: copy(
      'Measure representative documents after processing and tokenization. Reserve space for instructions and output. If relevant information fits in a subset, try section retrieval and evaluate whether it preserves evidence.',
      '按实际预处理和分词后的长度测量典型文档，另留指令和输出空间。所需信息集中在部分章节时，试用分段检索并验证证据是否完整。',
      '依實際前處理和斷詞後的長度量測代表性文件，另留指令與輸出空間。所需資訊集中於部分章節時，試用分段檢索並驗證證據是否完整。'
    ),
  },
  {
    title: copy(
      'How should I read a published benchmark?',
      '怎样看发布方的评测分数？',
      '怎樣看發布方的評測分數？'
    ),
    body: copy(
      'Check the dataset, prompt format, scoring method and model revision. Use the result to shortlist candidates. Make your deployment decision with representative inputs and the target runtime.',
      '核对数据集、提示格式、评分方式和模型版本，用公开结果缩小选择范围。部署决定应结合代表性输入和目标运行环境。',
      '核對資料集、提示格式、評分方式與模型版本，用公開結果縮小選擇範圍。部署決定應結合代表性輸入與目標執行環境。'
    ),
  },
  {
    title: copy(
      'What should happen when an answer lacks evidence?',
      '答案缺少依据时该怎么处理？',
      '答案缺少依據時該怎麼處理？'
    ),
    body: copy(
      'Return a defined missing evidence state with the fields that need review. Log the reason separately from the generated answer so the team can improve the source material or request.',
      '按约定返回缺少依据状态和待复核字段。把原因与生成答案分别记录，便于改进资料或请求。',
      '依約定回傳缺少依據狀態和待複核欄位。將原因與生成答案分別記錄，便於改進資料或請求。'
    ),
  },
  {
    title: copy(
      'What changes after a model or runtime upgrade?',
      '升级模型或推理框架后要复核什么？',
      '升級模型或推論框架後要複核什麼？'
    ),
    body: copy(
      'Run the same acceptance set again. Recheck request formatting, output validity, context limits, latency and memory. Keep the version and configuration used for each result.',
      '重跑同一套验收。复核请求格式、输出有效性、上下文限制、延迟和内存，并记录每份结果使用的版本及配置。',
      '重跑同一套驗收。複核請求格式、輸出有效性、上下文限制、延遲與記憶體，並記錄每份結果使用的版本及設定。'
    ),
  },
]

const guideCopy = [
  ...labels,
  ...GUIDE_CASES.flatMap(({ name, task, input, output, acceptance }) => [
    name,
    task,
    input,
    output,
    acceptance,
  ]),
  ...[...GUIDE_CRITERIA, ...GUIDE_ROLLOUT, ...GUIDE_FAQ].flatMap(
    ({ title, body }) => [title, body]
  ),
]

for (const language of MODEL_CARD_LOCALES) {
  i18n.addResourceBundle(
    language,
    SELECTION_GUIDE_NS,
    Object.fromEntries(guideCopy.map((value) => [value.en, value[language]]))
  )
}
