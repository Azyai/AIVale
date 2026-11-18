# 数据集本地数据库门禁

在仓库根运行：

```powershell
python .agents/data-platform/database/matrix.py --engine all
```

支持 `mysql`、`sqlite`、`postgresql` 单引擎开发检查；完整数据集数据库验收必须三个引擎均通过。每次创建新的本地隔离主库、日志库及 fresh/upgrade 历史，先执行现有工作区迁移基线，再执行真实数据集 HTTP、SQL 字节存储、权限与故障回滚用例。不会读取应用 DSN、连接远端业务库、启动模型调用或控制日常预览实例。

复用 `.agents/agent-platform/mysql/environment.ps1` 与 `postgres/environment.ps1` 的实例所有权检查和正常停机。数据库工具路径可用 `AIVALE_TEST_MYSQL_BIN`、`AIVALE_TEST_POSTGRES_BIN` 显式指定；不会自动安装服务。SQLite 使用真实的新建文件。

测试源码与专用夹具依照仓库约定仅本地保存、由 Git 忽略。至少需要 `router/dataset_database_test.go`、现有工作区读写/迁移测试及 `.local-tests/datasets/runner_test.py`；缺失即失败，不能用构建或旧记录替代。验证证据解析器可运行 `python .local-tests/datasets/runner_test.py`。

输出写入全新的 ignored `.local-tests/datasets/acceptance-*`，保留原始 Go 事件、实际引擎版本、每个历史的 HTTP 次数、三次启动、失败回滚与收尾状态。MySQL 用例从真实引擎导出四张数据集表的 `SHOW CREATE TABLE` 至 `.local-tests/datasets/mysql-schema.sql`；这是本地生成的证据，不是允许覆盖业务表的迁移脚本。

`inputs.json` 精确列出数据集及直接共享依赖的 SHA-256，包含主库迁移注册、工作区、用户/团队/会话、JSON 与认证中间件。每个引擎另保存全部 Go 输入和差异；其他领域并发开发可以记录为差异，但不据此认证整仓冻结、知识库、业务任务或最低支持版本。数据集或直接共享依赖变化必须重跑。

只有在无关的本地 Studio 测试处于并发开发中间态、阻止整个 router 测试包编译时，才使用 `--isolate-unrelated-test`。该参数通过记录了原文件摘要与原因的 Go overlay 排除 `router/agent_personal_execution_test.go`；不修改源文件，不替换任何数据集断言，也不代表完整 router/Studio 测试通过。正式数据集测试、鉴权夹具和真实数据库阶段仍必须执行，不能跳过。
