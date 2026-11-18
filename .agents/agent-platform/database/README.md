# 工作区数据库验证门禁

> 2026-11-15最新授权：远端地址提供前，开发、演示及验收可以使用本地MySQL。保留已有演示库，破坏性夹具只运行在本次新建的隔离测试库。`studio.py`默认MySQL；验证结果不代表远端验收。后续远端部署采用增量schema和幂等数据导入，不整库恢复、不清空旧表、不覆盖冲突记录。远端连接仍需私有配置及指定数据库名，不将业务库交给测试夹具。


`matrix.py` 每次创建一个新的隔离环境，执行本地 `TestAgentWorkspaceDatabaseMatrix`，核对实际 Go 事件及完整场景摘要，最后正常关闭服务。它不读取业务 DSN、不导入历史结果，不安装或控制系统数据库服务。测试源码、下载的工具、数据库、凭据和详细结果都仅本地保存。

P03-T08另提供`--run-cancel`专门十阶段路径：九个无执行Run的基础阶段后，在同次fresh/upgrade及独立日志库运行真实取消/超时/收费竞争。不能与`--runs`、journal、ledger、worker、broker、text-runner或run-api组合；控制扫描会合法收敛那些旧夹具故意保留的execution记录，不能关闭扫描来伪造前行保留。独立矩阵仍须重新解析本次原始Go标记并确认正常清理，不等于旧十九阶段或完整二十九项交付profile。

P03-T09提供`--run-closure`，同样采用九个无执行Run的前置阶段，在第十阶段验证两个客户的固定版本、钱包及消费关联、跨租户输出/取消/SSE拒绝、重复请求/投递、游标续传和真实worker子进程强杀恢复。该模式必须独立调用，不能与其他Run阶段参数合并。

最小复现入口在仓库根执行：

```powershell
# 默认SQLite；只用本地模拟模型，不读取业务库或外部供应商凭据。
python .agents/agent-platform/database/closure.py
# 完整三个真实引擎，各自新建隔离环境并正常关闭。
python .agents/agent-platform/database/closure.py --engine all
```

入口要求准备本地ignored用例和现有数据库工具，缺源码不能降级成构建成功。它冻结Go生产源码、参与编译的本地测试与runner输入，执行前、各引擎之间及结束后核对相同字节；构建临时目录在本次输出内，避免默认系统盘空间影响。可继承`GOCACHE`复用本机缓存。输出只写全新的`.local-tests/agent-platform/delivery/run-closure-*`，不会覆盖旧结果或启用日常预览worker。

每个fresh/upgrade场景恰有两个客户、三个被强制终止且已join的真实进程和六次本地模型请求。测试进程承载生产SQL worker、心跳、控制扫描、mTLS客户端及文本执行器；只在“执行器尚未开始”或“已付款回执尚未送达”等边界暂停，不篡改租约时间模拟崩溃。执行前崩溃可在自然失租后由新epoch完成；请求已发且结果未知时停止并保留预留；费用已确认但输出丢失时保留一次扣费并失败，不造输出或重发。仍存活的broker可以先于恢复worker提交未知终态。此验证不等于P06财务修复、外部副作用恰好一次、真实供应商认证或生产发布。

## 执行

P04-T01使用`python .agents/agent-platform/database/matrix.py --engine <sqlite|mysql|postgresql> --credentials --output .local-tests/agent-platform/delivery/<全新目录>`，选择九个无执行Run的前置阶段及凭据专门阶段，共十阶段，不能与其他Run模式混用。测试只用本地密钥、零出站。每个fresh/upgrade先核对凭据表为空，再移除该空表模拟旧schema，由真实InitDB恢复后验证HTTP/受控使用、授权、轮换、并发和审计故障；关闭连接再启动两次，对比全部密文、旧行、schema和独立日志，并用保留的旧密钥解密恢复载荷。须有真实组合索引、三次启动、正HTTP数、一次授权消费回调、零出站、唯一原始摘要及正常停机；缺用例、失败/跳过或伪造/缺少证据均不能通过。

