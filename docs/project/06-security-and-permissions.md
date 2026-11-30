# 06 安全认证与权限规范

## 支付宝和微信支付联调

在隔离测试部署设置 `PAYMENT_CREDENTIAL_ENCRYPTION_KEY_FILE`，文件内容为 32 个随机字节的标准 Base64 编码。也可使用 `PAYMENT_CREDENTIAL_ENCRYPTION_KEY` 注入同一格式的值。各应用实例使用同一主密钥，密钥与数据库分开存放和备份。部署加载对应密钥后，存量 Epay 明文凭据会自动转换为密文。历史数据库备份或日志可能留有旧值，迁移完成后可在收单方轮换旧密钥。

设置 `PAYMENT_DIRECT_TEST_USER_ID` 可把新下单及报价限制到一个测试账号。测试部署另设 `ALIPAY_PAY_SANDBOX_ALLOWED=true` 后，在「系统设置 → 计费 → 支付网关 → 支付宝」填写官方沙盒 App ID、收款方 PID、应用私钥和支付宝验签公钥。沙盒只变更测试订单状态，钱包余额保持原值。微信 Native 使用已开通对应权限的商户号和绑定的 AppID，另外填写商户 API 私钥、证书序列号、APIv3 密钥及微信支付验签公钥和公钥 ID。

本机没有公网回调时，支付宝沙箱可另设 `ALIPAY_PAY_SANDBOX_QUERY_ONLY=true`、`HTTP_LISTEN_HOST=127.0.0.1` 并指定 `PAYMENT_DIRECT_TEST_USER_ID`。付款后返回原本的 AIVale 浏览器标签，由服务端向支付宝查单并验签确认。该模式关闭支付宝正式环境新下单。

本机测试正式收款时，在监听环回 IP 的隔离实例设置 `ALIPAY_PAY_LOCAL_VERIFICATION=true` 和 `PAYMENT_DIRECT_TEST_USER_ID`，关闭 `ALIPAY_PAY_SANDBOX_QUERY_ONLY`。在同一个实例保存正式应用凭据、关闭沙盒模式并启用支付宝。订单使用正式网关，实际付款适用支付宝接口及商户额度。付款后在原钱包页检查状态，服务端通过支付宝主动查单验签。该订单仅记录收款结果，不增加钱包余额。服务器使用正常正式模式时，关闭本机联调模式并配置公网 HTTPS 回调。

正式支付宝可设置 `ALIPAY_PAY_MANUAL_SETTLEMENT=true` 使用人工对账。关闭沙盒和本机收款验证后，订单通过正式收银台付款。AIVale 创建订单时即写入计费历史，用户可从付款窗口查看对应订单。超管可以在「钱包 → 计费历史」查询已验签的支付宝交易状态。查询只展示付款状态。超管核对商户账单并提交支付宝交易号后，系统再次验签查单，核对原订单和实付金额并一次性入账。停用人工模式后，仍可使用对应的正式商户凭据处理已经创建的人工订单。

直连接口沿用「常规」中的充值价格、最低充值额和折扣。异步通知路径是 `/api/user/alipay/notify` 和 `/api/user/wechat/notify`，以服务端配置的公网 HTTPS 回调站点为前缀。管理员可停用新下单并保留凭据处理已有订单。更换公司商户前，先对账并处理待支付订单，再更换应用和商户身份，最后确认新订单结算至公司账户。

## 2026-11-17 平台权限与组织管理边界

role=100 独享平台配置、渠道、模型、审计全局视图和跨组织管理。role=10 仅为组织管理员，通过账户祖先关系管理后代；旧 Casbin 授权和旧 PAT 不能恢复其全平台权限。模型令牌仍不提供管理权限。账户列表、搜索、详情及所有管理写入都检查归属，写事务和幂等重放重新读取当前角色、状态及组织关系。

组织管理员不能设置下级的计价分组、平台权限矩阵或任意上级，不能管理自身、祖先或其他组织。创建下级管理员、改密、角色/状态变更、删除、移组继续使用现有二次验证；会话与授权版本撤销逻辑保留。资金分配/回收要求真实数据库余额、持久幂等身份及原子收据，非 root 只允许在本人钱包与当前后代钱包之间等额划转。回收可以针对已停用但未删除的下级，不能超过其当前可用余额，操作者仍必须启用。下级的流水和消费日志不包含上级私人余额；平台全局流水只向 root 开放。

