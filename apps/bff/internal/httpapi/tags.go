package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"

	"github.com/konsulin-care/opendraft/apps/bff/internal/github"
	"github.com/konsulin-care/opendraft/apps/bff/internal/session"
)

const (
	// tagsPath creates an annotated release tag on a repository commit.
	tagsPath      = "/@api/repos/{owner}/{repo}/tags"
	tagField      = "tag"
	tagExistsCode = "tag_exists"
)

// tagNamePattern accepts semver release tags without a pre-release suffix.
var tagNamePattern = regexp.MustCompile(`^v\d+\.\d+\.\d+$`)

// tagSHAPattern accepts a full 40-character lowercase hexadecimal commit sha.
var tagSHAPattern = regexp.MustCompile(`^[0-9a-f]{40}$`)

// tagsHandler serves the annotated release tag endpoint used by the
// approve-and-merge flow.
type tagsHandler struct {
	auth   *authHandler
	github *github.Client
}

// newTagsHandler builds the tags handler on the shared auth handler so every
// request goes through session authentication.
func newTagsHandler(auth *authHandler, deps Deps) *tagsHandler {
	return &tagsHandler{auth: auth, github: deps.GitHub}
}

// createTagBody is the JSON body of the tag creation endpoint.
type createTagBody struct {
	Tag     string `json:"tag"`
	SHA     string `json:"sha"`
	Message string `json:"message"`
}

// createTagResponse is the JSON answer of a successful tag creation.
type createTagResponse struct {
	Tag string `json:"tag"`
	SHA string `json:"sha"`
}

// handleCreate serves POST /@api/repos/{owner}/{repo}/tags. It validates the
// tag name and commit sha before any GitHub call, answers 201 with the created
// tag and maps an existing tag to 409 tag_exists.
func (h *tagsHandler) handleCreate(w http.ResponseWriter, r *http.Request) {
	owner, repo, ok := repoPathParams(w, r)
	if !ok {
		return
	}
	h.auth.requireSession(func(w http.ResponseWriter, r *http.Request, sess session.Session) {
		var body createTagBody
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&body); err != nil {
			writeInvalidRequest(w, tagField)
			return
		}
		if !tagNamePattern.MatchString(body.Tag) {
			writeInvalidRequest(w, tagField)
			return
		}
		if !tagSHAPattern.MatchString(body.SHA) {
			writeInvalidRequest(w, shaField)
			return
		}

		err := h.github.CreateAnnotatedTag(r.Context(), sess.AccessToken, owner, repo, body.Tag, body.SHA, body.Message)
		if errors.Is(err, github.ErrTagExists) {
			writeError(w, http.StatusConflict, tagExistsCode)
			return
		}
		if err != nil {
			writeRepoError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, createTagResponse{Tag: body.Tag, SHA: body.SHA})
	}).ServeHTTP(w, r)
}