项目根目录准备 Python 3.12+、Go、PowerShell 7 及同发行包的数据库工具。MySQL 默认查找 `C:/Program Files/MySQL/MySQL Server 26.7/bin`；PostgreSQL 默认查找 `.local-tests/agent-platform/tools/postgresql-18.6-5/pgsql/bin`。可在本次进程通过 `AIVALE_TEST_MYSQL_BIN` / `AIVALE_TEST_POSTGRES_BIN` 指向其他已准备好的绝对 bin 目录；脚本不自动下载，不把路径推断为版本证明。

MySQL 生命周期复用 [已有隔离环境工具](../mysql/README.md)，其旧任务用途标记只用于确认环境归属；实际用例、任务和证据按本次模式记录。PostgreSQL 见 [隔离环境工具](../postgres/README.md)。SQLite 使用项目现有 Go 驱动及新的真实文件，不要求外部服务。

推荐使用完整工作区配置，基准填写开发前已保存的提交：

```powershell
python .agents/agent-platform/delivery/gate.py --profile workspace --base-ref <开发前提交> --task P01-T01
```

它运行既有 21 项基础检查，再顺序执行 SQLite、MySQL、PostgreSQL 三项真实门禁，共 24 项。`workspace` 当前只接受 P01-T01 及配置中的工作区模型/迁移路径；驱动、其他模型或未知数据库影响不能借用此结果放行。扩展业务前先补相应真实用例和审查范围。

P01-T02改用`--profile workspace-access --task P01-T02`，共25项：基础21项、现有UserAuth到新guard的适配用例、三个引擎的两阶段验证。引擎入口带`--access`时先跑上述迁移用例，再向独立服务测试进程传递同四目标，执行真实工作区访问服务；不会复用旧运行结果，也不重置上一阶段数据。

P01-T03改用`--profile workspace-read --task P01-T03`，仍为25项；每个引擎增加第三阶段的实际生产列表/详情路由测试。引擎入口`--read`隐含`--access`，三个阶段使用同一运行编号与四个隔离目标，后阶段不能破坏前阶段数据。

P01-T04改用`--profile workspace-write --task P01-T04`，仍为25项；引擎入口`--write`隐含`--read/--access`，增加第四阶段创建、编辑及归档验证。准备本地`router/agent_workspace_write_database_test.go`及独立workspace-writes公开契约；后阶段仅修改自己夹具，前阶段数据及独立日志库结构须保留。

P01-T05 使用 `--profile workspace-members --task P01-T05`，仍为 25 项。单引擎 `--members` 隐含前三个参数并增加第五阶段 `TestAgentWorkspaceMembersDatabaseMatrix`；准备本地 `router/agent_workspace_members_database_test.go` 与 workspace-members 公开契约。三库不复用旧运行，不接触业务实例。

P01-T06 使用 `--profile workspace-grants --task P01-T06`，仍为 25 项。单引擎 `--grants` 隐含前五阶段并增加 `TestAgentTokenGrantDatabaseMatrix`，需要本地 `router/agent_token_grant_database_test.go` 与 workspace-token-grants 公开契约。验证主库迁移与唯一索引、管理范围、持久化幂等、旧 `/v1/models` 兼容和真实 TokenAuth 解析/撤销。两场景各 21 项行为、三次连接启动及实际请求数；六阶段同次匹配，仍须正常关闭隔离数据库。

P01-T07 使用 `--profile workspace-grant-governance --task P01-T07`，仍为 25 项。单引擎 `--governance` 隐含前六阶段，新增本地 `router/agent_token_grant_renewal_database_test.go`。验证续发竞争、代次、旧收据和撤销、权限摘要、回滚与历史审计；两场景各 19 项行为、三次连接启动和实际 HTTP 请求，七阶段同次核对和正常关闭。

开发时可单独验证一个引擎（输出必须是 delivery 忽略目录下尚不存在的新目录）：

```powershell
python .agents/agent-platform/database/matrix.py --engine sqlite --output .local-tests/agent-platform/delivery/<唯一运行目录>
# --engine 另可为 mysql 或 postgresql。
```

## 验证合同

