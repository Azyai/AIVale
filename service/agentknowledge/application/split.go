package application

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"io"
	"path"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

func DefaultOptions() agenttypes.KnowledgeSplitOptions {
	return agenttypes.KnowledgeSplitOptions{SplitMode: "recursive", ChunkSize: 800, ChunkOverlap: 100, ChildChunkSize: 250}
}

func ValidateOptions(o agenttypes.KnowledgeSplitOptions) error {
	if !slices.Contains([]string{"recursive", "heading", "paragraph", "fixed", "qa", "parent_child"}, o.SplitMode) {
		return agenttypes.NewInvalidArgument("split_mode", "Choose recursive, heading, paragraph, fixed, qa or parent_child")
	}
	if o.ChunkSize < 100 || o.ChunkSize > 2000 {
		return agenttypes.NewInvalidArgument("chunk_size", "Chunk size must be between 100 and 2000 characters")
	}
	if o.ChunkOverlap < 0 || o.ChunkOverlap > 400 || o.ChunkOverlap >= o.ChunkSize {
		return agenttypes.NewInvalidArgument("chunk_overlap", "Overlap must be between 0 and 400 and smaller than the chunk size")
	}
	if o.ChildChunkSize < 50 || o.ChildChunkSize > 1000 || o.SplitMode == "parent_child" && o.ChildChunkSize >= o.ChunkSize {
		return agenttypes.NewInvalidArgument("child_chunk_size", "Child chunks must be between 50 and 1000 characters and smaller than parent chunks")
	}
	if o.SplitMode == "parent_child" && o.ChunkOverlap >= o.ChildChunkSize {
		return agenttypes.NewInvalidArgument("chunk_overlap", "Parent-child overlap must be smaller than the child chunk size")
	}
	return nil
}

func PrepareDocument(name string, data []byte, options agenttypes.KnowledgeSplitOptions) (PreparedDocument, error) {
	if len(data) == 0 || len(data) > MaxFileBytes {
		return PreparedDocument{}, agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
	}
	if !utf8.ValidString(name) || name == "" || len(name) > 256 || strings.ContainsAny(name, "/\\") || strings.ContainsFunc(name, unicode.IsControl) {
		return PreparedDocument{}, agenttypes.NewInvalidArgument("file", "Use a filename up to 256 UTF-8 bytes without directory components")
	}
	if err := ValidateOptions(options); err != nil {
		return PreparedDocument{}, err
	}
	var content, mediaType string
	switch strings.ToLower(path.Ext(name)) {
	case ".txt", ".md", ".markdown":
		if !utf8.Valid(data) || bytes.ContainsRune(data, 0) {
			return PreparedDocument{}, agenttypes.NewInvalidArgument("file", "Text documents must use UTF-8 encoding without binary content")
		}
		content, mediaType = strings.TrimPrefix(string(data), "\ufeff"), "text/plain"
		if strings.ToLower(path.Ext(name)) != ".txt" {
			mediaType = "text/markdown"
		}
	case ".docx":
		var err error
		content, err = extractDOCX(data)
		if err != nil {
			return PreparedDocument{}, err
		}
		mediaType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	default:
		return PreparedDocument{}, agenttypes.NewInvalidArgument("file", "Supported formats are UTF-8 TXT, Markdown and DOCX; PDF and OCR are not supported")
	}
	content = strings.TrimSpace(strings.ReplaceAll(strings.ReplaceAll(content, "\r\n", "\n"), "\r", "\n"))
	if content == "" {
		return PreparedDocument{}, agenttypes.NewInvalidArgument("file", "The document has no extractable text")
	}
	if len(content) > MaxTextBytes {
		return PreparedDocument{}, agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
	}
	chunks, err := Split(content, options)
	if err != nil {
		return PreparedDocument{}, err
	}
	return PreparedDocument{Name: name, MediaType: mediaType, Content: content, ContentHash: Digest(content), ByteSize: len(data), Options: options, Chunks: chunks}, nil
}

