package endpoints

import "github.com/gin-gonic/gin"

func registerMCPDiscord(g *gin.RouterGroup) {
	g.GET("/discord/batch", mcpDiscordBatch)
	g.GET("/discord/farfield/queue", mcpFarfieldQueue)
	g.GET("/discord/heptagram/queue", mcpHeptagramQueue)
	g.PATCH("/discord/farfield/queue/:id/status", mcpFarfieldQueueStatus)
	g.PATCH("/discord/heptagram/queue/:id/status", mcpHeptagramQueueStatus)
	g.POST("/discord/farfield/notice", mcpFarfieldNotice)
	g.GET("/discord/asset-threads/:id/messages", mcpDiscordAssetThreadPage)
	g.GET("/discord/read/channels", mcpLiveDiscordChannels)
	g.GET("/discord/read/channels/:channel/threads", mcpLiveDiscordThreads)
	g.GET("/discord/read/channels/:channel/messages", mcpLiveDiscordMessages)
	g.GET("/discord/read/channels/:channel/messages/:message", mcpLiveDiscordMessage)
	g.GET("/discord/messages/:id", mcpDiscordDetail)
	g.POST("/discord/messages/:id/intake", mcpDiscordIntake)
	g.POST("/discord/messages/:id/disposition", mcpDiscordDisposition)

}