- 每个引擎使用 fresh 主库/独立日志库、upgrade 主库/独立日志库四个新目标；连接前校验本机地址、显式端口、数据库名及用途标记。SQLite 文件必须新建且位于本次忽略目录内。
- fresh 与 upgrade 均执行真实 `InitDB` / `InitLogDB` 首次启动及两次连接关闭后的启动；数据库服务在场景期间持续运行。这不是数据库服务崩溃或应用全进程重启测试。
- upgrade 分别记录发布标签 `v1.0.0-rc.42` 的 users/tokens/channels/logs 最小冻结投影，以及本批开发前 `a65d1f7de` 的 Team/TeamMember 投影。该发布版本无 Team；两份来源不能混称完整旧版数据库备份。
- 逐项比较主/日志结构和数据、旧投影列与已有团队；核对两张新增表只出现在主库、四个索引的列顺序和唯一性、真实重复键错误、同名及跨团队 slug、未知父级/跨团队/退出成员拒绝、分页范围及事务回滚。
- 不带`--access`时只证明基础持久化引用与范围；成员元数据读取可包含blocked或已退组残留行，不能把仓储函数当鉴权入口，也不据此证明P01-T02访问服务通过。
- `--access`阶段另外要求本地`service/agent/workspace_access_database_test.go`，在fresh/upgrade各验证96个角色动作组合及范围、owner继承、跨团队/工作区隔离、默认角色不授权、实时降权/退组/停用/软删除、会话撤销/过期/版本、归档/暂停及固定安全错误。仓储读取不是授权；只有本次真实身份与当前事实校验成功的工作区层动作才返回范围。
- `--read`另外要求本地`router/agent_workspace_read_database_test.go`。在fresh/upgrade各实际注册生产路由并经过现有UserAuth，验证两个GET的会话限定/默认关闭、可见列表及COUNT分页、owner双事实、显式成员、字面且区分大小写的名称筛选、稳定排序/空态、详情范围、输入拒绝、实时撤权及精确SID/状态/角色、DTO边界、权限摘要、no-store和固定安全错误。只读元数据不构成后续Run或凭据许可。
- 读取阶段以本地Schema验证公开样例、真实响应及负形状；解析器仅允许批准的本地URN，不访问远端。每个场景要求19项行为均通过且实际HTTP请求数为正整数，不接受手填收据替代原始执行事件。

缺源码、无用例、跳过、测试失败、不完整或重复报告、缺场景/启动轮次、错误码不符、工具缺失、关闭失败均不能通过。Go 长日志按 test2json 分片重新拼接，再解析唯一场景摘要；交付门禁再次从原始 Go 日志验证收据，不仅相信手填计数。

## 结果与收尾

每次输出目录包含 `result.json`、Go 原始事件、stderr 和环境启动/关闭日志。随机 DSN 只通过子进程环境传递，不打印到控制台或写入交付结果；环境私有状态仍保存在其独立数据目录。退出码 0 为该引擎完整通过，1 为测试失败，2 为缺资源、证据或收尾不完整；单引擎成功不等于完整矩阵通过。

MySQL/PostgreSQL 必须以状态中的同一运行编号正常停止，关闭命令成功且状态确认 stopped 才完成。启动失败检查本地清理日志；未确认关闭不能填绿。工具不删除旧证据或数据目录，不接受复用运行目录。需要恢复旧应用时保留新增表和数据，不使用删库作为回退。

访问阶段有自己的退出码、Go原始事件和摘要；缺阶段、缺场景、矩阵数量不符、撤销/隔离证明不全、版本或原始事件不一致均不能通过。两阶段各有330秒外部上限；完整访问检查的1200秒上限覆盖启动240秒、两阶段各330秒和停止90秒，失败仍执行同运行编号收尾。

读取阶段也有独立退出码、原始事件和摘要。完整读取检查的1500秒上限覆盖启动240秒、三阶段各330秒和停止90秒；三个顶层测试、两个场景及三个阶段的实际引擎版本须一致，所有失败仍执行同一环境的正常收尾。单独开发验证可在上述引擎命令后加`--read`，但完整交付仍需三库和基础检查。

