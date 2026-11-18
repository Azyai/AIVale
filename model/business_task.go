package model

// BusinessTask 保存工作区业务目标；执行与模型费用仍由既有 Run 负责。
type BusinessTask struct {
	ID                    int64  `gorm:"primaryKey;comment:业务任务主键"`
	TeamID                int64  `gorm:"type:bigint;not null;comment:所属团队，个人空间为0"`
	WorkspaceID           int64  `gorm:"type:bigint;not null;index:idx_biz_tasks_scope_created,priority:1;index:idx_biz_tasks_scope_status,priority:1;comment:所属工作区"`
	CreatorUserID         int64  `gorm:"type:bigint;not null;index:idx_biz_tasks_creator,priority:1;comment:发布者用户引用"`
	AssigneeUserID        *int64 `gorm:"type:bigint;index:idx_biz_tasks_assignee,priority:1;comment:唯一承接人，未定榜为空"`
	Kind                  string `gorm:"type:varchar(16);not null;comment:协作方式task或bounty，不涉及资金"`
	Title                 string `gorm:"type:varchar(640);not null;comment:任务标题，最多160个字符"`
	Description           string `gorm:"type:text;not null;comment:业务目标，最多16KiB UTF8"`
	AcceptanceCriteria    string `gorm:"type:text;not null;comment:验收标准，最多8KiB UTF8"`
	RewardNote            string `gorm:"type:text;not null;comment:非资金协作说明，最多1KiB"`
	CancellationReason    string `gorm:"type:text;not null;comment:取消原因，未取消为空串"`
	DeadlineAt            int64  `gorm:"type:bigint;not null;comment:交付截止UTC毫秒，0表示未设置"`
	ApplicationDeadlineAt int64  `gorm:"type:bigint;not null;comment:应榜截止UTC毫秒，普通任务为0"`
	Status                string `gorm:"type:varchar(24);not null;index:idx_biz_tasks_scope_status,priority:2;comment:draft/open/assigned/in_progress/submitted/accepted/cancelled"`
	Revision              int64  `gorm:"type:bigint;not null;comment:乐观并发版本，初值1"`
	CreatedAt             int64  `gorm:"type:bigint;not null;autoCreateTime:false;index:idx_biz_tasks_scope_created,priority:2;comment:创建UTC毫秒"`
	UpdatedAt             int64  `gorm:"type:bigint;not null;autoUpdateTime:false;comment:最后变更UTC毫秒"`
}

func (BusinessTask) TableName() string { return "biz_tasks" }

// BusinessTaskApplication 同任务同成员只有一条记录；撤回后允许显式重新应榜。
type BusinessTaskApplication struct {
	ID          int64  `gorm:"primaryKey;comment:应榜主键"`
	TeamID      int64  `gorm:"type:bigint;not null;comment:所属团队"`
	WorkspaceID int64  `gorm:"type:bigint;not null;comment:所属工作区"`
	TaskID      int64  `gorm:"type:bigint;not null;uniqueIndex:uq_biz_application_user,priority:1;comment:业务任务引用"`
	UserID      int64  `gorm:"type:bigint;not null;uniqueIndex:uq_biz_application_user,priority:2;index:idx_biz_application_user,priority:1;comment:同工作区应榜人"`
	Note        string `gorm:"type:text;not null;comment:应榜说明，最多2KiB，仅本人和发布者可见"`
	Status      string `gorm:"type:varchar(24);not null;comment:active/withdrawn/selected/not_selected"`
	CreatedAt   int64  `gorm:"type:bigint;not null;autoCreateTime:false;comment:首次应榜UTC毫秒"`
	UpdatedAt   int64  `gorm:"type:bigint;not null;autoUpdateTime:false;comment:最后变更UTC毫秒"`
}

func (BusinessTaskApplication) TableName() string { return "biz_task_applications" }

// BusinessTaskDelivery 保留每次交付正文及验收决定，不把 Run 成功等同业务验收。
type BusinessTaskDelivery struct {
	ID          int64  `gorm:"primaryKey;comment:交付主键"`
	TeamID      int64  `gorm:"type:bigint;not null;comment:所属团队"`
	WorkspaceID int64  `gorm:"type:bigint;not null;comment:所属工作区"`
	TaskID      int64  `gorm:"type:bigint;not null;uniqueIndex:uq_biz_delivery_version,priority:1;comment:业务任务引用"`
	UserID      int64  `gorm:"type:bigint;not null;comment:交付人用户引用"`
	Version     int64  `gorm:"type:bigint;not null;uniqueIndex:uq_biz_delivery_version,priority:2;comment:从1递增的交付版本"`
	Content     string `gorm:"type:text;not null;comment:交付正文，最多32KiB UTF8"`
	RunID       *int64 `gorm:"type:bigint;comment:本人同作用域已成功Run引用，无关联为空"`
	ReviewNote  string `gorm:"type:text;not null;comment:退回原因，最多2KiB，未退回为空串"`
	Status      string `gorm:"type:varchar(16);not null;comment:submitted/rejected/accepted"`
	CreatedAt   int64  `gorm:"type:bigint;not null;autoCreateTime:false;comment:交付UTC毫秒"`
	ReviewedAt  int64  `gorm:"type:bigint;not null;comment:验收UTC毫秒，未决定为0"`
}

