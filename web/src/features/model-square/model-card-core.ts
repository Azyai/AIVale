import type { LocalizedText, ModelCardContent } from './model-card-types'

function localized(en: string, zhCN: string, zhTW: string): LocalizedText {
  return { en, zhCN, zhTW }
}

export const CORE_MODEL_CARDS: Record<string, ModelCardContent> = {
  'deepseek-ai/DeepSeek-V3': {
    overview: localized(
      'The original DeepSeek-V3 is a general-purpose mixture-of-experts text model. The 671B-parameter main model activates 37B parameters per token.',
      '初代 DeepSeek-V3 是通用混合专家文本模型。主模型含 671B 参数，每个 token 激活 37B 参数。',
      '初代 DeepSeek-V3 是通用混合專家文字模型。主模型含 671B 參數，每個 token 啟用 37B 參數。'
    ),
    strengths: localized(
      'Use it to summarize long material, compare documents, or turn a brief into a draft. The 128K context accommodates larger source sets within the serving limit.',
      '适合长文摘要、文档对照以及基于简报起草内容。在服务允许的范围内，128K 上下文可容纳更多原始材料。',
      '適合長文摘要、文件對照及依簡報起草內容。在服務允許的範圍內，128K 上下文可容納更多原始資料。'
    ),
    limitations: localized(
      'Check synthesized claims against the original material. A local deployment still needs the full weight set, even though only a subset is active for each token.',
      '对照原文核实综合结论。即使每个 token 只激活部分参数，本地部署仍需要完整权重。',
      '對照原文核對綜合結論。即使每個 token 只啟用部分參數，本機部署仍需要完整權重。'
    ),
    preparation: localized(
      'Label source documents or sections in the prompt. Specify which claims need citations and how the response should handle missing evidence.',
      '在提示词中标明文档或章节，注明哪些结论需要引文，以及证据缺失时如何作答。',
      '在提示詞中標明文件或章節，註明哪些結論需要引用，以及證據不足時如何作答。'
    ),
    runtime: localized(
      'Verify that the serving engine and accelerators support the published FP8 checkpoint, or convert the weights to BF16 using the publisher’s script. Include the separate 14B multi-token prediction module in storage planning if retaining the full distribution.',
      '确认推理框架及加速卡支持发布的 FP8 权重，或使用发布方脚本转换为 BF16。保留完整发布包时，将独立的 14B 多 token 预测模块计入存储预算。',
      '確認推理框架及加速卡支援發布的 FP8 權重，或使用發布方指令碼轉換成 BF16。保留完整發行套件時，將獨立的 14B 多 token 預測模組納入儲存預算。'
    ),
    evaluation: localized(
      'Check important facts and cite coverage on representative documents. Measure time to first token and peak memory at the input lengths you expect to serve.',
      '用代表性文档核对关键事实和引用覆盖率，并在预计处理的输入长度下测量首 token 延迟与显存峰值。',
      '用具代表性的文件核對重要事實和引用涵蓋率，並在預計處理的輸入長度下量測首 token 延遲與顯示記憶體峰值。'
    ),
    references: [
      {
        label: localized(
          'DeepSeek-V3 technical report',
          'DeepSeek-V3 技术报告',
          'DeepSeek-V3 技術報告'
        ),
        href: 'https://arxiv.org/abs/2412.19437',
      },
      {
        label: localized(
          'Publisher inference guide',
          '发布方推理指南',
          '發布方推理指南'
        ),
        href: 'https://github.com/deepseek-ai/DeepSeek-V3#6-how-to-run-locally',
      },
    ],
  },
  'deepseek-ai/DeepSeek-R1': {
    overview: localized(
      'The original DeepSeek-R1 is a reasoning checkpoint built on DeepSeek-V3-Base. It retains the 671B total and 37B active parameter architecture with a published 128K context.',
      '初代 DeepSeek-R1 是基于 DeepSeek-V3-Base 的推理模型。它沿用总量 671B、激活量 37B 的参数架构，发布的上下文为 128K。',
      '初代 DeepSeek-R1 是基於 DeepSeek-V3-Base 的推理模型。它沿用總量 671B、啟用量 37B 的參數架構，發布的上下文為 128K。'
    ),
    strengths: localized(
      'Use it for multi-step mathematics, logic, or code analysis when an answer can be checked against a known result or executable procedure.',
      '适合多步骤数学、逻辑题和代码分析，尤其适用于能用已知结果或可执行程序验证答案的任务。',
      '適合多步驟數學、邏輯題和程式碼分析，尤其適用於能用已知結果或可執行程式驗證答案的任務。'
    ),
    limitations: localized(
      'Long reasoning can exhaust the output budget and increase latency. Check the final conclusion independently in workflows that depend on correctness.',
      '较长的推理可能耗尽输出预算并增加延迟。对正确性有要求的流程需独立验证最终结论。',
      '較長的推理可能用完輸出預算並增加延遲。重視正確性的流程需獨立驗證最終結論。'
    ),
    preparation: localized(
      'Put the task, constraints, and answer format in the user message, as DeepSeek recommends for this checkpoint. Supply the assumptions needed to check the final result.',
      '按发布方建议，将任务、约束和答案格式写入用户消息，并提供验证最终结果所需的前提。',
      '依發布方建議，將任務、限制條件和答案格式寫入使用者訊息，並提供驗證最終結果所需的前提。'
    ),
    runtime: localized(
      'Plan for the full weights and the KV cache of long sequences. DeepSeek recommends starting at temperature 0.6 for this release.',
      '为完整权重和长序列 KV 缓存预留容量。此版本可从发布方建议的温度 0.6 开始调试。',
      '為完整權重和長序列 KV 快取預留容量。此版本可從發布方建議的溫度 0.6 開始調整。'
    ),
    evaluation: localized(
      'Check answer accuracy, constraint coverage, and how often responses end before delivering a conclusion. Repeat sampling to measure stability.',
      '核对答案准确率、约束满足情况，以及响应在给出结论前被截断的频率。用重复采样衡量稳定性。',
      '核對答案準確率、限制條件是否滿足，以及回應在給出結論前被截斷的頻率。用重複取樣衡量穩定性。'
    ),
    references: [
      {
        label: localized(
          'DeepSeek-R1 research paper',
          'DeepSeek-R1 研究论文',
          'DeepSeek-R1 研究論文'
        ),
        href: 'https://arxiv.org/abs/2501.12948',
      },
      {
        label: localized(
          'Publisher usage recommendations',
          '发布方使用建议',
          '發布方使用建議'
        ),
        href: 'https://github.com/deepseek-ai/DeepSeek-R1#usage-recommendations',
      },
    ],
  },
  'Qwen/Qwen2.5-72B-Instruct': {
    overview: localized(
      'This is the 72.7B instruction-tuned Qwen2.5 text model. The publisher reports up to 131,072 context tokens with YaRN and up to 8,192 generated tokens.',
      '这是含 72.7B 参数的 Qwen2.5 指令微调文本模型。发布方公布启用 YaRN 后的上下文上限为 131,072 token，生成上限为 8,192 token。',
      '這是含 72.7B 參數的 Qwen2.5 指令微調文字模型。發布方公布啟用 YaRN 後的上下文上限為 131,072 token，生成上限為 8,192 token。'
    ),
    strengths: localized(
      'Use it for multilingual document processing, table interpretation, and JSON output. Chinese and English are among the languages listed by the publisher.',
      '适合多语言文档处理、表格理解和 JSON 输出。发布方公布的支持语言包含中文和英文。',
      '適合多語文件處理、表格理解及 JSON 輸出。發布方公布的支援語言包含中文和英文。'
    ),
    limitations: localized(
      'The default configuration allows 32,768 context tokens. Static YaRN can change short-input behavior, and structured responses still need validation.',
      '默认配置的上下文为 32,768 token。静态 YaRN 可能改变短输入时的表现，结构化输出仍需校验。',
      '預設設定的上下文為 32,768 token。靜態 YaRN 可能改變短輸入時的表現，結構化輸出仍需驗證。'
    ),
    preparation: localized(
      'Apply the released chat template. For extraction, provide field names, allowed values, and a rule for missing data to make validation possible.',
      '使用发布方对话模板。提取信息时明确字段名称、允许值和缺失处理规则，方便校验输出。',
      '使用發布方對話範本。擷取資訊時明確指定欄位名稱、允許值和缺漏處理規則，方便驗證輸出。'
    ),
    runtime: localized(
      'Use a runtime compatible with the checkpoint and enable YaRN only for workloads that need the extended context. Set the serving limits with room for the response.',
      '使用与权重兼容的推理框架，仅为需要扩展上下文的任务启用 YaRN。配置服务上限时为输出预留空间。',
      '使用與權重相容的推理框架，僅為需要擴充上下文的任務啟用 YaRN。設定服務上限時為輸出預留空間。'
    ),
    evaluation: localized(
      'Measure JSON validity and field-level accuracy separately. Include incomplete documents and the longest inputs expected under the chosen configuration.',
      '分别测量 JSON 格式通过率和字段准确率。纳入材料缺失的样本，以及所选配置下预计处理的最长输入。',
      '分別量測 JSON 格式通過率和欄位準確率。納入資料缺漏的樣本，以及所選設定下預計處理的最長輸入。'
    ),
    references: [
      {
        label: localized(
          'Qwen2.5 release notes',
          'Qwen2.5 发布说明',
          'Qwen2.5 發布說明'
        ),
        href: 'https://qwenlm.github.io/blog/qwen2.5/',
      },
    ],
  },
  'Qwen/Qwen2.5-Coder-32B-Instruct': {
    overview: localized(
      'This 32.5B instruction-tuned Qwen2.5-Coder checkpoint focuses on code generation, code analysis, and repair.',
      '这个含 32.5B 参数的 Qwen2.5-Coder 指令模型侧重代码生成、代码分析与修复。',
      '這個含 32.5B 參數的 Qwen2.5-Coder 指令模型著重程式碼生成、分析與修正。'
    ),
    strengths: localized(
      'Use it to explain code or propose changes spanning related functions. Extra context can carry relevant interfaces, usages, and error logs.',
      '适合解释代码或提出涉及关联函数的修改。扩展上下文可纳入相关接口、调用位置与错误日志。',
      '適合解釋程式碼或提出涉及關聯函式的修改。擴充上下文可納入相關介面、呼叫位置與錯誤記錄。'
    ),
    limitations: localized(
      'Generated code can compile while changing behavior. Review assumptions about dependencies and interfaces. The 131,072-token context requires YaRN beyond the default 32,768.',
      '生成代码即使能编译，也可能改变原有行为。核对依赖与接口假设。默认上下文为 32,768 token，扩展到 131,072 需启用 YaRN。',
      '產生的程式碼即使可編譯，也可能改變既有行為。核對相依套件與介面假設。預設上下文為 32,768 token，擴充到 131,072 需啟用 YaRN。'
    ),
    preparation: localized(
      'Provide the language and version, current contract, relevant callers, and expected edge behavior. Ask for a focused patch when reviewing a change.',
      '提供语言及版本、现有契约、相关调用者和预期边界行为。审查改动时，要求模型给出范围明确的补丁。',
      '提供語言與版本、既有契約、相關呼叫端及預期邊界行為。審查變更時，要求模型給出範圍明確的修補內容。'
    ),
    runtime: localized(
      'Use the instruction checkpoint’s chat template. For long repository requests, verify that the runtime supports YaRN and exposes the configured context limit.',
      '使用该指令权重的对话模板。处理长仓库上下文时，确认推理框架支持 YaRN，并提供配置中的长度上限。',
      '使用此指令權重的對話範本。處理長儲存庫上下文時，確認推理框架支援 YaRN，並採用設定中的長度上限。'
    ),
    evaluation: localized(
      'Compile or type-check generated patches and run the repository’s checks. Include malformed input, boundary cases, and compatibility with existing callers.',
      '对生成补丁执行编译或类型检查，并运行仓库现有验证。覆盖格式异常的输入、边界场景和原有调用者的兼容性。',
      '對產生的修補內容執行編譯或型別檢查，並執行儲存庫既有驗證。涵蓋格式異常的輸入、邊界情境和原有呼叫端的相容性。'
    ),
    references: [
      {
        label: localized(
          'Qwen2.5-Coder technical report',
          'Qwen2.5-Coder 技术报告',
          'Qwen2.5-Coder 技術報告'
        ),
        href: 'https://arxiv.org/abs/2409.12186',
      },
    ],
  },
  'Qwen/Qwen2.5-VL-72B-Instruct': {
    overview: localized(
      'The 72B-class Qwen2.5-VL instruction checkpoint accepts text, images, and video and returns text. The published configuration uses a 32,768-token context.',
      '72B 量级的 Qwen2.5-VL 指令模型接收文字、图像和视频，输出文字。发布配置采用 32,768 token 的上下文。',
      '72B 等級的 Qwen2.5-VL 指令模型接收文字、影像和影片，輸出文字。發布設定採用 32,768 token 的上下文。'
    ),
    strengths: localized(
      'Use it to extract fields from forms, interpret chart labels, and locate objects in images or events in video.',
      '适合提取表单字段、读解图表标签，以及定位图像中的对象或视频中的事件。',
      '適合擷取表單欄位、判讀圖表標籤，以及定位影像中的物件或影片中的事件。'
    ),
    limitations: localized(
      'Small text, blurred scans, and sparse frame sampling can hide relevant evidence. The publisher cautions against YaRN for spatial or temporal localization.',
      '小字、模糊扫描件和稀疏采样的视频帧可能遗漏关键证据。发布方不建议为空间或时间定位任务启用 YaRN。',
      '小字、模糊掃描檔和稀疏取樣的影片影格可能遺漏關鍵證據。發布方不建議為空間或時間定位任務啟用 YaRN。'
    ),
    preparation: localized(
      'Supply the clearest page or clip and identify the exact fields or time span to inspect. Use the publisher’s multimodal processor and chat template.',
      '提供尽量清晰的页面或片段，指定需要读取的字段或时段。使用发布方的多模态处理器和对话模板。',
      '提供儘量清楚的頁面或片段，指定需讀取的欄位或時段。使用發布方的多模態處理器和對話範本。'
    ),
    runtime: localized(
      'Set image pixel limits and video frame sampling to fit the workload. Higher resolution and more frames consume more visual tokens and memory.',
      '根据负载设置图像像素上限和视频采样策略。分辨率越高、采样帧越多，占用的视觉 token 和显存越多。',
      '依工作負載設定影像像素上限和影片取樣策略。解析度越高、取樣影格越多，占用的視覺 token 和顯示記憶體越多。'
    ),
    evaluation: localized(
      'Compare extracted fields with annotated pages and timestamp predictions with labeled clips. Track accuracy and memory at each resolution or sampling setting.',
      '将提取字段与标注页面对照，将预测时间戳与标注片段对照。记录各分辨率或采样配置的准确率和显存占用。',
      '將擷取欄位與標註頁面對照，將預測時間戳記與標註片段對照。記錄各解析度或取樣設定的準確率和記憶體用量。'
    ),
    references: [
      {
        label: localized(
          'Qwen2.5-VL technical report',
          'Qwen2.5-VL 技术报告',
          'Qwen2.5-VL 技術報告'
        ),
        href: 'https://arxiv.org/abs/2502.13923',
      },
    ],
  },
  'BAAI/bge-m3': {
    overview: localized(
      'BGE-M3 turns multilingual text into retrieval representations. Its dense embeddings have 1,024 dimensions and the model accepts up to 8,192 input tokens.',
      'BGE-M3 将多语言文本编码为检索表示。稠密向量为 1,024 维，模型最多接受 8,192 个输入 token。',
      'BGE-M3 將多語文字編碼為檢索表示。密集向量為 1,024 維，模型最多接受 8,192 個輸入 token。'
    ),
    strengths: localized(
      'It supports dense similarity, sparse lexical matching, and ColBERT-style multi-vector retrieval. Hybrid search can retain matches for exact terms and retrieve semantically related passages.',
      '支持稠密向量相似度、稀疏词项匹配和 ColBERT 式多向量检索。混合检索可兼顾精确术语匹配与语义相关段落。',
      '支援密集向量相似度、稀疏詞項比對和 ColBERT 式多向量檢索。混合檢索可兼顧精確術語比對與語意相關段落。'
    ),
    limitations: localized(
      'Language coverage and retrieval quality vary across corpora. Sparse and multi-vector outputs require compatible indexing and scoring.',
      '不同语料上的语言覆盖和召回质量各有差异。稀疏输出和多向量输出需要兼容的索引与评分机制。',
      '不同語料的語言涵蓋和檢索品質各有差異。稀疏輸出和多向量輸出需要相容的索引與評分機制。'
    ),
    preparation: localized(
      'Choose the retrieval mode before building the index. Define document boundaries and keep the model revision and preprocessing consistent between indexing and querying.',
      '建索引前选择检索方式，并先划分文档边界。索引和查询采用一致的模型版本与预处理。',
      '建立索引前選擇檢索方式，並先劃分文件邊界。索引和查詢採用一致的模型版本與前置處理。'
    ),
    runtime: localized(
      'Use FlagEmbedding when you need to choose dense, sparse, or ColBERT outputs explicitly. Size batches for your passage lengths and request only the outputs your index consumes.',
      '需要分别选择稠密、稀疏和 ColBERT 输出时可用 FlagEmbedding。按段落长度设置批量大小，只生成索引所需的输出。',
      '需要分別選擇密集、稀疏與 ColBERT 輸出時可使用 FlagEmbedding。依段落長度設定批次大小，只產生索引所需的輸出。'
    ),
    evaluation: localized(
      'Use judged query–document pairs that cover representative languages. Compare top-k recall, ranking quality, and index size across your chosen retrieval modes.',
      '使用带相关性标注且覆盖代表性语言的查询与文档对，比较各检索模式的前 k 项召回率、排序质量和索引大小。',
      '使用有相關性標註且涵蓋代表性語言的查詢與文件配對，比較各檢索模式的前 k 項召回率、排序品質和索引大小。'
    ),
    references: [
      {
        label: localized(
          'BGE-M3 publisher documentation',
          'BGE-M3 发布方文档',
          'BGE-M3 發布方文件'
        ),
        href: 'https://bge-model.com/bge/bge_m3.html',
      },
      {
        label: localized(
          'M3-Embedding research paper',
          'M3-Embedding 研究论文',
          'M3-Embedding 研究論文'
        ),
        href: 'https://arxiv.org/abs/2402.03216',
      },
    ],
  },
  'meta-llama/Llama-3.3-70B-Instruct': {
    overview: localized(
      'Meta’s Llama 3.3 release is a 70B instruction-tuned text model with a 128K context. It returns text or code from text input.',
      'Meta 发布的 Llama 3.3 是一款 70B 指令微调文本模型，上下文为 128K。它接收文本并输出文本或代码。',
      'Meta 發布的 Llama 3.3 是一款 70B 指令微調文字模型，上下文為 128K。它接收文字並輸出文字或程式碼。'
    ),
    strengths: localized(
      'Use it for assistant conversations, multilingual drafting, and function selection from a defined tool list.',
      '适合助手对话、多语言写作，以及从已定义的工具列表中选择函数。',
      '適合助理對話、多語撰寫，以及從已定義的工具清單中選擇函式。'
    ),
    limitations: localized(
      'Meta lists English, German, French, Italian, Portuguese, Hindi, Spanish, and Thai as supported languages. Access to the published checkpoint on Hugging Face requires agreeing to Meta’s terms.',
      'Meta 公布的支持语言为英语、德语、法语、意大利语、葡萄牙语、印地语、西班牙语和泰语。访问 Hugging Face 上发布的权重需接受 Meta 条款。',
      'Meta 公布的支援語言為英語、德語、法語、義大利語、葡萄牙語、印地語、西班牙語和泰語。存取 Hugging Face 上發布的權重需接受 Meta 條款。'
    ),
    preparation: localized(
      'Use the Llama chat template and document the supported languages for your application. For tool calls, supply schemas and validate names and arguments before execution.',
      '使用 Llama 对话模板，明确应用支持的语言。接入工具时提供结构定义，执行前验证工具名称和参数。',
      '使用 Llama 對話範本，明確列出應用支援的語言。整合工具時提供結構定義，執行前驗證工具名稱和參數。'
    ),
    runtime: localized(
      'Meta’s chat instructions use Transformers 4.45.0 or newer. Allow memory for both the 70B weights and the KV cache at your intended sequence length.',
      'Meta 的对话指南使用 Transformers 4.45.0 或更高版本。按目标序列长度为 70B 权重及 KV 缓存预留内存。',
      'Meta 的對話指南使用 Transformers 4.45.0 或更新版本。依目標序列長度為 70B 權重及 KV 快取預留記憶體。'
    ),
    evaluation: localized(
      'Check the accuracy and tone of replies in each launch language. Measure function name selection and argument validity separately for tool use.',
      '分别核对上线语言的答复准确性与语气。涉及工具时，单独衡量函数名称选择和参数有效性。',
      '分別核對上線語言的回覆準確性與語氣。涉及工具時，分開量測函式名稱選擇和參數有效性。'
    ),
    references: [
      {
        label: localized(
          'Meta prompt format guide',
          'Meta 提示词格式指南',
          'Meta 提示詞格式指南'
        ),
        href: 'https://dev.meta.ai/llama/docs/model-cards-and-prompt-formats/llama3_3',
      },
    ],
  },
  'microsoft/Phi-4-mini-instruct': {
    overview: localized(
      'Phi-4 Mini Instruct is Microsoft’s 3.8B-parameter dense text checkpoint with a 128K context. Its chat and function-calling formats are documented separately.',
      'Phi-4 Mini Instruct 是微软发布的 3.8B 稠密文本模型，上下文为 128K。发布方分别说明了对话和函数调用格式。',
      'Phi-4 Mini Instruct 是微軟發布的 3.8B 稠密文字模型，上下文為 128K。發布方分別說明了對話和函式呼叫格式。'
    ),
    strengths: localized(
      'Use it for compact instruction-following workloads such as assigning intent labels, extracting a short set of fields, and returning tool arguments.',
      '适合规模较小的指令任务，如分配意图标签、提取少量字段和生成工具参数。',
      '適合規模較小的指令任務，例如分配意圖標籤、擷取少量欄位和產生工具參數。'
    ),
    limitations: localized(
      'The smaller checkpoint can miss rare facts and invent function names or URLs. Restrict calls to an approved list and handle unknown or ambiguous inputs explicitly.',
      '较小的模型可能遗漏低频事实，也可能编造函数名或网址。只允许调用已批准的函数，并为未知或模糊输入指定处理方式。',
      '較小的模型可能遺漏低頻事實，也可能編造函式名稱或網址。僅允許呼叫已核准的函式，並為未知或模糊輸入指定處理方式。'
    ),
    preparation: localized(
      'Apply the publisher’s chat template. For classification, give the allowed labels and a fallback label. For tools, provide a JSON schema and validate the returned arguments.',
      '使用发布方的对话模板。分类时给出允许的标签及兜底标签。调用工具时提供 JSON 结构定义并验证返回的参数。',
      '使用發布方的對話範本。分類時提供允許的標籤及備用標籤。呼叫工具時提供 JSON 結構定義並驗證回傳參數。'
    ),
    runtime: localized(
      'The publisher documents Transformers and vLLM workflows. Its Transformers guide specifies eager attention on V100 and earlier GPUs that do not support the default FlashAttention setup.',
      '发布方提供 Transformers 和 vLLM 的运行说明。其 Transformers 指南建议在无法使用默认 FlashAttention 的 V100 及更早 GPU 上采用 eager attention。',
      '發布方提供 Transformers 和 vLLM 的執行說明。其 Transformers 指南建議在無法使用預設 FlashAttention 的 V100 及更早期 GPU 上採用 eager attention。'
    ),
    evaluation: localized(
      'Check label accuracy and fallback rates on unclear and out-of-scope requests. For function calling, track argument validity and unsupported call attempts.',
      '在模糊请求和范围外请求上检查标签准确率与兜底触发率。评估函数调用时，记录参数有效率以及尝试调用未支持函数的比例。',
      '在模糊請求和範圍外請求上檢查標籤準確率與備用標籤觸發率。評估函式呼叫時，記錄參數有效率及嘗試呼叫未支援函式的比例。'
    ),
    references: [
      {
        label: localized(
          'Phi-4 Mini family technical report',
          'Phi-4 Mini 系列技术报告',
          'Phi-4 Mini 系列技術報告'
        ),
        href: 'https://arxiv.org/abs/2503.01743',
      },
    ],
  },
}
