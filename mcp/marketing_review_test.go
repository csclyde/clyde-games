package main

import (
	"context"
	"encoding/json"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMarketingReviewToolsReachScopedAPI(t *testing.T) {
	type req struct {
		Method, Path string
		Body         map[string]any
	}
	requests := make(chan req, 8)
	fs := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+strings.Repeat("k", 32) {
			t.Error("missing bearer")
		}
		var body map[string]any
		if r.Method != "GET" {
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Error(err)
			}
		}
		requests <- req{r.Method, r.URL.RequestURI(), body}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"ok":true}`))
	}))
	defer fs.Close()
	b, err := newBackend(fs.URL, strings.Repeat("k", 32))
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	ct, st := mcp.NewInMemoryTransports()
	ss, err := makeServer(b).Connect(ctx, st, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ss.Close()
	cs, err := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil).Connect(ctx, ct, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer cs.Close()
	tests := []struct {
		name, method, path string
		args               map[string]any
	}{
		{"marketing_record_placement_outcome", "PUT", "/internal/mcp/marketing/pathprodigy/beats/1/placements/2/outcome", map[string]any{"project": "pathprodigy", "beat_id": 1, "placement_id": 2, "target_id": 3, "version": 4, "published_at": "2026-12-03T00:00:00Z", "gmail_thread_id": "test1234"}},
		{"marketing_save_placement_review", "POST", "/internal/mcp/marketing/necrovale/beats/1/placements/2/reviews", map[string]any{"project": "necrovale", "beat_id": 1, "placement_id": 2, "observed_on": "2026-12-04", "metrics": []map[string]any{{"name": "views", "value": nil}}}},
		{"marketing_save_beat_review", "POST", "/internal/mcp/marketing/cursemark/beats/1/reviews", map[string]any{"project": "cursemark", "beat_id": 1, "observed_on": "2026-12-04", "note": "One lesson.", "target_notes": []map[string]any{{"target_id": 3, "note": "Useful."}}}},
		{"marketing_list_reviews", "GET", "/internal/mcp/marketing/pathprodigy/reviews?after_id=5&target_id=3", map[string]any{"project": "pathprodigy", "target_id": 3, "after_id": 5}},
	}
	for _, tc := range tests {
		res, err := cs.CallTool(ctx, &mcp.CallToolParams{Name: tc.name, Arguments: tc.args})
		if err != nil || res.IsError {
			t.Fatalf("%s failed: %v %v", tc.name, res, err)
		}
		r := <-requests
		if r.Method != tc.method || r.Path != tc.path {
			t.Fatalf("Wrong HTTP request: %+v", r)
		}
		if tc.name == "marketing_save_placement_review" {
			m := r.Body["metrics"].([]any)[0].(map[string]any)
			if v, ok := m["value"]; !ok || v != nil {
				t.Fatal("null metric lost")
			}
		}
	}
	res, err := cs.CallTool(ctx, &mcp.CallToolParams{Name: "marketing_list_reviews", Arguments: map[string]any{"project": "produce", "beat_id": 1}})
	if err != nil || !res.IsError || len(requests) != 0 {
		t.Fatal("Unknown project reached API")
	}
}
