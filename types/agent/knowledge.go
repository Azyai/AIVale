package agent

import "strconv"

// ParseKnowledgeBaseIDs validates a nonempty selection for configuration,
// retrieval preview, and execution. Unbound Agents skip this step.
func ParseKnowledgeBaseIDs(refs []string) ([]int64, error) {
	if len(refs) < 1 || len(refs) > 4 {
		return nil, NewInvalidArgument("knowledge_base_ids", "Select between one and four knowledge bases")
	}
	ids := make([]int64, len(refs))
	seen := map[int64]bool{}
	for i, ref := range refs {
		id, err := strconv.ParseInt(ref, 10, 64)
		if err != nil || id < 1 || id > MaxSafeInteger || strconv.FormatInt(id, 10) != ref || seen[id] {
			return nil, NewInvalidArgument("knowledge_base_ids", "Knowledge base IDs must be unique positive integers")
		}
		seen[id] = true
		ids[i] = id
	}
	return ids, nil
}

// Knowledge content is private workspace data; IDs remain decimal strings on
// the wire so clients never lose precision for database int64 identifiers.
type KnowledgeSplitOptions struct {
	SplitMode      string `json:"split_mode"`
	ChunkSize      int    `json:"chunk_size"`
	ChunkOverlap   int    `json:"chunk_overlap"`
	ChildChunkSize int    `json:"child_chunk_size"`
}

type KnowledgeBase struct {
	ID             string `json:"id"`
	Name           string `json:"name"`
	Description    string `json:"description"`
	Revision       int64  `json:"revision"`
	DocumentCount  int    `json:"document_count"`
	ChunkCount     int    `json:"chunk_count"`
	CharacterCount int    `json:"character_count"`
	RetrievalMode  string `json:"retrieval_mode"`
	CreatedAt      int64  `json:"created_at"`
	UpdatedAt      int64  `json:"updated_at"`
}

type KnowledgeDocument struct {
	SourceDocumentID string `json:"source_document_id,omitempty"`
	SourceRunID      string `json:"source_run_id,omitempty"`
	ID               string `json:"id"`
	KnowledgeBaseID  string `json:"knowledge_base_id"`
	Name             string `json:"name"`
	MediaType        string `json:"media_type"`
	ByteSize         int    `json:"byte_size"`
	CharacterCount   int    `json:"character_count"`
	ChunkCount       int    `json:"chunk_count"`
	ContentHash      string `json:"content_hash"`
	Status           string `json:"status"`
	Revision         int64  `json:"revision"`
	KnowledgeSplitOptions
	CreatedAt int64 `json:"created_at"`
	UpdatedAt int64 `json:"updated_at"`
}

type KnowledgeChunk struct {
	ID              string  `json:"id"`
	DocumentID      string  `json:"document_id"`
	KnowledgeBaseID string  `json:"knowledge_base_id"`
	DocumentName    string  `json:"document_name"`
	Ordinal         int     `json:"ordinal"`
	Heading         string  `json:"heading"`
	Content         string  `json:"content"`
	ParentContent   string  `json:"parent_content,omitempty"`
	ContentHash     string  `json:"content_hash"`
	CharacterCount  int     `json:"character_count"`
	Score           float64 `json:"score,omitempty"`
}

type KnowledgeDocumentDetail struct {
	Document KnowledgeDocument `json:"document"`
	Chunks   []KnowledgeChunk  `json:"chunks"`
}

type KnowledgePreview struct {
	Name           string `json:"name"`
	CharacterCount int    `json:"character_count"`
	ChunkCount     int    `json:"chunk_count"`
	ContentHash    string `json:"content_hash"`
	KnowledgeSplitOptions
	Chunks []KnowledgeChunk `json:"chunks"`
}

type KnowledgeSearchResult struct {
	RetrievalMode string           `json:"retrieval_mode"`
	Degraded      bool             `json:"retrieval_degraded,omitempty"`
	Hits          []KnowledgeChunk `json:"hits"`
}
