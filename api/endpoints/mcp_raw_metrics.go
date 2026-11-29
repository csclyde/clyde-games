package endpoints

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"api.clyde.games/models"
	"github.com/gin-gonic/gin"
)

func mcpRawMetricEvents(c *gin.Context) {
	var q models.RawMetricQuery
	d := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 8<<10))
	d.DisallowUnknownFields()
	if c.Request.URL.RawQuery != "" || d.Decode(&q) != nil || d.Decode(new(interface{})) != io.EOF {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid raw metrics request"})
		return
	}
	q, err := q.Normalize()
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	page, err := models.ReadRawMetricEvents(c.Request.Context(), q)
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, models.ErrMetricsStoreUnavailable) {
			status = http.StatusServiceUnavailable
		}
		c.JSON(status, gin.H{"error": "raw metrics unavailable"})
		return
	}
	c.JSON(http.StatusOK, page)
}
