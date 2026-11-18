// Package agentresources provides bounded, deterministic workflow resources.
// Built-in tools never open files, make network requests or execute scripts.
package agentresources

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/csv"
	"encoding/hex"
	"errors"
	"html"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/QuantumNous/new-api/common"
)

const MaxText = 32 * 1024

var headingPattern = regexp.MustCompile(`^#{1,6}\s+`)
var urlPattern = regexp.MustCompile(`https?://[^\s<>"\x60]+`)

func ExecuteTool(id, input string) (string, error) {
	if len(input) > MaxText || !utf8.ValidString(input) {
		return "", errors.New("tool input exceeds its text limit")
	}
	var output string
	var value any
	var err error
	lines := strings.Split(strings.ReplaceAll(input, "\r\n", "\n"), "\n")
	switch id {
	case "trim":
		output = strings.TrimSpace(input)
	case "lowercase":
		output = strings.ToLower(input)
	case "uppercase":
		output = strings.ToUpper(input)
	case "lines-nonempty":
		items := []string{}
		for _, line := range lines {
			if strings.TrimSpace(line) != "" {
				items = append(items, line)
			}
		}
		output = strings.Join(items, "\n")
	case "lines-unique":
		seen := map[string]bool{}
		items := []string{}
		for _, line := range lines {
			if !seen[line] {
				seen[line] = true
				items = append(items, line)
			}
		}
		output = strings.Join(items, "\n")
	case "lines-sort":
		slices.Sort(lines)
		output = strings.Join(lines, "\n")
	case "lines-reverse":
		slices.Reverse(lines)
		output = strings.Join(lines, "\n")
	case "word-count":
		output = strconv.Itoa(len(strings.Fields(input)))
	case "character-count":
		output = strconv.Itoa(utf8.RuneCountInString(input))
	case "line-count":
		count := len(lines)
		if input == "" {
			count = 0
		}
		output = strconv.Itoa(count)
	case "json-format", "json-compact":
		var wire []byte
		wire, err = common.FormatJSON([]byte(input), id == "json-format")
		output = string(wire)
	case "json-keys", "json-values", "json-entries":
		object, parseErr := common.UnmarshalJSONObjectStrict([]byte(input))
		if parseErr != nil {
			return "", errors.New("expected a JSON object with unique keys")
		}
		keys := make([]string, 0, len(object))
		for key := range object {
			keys = append(keys, key)
		}
		slices.Sort(keys)
		items := []any{}
		for _, key := range keys {
			switch id {
			case "json-keys":
				items = append(items, key)
			case "json-values":
				items = append(items, object[key])
			default:
				items = append(items, []any{key, object[key]})
			}
		}
		value = items
	case "array-length", "array-flatten":
		var array []common.RawMessage
		if strings.TrimSpace(input) == "null" || common.UnmarshalJsonStr(input, &array) != nil {
			return "", errors.New("expected a JSON array")
		}
		if id == "array-length" {
			value = len(array)
		} else {
			items := []common.RawMessage{}
			for _, item := range array {
				var nested []common.RawMessage
				if len(item) > 0 && item[0] == '[' && common.Unmarshal(item, &nested) == nil {
					items = append(items, nested...)
				} else {
					items = append(items, item)
				}
			}
			value = items
		}
	case "csv-to-json":
		reader := csv.NewReader(strings.NewReader(input))
		reader.FieldsPerRecord = -1
		value, err = reader.ReadAll()
	case "json-to-csv":
		var rows [][]string
		if err = common.UnmarshalJsonStr(input, &rows); err == nil {
			var result strings.Builder
			writer := csv.NewWriter(&result)
			err = writer.WriteAll(rows)
			output = result.String()
		}
	case "base64-encode":
		output = base64.StdEncoding.EncodeToString([]byte(input))
	case "base64-decode":
		var decoded []byte
		decoded, err = base64.StdEncoding.DecodeString(input)
		output = string(decoded)
	case "url-encode":
		output = url.QueryEscape(input)
	case "url-decode":
		output, err = url.QueryUnescape(input)
	case "url-parse":
		var parsed *url.URL
		parsed, err = url.Parse(input)
		if err == nil {
			value = map[string]any{"scheme": parsed.Scheme, "host": parsed.Host, "path": parsed.Path, "query": parsed.Query(), "fragment": parsed.Fragment}
		}
	case "sha256":
		digest := sha256.Sum256([]byte(input))
		output = hex.EncodeToString(digest[:])
	case "markdown-headings":
		items := []string{}
		for _, line := range lines {
			if headingPattern.MatchString(line) {
				items = append(items, line)
			}
		}
		output = strings.Join(items, "\n")
	case "markdown-escape":
		output = strings.NewReplacer("\\", "\\\\", "*", "\\*", "_", "\\_", "[", "\\[", "]", "\\]", "`", "\\`", "#", "\\#", "<", "&lt;", ">", "&gt;").Replace(input)
	case "html-escape":
		output = html.EscapeString(input)
	case "html-unescape":
		output = html.UnescapeString(input)
	case "extract-urls":
		matches := urlPattern.FindAllString(input, -1)
		if matches == nil {
			matches = []string{}
		}
		value = matches
	default:
		return "", errors.New("unknown built-in tool")
	}
	if err != nil {
		return "", errors.New("input does not match the tool format")
	}
	if value != nil {
		var wire []byte
		wire, err = common.Marshal(value)
		if err != nil {
			return "", errors.New("tool output could not be encoded")
		}
		output = string(wire)
	}
	if len(output) > MaxText || !utf8.ValidString(output) {
		return "", errors.New("tool output exceeds its text limit")
	}
	return output, nil
}
