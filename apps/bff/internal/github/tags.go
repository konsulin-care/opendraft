package github

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
)

// ErrTagExists is returned when the tag ref already exists on the repository
// (HTTP 422 when creating the ref).
var ErrTagExists = errors.New("github: tag already exists")

// tagObjectRequest is the JSON body of a git tag object creation.
type tagObjectRequest struct {
	Tag     string `json:"tag"`
	Message string `json:"message"`
	Object  string `json:"object"`
	Type    string `json:"type"`
}

// tagObjectResponse is the subset of GitHub's git tag JSON the BFF reads.
type tagObjectResponse struct {
	SHA string `json:"sha"`
}

// createRefRequest is the JSON body of a git ref creation.
type createRefRequest struct {
	Ref string `json:"ref"`
	SHA string `json:"sha"`
}

// CreateAnnotatedTag creates an annotated tag named tag on the commit sha of
// owner/repo. It first creates the tag object through POST
// /repos/{owner}/{repo}/git/tags and then the refs/tags/<tag> ref pointing at
// the returned tag object sha. An existing tag (422 on the ref creation) maps
// to ErrTagExists, 401/403/404 to ErrForbidden and any other failure to
// ErrUpstream.
func (c *Client) CreateAnnotatedTag(ctx context.Context, token, owner, repo, tag, sha, message string) error {
	base := c.APIURL + "/repos/" + url.PathEscape(owner) + "/" + url.PathEscape(repo)

	payload := tagObjectRequest{Tag: tag, Message: message, Object: sha, Type: "commit"}
	var created tagObjectResponse
	if err := c.postActionJSON(ctx, token, base+"/git/tags", payload, &created); err != nil {
		return err
	}
	if created.SHA == "" {
		return fmt.Errorf("%w: empty tag object sha", ErrUpstream)
	}

	body, err := json.Marshal(createRefRequest{Ref: "refs/tags/" + tag, SHA: created.SHA})
	if err != nil {
		return fmt.Errorf("github: encode tag ref request: %w", err)
	}
	req, err := c.newActionRequest(ctx, http.MethodPost, token, base+"/git/refs", body)
	if err != nil {
		return err
	}
	resp, err := c.httpClient().Do(req)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrUpstream, err)
	}
	defer func() { _ = resp.Body.Close() }()

	switch {
	case resp.StatusCode >= 200 && resp.StatusCode <= 299:
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<20))
		return nil
	case resp.StatusCode == http.StatusUnprocessableEntity:
		return ErrTagExists
	case resp.StatusCode == http.StatusUnauthorized,
		resp.StatusCode == http.StatusForbidden,
		resp.StatusCode == http.StatusNotFound:
		return ErrForbidden
	default:
		return fmt.Errorf("%w: status %d", ErrUpstream, resp.StatusCode)
	}
}
