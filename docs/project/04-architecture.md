# 04 总体架构与前后端开发规范

## 资源目录与执行集成

`pkg/agentresources`保留随程序发布的官方目录和无副作用文本操作；`model/agent_resource.go`负责用户资源、当前管理会话与所有权检查；`service/agentresource`负责公开 DTO、内容规范化及目录合并；`controller/agent_resource.go`装配公共只读与管理写接口。公开目录独立于模型执行就绪，管理接口复用既有会话鉴权与 Agent 平台开关，不新增认证通道。

Agent 的 Skill 校验通过资源解析端口读取当前可用资源，发布快照冻结正文。工作流内部冻结 ToolSteps，客户端不能提交该内部字段。模型执行代理和工作流执行器再次检查实时资源权限，不能仅依赖前端选项或历史发布权限。前端库页面采用服务端分页，选择器按需加载下一页；查询以用户/会话/工作区隔离，失效或请求失败时不继续显示私有选项。

## 2026-11-16 数据集领域切片

新增controller/dataset控制浏览器协议，service/dataset定义校验、解析与窄Repository端口，repository/dataset适配既有SQL及工作区授权。ds表拥有数据集写入权威，不使用Run、Agent产物或账单表替代导入。当前同步文本导入在单SQL事务中写入版本、原文、资产计数和审计/幂等收据；无磁盘临时文件、出站抓取或后台任务。前端features/datasets复用管理会话围栏、公共布局/确认弹窗/状态/表格/分页，独立数据集产品头部，/dataset-center为受保护真实管理入口。公开样本为随构建分发的正式内容资产，导入仍经过同一服务端校验。

## 2026-11-15 个人执行与工作流画布增量

新增 service/agentworkflow 调度既有 Run application/repository，controller 仅投影管理接口。模型请求仍经过 mTLS broker、原 relay 与账本，不另建调用/收费路径。React Flow 共享 Canvas/Node 用于可编辑图；运行视图使用真实子 Run 输出，Node inspector 用于模型/任务配置。模型覆盖发布为独立 Agent 配置版本，保持可复用 Agent 的当前指针与草稿。

## 1. 适用范围与事实边界

本规范落实已确认开发计划第 2、3、6–8 章，不修改计划的业务范围、任务依赖或阶段出口。产品边界见 [产品范围](01-product-scope.md)，执行语义见 [Agent 运行规范](02-agent-runtime.md)，集成与调度见 [适配器与任务规范](03-adapters-and-jobs.md)。

下文代码路径均相对于实际 Git 仓库 `new-api/`。目录存在、配置开启、类型可编译均不能单独证明业务功能已经实现。

| 领域 | 当前工程依据 | 开发约束 |
| --- | --- | --- |
| 后端 | 根 `go.mod` 声明 Go 1.26，使用 Gin、GORM | 复用现有启动、身份、网关与管理接口 |
| 独立模块 | `relaykit/go.mod` 为 Go 1.25.1；`tokenkit/go.mod` 为 Go 1.26 | 分别保持独立构建，不能依赖根模块启动注入才能编译 |
| 前端 | React 19、TypeScript、Rsbuild 2、Bun | 安装版本由 `web/bun.lock` 固定，脚本以 `web/package.json` 为准 |
| 前端基础 | TanStack Router/Query/Table、Zustand、Base UI、Tailwind CSS 4 | 扩展已有工程，不另建一套路由、组件或状态框架 |
| Agent 最小基础 | `setting/agent_setting/`、`service/agent/`、`types/agent/`、能力探测接口 | 当前是开关、内部上下文及只读探测，不是运行引擎 |
| 运行适配基础 | 根`go.mod`固定Eino `v0.9.22`与官方MCP Go SDK `v1.8.0` | 仅内部单步骤适配及本地协议PoC；完整Run引擎与真实连接仍按后续阶段实现 |

当前`service/agent/capabilities.go`仍固定返回`runtime_ready:false`。前端`features/agent-platform/`提供受动态开关控制的顶层入口和独立工作台页面壳；`service/agentexecution/`提供显式构造的Eino单步骤适配器与内部窄接口。P03-T03提供独立worker、持久化租约及排空，P03-T04提供默认关闭的内部模型broker，P03-T05提供显式配置的固定版本文本执行器。正式Run准入、查询/事件和取消已在P03接入；P04-T04新增MCP连接测试与发现，实际工具调用、检查点、技能和沙箱继续按后续计划实现。

## 2. 模块化单体与进程边界

保留一个模块化单体代码基线，按负载与信任边界拆分运行角色；首期不先拆全部微服务，不整体重写 relay、认证或旧数据库模型。

| 角色 | 应承担的工作 | 必须隔离的工作 |
| --- | --- | --- |
| API / 控制面 | 认证授权、资源管理、发布、Run 受理、查询、事件读取、既有模型网关 | 不在 HTTP handler 内等待整个 Agent 完成 |
| Agent Worker | 领取 Run、执行步骤、保存事件与检查点、调用受控适配器 | 不把客户脚本加载到 Go 宿主，不接收完整父 Token |
| Sandbox | 执行获准脚本，读写分配的临时目录，返回受限产物 | 不访问主数据库、宿主 Docker socket、平台配置或任意网络 |
| 调度扫描器 | 计算到期触发，通过事务创建 fire、Run 和 outbox | 不直接执行 Agent，不把每次扫描当作一次新触发 |

