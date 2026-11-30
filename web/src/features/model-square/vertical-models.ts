import type { ExampleModel } from './catalog'
import type { LocalizedText, ModelCardContent } from './model-card-types'
import type { PublishedModel } from './published-models'

type VerticalModel = Pick<ExampleModel, 'id' | 'name' | 'provider' | 'task'> & {
  domain: NonNullable<ExampleModel['domain']>
  description: LocalizedText
  use: LocalizedText
  review: LocalizedText
  scenario: LocalizedText
  prompt: LocalizedText
  result: LocalizedText
  specs: Omit<PublishedModel, 'guidanceKey'>
  card: ModelCardContent
}

function text(en: string, zhCN: string, zhTW: string): LocalizedText {
  return { en, zhCN, zhTW }
}

const medGemmaLicense = {
  license: 'Health AI Developer Foundations Terms',
  licenseHref:
    'https://developers.google.com/health-ai-developer-foundations/terms',
} as const

const medGemmaReport = {
  label: text(
    'MedGemma technical report',
    'MedGemma 技术报告',
    'MedGemma 技術報告'
  ),
  href: 'https://arxiv.org/abs/2507.05201',
}

const adaptLlmLicense = {
  license: 'Llama 2 Community License',
  licenseHref:
    'https://huggingface.co/meta-llama/Llama-2-7b-chat-hf/blob/main/LICENSE.txt',
} as const

const adaptLlmReport = {
  label: text(
    'AdaptLLM research paper',
    'AdaptLLM 研究论文',
    'AdaptLLM 研究論文'
  ),
  href: 'https://arxiv.org/abs/2309.09530',
}

const bioLordResponse =
  '{\n  "object": "embedding",\n  "embedding": [0.071, -0.021, 0.051],\n  "index": 0\n}'

