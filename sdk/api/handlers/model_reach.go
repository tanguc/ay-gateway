package handlers

import "github.com/gin-gonic/gin"

// ModelOutOfReach says whether none of the accounts the client's key reaches
// has one of these names of a model. It is false while nothing limits the key.
// A handler that looks a model up among all accounts asks this before its
// answer depends on what it found.
func (h *BaseAPIHandler) ModelOutOfReach(c *gin.Context, models ...string) bool {
	return h != nil && h.outOfReach != nil && c != nil && h.outOfReach(c, models...)
}