API 与 Worker 复用同版本代码和镜像。默认启动原API/网关，`newapi worker`进入独立worker路径；既有 master/slave 节点选项不代表 Agent 角色。
开发组合角色只能用于明确受限的本地调试；生产 Worker 单独配置资源，客户脚本必须进入合格沙箱。
各角色退出时先停止新准入或新领取，再处理可安全完成的步骤，保存恢复信息；停止新任务与取消已运行任务是两个不同动作。

业务数据库保存资源、状态、租约、事件及事务事实；Redis 负责唤醒、限流和短期缓存，丢失后可由数据库扫描恢复。
对象存储负责技能文件和大体积产物；独立分析日志库不能承担 Run 抢占、业务事务或唯一性约束。
worker以`model.OpenAgentWorkerDB`只验证已有主库结构，不调用`InitResources`、`InitDB`、`AutoMigrate`或账号初始化，不连接独立日志库，不启动网关HTTP、缓存同步、钱包/订阅维护及系统任务。SQLite必须已有文件，以`mode=rw`打开，缺库或缺列直接失败。API保留现有迁移路径；这不表示独立迁移角色已交付。
持久化细则见 [数据库规范](05-database.md)，身份、凭据与沙箱约束见 [安全与权限](06-security-and-permissions.md)。

## 3. 目录职责与依赖方向

当前迁移期依赖为 `router → controller → service/<domain> → model`。v1.21按用户要求增加R01–R08领域分层设计：新建或明确迁移的领域采用`controller/<domain> → service/<domain>/application → domain`；application定义窄端口，repository适配旧model/GORM，由bootstrap显式注入。跨领域由上层用例编排，避免service循环依赖。
具体所有权、目录、事务样板与迁移批次见[模块分层与渐进迁移设计](10-模块分层与渐进迁移设计.md)。按明确R任务切片实施，不借导航任务一次性搬迁全仓。旧领域在完成迁移前保持既有结构，拆层不改变既有协议或表名。

| 位置 | 职责与边界 | 当前状态 |
| --- | --- | --- |
| `router/`、`middleware/` | 注册路径、接入鉴权与功能 gate；不实现领域事务 | Agent gate及工作区guard已接入；P01-T03两个只读GET及P01-T04三个写入口复用UserAuth并限定管理会话，默认总开关关闭 |
| `controller/agent*.go` | 请求解析、调用 service、HTTP 状态和响应封装 | 当前有能力探测及工作区读写生命周期的严格解析和白名单DTO转换，其他按任务扩展 |
| `dto/`、`types/agent/` | 边界 DTO、Agent 错误 wire 类型 | 已有；Agent 类型保持根模块叶子依赖 |
| `model/agent*.go` | 持久化实体及带归属条件的数据库操作 | 已有工作区、成员、Key 授权及个人工作区存储；P02-T01 增加 Agent 定义和不可变版本仓储。仓储归属约束与 `AgentScope` 均不替代服务端身份和动作授权 |
| `service/agent/` | 工作区访问、读写与授权；Agent草稿校验兼容入口 | `ValidateAgentConfig`绑定可信管理会话，适配实时工作区、模型策略和网关限额，不注册客户草稿或发布接口 |
| `service/agentdefinition/application/` | 定义用例；分设元数据/历史读取、配置策略、草稿、发布及生命周期事务端口 | 配置校验、定义与release历史、草稿读写、发布、恢复、切换、启停和归档；共享快照结构与摘要校验，不直接依赖GORM、HTTP或relay包 |
| `controller/agentdefinition/`、`repository/agentdefinition/` | 定义、版本内容及生命周期的HTTP白名单与model适配 | 绑定可信管理会话，读SQL限制实时可见范围和内容权，写复用工作区事务与审计投影。两类revision按命令分开；发布指针与历史内容分别变更，版本快照不可覆盖 |
| `service/agentrun/application/`、`repository/agentrun/` | Run元数据创建、预算准备端口与主库适配 | P02-T08复用事务锁及Run/收据/v8审计；P02-T09预算只读准备通过可信事实、严格报价与host输出校验端口，不直接依赖GORM/HTTP/relay，不装配执行或修改RunCreate准入 |
| `service/agentrun/domain/` | 纯预算领域规则 | 限额交集、仅下调覆盖、费用/资金/次数/步骤/时间边界；无数据库、网关请求、扣费或派发 |
| `service/agent/run_budget.go`、`types/agent/model_call.go` | host边界与调用关联投影 | host复用现有输出上限，避免复制relay常量；DTO仅校验内部身份、真实scope/版本/价格关联和确认用量形状，不能作为授权/结算收据 |
| `service/agentexecution/` | 单步骤适配及未来Run、状态机、租约与恢复 | 当前仅P00-T08的单步接口/Eino适配；持久化执行及恢复仍规划 |
| `service/skill/`、`service/mcp/` | 技能包与工具连接适配 | 规划，不把供应商任务插件当客户 Skills |
| `service/agentartifact/` | 产物存储、授权读取、清理 | 规划，不把既有禁用存储实现称为可用 |
| `service/authz/` | 扩展资源动作及现有权限框架 | 已有，工作区归属仍需显式实现 |
| `controller/agentcredential/`、`service/agentcredential/application/`、`repository/agentcredential/`、`service/agentcredential/vault/` | P04-T01凭据元数据、创建/轮换/撤销、事务端口及独立加密适配 | API-077至081只绑定可信管理会话，仓储复用主库事实锁和事务审计；application不依赖GORM/HTTP，vault独占密钥加载与认证加密。API启动在有效Option加载后检查密钥配置；worker的MCP绑定与秘密消费尚未装配 |
| `web/src/features/agent-platform/` | 能力查询、独立工作台及工作区管理 | 团队与个人工作区、成员及深链接；公共可用性临时失败时隐藏已授权页面并保留表单，显式关闭或身份变化卸载 |
| `web/src/features/agent-platform/agents/` | Agent列表、创建、草稿编辑、类型契约、查询与表单 | P02-T06/T07在现有feature内复用会话隔离、读写传输和通用业务控件；非嵌套工作区子路由承载列表、编辑和版本历史。release-api/release-schemas处理发布与生命周期契约，release-diff比较规范配置字段，页面和弹窗只编排授权及操作状态；草稿、版本正文、发布请求和原因只在组件内存保留，不落本地持久存储 |
| `web/src/features/skills/`、`mcp/`、`agent-runs/` | 后续领域页面、表单和交互 | 规划，避免提前创建空壳 |