写阶段要求新幂等/outbox两表只在主库、真实索引与唯一冲突、三次连接启动后schema和数据稳定；通过真实管理会话验证owner创建/管理员原子性、角色和租户范围、严格JSON边界、幂等及即时撤权、revision与并发、归档活动计数和未来依赖拒绝、审计脱敏/投影失败恢复/事务回滚、实际响应Schema。各场景29项行为全true、startup_passes精确整数3及正整数HTTP请求数；四阶段必须同运行编号/版本且各有完整原始事件及唯一摘要。1800秒上限覆盖启动240秒、四阶段各330秒及停止90秒；失败仍正常收尾，不复用旧运行目录。

开发单引擎可追加`--write`；完整交付仍须workspace-write三个引擎及基础检查。新表提前用于本批真实业务，不代表Token授权、后台运行outbox或ClickHouse投影完成；当前归档只开放运行资源接入前的安全边界。

成员阶段沿用四隔离目标，保留各旧阶段数据和结构。真实 HTTP 验证当前 Team 和角色、最后管理员及两管理员竞争、原会话即时撤权、blocked 版本与重授权、严格输入、真实响应契约和成员审计回滚/恢复。两场景均需 19 项行为、精确 3 次连接启动及实际请求数；五阶段原始 Go 事件与同次收据一致，正常收尾。单引擎上限 2160 秒覆盖启动 240 秒、五阶段各 330 秒及停止 90 秒。成员审核不改变已有 ClickHouse/Run 能力边界。

结论只覆盖实际记录版本；本批不使用新版本专有 SQL，不提高仓库最低数据库版本，也不因此声称所有历史库、最低版本、全部认证或账务路径已验证。P00-T01 的历史开放项在本地批次报告单独登记。

## Agent 定义仓储阶段

`--definitions` 隐含全部七个前置阶段，并在同一四个已标记目标上运行 `TestAgentDefinitionDatabaseMatrix`。定义阶段先核对两表尚无业务数据，再在隔离目标重建开发前的无定义表状态，用真实启动验证增量迁移；原有 P01 数据和主/日志结构必须保留。版本号和 slug 的数据库唯一约束、草稿 CAS、不可变配置、父子归属、事务回滚及三次实际连接启动均需验证，`repository_operations` 必须是正整数。详细退出码、原始 Go 事件及场景摘要分别保存；单引擎开发结果仍不等于完整交付。

`--config-validation` 隐含八个前置阶段，追加 `TestAgentConfigModelDatabaseMatrix`。在同次新库与升级库上执行真实模型、会话和工作区政策查询，要求每个场景有实际正整数 `policy_checks` 和全部行为证据；对比草稿、钱包及日志证明校验无写入。不引入新的数据库迁移。


P02-T08直接运行`matrix.py --engine <sqlite|mysql|postgresql> --runs --output <全新忽略目录>`，隐含全部九个前置阶段并强制五类Agent定义/编辑器HTTP回归标记，再顺序运行Run迁移与内部元数据两个阶段。新建/升级主库及日志库、三次启动、实际操作数、同运行身份/版本及正常关闭必须全匹配。Run业务直接调用真实application/repository，不称为公开HTTP运行验收。现有agent-definition delivery profile尚不包含这两个新增阶段，不能代替本命令。

新增ag_runs后，归档按既有保护关闭；历史pre-runtime归档用例仅在验证Run表为空的标记测试库中临时移表，并在重启schema对比前恢复，新的Run阶段必须对真实schema验证503。不得把测试夹具用于生产迁移或以零计数绕过保护。

## P03-T01 步骤事件及运行通知

在仓库根运行`python .agents/agent-platform/database/matrix.py --engine <sqlite|mysql|postgresql> --run-journal --output .local-tests/agent-platform/delivery/<全新目录>`。该参数隐含--runs的十一前置阶段及五类Agent HTTP回归，再执行model/router两个`TestAgentRunJournalDatabaseMatrix`，共十三阶段。需要本地ignored测试源，缺少即失败；不接受旧报告或跳过。两新阶段严格检查同engine/run_id/版本、fresh/upgrade、实际操作数和必需布尔断言；存储必须三次真实启动、保留旧ag_runs/其他数据及独立日志；应用必须实际子进程提交后退出再补投、步骤去重、原子回滚、过期/旧回执拒绝、dead及同记录重投、审计分流。三库完整通过并确认隔离服务正常停止才算本批验收，旧agent-definition交付profile不包含这两阶段。

