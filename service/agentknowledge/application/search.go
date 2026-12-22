package application

import (
	"math"
	"path"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"

	agenttypes "github.com/QuantumNous/new-api/types/agent"
	"golang.org/x/text/unicode/norm"
)

// Keep boilerplate out of the lexical query only. Never rewrite the source
// passages, the model input, or the text used for semantic retrieval.
var queryPhrases = strings.NewReplacer(
	"Task for this Agent:\n", " ", "Upstream results:\n", " ", "Selected input:\n", " ",
	"请问", " ", "如何", " ", "为什么", " ", "怎么", " ", "怎样", " ",
	"可以", " ", "是否", " ", "什么", " ", "哪些", " ", "多少", " ",
)

func lexicalQueryTerms(query string) map[string]int {
	terms := lexicalTerms(queryPhrases.Replace(query))
	if len(terms) > 1 {
		for _, word := range []string{"a", "an", "the", "is", "are", "do", "does", "of", "for", "to", "and", "how", "what", "when", "where", "which", "can", "please"} {
			delete(terms, word)
		}
	}
	// In a longer question, accidental matches on scattered Han characters
	// often overwhelm the actual topic. Keep complete words, adjacent Han
	// pairs and identifiers. Literal single-character queries still work.
	if len(terms) > 1 {
		for term := range terms {
			r, size := utf8.DecodeRuneInString(term)
			if size == len(term) && unicode.Is(unicode.Han, r) {
				delete(terms, term)
			}
		}
	}
	// A unit by itself cannot establish the subject of a longer question.
	if len(terms) > 1 {
		for _, unit := range []string{"小时", "分钟", "秒钟", "千米", "公里", "厘米", "公斤", "千克", "毫升"} {
			delete(terms, unit)
		}
	}
	if len(terms) == 0 {
		// A literal search for e.g. “如何” remains possible.
		return lexicalTerms(query)
	}
	return terms
}

// Rank is deterministic lexical retrieval, not embedding or semantic search.
// It considers the complete query using Latin words and Han character bigrams.
// For parent-child chunks, matching uses the child and returns its full parent;
// duplicate parents collapse to their best child citation.
func Rank(query string, candidates []agenttypes.KnowledgeChunk, topK, maxChars int) agenttypes.KnowledgeSearchResult {
	result := agenttypes.KnowledgeSearchResult{RetrievalMode: "lexical", Hits: []agenttypes.KnowledgeChunk{}}
	if topK < 1 || topK > 8 || maxChars < 1 {
		return result
	}
	terms := lexicalQueryTerms(query)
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
		name := strings.TrimSuffix(candidate.DocumentName, path.Ext(candidate.DocumentName))
		words := lexicalTerms(candidate.Content + "\n" + candidate.Heading + "\n" + name)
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
	for _, character := range strings.ToLower(norm.NFKC.String(text)) {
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