独立 Worker 入口与单二进制角色只能按冻结方案选择，不能同时维护两套无必要的启动装配。
`relaykit/` 只承担协议 DTO 与转换；传输、认证、数据库、结算留在宿主。`tokenkit/` 只承担 token 计数及估算，不依赖根模块或 `relaykit/`。
Agent 的 Run、事件、错误和检查点契约归平台所有，不直接暴露 Eino、MCP SDK 或供应商内部类型。

## 4. 后端实现规则

下列service/model规则继续约束未迁移领域；已迁领域通过窄事务端口维持相同的业务原子性，application不直接接收GORM或Gin。不得为了符合新目录把实时授权移到事务外、引入双写或绕过原幂等审计。

- controller 只处理边界解析、身份上下文、服务调用与响应，不持有长事务，不启动脱离生命周期的 goroutine。
- service 定义业务操作及事务边界；model 负责可复用的持久化操作，不从 model 反向调用 controller 或 HTTP 层。
- 请求 DTO、响应 DTO 与 ORM 模型分开；返回字段显式选择，禁止直接序列化包含凭据或内部上下文的模型。
- `model.AgentScope` 的 TeamID / WorkspaceID 不是授权证明；只能在真实身份和资源校验后绑定到请求上下文。
- `service/agent.RequestContext` 的内部字段保持 `json:"-"`；禁止从客户端 body 反序列化授权作用域。
- 根模块 JSON 编解码使用 `common.Marshal`、`Unmarshal`、`UnmarshalJsonStr`、`DecodeJson` 等现有包装。
- 业务代码不得直接用 `encoding/json` 编解码；`json.RawMessage` 等类型可以引用，codec 实现保持集中。
- `relaykit/` 使用其 `kitutil` JSON 包装，不能为了复用导入宿主 `common`。
- 优先提前返回和清晰分支；避免深层嵌套、只有单个调用且没有稳定业务含义的机械包装函数。
- 新代码使用 `any`；适合时采用 `strings.Cut`、`slices.Contains`、`maps.Copy` 等标准能力，不能改变空值、顺序或复制语义。
- 按所在模块声明的 Go 版本选择语言和标准库能力；不能因根模块支持更高版本而破坏独立模块。
- 修改后执行 `gofmt`，移除未使用导入；并发辅助 API 的替换必须保持原有退出、错误和 panic 处理语义。
- 对须区分“未提供”和 `0` / `false` 的可选字段使用指针及合适的 JSON tag，特别是需转发上游的请求参数。
- 不通过返回空数组、固定成功或假 Repository 证明模块完成；尚未实现的能力明确关闭或返回相应错误。

数据库兼容、条件更新和事务规范以 [数据库规范](05-database.md) 为准；涉及现有账务实现时先读 `.agents/rules/billing.md`，不能因 Agent 接入另建绕过网关的结算路径。

## 5. 新 Agent API 的冻结契约

新增资源遵守开发计划第 6 章与 `.agents/agent-platform/contracts/v1/`；现有模型协议和旧管理接口继续保持兼容，不实施全站响应格式迁移。

| 类别 | 前缀与身份 | 实现约束 |
| --- | --- | --- |
| 浏览器管理 | `/api/agent-platform/workspaces` 及工作区子路径；现有会话 | 每次检查工作区与具体资源归属 |
| 客户运行 | `/v1/agents/:agent_id/runs`、`/v1/agent-runs/:run_id`；模型 Token | 新 grant 默认拒绝，不能将 PAT 或旧 Key 自动升级为 Agent 权限 |
| 全局探测 | GET `/api/agent-platform/capabilities` | 只返回全局有效开关及就绪，不返回工作区权限 |
| 内部调用 | 受保护内部入口；服务身份及短期 Run 凭据 | 不信任客户端指定租户或伪造内部请求头 |

JSON 响应保留 `success/message/data`，新接口增加稳定的 `code/request_id`；不能照搬其他项目仅 `code/message/data` 的 `Result<T>`。
成功 `code` 按具体冻结接口使用：当前能力探测为 `OK`，计划中的异步 Run 受理为 `ACCEPTED`；错误使用冻结的 `AG_*` 等业务码。HTTP 状态按创建 201、异步受理 202、校验 400、认证 401、权限 403、不可见 404、冲突 409 等语义返回，不把所有成功响应统一重写为 `OK`。
错误 `data` 按契约包含 `field_errors` 和 `retryable`，空字段错误为 `[]`；内部异常、SQL、密钥和绝对文件路径不得透出。
客户端分支按 `code` 判断，不能匹配中文 message；错误信息说明可采取的动作，不能把暂时不可用显示为执行成功。

