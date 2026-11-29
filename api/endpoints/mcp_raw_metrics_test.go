package endpoints

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRawMetricRequestValidationAndAuth(t *testing.T) {
	r, _ := mcpMockDB(t)
	t.Setenv("MCP_UPSTREAM_TOKEN", strings.Repeat("m", 32))
	for _, test := range []struct {
		path, body, auth string
		status           int
	}{
		{"/metric-events", `{"project":"cursemark"}`, "", 401},
		{"/metric-events", `{"project":"all"}`, "token", 400},
		{"/metric-events", `{"project":"cursemark","sql":"SELECT"}`, "token", 400},
		{"/metric-events", `{"project":"cursemark","pid":"a\u0000"}`, "token", 400},
		{"/metric-events", `{"project":"cursemark","item_offset":2}`, "token", 400},
		{"/metric-events", `{"project":"cursemark","limit":51}`, "token", 400},
		{"/metric-events", `{"project":"cursemark","before_id":2,"event_id":1}`, "token", 400},
		{"/metric-events", `{"project":"cursemark","created_from":"2026-11-01"}`, "token", 400},
		{"/metric-events", `{"project":"cursemark"}{}`, "token", 400},
		{"/metric-events?pid=unwanted", `{"project":"cursemark"}`, "token", 400},
	} {
		req := httptest.NewRequest("POST", "/internal/mcp"+test.path, strings.NewReader(test.body))
		if test.auth != "" {
			req.Header.Set("Authorization", "Bearer "+strings.Repeat("m", 32))
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if w.Code != test.status {
			t.Fatalf("%s %s: code %d, want %d", test.path, test.body, w.Code, test.status)
		}
	}
}
