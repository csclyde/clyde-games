package endpoints

import (
	"encoding/json"
	"net/http"
	"net/url"

	"github.com/gin-gonic/gin"
)

func mcpDiscordAssetThreadPage(c *gin.Context) {
	threadID := c.Param("id")
	before, paginated := c.GetQuery("before")
	if !validSnowflake(threadID) || (paginated && !validSnowflake(before)) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid Discord thread ID or message cursor"})
		return
	}

	path := "/asset-threads/" + threadID + "/messages"
	if paginated {
		path += "?before=" + url.QueryEscape(before)
	}
	var page struct {
		ThreadID         string            `json:"thread_id"`
		Messages         []json.RawMessage `json:"messages"`
		NextBefore       *string           `json:"next_before"`
		UntrustedContent bool              `json:"untrusted_content"`
	}
	if err := discordBotCall(c.Request.Context(), http.MethodGet, path, nil, &page); err != nil {
		if err == discordBotHTTPError(http.StatusNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "Discord asset thread unavailable"})
			return
		}
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	if page.ThreadID != threadID || page.Messages == nil || len(page.Messages) > 20 ||
		(page.NextBefore != nil && !validSnowflake(*page.NextBefore)) {
		c.JSON(http.StatusBadGateway, gin.H{"error": "invalid Little Clyde asset page"})
		return
	}

	page.UntrustedContent = true
	c.JSON(http.StatusOK, page)
}