- ID 在 Go 内部使用有边界的整数，在 JSON、URL、前端状态和事件中使用十进制字符串；先验格式，再验范围。
- 新 Agent API 时间使用 UTC Unix 毫秒；大额计量字段使用十进制字符串，小范围页码、限制和 revision 使用数字。
- 新列表参数为 `page/page_size`，默认 1/20，每页 1–100；返回 `items/total/page/page_size`，空列表必须为 `items:[]`。
- 旧 `common.GetPageQuery` 使用 `p`，不得直接复用后宣称支持新参数；新命名空间提供明确解析或局部适配。
- 排序字段使用白名单，默认 `created_at desc,id desc`；事件使用有界 `after_seq/limit` 游标，不用深页轮询追尾。
- 修改草稿和配置携带 `expected_revision`；条件更新冲突返回 409，不静默覆盖其他操作者的修改。
- 有副作用的创建、发布、导入和审批等按计划要求 `Idempotency-Key`，摘要包含实际资源目标和有效主体；同键不同请求拒绝。
- 首个冻结的纯文本 Run body 只接受 `input`、可选 `version_id`、`limits`、非秘密 `metadata`；会话等字段按后续阶段另行启用，不接受客户端覆盖工作区、发起人或 caller/funding Token。
- 预算字段只有 `limits`，不增加 `budget` 兼容别名；不将示例 `context` 作为公开请求字段。
- 未知 Run 状态不得视为成功；未知事件类型及未来可选响应字段可按兼容规则忽略，不能据此改变状态。
- JSON、字段、序列化 TEXT 和文件各自执行服务端大小限制；超限明确拒绝或按已实现产物能力处理，不静默截断业务内容。

P01-T03的`GET /api/agent-platform/workspaces`和`GET /api/agent-platform/workspaces/:workspace_id`使用公共ID、分页和固定错误工具；详情不接受查询参数，列表只接受单值`page/page_size/sort/q`，畸形编码、重复及未知参数拒绝。名称筛选`q`修剪空白后按区分大小写的字面子串匹配，最多128个Unicode字符及512个UTF-8字节；`%/_/!`和反斜线均无通配含义。

工作区响应只暴露冻结Schema字段；ID为字符串，时间、revision及分页数字遵守JavaScript安全整数边界，空列表带明确`empty_reason`。`effective_permissions`由实时角色与状态计算，仅包含不需要附加资源条件的工作区层动作，不是后续执行授权。两入口均`Cache-Control: no-store`，错误保持固定安全wire；只读接口注册不表示写入、私密资源读取或运行API已完成。

P01-T04另注册创建、编辑和归档三个管理写接口，复用同一typed管理会话和默认关闭的平台gate；明确登记session-only。新增严格JSON对象codec由显式调用启用，不改变旧解码器；请求限1MiB，仅JSON/无压缩，拒重复解码键、未知/大小写变体、null、非法Unicode和拼接文档。revision按原整数词法校验，禁止浮点中转。

创建返回201不可变创建收据，归档返回200不可变归档收据，编辑复用工作区详情DTO；客户端按授权GET刷新当前资源状态。两个POST要求单值可见ASCII幂等Key，只存摘要并发布到期时间响应头；过期记录当前保留，不复用为新操作。每次重放仍实时检查会话、租户和管理权，不能从响应缓存绕过撤权。精确字段与状态见计划6.3.1及独立workspace-writes契约。

## 6. Context、并发与失败传播

- HTTP 进入 service 的短操作传递 `c.Request.Context()`；数据库、HTTP、工具调用和流读取继续传递取消与截止时间。
- Run 受理完成后由持久化任务驱动执行，不把浏览器请求 Context 留给后台长任务；Worker 使用受 Run 截止、进程退出和租约约束的独立生命周期。
- 并发按进程、团队、工作区和会话限额约束；使用有界队列或信号量，禁止按输入长度无上限创建 goroutine。
- 不在持有数据库事务或全局锁时等待模型、MCP、用户审批或网络重试；把外部调用与可恢复状态转换分开。
- 所有外部调用设置连接、读取或整体截止；重试有次数上限、退避和明确适用错误，不无限循环。
- HTTP 超时或取消不证明外部操作未生效；结果未知的写操作进入查询、对账或人工恢复，不直接重放。
- fan-out 操作必须聚合错误、取消剩余无效工作、回收资源；后台 goroutine 的退出路径必须可验证。
- SSE 断线只终止当前订阅，不默认取消 Run；恢复从已持久化事件游标继续，状态与事件顺序按运行规范校验。

现有系统维护任务与客户 Run 保持独立队列和状态；具体租约、fencing、恢复及幂等规则见 [Agent 运行规范](02-agent-runtime.md) 和 [适配器与任务规范](03-adapters-and-jobs.md)。

## 7. 前端模块、路由与组件复用

