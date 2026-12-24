# Task plugin API v1

Task plugins are single-file synchronous ECMAScript modules. The plugin contract
is currently unreleased; [`v1.schema.json`](./v1.schema.json) and
[`v1.d.ts`](./v1.d.ts) are the authoritative v1 contract.

## Contract and lifecycle

Every plugin exports `meta`, `buildSubmitRequest`, `parseSubmitResponse`, and
`parseTaskResult`. A `per_task` plugin also exports `buildQueryRequest`; a
`batch` plugin exports `buildBatchQueryRequest` and `parseBatchResult`.
`meta.author.name` is required and `meta.author.url`, when present, must be an
absolute HTTP(S) URL. This is self-declared attribution; a future marketplace's
verified publisher identity is a separate host-owned record.
Plugins may declare authenticated vendor-native `meta.routes` and claim
host-owned names through `meta.protocols`. Submit and dynamic routes name a
`native` decoder and presenter; query routes name only a presenter. Protocol
bindings are registered once by the host registry, and protocol decoders receive
the host-parsed `body` union plus the pinned model. Shared protocol hooks are
synchronous transformations; Go owns connections and wire framing.

The host selects a channel, invokes the request-building hook, validates the
returned URL against the channel host, performs HTTP, and gives the decoded
response to the matching parse hook. It owns persistence, retries, polling,
billing, and settlement. Plugins only transform data and report usage facts.
See [v1.d.ts](./v1.d.ts) for signatures and
[v1.schema.json](./v1.schema.json) for machine-readable shapes.

Plugins that expose task outputs export `listArtifacts(task)` and
`buildContentRequest(ctx)` together. Artifacts are projected on explicit reads
from persisted `Task.Data`; they are never stored as a second source of truth.
The list contains only stable `key`, `type`, and optional `mimeType` fields.
The content hook receives the selected key, raw decoded task data, the explicit
private upstream task id, the producer plugin version, channel authentication,
and a safe client Range/conditional-header subset. Its URL and headers exist
only for that proxy request.

