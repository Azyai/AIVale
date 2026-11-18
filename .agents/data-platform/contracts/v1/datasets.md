# 数据集资产 API v1

本契约定义数据与知识中的有界文本数据集资产。数据集独立于知识库、Agent 执行、模型训练与模型权重，不创建模型请求、计费或后台导入任务。所有权复用现有个人或团队 Workspace；客户端不能声明 Team、所有者、角色或有效权限。

## 权限与身份

- 浏览器管理入口：`/api/data/workspaces/{workspace_id}/datasets`。使用现有管理会话鉴权；模型 Key、PAT 和旧访问令牌均不接受。数据集路由不依赖 Agent worker、MCP 或 `runtime_ready`。
- 列表、详情、版本预览及下载要求当前 `workspace:read`；修改要求已有 `agent:write` 权限，即个人所有者或团队工作区管理员/开发者。普通查看者和操作员可以读取，不能修改。全局管理员身份不授予其他用户或团队的数据访问权。
- 每次请求由后端检查当前用户、会话、工作区归属、成员、角色和状态；写入在短事务内重新锁定这些事实。暂停工作区不接受写操作，归档或不可见工作区不返回资源。
- 工作区选择复用现有 `GET /api/agent-platform/workspaces`；个人空间通过 `PUT /api/agent-platform/personal-workspace` 显式创建。这些已有入口继续使用自身的 platform 开关，不因数据集接口而放宽。

## 数据类型

ID 为规范正十进制字符串，范围为有符号 int64；不接受前导零、符号、数字 JSON 或指数形式。时间为 UTC Unix 毫秒，revision 为正的 JavaScript 安全整数。

Dataset：

```json
{
  "id": "41",
  "workspace_id": "7",
  "name": "文本评测样本",
  "description": "说明",
  "purpose": "evaluation",
  "revision": 2,
  "latest_version_id": "92",
  "version_count": 1,
  "total_bytes": 128,
  "created_at": 1794787200000,
  "updated_at": 1794787260000
}
```

空数据集的 `latest_version_id` 为 null，其余计数为 0。名称修剪首尾空白后为 1–128 个 Unicode 字符、最多 512 字节，不能含控制字符；说明最多 4096 UTF-8 字节。purpose 为 `general`、`evaluation` 或 `retrieval`，表示资产用途，不自动开启检索或训练。

Version：

```json
{
  "id": "92",
  "dataset_id": "41",
  "version": 1,
  "filename": "sample.csv",
  "format": "csv",
  "size_bytes": 128,
  "row_count": 2,
  "columns": ["question", "answer"],
  "sha256": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "created_at": 1794787260000
}
```

版本详情增加 `preview: string[][]`，按 columns 顺序展示最多前 20 行。单元格预览最多 500 个 Unicode 字符，宽表按整个编码后预览最多 60 KiB 进一步缩短单元格，使用省略号表示缩短。预览不渲染 HTML/Markdown，也不改变源内容。版本列表与上传回执不包含 preview。

## HTTP 操作

成功 JSON 为 `{success:true,code:"OK",message:"",request_id,data}`，创建返回 201，其余成功返回 200；错误为 `{success:false,code,message,request_id,data:{field_errors:[],retryable:false}}`。已有 AG 错误可以携带具体 field_errors。JSON 响应和下载均 `Cache-Control: no-store`。

| 方法与相对路径 | 输入 | data / 响应 |
| --- | --- | --- |
| GET 集合 | 单值 `page`、`page_size`、`q` | `{items:Dataset[],total,page,page_size}` |
| POST 集合 | JSON `{name,description?,purpose?}`；Idempotency-Key | Dataset，201 |
| GET `/{dataset_id}` | 无查询参数 | Dataset |
| PATCH `/{dataset_id}` | JSON `{name,description?,purpose?,expected_revision}` | Dataset |
| DELETE `/{dataset_id}` | JSON `{expected_revision}` | `{id,deleted:true}` |
| GET `/{dataset_id}/versions` | 无查询参数 | `{items:Version[],total,page:1,page_size:20}` |
| POST `/{dataset_id}/versions` | multipart：一个 file、一个 expected_revision；Idempotency-Key | `{dataset:Dataset,version:Version}`，201 |
| GET `/{dataset_id}/versions/{version_id}` | 无查询参数 | Version 加 preview |
| GET `/{dataset_id}/versions/{version_id}/download` | 无查询参数 | 原始字节，attachment、application/octet-stream、nosniff |