- 业务代码放 `web/src/features/<feature>/`，按需组织 `components/`、`hooks/`、`lib/`、`api.ts`、`types.ts`；不为目录形式创建空文件。
- 路由放 `web/src/routes/`，使用 TanStack Router 的路由声明、搜索参数校验、导航与错误边界；保持构建生成的路由信息一致。
- 工作台浏览器路由 `/agent-platform/**` 独立于控制台布局，复用站点头部、现有会话与登录回跳。工作台侧栏复用控制台的侧栏组件，使用自己的导航；窄屏以抽屉展示。根地址、工作区首页与带工作区 ID 的深链接保持兼容。
- 工作台入口在共享顶部导航的“模型广场”之后；公共头部、控制台头部、桌面及移动端共用排序和可见性逻辑。能力未验证、关闭或失败时隐藏入口；登录后的直接访问保留地址并在独立页面展示状态。
- 页面权限和导航能力探测用于交互控制，服务端授权始终执行；全局 capabilities 不能替代工作区权限查询。
- P01-T05 的成员管理通过既有工作区管理会话链，服务从主库按 actor、Team、工作区和目标当前事实授权；成员列表、写操作和拒绝审计接入 API，页面仍由 P01-T08 实现。运行域接入后，在后续受控副作用前复用实时授权判定。
- P01-T06 同工作区管理链注册 `token-grants` 查看、创建、撤销接口；模型 `TokenAuth` 提供只含内部身份和凭据摘要的类型值给独立解析器。当前解析只返回工作区 scope 判定，无生产 Run 路由，模型网关及账务仍走既有链路。
- P01-T07 同一管理链追加显式续发和权限摘要；后续运行域保存服务端确定的 `grant_id/revision`，受控操作前复查同一代次，不能从当前同 ID 授权自动继承新代次。
- 服务端数据交给 TanStack Query；临时组件状态放本地，跨页面客户端状态才放 Zustand，不在多个 store 复制同一查询结果。
- Workspace 相关 Query key 包含 workspace、资源及必要权限版本；切换工作区或退出时取消过期请求并清理不再可见的数据。
- 表单优先 React Hook Form + Zod，类型检查边界值和可选字段；服务端校验仍是最终约束。
- TypeScript 优先明确类型和 `unknown`，类型导入使用 `import type`；避免 `any`、多层三元表达式与不必要的 props 解构。
- 修改 UI 前按项目要求读取 `shadcn-ui` 技能，并检索现有组件、hooks 与实际调用例，确认可复用能力。

| 场景 | 必须先检查的公共入口 |
| --- | --- |
| 表格、搜索、分页、移动端列表 | `@/components/data-table` 的 README 和公开导出 |
| 通用弹窗布局 | `@/components/dialog` |
| 删除和危险确认 | `@/components/confirm-dialog`，复用 loading / disabled 行为 |
| 复制 | `@/components/copy-button`、`@/hooks/use-copy-to-clipboard` |
| 加载、空、错误 | `@/components/loading-state`、`empty-state`、`error-state` |
| 基础控件 | `@/components/ui/`，基于现有 Base UI 封装组合 |

复用顺序为业务封装、兼容扩展或组合、已有基础控件、确有缺口的新实现。只用了 Button 不代表已经复用确认、复制或表格行为；新实现需说明具体能力缺口。

## 8. 请求、错误与交互状态

- 复用 `@/lib/api` 导出的统一 `api`，不要在业务模块另建 axios 实例或重复实现会话刷新。
- API 函数先处理 `success:false`，使用 `requireServerSuccess` 或保留 cause 的 `createServerError`，再解析所需 DTO。
- `requireServerSuccess` 只检查业务失败，不替代响应 Schema 验证；公开能力探测已使用 Zod，新增严格契约边界同样验证必需字段。
- Query / Mutation 使用共享 `createAppQueryClient`；普通请求拦截器不重复弹业务错误，最终失败统一交给 `handleServerError`。
- 自定义 Mutation `onError` 接管字段和提示；自行展示时使用既有去重机制，必要时设 `meta.errorToast:false`，避免同一错误多次 Toast。
- 认证异常保持现有安全消息和一次性授权不重放约束；不要解开 `AuthOperationError` 暴露被屏蔽的细节。
- 查询可重试，写操作仅在幂等及结果证据允许时重试；不能因为全局 Query 有默认 retry 就让领域错误无限尝试。
- 传递 `AbortSignal`，页面切换时取消过期查询；现有 GET 去重不区分 signal，需要独立取消语义时使用 `disableDuplicate` 并验证调用者互不干扰。
- 请求等待、首次加载、后台刷新、空列表、无权限、失败和成功分别呈现；后台刷新失败时可保留已有数据并说明陈旧状态。
- 提交期间禁止重复操作，失败保留用户输入；revision 冲突提供刷新和合并入口，不自动覆盖草稿。
- 流式 Run 视图分开显示连接状态和业务状态；不能把 SSE 断开当失败，也不能只因文本输出结束就标记成功。
- 不记录完整 Axios 错误对象、请求头或敏感请求体；仅输出必要的脱敏诊断和 request_id。

## 9. 国际化、格式化与可访问性

前端当前语言资源为 `web/src/i18n/locales/{en,zh,zh-TW,fr,ru,ja,vi}.json`，在 `translation` 下使用英文原文扁平键，例如 `t('Create agent')`。不按旧层级键示例新增另一套 `dashboard.overview.title` 命名体系。
当前 `web/src/i18n/config.ts` 的实际 fallback 为 `en`；界面语言码为 `zhCN` / `zhTW`，资源文件名和合法 Intl 标签与它们不同。