// Only the document XML is read; relationships, macros, embedded files and
// external entities are never followed. Both archive and expansion are bounded.
func extractDOCX(data []byte) (string, error) {
	invalid := agenttypes.NewInvalidArgument("file", "The DOCX document is invalid or has no supported document text")
	archive, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil || len(archive.File) > 2048 {
		return "", invalid
	}
	var document *zip.File
	for _, entry := range archive.File {
		if entry.Name == "word/document.xml" {
			if document != nil || entry.UncompressedSize64 > 4<<20 {
				return "", agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
			}
			document = entry
		}
	}
	if document == nil {
		return "", invalid
	}
	reader, err := document.Open()
	if err != nil {
		return "", invalid
	}
	defer reader.Close()
	wire, err := io.ReadAll(io.LimitReader(reader, (4<<20)+1))
	if err != nil || len(wire) > 4<<20 {
		return "", invalid
	}
	decoder := xml.NewDecoder(bytes.NewReader(wire))
	var output, paragraph strings.Builder
	inText, heading, depth := false, false, 0
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return "", invalid
		}
		switch token := token.(type) {
		case xml.StartElement:
			depth++
			if depth > 128 {
				return "", invalid
			}
			switch token.Name.Local {
			case "p":
				paragraph.Reset()
				heading = false
			case "t":
				inText = true
			case "tab", "br":
				paragraph.WriteByte(' ')
			case "pStyle":
				for _, attr := range token.Attr {
					if attr.Name.Local == "val" && strings.HasPrefix(strings.ToLower(attr.Value), "heading") {
						heading = true
					}
				}
			}
		case xml.EndElement:
			depth--
			if token.Name.Local == "t" {
				inText = false
			}
			if token.Name.Local == "p" {
				if heading {
					output.WriteString("# ")
				}
				output.WriteString(paragraph.String())
				output.WriteString("\n\n")
				paragraph.Reset()
			}
		case xml.CharData:
			if inText {
				paragraph.Write(token)
			}
		case xml.Directive:
			return "", invalid
		}
		if paragraph.Len()+output.Len() > MaxTextBytes {
			return "", agenttypes.NewError(agenttypes.PayloadTooLarge, nil)
		}
	}
	return output.String(), nil
}

var headingPattern = regexp.MustCompile(`^(?:#{1,6}\s+|第[一二三四五六七八九十百零〇0-9]+[章节部分篇]\s*|[一二三四五六七八九十]+[、．.]\s*|[0-9]+(?:\.[0-9]+)*[、．.)]\s+)`)
var questionPattern = regexp.MustCompile(`(?i)^(?:q|question|问|问题)[:：]\s*`)
var answerPattern = regexp.MustCompile(`(?i)^(?:a|answer|答|答案)[:：]\s*`)

type section struct{ heading, text string }