测试仅在标记隔离库中显式构造synthetic execution Run。正式metadata创建不能获得execution准入，当前无公开Run HTTP、Worker认领/进程或真实模型传输。新表/索引和投递事务已实现不等于执行闭环或费用核账完成；详细长期边界见docs/project/02、04–07及内部run-journal-foundation合同。

## P03-T02 预算预留与网关调用账本

`python .agents/agent-platform/database/matrix.py --engine <sqlite|mysql|postgresql> --run-ledger --output .local-tests/agent-platform/delivery/<全新目录>`隐含此前十三阶段，再执行model/router两个`TestAgentRunLedgerDatabaseMatrix`，共十五阶段。缺本地ignored源码、缺fresh/upgrade、版本/run_id不匹配、非正实际操作数、任何标记缺失/失败/跳过或关闭未确认均不得通过。存储核对三表和11索引、三次真实启动、旧Run/Journal/其他旧行及独立日志保留；应用核对原子预留、并发上界、完整意图/全局键、当前lease、确定未发送释放、quote/执行窗、unknown保留及无钱包或模型副作用。

本批测试只在标记隔离库使用synthetic execution及已结算fixture；生产准入端口未装配，普通worker不能自报收费。测试源及详细证据保留ignored目录；正式模型、合同和runner跟踪。旧agent-definition profile不涵盖新增账本两阶段，不能据其结果宣称本批兼容。

## P03-T03 独立worker与租约

`matrix.py --engine <sqlite|mysql|postgresql> --run-worker --output .local-tests/agent-platform/delivery/<全新目录>`隐含此前十五阶段，再执行`router/TestAgentRunWorkerDatabaseMatrix`，共十六阶段。测试必须直接走真实Claim/Renew/Release和生产SQL，不注入额外候选WHERE条件；只在标记隔离库创建自有synthetic execution，保留此前旧行和独立日志。验证owner/epoch竞争、工作区并发槽、心跳、安全接管、有动作不恢复、旧fence/截止/取消/时钟回退、事务回滚、门控与排空，不调用真实模型或修改钱包。

原始Go标记`AGENT_RUN_WORKER_DATABASE_RESULT`包含同engine/run_id/实际版本、fresh/upgrade、正整数worker_operations和全部严格布尔项。matrix及交付gate均复验原始事件；缺阶段、跳过、摘要缺项、前置行变化或隔离服务未正常停止不得通过。本阶段无新增schema，不因此免除三库锁和事务行为验证。真实worker进程与应用生命周期由独立本地专项验证，不能用数据库fixture冒充正式执行准入。

## P03-T04 受限模型broker

`matrix.py --engine <sqlite|mysql|postgresql> --model-broker --output .local-tests/agent-platform/delivery/<全新目录>`隐含此前十六阶段，再执行`router/TestAgentModelBrokerDatabaseMatrix`。十七阶段必须共用同次四隔离目标、run_id及实际版本；原始`AGENT_MODEL_BROKER_DATABASE_RESULT`核对fresh/upgrade、实际操作数、全部严格标记及正常关闭，不接受复制旧收据或跳过阶段。

新阶段以真实双向TLS和生产prepare/invoke、application/repository/relay执行纯文本模拟上游；核对实时归属/撤权、MAC/证书/正文绑定、旧fence、预算/资金前置、重复及并发只发送一次、真实Team与Token扣费、消费日志ID和唯一usage、unknown保留及槽位、事务回滚、取消与上游字节上限。Token/Team非零SQL更新没有目标行时不能返回成功；旧表/前置数据/独立日志均须保留。

该矩阵明确`local_fake_upstream=true`、`real_provider_acceptance=false`；它证明真实数据库及统一网关在本地模拟响应下的行为，不能冒充真实供应商扣费。用户授权的真实小额调用必须另用独立本地库和一次性有界流程，不把真实Key、渠道或测试选项写进普通预览。真实结果未知不自动重试；全部测试源码、TLS材料、凭据、库和详细证据继续只留ignored目录。正式Run准入、执行器、P06跨进程结算与部署仍按各自任务验收。

