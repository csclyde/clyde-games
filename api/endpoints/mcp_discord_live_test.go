package endpoints

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestDiscordLiveUsesSeparateCredentialAndBounds(t *testing.T) {
	ingest := strings.Repeat("i", 32)
	admin := strings.Repeat("a", 32)
	upstream := strings.Repeat("u", 32)
	t.Setenv("DISCORD_INGEST_TOKEN", ingest)
	t.Setenv("MCP_UPSTREAM_TOKEN", upstream)
	calls := 0
	mock := func(_ context.Context, method, path, token string, body interface{}, out interface{}) error {
		calls++
		if method != http.MethodPost || path != "/admin-discord/history" || token != admin {
			t.Fatal("bridge contract changed")
		}
		if string(body.(map[string]json.RawMessage)["channel_id"]) != `"123"` {
			t.Fatal("wrong history arguments")
		}
		*out.(*json.RawMessage) = json.RawMessage(`{"messages":[],"complete":true}`)
		return nil
	}
	router := gin.New()
	router.POST("/internal/mcp/discord/live/history", MCPAuth, mcpDiscordLive("history", mock))
	call := func(auth, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/internal/mcp/discord/live/history", strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+auth)
		req.Header.Set("Content-Type", "application/json")
		res := httptest.NewRecorder()
		router.ServeHTTP(res, req)
		return res
	}
	if w := call(ingest, `{"channel_id":"123"}`); w.Code != 401 {
		t.Fatalf("ingest token accepted: %d", w.Code)
	}
	for _, token := range []string{"", ingest, upstream} {
		t.Setenv("DISCORD_ADMIN_BRIDGE_TOKEN", token)
		if w := call(upstream, `{"channel_id":"123"}`); !strings.Contains(w.Body.String(), "not configured") {
			t.Fatal(w.Body.String())
		}
	}
	t.Setenv("DISCORD_ADMIN_BRIDGE_TOKEN", admin)
	if w := call(upstream, `{"channel_id":"`+strings.Repeat("x", 16384)+`"}`); w.Code != 400 {
		t.Fatalf("oversize %d", w.Code)
	}
	if w := call(upstream, `{"channel_id":"123"}`); w.Code != 200 || !strings.Contains(w.Body.String(), `"complete":true`) {
		t.Fatal(w.Body.String())
	}
	if calls != 1 {
		t.Fatalf("bridge requests %d", calls)
	}
}
