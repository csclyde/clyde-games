package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestPlayerReportToolsThroughMCP(t *testing.T) {
	token := strings.Repeat("p", 32)
	seen := make(chan string, 2)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var a playerReportArgs
		if r.Method != "POST" || r.URL.RawQuery != "" || r.Header.Get("Authorization") != "Bearer "+token ||
			json.NewDecoder(r.Body).Decode(&a) != nil || a.PID != "fixture-PID" || a.Project == nil || *a.Project != "cursemark" || a.BeforeID != 11 || a.Limit != 1 {
			t.Error("unexpected request")
			w.WriteHeader(400)
			return
		}
		seen <- r.URL.Path
		fmt.Fprint(w, `{"items":[{"id":10,"project":"cursemark"}]}`)
	}))
	defer upstream.Close()
	b, err := newBackend(upstream.URL, token)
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
	cs, err := mcp.NewClient(&mcp.Implementation{Name: "fixture", Version: "1"}, nil).Connect(ctx, ct, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer cs.Close()
	for _, x := range []struct{ name, path string }{
		{"list_feedback_by_user_id", "/internal/mcp/player-feedback"},
		{"list_crashes_by_user_id", "/internal/mcp/player-crashes"},
	} {
		req := &mcp.CallToolParams{Name: x.name, Arguments: map[string]any{"pid": "fixture-PID", "project": "cursemark", "before_id": 11, "limit": 1}}
		res, err := cs.CallTool(ctx, req)
		if err != nil || res.IsError || len(res.Content) != 1 {
			t.Fatalf("%s: %v %v", x.name, res, err)
		}
		select {
		case p := <-seen:
			if p != x.path {
				t.Fatal(p, x.path)
			}
		default:
			t.Fatal("no upstream call")
		}
	}
}
