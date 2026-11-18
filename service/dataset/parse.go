package dataset

import (
	"bytes"
	"crypto/sha256"
	"encoding/csv"
	"encoding/hex"
	"io"
	"path"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
)

const (
	MaxFileBytes = 2 << 20
	MaxRows      = 10000
	MaxColumns   = 128
	MaxCellBytes = 32768
	PreviewRows  = 20
)

type ParsedFile struct {
	Filename  string
	Format    string
	Content   string
	SizeBytes int64
	RowCount  int64
	Columns   []string
	Preview   [][]string
	SHA256    string
}

// ParseFile accepts text formats only. Filename is display metadata and is never
// resolved against the filesystem; no importer performs network or file I/O.
func ParseFile(filename string, data []byte) (*ParsedFile, error) {
	if len(data) > MaxFileBytes {
		return nil, NewError(413, "DS_FILE_TOO_LARGE", "The file must be at most 2 MiB")
	}
	if len(data) == 0 || !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
		return nil, NewError(400, "DS_INVALID_FILE", "A nonempty UTF-8 text file without NUL bytes is required")
	}
	if filename == "" || len(filename) > 255 || strings.ContainsAny(filename, "/\\") || strings.ContainsFunc(filename, unicode.IsControl) {
		return nil, NewError(400, "DS_INVALID_FILE", "A valid filename without a path is required")
	}
	format := strings.TrimPrefix(strings.ToLower(path.Ext(filename)), ".")
	if format == "markdown" {
		format = "md"
	}
	if !slices.Contains([]string{"csv", "jsonl", "txt", "md"}, format) {
		return nil, NewError(400, "DS_INVALID_FILE", "Supported file formats are CSV, JSONL, TXT and Markdown")
	}
	parsed := &ParsedFile{Filename: filename, Format: format, Content: string(data), SizeBytes: int64(len(data)), Columns: []string{}, Preview: [][]string{}}
	hash := sha256.Sum256(data)
	parsed.SHA256 = hex.EncodeToString(hash[:])
	text := strings.TrimPrefix(string(data), "\ufeff")
	rows := make([][]string, 0, PreviewRows)
	switch format {
	case "csv":
		reader := csv.NewReader(strings.NewReader(text))
		header, err := reader.Read()
		if err != nil || len(header) == 0 || len(header) > MaxColumns {
			return nil, NewError(400, "DS_INVALID_FILE", "CSV requires a header with at most 128 columns")
		}
		seen := make(map[string]bool, len(header))
		for i := range header {
			header[i] = strings.TrimSpace(header[i])
			if header[i] == "" || len(header[i]) > 256 || seen[header[i]] {
				return nil, NewError(400, "DS_INVALID_FILE", "CSV column names must be nonempty, unique and at most 256 bytes")
			}
			seen[header[i]] = true
		}
		parsed.Columns = header
		for {
			row, err := reader.Read()
			if err == io.EOF {
				break
			}
			if err != nil {
				return nil, NewError(400, "DS_INVALID_FILE", "CSV rows must match the header and use valid quoting")
			}
			for _, cell := range row {
				if len(cell) > MaxCellBytes {
					return nil, NewError(400, "DS_INVALID_FILE", "Each cell must be at most 32 KiB")
				}
			}
			parsed.RowCount++
			if parsed.RowCount > MaxRows {
				return nil, NewError(400, "DS_INVALID_FILE", "A file may contain at most 10000 rows")
			}
			if len(rows) < PreviewRows {
				rows = append(rows, row)
			}
		}
	case "jsonl":
		objects := make([]map[string]common.RawMessage, 0, PreviewRows)
		columns := make(map[string]bool)
		for line := range strings.SplitSeq(text, "\n") {
			line = strings.TrimSpace(line)
			if line == "" {
				continue
			}
			if len(line) > 128*1024 {
				return nil, NewError(400, "DS_INVALID_FILE", "Each JSONL record must be at most 128 KiB")
			}
			object, err := common.UnmarshalJSONObjectStrict([]byte(line))
			if err != nil || len(object) == 0 {
				return nil, NewError(400, "DS_INVALID_FILE", "Each JSONL record must be a nonempty JSON object with unique keys")
			}
			for key, raw := range object {
				if key == "" || len(key) > 256 || len(raw) > MaxCellBytes {
					return nil, NewError(400, "DS_INVALID_FILE", "JSONL keys must be 1 to 256 bytes and values at most 32 KiB")
				}
				columns[key] = true
			}
			if len(columns) > MaxColumns {
				return nil, NewError(400, "DS_INVALID_FILE", "A file may contain at most 128 columns")
			}
			parsed.RowCount++
			if parsed.RowCount > MaxRows {
				return nil, NewError(400, "DS_INVALID_FILE", "A file may contain at most 10000 rows")
			}
			if len(objects) < PreviewRows {
				objects = append(objects, object)
			}
		}
		for key := range columns {
			parsed.Columns = append(parsed.Columns, key)
		}
		slices.Sort(parsed.Columns)
		for _, object := range objects {
			row := make([]string, len(parsed.Columns))
			for i, key := range parsed.Columns {
				raw, exists := object[key]
				if !exists {
					continue
				}
				if common.GetJsonType(raw) == "string" {
					if err := common.Unmarshal(raw, &row[i]); err != nil {
						return nil, err
					}
				} else {
					row[i] = string(raw)
				}
			}
			rows = append(rows, row)
		}
	default:
		parsed.Columns = []string{"text"}
		text = strings.ReplaceAll(text, "\r\n", "\n")
		text = strings.TrimSuffix(text, "\n")
		for line := range strings.SplitSeq(text, "\n") {
			if len(line) > MaxCellBytes {
				return nil, NewError(400, "DS_INVALID_FILE", "Each text line must be at most 32 KiB")
			}
			parsed.RowCount++
			if parsed.RowCount > MaxRows {
				return nil, NewError(400, "DS_INVALID_FILE", "A file may contain at most 10000 rows")
			}
			if len(rows) < PreviewRows {
				rows = append(rows, []string{line})
			}
		}
	}
	if parsed.RowCount == 0 {
		return nil, NewError(400, "DS_INVALID_FILE", "The file must contain at least one data row")
	}
	columnsJSON, err := common.Marshal(parsed.Columns)
	if err != nil {
		return nil, err
	}
	if len(columnsJSON) > 60*1024 {
		return nil, NewError(400, "DS_INVALID_FILE", "The serialized column names must be at most 60 KiB")
	}
	// Both per-cell display and the entire encoded preview are bounded. Escaping
	// and multibyte text count toward the SQL TEXT limit on every database.
	for _, row := range rows {
		for i, cell := range row {
			if utf8.RuneCountInString(cell) > 500 {
				row[i] = string([]rune(cell)[:500]) + "…"
			}
		}
	}
	for limit := 250; ; limit = max(limit/2, 1) {
		encoded, err := common.Marshal(rows)
		if err != nil {
			return nil, err
		}
		if len(encoded) <= 60*1024 {
			break
		}
		for _, row := range rows {
			for i, cell := range row {
				if utf8.RuneCountInString(cell) > limit {
					row[i] = string([]rune(cell)[:limit]) + "…"
				}
			}
		}
	}
	parsed.Preview = rows
	return parsed, nil
}
