package endpoints

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"unicode"

	"api.clyde.games/models"
	"github.com/gin-gonic/gin"
)

type playerReportQuery struct {
	PID      string  `json:"pid"`
	Project  *string `json:"project,omitempty"`
	BeforeID uint    `json:"before_id,omitempty"`
	Limit    int     `json:"limit,omitempty"`
}

func mcpPlayerReports(crash bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var a playerReportQuery
		d := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 4096))
		d.DisallowUnknownFields()
		if c.Request.URL.RawQuery != "" || d.Decode(&a) != nil || d.Decode(new(any)) != io.EOF ||
			len(a.PID) > 255 || strings.TrimSpace(a.PID) == "" || strings.ContainsFunc(a.PID, unicode.IsControl) ||
			a.Limit < 0 || a.Limit > 50 ||
			(a.Project != nil && (len(*a.Project) > 64 || *a.Project == "all" ||
				*a.Project != models.NormalizeProjectID(*a.Project) || strings.ContainsFunc(*a.Project, unicode.IsControl))) {
			c.JSON(400, gin.H{"error": "requires exact pid, optional canonical project, and limit 1 to 50"})
			return
		}
		if a.Limit == 0 {
			a.Limit = 20
		}
		rows := []mcpReport{}
		q := scopeMCPReports(mcpQuery(c, crash), a.Project).Where("BINARY p_id = ?", a.PID)
		if a.BeforeID > 0 {
			q = q.Where("id < ?", a.BeforeID)
		}
		if err := q.Order("id DESC").Limit(a.Limit + 1).Find(&rows).Error; err != nil {
			mcpDBError(c, err)
			return
		}
		var next uint
		if len(rows) > a.Limit {
			rows = rows[:a.Limit]
			next = rows[len(rows)-1].ID
		}
		for i := range rows {
			rows[i].Stack = ""
			rows[i].GroupIdentity = ""
			mcpBoundReport(&rows[i], false)
		}
		c.JSON(200, struct {
			Items        []mcpReport `json:"items"`
			NextBeforeID uint        `json:"next_before_id,omitempty"`
		}{rows, next})
	}
}