历史权益核算接口仅允许 root，模型事务再次验证操作者；订阅、订单及团队余额的收款账户由历史收据固定，不接受客户端另指定收款人。唯一需要显式指定原付款人的情况是缺少冻结付款团队的旧任务，必须待任务终态后由 root 核实，金额不超过原预扣且同事务锁定任务，不能从当前 Token 归属猜测。审核未知权益时不把支付金额或可变套餐配置当作已购买额度。按 [OWASP ASVS 5.0.0](https://owasp.org/www-project-application-security-verification-standard/)、[Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)、[Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) 和 [Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) 复核最小权限、逐请求对象授权和既有二次验证边界；本次不是全站 ASVS 认证。

## 资源公开范围与使用授权

资源创建、修改和删除仅接受现有有效管理会话；管理员身份不自动取得其他人的个人资源编辑权。客户端不能指定官方来源、作者、所有者、版本或内部Tool快照。更新/删除须提交expected_revision；服务端同时检查当前会话、归属和资源状态。默认私有，公开操作在界面明确展示完整正文向所有人开放的范围。

公共端点永不返回私有条目；可用目录只包含官方、公开以及本人有权使用的私有条目，团队工作区排除个人私有资源。Agent/工作流不得通过发布快照绕过即时授权，模型代理与工具节点执行前重新检查。公开后已被合法读取或复制的内容无法追回，历史记录也不会因资源撤回而被改写。

上传内容作为惰性数据处理：Skill是有界指令；Tool只能组合白名单内置文本操作；MCP只接受无凭据HTTPS连接模板，不允许命令、环境变量、认证字段或任意执行代码。MCP连接凭据沿用工作区凭据管理。输入严格解析，拒绝未知字段、非法UTF-8、NUL及越界正文；前端以文本呈现，避免将用户正文作为HTML执行。

## 2026-11-16 数据集访问与上传

数据集管理仅接受既有真实管理会话，模型令牌不得读取资产正文。每次列表/详情/版本/下载检查workspace:read，写事务重查agent:write及用户、成员、团队和工作区状态；跨工作区版本ID不可复用。控制器限制请求长度、字段/文件数量、JSON与multipart格式，解析器拒绝非法UTF-8、原始NUL、路径文件名、不支持格式、坏CSV/重复JSON键和超限记录。原文仅在主库内有界保存，无任意本机文件读取、服务器URL抓取或压缩包解压。

所有资产JSON及下载使用no-store；下载为attachment并设置nosniff。前端使用React转义，预览不是可执行HTML，导出保留原始文件字节。创建/上传幂等键按用户和工作区隔离，读取或重试不放松当前授权；权限刷新失败隐藏旧正文并保留本会话输入以供恢复，退出/换用户取消请求。复用既有会话安全，不更改登录/令牌协议，不声明全站ASVS认证。

## 2026-11-16 工作流人工审核节点

新增 POST /api/agent-platform/workspaces/{workspace_id}/workflow-runs/{workflow_run_id}/review。当前管理会话、工作区写权限、发起人归属及原始执行会话均由后端验证。决定绑定运行/节点与待审核原文的 SHA-256；同决定返回原回执，冲突决定拒绝，取消或过期不可恢复。短事务锁定现有事实并保存决定，不在事务内调模型。原文从冻结图和已完成上游结果重建，state_json 仅增加摘要、决定和时间，无SQL表结构变更。此审核不授权MCP调用。

交互参考[Dify Human Input](https://dify.ai/blog/the-human-input-node-bringing-human-judgment-into-automated-workflows)的暂停、查看和选择流程；本轮是发起人审核的有界实现，不包含邮件审批、转交或编辑后续写。安全设计按[OWASP ASVS 5.0.0](https://asvs.owasp.org/)、[Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)、[Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)和[Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)复核逐请求授权、对象归属、会话撤销与重放边界；不宣称完整ASVS认证。

## 2026-11-16 独立智能体指令 Skills（首批内置技能历史记录）

本节保留首次交付时的范围与记录。当前资源来源与使用授权以本文开头的资源章节为准；指令 Skill 选择现已包含官方资源与当前有权使用的个人上传资源。

智能体编辑器新增可搜索的指令技能选择器：每个智能体最多选择4个内置技能，可预览完整内容、查看已选版本、移除或显式采用资源库新版本。技能名称与简介用于选择，完整指令仅在编辑权限页面按需展开；支持中文/英文、窄屏和明暗主题。选中技能参与未保存状态、保存回执核验和版本差异对比，失去权限或保存中不能编辑。新建和已有智能体均使用同一编辑器。

AgentConfig新增可选instruction_skills。ID选择由服务器按内置目录展开为id/version/name/instruction快照，保存与发布校验完整快照和当前目录完全一致；拒绝重复ID、未知技能、部分字段、伪造内容和超限。最多4个技能，基础指令与技能合计32KiB UTF-8，完整配置仍受60KiB限制。保留skill_bindings/tool_bindings的既有空数组限制；指令技能不赋予工具、MCP或联网权限，不增加模型调用次数。

调试、发布版本与工作流执行均在原有单次模型请求中使用技能；发布版本冻结内容，读取历史配置与运行不依赖当前技能目录。修改新草稿不会改变旧版本。工作流继承智能体技能，节点再次选择同一ID时保留继承版本并去重，其他节点技能仍按既有规则追加。恢复旧版本后如技能目录已经变化，编辑器要求查看新内容后再保存或发布，不隐式替换历史行为。

验收：157项前端测试、完整配置单元套件、公开契约验证、typecheck、定向lint、生产构建、Go vet/build通过。`python .agents/agent-platform/database/studio.py --engine all`在sqlite 3.50.4、mysql 26.7.0、postgresql 18.6的fresh/upgrade路径通过，包含九项非执行前置与Studio阶段，冻结源代码未变化，自建数据库服务正常关闭。新增HTTP保存、调试、发布、草稿移除技能、旧版运行、幂等重放、工作流继承去重、模型令牌拒绝读取编辑内容及伪造快照拒绝；每个历史场景的3次本机模型请求对应3条既有500额度消费记录，无额外重复请求。首次组合验收因新旧夹具共用模型名导致请求落到其他本机服务而失败；修正为独立模型名后完整重跑通过，保留失败原始日志。六项证据校验拒绝缺标记、错误类型、失败、跳过、错引擎。

应用继续使用远端MySQL `new-api`，无SQL表结构变化、远端测试库或测试数据导入。更新本地3000/3001预览二进制并核对HTML及静态资源，保持既有runtime_ready状态。实际UI组件经桌面/390px手机、中文/英文、明暗主题与选择反馈验证；本次未进行远端登录后的浏览器验收或外部付费模型调用。原始记录与截图只存ignored `.local-tests/agent-platform/studio/agent-skills-*`及本次delivery目录，测试源码仍留本地。

这项能力是有界的内置指令技能；独立RAG知识库、工作流自动MCP调用、动态Supervisor和逐token工作流流式输出仍在后续计划中。

## 2026-11-16 工作流输入变量与答案模板

Agent、router、tool、join和output节点支持可选input_template；默认沿用自动合并上游结果，工具继续兼容固定tool_input，二者不可同时设置。配置面板统一输入方式，按上游节点名称搜索变量并插入光标位置，可明确选择允许跳过的分支留空。答案模板支持组合原始任务、祖先节点结果和Markdown排版，编辑纳入已有撤销/重做；连接变化导致引用失效时定位提示，未完成语法可保存草稿，发布由服务器严格检查。

仅支持`{{input}}`、`{{nodes.ID.output}}`和`{{nodes.ID.output?}}`文本替换；最多64次引用，模板与渲染结果各32KiB UTF-8。来源必须是当前图的祖先节点，数据只来自当前运行；问号只允许已明确skipped的来源留空，未完成/缺失结果不能当空值继续，成功的空输出有效。替换值不二次求值，无表达式、脚本、文件或密钥访问。Agent保留任务指令和router格式要求，自定义模板替换自动组装的数据部分。输入失败终止节点及后继，尚未创建的模型Run不调度、不计费；既有调用账务沿用原规则。

发布版本冻结模板，修改新草稿/重新发布不改变旧Run答案。读取用不可变图与持久化结果重建相同答案，Run图不回显作者模板或Task。现有JSON字段承载可选配置，本轮无SQL表/列迁移、无远端数据导入。应用仍连接远端MySQL `new-api`，自动化测试全部位于本地隔离数据库。

验收：150项前端用例、typecheck、定向lint、生产构建和Go vet/build通过；`python .agents/agent-platform/database/studio.py --engine all`在sqlite 3.50.4、mysql 26.7.0、postgresql 18.6的fresh/upgrade路径通过，保留九项前置与Studio阶段及本机模拟上游，冻结输入未改变，正常关闭自建服务。覆盖模型输入精确映射、实际路由跳过可选变量、工具链/最终模板、历史冻结、重放、越界发布拒绝、渲染超限在模型准入前停止；六项原始证据验证拒绝缺标记/错误类型/失败/跳过/错引擎。首次独立SQLite并行用例曾出现内部错误并失败，随后同一生产代码的独立用例和完整矩阵通过；保留原始失败日志，不将其解释为已定位的生产修复。

桌面与390px手机、中文/英文、明暗主题、变量搜索/插入/焦点和横向溢出经隔离生产组件验收；不将组件夹具当成远端登录或真实模型调用验收。原始日志与截图仅位于ignored `.local-tests/agent-platform/studio/input-*`及本次delivery目录。未提高runtime_ready，不宣称支持最低数据库版本、任意表达式或完整Dify/n8n功能对等。独立RAG知识库、工作流自动MCP调用、动态Supervisor和逐token工作流流式输出仍为后续任务。

交互参考：[n8n数据映射](https://docs.n8n.io/build/work-with-data/reference-data/use-the-ui-mapper.md)、[Dify模板节点](https://docs.dify.ai/en/cloud/use-dify/nodes/template)；本实现是有界文本替换，不支持Jinja2。

## 2026-11-16 工作流方案审阅与编辑恢复

生成工作流现在先保留待审阅方案，展示当前/方案节点与连接数量、方案画布、任务内容、智能体发布版本和下一步连接；只有显式应用才替换编辑草稿，不自动保存、发布或执行。规划时冻结可选智能体目录，后续搜索不影响生成结果校验；重复完成收据不重复应用，待审阅方案纳入离开页面提醒。

编辑器新增最多50步会话内撤销/重做，覆盖名称、节点、配置、连接与应用方案；连续输入/拖动合并为一次编辑，保存更新干净基线并保留恢复能力。快捷键保留输入框的原生撤销，权限暂失时禁用修改；删除或撤销掉选中节点后关闭其配置。私有编辑历史不写浏览器存储。连接检查提示缺少输入/输出、Agent版本、额度、工具、重复连接、环和非法路由标签，问题可定位到节点，未完成草稿仍可保存；这是编辑辅助，实际发布仍由服务端校验即时权限、模型、版本和预算。

工具栏明确草稿保存状态与已发布版本，执行节点显示“查看结果”，方案审阅采用独立预览与可读步骤列表，支持手机、明暗主题与中英文。142项Agent/工作流回归通过，最终恢复边界另经8项定向测试与类型/lint/构建检查；浏览器在隔离组件页面检查桌面、390px手机、主题/语言、添加/撤销和方案详情，无横向溢出或错误日志。远端登录后的真实模型生成、保存与发布流程本轮未验收，不以隔离组件代替。原始证据仅存ignored `.local-tests/agent-platform/studio/workflow-authoring-*`。

本轮仅改前端，不修改数据库结构、价格、权限或执行器，不导入测试数据，不重跑三库或提高runtime_ready。应用继续使用远端MySQL `new-api`，测试只在本地隔离环境。独立RAG知识库与工作流MCP节点仍按后续计划推进。

## 2026-11-16 当前交付：远端应用、MCP单次调用与模型选择

应用主库及日志库现已使用用户指定的远端MySQL `new-api`，本机3000/3001经固定目标SSH隧道接入。此节更新当前状态；下方历史段落中的“远端未连接”“MCP调用未实现”不再描述本次手动调用切片。自动化测试仅在本地独立隔离库运行，不创建远端测试库、不向应用库导入验收数据。

模型选择已改为共享搜索弹窗，Agent编辑器和工作流节点复用。用户直接查看模型名称与目录简介，按名称/简介即时搜索，点击即回填；内部自动加载API分页，工作流就绪判断也使用完整授权目录。可选与其他模型分开展示，缺计费、专用非文本模型及兼容路由缺失有各自提示，不再统一标为“不可使用”。API-029新增有界纯文本description和安全原因码，旧unavailable仍可解析；模型目录简介缺失时明确提示未填写，不编造厂商、能力或上下文长度。保存及运行仍重验权限、精确模型名计费与选用AIToken Key，不放宽余额/计费边界。远端只读诊断发现13个已接通文本路由的模型没有该名称下的计费配置，另有1个专用重排序模型；未修改任何计费价格或调用模型供应商。

资源库已采用分类引导、名称搜索、资源卡片与详情布局，支持桌面与移动端。旧“Agent智能调度”产品路径进入公开资源库，不再因工作台执行就绪开关而不可访问；目录模板仍不等于服务已安装或已授权。

MCP已接通团队管理员人工确认的真实单次tools/call：连接/工具revision、schema_hash与精确参数绑定确认，受理和发出前重验会话、权限、启用状态及凭据。持久ag_mcp_calls记录调用摘要、单次dispatch和结果，不保存原始参数或秘密；相同意图幂等复用收据，不自动重放POST。网络在SQL事务外，每工作区最多4个未过期调用；20秒协议操作/30秒持久截止，未发出即过期为failed，已发出不确定为unknown，迟到结果不能覆盖，读历史不触发执行。官方Go SDK v1.8.0使用Streamable HTTP；输入Schema按精确JSON数值校验，禁止外部引用加载并限制数值复杂度；文本和结构化对象均有上限，秘密反射结果被丢弃。不产生AIToken模型调用或账务。个人MCP、Agent自动选MCP工具及工作流MCP节点仍待后续接入，P04-T05/T08整体不标完成。

远端更新前已有可验证一致备份；只新增22张缺失Agent表和5个缺失功能选项，既有表结构不改，不覆盖账号、渠道、钱包或原记录。迁移前后保留40张业务表6360条原记录；原system_instances心跳单独排除，未使用其活动字段证明业务保留。后续复核发现渠道used_quota、用户request_count/last_login_at、订阅重置时间及进程心跳有正常运行字段变化；列级对照未发现渠道配置、账号字段或订阅配置被覆盖，初次迁移保留证明与后续活动观察分开保存，不声明运行数据永远不变。后续启动继续沿用独立进程所有权、私有DPAPI配置和127.0.0.1监听。worker和mcp已启用，runtime_ready仍为false。仅批准公开DeepWiki出站；已通过生产connector真实读取公开modelcontextprotocol/go-sdk文档目录一次，未用密钥、应用库或模型计费。远端管理登录后的MCP浏览器全流程尚未验收，不能以公开connector调用代替。

本次最终冻结输入在mysql 26.7.0、sqlite 3.50.4、postgresql 18.6的fresh/upgrade均通过13阶段验收，包含鉴权、目录、配置、凭据、MCP发现与调用；各引擎无失败/跳过，现有记录及日志保留、重复/并发不重放、秘密保护和可控时钟恢复以原始Go事件核验。不是最低支持版本或真实进程终止认证。复现入口：`python .agents/agent-platform/database/invocation.py --engine all`，只创建本地隔离环境；本地测试源按项目约定ignored，缺少它们的新克隆不能声称测试通过。证据目录：`.local-tests/agent-platform/delivery/mcp-invocation-20261115-155946-7cf8b5a8/`。模型目录HTTP接口另在三库fresh/upgrade执行了具体原因码、目录简介、分页与即时鉴权断言，三个独立model-picker验收目录保存原始记录。MCP前端整合184项、模型与工作流相关135项分别通过，不把重叠测试相加；最终UI定向检查、类型、lint、生产构建与Go build/vet通过。模型弹窗在隔离组件页面核验桌面/390手机、简介搜索、选择回填和键盘返回焦点，尚不声称已验证远端登录后的完整编辑保存。

## 2026-11-15 个人执行与工作流画布增量

所有新增管理接口沿用有效 Bearer 管理会话，拒绝 PAT 和模型 Key；个人资源只认 owner，平台管理员不可越权读取。读取和准入再次验证实时身份，Key 目录不授予执行权限，不返回 Key 内容。根执行固定付款 Key；节点只接受工作区合法固定 Agent 版本，模型覆盖发布前重验配置和策略。前端按会话隔离/清理缓存，不自动重放失败 POST。按 OWASP ASVS 5.0.0 与 Authentication、Session Management、Authorization Cheat Sheets 检查访问控制、会话失效、横向越权和秘密不出日志；测试覆盖本次受影响控制，不声称完成整个 ASVS 认证。

## 1. 信任边界与实施状态

本文落实开发计划第 4、8、9 章的认证、租户权限、凭据、网络与审计要求。涉及安全的代码变更必须先阅读仓库 `AGENTS.md` 及适用领域规则，再核对其要求的当前稳定 OWASP ASVS 和对应 Cheat Sheets；记录实际适用版本、要求及验证，不以本文宣称系统已经合规。

浏览器、路径 ID、请求字段、文件、模型输出、技能文本和工具响应均不可信。认证和资源归属由服务端建立；菜单、功能开关、对象 ID 和模型判断均不构成授权。

| 现有边界 | 已核对的代码入口 | 新 Agent 能力的使用约束 |
| --- | --- | --- |
| 管理端身份 | `middleware/auth.go` 的 `UserAuth`、`AdminAuth`、`RootAuth` | 复用既有会话，不另造绕过原安全链的登录体系 |
| 管理 PAT | `model/user_access_token.go`、`middleware/access_token_routes.go`、`service/access_token_scope.go` | 与模型 Token 分开，不能自动取得 Agent grant |
| Team | `model/team.go` | 现有角色为 owner/member，属于账务与成员边界，不等同 Workspace 角色 |
| 平台资源权限 | `service/authz/` | Casbin 资源动作校验不代替 Workspace 对象归属过滤 |
| Agent 基础值对象 | `model/agent_scope.go`、`service/agent/context.go` | 只承载内部 ID，不创建表，也不证明已鉴权 |
| 工作区持久化 | `model/agent_workspace.go` | P01-T01仅有带Team范围的仓储和创建引用校验；不包含角色动作授权，后续服务不得把读取成功当许可 |
| 管理工作区访问 | `service/agent/workspace_access.go`、`model/agent_workspace_access.go`、`middleware/agent_workspace.go` | P01-T02每次从主库校验会话/用户/当前关系，角色矩阵限定工作区层动作；guard复用UserAuth且拒PAT/模型Token |
| 工作区元数据API | `middleware/agent_workspace_read.go`、`controller/agent_workspace.go`、`service/agent/workspace_read.go` | P01-T03列表/详情只读GET限定现有管理会话；每次实时查询身份及对象范围，响应使用白名单和no-store |
| 功能准入 | `middleware/agent_platform.go`、`setting/agent_setting/config.go` | 开关控制入口可用性，不能替代认证与授权 |

当前Agent路由包括全局只读`GET /api/agent-platform/capabilities`及工作区列表/详情两个GET：`/api/agent-platform/workspaces`、`/api/agent-platform/workspaces/:workspace_id`。工作区入口受默认关闭的总开关及管理会话认证控制，PAT/模型Token不得进入；全局探测仍只返回配置且`runtime_ready:false`。工作区创建/编辑/归档另由P01-T04实现；Agent grant、Worker身份和凭据管理按后续任务实施，不能将计划中的权限矩阵描述为当前全部生效。

## 2. 认证复用与入口区分

- 浏览器管理沿用已验证的管理会话。身份从中间件上下文取得，不从 `user_id`、`team_id`、角色字段或自定义内部头推断。
- 工作台顶栏入口可由访客看见，仅依据不含租户数据的全局能力；独立页面沿用现有会话检查和安全站内回跳。不能用公共布局、客户端缓存、入口可见或工作区 URL 推导授权。直接地址、刷新与登录回跳都不能绕过相同的会话和服务端资源判定。
- 公开 Agent 运行使用模型 Token，并额外验证明确 Agent grant；旧 Key 对现有模型调用的行为不变，没有 grant 时不得调用 Agent。
- PAT 管理 scope 与模型 Token 权限是不同机制。本期不自动开放管理 PAT 的 Agent 权限；后续扩展需新增路由/scope 映射和负向验证。
- 内部 Worker 使用服务身份与短期 Run 能力凭据，不冒充浏览器会话，不把自定义 HTTP 头当作服务认证。
- 登录、刷新、注销、密码、MFA、Passkey、OAuth/OIDC 和账户恢复改动必须复用相应认证服务；不通过第二个入口绕过限流、防枚举、验证次数或安全审计。
- Cookie、Bearer 与模型转发路由分别明确凭据来源和 CSRF/Origin 策略，不把管理 Cookie 自动用于公开模型入口。
- `middleware/auth_origin.go` 的 `SessionCookieOriginGuard` 保护安全 Cookie 模式下的刷新/注销来源，非安全本地模式会跳过；不能将该函数视为所有写 API 都已具备统一 CSRF 防护。
- 新管理写接口须明确其凭据、来源、CSRF 与权限防线。修改部署来源/Cookie/代理配置时同时验证真实请求链，不能只检查前端是否发送某个头。

密码保持不可逆哈希；可恢复的外部凭据采用加密，两者不能混用。本文不要求更换现有密码算法、JWT 参数或会话协议；实际变更必须另按认证任务验证存量兼容、失效和恢复路径。

## 3. Workspace 与 Token 权限求交

有效权限按以下各层共同限制，缺少任意必需授权即拒绝：

```text
平台策略 ∩ Team 成员状态 ∩ Workspace 角色 ∩ 资源可见性
∩ API Key grant ∩ Agent 发布配置 ∩ 工具与凭据策略
```

- Team 是租户与账务主体，Workspace 是资源和权限边界。现有 Team owner/member 不直接照搬成 Workspace 的四种角色。
- 按计划实施 Workspace admin/developer/operator/viewer；Team owner 继承工作区 admin，其他成员依据显式授权，不因属于同一 Team 自动可读全部资源。
- 分离读取元数据、编辑配置、发布、运行、查看运行内容、取消、审批、凭据管理和费用读取。可见 Run 列表不自动可读 Prompt、工具结果、附件或费用。
- 浏览器运行显式选择当前 Team 内有权使用的资金 Token；公开运行 caller Token 必须等于 funding Token。不能通过 Workspace ID 将个人 Token 切换为团队付款。
- Agent 发布绑定固定版本和资源快照，但不冻结永久权限；复制模板、Agent 或 Skill 不复制源 Workspace 凭据。
- 列表、详情、导出、SSE、下载、异步消费者和 Worker 都执行资源范围校验；数据库查询先带 Workspace 条件再分页，不能先取全量后交给前端过滤。
- 跨租户资源默认返回 404，同租户角色不足可返回 403；拒绝响应不泄漏资源名称、拥有者、密钥状态或文件地址。

`service/authz/resolver.go` 当前对 superuser 角色有直接允许逻辑，普通用户再经过显式覆盖与角色基线。新增 Agent 资源必须在业务服务执行 Workspace 归属校验，不能把 `Can` 返回 true 作为跨租户数据读取许可。平台运营访问使用独立授权、明确范围、原因及审计，不在普通客户页面默认跨租户浏览。

P01-T02的`AuthorizeWorkspace`只接受已有认证链的管理会话身份，不接受有效Team或角色参数；guard还必须取得typed认证身份，拒绝仅`c.id/session_id`等通用上下文拼装身份。每次重新读取主库中的会话版本/状态/到期、User状态/AuthVersion、Team成员及工作区事实，旧Session、Scope、角色缓存或请求中的Team不能跳过校验。

Team owner只有在`Team.OwnerUserId`及当前`TeamMember.role=owner`两事实一致时继承admin；普通成员必须有显式active且已知角色的Workspace行，default_member_role不授予访问。平台管理员无自动跨租户豁免。跨租户、不存在、未授权成员、归档或未知工作区状态统一404；当前身份/会话失效401，同域动作权限不足403，错误使用既有固定catalog且不泄漏SQL/资源名称。

P01-T03的列表COUNT、筛选和分页在SQL可见范围内完成，详情同样直接限定范围；会话SID、状态和角色在SQLite/MySQL/PostgreSQL均精确比较，拒绝大小写或尾空格放宽。名称`q`只作区分大小写的字面子串，不改变授权范围。公开DTO隐藏Team ID、策略、预算和审计主体，ID保持字符串，时间/revision等数字为JavaScript安全整数。响应全部`no-store`；认证桥接只转换这两个入口的旧认证错误，不改全站认证协议。

响应的`current_role`与`effective_permissions`由当次有效角色/工作区状态生成，只列当前不需附加资源条件的工作区动作；它们不能替代后续请求、私密内容或运行执行的服务端授权，也不应缓存成永久许可。

P01-T08b 以用户、管理会话 SID 与规范工作区 ID 隔离详情请求。待复查、会话切换、离线或拒绝时不展示旧详情；失败结果不携带原元数据。焦点恢复、重连和前台定期复查负责发现远端退组、归档或撤权，不能将客户端轮询描述为即时推送。切换列表使用当前服务端可见范围；网址和列表均不授予详情权限。

P01-T08c 的资格读取复用 Agent 管理会话与实时 Team 双事实，仅符合创建条件时返回自身 Team ID，不返回成员、邀请码或资金信息。创建时可提供规范 `X-Agent-Expected-Team-Id`；这是前置条件，不能选择写入的 Team，服务端在原事务内先核对实时所有权，再拒绝与当前 Team 不匹配的请求，最后才读取幂等收据或写入。浏览器始终带该条件，不自动跨会话重放 POST；后端仍兼容未发送该请求头的既有调用方。

P01-T08d 的编辑与归档入口只使用本次详情的 `workspace:manage`，不把缓存或角色标签当作写授权。写请求绑定当前用户、会话、工作区及预期 revision，不自动重放。归档未知结果只允许同一表单、会话、目标和幂等意图重试，期间隐藏旧详情；已归档对象的同键重放仍要通过原服务端管理权校验。权限或会话失效后撤下表单，不使用旧回调更新新页面。

个人工作区读写要求启用平台、有效管理会话及显式 Bearer。所有者从当前会话推导，不接受用户或团队参数；读查询同时校验会话和所有者，写事务锁定用户及会话后按所有者和版本更新。个人元数据不进入 Team 工作区的成员、Key、运行或账务授权范围。浏览器查询按用户及会话隔离；失效后登录只回跳安全站内地址，并按新会话重新授权。

P02-T02 校验 Agent 配置时重新判定当前会话的 `agent:write` 和 Team/Workspace 关系。模型、渠道与分组使用服务端的实时事实，不接收客户端分组、渠道或资金凭据。非法配置只返回固定错误和字段位置，Schema 不解析外部引用或执行表达式；模型不可用不区分其他租户、停用或缺价。校验不提供运行许可，后续发布和运行重新检查各自依赖与权限。

API-015/017复用既有管理会话认证和实时`agent:read`；PAT与模型Token不获得读取权限。查询前后复查会话和工作区权限，COUNT、分页及详情SQL本身仍约束有效会话、当前Team和显式工作区授权。列表/详情只投影允许的元数据，禁止草稿、提示词、哈希、主体ID和内部异常流出；不可见资源使用同一404，所有响应使用no-store。此切片参考[OWASP逐请求鉴权](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)和[输入白名单](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html)，不改变登录或刷新流程。

API-016/018/019进一步要求活跃工作区和当前`agent:write`。读取草稿、创建收据重放和保存都在工作区事务内重新检查会话、Team、成员与工作区状态；仓储按Team、Workspace、Agent约束草稿行。保存对照当前草稿修订号和服务端实时模型政策。成功创建/编辑仅记录固定操作、主体和对象ID、请求ID、修订号和时间；耐久审计与业务同事务，投影失败保留待处理事件。拒绝审计为独立的尽力记录。两类审计及草稿仓储SQL日志均不记录提示词、配置、描述或原始幂等键。草稿的规范化配置只对当前获授权的编辑者返回，响应使用no-store。

API-021使用同一管理会话边界，但显式要求`agent:publish`，不以编辑权限或幂等收据代替当前授权。新发布只允许活跃工作区的active Agent，并重新检查模型与工作区限额；保存后的草稿不因发布而被自动改写。收据不含正文、说明、凭据或内部主体，重放不改变指针。成功事实以独立`agent_publication_audit` v6耐久保存Agent、版本、草稿与元数据修订号；失败沿用固定拒绝审计。会话撤销、退组、降权、工作区暂停/归档与跨Agent/Workspace替换均须负向验证。此入口不调用模型或产生费用。实现参考[OWASP逐请求权限校验](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)与[服务端事务授权](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html)，不声明通过整站安全认证。

API-022只提供release元数据。API-023把当前`agent:write`明确作为内容权，SQL与用例授权均限制owner双事实或当前显式active admin/developer；operator/viewer不能读取历史提示词。详情的验证摘要只说明读取时结构与摘要检查，不代表当前模型或运行许可；已下架模型及已撤销版本可读历史内容，恢复或激活已撤销版本则拒绝。归档Agent历史仍按当前工作区权限可查，归档工作区保持不可见。

API-024恢复草稿、026归档及026A启停要求实时`agent:write`；025版本切换要求`agent:publish`。切换及从disabled启用有发布版本的Agent时复核精确版本的当前模型/工作区政策，不能靠启用绕过检查。恢复只复制配置，不授予运行权限。所有写均要求active工作区、规范JSON和相应revision，理由摘要与变更通过v7审计原子提交；旧revision不冒充成功重试，未知结果先读当前状态。归档后禁止新写但不删除历史，尚无Run引擎时不宣称已验证在途运行处置。

API-020/029只接受当前管理会话的实时编辑权限；校验报告不含草稿正文，模型目录只暴露当前授权候选名称和通用可用状态，不接收资金Key，也不授予执行资格。客户端严格检查白名单响应、ID和revision对应关系，不保留服务器未知字段路径或原始失败对象。

编辑页面及查询按当前用户、会话SID、工作区和Agent隔离；身份丢失、权限拒绝或平台显式关闭后撤下正文并清理表单。临时网络/公共能力探测失败只隐藏且禁用同会话表单，恢复后保留未保存修改；不把提示词持久化到localStorage或sessionStorage。创建未知结果锁定原输入与幂等键，包含HTTP500窗口；保存未知结果先人工读取服务器草稿。手动采用或合并更高修订号后，滞后的父查询不能再阻挡该已确认版本；后续更高修订号及服务端CAS仍阻止覆盖。校验报告仅在与当前base修订号一致且表单未改动时显示，不能据其发布或运行。

四角色的24动作候选范围见计划6.2，候选不等于最终许可：元数据读取不包含私密正文，run:create/内容/取消/审批、credential:use、Token grant、费用与Artifact父资源等还缺真实资源条件的动作，本入口一律拒绝；后续领域服务必须实现相应持久化授权和策略交集，不接受body中的sharing/binding/approval布尔值直接放行。暂停工作区仅允许已有读取及必要workspace/member管理；新写配置、发布和执行拒绝。常规读/写授权对归档资源拒绝，T04仅为当前管理者提供特定同Key归档收据重放；未来历史资源读取例外单独设计。

P01-T04三写只接受已有显式Bearer管理会话，拒Cookie降级、PAT和模型Token；JSON内容类型和严格单对象边界避免表单/simple content-type替代。创建为当前Team双事实owner，编辑/归档为当前owner或显式active admin，权限和业务写入在同一短事务校验并持锁；请求Team/role/旧Scope不参与授权。

幂等收据不是授权缓存。同Key重放也须当前会话和团队/对象管理权有效，归档结果的特殊重放不能令已退组、降权或停用者取得旧响应。业务、适用幂等结果及审计事实原子提交；日志投影失败保留耐久pending，不把已提交写入伪装成未发生。审计payload采用固定白名单，不保存原始JSON/名称/描述/归档原因、会话SID或Key；不可变收据与审计事件内容分开。

三写失败另有security拒绝审计，身份仅来自受信typed认证事实，未认证主体保留未知；仅记录静态动作、HTTP状态、服务端request_id及规范化尝试对象ID，不复制原请求的URL、body、query、IP、User-Agent或认证材料。复用现有审计写入但使用独立短Context；GET和成功变更不重复生成拒绝事件，平台gate关闭先行拒绝。拒绝日志为现有best-effort诊断路径，不能冒充已提交业务的耐久审计事实。

P01-T05 的成员读写同样只接受现有管理会话。所有端点实时要求 `member:manage`；跨租户、归档或不可见工作区统一 404，当前可见但没有管理许可为 403。只允许管理同 Team 的当前启用目标。Team owner 行不可改；只有当前隐式 owner 能给他人授予 admin 或修改其他 admin 授权，显式 admin 可自降权/撤销，但事务必须保留有效管理员。移除和降权立即约束同一 Bearer 的下一次请求，不依赖缓存失效通知。新成员写审计遵循同一脱敏规则，可记录规范目标用户 ID、版本与前后角色。

P01-T06 的 Key 授权管理同样只接受管理会话。当前 Team owner 可管理同 Team 的 Key，显式 admin/developer 只管理自己的 Team Key；无全局管理员豁免。授予要求操作者和 Key 持有人都具备 scope 的当前工作区候选权限。旧 Key、个人 Key、无授权或撤销的 Key 不能用于 Agent；类型化 TokenAuth 身份仍需实时核对主库凭据、用户和资源。密钥及请求原文不进入授权记录、收据或审计。运行解析结果不能绕过后续具体资源、模型、工具和资金校验。

P01-T07 续发是新权限意图：重新检查 Key 控制权、持有人、角色、有效期与 revision，必须带独立幂等请求。旧收据不能授权新代次；已续发授权的撤销必须携带 revision。权限摘要只含当前工作区 scope 候选，不证明请求 IP、模型或具体运行资源准入。运行侧重新查询并比较原代次；有副作用的流程接线仍由后续任务闭合。

## 4. 撤销、缓存与运行身份

1. 发布、领取 Run、恢复检查点、每次模型/工具调用及产物读取前，验证当前用户/成员、grant、凭据、技能安全状态及有效策略。
2. 撤销、成员退出、禁用或权限版本变化必须阻断下一受控动作；历史版本、批准记录、缓存和已签发内部凭据不能覆盖撤销事实。
3. `service/authz/enforcer.go` 使用内存策略与周期同步，现有 Option 也存在多实例传播窗口；不能据此承诺即时全局撤销。新关键动作须读取当前事实或验证可证明最新的授权版本。
4. 列表缓存包含 Workspace 和权限版本；MCP 发现缓存还包含连接和认证主体。禁止跨主体复用带权限内容的缓存。
5. Run 能力凭据绑定 audience、Run、step、logical call、父 Token、模型范围、租约代次和过期时间，并防重放；服务端验证后才解析资金身份。
6. 接管后旧 `lease_epoch` 不得提交状态或获取新的调用许可。租约失效不撤回已发送网络请求，未知外部结果按 [运行规范](02-agent-runtime.md) 进入核查。
7. 关闭平台开关停止新准入/新领取，已准入请求不会被当前 gate 自动取消。查询与取消路径的开关豁免仍须经过普通身份和对象授权。

## 5. 凭据加密与生命周期

| 凭据 | 持有与解析范围 | 不得出现的位置 |
| --- | --- | --- |
| 模型父 Token/上游 Key | 既有 Token 体系与受保护 broker/网关 | Run 配置、Prompt、Skill、SSE、产物、Worker 日志 |
| Run 能力凭据 | 可信服务签发、Worker 短期持有 | 浏览器持久存储、下载 URL、通用队列日志 |
| MCP OAuth/API 凭据 | 服务端按 Workspace/主体授权后解析 | 工具 Schema、列表响应、普通错误、模型上下文 |
| Git 来源凭据 | 导入服务按最小读取权限使用 | 来源 URL 回显、manifest、归档副本 |
| Webhook secret | 服务端与获准发送方，版本化轮换 | 通用 API Key 字段、Run 输入 |
| 沙箱临时凭据 | 单次运行所需的最小代理权限 | 主数据库、宿主路径、全局云账户权限 |

- 新增可恢复 secret 使用带认证的加密，保存密文和 `key_version`；主 Key 由受控部署环境或密钥管理提供，禁止与密文一起硬编码或写入仓库。
- 解密只发生于授权调用边界，明文保留时间尽量短；异常、追踪、SQL 参数日志和结构体序列化都不得输出秘密。
- 对外仅返回掩码、指纹、状态和更新时间，不提供取回完整 secret 的通用按钮。已保存 secret 不回填前端持久 store。
- 轮换保留凭据引用及版本关系，不覆盖历史审计；并发 OAuth refresh 使用锁或版本比较，避免互相覆盖刷新令牌。
- OAuth 连接绑定发起用户、Workspace、state 和重定向 URI，按协议需要使用 PKCE；不向第三方透传平台 Token。
- 撤销优先于版本快照，删除密文按引用和留存策略执行；备份恢复须具备相应密钥版本的受控恢复流程。

### P04-T01 已实现的凭据边界

API-077至081复用显式Bearer管理会话及当前工作区管理员权限。PAT、模型Token、Cookie降级和developer/operator/viewer不能管理秘密；每次在短事务内锁定并复查用户、会话、Team、工作区及成员。列表和撤销允许清理suspended工作区，其余操作要求active。跨工作区404、角色不足403、会话失效401，响应no-store。当前交付后台API；管理页面与远程MCP连接后续接入。

`AGENT_CREDENTIAL_KEYRING_FILE`指向部署侧只读Secret文件，格式为`{"active_key_id":"版本标识","keys":{"版本标识":"32字节随机主密钥的标准Base64"}}`。最多16个版本，标识为1–64位ASCII字母/数字/点/下划线/连字符；重复键、未知字段、错误长度或缺少当前版本均拒绝。格式说明不是可运行默认密钥。部署限制文件仅服务账户可读，并在密文备份之外受控保存旧主密钥，不写入仓库、Option、日志或业务库。

独立vault持有密钥，通过HKDF-SHA256派生不同用途的AES-256和HMAC密钥；Go标准库AES-GCM随机nonce封装绑定Team、Workspace、凭据ID、kind、主密钥版本及secret_version，调换归属、行或版本不能解密。明文至多12000 UTF-8字节、密文至多16KiB；拒绝控制字符、空白和掩码占位。display_hint固定为掩码，不暴露实际长度、尾缀或普通秘密哈希。单个主密钥版本跨实例累计加密量须按库约定低于2^32并提前轮换；本批没有KMS/HSM或跨实例密钥用量计数。

缺钥时可列表和撤销，秘密创建、轮换及使用拒绝。启动时MCP已启用却缺钥，或显式配置了坏文件，API初始化失败。配置按进程启动加载；新active_key_id仅影响新建/轮换，旧密文仍按原版本解密，不自动热加载或重封装。移除旧钥前须完成受控迁移及保留期检查，否则旧密文和旧创建意图不能核验。

创建使用持久化Idempotency-Key及独立派生HMAC摘要；重放重查当前权限、保留的摘要密钥、期限和原凭据未变的active revision，不能恢复旧版本。PATCH仅改名称和精确DNS白名单；轮换以revision和secret_version共同CAS并递增，竞争失败保留赢家。撤销保留密文，当前或紧邻前一revision的重复命令只读确认。OAuth目前仅是不透明载荷kind，不代表授权/刷新流程交付。

没有HTTP明文读取接口。内部WithSecret仅允许当前管理员，核对状态、期限、精确主机后，在短事务内解密并记录使用，提交后调用受控回调，退出时尽力清零缓冲。SQL锁内不运行网络，回调异常固定脱敏；developer/operator/worker的MCP绑定使用仍待真实连接及运行事实授权。主机白名单不替代SSRF、DNS或实际连接校验。

业务、版本、创建收据和schema_version=11的credential_audit同事务提交，仅记录主体/租户/工作区/凭据ID、修订与秘密版本、固定动作、原因摘要及请求ID；不记录名称、主机、密文、主密钥或原文。独立日志失败保留pending事实并幂等补投，拒绝审计不读body/query。实现参考[OWASP ASVS 5.0.0](https://asvs.owasp.org/)、[Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)、[Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)、[Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)、[Cryptographic Storage](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html)及[Key Management](https://cheatsheetseries.owasp.org/cheatsheets/Key_Management_Cheat_Sheet.html)，不宣称整个ASVS或硬件密钥管理认证通过。

## 6. 出站网络与 SSRF

MCP 测试/调用、OAuth 元数据、Git 拉取、URL 下载及重定向共用明确出站策略。`common/ssrf_protection.go` 提供目标、解析 IP 与 URL 校验能力，集成时核查真实拨号和重定向路径，不能只调用一次字符串校验。

- 首期域名/端口由管理员维护允许列表；拒绝云元数据、环回、链路本地及未经授权的内网地址。
- 每次 DNS 解析及实际连接都核对地址，覆盖 IPv4/IPv6、重绑定和重定向；跨源重定向不得自动携带 Authorization。
- 限制连接/读取时间、响应体大小、重定向次数与并发；压缩传输的展开大小也受限制。
- 允许访问 MCP 服务不代表允许继续抓取它返回的任意 URL；工具输出不能修改允许列表或代理配置。
- 内网 MCP 需要明确的私有连接器/代理与目标清单，不能全局关闭 SSRF 检查。
- HTTPS 证书校验保持开启；拒绝带凭据的展示 URL，不在日志中回显查询 secret。

## 7. 文件、压缩包与脚本

技能导入与产物处理遵循 [适配器规范](03-adapters-and-jobs.md)，入口同时限制压缩大小、展开总量、文件数、单文件大小和目录深度，不能只依赖请求体限制。

- 规范化包内路径，拒绝绝对路径、盘符、`..` 穿越、符号链接/链接逃逸及规范化后冲突的文件名；校验实际写入落点位于受管根目录。
- 不信任客户端 MIME、扩展名和压缩包目录声明；按允许的内容类型处理，不在导入时执行脚本、安装依赖或加载动态代码。
- 存储对象 key 服务端生成，展示文件名只作展示；读写、下载和清理均校验 Workspace、对象引用和留存保护。
- P05 收录脚本不意味着执行授权；P08 隔离门禁之前保持不可执行，`scripts_enabled` 为 true 也不能替代实际安全准入。
- 沙箱禁止 root/特权、宿主 socket、平台配置与主数据库；资源限制、默认网络限制、跨任务隔离与终止清理都需要真实验证。
- 临时目录清理先解析绝对路径并验证位于受管根目录，不跟随逃逸链接递归删除。产物发布前验证 digest 与授权用途。
- Agent 短期下载需独立到期与授权策略；既有任务产物签名不能直接证明 Workspace 权限、实时撤销或短期过期已实现。

## 8. 审批、账务与高风险操作

审批绑定固定 Run、step、AgentVersion、工具/输入摘要、费用估算及有效期；参数、版本或凭据变化后旧批准失效。批准后仍重新校验权限与预算，不能把批准当成长期授权。

发布、权限授予、凭据轮换、批量删除、团队停止与财务更正均需要明确操作权限和范围；按风险接入既有 `middleware/secure_verification.go` 的窄操作证明机制，不能用通用“已验证”标志跨动作复用。

- 模型费用由既有网关结算，Run 预算预留是并发执行约束，不再次扣 Team 钱包；费用投影不能反向驱动扣费。
- 参数数量、持续时间、Token 上限与用量必须有界；使用既有 `common/quota_math.go` 安全转换，防溢出产生负费用或错误授信。
- 涉及价格、预算、预扣、结算、退款与调用账本时先完整阅读 `.agents/rules/billing.md`；不绕过现有计费约束。
- 未知结果保留原调用、资金/Token 状态和必要预留；管理员核查后追加更正事实，不通过重新执行完整结算或通用补扣按钮修复。
- 取消、失败、SSE 断线不等于外部未执行，也不自动退还已发生费用；父子 Run 汇总不能与子明细重复收费。

## 9. 审计、脱敏与验证

审计最少关联操作者或服务身份、Team/Workspace、对象及动作、request/Run ID、策略或凭据版本、结果和必要理由；记录授权拒绝、撤销、敏感读取、审批、财务更正与批量清理。

- 密码、验证码、恢复码、有效 Token、认证头、私钥和完整 secret 永不入审计；Prompt、工具原文、个人资料与文件正文默认不写操作日志。
- 内容与元数据权限分离，调试视图同样受授权；错误返回脱敏业务原因，详细内部诊断只进入受限位置。
- 业务事务中的关键事实先持久化，再异步投影日志；`model/audit_log.go` 与 `middleware/audit.go` 是现有审计复用入口，不能仅有新增页面按钮而无服务端记录。
- 留存分开配置内容、产物、检查点、账务和审计；删除内容不级联抹去核账关联，也不以财务留存为由保存不必要的原文。

验证至少覆盖跨租户 ID 替换、角色/Token 降权、撤销后的下一次调用、旧审批重放、SSRF 重定向、压缩包逃逸和审计秘密泄露。按 [测试与验收规范](07-acceptance.md) 执行本地验证；测试、报告和日志遵循 [Git 提交规范](08-git-commit.md) 与 [内容管理规范](09-repository-hygiene.md)，不将未实现能力写成已通过。


## Agent 发布与版本界面的授权及未知结果

P02-T07复用当前工作区实时权限：版本元数据需要agent:read，正文与对比需要启用工作区的agent:write，发布和切换当前版本另需agent:publish。Agent元数据响应里的读取权限不能代替工作区写入授权。查询缓存绑定用户、管理会话、工作区及Agent；重新验证时撤下私有正文并锁定操作，保留内存中的草稿和操作原因。明确失权、会话变化或功能关闭时卸载私有内容，不写浏览器持久存储。

新发布只接受已保存、无本地修改且修订号已核对的草稿。写入结果未知时保留原请求体和幂等键，以同一请求找回原版本收据；普通代理5xx或丢失响应不等于服务端未提交。收据只证明那次发布，当前版本指针必须重新查询，不能由旧收据覆盖。明确的运行功能不可用与普通代理503分开处理。

恢复为草稿使用最新草稿修订号，切换版本、停用/启用和归档使用最新元数据修订号。各操作先只读准备，再独立确认；冲突保留原因，未知结果只允许重新读取并核对当前状态后发起新操作，不自动重放CAS写入。恢复不发布，切换不覆盖草稿，停用保留版本指针，归档不删除历史。服务端继续执行实时授权、政策与不可变快照检查；页面对比不证明旧模型当前仍可发布。


## Run 元数据基础的受控身份

P02-T08的内部管理会话基础函数在主库事务内重新检查User/Session版本与状态、当前Team成员、owner双事实、工作区及候选admin/developer/operator角色。它只允许持久化metadata_only记录，保持通用RunCreate的RequiresResourceCheck=true；不授予模型、工具或资金执行许可。资金引用限定同Team且本人持有、启用未删除未到期的Token，版本限定同Agent/Workspace的active release且未撤销；重放同样重新核对。

输入、metadata与能力摘要不出现在创建收据或日志；数据库语句日志在整条敏感事务路径关闭。保留键不能从metadata覆盖主体或预算，输入Schema不解析URL/$ref，精确数字与结构深度/节点/字节上限先校验。审计只记录run/Agent/version、主体、工作区、时间和固定动作；v8新增run_id，不让旧v1–v7载荷接受此字段。

本批按2026-11-09核对的[OWASP ASVS 5.0.0](https://asvs.owasp.org/)及[逐请求授权](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)、[会话管理](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)约束，重点验证默认拒绝、服务端实时对象归属、撤销后重放失败、最小化凭据读取和脱敏失败。此范围不改变登录协议，也不声称全站ASVS认证。


## Run预算准备与可信计量

P02-T09内部身份和全部预算事实均标记json:"-"，不把用户提交的known_price/has_funding、金额或scope当作实时许可。真实事实reader将来必须绑定当前服务/用户身份，检查Run/Step/固定版本、lease owner/epoch、成员与资金控制权；本批只定义该端口，未装配授权或报价实现。quoted upper bound必须针对完全匹配的身份、Run revision、模型/配置、输出/时长及请求摘要，报价过期、指针意图改变、未知结果和metadata_only均拒绝。

公开Token的caller=funding，管理会话caller为NULL；同一逻辑调用不能因未知结果换attempt/request_id重做。未来可信producer才可写gateway和usage；最小关联DTO的结构校验不证明付款、来源事件真实性或对象存在。未知金额NULL与确认零值分开；可空消费log引用不会使未知成本变成成功。错误仅保留固定分类，不输出余额、价格内部详情、输入或依赖原文。本批不改变登录、旧Key、Token grant或资金选择规则。

## P03-T01 内部持久化与投递边界

Journal scope/fence及通知receipt不是用户认证、可复用授权或Run执行租约。仓储入口仅接受完整持久化execution快照并核对Run引用，当前管理metadata创建不能获得该标记；代码不提供升级函数。将来Worker host必须另验可信服务身份、实时成员/资源/资金控制权，不能以收到run_ready或通过快照结构校验代替。当前没有新HTTP路由或正式execution准入。

步骤及事件引用始终同Team/Workspace/Run；写操作还校验当前owner/epoch、lease、deadline和取消状态。通知回执与Run租约独立，旧owner、旧revision或过期回执不能确认。MySQL涉及owner/kind/status的条件采用精确比较；错误只有固定分类，SQL日志关闭。引用producer和通知不复制输入、metadata、Key、模型正文或隐藏推理；原始Step/Event JSON的结构校验不是自动脱敏保证，新增正文producer必须自行履行该责任。死信保留并以显式CAS重投，不自动重发外部调用或释放资金。

## P03-T02 账本准入与可信资金事实

内部reservation命令、Run快照、BudgetPreparation、ledger结果和outbox唤醒均不是身份凭证、付款收据或可复用执行许可。application必须经`ModelCallLedgerAdmission`检查可信调用方、实时资源/资金控制权、适用政策及匹配完整调用的费用上界，重放也不能绕过；P03-T02基础层不提供生产适配器，nil拒绝全部命令，metadata_only不升级；P03-T04的受保护装配另见下节。内部repository/model只负责持久化约束，后续host不得将其直接公开为跳过准入的HTTP或Worker入口。

转换核对同域Run/Step/固定版本和当前owner/epoch/lease；新预留与发送要求deadline、取消、报价及执行窗有效。记录未知结果是收尾事实，当前live lease在deadline/取消后仍可登记，随后failed待核账并保留预留和已确认资金/Token观察，不能以过期或终态触发退款/重发。完整意图与全局唯一调用/请求键防止重复登记或跨租户复用，不宣称供应商调用恰好执行一次。

事件/通知只保存账本和作用域引用及固定状态，不复制输入、凭据、价格正文或隐藏推理；存储JSON结构校验不能自动脱敏。consume_log_id可空且只有可信真实持久化ID有引用意义，普通请求ID不证明付款；usage目前的model/charge引用检查不证明来源鉴权，P06可信投影与退款尚待实现。所有错误保持固定分类、敏感SQL日志关闭；P03-T02基础层自身不提供真实模型调用、钱包/Token额度修改或收费路径装配，不能由存储能力推断后续调用已获授权。

## P03-T04 内部模型通道的安全边界

本节约束受保护的内部模型broker，不开放正式Run受理或执行器。生产默认不启动该入口；只有显式配置`AGENT_BROKER_LISTEN`及证书、客户端CA、独立签名Key文件和Worker URI后，才在指定环回IP与端口启动独立listener。公共API router不挂载prepare/invoke，不接受代理证书头、浏览器会话、管理PAT或父模型Key作为Worker身份。`newapi worker`仍须有后续真实执行器才能领取客户Run，配置内部通道不改变该边界。

Worker至broker使用TLS 1.3及`RequireAndVerifyClientCert`，只信任部署配置的客户端CA。证书URI SAN与`AGENT_BROKER_WORKER_URI`完整精确匹配，配置采用形如`spiffe://aivale/agent-worker/<owner>`的身份；URI路径中的owner必须与请求及当前Run的`lease_owner`相同。每次请求还核对已验证链的叶证书及其当前有效期，不能凭已建立的长连接延续过期证书身份。调用方必须验证broker服务端证书与目标身份，不以环回地址或网络位置代替认证。证书、CA和签名Key轮换通过更换受控文件并重启生效；仅更换服务端证书不撤销原CA仍信任的客户端证书，撤销旧客户端身份须调整信任配置并关闭旧连接；当前未接在线CRL/OCSP，不宣称具备相应L3撤销能力。

Run能力凭据采用固定HMAC-SHA256及独立32–64字节Key文件，不复用登录、父Token或上游Key。先校验MAC，再解释版本、用途和固定audience`aivale.agent.model.invoke.v1`；凭据绑定客户端证书指纹、Team/Workspace/Run/Step/Agent/固定版本、执行用户、父Token引用、owner/epoch、逻辑call与网关request、完整规范请求及配置/价格摘要。有效期至多30秒，并受原租约、Run总deadline及剩余执行时长约束；另一证书、旧签名Key、过期或跨用途凭据不能转用。Key由部署方安全生成和保管，不允许请求指定签名算法、Key来源或付款主体。能力凭据只短期交给已验证Worker，不进入日志、审计正文、普通队列或浏览器存储。

当前通道只接收已完整准入、`subject_type=session`且`caller_token_id=NULL`的内部execution Run；`metadata_only`永不升级，公开Token Run仍需后续独立准入和原grant代次绑定。现有execution快照未保存原登录Session SID及版本，不能声称逐步复查原Session代次。已准入动作按当前主库中的启用用户、Team owner/成员双事实、Workspace角色与状态、active Agent、未撤销固定release、父Token本人/同Team归属及当前模型控制权重新判定；历史快照和已签能力都不能覆盖撤权。服务身份不能替代发起用户的资源权限，正文、请求头和模型输出不能覆盖归属。

首版只支持可证明完整上界的固定按次价格、单次纯文本非流调用和团队钱包。模型可用性复用当前渠道、ability及模型目录规则，准备/派发前核对有效版本、模型、输出上限、Run预算与次数、真实团队钱包及有限Token余量；预留事务再次复查。未知策略、动态或无法证明上界的报价、IP限制Token、自动分组、有效团队订阅、渠道内存缓存、Redis、批量异步额度更新及debug模式均拒绝，不借其他能力、个人钱包或默认价格回退。未来支持这些模式须另接真实策略与资金适配并验证，不能仅删除拒绝条件。

broker使用持久化call登记与Run预算预留后，进入既有完整relay认证、限流、路由、请求校验、预扣与结算链；不直接调用供应商适配器，不重新扣团队钱包。完整调用意图、owner/epoch和当前租约受事务及CAS约束，重放只读取原调用状态，不重复发送；broker与统一relay均禁止未知结果的盲目重试，HTTP重定向不另行出站。模型请求继承受限执行Context；上游成功及错误响应在解析前限制为2 MiB，写回缓存另有限额，内部响应仅投影有界文本，不转交供应商扩展或隐藏推理。上游意外流式响应在适配器解析前关闭并拒绝；实际透传/Responses转换分支也拒绝内部请求，运行中全局策略变化不能绕过纯文本边界。正文、认证材料及上游原始错误不得通过SQL、调试或失败日志泄露。

差额扣费前再次核对该能力的完整上界；供应商音频/工具回包及在途政策变化不能增加付费许可或改扣个人钱包，未获报价的附加费保持拒绝并保留核账事实。收费收尾仅接收可信同步relay观测，分别保存资金与Token状态；双确认时原子保存call、预留转消耗、Step及唯一usage投影，不用HTTP成功、日志存在或请求ID推断付款。取消、交付失败或实际超出原上界不能抹去已确认费用，超上界进入核查。仍持有效租约时允许在取消或deadline后记录已发生事实；失去租约则拒绝旧持有者写入，原调用与预留保留给恢复/核账。未知结果不制造零费用、不释放未知预留，也不换call/request/attempt重发。此同步观测不等于跨进程原子付款收据，核账和财务修复仍按P06完善。

实现与验证参考[OWASP ASVS 5.0.0](https://asvs.owasp.org/)的以下范围，并结合[认证](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)、[会话管理](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)、[逐请求授权](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)及[事务授权](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html)指南：

- [8.2.1、8.2.2、8.3.1、8.4.1](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x17-V8-Authorization.md)：服务端功能/对象授权及跨租户隔离。
- [9.1.1–9.1.3、9.2.1–9.2.3](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x18-V9-Self-contained-Tokens.md)：可信Key来源、固定MAC、完整性、时效、凭据用途和audience。
- [12.1.1、12.1.3、12.3.3、12.3.4](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x21-V12-Secure-Communication.md)：本节仅约束Worker至broker的TLS版本、证书信任和加密服务连接，不代表全站、数据库或全部供应商链路通过验证。

隔离验收可使用用户指定的HTTP测试上游验证真实网关调用、归属与单次记账，但它不构成外部服务TLS合规证明；此类验收及部署链路证据须按实际执行记录，不能由本规范推定已通过。上述要求不等于整站ASVS认证或L3认证，默认不开启本地生产能力，也不因测试fixture存在而开放客户执行。

## P03-T05 worker模型客户端与结果边界

客户端只接受HTTPS环回字面IP和显式部署身份，校验服务端CA链及目标IP，校验客户端私钥匹配、证书有效期、clientAuth用途与精确URI；每次调用重查证书时效。拒绝InsecureSkipVerify、改写验证的回调、TLS密钥日志、外部代理、cookie和重定向。证书材料只在组合根从受控文件加载，不读取父模型Key、上游Key或broker签名主Key。此实现适用ASVS5.0.0的[12.3.2服务端证书验证](https://github.com/OWASP/ASVS/blob/v5.0.0/5.0/en/0x21-V12-Secure-Communication.md)，以及前述认证、会话和[REST安全](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html)指南；不扩大为整个供应商链路或L3撤销证明。

prepare/invoke固定路径，严格校验响应类型、形状、状态、关联ID和长度；不记录能力、正文或原始网络错误。一个执行只准备/调用一次，网络失败和重放无正文均不得通过换ID恢复。Start、prepare和invoke重核实时授权；版本快照不是永久权限。应用输出必须是受限文本JSON并匹配固定OutputSchema；事件只保存引用、固定错误与结果摘要，正文保存在Run/Step受控字段。当前没有公开结果读取接口，后续查询必须独立授权。

失效租约的失败收敛仅限同owner/epoch且真实deadline或累计执行时间耗尽，不能发布成功、改变费用或释放未知预留。先给在途broker收据有限完成窗口，再保留未解资金事实进入核查；终态观察仅用于完成与心跳竞争，不能替代准入或恢复授权。默认无客户端配置、metadata_only、未知费用及正式客户运行继续关闭。

## P03-T06 运行入口、撤权与读取边界

管理运行仅复用已有UserAuth返回的真实登录会话Bearer JWT，拒绝PAT/模型Token和松散上下文ID；此链不从Cookie自动认证。公开运行复用既有模型TokenAuth并另核agent:run，严格限定单一Authorization Bearer，拒绝URL凭据、厂商兼容头、WebSocket子协议及旧渠道后缀。公开caller始终等于funding，首次准入要求当前可用资金；历史查询专门允许额度耗尽状态及非正余额，但期限、Key摘要、IP、用户、成员和run:read授权仍从主库校验，不复用旧角色或grant缓存。

v2执行摘要绑定会话SID/SessionVersion/UserAuthVersion，或原模型Token、Key摘要、grant ID/revision及原请求IP；这些材料仅在内部受控字段持久化，不出现在公开DTO、事件、审计或访问日志中。旧v1 synthetic摘要仅为内部既有夹具兼容，生产创建不生成；metadata_only从不获得执行许可。新动作重核当前身份和原grant代次，续授不能让旧在途操作自动获得新授权。资金Token首版不支持IP限制执行，不能伪造转发头搭桥。

元数据读取、结果内容和费用分别判定。详情在返回前再次收紧当前权限，读取途中降权也不得返回先前组装的明文或钱包引用；SSE每批执行相同实时鉴权，撤销后关闭流，不发送后续私密事件。事件只输出固定状态和稳定错误码，不透传journal原JSON、隐藏推理、系统指令、worker fencing或资金能力。流开始前返回标准错误封套，开始后仅发送脱敏stream.error并关闭。被拒绝的URL凭据也不能进入GIN访问日志，日志仅对精确Agent命名空间去除查询串而不修改实际请求。

本批继续适用前述[OWASP ASVS 5.0.0](https://asvs.owasp.org/)身份、会话及服务端对象授权要求，结合[认证](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)、[会话管理](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)、[授权](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)和[REST安全](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html)指南。部署必须通过HTTPS传输凭据；本地环回HTTP验证不能作为部署TLS或整站合规证明。已发出的调用仍按现有同步可信付款观察留证，撤权不能推导退款、零费用或自动重试；跨进程财务恢复与真实部署另验。

## P03-T08 存量运行取消权限

管理取消复用typed登录会话，在同事务锁定并复查当前用户、SID/认证代次、Team双事实、工作区角色与Run归属。admin/operator可取消工作区运行，developer仅自己的Run，viewer无取消权。公开取消复用历史模型Token凭据校验，另要求独立当前run:cancel grant及原Caller Token一致；run:read或agent:run不能替代，不能从body指定付款人或主体。Token撤销、失效、轮换、IP和成员移除仍生效，余额耗尽本身不阻止停止。

精确两个取消路径不受新建开关阻断，暂停工作区仍可按当前权限停止；归档或失权不借“清理”绕过对象授权。只接受reason字段，拒绝query、重复/未知字段、null和非法编码；原理由不进入事件、日志或审计。v10取消审计只保存摘要及引用，旧版本不因新增kind而接受新字段。收据不附内容、费用、lease或凭据，不将终态或可读性当作可执行权限。

2026-11-11按官方稳定ASVS5.0.0复核8.1.1–8.1.2、8.2.1–8.2.3、8.3.1–8.3.2、8.4.1及7.2.1、7.4.1–7.4.2的本切片适用边界；本次沿用既有登录协议，不声明全站认证或部署TLS验收。取消的Context不能证明供应商未执行；可信收费收尾窗口不授予新的动作或重放许可，未知费用仍保留给核账。

### P04-T01a 凭据前端边界（2026-11-14）

页面复用现有管理Bearer会话传输，每次写前刷新并核对原user/session，关闭自动认证写重放；服务端P04-T01继续负责当前管理员、工作区、revision及状态检查。前端隐藏入口不构成授权。读取严格校验公开元数据及no-store/request_id收据，不接受secret等额外字段。秘密只进入原生password输入和当前异步请求，提交即清空输入，成功/关闭重置；不持久化到Web Storage/URL/全局store，也不使用会缓存variables的mutation保存秘密。JavaScript字符串依赖运行时回收，不宣称浏览器内存可被可靠零化。

未知写结果禁止同表单再提交，明确要求先刷新核实；确定的冲突不覆盖赢家，失权卸载表单，缺少加密配置保持后端关闭。撤销说明不可恢复和在途请求影响，不虚构尚未接入的MCP引用统计。未实现OAuth授权流程，也未新增或改变站点认证/CSRF/来源策略。

本轮查阅OWASP [Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)、[Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)及[Secrets Management](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)（2026-11-14）。只记录本切片的会话重查、不持久化服务秘密和错误去敏验证，不宣称完成完整OWASP/ASVS认证，也未引入新的二次认证协议。

P03-T07b（2026-11-14）：使用页只请求Agent元数据，不请求draft/model-options；按新鲜会话和工作区信息控制操作，admin/developer/operator候选角色与现有RunCreate一致，viewer只读。服务端身份、资源、固定版本、资金Key、预算和模型授权保持逐请求检查；不以隐藏UI代替授权，也不声称模型永远不会透露提示词。已按OWASP Authorization Cheat Sheet复核默认拒绝、逐请求授权和服务端校验，回归覆盖无草稿读取、operator/viewer差异、身份切换及禁止未发布运行，不宣称全量ASVS认证。 3000/3001均已更新最终前端；3000 worker关闭，3001仅本机固定模板模型可执行。新增Run3/4各扣500测试quota，Team钱包/Key剩98000，个人钱包未扣；MCP/Skill/scripts/runtime_ready保持false。本轮无外部模型请求，未改生产Go/数据库或重跑三库。原始证据仅在ignored `.local-tests/agent-platform/agent-experience/`；详见主计划P03-T07b。

P04-T02目录仓储延续当前会话验证和默认拒绝：每次以服务端AuthSessionIdentity锁定用户/会话/团队/工作区和当前成员，只允许活跃工作区mcp:manage管理员，跨工作区不可读写，撤权/会话撤销/工作区暂停立即生效。凭据引用只选元数据，同工作区、类型、精确主机和有效期必须匹配；成功发现记录凭据secret_version，旧发现不能越过旋转/撤销。工具描述和annotations均不授予权限，缺失/schema变化/endpoint变更失效且发布快照保留。JSON schema本地解析拒绝外部加载；结构合法URL不等于获准出站。本切片无新HTTP认证或CSRF入口，无外部网络请求，P04-T03实际DNS/dial/代理/重定向策略和T04连接器仍未完成。参照[OWASP ASVS 5.0.0](https://asvs.owasp.org/)、[Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)、[Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)的服务端会话有效性、资源范围和安全审计要求；已用真实三库覆盖当前角色降级、跨工作区、会话撤销、事务回滚和凭据撤销，不宣称完整ASVS认证。

P04-T03的出站边界已按[OWASP SSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html)和[MCP安全指南](https://modelcontextprotocol.io/docs/2025-11-25/tutorials/security/security_best_practices)实现：精确部署允许列表、实际连接绑定批准DNS结果、全部重定向拒绝及安全TLS。特殊地址以[IANA IPv4](https://www.iana.org/assignments/iana-ipv4-special-registry)与[IPv6](https://www.iana.org/assignments/iana-ipv6-special-registry)登记为参考，复用common并收紧NAT64/隧道/文档/非全局IPv6，云metadata和[Azure平台虚拟IP](https://learn.microsoft.com/en-us/azure/virtual-network/what-is-ip-address-168-63-129-16)不可由私网例外放行。开发回环例外必须在部署文件明确到host/port和单地址CIDR；生产public/private连接始终HTTPS，不能把客户勾选“内网”当授权。

客户端无环境代理/cookie、无TLS跳过验证、无HTTP升级/CONNECT；跨源和同源3xx都在读取Location前关闭。对分块长度、压缩、响应时限、空闲和共享并发有强制上限，取消和关闭都会释放资源；拒绝与网络错误仅保留固定码，不记录目标拓扑、原始headers/body或密钥。后续SDK错误包装与认证仍须单独映射验证，当前无新HTTP认证/会话、OAuth或凭据消耗入口，不宣称完整ASVS、私网网络隔离或远程工具执行验收。专项命令和实际范围见第07规范；模块回退不得使用无限制HTTP客户端。

P04-T04新增的MCP HTTP入口沿用现有显式Bearer管理会话/来源控制，不接受模型Key、PAT或Cookie降级。GET使用当前mcp:read，写和探测要求当前活跃工作区管理员mcp:manage；每次事务重验会话、成员及资源范围。API不接受secret或自定义headers；只消费同工作区、类型匹配、允许目标主机且未过期/撤销的加密凭据，捕获和消费均检查secret_version，网络之外完成SQL解密/使用审计，网络后再次复查。所有SDK请求经T03固定endpoint边界，不传播调用者会话或模型Token；401/403只映射固定认证失败，不取WWW-Authenticate中的资源文档，不启动OAuth。SDK/URL包装错误全部转为固定码，响应/audit均不保留上游正文、headers或instructions；广告schema/描述仍不构成执行授权。只有部署明确批准的开发回环例外允许HTTP虚构凭据，生产public/private仍须校验HTTPS。按OWASP ASVS 5.0.0及Authentication/Session Management的当前会话、服务端资源授权和安全审计要求执行了角色升降、会话撤销、跨租户、凭据撤销、并发fence与原子失败测试；不是完整ASVS认证。T05实际ToolInvoker、T06业务故障策略及T07页面仍未完成。


## 2026-11-16 Studio目录与成员搜索

目录查询以当前管理会话、个人所有权、活动团队成员关系及工作区授权约束SQL作用域，再计数/分页。目录只投影摘要，不返回工作流图、模型指令或成员敏感资料。成员搜索只在原成员管理权限锁定事实内返回当前团队的有效成员；真正添加继续走原写命令和审计，不跨越Team成员资格或计费边界。用户名参数按字面量匹配，未知/重复参数拒绝，响应禁止缓存，前端私有查询按用户和会话隔离。

沿用OWASP ASVS5.0与Authorization Cheat Sheet的默认拒绝、逐请求授权和最小权限原则；本地HTTP/三库验收覆盖匿名/模型Key拒绝、跨所有者过滤、团队退出、禁用成员与会话撤销。该范围验证不等于整站ASVS认证，未改变登录或凭据机制。


## 2026-11-16 智能体编写、对话入口与个人付费

管理会话支持使用本人个人 Key 运行团队工作区资源，费用只从个人钱包扣除。资源 Team/Workspace 保持原归属；v2 执行快照可选 personal_funding:true 固定付款范围，签名 capability、逐次 Token 检查、ledger、重放、结算和清理都按同一范围核对。缺少该标记的历史团队执行及显式同团队 Key 保持原付款路径，公开 Token grant 不扩大。余额不足不切换钱包，Key 归属变化不能改变已受理请求的付款人。

新增 instruction-runs 管理接口复用 debug Run 的事务准入、固定版本、Worker/Broker、正常计量及观察/取消能力，独立 run.instructions 幂等空间；未知受理只允许手动恢复同一请求，不自动 POST 重放。

本次权限复核依据 [OWASP Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)、[Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) 与 [Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) 指南的服务端授权、默认拒绝、每次请求重验和秘密最小暴露原则；ASVS 当前稳定版为 5.0.0，本轮不作整体合规认证。匿名、其他人 Key、错误团队 Key、资金归属变更、撤权与版本冲突有定向覆盖，客户端偏好不作为授权依据。


## 2026-11-16 个人 Key、对话流程与基础模型知识问答

知识问答服务端通过当前管理会话检查知识库属于当前工作区及编辑权限，按本人user_id、team_id=0读取真实个人Token，复用普通TokenAuth策略。客户端不读取或发送Key密钥。正文上限32 KiB；当前UI设置max_tokens=2048。流式响应no-store，无自动上游重试。已发出的请求不会持续重验撤权，浏览器会话变化会中止读取；来源引用正确性仍需用户核查。个人订阅规则保持既有relay行为，workspace不能切换到团队钱包。


## 2026-11-16 当前规则：个人钱包按模型用量计费

最终固定构建的前端回归共10文件125项通过（零失败/跳过），包含合并后的知识库与对话界面；typecheck、定向lint、Go vet和Go构建通过。3000/3001已更新为account-wallet，5个页面及每页9个关联资源hash核对一致，未登录的Agent/RAG执行请求返回401。交付清单为ignored studio/account-wallet-delivery.json；候选SHA256为dee5628d4e0f39761be2f5eb0413e1924dd58ce82aabb22285acc2dea65df6d0。

复现入口：python .local-tests/agent-platform/run-account-wallet-matrix.py；RAG使用python .local-tests/agent-platform/rag-relay/run-local-matrix.py；固定前端检查使用python .local-tests/agent-platform/studio/test-account-wallet-frozen.py。均使用本地隔离环境，远端仅运行应用。

根据最新产品要求，智能体、工作流、AI 编写指令、文档提炼和 RAG 对话统一使用发起人的个人钱包，无需设置或选择 API Key。工作区只控制资源归属和权限；团队钱包、订阅额度不参与此新路径。前端不再查询默认 Key，不读取此前保存的 Key 偏好，个人设置提供钱包入口。模型选择和模型本身的执行能力限制仍保留。

管理会话省略 funding_token_id 时，由服务器构建 schema_version=3 的账号钱包执行快照，绑定真实用户、资源与租约；内部 funding token 为 0，不创建隐藏 Key，结算中的 Token 状态为 not_applicable。历史 v1/v2 快照及显式旧 Token 请求按原有鉴权和结算规则运行。公开模型 Key 不能开启账号钱包模式。工作流每个模型节点继承同一发起人钱包，独立按该节点模型结算，既有重放保护不变。

RAG 仅需有效管理会话及知识库权限，直接调用基础模型，沿用现有模型定价、钱包预扣、结算和退款，不再需要 X-AIToken-Id。模型选择位于输入区发送按钮左侧。没有检索命中不调用模型；断流不自动重发、不保证退款。普通 /v1 API 和游乐场保留原有 Key、订阅与团队计费规则。

本地验收：Agent/工作流与 RAG 两套矩阵在 SQLite 3.50.4、MySQL 26.7.0、PostgreSQL 18.6 的 fresh/upgrade 均通过，源码 hash 一致、隔离实例正常退出；覆盖无任何 Key、个人钱包扣费、订阅/团队余额不变、多模型工作流、幂等重放、余额不足和鉴权拒绝，RAG 另覆盖流式、失败退款与旧 API 兼容。前端本轮 101 项 Agent/工作流及 18 项 RAG 测试通过。证据分别为 ignored account-wallet-matrix-e7d06b53be/summary.json、rag-relay/matrix-wallet-9b02da9c8e/summary.json 和 studio/account-wallet-ui-final.json。没有调用付费供应商、没有远端测试数据或 schema 变更，不代表最低数据库版本验收。

现有 Agent 执行预算证明仍仅支持 fixed 价格表达式，本轮未扩大可运行模型范围；RAG 使用普通 relay 的模型计费范围。runtime_ready 仍为 false。以下历史 Key 选择规范保留作变更记录，当前入口以本节为准。
