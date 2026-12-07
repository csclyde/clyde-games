package endpoints

import (
	"encoding/json"
	"net/http"
	"net/url"
	"time"

	"github.com/gin-gonic/gin"
)

func mcpLiveDiscordChannels(c *gin.Context) {
	mcpLiveDiscordRead(c, "/discord-read/channels")
}

func mcpLiveDiscordThreads(c *gin.Context) {
	channelID := c.Param("channel")
	state := c.DefaultQuery("state", "active")
	before, paginated := c.GetQuery("before")
	if !validSnowflake(channelID) || !validDiscordArchiveCursor(state, before, paginated) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid Discord channel, thread state, or archive cursor"})
		return
	}
	query := url.Values{"state": {state}}
	if paginated {
		query.Set("before", before)
	}
	mcpLiveDiscordRead(c, "/discord-read/channels/"+channelID+"/threads?"+query.Encode())
}

func validDiscordArchiveCursor(state, before string, paginated bool) bool {
	switch state {
	case "active":
		return !paginated
	case "joined_private_archived":
		return !paginated || validSnowflake(before)
	case "public_archived", "private_archived":
		if !paginated {
			return true
		}
		_, err := time.Parse(time.RFC3339Nano, before)
		return err == nil && len(before) <= 30 && before[len(before)-1] == 'Z'
	default:
		return false
	}
}

func mcpLiveDiscordMessages(c *gin.Context) {
	channelID := c.Param("channel")
	before, paginated := c.GetQuery("before")
	if !validSnowflake(channelID) || (paginated && !validSnowflake(before)) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid Discord channel or message cursor"})
		return
	}
	path := "/discord-read/channels/" + channelID + "/messages"
	if paginated {
		path += "?before=" + url.QueryEscape(before)
	}
	mcpLiveDiscordRead(c, path)
}

func mcpLiveDiscordMessage(c *gin.Context) {
	channelID, messageID := c.Param("channel"), c.Param("message")
	if !validSnowflake(channelID) || !validSnowflake(messageID) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid Discord channel or message ID"})
		return
	}
	mcpLiveDiscordRead(c, "/discord-read/channels/"+channelID+"/messages/"+messageID)
}

func mcpLiveDiscordRead(c *gin.Context, path string) {
	var result json.RawMessage
	if err := discordBotCall(c.Request.Context(), http.MethodGet, path, nil, &result); err != nil {
		switch err {
		case discordBotHTTPError(http.StatusBadRequest):
			c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid Discord read request"})
		case discordBotHTTPError(http.StatusForbidden):
			c.JSON(http.StatusForbidden, gin.H{"error": "Little Clyde lacks Discord permission for this read"})
		case discordBotHTTPError(http.StatusNotFound):
			c.JSON(http.StatusNotFound, gin.H{"error": "Discord channel, thread, or message unavailable in the configured server"})
		case discordBotHTTPError(http.StatusServiceUnavailable):
			c.JSON(http.StatusServiceUnavailable, gin.H{"error": "Live Discord reading is not configured"})
		default:
			c.JSON(http.StatusBadGateway, gin.H{"error": "Little Clyde could not complete the Discord read"})
		}
		return
	}
	c.Data(http.StatusOK, "application/json", result)
}
