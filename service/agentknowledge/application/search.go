package application

import (
	"math"
	"sort"
	"strings"
	"unicode"

	agenttypes "github.com/QuantumNous/new-api/types/agent"
)

// Rank is deterministic lexical retrieval, not embedding or semantic search.
// It considers the complete query using Latin words and Han character bigrams.
// For parent-child chunks, matching uses the child and returns its full parent;
// duplicate parents collapse to their best child citation.
func Rank(query string, candidates []agenttypes.KnowledgeChunk, topK, maxChars int) agenttypes.KnowledgeSearchResult {
	result := agenttypes.KnowledgeSearchResult{RetrievalMode: "lexical", Hits: []agenttypes.KnowledgeChunk{}}
	if topK < 1 || topK > 8 || maxChars < 1 {
		return result
	}
	terms := lexicalTerms(query)
	if len(terms) == 0 {
		return result
	}
	type scored struct {
		chunk   agenttypes.KnowledgeChunk
		matches map[string]int
		length  int
	}
	rows := make([]scored, 0, len(candidates))
	frequency := map[string]int{}
	for _, candidate := range candidates {
		words := lexicalTerms(candidate.Content + "\n" + candidate.Heading)
		matches := map[string]int{}
		for term, count := range words {
			if terms[term] > 0 {
				matches[term] = count
				frequency[term]++
			}
		}
		if len(matches) != 0 {
			rows = append(rows, scored{chunk: candidate, matches: matches, length: max(1, len(words))})
		}
	}
	for i := range rows {
		keys := make([]string, 0, len(rows[i].matches))
		for term := range rows[i].matches {
			keys = append(keys, term)
		}
		sort.Strings(keys)
		for _, term := range keys {
			count := rows[i].matches[term]
			rows[i].chunk.Score += math.Log(1+float64(len(candidates))/float64(frequency[term])) * (1 + math.Log(float64(count))) / math.Sqrt(float64(rows[i].length))
		}
		rows[i].chunk.Score *= 1 + float64(len(rows[i].matches))/float64(len(terms))
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].chunk.Score > rows[j].chunk.Score })
	seen := map[string]bool{}
	remaining := maxChars
	for _, row := range rows {
		chunk := row.chunk
		if chunk.ParentContent != "" {
			key := chunk.DocumentID + ":" + Digest(chunk.ParentContent)
			if seen[key] {
				continue
			}
			seen[key] = true
			chunk.Content = chunk.ParentContent
			chunk.ParentContent = ""
			chunk.ContentHash = Digest(chunk.Content)
		}
		characters := []rune(chunk.Content)
		if len(characters) > remaining {
			continue
		}
		chunk.CharacterCount = len(characters)
		remaining -= len(characters)
		chunk.Score = math.Round(chunk.Score*1000000) / 1000000
		result.Hits = append(result.Hits, chunk)
		if len(result.Hits) == topK {
			break
		}
	}
	return result
}

func lexicalTerms(text string) map[string]int {
	terms := map[string]int{}
	var word strings.Builder
	var previousHan rune
	for _, character := range strings.ToLower(text) {
		if unicode.Is(unicode.Han, character) {
			terms[string(character)]++
			if word.Len() > 0 {
				terms[word.String()]++
				word.Reset()
			}
			if previousHan != 0 {
				terms[string([]rune{previousHan, character})]++
			}
			previousHan = character
			continue
		}
		previousHan = 0
		if unicode.IsLetter(character) || unicode.IsDigit(character) {
			word.WriteRune(character)
			continue
		}
		if word.Len() > 0 {
			terms[word.String()]++
			word.Reset()
		}
	}
	if word.Len() > 0 {
		terms[word.String()]++
	}
	return terms
}
