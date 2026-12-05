package interactions_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/MoeForge/moego/regexp"
)

func TestInteractionsTranslatorsDoNotImportGeminiTranslators(t *testing.T) {
	repoRoot := filepath.Clean(filepath.Join("..", "..", ".."))
	scanDirs := []string{
		"internal/translator/openai/interactions",
		"internal/translator/claude/interactions",
		"internal/translator/codex/interactions",
		"internal/translator/antigravity/interactions",
	}
	forbidden := regexp.MustCompile(`"github\.com/tanguc/tosun-gateway/internal/translator/[^"]*/gemini[^"]*"`)
	var violations []string
	for _, scanDir := range scanDirs {
		root := filepath.Join(repoRoot, scanDir)
		errWalk := filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if entry.IsDir() || !strings.HasSuffix(path, ".go") {
				return nil
			}
			data, errRead := os.ReadFile(path)
			if errRead != nil {
				return errRead
			}
			if hasForbiddenImport(forbidden, data, scanDir) {
				rel, errRel := filepath.Rel(repoRoot, path)
				if errRel != nil {
					rel = path
				}
				violations = append(violations, rel)
			}
			return nil
		})
		if errWalk != nil {
			t.Fatalf("scan %s: %v", scanDir, errWalk)
		}
	}
	if len(violations) > 0 {
		t.Fatalf("non-Gemini Interactions translators import Gemini translators: %s", strings.Join(violations, ", "))
	}
}

// the Antigravity Interactions translator reuses Antigravity's own Gemini-format request
// helpers (translator/antigravity/gemini); only that sibling import is allowed there
func hasForbiddenImport(forbidden *regexp.Regexp, data []byte, scanDir string) bool {
	for _, match := range forbidden.FindAll(data, -1) {
		if scanDir == "internal/translator/antigravity/interactions" &&
			string(match) == `"github.com/tanguc/tosun-gateway/internal/translator/antigravity/gemini"` {
			continue
		}
		return true
	}
	return false
}