When a Responses observation reaches persisted `SUCCESS`, the host also runs
the pinned plugin's `listArtifacts` and injects a read-only
`ctx.artifacts[key] = {key, type, mimeType?, url}` map into `renderEvents` or
`renderFinal`. Each `url` is a long-lived host-signed capability URL, never the
provider URL from `Task.Data`. Nonterminal and failed tasks receive no artifact
map. Capability construction or rendering failure fails only that Responses
observation; it cannot change the task, billing settlement, or refunds.
The absolute URL uses `TaskPublicAddress`, falling back only to
`ServerAddress`; multi-node deployments must share the effective
`CRYPTO_SECRET`.
Dashboard artifact reads return each `content_url` (or the legacy
`legacy_content_url`) directly, without a temporary URL exchange. Capability
generation and verification are stateless and have no expiry; after
verification the host still loads the task, owner, and plugin needed to serve
the artifact. Rotating `CRYPTO_SECRET` invalidates issued URLs. The `access`
query is redacted before request logging.
Deployment boundaries and concurrency environment variables are documented in
[v1.md](./v1.md#generic-task-management-api).

The host requires `protocols.openai_video.render` to return a JSON object and
preserves provider extensions, including output URLs and metadata. Plugins may
return `task.data` to expose the latest persisted upstream snapshot. The host
still overwrites `id`, `object`, `model`, `status`, `progress`, `created_at`, and
`completed_at`, and removes legacy `task_id`. This is field-level projection,
not byte-for-byte HTTP forwarding: known private task IDs are replaced before
rendering, polling may redact inline video data, and retrieval reads the latest
saved snapshot rather than issuing a new upstream request. Artifact content
endpoints remain available for proxied downloads.

Provider-authenticated content URLs must use the channel base host or a
plugin-declared `meta.allowedHosts` entry. A public dynamic CDN URL may instead
set `credentialless: true`; the host then permits only GET/HEAD with no
plugin-supplied headers or body and applies SSRF checks to the initial URL and
every redirect.

Registry publication is generation-atomic. A request pins one plugin generation
for its full lifetime, while background polling may use a later active plugin
version. New versions must continue parsing responses for in-flight tasks.
Root administrators can inspect the local node with
`GET /api/plugin/task/runtime/status`. The response includes the node-local generation,
a deterministic revision of the active database overrides, the latest rebuild
outcome, and plugin-level compile or routing errors. Generation numbers are
local to a node; compare database revisions when diagnosing rollout lag between
nodes. If the database snapshot is temporarily unavailable, the endpoint keeps
serving node-local state and the last known revision with `database_error` set.

For live diagnosis, start the process with `DEBUG=true` and filter logs on
`task_plugin`. Plugin registry, routing, endpoint ownership, channel selection,
submit durability, polling adapters, and protocol observation emit safe
key/value lifecycle events. Request-context events carry the request id;
scheduled, background, and context-less work is labeled `SYSTEM`. Plugin
`console.log` output is also forwarded in DEBUG mode. Hook-time output is
prefixed with plugin key/version; module-initialization output may have an empty
identity during initial upload validation. Do not print credentials, headers,
request bodies, upstream payloads, or private URLs from plugin code; free-form
console output cannot be redacted by the host.

## Fixtures and dry runs

A fixture case is `{name?, hook, member?, args, expected?, expectedError?}`.
Keep deterministic cases for every exported hook, its main error branch, batch
behavior, renderers, usage, and content requests. Run a fixture locally with:

```sh
new-api plugin lint plugin.js
new-api plugin test plugin.js --fixture golden.json
```

Root administrators can open the plugin detail Sandbox tab, choose a hook, and
submit an `args` JSON array. `POST /api/plugin/task/:key/dryrun` compiles the
active database source or factory source in a temporary registry and invokes
only that synchronous function. Dry runs never execute a request descriptor and
therefore never contact an upstream service.

## Upload and release

Upload from the root-only task plugin page or `POST /api/plugin/task` with
`{"source":"...","remark":"..."}`. The server compiles the module, validates
v1 metadata and required exports, and rejects invalid source before saving it.
Use semantic plugin versions. Reusing a key/version with different source is
rejected; activate or roll back a stored version through the management page.

For a third-party platform, create a channel of type `Task Plugin`, select the
plugin key, provide an explicit base URL, and configure models. Clients may use
the plugin's declared native routes. The generic management surface remains
`POST /v1/tasks/:pluginKey`, `GET /v1/tasks/:taskId`, and
`GET /v1/tasks/:taskId/artifacts` plus
`GET|HEAD /v1/tasks/:taskId/artifacts/:key/content`.

## Security boundary

Plugins have no `fetch`, filesystem, `require`, imports, async functions, code
compiled from strings (`eval` and the `Function` constructors throw an
`EvalError`), or environment access. The host limits execution time,
concurrency, input size, allowed request hosts, and resolves OAuth credentials
outside JavaScript.
Multipart files enter JavaScript only as opaque references.

This is not a hard memory-isolation boundary. A plugin sees data needed for the
current request and can influence an authenticated upstream request. Uploading a
plugin is an administrator-level trust decision equivalent to configuring a
channel credential. Review source and version diffs before activation. Never run
untrusted plugins merely because they compile.

Usage hooks may return facts such as seconds, resolution, or upstream units, but
must never calculate prices or attempt quota settlement. The host owns all
pricing and clamps billing conversions.

## Wan 3.0 提交待核对（宿主可选保护）

### 启用与迁移

1. 保持 #19 停用。以下为隔离环境的后续迁移与验收要求。先备份主库，核对节点时钟和历史余额，关闭 SDK、代理和网关对生成 POST 的自动重试。首次切换、扩大范围、变更策略或退回旧版本前，停止各节点新写入，等在途请求、旧异步任务、令牌增量及每个进程的批次完成。对已丢失的批次逐笔核对。禁止新旧写入者混跑，无法确认排空时不要切换。正常新建个人 Key 无需再次停写。
2. 全部 API、轮询及其他写入节点使用相同配置。先单独启动新版主节点，检查迁移和登记后再启动其他节点。全体个人 Key 模式无需填 ID，请移除旧的 `VSTECS_WAN3_REVIEW_TOKEN_IDS`。数字 1 仅适用于首次启用，已有策略时应先核对当前代次。

   ```text
   VSTECS_WAN3_SUBMIT_REVIEW=true
   VSTECS_WAN3_REVIEW_TOKEN_SCOPE=personal_all
   VSTECS_WAN3_REVIEW_GENERATION=1
   ```

3. 主库 AutoMigrate 涉及 `task_submit_reviews`、`review_token_enrollments`、`review_token_policies` 和 `review_shared_charges`。核对凭证的任务行关联、仅可释放、统计差异及修复审计列。检查 `review_id`、`open_digest`、`provider_claim`、`charge_claim`、`decision_id`、`usage_repair_id` 的单列唯一索引，以及登记表 `token_id` 主键、共享凭证 `charge_id` 主键和可空决定、扣费摘要唯一索引。用户、令牌、任务、渠道和凭证须同属一个支持事务的主库，MySQL 用 InnoDB，额度列须容纳有符号 64 位值。迁移、索引、权限异常时不放量。旧任务不回填，缺少保护标记的记录仍由旧逻辑处理。
4. 主节点在同一事务发布配置代次、摘要及存量登记。新增或修改模式、名单、关闭或重新开启开关，都需在排空后统一提高正整数代次。正常重启保持代次。相同代次配置冲突、从节点先于主节点切换、登记缺失均会阻止启动或拒绝请求。运行时也在主库核对策略与登记，不可将这些查询指向延迟副本。升级前旧进程不识别代次，代码无法替它们排空在途写入。保留原 `limited` 模式兼容显式数字 ID 名单，未填范围时仍取该模式。未开启开关时新视频提交走原流程，历史登记继续有效。
5. 仅适用于类型 61、单上游凭据、`vstecs-wan3` v1.0.2、`jj/wan3.0-video`、本人钱包和个人令牌。无需上传新插件。核对任务表达式含字面量 `u("seconds")`，原模型和映射模型均未启用视频档价。宿主核对用量和实际 JSON，沿用原报价、分组和整数额度，不验证经营定价。当前规格为单视频、无图、1280×720、2–30 整数秒。只有 5 秒有实扣样本。
6. 同步更新画布、Key 编辑页及 API 客户端。回退前先停单和核对所有未决及已受理任务。关闭开关不会释放旧款项，继续由新版处理已有保护标记的任务。旧程序既不识别保护标记也不识别登记表，直接回退可能误退或复用旧余额。禁止用删表、清标记或重发生成来消除在途记录。

### Redis、批量及个人 Key

Redis 和批量更新可以继续启用。登记过的 Key 及历史保护凭证涉及的 Key 在重启后继续使用主库额度。移出名单只取消新保护请求的资格，不能用来恢复旧缓存。其他 Key 维持原路径。若要退出同步记账，须另行设计停写、对账和定向清理旧缓存的迁移，本版不自动退出。

在 `personal_all` 下，画布用户创建个人 Key 和写入额度登记同事务提交。所有节点从主库确认登记，查询异常不得切回 Redis。原有团队 Key 不能在留有缓存增量时直接改成个人 Key。当前拒绝未登记团队 Key 在线转个人，可直接创建个人 Key。新建无限额 Key 的初始计量余额规范为零。管理端改限额须带表单加载时的整数 `expected_remain_quota`。有在途扣款时拒绝修改余额、限额模式或团队归属。元数据编辑不覆盖实时额度。软删除、禁用或过期的令牌不会因退款恢复使用权限。

同一把 Key 的其他模型保留各自定价。普通 BillingSession 的钱包与令牌共同预扣、追加、结算或退款。已登记 Key 不再向 Redis 和内存批次排入额度增量。旧批次落库前也核对登记，拦截的历史增量须根据日志和流水人工核对，不能直接重放。通用请求统计和独立日志仍可延后写入。评估每个请求新增的主库查询、锁等待、凭证增长及保留周期。

登记 Key 的 OpenAI Realtime 会话累计预留，补预留不足停止后续转发。固定价会话读取现有 `ModelPrice`，需核对旧实现遗漏该字段时的账单差异。重叠请求、发送后断线、缺终帧、响应 ID 或计量不可信时，保留整单预扣等待核对，包括可能无消费的语音会话。能确认已发生的费用仍按已有计量规则结算，超预留可能形成欠额。`token_debt` 记录已计入余额的新增缺口，不得再扣一次。无法精确还原断线后的不可观察用量。

旧版 Midjourney 和换脸在任务入库之后另行扣款，未接入共享凭证。登记 Key 的非零计费提交在转发前拒绝，返回 `shared_token_billing_unavailable_for_mj`。查询、既有任务、已判定免扣的动作与未登记 Key 保留原路径。需要这些付费入口的环境应先完成相应事务改造再采用全个人模式。

### 回执与资金

宿主在调用 HTTP 客户端之前，用同一个主库事务创建 `reserved` 凭证并预扣钱包和令牌。随后仅允许本次请求在有效期内条件更新为 `dispatching`，再执行一次 POST。外部 HTTP 调用不持有数据库事务。
提交边界再次校验主库策略。收到 2xx 并解析出合法上游 ID 后，先在 `dispatching` 凭证上写入 ID、HTTP 状态和观察结果，再执行插件解析。原始回执明确失败时先限制为仅可释放，自动退款还要求插件确认。收包与写库之间仍有不可消除的崩溃窗口。外部调用、代理行为及上游扣款均不在主库事务内。
凭证只保存核对所需的标识、规格、时间、额度、定价摘要及判断依据，不保存提示词原文、密钥、媒体地址或原始报文。
从预扣到已受理、轮询待核对，同插件、同用户、同令牌、相同秒数和提示词的请求保留一个摘要占位。能查到原运行中任务时返回原任务，不再次发出 POST。成功、失败、结算或释放后可重新生成。已发布任务还按插件、渠道及真实上游 ID 唯一认领，冲突时事务回滚保留待核对。跨渠道共享同一上游账户、跨令牌、请求变体、旧任务和关闭后的请求没有端到端幂等保证。

| 观察到的事实 | 处理 |
| --- | --- |
| 发送前校验失败或资金不足 | 不发请求。事务未完成时不消费。预扣提交回执丢失且无法复查时返回 409 和编号，先查库内凭证 |
| 预扣已确认，能证明尚未调用 HTTP 客户端 | 先持久化仅可释放，再用单笔事务释放并标为 `not_sent`。释放异常仍禁止结算 |
| 原始 2xx 的真实 ID 和受理状态与插件一致 | 一笔事务写入任务、凭证关联、用户和渠道统计，标为 `accepted`。已有可信完成结果则直接 `completed`，不重新计价 |
| 提交或查询带匹配的真实 ID，原始状态为 failed、failure、cancelled 或 canceled，插件也判定失败 | 先提交 `pending` 和 `release_only=true`，已有任务同事务暂停。下一笔事务完成退款、令牌余额和用量、任务零额度及 `failed` 状态。已受理任务冲回累计用量，保留请求数。自动退款与人工释放只有一方可成功。本站退款策略不能证明上游会退款 |
| 超时、断连、非 2xx、缺失或冲突 ID、未知状态、解析失败、任务落库失败 | 尝试标为 `pending`。停重试、停切换渠道、保留预扣，不用本地编号代替上游 ID。没有正常任务时不会被轮询或超时退款 |
| 轮询异常、非 2xx、缺结果、身份或插件版本不一致、状态矛盾、任务超时 | 同事务把凭证转 `pending` 和任务转 `PENDING_REVIEW`，停止自动查询及通用超时退款。已受理的预扣与用量保持不变 |
| 崩溃或状态更新失败 | 原 `reserved` 或 `dispatching` 创建 10 分钟后进入人工队列。前者只能释放。后者可能已经发送，须查外部证据。POST 调用上限 5 分钟。等待时间不能证明上游未执行，禁止按时间自动释放 |

新任务通过 `tasks.private_data.submit_review_id` 与凭证中的任务行 ID 双向绑定。受保护任务独立轮询，核对原插件版本、渠道及逐任务的地址、代理和单凭据摘要，仅允许原任务的 GET，不跟随重定向。查询可以不返回 ID，但自动失败退款必须有匹配 ID。提交或查询返回完成时，要求原始 `metadata.url` 为不含用户凭据的 HTTPS 地址并与插件结果一致。不下载验证媒体，不能保证链接长期有效。成功结果与 `completed` 同事务落库，不重复扣款。禁用渠道只阻止新路由，已受理任务在渠道仍可读取且绑定一致时仍可查询。切换插件、轮换凭据、删除渠道前先处理在途任务。

客户端收到 HTTP 202、`status=pending_review`、`retryable=false` 和 `review_id` 时，保留编号并停止工作流。
没有已确认任务时该编号只用于核对。画布停止后续执行，刷新前请记下编号。已受理任务可用原任务号查询，`pending_review`、`settled`、`released` 分别表示待核对、资金已结算、资金已释放，均不证明视频可交付。
如果提交回执丢失或命中防重占位，宿主会在短时独立上下文中核对凭证、任务行、所有者及插件身份，能确认时返回原有状态。客户端断线或主库不可用时仍可能无法收到真实结果。先按编号精查，再看未决队列和 `source_request`。禁止重发生成来判断结果。账户删除以及单删、批删、按状态删除渠道会检查相关未决资金或统计差异，禁用渠道不会删除记录。

### 主站人工核对 API

仅使用已登录的主站平台管理员（角色 100）会话和同源管理端请求。普通用户、组织管理员、子站、PAT 和模型 Key 均不可操作。
沿用管理端会话、来源校验、限流与操作审计，没有新增管理页面、二次验证或双人审批。

- `GET /api/task/submit-reviews?limit=50` 返回 `data.items`，包含 pending 和已到人工处理时间的 reserved、dispatching。把 `data.next_after` 作为下一页 `after`，每轮从头扫描以免漏掉后来到期的旧记录。另查 `status=accepted` 排查长期不前进的任务。未启用任务超时或轮询调度异常时，已受理任务可能一直保留。
- `GET /api/task/submit-reviews?review_id=task_...` 不限制状态。核对用户、站点、令牌数字 ID、渠道、发起时间、请求号、规格、已知上游 ID 和净扣费凭据。多条近似日志、扣费未稳定、无法确认是否交付时继续挂账。核对编号不等于上游任务号。
- `POST /api/task/submit-reviews/resolve` 使用 `application/json`，不带查询串。以下为格式示例，必须使用实际记录的 `review_id` 和整数 `quota`，并为本次决定生成新的小写 UUIDv4。证据引用为 6–64 位字母、数字、点、下划线、短横线，首字符为字母或数字。只填内部工单号，勿贴票据正文、链接或凭据。

```json
{
  "review_id": "task_00000000000000000000000000000000",
  "decision": "settle",
  "request_id": "3b84796b-908f-4e9c-9a21-d969f37706aa",
  "evidence_ref": "CASE-000123",
  "charge_ref": "DEBIT-000123",
  "expected_quota": 89328
}
```

`settle` 仅在确认应收全额时保留原扣款，已有任务不再累计统计，尚未受理落库的凭证只计一次用量，终态 `settled`。新结算必须另填 `charge_ref`，使用上游同一笔净扣费的稳定唯一编号，格式同工单号，不能采用临时生成的编号。仅保存其摘要。已找回真实任务 ID 时可补充 `provider_id`，不得改写已知 ID。已知 ID 的人工结算与自动受理共用同一唯一认领。没有 ID 时凭扣费编号阻止人工重复结算，仍须排查与已自动结算任务的关联。查不到可核实的唯一净扣费依据时继续挂账。渠道复用账户、旧版历史记录与不同来源的编号不能保证全局唯一。

确认未受理或应全额退还时使用 `release`，去掉 `charge_ref` 和 `provider_id`。原钱包及原令牌同事务恢复，终态 `released`。`reserved`、`release_only=true`、`not_sent` 或 `provider_failed` 依据禁止人工结算。两种决定都不补建任务、补发视频、调整价格或支持部分金额。
响应丢失时先精查，必要时由同一管理员原样重放同一决定，查看 `data.replayed`。另一决定、另一个操作者、金额不符或跨单复用 UUID 会冲突。遇到 409、锁冲突、500 或连接中断先重查，禁止换号强行处置。

主库行内的操作人、决定 UUID、证据引用、原始额度和关闭时间与资金变更共同提交。独立的管理日志和消费日志为提交后写入，可能缺失。主库不可用、账户归属改变、令牌数据缺失、额度越界或渠道已删除都可能要求线下处理。人工决定本身无法验证外部凭证真实性，不能消除误判或上游迟到扣款。

### 统计差异与普通请求恢复

已受理的伟仕任务退款时，若用户或渠道累计用量不足，资金仍按凭证退回，缺少的冲回分别标记为 `user_usage_due`、`channel_usage_due`。提交即失败且请求计数已达上限时，标记 `request_count_due`。真实数据库写入错误仍回滚整笔事务。用 `GET /api/task/submit-reviews?status=usage_due` 查差异。先查明缺失的正向统计并核对批次，不能拿后来的无关用量抵账。在原 resolve 接口用 `decision=repair_usage`、新 UUID、工单号和原额度，字段同 release。只冲回标记的累计用量或补记缺少的一次请求，不触碰钱包和令牌。统计不足时保留差异，原退款继续有效。

已登记 Key 的普通会话使用独立的 `review_shared_charges`。主节点启动只重放已有 `final_action` 的未完成决定。普通异步任务取得提交结果后，客户端断开不再中断入库。发布任务、确认首次额度和交接给轮询同事务提交，发布无法确认时保留原预扣。此后沿用普通模型原有轮询、计费和超时规则。携带 `shared_charge_id` 的普通任务先在事务外计算最终额度，随后同事务核对凭证和任务原状态，写入终态、任务额度、钱包及令牌差额。凭证 `final_quota` 保留交接时金额，后续净额查 `tasks.quota`。这类任务由轮询推进，Gemini / Vertex 查询不再旁路写入终态。任务身份冲突须核查来源。旧异步任务的终态与结算仍有独立步骤，无会话的一次性扣费没有通用恢复凭证。伟仕的提交不确定保护、防重与人工审核仅适用于上面明确启用的插件。

仅主站同源 Root 登录可用 `GET /api/task/submit-reviews/shared` 查询未决普通凭证。每页 50 条，按 `next_after` 翻页，每轮从头扫描。按 `?charge_id=...` 精查未决或已人工处理的记录。活跃会话也会出现在列表中。没有最终决定、未发布任务且属于已排空旧代次的挂账，才允许通过 `POST /api/task/submit-reviews/shared/resolve` 处理。使用与视频相同的请求规范，将 `review_id` 替换为 `charge_id`，`expected_quota` 填 `held_quota`。只支持全额保留 `settle` 或全额退回 `release`，不得填 `provider_id`。结算需独立唯一扣费编号。已发布的任务、当代活动请求、已决定的挂账和部分金额均不能强制改判。操作前核对请求号、余额、计量、日志和代次，旧代次必须已停止全部写入。该路径只处理资金，不补造消费日志或任务。

### 隔离环境手工验收清单

- 两个 API 节点分别创建和使用同一限额个人 Key，不添加数字 ID。核对另一节点立即识别登记，旧配置、策略读取异常、旧表单、旧 Redis 快照、迟到批次和带在途款的用户或渠道删除不能绕开保护。验证不同代次拒绝启动及原代次重启。
- 普通流式请求、异步轮询、超时扫描与伟仕并发占用最后一笔余额。分别在决定写入前后、任务发布时、异步终态事务内外中断。确认有决定的可重放，无决定的保留预扣，旧代次排空后才能人工处理。模拟 Realtime 重复终帧、重叠、断线和固定价，检查旧 MJ 付费入口拒绝及查询可用。
- 分别模拟统计不足、计数饱和、写库故障、收包后插件异常、提交事务成功但确认丢失。验证资金只动一次，统计修复独立且可重放。让自动受理与人工结算竞争同渠道上游 ID，再让两条人工结算复用同一扣费编号，确认只有一条能认领。
- 检查空库与旧库增量迁移、重复启动及唯一索引。开关关闭、其他插件、旧任务继续走原路径。开启时错版本、视频档价、用量与报文冲突、余额不足均在发出前停止。
- 只用可计数的假 HTTP 服务。分别模拟排队、完成、明确失败、超时、断连、跳转、4xx、5xx、缺 ID、冲突 ID、坏 JSON。核对 POST 次数、两处余额、凭证、任务行、轮询次数、画布提示和后继节点。等待超过任务超时阈值也不应自动释放未决款。
- 在预扣提交后、进入发送阶段、假服务收件后、任务落库前后、仅可释放标记提交后、退款事务中及人工决定提交后分别模拟断连或重启。模拟独立日志库故障。确认遗留凭证可查，无自动重发。并发 GET、超时扫描和人工核对不得重复记账，确定失败的凭证不得结算。
- 同时开启 Redis 和批量更新，预置过期余额快照。用同一限额个人 Key 并发模拟画布、API 及普通模型，核对各次预扣和退款、编辑旧表单、额度耗尽后画布读状态、令牌禁用或软删除后的退款、重启和移出名单。确认批次刷新不重复扣款，未登记 Key 不改变路径。
- 模拟原任务运行时相同提交、不同提交返回同渠道同上游 ID、切换上游凭据、GET 失败无 ID、完成缺地址、更新插件版本和查询超时。检查原任务编号、防重占位及画布停止行为，确认无虚假成功或失败。
- 并发提交同一内容、双管理员竞争结算和释放、同 UUID 原样重放、跨单误用、篡改额度、篡改证据引用、会话失效、低权限、PAT、跨站请求。核对只有一次最终资金变动，失败时整个事务回滚。SQLite 忙冲突、MySQL 和 PostgreSQL 锁等待需分别验收。
