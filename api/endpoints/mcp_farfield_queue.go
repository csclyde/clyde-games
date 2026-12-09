package endpoints

import (
	"encoding/json"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
)

var farfieldCommitPattern = regexp.MustCompile(`^[0-9a-fA-F]{40}$`)

type farfieldNotice struct {
	Commit  string `json:"commit"`
	Summary string `json:"summary"`
}

func mcpFarfieldQueue(c *gin.Context) {
	mcpProjectQueue(c, "Farfield", "/farfield/queue")
}

func mcpHeptagramQueue(c *gin.Context) {
	mcpProjectQueue(c, "Heptagram", "/heptagram/queue")
}

func mcpProjectQueue(c *gin.Context, label, path string) {
	after, a := strconv.Atoi(c.DefaultQuery("after", "0"))
	limit, l := strconv.Atoi(c.DefaultQuery("limit", "20"))
	if a != nil || l != nil || after < 0 || after > 10000 || limit < 1 || limit > 50 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid " + label + " queue cursor or limit"})
		return
	}
	query := url.Values{"after": {strconv.Itoa(after)}, "limit": {strconv.Itoa(limit)}}
	mcpWorkQueueCall(c, http.MethodGet, path+"?"+query.Encode(), nil, "Little Clyde could not read the "+label+" queue.")
}

func mcpFarfieldNotice(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8192)
	var body farfieldNotice
	if c.ShouldBindJSON(&body) != nil || !farfieldCommitPattern.MatchString(body.Commit) ||
		strings.TrimSpace(body.Summary) == "" || utf8.RuneCountInString(body.Summary) > 1500 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "A full commit SHA and a short summary are required"})
		return
	}
	mcpWorkQueueCall(c, http.MethodPost, "/farfield/notice", body, "Little Clyde could not complete the Farfield notice. Verify the channel before retrying.")
}

func mcpWorkQueueCall(c *gin.Context, method, path string, body any, failureMessage string) {
	var result json.RawMessage
	if err := discordBotCall(c.Request.Context(), method, path, body, &result); err != nil {
		code := http.StatusBadGateway
		switch err {
		case discordBotHTTPError(http.StatusBadRequest):
			code = http.StatusBadRequest
		case discordBotHTTPError(http.StatusConflict):
			code = http.StatusConflict
		case discordBotHTTPError(http.StatusForbidden):
			code = http.StatusForbidden
		case discordBotHTTPError(http.StatusNotFound), discordBotHTTPError(http.StatusServiceUnavailable):
			code = http.StatusServiceUnavailable
		}
		c.JSON(code, gin.H{"error": failureMessage})
		return
	}
	c.Data(http.StatusOK, "application/json", result)
}
