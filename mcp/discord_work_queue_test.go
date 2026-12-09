package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestDiscordWorkQueueToolsAreIsolated(t *testing.T) {
	paths := make(chan string, 5)
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths <- r.Method + " " + r.URL.RequestURI()
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"items":[],"next_cursor":0,"has_more":false,"untrusted_content":true}`)
	}))
	defer up.Close()
	b, err := newBackend(up.URL, strings.Repeat("u", 32))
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
	session, err := mcp.NewClient(&mcp.Implementation{Name: "queue-test", Version: "1"}, nil).Connect(ctx, ct, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer session.Close()

	tools, err := session.ListTools(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	names := map[string]*mcp.Tool{}
	for _, tool := range tools.Tools {
		names[tool.Name] = tool
	}
	for _, project := range []string{"farfield", "heptagram"} {
		name := "list_" + project + "_work_queue"
		if tool := names[name]; tool == nil || tool.Annotations == nil || !tool.Annotations.ReadOnlyHint {
			t.Fatalf("%s must be registered read-only", name)
		}
		out, err := session.CallTool(ctx, &mcp.CallToolParams{
			Name: name, Arguments: map[string]any{"after": 4, "limit": 10},
		})
		if err != nil || out == nil || out.IsError {
			t.Fatalf("%s: %v %v", name, out, err)
		}
		select {
		case actual := <-paths:
			want := "GET /internal/mcp/discord/" + project + "/queue?after=4&limit=10"
			if actual != want {
				t.Fatalf("%s routed to %s, want %s", name, actual, want)
			}
		default:
			t.Fatalf("%s did not read its own upstream", name)
		}
	}
	res, err := session.CallTool(ctx, &mcp.CallToolParams{
		Name: "list_heptagram_work_queue", Arguments: map[string]any{"after": -1},
	})
	if err != nil || res == nil || !res.IsError || len(paths) != 0 {
		t.Fatalf("invalid Heptagram cursor reached upstream: %v %v", res, err)
	}
	filtered, err := session.CallTool(ctx, &mcp.CallToolParams{
		Name: "list_heptagram_work_queue", Arguments: map[string]any{"status": "in_progress"},
	})
	if err != nil || filtered == nil || filtered.IsError {
		t.Fatalf("filter errored: %v %v", filtered, err)
	}
	if got := <-paths; got != "GET /internal/mcp/discord/heptagram/queue?after=0&limit=20&status=in_progress" {
		t.Fatalf("wrong filter route %s", got)
	}
	res, err = session.CallTool(ctx, &mcp.CallToolParams{
		Name: "set_work_queue_status", Arguments: map[string]any{"project": "heptagram", "message_id": "555555555555555555", "status": "complete"},
	})
	if err != nil || res == nil || res.IsError {
		t.Fatalf("status errored: %v %v", res, err)
	}
	if got := <-paths; got != "PATCH /internal/mcp/discord/heptagram/queue/555555555555555555/status" {
		t.Fatalf("wrong status route %s", got)
	}
	res, err = session.CallTool(ctx, &mcp.CallToolParams{
		Name: "set_work_queue_status", Arguments: map[string]any{"project": "both", "message_id": "555555555555555555", "status": "complete"},
	})
	if err != nil || res == nil || !res.IsError || len(paths) != 0 {
		t.Fatalf("unrecognized project reached upstream: %v %v", res, err)
	}
	if names["post_farfield_release_notice"] == nil || names["post_heptagram_release_notice"] != nil {
		t.Fatal("Heptagram must not change or extend Farfield posting")
	}
}
