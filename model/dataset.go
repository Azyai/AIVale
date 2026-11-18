package model

// Dataset assets share the existing workspace identity; content is deliberately
// bounded UTF-8 text in the main SQL database, separate from metadata queries.
type Dataset struct {
	ID              int64  `gorm:"primaryKey"`
	TeamID          int64  `gorm:"type:bigint;not null"`
	WorkspaceID     int64  `gorm:"type:bigint;not null;index:idx_ds_workspace_id,priority:1"`
	Name            string `gorm:"size:512;not null"`
	Description     string `gorm:"type:text;not null"`
	Purpose         string `gorm:"size:16;not null"`
	Revision        int64  `gorm:"type:bigint;not null"`
	LatestVersionID int64  `gorm:"type:bigint;not null"`
	VersionCount    int64  `gorm:"type:bigint;not null"`
	TotalBytes      int64  `gorm:"type:bigint;not null"`
	CreatedBy       int64  `gorm:"type:bigint;not null"`
	CreatedAt       int64  `gorm:"type:bigint;not null;autoCreateTime:false"`
	UpdatedAt       int64  `gorm:"type:bigint;not null;autoUpdateTime:false"`
}

func (Dataset) TableName() string { return "ds_datasets" }

type DatasetVersion struct {
	ID          int64  `gorm:"primaryKey"`
	TeamID      int64  `gorm:"type:bigint;not null"`
	WorkspaceID int64  `gorm:"type:bigint;not null;index:idx_ds_version_workspace"`
	DatasetID   int64  `gorm:"type:bigint;not null;uniqueIndex:ux_ds_version_number,priority:1"`
	Version     int64  `gorm:"type:bigint;not null;uniqueIndex:ux_ds_version_number,priority:2"`
	Filename    string `gorm:"size:255;not null"`
	Format      string `gorm:"size:16;not null"`
	SizeBytes   int64  `gorm:"type:bigint;not null"`
	RowCount    int64  `gorm:"type:bigint;not null"`
	ColumnsJSON string `gorm:"type:text;not null"`
	PreviewJSON string `gorm:"type:text;not null"`
	SHA256      string `gorm:"size:64;not null"`
	CreatedBy   int64  `gorm:"type:bigint;not null"`
	CreatedAt   int64  `gorm:"type:bigint;not null;autoCreateTime:false"`
}

func (DatasetVersion) TableName() string { return "ds_dataset_versions" }

// Content uses a separate table so listing versions never selects source text.
// GORM maps the 2 MiB size to MySQL MEDIUMTEXT, PostgreSQL varchar(2097152)
// and SQLite TEXT; a MySQL TEXT column alone would be too small.
type DatasetFile struct {
	ID          int64  `gorm:"primaryKey"`
	WorkspaceID int64  `gorm:"type:bigint;not null;index:idx_ds_file_workspace"`
	DatasetID   int64  `gorm:"type:bigint;not null;index:idx_ds_file_dataset"`
	VersionID   int64  `gorm:"type:bigint;not null;uniqueIndex:ux_ds_file_version"`
	Content     string `gorm:"size:2097152;not null"`
}

func (DatasetFile) TableName() string { return "ds_dataset_files" }

// Durable receipts contain metadata, hashes and actor identity. Create/upload
// retain their safe response; update/delete retain only fixed audit references.
// All survive deletion so a lost response cannot recreate an asset on retry.
type DatasetReceipt struct {
	ID           int64  `gorm:"primaryKey"`
	WorkspaceID  int64  `gorm:"type:bigint;not null;uniqueIndex:ux_ds_receipt_scope,priority:1"`
	ActorID      int64  `gorm:"type:bigint;not null;uniqueIndex:ux_ds_receipt_scope,priority:2"`
	KeyHash      string `gorm:"size:64;not null;uniqueIndex:ux_ds_receipt_scope,priority:3"`
	RequestHash  string `gorm:"size:64;not null"`
	Operation    string `gorm:"size:32;not null"`
	DatasetID    int64  `gorm:"type:bigint;not null"`
	VersionID    int64  `gorm:"type:bigint;not null"`
	ResponseJSON string `gorm:"type:text;not null"`
	CreatedAt    int64  `gorm:"type:bigint;not null;autoCreateTime:false"`
}

func (DatasetReceipt) TableName() string { return "ds_dataset_receipts" }
