package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/konsulin-care/opendraft/apps/bff/internal/github"
	"github.com/konsulin-care/opendraft/apps/bff/internal/session"
)

const (
	comparePath = "/@api/repos/{owner}/{repo}/compare"
	// rateLimitedCode is the error code of a GitHub rate-limited answer.
	rateLimitedCode = "rate_limited"
	// compareNoCache prevents clients and proxies caching a freshness probe.
	compareNoCache = "no-cache"
)

// compareHandler serves the upstream freshness comparison of a draft head.
type compareHandler struct {
	auth   *authHandler
	github *github.Client
}

// newCompareHandler builds the compare handler on the shared auth handler so
// every request goes through session authentication.
func newCompareHandler(auth *authHandler, deps Deps) *compareHandler {
	return &compareHandler{auth: auth, github: deps.GitHub}
}

// compareResponse is the JSON answer of the compare endpoint.
type compareResponse struct {
	UpstreamSHA  string `json:"upstreamSha"`
	MergeBaseSHA string `json:"mergeBaseSha"`
	BehindBy     int    `json:"behindBy"`
	AheadBy      int    `json:"aheadBy"`
}

// handleCompare serves GET /@api/repos/{owner}/{repo}/compare?base=&head=. It
// validates both query parameters before any GitHub call, forwards the request
// If-None-Match to the compare API and answers the freshness fields with an
// ETag. Rate limiting maps to a 429 with Retry-After in whole seconds.
func (h *compareHandler) handleCompare(w http.ResponseWriter, r *http.Request) {
	owner, repo, ok := repoPathParams(w, r)
	if !ok {
		return
	}
	base := r.URL.Query().Get(baseField)
	if !headBasePattern.MatchString(base) {
		writeInvalidRequest(w, baseField)
		return
	}
	head := r.URL.Query().Get(headField)
	if !headBasePattern.MatchString(head) {
		writeInvalidRequest(w, headField)
		return
	}

	h.auth.requireSession(func(w http.ResponseWriter, r *http.Request, sess session.Session) {
		fresh, err := h.github.CompareFreshness(r.Context(), sess.AccessToken, owner, repo, base, head, r.Header.Get("If-None-Match"))
		if err != nil {
			writeCompareError(w, err)
			return
		}
		if fresh.ETag != "" {
			w.Header().Set("ETag", fresh.ETag)
		}
		w.Header().Set("Cache-Control", compareNoCache)
		if fresh.NotModified {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		writeJSON(w, http.StatusOK, compareResponse{
			UpstreamSHA:  fresh.UpstreamSHA,
			MergeBaseSHA: fresh.MergeBaseSHA,
			BehindBy:     fresh.BehindBy,
			AheadBy:      fresh.AheadBy,
		})
	}).ServeHTTP(w, r)
}

// writeCompareError maps a compare failure to its JSON answer: rate limiting to
// 429 with Retry-After, everything else through writeRepoError.
func writeCompareError(w http.ResponseWriter, err error) {
	var limited *github.RateLimitError
	if errors.As(err, &limited) {
		w.Header().Set("Retry-After", strconv.Itoa(retryAfterSeconds(limited.RetryAfter)))
		writeError(w, http.StatusTooManyRequests, rateLimitedCode)
		return
	}
	writeRepoError(w, err)
}

// retryAfterSeconds converts a retry window to whole seconds, floored at one.
func retryAfterSeconds(wait time.Duration) int {
	seconds := int(wait / time.Second)
	if seconds < 1 {
		return 1
	}
	return seconds
}
