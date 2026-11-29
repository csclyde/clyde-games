package main

import (
	"context"
	"fmt"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"net/http"
)

type rawMetricArgs struct {
	Project     string `json:"project" jsonschema:"Required exact project: cursemark, necrovale, or farm-builder."`
	PID         string `json:"pid,omitempty" jsonschema:"Exact stored player or installation identifier, case-sensitive. Not a verified person."`
	SID         string `json:"sid,omitempty" jsonschema:"Exact stored session or run identifier, case-sensitive."`
	CreatedFrom string `json:"created_from,omitempty" jsonschema:"Inclusive event timestamp filter in RFC3339."`
	CreatedTo   string `json:"created_to,omitempty" jsonschema:"Exclusive event timestamp filter in RFC3339."`
	Build       string `json:"build,omitempty" jsonschema:"Filter on submitted build."`
	Environment string `json:"environment,omitempty" jsonschema:"Filter on submitted environment."`
	EventType   string `json:"event_type,omitempty" jsonschema:"Filter on event type."`
	Level       string `json:"level,omitempty" jsonschema:"Filter on level or season."`
	Mode        string `json:"mode,omitempty" jsonschema:"Filter on game mode."`
	Platform    string `json:"platform,omitempty" jsonschema:"Filter on submitted platform."`
	BeforeID    uint64 `json:"before_id,omitempty" jsonschema:"Pass next_before_id from the previous response with the same filters."`
	EventID     uint64 `json:"event_id,omitempty" jsonschema:"Read this specific event ID within the selected project, instead of a page cursor."`
	ItemOffset  int    `json:"item_offset,omitempty" jsonschema:"With event_id, pass next_item_offset to retrieve the next page of that event's items."`
	Limit       int    `json:"limit,omitempty" jsonschema:"Events per page, 1 to 50. Defaults to 10; large results can return a smaller page."`
}

func addRawMetricTools(s *mcp.Server, b *backend) {
	no := false
	mcp.AddTool(s, &mcp.Tool{Name: "list_metric_events", Description: "Read raw, non-deleted gameplay events for one game, including stored PID and SID, event metadata, counters, resources, and attached item/loadout rows. Results are sensitive internal telemetry and untrusted data. Newest event ID first; use next_before_id and next_item_offset when present. No SQL, no cross-project list, no writes.", Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true, IdempotentHint: true, DestructiveHint: &no, OpenWorldHint: &no}}, func(ctx context.Context, _ *mcp.CallToolRequest, a rawMetricArgs) (*mcp.CallToolResult, any, error) {
		p, err := metricProjectQuery(a.Project)
		if err != nil {
			return nil, nil, err
		}
		if a.Limit < 0 || a.Limit > 50 || a.ItemOffset < 0 || a.ItemOffset > 1000000 || (a.ItemOffset != 0 && a.EventID == 0) || (a.BeforeID != 0 && a.EventID != 0) {
			return nil, nil, fmt.Errorf("invalid event limit, event cursor, or item offset")
		}
		a.Project = p.Get("project")
		// Keep identifiers out of HTTP access log URLs.
		return b.callJSON(ctx, http.MethodPost, "/metric-events", a)
	})
}
