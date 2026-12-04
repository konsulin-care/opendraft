package github

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
)

var (
	// ErrNotMergeable is returned when GitHub refuses the pull request merge
	// because the merge commit is disallowed or the pull request cannot be
	// merged (HTTP 405).
	ErrNotMergeable = errors.New("github: pull request not mergeable")
	// ErrHeadMoved is returned when the pull request head sha no longer matches
	// the sha the user saw (HTTP 409).
	ErrHeadMoved = errors.New("github: pull request head moved")
)

// mergePullRequest is the JSON body of a pull request merge. It always asks for
// a merge commit and guards the merge with the head sha the user saw.
type mergePullRequest struct {
	MergeMethod string `json:"merge_method"`
	SHA         string `json:"sha"`
}

// mergePullResponse is the subset of GitHub's pull request merge JSON the BFF
// reads.
type mergePullResponse struct {
	SHA string `json:"sha"`
}

// MergePull merges pull request number of owner/repo with a merge commit,
// guarded by headSHA. A 405 answer maps to ErrNotMergeable, 409 to ErrHeadMoved,
// 401/403 to ErrForbidden and every other failure to ErrUpstream. It returns the
// merge commit sha.
func (c *Client) MergePull(ctx context.Context, token, owner, repo string, number int, headSHA string) (string, error) {
	target := c.APIURL + "/repos/" + url.PathEscape(owner) + "/" + url.PathEscape(repo) +
		"/pulls/" + strconv.Itoa(number) + "/merge"
	body, err := json.Marshal(mergePullRequest{MergeMethod: "merge", SHA: headSHA})
	if err != nil {
		return "", fmt.Errorf("github: encode merge request: %w", err)
	}
	req, err := c.newActionRequest(ctx, http.MethodPut, token, target, body)
	if err != nil {
		return "", err
	}
	resp, err := c.httpClient().Do(req)
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrUpstream, err)
	}
	defer func() { _ = resp.Body.Close() }()

	switch {
	case resp.StatusCode >= 200 && resp.StatusCode <= 299:
	case resp.StatusCode == http.StatusMethodNotAllowed:
		return "", ErrNotMergeable
	case resp.StatusCode == http.StatusConflict:
		return "", ErrHeadMoved
	case resp.StatusCode == http.StatusUnauthorized,
		resp.StatusCode == http.StatusForbidden:
		return "", ErrForbidden
	default:
		return "", fmt.Errorf("%w: status %d", ErrUpstream, resp.StatusCode)
	}

	var parsed mergePullResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&parsed); err != nil {
		return "", fmt.Errorf("%w: decode merge response", ErrUpstream)
	}
	return parsed.SHA, nil
}