const verticalModels: readonly VerticalModel[] = [
  {
    id: 'google/medgemma-4b-it',
    name: 'MedGemma 4B IT',
    provider: 'Google',
    task: 'vision',
    domain: 'medical',
    description: text(
      'A compact model for medical image and text research.',
      '面向医学图像与文本研究的轻量多模态模型。',
      '面向醫學影像與文字研究的輕量多模態模型。'
    ),
    use: text(
      'Medical imaging research and visual question answering',
      '医学影像研究与视觉问答',
      '醫學影像研究與視覺問答'
    ),
    review: text(
      'Use a reviewed research dataset and verify each output against its source.',
      '使用经审核的研究数据集，将每条输出与原始资料核对。',
      '使用經審核的研究資料集，將每筆輸出與原始資料核對。'
    ),
    scenario: text(
      'Extract metadata from an imaging study abstract',
      '提取影像研究摘要中的元数据',
      '擷取影像研究摘要中的中繼資料'
    ),
    prompt: text(
      'Extract the image modality and number of studies from this excerpt: Researchers reviewed 300 chest radiographs from two archives.',
      '从这段摘录中提取影像类型和数量：研究人员回顾了来自两个档案库的 300 张胸部 X 光片。',
      '從這段摘錄擷取影像類型與數量：研究人員回顧了來自兩個檔案庫的 300 張胸部 X 光片。'
    ),
    result: text(
      'Image modality: chest radiographs. Number reviewed: 300.',
      '影像类型：胸部 X 光片。回顾数量：300 张。',
      '影像類型：胸部 X 光片。回顧數量：300 張。'
    ),
    specs: {
      parameters: '4B',
      context: '128K',
      inputLimit: true,
      outputLimit: '8,192',
      ...medGemmaLicense,
    },
    card: {
      overview: text(
        'Google built MedGemma 4B IT on Gemma 3. It combines a decoder-only language model with a SigLIP image encoder adapted to medical images. It takes images and text and returns text.',
        'Google 基于 Gemma 3 构建了 MedGemma 4B IT。它将仅解码器语言模型与适配医学图像的 SigLIP 编码器结合，接受图文输入并输出文本。',
        'Google 基於 Gemma 3 建構了 MedGemma 4B IT。它將僅解碼器語言模型與適配醫學影像的 SigLIP 編碼器結合，接受圖文輸入並輸出文字。'
      ),
      strengths: text(
        'Evaluate image and text alignment on approved radiology, dermatology, pathology or ophthalmology research data. Short, focused questions make comparison with a fixed annotation set easier.',
        '可在获准使用的放射、皮肤、病理或眼科研究数据上评估图文匹配。将问题写得简短具体，便于用固定标注集对照。',
        '可在獲准使用的放射、皮膚、病理或眼科研究資料上評估圖文對應。將問題寫得簡短具體，便於用固定標註集對照。'
      ),
      limitations: text(
        'Image performance varies by modality, acquisition protocol and dataset. Treat generated text as a research artifact requiring expert review before any clinical application.',
        '影像表现受模态、采集协议和数据集影响。输出属于研究结果，涉及临床应用时需要专业审查和适当验证。',
        '影像表現受模態、擷取協定和資料集影響。輸出屬於研究結果，涉及臨床應用時需要專業審查和適當驗證。'
      ),
      preparation: text(
        'Use de-identified images cleared for the project and keep modality metadata in the research record. The publisher reports 896 × 896 preprocessing and 256 tokens per image.',
        '使用符合项目授权的去标识图像，在研究记录中保留模态信息。发布方采用 896 × 896 的预处理分辨率，每张图像编码为 256 个 token。',
        '使用符合專案授權的去識別影像，在研究記錄中保留模態資訊。發布方採用 896 × 896 的前處理解析度，每張影像編碼為 256 個 token。'
      ),
      runtime: text(
        'Accept the checkpoint terms and use its Transformers image-text-to-text pipeline or Gemma 3 processor. Include visual tokens in the input budget.',
        '接受权重条款后，可使用发布方的 Transformers 图文转文本管线或 Gemma 3 处理器。规划输入长度时应计入视觉 token。',
        '接受權重條款後，可使用發布方的 Transformers 圖文轉文字管線或 Gemma 3 處理器。規劃輸入長度時應計入視覺 token。'
      ),
      evaluation: text(
        'The report uses VQA-RAD and SLAKE for image question answering. Record scoring rules and performance by image type, and compare with human-reviewed annotations on your dataset.',
        '技术报告使用 VQA-RAD 和 SLAKE 评估影像问答。记录评分规则及各影像类型的表现，再用自己的专家标注集核验。',
        '技術報告使用 VQA-RAD 和 SLAKE 評估影像問答。記錄評分規則及各影像類型的表現，再用自己的專家標註集驗證。'
      ),
      references: [medGemmaReport],
    },
  },
  {
    id: 'FreedomIntelligence/HuatuoGPT-o1-7B',
    name: 'HuatuoGPT-o1-7B',
    provider: 'FreedomIntelligence',
    task: 'reasoning',
    domain: 'medical',
    description: text(
      'Chinese and English reasoning for verifiable medical research questions.',
      '面向可核验医学研究问题的中英双语推理模型。',
      '面向可驗證醫學研究問題的中英雙語推理模型。'
    ),
    use: text(
      'Medical education and research-question reasoning',
      '医学教育与研究题推理',
      '醫學教育與研究題推理'
    ),
    review: text(
      'Grade the final response against the supplied source or answer key.',
      '对照提供的材料或标准答案复核最终输出。',
      '對照提供的資料或標準答案複核最終輸出。'
    ),
    scenario: text(
      'Identify a study-design feature',
      '识别研究设计要素',
      '辨識研究設計要素'
    ),
    prompt: text(
      'In this study description, identify the method used to assign groups: participants were assigned by a computer-generated random sequence.',
      '根据描述识别分组方式：参与者按计算机生成的随机序列分组。',
      '根據描述辨識分組方式：參與者依電腦產生的隨機序列分組。'
    ),
    result: text(
      'Final response: Random allocation using a computer-generated sequence.',
      '最终回答：采用计算机生成随机序列进行随机分组。',
      '最終回答：採用電腦產生的隨機序列進行隨機分組。'
    ),
    specs: {
      parameters: '7.6B',
      context: '32,768',
      license: 'Apache 2.0',
      specHref:
        'https://huggingface.co/FreedomIntelligence/HuatuoGPT-o1-7B/blob/main/config.json',
    },
    card: {
      overview: text(
        'This HuatuoGPT-o1 checkpoint uses the Qwen2.5-7B backbone and supports Chinese and English. The project trains with verifiable medical questions and separates its final response from its reasoning section.',
        '该 HuatuoGPT-o1 权重采用 Qwen2.5-7B 架构，支持中文和英文。发布方使用可核验的医学问题训练，输出分为推理与最终回答。',
        '此 HuatuoGPT-o1 權重採用 Qwen2.5-7B 架構，支援中文和英文。發布方使用可驗證的醫學問題訓練，輸出分為推理與最終回答。'
      ),
      strengths: text(
        'Use it to evaluate bilingual medical education questions, study-method terminology or reasoning over a closed set of supplied references.',
        '可用于评估双语医学教育题、研究方法术语，以及基于限定资料范围的推理任务。',
        '可用於評估雙語醫學教育題、研究方法術語，以及基於限定資料範圍的推理任務。'
      ),
      limitations: text(
        'Detailed explanations can contain errors or unsupported conclusions. Patient care requires qualified human judgment and application-specific validation.',
        '详细解释可能包含错误或缺乏证据的结论。患者护理场景需要具备资质的人员判断和针对具体应用的验证。',
        '詳細解釋可能包含錯誤或缺乏證據的結論。病患照護情境需要具備資格的人員判斷與針對實際應用的驗證。'
      ),
      preparation: text(
        'Provide the question and allowed references in the checkpoint’s chat template. Budget enough output tokens to reach the final-response section.',
        '按权重的聊天模板提交问题与允许引用的资料。为最终回答留出充足的生成额度。',
        '依權重的聊天範本提交問題與允許引用的資料，並為最終回答保留足夠的生成額度。'
      ),
      runtime: text(
        'The publisher documents Transformers, vLLM and SGLang. Pin the checkpoint revision and check the input limit configured by the serving instance.',
        '发布方提供 Transformers、vLLM 和 SGLang 路径。固定权重版本，并核对服务实例配置的输入上限。',
        '發布方提供 Transformers、vLLM 和 SGLang 路徑。固定權重版本，並核對服務執行個體設定的輸入上限。'
      ),
      evaluation: text(
        'Evaluate Chinese and English separately using source-bound questions with a scoring key. Record final-answer accuracy and responses truncated before the answer.',
        '中英文分别用有依据和评分标准的问题评估，记录最终答案正确率与尚未输出答案就被截断的比例。',
        '中英文分別使用有依據和評分標準的問題評估，記錄最終答案正確率與尚未輸出答案就遭截斷的比例。'
      ),
      references: [
        {
          label: text(
            'HuatuoGPT-o1 research paper',
            '华佗 GPT-o1 研究论文',
            '華佗 GPT-o1 研究論文'
          ),
          href: 'https://arxiv.org/abs/2412.18925',
        },
      ],
    },
  },
  {
    id: 'FremyCompany/BioLORD-2023',
    name: 'BioLORD-2023',
    provider: 'FremyCompany',
    task: 'embedding',
    domain: 'medical',
    description: text(
      'A biomedical text encoder for matching related concepts and passages.',
      '用于概念匹配和段落检索的生物医学文本编码器。',
      '用於概念配對與段落檢索的生物醫學文字編碼器。'
    ),
    use: text(
      'Biomedical terminology alignment and literature retrieval',
      '生物医学术语对齐与文献检索',
      '生物醫學術語對齊與文獻檢索'
    ),
    review: text(
      'Check terminology license requirements and evaluate retrieval against reviewed relevance labels.',
      '核对术语许可要求，并以经过审核的相关性标注评估检索。',
      '核對術語授權要求，並以經過審核的相關性標註評估檢索。'
    ),
    scenario: text(
      'Encode a biomedical literature search query',
      '为生物医学文献查询编码',
      '為生物醫學文獻查詢編碼'
    ),
    prompt: text(
      'Quality control in biomedical image annotation',
      '生物医学图像标注的质量控制',
      '生物醫學影像標註的品質管制'
    ),
    result: text(bioLordResponse, bioLordResponse, bioLordResponse),
    specs: {
      parameters: '0.1B',
      context: '128',
      inputLimit: true,
      dimensions: '768',
      license: 'UMLS and SNOMED CT terms',
      licenseHref: 'https://huggingface.co/FremyCompany/BioLORD-2023#license',
      specHref:
        'https://huggingface.co/FremyCompany/BioLORD-2023/blob/main/sentence_bert_config.json',
    },
    card: {
      overview: text(
        'BioLORD-2023 fine-tunes all-mpnet-base-v2 with biomedical terminology and definitions, mapping sentences and phrases into one 768-dimensional vector space.',
        'BioLORD-2023 在 all-mpnet-base-v2 上使用生物医学术语和释义微调，将句子与短语映射到同一个 768 维向量空间。',
        'BioLORD-2023 在 all-mpnet-base-v2 上使用生物醫學術語與釋義微調，將句子與短語映射到同一個 768 維向量空間。'
      ),
      strengths: text(
        'Use it to rank related abstracts, compare terminology or cluster biomedical passages. Short concept labels and explanatory sentences can share an index.',
        '可用于排序相关摘要、对照术语及聚类生物医学段落。术语短标签与解释性语句可以共用一个索引。',
        '可用於排序相關摘要、對照術語及分群生物醫學段落。術語短標籤與解釋性語句可以共用同一索引。'
      ),
      limitations: text(
        'This checkpoint is intended for English and its Sentence Transformers configuration truncates at 128 tokens. Similarity expresses retrieval relevance and requires separate review for terminological equivalence.',
        '该权重面向英文，Sentence Transformers 配置的截断上限为 128 token。向量相似度表示检索相关性，术语是否等价仍需另行核对。',
        '此權重面向英文，Sentence Transformers 設定的截斷上限為 128 token。向量相似度表示檢索相關性，術語是否等價仍需另行核對。'
      ),
      preparation: text(
        'Split longer documents into cohesive passages. Keep the same checkpoint, pooling and normalization when indexing and querying.',
        '把长文档拆为语义完整的短段。建立索引和发送查询时，使用相同权重、池化及归一化方式。',
        '將長文件拆為語意完整的短段。建立索引和傳送查詢時，使用相同權重、池化與正規化方式。'
      ),
      runtime: text(
        'Load with Sentence Transformers. For a direct Transformers integration, the publisher specifies mean pooling with the attention mask and L2 normalization.',
        '可通过 Sentence Transformers 加载。直接接入 Transformers 时，发布方示范了结合注意力掩码的均值池化与 L2 归一化。',
        '可透過 Sentence Transformers 載入。直接介接 Transformers 時，發布方示範了結合注意力遮罩的平均池化與 L2 正規化。'
      ),
      evaluation: text(
        'Use labeled synonym pairs and retrieval queries. Measure recall at K and review false matches between related but distinct terms.',
        '用已标注的同义术语对和查询评估。记录 Recall@K，并检查语义接近但含义不同的词被误配的情况。',
        '使用已標註的同義術語對和查詢評估。記錄 Recall@K，並檢查語意接近但含義不同的詞遭誤配的情況。'
      ),
      references: [
        {
          label: text(
            'BioLORD-2023 research paper',
            'BioLORD-2023 研究论文',
            'BioLORD-2023 研究論文'
          ),
          href: 'https://doi.org/10.1093/jamia/ocae029',
        },
      ],
    },
  },
  {
    id: 'google/medgemma-27b-text-it',
    name: 'MedGemma 27B Text IT',
    provider: 'Google',
    task: 'text',
    domain: 'medical',
    description: text(
      'A text-only medical model for literature analysis and knowledge evaluation.',
      '用于文献分析和知识评估的纯文本医学模型。',
      '用於文獻分析與知識評估的純文字醫學模型。'
    ),
    use: text(
      'Medical literature summarization and text analysis',
      '医学文献摘要与文本分析',
      '醫學文獻摘要與文字分析'
    ),
    review: text(
      'Keep studied populations, comparator groups and endpoints tied to the citation.',
      '保留研究人群、对照组和终点与来源之间的对应关系。',
      '保留研究族群、對照組和終點與來源之間的對應關係。'
    ),
    scenario: text(
      'Outline the methods of a research study',
      '整理研究方法',
      '整理研究方法'
    ),
    prompt: text(
      'Summarize the methods in one sentence: An independent reviewer checked the completeness of consent forms in 200 archived studies.',
      '用一句话概括研究方法：一名独立审查员核查了 200 项存档研究的知情同意书是否完整。',
      '用一句話概括研究方法：一名獨立審查員核查了 200 項存檔研究的知情同意書是否完整。'
    ),
    result: text(
      'An independent reviewer assessed consent-form completeness in 200 archived studies.',
      '一名独立审查员评估了 200 项存档研究的知情同意书完整性。',
      '一名獨立審查員評估了 200 項存檔研究的知情同意書完整性。'
    ),
    specs: {
      parameters: '27B',
      context: '128K',
      inputLimit: true,
      outputLimit: '8,192',
      ...medGemmaLicense,
    },
    card: {
      overview: text(
        'This Gemma 3-based MedGemma variant uses 27B parameters for medical text and reasoning research. The checkpoint accepts text and generates text.',
        '该 MedGemma 版本基于 Gemma 3，使用 27B 参数开展医学文本和推理研究。该权重的输入和输出均为文本。',
        '此 MedGemma 版本基於 Gemma 3，使用 27B 參數進行醫學文字與推理研究。此權重的輸入和輸出均為文字。'
      ),
      strengths: text(
        'It can summarize research abstracts and structure excerpts for expert review. The long input budget allows comparison of multiple provided sections in one request.',
        '可归纳研究摘要、整理摘录供专家核对。较长的输入额度便于在单次请求中对照多个已提供的章节。',
        '可歸納研究摘要、整理摘錄供專家核對。較長的輸入額度便於在單次請求中對照多個已提供的章節。'
      ),
      limitations: text(
        'Published evaluations focus mainly on English, and the text checkpoint has no image input. Clinical application requires validation of the complete workflow.',
        '发布方的评估以英文为主，该文本权重仅接收文本。用于临床应用时，需要验证完整工作流程。',
        '發布方的評估以英文為主，此文字權重僅接收文字。用於臨床應用時，需要驗證完整工作流程。'
      ),
      preparation: text(
        'Supply approved source material with stable section or citation labels, and ask the model to preserve the source labels in the result.',
        '为已获授权的材料添加稳定的章节编号或引文标签，并要求输出保留这些来源标签。',
        '為已獲授權的資料新增穩定的章節編號或引文標籤，並要求輸出保留這些來源標籤。'
      ),
      runtime: text(
        'Accept the publisher’s checkpoint terms and use the documented Transformers text-generation or AutoModelForCausalLM integration. Unquantized 27B serving requires considerably more memory than 4B.',
        '接受发布方的权重条款后，可按文档接入 Transformers 文本生成管线或 AutoModelForCausalLM。未量化的 27B 部署需要比 4B 更大的显存。',
        '接受發布方的權重條款後，可依文件介接 Transformers 文字生成管線或 AutoModelForCausalLM。未量化的 27B 部署需要比 4B 更大的顯示記憶體。'
      ),
      evaluation: text(
        'The report lists MedQA, MedMCQA and PubMedQA. When comparing results, record the number of attempts and scoring method alongside evidence fidelity and missing information.',
        '技术报告列出 MedQA、MedMCQA 和 PubMedQA。比较成绩时，记录尝试次数及评分方式，并核对是否忠实于证据、是否遗漏信息。',
        '技術報告列出 MedQA、MedMCQA 和 PubMedQA。比較成績時，記錄嘗試次數及評分方式，並核對是否忠實於證據、是否遺漏資訊。'
      ),
      references: [medGemmaReport],
    },
  },
  {
    id: 'aaditya/Llama3-OpenBioLLM-8B',
    name: 'Llama 3 OpenBioLLM 8B',
    provider: 'Saama AI Labs',
    task: 'text',
    domain: 'medical',
    description: text(
      'An English biomedical text model for concise, source-bound reading tasks.',
      '面向有明确来源的简短阅读任务的英文生物医学文本模型。',
      '面向有明確來源的簡短閱讀任務的英文生物醫學文字模型。'
    ),
    use: text(
      'Biomedical literature reading and terminology extraction',
      '生物医学文献阅读与术语提取',
      '生物醫學文獻閱讀與術語擷取'
    ),
    review: text(
      'Check extracted terms against the original wording before reusing them.',
      '复用术语前，对照原文核实用词。',
      '重複使用術語前，對照原文核實用詞。'
    ),
    scenario: text(
      'Extract index terms from a literature excerpt',
      '从文献摘录提取索引词',
      '從文獻摘錄擷取索引詞'
    ),
    prompt: text(
      'Return the two technical terms in the title: Inter-rater agreement and annotation consistency in imaging datasets.',
      '返回标题中的两个技术术语：影像数据集中的评估者间一致性与标注一致性。',
      '回傳標題中的兩個技術術語：影像資料集中的評估者間一致性與標註一致性。'
    ),
    result: text(
      'Inter-rater agreement; annotation consistency.',
      '评估者间一致性；标注一致性。',
      '評估者間一致性；標註一致性。'
    ),
    specs: {
      parameters: '8B',
      context: '8,192',
      license: 'Llama 3 Community License',
      licenseHref: 'https://github.com/meta-llama/llama3/blob/main/LICENSE',
      specHref:
        'https://huggingface.co/aaditya/Llama3-OpenBioLLM-8B/blob/main/config.json',
    },
    card: {
      overview: text(
        'OpenBioLLM 8B adapts Meta Llama 3 8B to biomedical language tasks through instruction fine-tuning and preference optimization. The released configuration uses an 8,192-position context.',
        'OpenBioLLM 8B 在 Meta Llama 3 8B 上通过指令微调与偏好优化适配生物医学语言任务。发布配置的上下文位置上限为 8,192。',
        'OpenBioLLM 8B 在 Meta Llama 3 8B 上透過指令微調與偏好最佳化適配生物醫學語言任務。發布設定的上下文位置上限為 8,192。'
      ),
      strengths: text(
        'Use the checkpoint to extract index terms, structure study metadata or answer narrow reading questions grounded in a supplied English passage.',
        '可用来提取索引词、整理研究元数据，或根据提供的英文段落回答范围明确的阅读问题。',
        '可用來擷取索引詞、整理研究中繼資料，或根據提供的英文段落回答範圍明確的閱讀問題。'
      ),
      limitations: text(
        'Filter unsupported terminology claims and review summaries for missing context. Benchmark scores measure the reported tasks under their own evaluation settings.',
        '需审查没有依据的术语结论，并核对摘要是否缺少上下文。基准分数对应发布方的特定任务与评估设置。',
        '需審查沒有依據的術語結論，並核對摘要是否缺少上下文。基準分數對應發布方的特定任務與評估設定。'
      ),
      preparation: text(
        'Provide the exact English passage and a short list of fields to extract. Keep excerpts within the configured context after adding the prompt and output budget.',
        '提供准确的英文段落和简短字段清单。将提示词与生成额度计入后，控制摘录长度以符合已配置的上下文。',
        '提供準確的英文段落和簡短欄位清單。將提示詞與生成額度計入後，控制摘錄長度以符合已設定的上下文。'
      ),
      runtime: text(
        'Load the published tokenizer with Transformers and pin model and tokenizer revisions together. Check that serving uses the expected Llama 3 message format.',
        '用 Transformers 加载发布方分词器，并一起固定模型和分词器版本。核对服务端使用的 Llama 3 消息格式。',
        '用 Transformers 載入發布方斷詞器，並一併固定模型和斷詞器版本。核對服務端使用的 Llama 3 訊息格式。'
      ),
      evaluation: text(
        'Record extractive accuracy per field and compare cited passages against the source. Use verified synonym lists to separate wording differences from factual inconsistencies.',
        '按字段统计抽取准确率，并对照原文核对引用。用经过核查的同义词表区分措辞差异与事实不一致。',
        '按欄位統計擷取準確率，並對照原文核對引文。用經過核查的同義詞表區分措辭差異與事實不一致。'
      ),
      references: [
        {
          label: text(
            'Published checkpoint configuration',
            '发布版模型配置',
            '發布版模型設定'
          ),
          href: 'https://huggingface.co/aaditya/Llama3-OpenBioLLM-8B/blob/main/config.json',
        },
      ],
    },
  },
  {
    id: 'AdaptLLM/finance-chat',
    name: 'AdaptLLM Finance Chat',
    provider: 'AdaptLLM',
    task: 'text',
    domain: 'finance',
    description: text(
      'A financial-document chat checkpoint for extracting and comparing disclosed information.',
      '用于提取和对比披露信息的金融文档对话模型。',
      '用於擷取與比較揭露資訊的金融文件對話模型。'
    ),
    use: text(
      'Financial disclosures and reporting excerpts',
      '金融披露与财报摘录',
      '金融揭露與財報摘錄'
    ),
    review: text(
      'Verify the reporting period, currency and units against the filing.',
      '对照原始披露核查报告期、币种和计量单位。',
      '對照原始揭露核查報告期間、幣別和計量單位。'
    ),
    scenario: text(
      'Extract figure and reporting period',
      '提取金额与报告期',
      '擷取金額與報告期間'
    ),
    prompt: text(
      'Extract the period, amount and currency: The company reported operating expenses of USD 12 million for Q2 2025.',
      '提取报告期、金额和币种：该公司披露 2025 年第二季度运营费用为 1,200 万美元。',
      '擷取報告期間、金額和幣別：該公司揭露 2025 年第二季營運費用為 1,200 萬美元。'
    ),
    result: text(
      'Period: Q2 2025. Amount: 12 million. Currency: USD.',
      '报告期：2025 年第二季度。金额：1,200 万。币种：美元。',
      '報告期間：2025 年第二季。金額：1,200 萬。幣別：美元。'
    ),
    specs: {
      parameters: '7B',
      context: '4,096',
      specHref:
        'https://huggingface.co/AdaptLLM/finance-chat/blob/main/config.json',
      ...adaptLlmLicense,
    },
    card: {
      overview: text(
        'AdaptLLM Finance Chat is a Llama 2 Chat 7B checkpoint adapted with financial-domain reading-comprehension tasks. The publisher provides a worked example on a securities filing.',
        'AdaptLLM Finance Chat 在 Llama 2 Chat 7B 上使用金融领域阅读理解任务进行适配。发布方提供了证券披露文档的使用示例。',
        'AdaptLLM Finance Chat 在 Llama 2 Chat 7B 上使用金融領域閱讀理解任務進行適配。發布方提供了證券揭露文件的使用範例。'
      ),
      strengths: text(
        'Use it to structure figures from provided disclosures and identify which passage supports each field.',
        '可用于整理所提供披露中的数值，并定位每个字段对应的文本依据。',
        '可用於整理所提供揭露中的數值，並定位各欄位對應的文字依據。'
      ),
      limitations: text(
        'Use dated source documents for time-sensitive questions. Currency conversions, totals and comparisons need separate calculation or verification.',
        '涉及时效性的问题应引用注明日期的源文件。币种换算、总额和对比需要另行计算或校验。',
        '涉及时效性的問題應引用註明日期的原始文件。幣別換算、總額與比較需要另行運算或驗證。'
      ),
      preparation: text(
        'Put the reporting period, currency units and surrounding table headers in the excerpt. Request an explicitly bounded set of fields.',
        '将报告期、币种和单位，以及相关表头一并放入摘录。明确要求抽取的字段范围。',
        '將報告期間、幣別和單位，以及相關表頭一併放入摘錄。明確要求擷取的欄位範圍。'
      ),
      runtime: text(
        'Follow the publisher’s Llama 2 Chat instruction template. The checkpoint configuration declares 4,096 positions, including input and generated text.',
        '使用发布方提供的 Llama 2 Chat 指令模板。权重配置标注 4,096 个位置，包含输入与生成文本。',
        '使用發布方提供的 Llama 2 Chat 指令範本。權重設定標註 4,096 個位置，包含輸入與生成文字。'
      ),
      evaluation: text(
        'Build a reviewed disclosure set. Score extracted period, units and amount separately, and check for numeric sign errors and missed footnotes.',
        '准备经过审核的披露样本，分别评价报告期、单位和金额的提取情况，并核查正负号错误及脚注遗漏。',
        '準備經過審核的揭露樣本，分別評估報告期間、單位和金額的擷取情況，並核查正負號錯誤及註腳遺漏。'
      ),
      references: [adaptLlmReport],
    },
  },
  {
    id: 'AdaptLLM/law-chat',
    name: 'AdaptLLM Law Chat',
    provider: 'AdaptLLM',
    task: 'text',
    domain: 'legal',
    description: text(
      'A legal-domain chat checkpoint for reading clauses and supplied references.',
      '用于阅读条款与提供材料的法律领域对话模型。',
      '用於閱讀條款與所提供資料的法律領域對話模型。'
    ),
    use: text(
      'Clause extraction and source-bound legal document review',
      '条款提取与有来源的法律文档整理',
      '條款擷取與有來源的法律文件整理'
    ),
    review: text(
      'Keep section references, exceptions and jurisdiction with the result.',
      '在整理结果中保留条款出处、例外和司法管辖区。',
      '在整理結果中保留條款出處、例外和司法管轄區。'
    ),
    scenario: text(
      'Extract a notice requirement from a clause',
      '提取条款中的通知要求',
      '擷取條款中的通知要求'
    ),
    prompt: text(
      'From clause 4, extract the notice period and method: Either party may end the agreement with 30 days’ written notice.',
      '从第 4 条提取通知期限和方式：任一方可提前 30 天书面通知终止协议。',
      '從第 4 條擷取通知期限和方式：任一方可提前 30 天書面通知終止協議。'
    ),
    result: text(
      'Clause 4. Notice period: 30 days. Method: written notice.',
      '第 4 条。通知期限：30 天。方式：书面通知。',
      '第 4 條。通知期限：30 天。方式：書面通知。'
    ),
    specs: {
      parameters: '7B',
      context: '4,096',
      specHref:
        'https://huggingface.co/AdaptLLM/law-chat/blob/main/config.json',
      ...adaptLlmLicense,
    },
    card: {
      overview: text(
        'AdaptLLM Law Chat adapts Llama 2 Chat 7B using legal-domain reading-comprehension data. The public checkpoint is intended for English text generation.',
        'AdaptLLM Law Chat 使用法律领域阅读理解数据适配 Llama 2 Chat 7B，公开权重面向英文文本生成。',
        'AdaptLLM Law Chat 使用法律領域閱讀理解資料適配 Llama 2 Chat 7B，公開權重面向英文文字生成。'
      ),
      strengths: text(
        'Use it to pull notice periods, named parties, definitions or clause references from an identified passage for human review.',
        '可从有明确出处的段落中提取通知期限、当事方、定义或条款引用，供人工复核。',
        '可從有明確出處的段落中擷取通知期限、當事方、定義或條款引用，供人工複核。'
      ),
      limitations: text(
        'Jurisdiction, effective dates and adjacent exceptions can change an interpretation. Keep users on an expert review path for decisions based on the document.',
        '司法管辖区、生效日期和相邻的例外条款均可能影响解读。基于文档作决定时，应交由专业人员复核。',
        '司法管轄區、生效日期和相鄰的例外條款均可能影響解讀。基於文件作決策時，應交由專業人員複核。'
      ),
      preparation: text(
        'Provide the clause with its section heading, defined terms and relevant exceptions. Ask for citations to the supplied section identifiers.',
        '随条款提供章节标题、术语定义和相关例外，并要求标注已提供的章节编号。',
        '隨條款提供章節標題、術語定義和相關例外，並要求標註已提供的章節編號。'
      ),
      runtime: text(
        'Use the publisher’s Llama 2 Chat formatting. The 4,096-position checkpoint requires splitting long documents before generation.',
        '使用发布方的 Llama 2 Chat 格式。权重配置为 4,096 个位置，长文档应先拆分再生成。',
        '使用發布方的 Llama 2 Chat 格式。權重設定為 4,096 個位置，長文件應先分段再生成。'
      ),
      evaluation: text(
        'Measure exact clause citations and coverage of exceptions on reviewed contracts. Separate extraction accuracy from interpretive judgment.',
        '用经审核的合同评估条款引用的准确性以及例外条件的覆盖率。分别评估条文抽取与解释性判断。',
        '用經審核的契約評估條款引文的準確性以及例外條件的涵蓋率。分別評估條文擷取與解釋性判斷。'
      ),
      references: [adaptLlmReport],
    },
  },
]

export const VERTICAL_MODELS: readonly ExampleModel[] = verticalModels.map(
  (model) => ({
    id: model.id,
    name: model.name,
    provider: model.provider,
    task: model.task,
    domain: model.domain,
    descriptionKey: model.description.en,
    useKey: model.use.en,
    reviewKey: model.review.en,
    scenarioKey: model.scenario.en,
    promptKey: model.prompt.en,
    resultKey: model.result.en,
  })
)

export const VERTICAL_MODEL_SPECS: Record<string, PublishedModel> =
  Object.fromEntries(
    verticalModels.map((model) => [
      model.id,
      { ...model.specs, guidanceKey: model.card.preparation.en },
    ])
  )

export const VERTICAL_MODEL_CARDS: Record<string, ModelCardContent> =
  Object.fromEntries(verticalModels.map((model) => [model.id, model.card]))

export function verticalModelMessages(language: keyof LocalizedText) {
  return Object.fromEntries(
    verticalModels.flatMap((model) =>
      [
        model.description,
        model.use,
        model.review,
        model.scenario,
        model.prompt,
        model.result,
        model.card.preparation,
      ].map((copy) => [copy.en, copy[language]])
    )
  )
}
