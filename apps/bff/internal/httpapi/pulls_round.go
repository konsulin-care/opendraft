package httpapi

import (
	"encoding/json"
	"net/http"
	"regexp"

	"github.com/konsulin-care/opendraft/apps/bff/internal/github"
	"github.com/konsulin-care/opendraft/apps/bff/internal/session"
)

const (
	// pullRoundPath saves a review round on a pull request: it replaces the
	// pull body with the round brief and requests the GitHub reviewers.
	pullRoundPath  = "/@api/repos/{owner}/{repo}/pulls/{number}/round"
	reviewersField = "reviewers"
	roundBodyField = "body"
)

// reviewerLoginPattern accepts a GitHub user login.
var reviewerLoginPattern = regexp.MustCompile(`^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$`)

// pullsRoundHandler serves the review round endpoint.
type pullsRoundHandler struct {
	auth   *authHandler
	github *github.Client
}

// newPullsRoundHandler builds the review round handler on the shared auth
// handler so every request goes through session authentication.
func newPullsRoundHandler(auth *authHandler, deps Deps) *pullsRoundHandler {
	return &pullsRoundHandler{auth: auth, github: deps.GitHub}
}

// pullRoundBody is the JSON body of the review round endpoint.
type pullRoundBody struct {
	Body      string   `json:"body"`
	Reviewers []string `json:"reviewers"`
}

// handleRound serves POST /@api/repos/{owner}/{repo}/pulls/{number}/round. It
// validates every reviewer login, updates the pull body, requests the reviewers
// and answers 204 on success.
func (h *pullsRoundHandler) handleRound(w http.ResponseWriter, r *http.Request) {
	owner, repo, ok := repoPathParams(w, r)
	if !ok {
		return
	}
	number, ok := mergePullNumber(w, r)
	if !ok {
		return
	}
	h.auth.requireSession(func(w http.ResponseWriter, r *http.Request, sess session.Session) {
		var body pullRoundBody
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&body); err != nil {
			writeInvalidRequest(w, roundBodyField)
			return
		}
		if !validReviewers(body.Reviewers) {
			writeInvalidRequest(w, reviewersField)
			return
		}

		if err := h.github.UpdatePullBody(r.Context(), sess.AccessToken, owner, repo, number, body.Body); err != nil {
			writeRepoError(w, err)
			return
		}
		if err := h.github.RequestReviewers(r.Context(), sess.AccessToken, owner, repo, number, body.Reviewers); err != nil {
			writeRepoError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}).ServeHTTP(w, r)
}

// validReviewers reports whether every reviewer entry is a GitHub login. An
// empty list is valid.
func validReviewers(reviewers []string) bool {
	for _, reviewer := range reviewers {
		if !reviewerLoginPattern.MatchString(reviewer) {
			return false
		}
	}
	return true
}
