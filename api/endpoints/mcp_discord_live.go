package endpoints

import (
	"context"
	"encoding/json"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
)

func registerMCPDiscordLive(g *gin.RouterGroup) {
	for _, action := range []string{"channels", "threads", "history", "get", "send"} {
		g.POST("/discord/live/"+action, mcpDiscordLive(action, discordBridgeCall))
	}
}

type discordLiveBridge func(ctx context.Context, method, path, token string, body interface{}, out interface{}) error

func mcpDiscordLive(action string, bridge discordLiveBridge) gin.HandlerFunc {
	return func(c *gin.Context) {
		token := os.Getenv("DISCORD_ADMIN_BRIDGE_TOKEN")
		if len(token) < 32 || token == os.Getenv("DISCORD_INGEST_TOKEN") || token == os.Getenv("MCP_UPSTREAM_TOKEN") {
			c.JSON(200, gin.H{"ok": false, "error": "Little Clyde admin bridge is not configured", "complete": false})
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
		var args map[string]json.RawMessage
		if c.ShouldBindJSON(&args) != nil || args == nil {
			c.JSON(400, gin.H{"error": "expected a JSON object of at most 16 KiB"})
			return
		}
		var reply json.RawMessage
		if err := bridge(c.Request.Context(), http.MethodPost, "/admin-discord/"+action, token, args, &reply); err != nil {
			c.JSON(200, gin.H{"ok": false, "error": err.Error(), "complete": false, "send_outcome_uncertain": action == "send"})
			return
		}
		c.Data(200, "application/json", reply)
	}
}