- React 组件用 `useTranslation()` 订阅语言变化；常量保存翻译键，展示时调用 `t()`，不能在模块初始化时固定翻译结果。
- 动态标签使用统一 `labelKey` 约定；扫描不到的键登记到 `static-keys.ts`，运行 `bun run i18n:sync` 并检查资源变更。
- 普通数值使用 `formatNumber` / `formatCompactNumber`；界面语言必须经 `toIntlLocale` 后进入 Intl 或 locale 格式化参数。
- 金额沿用现有货币显示工具；新 Agent 的大整数计量字符串不能先强转 Number 丢精度，适配能力不足时先补明确边界。
- `formatTimestampToDate` 和相对时间函数默认按秒处理；显示新 Agent 毫秒时间时显式传 `milliseconds`，禁止重复乘除 1000。
- 样式以 Tailwind 与 `cn()` 为主，颜色复用语义 token 和主题变量；采用移动优先布局，长文本、窄屏和大列表有明确溢出策略。
- 生产路由沿用 Rsbuild 的按路由分包；重型画布和图表按需加载，避免把整个编辑器引入公共首屏包。
- 输入关联 label，图标按钮具备可访问名称，错误与字段关联；所有操作支持键盘，弹窗管理焦点及关闭后恢复。
- 加载、选中、展开和禁用状态同步语义属性；提示不只依赖颜色，正文对比度满足 WCAG 2.1 AA 要求。
- 功能未实现、能力关闭、无权限和数据为空使用不同文案，告诉用户下一步可执行动作；不暴露内部实现细节冒充业务解释。

## 10. 配置、构建与最小交付闭包

平台五项开关沿用 `agent_setting.enabled/worker_enabled/mcp_enabled/skills_enabled/scripts_enabled`，默认关闭；有效快照计算子功能依赖。开关不是授权，也不证明 Worker 在线。
配置变更按现有 Option 持久化及同步链路执行，多实例传播不保证瞬时完成；新参数先冻结名称、默认值、范围、重载与失败行为，再接入配置读取。
前端 Rsbuild 读取 `VITE_` 前缀环境变量，开发代理由 `VITE_REACT_APP_SERVER_URL` 控制；公开变量会进入前端产物，不能放密钥。
运行配置、依赖清单和锁文件一起评审，不在功能提交中无理由升级整套依赖；本地实际配置和生成产物按 [仓库内容管理](09-repository-hygiene.md) 处理。

| 工作目录 | 适用检查 |
| --- | --- |
| `web/` | `bun install --frozen-lockfile`、`bun run typecheck`、受影响文件 lint、`bun run build` |
| 仓库根目录 | 在真实前端构建完成后执行 `go vet ./...`、`go build ./...` |
| `relaykit/`、`tokenkit/` | 分别设置 `GOWORK=off`，执行 `go vet ./...`、`go build ./...` |
| 具备本地测试的工作区 | 按 [测试与验收](07-acceptance.md) 执行相关 Go / Vitest、契约、数据库与负向验证 |

根程序通过 `go:embed` 嵌入 `web/dist`；首次构建和 CI 均应先构建真实前端，不创建空 index.html 来替代交付资源。
当前公共 CI 只检查构建和静态分析；计划中的历史 CI 测试描述不能替代 [测试与验收](07-acceptance.md) 的本地门禁，零测试不等于通过。
每批交付包含完成该行为必要的契约、服务端实现、前端类型与状态、路由装配、配置、迁移及长期规范；互相依赖的文件不拆成不可构建的中间状态。
验证用例和夹具保留本地，执行摘要写交付说明或授权提交正文；不将报告、日志和截图塞入规范或源码目录。
提交前复核权限、兼容、取消、错误恢复与未实现部分，说明实际运行的检查和限制；提交组织及授权遵守 [Git 提交规范](08-git-commit.md)。

## P03-T01 Journal与运行通知的分层

`types/agent/run_journal.go`只定义内部scope、fence、pending意图、结果和唤醒引用；全部内部值不作为公共JSON。`service/agentrun/application/journal.go`定义journal/通知仓储与发布端口及显式投递用例，不依赖GORM、Gin或relay。`repository/agentrun/journal.go`负责主库事务和固定错误映射；`model/agent_run_journal.go`提供加入调用方事务的原子操作，拒绝基础连接，事务包装拒绝嵌套并仅重试确定已回滚的并发冲突。

`model/agent_run_step.go/agent_run_event.go`拥有结构与引用校验，`model/agent_run_delivery.go`拥有通知持久化、领取和回执fence。步骤逻辑键、事件双唯一、Run CAS及投递revision分别约束各自重复窗口，不用进程锁或缓存替代数据库事实。旧审计投影保留v1–v8 kind白名单，不消费运行通知；投递不持业务事务锁调用网络。当前未把内部port注册为Worker、HTTP或执行准入，后续接线仍需可信服务身份及实时资源授权。

## P03-T02 预算账本的分层与接线

`types/agent/run_ledger.go`定义内部预留意图、转换命令和结果，内部身份及金额不作为客户端JSON。`service/agentrun/application/ledger.go`定义账本仓储和`ModelCallLedgerAdmission`端口，先通过可信准入再调用仓储，重放同样需要准入；它不依赖GORM、Gin或relay。`repository/agentrun/ledger.go`适配主库事务及固定错误，`model/agent_run_ledger.go`在调用方事务内锁Run/Step，完成预留、调用状态及事件/outbox的原子CAS；三模型负责字段、初值与同域引用检查。

只读BudgetPreparation不是可复用准入或报价凭证。host将来须提供认证、实时资源/资金政策和可证明完整费用上界的适配器；本阶段不提供生产实现，nil保持关闭，不注册客户Run接口、Worker认领或模型传输。`MarkDispatched`记录意图而不调用外部服务；Run事件和通知继续复用Journal，未知提交只按原意图/稳定键核查，不盲重放。账本不反向调用网关Settle/Refund，usage的存储存在性也不证明可信生产来源或支付完成。