## P03-T05 单Agent文本运行器

`matrix.py --engine <sqlite|mysql|postgresql> --text-runner --output .local-tests/agent-platform/delivery/<全新目录>`隐含十七个前置阶段，新增`TestAgentTextRunnerDatabaseMatrix`，共十八阶段。原始标记为`AGENT_TEXT_RUNNER_DATABASE_RESULT`，同次fresh/upgrade校验实际Worker领取、固定版本Eino单步骤、双向TLS、broker/full relay及原子结果/终态；断言实际操作数、事件/outbox与槽位、唯一收费引用、失败回滚和禁止未知重发。SQL领取保持生产候选条件，不注入目标Run过滤。

本地fixture生成queued execution，不升级metadata_only或开放客户准入；模型错误、预算不足、撤销、输出失败与未知收费均保留真实事实。新增阶段继续明确模拟上游，真实小额纵向样例独立执行且只能消费一次性许可，不能把它拼作数据库profile的供应商认证。缺原始事件、前置行变化、测试跳过或环境未正常关闭全部失败。

## P03-T06 正式Run接口

`matrix.py --engine <sqlite|mysql|postgresql> --run-api --output .local-tests/agent-platform/delivery/<全新目录>`隐含十八个前置阶段，新增`TestAgentRunAPIDatabaseMatrix`，共十九阶段。阶段标记`AGENT_RUN_API_DATABASE_RESULT`必须与本次引擎/版本/run_id和fresh/upgrade匹配；严格核对实际操作数、全部断言及隔离服务停止，不重用历史收据。未增加schema同样执行空库、代表性旧库升级及重复启动，保留前置业务行与独立日志。

新阶段必须从实际管理会话和模型Token HTTP入口创建，不用synthetic记录冒充准入：debug、session production与public production各走worker/Eino/mTLS/broker/full relay及唯一消费投影；验证202不等待模型、固定debug不发布、幂等/竞争/冲突和事务回滚。读取覆盖元数据/正文/费用分权、原caller、额度耗尽、关平台及暂停历史可读、32KiB结果和真实SSE断流续传；撤权关闭流，新动作复核会话/grant/Key代次，已发出的调用仍保留真实费用。SQL尚不裁剪事件，410按显式留存水位的应用端口专项验证，不从缺Seq制造过期。模型均为本地模拟上游，不能据此宣布新的真实供应商验收。

## P04-T02 MCP目录与版本绑定存储

`matrix.py --engine <sqlite|mysql|postgresql> --mcp-catalog --output .local-tests/agent-platform/delivery/<全新目录>`隐含九个非执行前置和credentials，再执行router/TestAgentMCPCatalogDatabaseMatrix，共十一阶段；不能与Run执行模式混用。要求本地ignored测试及共享夹具存在，复核真实fresh/upgrade、三次InitDB/InitLogDB、五索引的列顺序/唯一性、同名不同连接/精确名称摘要、完整目录原子同步、schema/endpoint失效、不可变绑定、实际凭据关联撤销及旧行/日志保留。`AGENT_MCP_CATALOG_DATABASE_RESULT`必须与同次engine/run_id/version和实际Go完成事件一致；缺项、伪收据、失败/跳过或未正常停止均拒绝。此模式零出站，仅验收存储及当前会话授权，不证明远程MCP协议或工具调用。

P04-T04新增matrix.py --mcp-discovery，隐含九个非执行前置、credentials和mcp-catalog，共十二阶段；TestAgentMCPDiscoveryDatabaseMatrix通过生产路由、官方SDK、受控本机MCP与真实数据库验证，工具调用/真实模型请求必须为0。最小复现为python .agents/agent-platform/database/discovery.py --engine all（也可sqlite/mysql/postgresql），要求ignored本地测试存在，输出必须为全新ignored delivery目录；同一冻结Go/依赖/测试/协议与策略契约依次执行三库，复验原始完成事件、fresh/upgrade、三次启动及正常关闭，不接受手工摘要代替测试。缺用例/标记、范围错误、失败/跳过或输入变化均不通过。

