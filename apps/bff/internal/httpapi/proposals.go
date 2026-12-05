package httpapi

import (
	"net/http"
	"strconv"

	"github.com/konsulin-care/opendraft/apps/bff/internal/github"
	"github.com/konsulin-care/opendraft/apps/bff/internal/session"
)

const (
	proposalsPath       = "/@api/repos/{owner}/{repo}/proposals"
	proposalCommitsPath = "/@api/repos/{owner}/{repo}/proposals/{number}/commits"
)

// proposalsHandler serves the open pull request and pull commit endpoints used
// by the review and proposal views.
type proposalsHandler struct {
	auth   *authHandler
	github *github.Client
}

// newProposalsHandler builds the proposals handler on the shared auth handler
// so every request goes through session authentication.
func newProposalsHandler(auth *authHandler, deps Deps) *proposalsHandler {
	return &proposalsHandler{auth: auth, github: deps.GitHub}
}

// proposalResponse is one open pull request in the proposals list answer.
type proposalResponse struct {
	Title     string `json:"title"`
	Author    string `json:"author"`
	HeadRef   string `json:"headRef"`
	HeadLabel string `json:"headLabel"`
	HeadSHA   string `json:"headSha"`
	BaseSHA   string `json:"baseSha"`
	URL       string `json:"url"`
	Number    int    `json:"number"`
}

// proposalCommitsResponse is the JSON answer of the pull commits endpoint.
type proposalCommitsResponse struct {
	SHAs []string `json:"shas"`
}

// handleProposals serves GET /@api/repos/{owner}/{repo}/proposals. It returns
// the open pull requests of the repository as a JSON array.
func (h *proposalsHandler) handleProposals(w http.ResponseWriter, r *http.Request) {
	owner, repo, ok := repoPathParams(w, r)
	if !ok {
		return
	}
	h.auth.requireSession(func(w http.ResponseWriter, r *http.Request, sess session.Session) {
		pulls, err := h.github.ListOpenPulls(r.Context(), sess.AccessToken, owner, repo)
		if err != nil {
			writeRepoError(w, err)
			return
		}

		proposals := make([]proposalResponse, 0, len(pulls))
		for _, pull := range pulls {
			proposals = append(proposals, proposalResponse{
				Number:    pull.Number,
				Title:     pull.Title,
				Author:    pull.Author,
				HeadRef:   pull.HeadRef,
				HeadLabel: pull.HeadLabel,
				HeadSHA:   pull.HeadSHA,
				BaseSHA:   pull.BaseSHA,
				URL:       pull.URL,
			})
		}
		writeJSON(w, http.StatusOK, proposals)
	}).ServeHTTP(w, r)
}

// handleProposalCommits serves GET /@api/repos/{owner}/{repo}/proposals/{number}/commits.
// It validates the pull request number before any GitHub call and returns the
// commit SHAs of the pull request.
func (h *proposalsHandler) handleProposalCommits(w http.ResponseWriter, r *http.Request) {
	owner, repo, ok := repoPathParams(w, r)
	if !ok {
		return
	}
	number, err := strconv.Atoi(r.PathValue(numberParam))
	if err != nil || number < 1 {
		writeInvalidRequest(w, numberParam)
		return
	}
	h.auth.requireSession(func(w http.ResponseWriter, r *http.Request, sess session.Session) {
		shas, err := h.github.PullCommits(r.Context(), sess.AccessToken, owner, repo, number)
		if err != nil {
			writeRepoError(w, err)
			return
		}
		if shas == nil {
			shas = []string{}
		}
		writeJSON(w, http.StatusOK, proposalCommitsResponse{SHAs: shas})
	}).ServeHTTP(w, r)
}