func (BusinessTaskDelivery) TableName() string { return "biz_task_deliveries" }

// BusinessTaskRunLink 将既有Run限定关联至一个业务任务，不承载执行状态。
type BusinessTaskRunLink struct {
	ID          int64 `gorm:"primaryKey;comment:关联主键"`
	TeamID      int64 `gorm:"type:bigint;not null;comment:所属团队"`
	WorkspaceID int64 `gorm:"type:bigint;not null;comment:所属工作区"`
	TaskID      int64 `gorm:"type:bigint;not null;index:idx_biz_run_link_task;comment:业务任务引用"`
	RunID       int64 `gorm:"type:bigint;not null;uniqueIndex:uq_biz_run_link_run;comment:唯一既有Run引用"`
	CreatedAt   int64 `gorm:"type:bigint;not null;autoCreateTime:false;comment:首次关联UTC毫秒"`
}

func (BusinessTaskRunLink) TableName() string { return "biz_task_run_links" }

// BusinessTaskEvent 与状态变更原子提交，只存身份引用及固定动作，不复制业务正文。
type BusinessTaskEvent struct {
	ID             int64  `gorm:"primaryKey;comment:审计事件主键"`
	TeamID         int64  `gorm:"type:bigint;not null;comment:所属团队"`
	WorkspaceID    int64  `gorm:"type:bigint;not null;comment:所属工作区"`
	TaskID         int64  `gorm:"type:bigint;not null;uniqueIndex:uq_biz_event_revision,priority:1;comment:业务任务引用"`
	ActorUserID    int64  `gorm:"type:bigint;not null;comment:实际操作者引用"`
	Operation      string `gorm:"type:varchar(24);not null;comment:固定业务动作，不包含用户输入"`
	PreviousStatus string `gorm:"type:varchar(24);not null;comment:变更前状态，创建为空串"`
	Status         string `gorm:"type:varchar(24);not null;comment:变更后状态"`
	Revision       int64  `gorm:"type:bigint;not null;uniqueIndex:uq_biz_event_revision,priority:2;comment:变更提交后的任务版本"`
	ReasonHash     string `gorm:"type:varchar(64);not null;comment:原因SHA256，不保存原文或秘密"`
	RequestID      string `gorm:"type:varchar(64);not null;comment:服务器关联标识"`
	CreatedAt      int64  `gorm:"type:bigint;not null;autoCreateTime:false;comment:提交UTC毫秒"`
}

func (BusinessTaskEvent) TableName() string { return "biz_task_events" }

// BusinessTaskReceipt 保存不可变成功收据；到期不自动复用Key，重放仍复验实时授权。
type BusinessTaskReceipt struct {
	ID           int64  `gorm:"primaryKey;comment:幂等收据主键"`
	TeamID       int64  `gorm:"type:bigint;not null;comment:所属团队"`
	WorkspaceID  int64  `gorm:"type:bigint;not null;comment:所属工作区"`
	ActorUserID  int64  `gorm:"type:bigint;not null;comment:实际操作者引用"`
	ScopeHash    string `gorm:"type:varchar(64);not null;uniqueIndex:uq_biz_receipt_key,priority:1;comment:工作区主体动作摘要"`
	KeyHash      string `gorm:"type:varchar(64);not null;uniqueIndex:uq_biz_receipt_key,priority:2;comment:幂等Key摘要，不存原文"`
	RequestHash  string `gorm:"type:varchar(64);not null;comment:目标与规范业务请求摘要"`
	TaskID       int64  `gorm:"type:bigint;not null;comment:已提交任务引用"`
	ResponseJSON string `gorm:"type:text;not null;comment:不可变安全成功收据JSON"`
	ExpiresAt    int64  `gorm:"type:bigint;not null;comment:最早保留截止UTC毫秒，24小时"`
	CreatedAt    int64  `gorm:"type:bigint;not null;autoCreateTime:false;comment:提交UTC毫秒"`
}

func (BusinessTaskReceipt) TableName() string { return "biz_task_receipts" }
