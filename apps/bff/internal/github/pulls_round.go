package github

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
)

// requestReviewersRequest is the JSON body of a GitHub review request.
type requestReviewersRequest struct {
	Reviewers []string `json:"reviewers"`
}

// updatePullBodyRequest is the JSON body of a pull request update.
type updatePullBodyRequest struct {
	Body string `json:"body"`
}

// pullRoundTarget builds the GitHub API URL of one pull request in owner/repo.
func (c *Client) pullRoundTarget(owner, repo string, number int) string {
	return c.APIURL + "/repos/" + url.PathEscape(owner) + "/" + url.PathEscape(repo) +
		"/pulls/" + strconv.Itoa(number)
}

// RequestReviewers asks GitHub to add the given user logins as reviewers of pull
// request number in owner/repo. An empty login list makes no request and
// returns nil. Unauthorized and forbidden answers map to ErrForbidden, any
// other failure to ErrUpstream.
func (c *Client) RequestReviewers(ctx context.Context, token, owner, repo string, number int, logins []string) error {
	if len(logins) == 0 {
		return nil
	}
	body, err := json.Marshal(requestReviewersRequest{Reviewers: logins})
	if err != nil {
		return fmt.Errorf("github: encode review request: %w", err)
	}
	target := c.pullRoundTarget(owner, repo, number) + "/requested_reviewers"
	req, err := c.newActionRequest(ctx, http.MethodPost, token, target, body)
	if err != nil {
		return err
	}
	return c.doActionJSON(req, nil)
}

// UpdatePullBody replaces the description body of pull request number in
// owner/repo. Unauthorized and forbidden answers map to ErrForbidden, any other
// failure to ErrUpstream.
func (c *Client) UpdatePullBody(ctx context.Context, token, owner, repo string, number int, body string) error {
	payload, err := json.Marshal(updatePullBodyRequest{Body: body})
	if err != nil {
		return fmt.Errorf("github: encode pull update: %w", err)
	}
	req, err := c.newActionRequest(ctx, http.MethodPatch, token, c.pullRoundTarget(owner, repo, number), payload)
	if err != nil {
		return err
	}
	return c.doActionJSON(req, nil)
}
