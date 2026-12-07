package endpoints

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"api.clyde.games/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

func registerMarketingReviewHandlers(g *gin.RouterGroup) {
	g.PUT("/beats/:beat/placements/:placement/outcome", recordMarketingPlacementOutcome)
	g.POST("/beats/:beat/placements/:placement/reviews", saveMarketingPlacementReview)
	g.POST("/beats/:beat/reviews", saveMarketingBeatReview)
	g.GET("/reviews", listMarketingReviews)
}

var gmailThreadID = regexp.MustCompile(`^[A-Za-z0-9_-]{6,128}$`)
var metricName = regexp.MustCompile(`^[a-z][a-z0-9_]{0,47}$`)

func publicMarketingEvidence(raw string) bool {
	if !safeResearchURL(raw) {
		return false
	}
	u, _ := url.Parse(raw)
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	return u.Port() == "" && net.ParseIP(host) == nil && strings.Contains(host, ".") &&
		!strings.HasSuffix(host, ".localhost") && !strings.HasSuffix(host, ".local") && !strings.HasSuffix(host, ".internal") &&
		!domain(host, "gmail.com") && host != "mail.google.com" &&
		host != "outlook.live.com" && host != "outlook.office.com" && host != "outlook.office365.com"
}

func marketingReviewNote(note *string, max int) bool {
	if !marketingStrings(map[*string]int{note: max}) || contactPattern.MatchString(*note) {
		return false
	}
	v := strings.ToLower(*note)
	return !strings.Contains(v, "mail.google.com") && !strings.Contains(v, "outlook.live.com") && !strings.Contains(v, "outlook.office.com")
}

func recordMarketingPlacementOutcome(c *gin.Context) {
	beat, ok := marketingID(c, "beat")
	if !ok {
		return
	}
	id, ok := marketingID(c, "placement")
	if !ok {
		return
	}
	var in struct {
		TargetID      uint      `json:"target_id"`
		Version       uint      `json:"version"`
		PublishedAt   time.Time `json:"published_at"`
		PublishedURL  string    `json:"published_url"`
		GmailThreadID string    `json:"gmail_thread_id"`
		Note          string    `json:"note"`
	}
	if !marketingJSON(c, &in) {
		return
	}
	bounds := map[*string]int{&in.PublishedURL: 1000, &in.GmailThreadID: 128}
	if in.TargetID == 0 || in.Version == 0 || (!marketingStrings(bounds) || !marketingReviewNote(&in.Note, 1500)) ||
		in.PublishedAt.Before(time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC)) || in.PublishedAt.After(time.Now()) ||
		(in.PublishedURL == "") == (in.GmailThreadID == "") ||
		(in.PublishedURL != "" && !publicMarketingEvidence(in.PublishedURL)) ||
		(in.GmailThreadID != "" && !gmailThreadID.MatchString(in.GmailThreadID)) {
		marketingError(c, 400, "Provide the linked target, current version, past publication or send timestamp, and exactly one public HTTPS permalink or opaque Gmail thread ID.")
		return
	}
	db := marketingDB(c)
	project := marketingProjectFor(c)
	target, err := readTarget(db, in.TargetID)
	if err != nil {
		marketingTargetError(c, err)
		return
	}
	if in.GmailThreadID != "" && !target.IsCreator {
		marketingError(c, 400, "Record Gmail outreach only for a linked creator.")
		return
	}
	var post models.MarketingPlacement
	err = db.Transaction(func(tx *gorm.DB) error {
		scope := func() *gorm.DB {
			return tx.Where("id = ? AND beat_id = ? AND target_id = ? AND project = ?", id, beat, in.TargetID, project)
		}
		if err := scope().Clauses(clause.Locking{Strength: "UPDATE"}).Take(&post).Error; err != nil {
			return err
		}
		if post.PublishedAt != nil && post.PublishedAt.UTC().Truncate(time.Second).Equal(in.PublishedAt.UTC().Truncate(time.Second)) && post.PublishedURL == in.PublishedURL && post.GmailThreadID == in.GmailThreadID && post.PublishedNote == in.Note {
			return nil
		}
		if post.Version != in.Version {
			return errMarketingReviewConflict
		}
		if err := scope().Model(&models.MarketingPlacement{}).Updates(map[string]any{"published_at": in.PublishedAt.UTC().Truncate(time.Second), "published_url": in.PublishedURL, "gmail_thread_id": in.GmailThreadID, "published_note": in.Note, "version": in.Version + 1}).Error; err != nil {
			return err
		}
		return scope().Take(&post).Error
	})
	if errors.Is(err, errMarketingReviewConflict) {
		marketingError(c, 409, "This placement changed. Reload before recording the outcome.")
		return
	}
	if err != nil {
		marketingDBError(c, err)
		return
	}
	c.JSON(200, marketingPost{MarketingPlacement: post, SteamURL: marketingUTM(post)})
}

