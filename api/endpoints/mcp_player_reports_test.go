package endpoints

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"

	"api.clyde.games/models"
	"github.com/gin-gonic/gin"
)

func TestPlayerReportsValidation(t *testing.T) {
	t.Setenv("MCP_UPSTREAM_TOKEN", strings.Repeat("m", 32))
	r := gin.New()
	RegisterMCPRoutes(r)
	for _, path := range []string{"/player-feedback", "/player-crashes"} {
		for _, tc := range []struct {
			body string
			auth bool
			want int
		}{
			{`{"pid":"fixture"}`, false, 401},
			{`{}`, true, 400},
			{`{"pid":" "}`, true, 400},
			{`{"pid":"a\u0000"}`, true, 400},
			{`{"pid":"a","project":"all"}`, true, 400},
			{`{"pid":"a","limit":51}`, true, 400},
			{`{"pid":"a","other":true}`, true, 400},
			{`{"pid":"a"}{}`, true, 400},
		} {
			req := httptest.NewRequest("POST", "/internal/mcp"+path, strings.NewReader(tc.body))
			if tc.auth {
				req.Header.Set("Authorization", "Bearer "+strings.Repeat("m", 32))
			}
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if w.Code != tc.want {
				t.Fatalf("%s: got %d, want %d", path, w.Code, tc.want)
			}
		}
	}
}

func TestPlayerReportHistoryMySQL(t *testing.T) {
	db := syncTestDB(t)
	if err := db.AutoMigrate(&models.Feedback{}, &models.Crash{}); err != nil {
		t.Fatal(err)
	}
	for _, row := range []struct {
		pid, project      string
		resolved, deleted bool
	}{
		{"player-A", "cursemark", false, false},
		{"player-A", "cursemark", true, false},
		{"player-a", "cursemark", false, false},
		{"player-A ", "cursemark", false, false},
		{"player-A", "packrat", false, false},
		{"player-A", "cursemark", false, true},
	} {
		f := &models.Feedback{PID: row.pid, Project: row.project, Resolved: row.resolved, Message: strings.Repeat("f", 600)}
		c := &models.Crash{PID: row.pid, Project: row.project, Resolved: row.resolved, Stack: "not in summary"}
		for _, v := range []any{f, c} {
			if err := db.Create(v).Error; err != nil {
				t.Fatal(err)
			}
			if row.deleted {
				if err := db.Delete(v).Error; err != nil {
					t.Fatal(err)
				}
			}
		}
	}
	t.Setenv("MCP_UPSTREAM_TOKEN", strings.Repeat("m", 32))
	r := gin.New()
	RegisterMCPRoutes(r)
	for _, path := range []string{"/player-feedback", "/player-crashes"} {
		call := func(body string) ([]mcpReport, uint) {
			t.Helper()
			req := httptest.NewRequest("POST", "/internal/mcp"+path, strings.NewReader(body))
			req.Header.Set("Authorization", "Bearer "+strings.Repeat("m", 32))
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			var page struct {
				Items []mcpReport
				Next  uint `json:"next_before_id"`
			}
			if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &page) != nil {
				t.Fatal(w.Code, w.Body.String())
			}
			if strings.Contains(w.Body.String(), "player-A") {
				t.Fatal("identifier leaked in response")
			}
			return page.Items, page.Next
		}
		all, next := call(`{"pid":"player-A"}`)
		if len(all) != 3 || all[0].Project != "packrat" || next != 0 {
			t.Fatal("incorrect all-project matches", all, next)
		}
		one, next := call(`{"pid":"player-A","project":"cursemark","limit":1}`)
		if len(one) != 1 || !one[0].Resolved || next != one[0].ID || one[0].Stack != "" {
			t.Fatal("incorrect first page", one, next)
		}
		if path == "/player-feedback" && (!one[0].TextTruncated || len(one[0].Message) != 512) {
			t.Fatal("feedback not bounded")
		}
		two, next := call(fmt.Sprintf(`{"pid":"player-A","project":"cursemark","limit":1,"before_id":%d}`, next))
		if len(two) != 1 || two[0].Resolved || two[0].ID >= one[0].ID || next != 0 {
			t.Fatal("incorrect second page", two, next)
		}
		empty, _ := call(`{"pid":"missing"}`)
		if empty == nil || len(empty) != 0 {
			t.Fatal("empty results must be an empty list")
		}
	}
}