## Studio 个人执行与工作流矩阵

`python .agents/agent-platform/database/studio.py --engine all` 使用全新隔离数据库与本机上游，运行九项不产生业务执行的前置及 Studio 阶段，不混入旧运行场景残留。覆盖 fresh/upgrade、迁移重跑、个人授权与钱包、Key 分页、实际并行、路由、取消、未知结果及模型覆盖。冻结 Go/本地用例/runner 输入并复验原始结束事件；退出后清理自己的数据库服务。不会读取部署 DSN、调用外部模型或改变应用开关。新克隆缺 ignored 用例时明确失败。

Studio阶段还要求input_templates=true，原始完成事件必须覆盖HTTP保存/发布/执行、模型节点输入映射、分支留空、结果模板、重放、旧版本保留和模板超限停止。缺少本地agent_workflow_input_test.go时拒绝启动，不复用旧的无模板验收收据。

## 2026-11-16 独立智能体指令技能

Studio阶段新增agent_instruction_skills=true和agent_skill_calls=3，缺少本地agent_instruction_skills_test.go或完整完成事件则拒绝通过。验收覆盖单智能体调试/发布/历史冻结以及工作流继承去重，全程本机模型服务。

## 2026-11-16 工作流人工审核节点

Studio阶段新增human_review=true及review_model_calls=2，要求本地router/agent_workflow_review_test.go。验收固定输入的审批恢复、终止、权限与幂等，在本地隔离fresh/upgrade库和本机上游执行。

## 文档知识库独立矩阵

`python .agents/agent-platform/database/knowledge.py --engine all` 顺序创建 SQLite、MySQL、PostgreSQL 本机隔离环境。每个引擎执行九个非执行前置阶段，再运行 `TestAgentKnowledgeDatabaseMatrix`；不读取应用 DSN，不访问远端业务库或外部模型，不改变日常工作台开关。缺少 ignored 本地知识库/公共夹具源码时必须报未完成，不能降级成构建成功。

fresh/upgrade 均先验证四张知识库新表为空，再仅在本次标记隔离库移除这些空表，由真实 `InitDB` 恢复。上传、六种拆分预览、检索、重建、幂等与 CAS、个人/工作区隔离、当前会话撤销、审计失败回滚和内容删除经生产 HTTP 路由执行。工作流 `start → knowledge → output` 验证实际检索、输入映射、历史输出冻结、跨工作区引用拒绝、删除源后新运行失败及重复调度不产生模型调用。

AI 提炼使用本机固定回复服务，经真实 Run 准入、Worker、broker 与 relay 完成一次模型调用，再通过 derive 导入新文档；核对来源文档、revision、内容摘要、分片 ID 及精确原文片段。未完成运行、其他工作区、过期 revision 或重建后失效分片不得导入；重复导入复用原收据。知识库检索节点本身不新增模型调用，创建者降为只读后不能读取包含知识原文的工作流历史。

带数据关闭连接并再次启动两轮，比较旧业务行、知识库/文档/分片/审计、独立日志库与全部结构；核对七个索引及分片唯一键冲突。公开响应按本地 `knowledge.schema.json` 校验。运行器冻结 Go 源码、参与测试、知识库公开契约和 runner；结束后重新解析九个前置及知识库原始 Go 事件，再确认自建服务正常关闭。报告只写 ignored `.local-tests/agent-platform/delivery/knowledge-*`，不把单引擎或历史结果当成本次三库通过。


## Studio目录验收

Studio矩阵要求本地`router/agent_studio_catalog_test.go`及`studio_catalog=true`、`workspace_member_search=true`收据。fresh/upgrade覆盖个人/团队目录过滤、真实分页与计数、用户名候选最小投影、成员写接线、跨租户拒绝、退出团队、禁用用户及会话撤销。使用同一冻结输入完成全部引擎；共享工作目录正在修改时可在自有忽略目录复制固定源码与本地用例执行，不能合并源版本不同的成功日志。测试不接触远端应用库。