var errMarketingReviewConflict = errors.New("marketing review conflict")

type marketingReviewMetric struct {
	Name      string   `json:"name"`
	Value     *float64 `json:"value"`
	SourceURL string   `json:"source_url,omitempty"`
}
type marketingReviewView struct {
	ID          uint                    `json:"id"`
	Kind        string                  `json:"kind"`
	BeatID      uint                    `json:"beat_id"`
	PlacementID uint                    `json:"placement_id,omitempty"`
	TargetID    uint                    `json:"target_id,omitempty"`
	ObservedOn  string                  `json:"observed_on"`
	Note        string                  `json:"note"`
	Metrics     []marketingReviewMetric `json:"metrics"`
}

func marketingReviewDetails(r models.MarketingReview) (marketingReviewView, error) {
	metrics := []marketingReviewMetric{}
	if r.Metrics != "" {
		if err := json.Unmarshal([]byte(r.Metrics), &metrics); err != nil {
			return marketingReviewView{}, err
		}
	}
	kind := "beat"
	if r.PlacementID != 0 {
		kind = "placement"
	} else if r.TargetID != 0 {
		kind = "target"
	}
	return marketingReviewView{ID: r.ID, Kind: kind, BeatID: r.BeatID, PlacementID: r.PlacementID, TargetID: r.TargetID, ObservedOn: r.ObservedOn, Note: r.Note, Metrics: metrics}, nil
}
func appendMarketingReview(tx *gorm.DB, r *models.MarketingReview) error {
	// Match semantically identical retries without overwriting time-series data.
	raw, _ := json.Marshal([]any{r.Project, r.BeatID, r.PlacementID, r.TargetID, r.ObservedOn, r.Note, r.Metrics})
	digest := sha256.Sum256(raw)
	r.Digest = hex.EncodeToString(digest[:])
	result := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(r)
	if result.Error != nil {
		return result.Error
	}
	// Read by digest regardless of driver RowsAffected or last-insert-ID semantics.
	return tx.Where("digest = ?", r.Digest).Take(r).Error
}
func checkMarketingReviewDate(day string) bool {
	return marketingDate(day) && day >= "2000-01-01" && day <= time.Now().UTC().Format(marketingDay)
}

func saveMarketingPlacementReview(c *gin.Context) {
	beat, ok := marketingID(c, "beat")
	if !ok {
		return
	}
	id, ok := marketingID(c, "placement")
	if !ok {
		return
	}
	var in struct {
		ObservedOn string                  `json:"observed_on"`
		Note       string                  `json:"note"`
		Metrics    []marketingReviewMetric `json:"metrics"`
	}
	if !marketingJSON(c, &in) {
		return
	}
	if !checkMarketingReviewDate(in.ObservedOn) || !marketingReviewNote(&in.Note, 2500) ||
		len(in.Metrics) > 20 || (in.Note == "" && len(in.Metrics) == 0) {
		marketingError(c, 400, "Use an observation date and a note or up to 20 metrics.")
		return
	}
	seen := map[string]bool{}
	for _, m := range in.Metrics {
		if !metricName.MatchString(m.Name) || seen[m.Name] || (m.Value != nil && (*m.Value < -1e15 || *m.Value > 1e15)) ||
			(m.SourceURL != "" && !publicMarketingEvidence(m.SourceURL)) {
			marketingError(c, 400, "Use unique metric names, bounded numbers or null, and only public HTTPS source links.")
			return
		}
		seen[m.Name] = true
	}
	if in.Metrics == nil {
		in.Metrics = []marketingReviewMetric{}
	}
	sort.Slice(in.Metrics, func(i, j int) bool { return in.Metrics[i].Name < in.Metrics[j].Name })
	metrics, _ := json.Marshal(in.Metrics)
	db := marketingDB(c)
	project := marketingProjectFor(c)
	row := models.MarketingReview{Project: project, BeatID: beat, PlacementID: id, ObservedOn: in.ObservedOn, Note: in.Note, Metrics: string(metrics)}
	err := db.Transaction(func(tx *gorm.DB) error {
		var post models.MarketingPlacement
		if err := tx.Where("id = ? AND beat_id = ? AND project = ?", id, beat, project).Take(&post).Error; err != nil {
			return err
		}
		if post.PublishedAt == nil || in.ObservedOn < post.PublishedAt.UTC().Format(marketingDay) {
			return errMarketingReviewConflict
		}
		if post.TargetID != nil {
			row.TargetID = *post.TargetID
		}
		return appendMarketingReview(tx, &row)
	})
	if errors.Is(err, errMarketingReviewConflict) {
		marketingError(c, 409, "Record the publication or send before reviewing it, and use a date on or after it went out.")
		return
	}
	if err != nil {
		marketingDBError(c, err)
		return
	}
	out, err := marketingReviewDetails(row)
	if err != nil {
		marketingDBError(c, err)
		return
	}
	c.JSON(200, out)
}