列表默认 page=1、page_size=20，每页 1–100，顺序固定为 updated_at desc、id desc。q 最多 128 字符/512 字节，为名称和说明中区分大小写的字面子串。`%`、`_` 不作为通配符。拒绝畸形编码、未知或重复参数、可配置排序。版本至多 20 个，版本集合返回整个有界集合。

元数据 PATCH 为完整表单：name 必填；description 缺省为空，purpose 缺省 general。JSON 必须为 UTF-8 对象，拒绝未知字段、重复字段、null、压缩正文及拼接文档，正文最多 1 MiB。删除不接受元数据字段。上传只接受规定的两个 multipart part，不使用磁盘临时文件，不接受路径、URL、归档或网络导入。

## 同步导入、版本和配额

上传先在内存中完成有界解析，随后在一个 SQL 事务中创建版本、源内容、更新数据集指针/统计及写入收据。201 表示已经完成；没有后台任务、排队或虚构处理进度。解析失败时没有资源或文件残留，用户修正文件后可重新提交。事务失败不产生半成品版本，页面可通过 GET 查询当前事实。

- 支持 CSV、JSONL、TXT、MD；`.markdown` 按 md 处理。仅接受非空 UTF-8，拒绝原始 NUL 字节；文件名为最多 255 字节的展示元数据，拒绝目录分隔符及控制字符，绝不用于寻址。
- 每文件最多 **2 MiB（含边界）**，最多 10000 行、128 列、每值/文本行最多 32 KiB。JSONL 单记录最多 128 KiB。
- CSV 必须有非空、唯一的表头并至少一条数据，行列数量一致；表头修剪空白后每列名最多 256 字节。JSONL 每个非空行必须为非空对象，拒绝重复键；列为全部对象键的有界并集。TXT/Markdown 按行计数，不执行或渲染内容。
- 列名编码后最多 60 KiB，预览编码后最多 60 KiB；这些限制与原始内容大小分别执行，保证 MySQL TEXT 可保存元数据。
- 每工作区最多 **100 个数据集、100 MiB 源内容**；每数据集最多 **20 个不可变版本**。存储用量是该工作区所有数据集 total_bytes 之和。写操作锁定工作区后检查配额，多个编辑者不能通过并发请求突破上限。
- 每次上传追加新的版本号，从 1 连续增加；不提供覆盖版本或单独删除历史版本的命令。名称、说明、用途的修改不改变历史版本。SHA-256 与下载字节均对应上传的原始内容，BOM、CRLF 等不会因解析而被重写。

## CAS、幂等与审计

创建 revision=1；元数据修改或成功上传各加 1。PATCH、DELETE 和上传必须携带 expected_revision，事务内比较并以条件更新/删除核验 affected rows，冲突返回 409。旧 revision 不会覆盖新事实；上传幂等重放先校验原收据，因此可在 revision 已增加时返回原结果。

POST 创建和上传要求单个 16–128 个可见 ASCII 字符的 Idempotency-Key。范围为工作区和当前主体；持久化仅保存带 `request:` 域的 Key SHA-256，操作、实际目标及规范化输入摘要绑定同一收据。相同 key/输入返回原来的不可变响应；不同输入返回 DS_IDEMPOTENCY_CONFLICT。收据保留且不复用；数据集删除后旧创建/上传请求返回不可见，不会重建资产。重放仍重新验证当前权限，不能绕过撤权。