func Split(content string, o agenttypes.KnowledgeSplitOptions) ([]agenttypes.KnowledgeChunk, error) {
	if err := ValidateOptions(o); err != nil {
		return nil, err
	}
	if strings.TrimSpace(content) == "" || !utf8.ValidString(content) || len(content) > MaxTextBytes {
		return nil, agenttypes.NewInvalidArgument("content", "Provide nonempty UTF-8 document text within the extraction limit")
	}
	sections := []section{{text: content}}
	switch o.SplitMode {
	case "heading":
		sections = nil
		var body strings.Builder
		heading := ""
		for line := range strings.SplitSeq(content, "\n") {
			trimmed := strings.TrimSpace(line)
			if headingPattern.MatchString(trimmed) {
				if strings.TrimSpace(body.String()) != "" {
					sections = append(sections, section{heading: heading, text: body.String()})
					if len(sections) > MaxDocumentChunks {
						return nil, agenttypes.NewInvalidArgument("chunk_size", "The document exceeds 250 chunks; upload smaller documents")
					}
				}
				heading = strings.TrimLeft(trimmed, "# ")
				for len(heading) > 512 {
					_, size := utf8.DecodeLastRuneInString(heading)
					heading = heading[:len(heading)-size]
				}
				body.Reset()
			}
			body.WriteString(line)
			body.WriteByte('\n')
		}
		if strings.TrimSpace(body.String()) != "" {
			sections = append(sections, section{heading: heading, text: body.String()})
		}
	case "paragraph":
		sections = nil
		for text := range strings.SplitSeq(content, "\n\n") {
			if text = strings.TrimSpace(text); text != "" {
				sections = append(sections, section{text: text})
				if len(sections) > MaxDocumentChunks {
					return nil, agenttypes.NewInvalidArgument("chunk_size", "The document exceeds 250 chunks; upload smaller documents")
				}
			}
		}
	case "qa":
		sections = nil
		var body strings.Builder
		heading := ""
		answered := false
		for line := range strings.SplitSeq(content, "\n") {
			trimmed := strings.TrimSpace(line)
			if questionPattern.MatchString(trimmed) {
				if body.Len() != 0 {
					if !answered {
						return nil, agenttypes.NewInvalidArgument("split_mode", "Q&A mode requires explicit Q: and A: pairs")
					}
					sections = append(sections, section{heading: heading, text: body.String()})
					if len(sections) > MaxDocumentChunks {
						return nil, agenttypes.NewInvalidArgument("chunk_size", "The document exceeds 250 chunks; upload smaller documents")
					}
				}
				heading = questionPattern.ReplaceAllString(trimmed, "")
				for len(heading) > 512 {
					_, size := utf8.DecodeLastRuneInString(heading)
					heading = heading[:len(heading)-size]
				}
				body.Reset()
				body.WriteString(line)
				body.WriteByte('\n')
				answered = false
				continue
			}
			if body.Len() == 0 {
				if trimmed != "" {
					return nil, agenttypes.NewInvalidArgument("split_mode", "Q&A mode requires explicit Q: and A: pairs")
				}
				continue
			}
			if answerPattern.MatchString(trimmed) {
				answered = true
			}
			body.WriteString(line)
			body.WriteByte('\n')
		}
		if !answered || body.Len() == 0 {
			return nil, agenttypes.NewInvalidArgument("split_mode", "Q&A mode requires explicit Q: and A: pairs")
		}
		sections = append(sections, section{heading: heading, text: body.String()})
	}
	chunks := make([]agenttypes.KnowledgeChunk, 0)
	for _, section := range sections {
		if o.SplitMode == "qa" && utf8.RuneCountInString(strings.TrimSpace(section.text)) > o.ChunkSize {
			return nil, agenttypes.NewInvalidArgument("chunk_size", "A Q&A pair exceeds the selected chunk size; increase the size or use recursive splitting")
		}
		for _, text := range splitWindows(section.text, o.ChunkSize, o.ChunkOverlap, o.SplitMode != "fixed") {
			parts := []string{text}
			parent := ""
			if o.SplitMode == "parent_child" {
				parent = text
				parts = splitWindows(text, o.ChildChunkSize, o.ChunkOverlap, true)
			}
			for _, part := range parts {
				chunks = append(chunks, agenttypes.KnowledgeChunk{Ordinal: len(chunks) + 1, Heading: section.heading, Content: part, ParentContent: parent, ContentHash: Digest(part), CharacterCount: utf8.RuneCountInString(part)})
				if len(chunks) > MaxDocumentChunks {
					return nil, agenttypes.NewInvalidArgument("chunk_size", "The document exceeds 250 chunks; increase the chunk size or upload smaller documents")
				}
			}
		}
	}
	if len(chunks) == 0 {
		return nil, agenttypes.NewInvalidArgument("content", "The document has no usable text chunks")
	}
	return chunks, nil
}

// Recursive preference chooses paragraph, line, sentence then word boundaries
// before falling back to Unicode character windows. Overlap never stalls.
func splitWindows(text string, size, overlap int, recursive bool) []string {
	runes := []rune(strings.TrimSpace(text))
	result := []string{}
	for start := 0; start < len(runes); {
		end := min(start+size, len(runes))
		if recursive && end < len(runes) {
			window := string(runes[start+size/2 : end])
			for _, separator := range []string{"\n\n", "\n", "。", "！", "？", ". ", "! ", "? ", "; ", " "} {
				if index := strings.LastIndex(window, separator); index >= 0 {
					end = start + size/2 + utf8.RuneCountInString(window[:index+len(separator)])
					break
				}
			}
		}
		part := strings.TrimSpace(string(runes[start:end]))
		if part != "" {
			result = append(result, part)
			if len(result) > MaxDocumentChunks {
				break
			}
		}
		if end == len(runes) {
			break
		}
		start = max(start+1, end-overlap)
	}
	return result
}