func saveMarketingBeatReview(c *gin.Context) {
	beat, ok := marketingID(c, "beat")
	if !ok {
		return
	}
	var in struct {
		ObservedOn string `json:"observed_on"`
		Note       string `json:"note"`
		Targets    []struct {
			TargetID uint   `json:"target_id"`
			Note     string `json:"note"`
		} `json:"target_notes"`
	}
	if !marketingJSON(c, &in) {
		return
	}
	if !checkMarketingReviewDate(in.ObservedOn) || !marketingReviewNote(&in.Note, 3000) || in.Note == "" || len(in.Targets) > 20 {
		marketingError(c, 400, "Use an observation date, a beat lesson and up to 20 target lessons.")
		return
	}
	project := marketingProjectFor(c)
	rows := []models.MarketingReview{{Project: project, BeatID: beat, ObservedOn: in.ObservedOn, Note: in.Note, Metrics: "[]"}}
	seen := map[uint]bool{}
	for _, v := range in.Targets {
		if v.TargetID == 0 || seen[v.TargetID] || !marketingReviewNote(&v.Note, 1500) || v.Note == "" {
			marketingError(c, 400, "Use distinct linked target IDs and nonempty target lessons.")
			return
		}
		seen[v.TargetID] = true
		rows = append(rows, models.MarketingReview{Project: project, BeatID: beat, TargetID: v.TargetID, ObservedOn: in.ObservedOn, Note: v.Note, Metrics: "[]"})
	}
	err := marketingDB(c).Transaction(func(tx *gorm.DB) error {
		if _, err := readMarketingBeat(tx, project, beat); err != nil {
			return err
		}
		for i := range rows {
			row := &rows[i]
			if row.TargetID != 0 {
				if _, err := readTarget(tx, row.TargetID); err != nil {
					return err
				}
				var linked int64
				if err := tx.Model(&models.MarketingBeatTarget{}).Where("beat_id = ? AND target_id = ?", beat, row.TargetID).Count(&linked).Error; err != nil {
					return err
				}
				if linked == 0 {
					if err := tx.Model(&models.MarketingPlacement{}).Where("beat_id = ? AND target_id = ? AND project = ?", beat, row.TargetID, project).Count(&linked).Error; err != nil {
						return err
					}
				}
				if linked == 0 {
					return errMarketingReviewConflict
				}
			}
			if err := appendMarketingReview(tx, row); err != nil {
				return err
			}
		}
		return nil
	})
	if errors.Is(err, errMarketingReviewConflict) {
		marketingError(c, 409, "Each target lesson must refer to a linked target or a historical placement for this beat.")
		return
	}
	if err != nil {
		marketingDBError(c, err)
		return
	}
	views := make([]marketingReviewView, 0, len(rows))
	for _, r := range rows {
		v, err := marketingReviewDetails(r)
		if err != nil {
			marketingDBError(c, err)
			return
		}
		views = append(views, v)
	}
	c.JSON(200, gin.H{"reviews": views})
}

func listMarketingReviews(c *gin.Context) {
	query := marketingDB(c).Where("project = ?", marketingProjectFor(c))
	var filters int
	for _, key := range []string{"beat_id", "target_id", "placement_id"} {
		if raw := c.Query(key); raw != "" {
			value, err := strconv.ParseUint(raw, 10, 32)
			if err != nil || value == 0 {
				marketingError(c, 400, "Provide valid review filters.")
				return
			}
			query = query.Where(key+" = ?", value)
			filters++
		}
	}
	after, err := strconv.ParseUint(c.DefaultQuery("after_id", "0"), 10, 32)
	if err != nil || filters == 0 {
		marketingError(c, 400, "Filter by beat, target or placement and provide a valid cursor.")
		return
	}
	limit, err := strconv.Atoi(c.DefaultQuery("limit", "10"))
	if err != nil || limit < 1 || limit > 20 {
		marketingError(c, 400, "Use a page size from 1 to 20.")
		return
	}
	var stored []models.MarketingReview
	if err := query.Where("id > ?", after).Order("id ASC").Limit(limit + 1).Find(&stored).Error; err != nil {
		marketingDBError(c, err)
		return
	}
	more := len(stored) > limit
	if more {
		stored = stored[:limit]
	}
	views := make([]marketingReviewView, 0, len(stored))
	for _, r := range stored {
		v, err := marketingReviewDetails(r)
		if err != nil {
			marketingDBError(c, err)
			return
		}
		views = append(views, v)
	}
	var next *uint
	if more {
		n := stored[len(stored)-1].ID
		next = &n
	}
	c.JSON(200, gin.H{"reviews": views, "has_more": more, "next_after_id": next, "limit": limit})
}