## P03-T03 worker装配与租约分层

独立入口为`main.go`的worker子命令及`agent_worker.go`；进入该分支后不会走API的初始化或维护启动。主库只验证启动由`model/agent_worker_database.go`提供，开关刷新只读白名单配置，不触发完整OptionMap的API副作用。API与worker不共享进程内goroutine生命周期。

Run租约收据位于`types/agent/run_lease.go`，应用循环位于`service/agentrun/application/worker.go`，SQL端口实现位于`repository/agentrun/worker.go`，数据库领取/续租/释放在`model/agent_run_lease.go`。应用层不依赖GORM；租约、槽位及事件保持同事务，测试执行器仅留本地。T03使用nil装配；模型传输和正式执行器的后续装配见P03-T04/T05，不为演示创建空成功运行。

## P03-T04 broker装配与网关接缝

`service/agentrun/application/model_broker.go`定义仓储、报价与完整relay窄端口并编排prepare/invoke；能力MAC编码独立于网关和GORM。`repository/agentrun/broker.go`适配主库实时授权、既有账本及可信收尾，`model/agent_model_broker.go`实现精确作用域、fencing和主库短事务；复用现有表，不增加第二个资金账本。`service/agentrun/gateway/http.go`只负责mTLS服务身份、严格私有传输及正文限制，`gateway/relay.go`重建干净请求并进入已有完整网关。application不导入Gin、controller、relay或GORM。

`agent_model_broker.go`在API宿主显式构造这些依赖；公开router和worker默认角色不挂载broker路由。`AGENT_BROKER_LISTEN`缺省为空，即完全不监听；启用时只接受loopback字面IP和1–65535端口。必须同时配置`AGENT_BROKER_TLS_CERT_FILE`、`AGENT_BROKER_TLS_KEY_FILE`、`AGENT_BROKER_CLIENT_CA_FILE`、`AGENT_BROKER_HMAC_KEY_FILE`及`AGENT_BROKER_WORKER_URI`。HMAC文件是独立的32–64字节受控随机主Key，不复用登录签名Key；服务端证书和私钥、专用客户端CA及精确`spiffe://<trust-domain>/agent-worker/<lease-owner>`身份均由部署环境提供。worker接此通道时必须显式设置匹配的worker ID与证书，不能拿随机owner冒用另一证书。

监听器使用TLS1.3、强制验证客户端证书、每请求重查叶证书时效，配置错误不降级为公开HTTP或仅自报Header。私有请求不经过公网CORS或通用访问日志；5秒读头/读体、16KiB Header、96KiB输入、35秒写回及30秒能力上限均有界。API退出同时停止该监听器；证书/CA或签名Key配置变更通过重启生效；签名Key轮换使旧能力失效，另一客户端证书不能继承原证书能力。仅更换服务端证书不等于撤销仍受原CA信任的客户端证书；撤销旧客户端身份须调整信任配置并关闭旧连接。当前不提供在线OCSP/CRL管理或跨主机worker部署承诺。

`service/agent_model_receipt.go`中的typed guard只能由内部新建Gin Context装配，普通请求没有该对象时沿用原行为。既有SettleBilling提供分项观察，消费日志增加可空真实ID返回接口，Token/Team非零额度SQL更新必须影响真实一行。内部渠道只执行一次，绑定Context并在响应解析前限读；错误和敏感词只记固定分类。相同进程内的付款观察不是跨进程原子结算证明；资金已提交而收尾失败仍按P06核账，不从日志反向补扣。

## P03-T05 文本执行器装配与端口

`application/text_runner.go`定义Start/Finish和TextModelClient窄端口，复用`agentexecution.NewEinoRuntime`执行固定单步骤；不导入Gin、GORM、controller或relay。`modelclient/client.go`仅负责受保护私有协议的HTTPS调用；`repository/agentrun/execution.go`适配短事务，`model/agent_text_execution.go`持有固定发布版本及原子结果/终态约束。复用既有表，不新增迁移或资金账本。进程内任务与收尾类型统一在`types/agent/text_execution.go`，字段全部`json:"-"`。

`agent_worker.go`和`agent_worker_model.go`是组合根。无客户端配置时沿用nil执行器待命；任一配置项存在时，必须同时提供`AGENT_WORKER_BROKER_URL`、`AGENT_WORKER_BROKER_CA_FILE`、`AGENT_WORKER_TLS_CERT_FILE`、`AGENT_WORKER_TLS_KEY_FILE`、`AGENT_WORKER_URI`及显式`AGENT_WORKER_ID`。URL须为带端口的HTTPS环回字面IP，证书URI须精确等于`spiffe://<trust-domain>/agent-worker/<owner>`且与broker允许身份一致。配置错误在打开数据库或领取前失败，不泄露路径、证书或底层错误。CA文件限1MiB，文件轮换需排空并重启。

worker只读打开已迁移主库并刷新平台开关，不启动HTTP、不初始化完整API配置或自动迁移。模型客户端使用专用TLS1.3 transport、指定服务端CA及主机名验证，禁止跳过验证、代理、重定向和透明重放；能力只保存在单次调用内存。Worker可选Terminal观察端口只读确认同scope/epoch的耐久终态，解决完成与续租竞争，不授予失效租约写入许可。正式客户准入归P03-T06，runtime_ready开通须通过P03后续闭环门禁。

## P03-T06 Run HTTP与读取分层

