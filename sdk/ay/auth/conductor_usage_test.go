package auth

import (
	"context"
	"testing"

	ayexecutor "github.com/tanguc/ay-gateway/sdk/ay/executor"
	coreusage "github.com/tanguc/ay-gateway/sdk/ay/usage"
)

func TestContextWithRequestedModelAliasIncludesStream(t *testing.T) {
	for _, stream := range []bool{false, true} {
		t.Run(map[bool]string{false: "stream_false", true: "stream_true"}[stream], func(t *testing.T) {
			ctx := contextWithRequestedModelAlias(context.Background(), ayexecutor.Options{
				Stream: stream,
			}, "fallback-model")

			if got := coreusage.StreamFromContext(ctx); got != stream {
				t.Fatalf("stream = %v, want %v", got, stream)
			}
		})
	}
}

func TestContextWithRequestedModelAliasIncludesReasoningEffort(t *testing.T) {
	ctx := contextWithRequestedModelAlias(context.Background(), ayexecutor.Options{
		Metadata: map[string]any{
			ayexecutor.RequestedModelMetadataKey:  "client-model",
			ayexecutor.ReasoningEffortMetadataKey: "medium",
			ayexecutor.ServiceTierMetadataKey:     "auto",
			ayexecutor.GenerateMetadataKey:        false,
		},
	}, "fallback-model")

	if got := coreusage.RequestedModelAliasFromContext(ctx); got != "client-model" {
		t.Fatalf("requested model alias = %q, want %q", got, "client-model")
	}
	if got := coreusage.ReasoningEffortFromContext(ctx); got != "medium" {
		t.Fatalf("reasoning effort = %q, want %q", got, "medium")
	}
	gotServiceTier := coreusage.ServiceTierFromContext(ctx)
	if gotServiceTier != "auto" {
		t.Fatalf("service tier = %q, want %q", gotServiceTier, "auto")
	}
	if got := coreusage.GenerateFromContext(ctx); got {
		t.Fatalf("generate = %v, want false", got)
	}
}

func TestContextWithRequestedModelAliasDefaultsGenerateTrue(t *testing.T) {
	ctx := contextWithRequestedModelAlias(context.Background(), ayexecutor.Options{
		Metadata: map[string]any{
			ayexecutor.RequestedModelMetadataKey: "client-model",
		},
	}, "fallback-model")

	if got := coreusage.GenerateFromContext(ctx); !got {
		t.Fatalf("generate = %v, want true", got)
	}
}

func TestContextWithRequestedModelAliasPreservesExistingGenerateFalse(t *testing.T) {
	ctx := coreusage.WithGenerate(context.Background(), false)
	ctx = contextWithRequestedModelAlias(ctx, ayexecutor.Options{
		Metadata: map[string]any{
			ayexecutor.RequestedModelMetadataKey: "client-model",
		},
	}, "fallback-model")

	if got := coreusage.GenerateFromContext(ctx); got {
		t.Fatalf("generate = %v, want false", got)
	}
}

func TestContextWithRequestedModelAliasPropagatesAndClearsSelectionID(t *testing.T) {
	ctx := contextWithRequestedModelAlias(context.Background(), ayexecutor.Options{
		Metadata: map[string]any{
			ayexecutor.SelectionIDMetadataKey: "sel-123",
		},
	}, "fallback-model")
	if got := coreusage.SelectionIDFromContext(ctx); got != "sel-123" {
		t.Fatalf("SelectionIDFromContext = %q, want sel-123", got)
	}

	// Explicit empty key in metadata clears an existing context SelectionID.
	clearedCtx := contextWithRequestedModelAlias(ctx, ayexecutor.Options{
		Metadata: map[string]any{
			ayexecutor.SelectionIDMetadataKey: "",
		},
	}, "fallback-model")
	if got := coreusage.SelectionIDFromContext(clearedCtx); got != "" {
		t.Fatalf("SelectionIDFromContext after clear = %q, want empty", got)
	}
}
