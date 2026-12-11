package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strconv"

	"github.com/konsulin-care/opendraft/apps/bff/internal/github"
	"github.com/konsulin-care/opendraft/apps/bff/internal/session"
)

const (
	// mergePullPath merges a pull request with a merge commit guarded by the
	// head sha the user saw.
	mergePullPath    = "/@api/repos/{owner}/{repo}/pulls/{number}/merge"
	numberParam      = "number"
	shaField         = "sha"
	notMergeableCode = "not_mergeable"
	headMovedCode    = "head_moved"
)

// mergeSHAPattern accepts a full 40-character hexadecimal commit sha.
var mergeSHAPattern = regexp.MustCompile(`^[0-9a-fA-F]{40}$`)

// mergePullBody is the JSON body of the pull request merge endpoint.
type mergePullBody struct {
	SHA string `json:"sha"`
}

// mergePullResponse is the JSON answer of a successful pull request merge.
type mergePullResponse struct {
	SHA    string `json:"sha"`
	Merged bool   `json:"merged"`
}

// handleMergePull serves POST /@api/repos/{owner}/{repo}/pulls/{number}/merge.
// The merge is guarded by the head sha the user saw and always uses a merge
// commit. A GitHub 405 answer maps to 409 not_mergeable, a 409 answer to 409
// head_moved.
func (h *suggestionsHandler) handleMergePull(w http.ResponseWriter, r *http.Request) {
	owner, repo, ok := repoPathParams(w, r)
	if !ok {
		return
	}
	number, ok := mergePullNumber(w, r)
	if !ok {
		return
	}
	h.auth.requireSession(func(w http.ResponseWriter, r *http.Request, sess session.Session) {
		var body mergePullBody
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&body); err != nil {
			writeInvalidRequest(w, shaField)
			return
		}
		if !mergeSHAPattern.MatchString(body.SHA) {
			writeInvalidRequest(w, shaField)
			return
		}

		sha, err := h.github.MergePull(r.Context(), sess.AccessToken, owner, repo, number, body.SHA)
		if errors.Is(err, github.ErrNotMergeable) {
			writeError(w, http.StatusConflict, notMergeableCode)
			return
		}
		if errors.Is(err, github.ErrHeadMoved) {
			writeError(w, http.StatusConflict, headMovedCode)
			return
		}
		if err != nil {
			writeRepoError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, mergePullResponse{Merged: true, SHA: sha})
	}).ServeHTTP(w, r)
}

// mergePullNumber parses and validates the pull request number path segment,
// answering 400 invalid_request when it is not a positive integer.
func mergePullNumber(w http.ResponseWriter, r *http.Request) (int, bool) {
	number, err := strconv.Atoi(r.PathValue(numberParam))
	if err != nil || number < 1 {
		writeInvalidRequest(w, numberParam)
		return 0, false
	}
	return number, true
}