创建/上传收据记录 operation、actor、workspace、dataset/version 引用和时间；元数据修改/删除在同一表写入固定审计引用及 revision。内部审计 key 使用独立 `audit:` 哈希域，不能与任何客户端 key 冲突。修改/删除审计不保存名称、说明、文件正文、凭据、原始幂等 key 或认证令牌；读取接口不暴露收据。审计失败必须回滚业务修改。

## SQL 存储与删除

只在主库增量建立以下四表；独立日志库不创建它们，不覆盖现有用户、团队、钱包、渠道或工作区数据。主键由 GORM 生成。

| 表 | 字段概要和约束 |
| --- | --- |
| ds_datasets | id、team_id、workspace_id、name、description、purpose、revision、latest_version_id、version_count、total_bytes、created_by、created_at、updated_at；workspace 索引 |
| ds_dataset_versions | id、team_id、workspace_id、dataset_id、version、filename、format、size_bytes、row_count、columns_json、preview_json、sha256、created_by、created_at；唯一(dataset_id,version)，workspace 索引 |
| ds_dataset_files | id、workspace_id、dataset_id、version_id、content；唯一 version_id，workspace/dataset 索引；有界 UTF-8 原始文本与元数据分离 |
| ds_dataset_receipts | id、workspace_id、actor_id、key_hash、request_hash、operation、dataset_id、version_id、response_json、created_at；唯一(workspace_id,actor_id,key_hash) |

新表引用和时间使用 bigint；JSON 元数据使用普通 TEXT。content 按 2 MiB 容量映射为数据库字符串：MySQL 为 MEDIUMTEXT，PostgreSQL 为有界 varchar，SQLite 为 TEXT。不使用数据库 JSON 专用类型、数据库文件路径或向量列。正式发布前必须在真实三库 fresh/upgrade、重复启动、旧数据保留及唯一约束上验证；版本兼容结论只覆盖实际验证引擎，不自动认证最低支持版本。

DELETE 在同一事务中永久移除数据集、所有版本及源内容，保留幂等/审计元数据收据。当前切片没有 Run、知识检索、评测或训练消费者引用。未来任何消费者接入前必须先增加受控版本引用、删除前引用检查及其留存策略；不能直接沿用本切片的无引用删除假设。

## 错误与能力边界

| code | HTTP | 语义 |
| --- | --- | --- |
| AG_AUTH_REQUIRED | 401 | 无有效管理会话、过期或撤销 |
| AG_RESOURCE_NOT_FOUND | 404 | 资源不存在或当前主体不可见 |
| AG_PERMISSION_DENIED | 403 | 有读取范围但没有所需写权限，或状态禁止修改 |
| AG_INVALID_ARGUMENT | 400 | ID、查询、元数据、正文或revision格式非法 |
| AG_PAYLOAD_TOO_LARGE | 413 | JSON 正文超过边界 |
| DS_INVALID_FILE | 400 | 文件编码、类型、格式、行列或元数据限制非法 |
| DS_FILE_TOO_LARGE | 413 | 文件超过 2 MiB |
| DS_LIMIT_EXCEEDED | 409 | 数据集数、版本数或工作区存储配额耗尽 |
| DS_REVISION_CONFLICT | 409 | 当前数据集 revision 已改变 |
| DS_IDEMPOTENCY_CONFLICT | 409 | 相同 key 绑定了其他输入或目标 |
| AG_INTERNAL_ERROR | 500 | 安全的固定内部错误，不透出 SQL/路径/内容 |

本切片不提供网络抓取、训练、向量索引、嵌入/重排序、知识问答、自动消费者绑定、对象存储或后台 ingestion job。公开样本是可下载的文本与来源/许可声明，导入仍经上述个人/团队授权及真实创建/上传 API，不因样本目录出现而成为已有用户资产。

安全依据为 OWASP ASVS 5.0.0 的 7.2.1、7.4.1、8.2.1、8.2.2、8.3.1、8.4.1，以及 Authentication、Session Management、Authorization、File Upload Cheat Sheets；这些是本接口适用的校验依据，不代表全站 ASVS 认证。测试源码和执行证据按仓库约定留在 ignored 本地目录，新克隆或仅构建成功不代表这些行为已经验收。
