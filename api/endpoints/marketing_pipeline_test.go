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

func TestMarketingSharedCatalogAndGamePipeline(t *testing.T) {
	db := syncTestDB(t)
	if err := models.MigrateMarketing(db); err != nil {
		t.Fatal(err)
	}
	for _, project := range []string{marketingProject, marketingNecrovale, marketingProdigy} {
		if err := db.Create(&models.Project{ID: project, Name: project, SteamAppID: marketingSteamApp(project)}).Error; err != nil {
			t.Fatal(err)
		}
	}
	token := strings.Repeat("x", 36)
	t.Setenv("MCP_UPSTREAM_TOKEN", token)
	router := gin.New()
	RegisterMCPRoutes(router)
	call := func(project, method, path, body string, want int) string {
		t.Helper()
		req := httptest.NewRequest(method, "/internal/mcp/marketing/"+project+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer "+token)
		res := httptest.NewRecorder()
		router.ServeHTTP(res, req)
		if res.Code != want {
			t.Fatalf("%s %s/%s got %d want %d: %s", method, project, path, res.Code, want, res.Body.String())
		}
		return res.Body.String()
	}
	target := parsePipelineResponse[marketingTargetView](t, call(marketingProject, "POST", "/targets",
		`{"kind":"creator","name":"Game Reviewer","platform":"youtube","channel_urls":["https://www.youtube.com/@gamereviewer"],"email":"fake@example.test"}`, 201))
	targetPath := fmt.Sprintf("/targets/%d", target.ID)
	if target.ID == 0 || target.Creator == nil || target.Creator.Email != "" {
		t.Fatalf("target not created securely: %+v", target)
	}
	call(marketingProject, "PUT", targetPath+"/creator-evidence", `{"version":0,"coverage":{"status":"covered","checked_at":"2026-01-01","items":[{"title":"Cursemark review","url":"https://youtu.be/abcdefghijk","date":"2025-12-31","format":"video"}]}}`, 200)
	call(marketingProdigy, "PUT", targetPath+"/creator-evidence", `{"version":0,"coverage":{"status":"no_result","checked_at":"2026-01-01","items":[]}}`, 200)
	call(marketingNecrovale, "PUT", targetPath+"/history", `{"version":0,"history":{"outreach_status":"contacted","activity_status":"not_checked","checked_on":"2026-01-01","sources":[]}}`, 200)
	call(marketingNecrovale, "PUT", targetPath+"/history", `{"version":0,"history":{"outreach_status":"not_checked","activity_status":"not_checked","checked_on":"2026-01-01","sources":[]}}`, 409)
	call(marketingProject, "PUT", targetPath+"/impact", `{"version":0,"observations":[{"metric":"youtube_views","url":"https://youtu.be/abcdefghijk","title":"Cursemark review","observed_on":"2026-01-02","value":990,"scope":"dedicated"}]}`, 200)
	for _, game := range []string{marketingProject, marketingNecrovale, marketingProdigy} {
		list := parsePipelineResponse[struct {
			Targets []marketingTargetView `json:"targets"`
		}](t, call(game, "GET", "/targets", "", 200))
		if len(list.Targets) != 1 || list.Targets[0].ID != target.ID ||
			list.Targets[0].Impact.Level != 1 || list.Targets[0].Impact.Project != marketingProject {
			t.Fatalf("%s catalog duplicated or missing: %+v", game, list)
		}
	}
	detail := parsePipelineResponse[marketingTargetView](t, call(marketingProdigy, "GET", targetPath, "", 200))
	if detail.Impact.Level != 1 || detail.Impact.Project != marketingProject || detail.Evidence.Coverage.Status != "no_result" || detail.History != nil || detail.ImpactEvidence.Version != 0 ||
		detail.GameActivity[marketingProject].Evidence.Coverage.Status != "covered" ||
		detail.GameActivity[marketingProject].ImpactEvidence.Version != 1 ||
		detail.GameActivity[marketingNecrovale].History.OutreachStatus != "contacted" ||
		detail.GameActivity[marketingNecrovale].Evidence.Coverage.Status != "not_checked" {
		t.Fatalf("Game evidence bled across games: %+v", detail.GameActivity)
	}

	call(marketingNecrovale, "PUT", targetPath+"/creator-evidence", `{"version":0,"coverage":{"status":"covered","checked_at":"2026-01-03","items":[{"title":"Necrovale review","url":"https://youtu.be/ABCDEFGHIJK","date":"2026-01-02","format":"video"}]}}`, 200)
	type impactSave struct {
		Impact   marketingImpactSummary `json:"impact"`
		Evidence marketingImpactDetail  `json:"impact_evidence"`
	}
	saved := parsePipelineResponse[impactSave](t, call(marketingNecrovale, "PUT", targetPath+"/impact", `{"version":0,"observations":[{"metric":"youtube_views","url":"https://youtu.be/ABCDEFGHIJK","title":"Necrovale review","observed_on":"2026-01-04","value":12000,"scope":"shared"}]}`, 200))
	if saved.Impact.Level != 1 || saved.Impact.Project != marketingProject || saved.Evidence.Version != 1 {
		t.Fatalf("Mixed-game count scored or original score lost: %+v", saved)
	}
	saved = parsePipelineResponse[impactSave](t, call(marketingNecrovale, "PUT", targetPath+"/impact", `{"version":1,"observations":[{"metric":"youtube_views","url":"https://youtu.be/ABCDEFGHIJK","title":"Necrovale review","observed_on":"2026-01-05","value":12500,"scope":"dedicated"}]}`, 200))
	if saved.Impact.Level != 3 || saved.Impact.Project != marketingNecrovale || saved.Evidence.Version != 2 {
		t.Fatalf("Cross-game contribution not reflected in save: %+v", saved)
	}
	for _, game := range marketingImpactProjects {
		list := parsePipelineResponse[struct {
			Targets []marketingTargetView `json:"targets"`
		}](t, call(game, "GET", "/targets", "", 200))
		detail := parsePipelineResponse[marketingTargetView](t, call(game, "GET", targetPath, "", 200))
		if len(list.Targets) != 1 || list.Targets[0].Impact != saved.Impact || detail.Impact != saved.Impact ||
			detail.GameActivity[marketingProject].ImpactEvidence.Version != 1 ||
			detail.GameActivity[marketingNecrovale].ImpactEvidence.Version != 2 ||
			detail.GameActivity[marketingProdigy].ImpactEvidence.Version != 0 ||
			detail.ImpactEvidence.Version != detail.GameActivity[game].ImpactEvidence.Version {
			t.Fatalf("%s shared score or game-scoped evidence is wrong: %+v", game, detail)
		}
	}

	beats := map[string]marketingBeatView{}
	for _, game := range []string{marketingProject, marketingNecrovale, marketingProdigy} {
		beats[game] = parsePipelineResponse[marketingBeatView](t, call(game, "POST", "/beats", `{"name":"Pilot","brief":"One gameplay moment","call_to_action":"wishlist"}`, 201))
	}
	beat := beats[marketingProdigy]
	beatPath := fmt.Sprintf("/beats/%d", beat.ID)
	call(marketingNecrovale, "GET", beatPath, "", 404)
	call(marketingProject, "PUT", beatPath+targetPath, "", 404)
	call(marketingProdigy, "PUT", beatPath+targetPath, "", 204)
	body := fmt.Sprintf(`{"target_id":%d,"platform":"email","community":"Game Reviewer","title":"First look","copy":"Would this fit? {steam_link}","decision":"hold"}`, target.ID)
	post := parsePipelineResponse[marketingPost](t, call(marketingProdigy, "POST", beatPath+"/placements", body, 201))
	if !strings.Contains(post.SteamURL, "/5502570/?") || !strings.Contains(post.SteamURL, "pathprodigy-beat-") {
		t.Fatalf("Wrong attribution URL: %s", post.SteamURL)
	}
	placementPath := fmt.Sprintf("%s/placements/%d", beatPath, post.ID)
	call(marketingNecrovale, "GET", placementPath, "", 404)
	call(marketingProdigy, "POST", placementPath+"/reviews", `{"observed_on":"2026-01-02","note":"Unsent."}`, 409)
	outcome := fmt.Sprintf(`{"target_id":%d,"version":%d,"published_at":"2026-01-01T09:00:00Z","gmail_thread_id":"1234abcd5678"}`, target.ID, post.Version)
	out := parsePipelineResponse[marketingPost](t, call(marketingProdigy, "PUT", placementPath+"/outcome", outcome, 200))
	retry := parsePipelineResponse[marketingPost](t, call(marketingProdigy, "PUT", placementPath+"/outcome", outcome, 200))
	if out.GmailThreadID != "1234abcd5678" || out.PublishedURL != "" || out.Version != post.Version+1 || retry.Version != out.Version {
		t.Fatalf("Wrong outcome: %+v", out)
	}
	draftEdit := strings.TrimSuffix(body, "}") + fmt.Sprintf(`,"version":%d}`, out.Version)
	edited := parsePipelineResponse[marketingPost](t, call(marketingProdigy, "PUT", placementPath, draftEdit, 200))
	if edited.GmailThreadID != out.GmailThreadID || edited.PublishedAt == nil {
		t.Fatal("draft edit cleared outcome")
	}

	metric := `{"observed_on":"2026-01-02","metrics":[{"name":"replies","value":0},{"name":"views","value":null}],"note":"Views not available."}`
	evidence := parsePipelineResponse[marketingReviewView](t, call(marketingProdigy, "POST", placementPath+"/reviews", metric, 200))
	again := parsePipelineResponse[marketingReviewView](t, call(marketingProdigy, "POST", placementPath+"/reviews", metric, 200))
	if evidence.ID == 0 || evidence.ID != again.ID || evidence.Kind != "placement" || evidence.Metrics[0].Value == nil || *evidence.Metrics[0].Value != 0 || evidence.Metrics[1].Value != nil {
		t.Fatalf("Review lost exact retry or unknown: %+v", evidence)
	}
	call(marketingProdigy, "POST", beatPath+"/reviews", `{"observed_on":"2026-01-02","note":"No write if target invalid.","target_notes":[{"target_id":999,"note":"Invalid"}]}`, 404)
	call(marketingProdigy, "POST", beatPath+"/reviews", fmt.Sprintf(`{"observed_on":"2026-01-02","note":"Use a shorter opener.","target_notes":[{"target_id":%d,"note":"Prefer relevant game comparisons."}]}`, target.ID), 200)
	type page struct {
		Reviews []marketingReviewView `json:"reviews"`
		Next    *uint                 `json:"next_after_id"`
	}
	first := parsePipelineResponse[page](t, call(marketingProdigy, "GET", fmt.Sprintf("/reviews?target_id=%d&limit=1", target.ID), "", 200))
	if len(first.Reviews) != 1 || first.Next == nil || first.Reviews[0].Kind != "placement" {
		t.Fatalf("Bad review page: %+v", first)
	}
	later := parsePipelineResponse[page](t, call(marketingProdigy, "GET", fmt.Sprintf("/reviews?target_id=%d&after_id=%d", target.ID, *first.Next), "", 200))
	if len(later.Reviews) != 1 || later.Reviews[0].Kind != "target" || later.Next != nil {
		t.Fatalf("Bad target lessons page: %+v", later)
	}
	empty := parsePipelineResponse[page](t, call(marketingProject, "GET", fmt.Sprintf("/reviews?target_id=%d", target.ID), "", 200))
	if len(empty.Reviews) != 0 {
		t.Fatalf("Cross-game review leak: %+v", empty)
	}
}

func parsePipelineResponse[T any](t *testing.T, s string) T {
	t.Helper()
	var out T
	if err := json.Unmarshal([]byte(s), &out); err != nil {
		t.Fatal(err)
	}
	return out
}