`controller/agentrun/`只解析严格HTTP请求、组装公开DTO及有界SSE传输，`dto/agentrun/`独立定义收据/元数据/结果/事件白名单。`application/admission.go`和`query.go`拥有规范化、幂等意图、限额与游标规则，通过窄仓储端口执行，不依赖Gin或GORM。`repository/agentrun/admission.go`绑定typed会话/模型Token并组织受理事务、版本和资金资格；`query.go`按实时角色/原caller投影内容和费用，每批事件再次鉴权。model负责不可变debug/执行摘要、同域引用、持久journal及数据库投影，不将ORM实体直接作为响应。

`router/agent-run-router.go`是组合根：管理读取独立于创建开关组，公开路由在CORS后、普通relay解压与分发前注册；公开创建复用TokenAuth，历史读取使用专门的主库凭据校验，二者都只接受Authorization Bearer。管理SSE精准排除API gzip，其余API压缩行为不变。新受理不增加后台goroutine或并行执行器；现有独立worker、mTLS broker、完整relay和唯一费用投影继续承担执行及结算。

HTTP契约以`.agents/agent-platform/contracts/v1/run-api.*`独立1.0.0描述；202是带run/events链接的最小不可变收据，不能与早期core内部完整snapshot样例混作同一HTTP响应。旧metadata入口继续不挂路由。取消、审批、工具、会话与财务恢复不因本批新路由而自动开放。

## P03-T07 运行前端分层

`features/agent-platform/runs/schemas.ts`定义严格DTO，`api.ts`承担会话围栏、受理/读取及当前Team资金Key的名称/ID投影；`lib/event-stream.ts`只处理单连接的有界SSE协议，重连和读取生命周期由`hooks/use-run-observation.ts`负责。`lib/run-input.ts`拒绝JSON重复键和无法无损发送的数字，不替用户静默改变输入。`hooks/use-run-admission.ts`持有本页的冻结幂等意图、未知受理恢复及安全时限，不负责页面布局或持久存储。

`components/`组合共享表格、复制、表单及状态组件，`pages.tsx`和薄路由负责导航与URL筛选；表格通过链接插槽解耦路由类型。草稿调试表单位于编辑表单外，固定已保存revision，发布模式固定明确version_id。运行详情与列表不依赖创建开关；工作台仅对精确历史路径保留Outlet，实时权限仍由Run API判断。窗口重新可见先读详情验权，私有查询按用户/sid/工作区/Run分组且gcTime=0，失权和错误清理旧输出；输入、输出及可用凭据不得写入浏览器存储。

费用只格式化已获授权的实际quota，状态决定已结算、已确认或待核账语义，不从预留或nullable字段推算最终费用。步骤和调用仅展示现有安全事件及计数；没有完整步骤/账本API时不能伪造参数、Token明细或可取消能力。

## P03-T08 运行控制分层

`application/control.go`校验理由并计算摘要，通过RunControlRepository执行取消；`controller/agentrun/control.go`处理严格HTTP边界，DTO只暴露当前状态小收据。`repository/agentrun/control.go`在当前身份与资源授权事务中组织模型CAS及取消审计；`service/agent/run_control.go`交集当前角色与Run归属，不从历史读取权限推导取消权。`model/agent_run_control.go`拥有queued停止、cancelling意图及有界SQL恢复，不依赖HTTP或模型网络调用。

worker的Control/Sweep窄端口由`repository/agentrun/worker.go`适配；原子游标仅用于进程内扫描公平性，不是权限或持久化任务身份。独立扫描循环与单槽执行生命周期分开，模型取消Context与收费收尾Context分开；停止时两者均有界并回收。沿用已有时间字段、状态、租约与预算账本，不新增迁移、并行钱包或自动模型重试。控制端口注册不等于UI已提供取消按钮，也不使runtime_ready变为true。

P04-T02新增service/agentmcp/application的CatalogRepository/CatalogTransaction窄端口、repository/agentmcp适配及model/agent_mcp*存储；T02当时未装配网络连接器；T04已接API，实际ToolInvoker仍未装配。仓储只在当前管理会话的短工作区事务中访问三表并提交mcp_catalog_audit；事务失败不会由适配器盲目重放。新增版本装配内部冻结MCP快照，现有客户配置仍拒绝非空tool_bindings，不能借存储函数绕过后续发布/执行授权。具体三库验证见P04-T02与第07规范。

P04-T03的网络适配位于service/agentmcp/outbound，不依赖GORM、Option、账单或SDK类型；固定endpoint transport持有不可变部署Policy、真实DNS/IP拨号、TLS与响应预算。T04组合根负责受控文件加载并共享Policy，MCP SDK只获得此RoundTripper；禁止失败时使用DefaultClient或共享渠道HTTP客户端降级。T03当时未装入主程序；T04已接入主程序和工作区API，worker实际工具调用仍关闭。

P04-T04补齐controller/agentmcp的9条真实管理入口、application的先授权/解密/远程探测/再授权提交流程及connector官方SDK适配。组合根main在有效Option之后加载部署出站文件，router按当前会话构造仓储和凭据消费者；不把SDK或GORM穿透公开DTO。管理写要求当前活跃工作区mcp:manage，目录读要求当前mcp:read，读取事务若调用写方法仍整笔回滚。工作区锁只跨本地校验和短事务，不能跨HTTP；成功目录、mcp_catalog_audit和幂等收据共同提交。远程SDK已接入API，worker、Eino工具授权、正式tool_bindings配置和前端连接页仍待后续任务。
