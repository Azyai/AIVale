# 个人工作区 HTTP 契约 v1

`GET /api/agent-platform/personal-workspace` 和 `PUT /api/agent-platform/personal-workspace` 受平台总开关控制，需要通过 `Authorization: Bearer …` 提交当前有效的管理会话。Cookie、PAT 和模型 Key 不能用来访问本接口。服务端从当前会话确定所有者；请求没有可替换的路径标识、查询参数或所有者字段。团队归属及角色不影响个人工作区，平台管理员也仅能通过此接口访问自己的空间。

GET 不创建记录。首次读取成功返回 HTTP 200，公共响应信封中的 `data` 为 `{ "workspace": null }`。

PUT 使用 `application/json`，准确接收三个必填字段：

```json
{
  "name": "我的研究空间",
  "description": "保存本人的研究工作区信息",
  "expected_revision": 0
}
```

- `name` 去除前后空白，必须为 1–128 个 Unicode 字符；`description` 最多 4096 UTF-8 字节，可为空字符串。两者均不接收 NUL 字符或 `null`。
- `expected_revision` 是规范拼写的非负 JSON 安全整数。`0` 仅能首次创建，初始 `revision` 为 `1`。正数必须与现有版本相同，成功后版本加一。记录不存在而使用正版本，或记录已存在而再次用 `0`，均返回 `409 AG_DRAFT_REVISION_CONFLICT`，不覆盖数据。
- GET 和 PUT 成功时，公共响应信封中的 `data.workspace` 包含 `workspace_id`、`name`、`description`、`revision`、`updated_at`。`workspace_id` 为规范正 int64 十进制字符串；旧元数据尚未升级时为 `null`。`updated_at` 是 UTC Unix 毫秒时间戳；不返回所有者、团队或内部策略。
- 失败使用固定公共错误信封。总开关关闭返回 `503 AG_RUNTIME_UNAVAILABLE`，会话缺失或失效返回 `401 AG_AUTH_REQUIRED`，请求格式或字段不符合契约返回 `400 AG_INVALID_ARGUMENT`。响应设置 `Cache-Control: no-store`。

每个账号最多一条记录。PUT 在同一事务内创建或关联真正的个人资源容器，并同步名称、描述；旧元数据在下一次显式保存时升级，GET 不产生写入。容器使用 `ag_workspaces.team_id=0` 和唯一 `owner_user_id`，不创建隐藏 Team 或成员，不修改用户当前 Team。个人资源的读取和修改均检查当前有效会话及实时所有权，管理员身份不能读取别人的个人空间。

取得 `workspace_id` 后使用既有 `/workspaces/:workspace_id/agents`、版本、Run 及新增工作流接口。个人模型执行选择本人个人 AIToken Key，沿用个人钱包和既有账本；团队 Key 不可混用。个人空间暂不开放成员、授权、凭据、MCP 或模型 Key 作为公开 Agent 调用身份。加入或离开 Team 不改变个人资源所有权。

工作区详情新增可选 `personal: true`；团队响应省略此字段。团队列表仍只列出团队空间，个人入口通过本接口定位。Key 目录和工作流契约见 `workflows.openapi.json`。
