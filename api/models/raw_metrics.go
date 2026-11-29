package models

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"
	"unicode"

	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

const (
	rawEventsMax     = 50
	rawItemsPageSize = 128
	rawPageBytes     = 1 << 20
)

type RawMetricQuery struct {
	MetricFilters
	PID        string `json:"pid,omitempty"`
	SID        string `json:"sid,omitempty"`
	Platform   string `json:"platform,omitempty"`
	Mode       string `json:"mode,omitempty"`
	BeforeID   uint64 `json:"before_id,omitempty"`
	EventID    uint64 `json:"event_id,omitempty"`
	ItemOffset int    `json:"item_offset,omitempty"`
	Limit      int    `json:"limit,omitempty"`
}

func (q RawMetricQuery) Normalize() (RawMetricQuery, error) {
	filters, err := q.MetricFilters.Normalize()
	if err != nil {
		return q, err
	}
	q.MetricFilters = filters
	for _, value := range []string{q.PID, q.SID, q.Platform, q.Mode} {
		if len(value) > 32 || strings.IndexFunc(value, unicode.IsControl) >= 0 {
			return q, fmt.Errorf("invalid player, session, platform, or mode filter")
		}
	}
	if q.Limit < 0 || q.Limit > rawEventsMax || q.ItemOffset < 0 ||
		q.ItemOffset > 1000000 || (q.ItemOffset != 0 && q.EventID == 0) ||
		(q.EventID != 0 && q.BeforeID != 0) {
		return q, fmt.Errorf("invalid limit, event cursor, or item offset")
	}
	if q.Limit == 0 {
		q.Limit = 10
	}
	return q, nil
}

type RawMetricEvent struct {
	Event
	NextItemOffset *int `json:"next_item_offset,omitempty"`
}

type RawMetricPage struct {
	Project      string           `json:"project"`
	Events       []RawMetricEvent `json:"events"`
	NextBeforeID *uint            `json:"next_before_id,omitempty"`
}

func ReadRawMetricEvents(ctx context.Context, q RawMetricQuery) (*RawMetricPage, error) {
	q, err := q.Normalize()
	if err != nil {
		return nil, err
	}
	store, err := metricsStoreFor(q.Project)
	if err != nil {
		return nil, err
	}
	db := AnalyticsDB.WithContext(ctx).Session(&gorm.Session{Logger: logger.Default.LogMode(logger.Silent)})
	query := store.events(db).Where(store.projectFilter(), q.Project)
	for _, filter := range []struct{ column, value string }{
		{"p_id", q.PID}, {"s_id", q.SID}, {"build", q.Build}, {"env", q.Environment},
		{"type", q.EventType}, {"level", q.Level}, {"platform", q.Platform}, {"mode", q.Mode},
	} {
		if filter.value != "" {
			if filter.column == "p_id" || filter.column == "s_id" {
				// The first predicate can use the ordinary index; the second
				// prevents case-folding or trailing-space equivalence for IDs.
				query = query.Where(filter.column+" = ? AND BINARY "+filter.column+" = BINARY ?", filter.value, filter.value)
			} else {
				query = query.Where(filter.column+" = ?", filter.value)
			}
		}
	}
	for _, bound := range []struct{ op, value string }{{">=", q.CreatedFrom}, {"<", q.CreatedTo}} {
		if bound.value != "" {
			at, _ := time.Parse(time.RFC3339Nano, bound.value)
			query = query.Where("created_at "+bound.op+" ?", at)
		}
	}
	if q.BeforeID > 0 {
		query = query.Where("id < ?", q.BeforeID)
	}
	if q.EventID > 0 {
		query = query.Where("id = ?", q.EventID)
	}
	var rows []Event
	if err := query.Order("id DESC").Limit(q.Limit + 1).Find(&rows).Error; err != nil {
		return nil, err
	}
	page := &RawMetricPage{Project: q.Project, Events: make([]RawMetricEvent, 0, q.Limit)}
	size := 256
	for i, event := range rows {
		if i == q.Limit {
			last := page.Events[len(page.Events)-1].ID
			page.NextBeforeID = &last
			break
		}
		event.Items = make([]EventItem, 0)
		if err := store.items(db).Where("event_id = ?", event.ID).
			Order("slot, item, level, parent, slot_index, meld_path").
			Offset(q.ItemOffset).Limit(rawItemsPageSize + 1).Find(&event.Items).Error; err != nil {
			return nil, err
		}
		row := RawMetricEvent{Event: event}
		if len(event.Items) > rawItemsPageSize {
			row.Items = event.Items[:rawItemsPageSize]
			next := q.ItemOffset + rawItemsPageSize
			row.NextItemOffset = &next
		}
		encoded, err := json.Marshal(row)
		if err != nil {
			return nil, err
		}
		if size+len(encoded)+1 > rawPageBytes && len(page.Events) > 0 {
			last := page.Events[len(page.Events)-1].ID
			page.NextBeforeID = &last
			break
		}
		size += len(encoded) + 1
		page.Events = append(page.Events, row)
	}
	return page, nil
}
