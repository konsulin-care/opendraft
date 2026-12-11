package github

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
)

// OpenPull is one open pull request of a repository as the review flow reads it.
type OpenPull struct {
	// Title is the pull request title.
	Title string
	// Author is the login of the pull request author (user.login).
	Author string
	// HeadRef is the head branch name without owner (head.ref).
	HeadRef string
	// HeadLabel is the head branch label with owner (head.label).
	HeadLabel string
	// HeadSHA is the commit SHA the head branch points at.
	HeadSHA string
	// BaseSHA is the merge base commit of the compare between the base ref and
	// the head sha (merge_base_commit.sha).
	BaseSHA string
	// URL is the browser URL of the pull request (html_url).
	URL string
	// Number is the pull request number within the repository.
	Number int
}

// openPullResponse mirrors one entry of GET /repos/{o}/{r}/pulls.
type openPullResponse struct {
	Title   string `json:"title"`
	HTMLURL string `json:"html_url"`
	User    struct {
		Login string `json:"login"`
	} `json:"user"`
	Head struct {
		Ref   string `json:"ref"`
		Label string `json:"label"`
		SHA   string `json:"sha"`
	} `json:"head"`
	Base struct {
		Ref string `json:"ref"`
	} `json:"base"`
	Number int `json:"number"`
}

// compareResponse mirrors the merge base field of
// GET /repos/{o}/{r}/compare/{base}...{head}.
type compareResponse struct {
	MergeBaseCommit struct {
		SHA string `json:"sha"`
	} `json:"merge_base_commit"`
}

// pullCommitEntry mirrors the sha field of GET /repos/{o}/{r}/pulls/{n}/commits.
type pullCommitEntry struct {
	SHA string `json:"sha"`
}

// ListOpenPulls lists the open pull requests of owner/repo, newest first as
// GitHub orders them, one page of up to 100 entries. Unauthorized and
// forbidden answers map to ErrForbidden, any other status or transport failure
// to ErrUpstream.
func (c *Client) ListOpenPulls(ctx context.Context, token, owner, repo string) ([]OpenPull, error) {
	query := url.Values{}
	query.Set("state", "open")
	query.Set("per_page", "100")
	target := c.APIURL + "/repos/" + url.PathEscape(owner) + "/" + url.PathEscape(repo) +
		"/pulls?" + query.Encode()

	body, err := c.getPullsJSON(ctx, token, target)
	if err != nil {
		return nil, err
	}
	var entries []openPullResponse
	if err := json.Unmarshal(body, &entries); err != nil {
		return nil, fmt.Errorf("%w: decode pulls", ErrUpstream)
	}
	pulls := make([]OpenPull, 0, len(entries))
	for _, entry := range entries {
		baseSHA, err := c.compareMergeBase(ctx, token, owner, repo, entry.Base.Ref, entry.Head.SHA)
		if err != nil {
			return nil, err
		}
		pulls = append(pulls, OpenPull{
			Number:    entry.Number,
			Title:     entry.Title,
			Author:    entry.User.Login,
			HeadRef:   entry.Head.Ref,
			HeadLabel: entry.Head.Label,
			HeadSHA:   entry.Head.SHA,
			BaseSHA:   baseSHA,
			URL:       entry.HTMLURL,
		})
	}
	return pulls, nil
}

// compareMergeBase returns the merge base commit sha of the compare between
// base and head. Error mapping matches ListOpenPulls.
func (c *Client) compareMergeBase(ctx context.Context, token, owner, repo, base, head string) (string, error) {
	target := c.APIURL + "/repos/" + url.PathEscape(owner) + "/" + url.PathEscape(repo) +
		"/compare/" + url.PathEscape(base) + "..." + url.PathEscape(head)

	body, err := c.getPullsJSON(ctx, token, target)
	if err != nil {
		return "", err
	}
	var entry compareResponse
	if err := json.Unmarshal(body, &entry); err != nil {
		return "", fmt.Errorf("%w: decode compare", ErrUpstream)
	}
	return entry.MergeBaseCommit.SHA, nil
}

// PullCommits returns the commit SHAs of pull request number in the order
// GitHub lists them (oldest first), one page of up to 100 entries. Error
// mapping matches ListOpenPulls.
func (c *Client) PullCommits(ctx context.Context, token, owner, repo string, number int) ([]string, error) {
	target := c.APIURL + "/repos/" + url.PathEscape(owner) + "/" + url.PathEscape(repo) +
		"/pulls/" + url.PathEscape(fmt.Sprint(number)) + "/commits?per_page=100"

	body, err := c.getPullsJSON(ctx, token, target)
	if err != nil {
		return nil, err
	}
	var entries []pullCommitEntry
	if err := json.Unmarshal(body, &entries); err != nil {
		return nil, fmt.Errorf("%w: decode pull commits", ErrUpstream)
	}
	shas := make([]string, 0, len(entries))
	for _, entry := range entries {
		shas = append(shas, entry.SHA)
	}
	return shas, nil
}

// getPullsJSON performs an authenticated GET and returns the raw body. It maps
// statuses like DeleteBranch: 401/403 to ErrForbidden, everything else that is
// not 2xx to ErrUpstream.
func (c *Client) getPullsJSON(ctx context.Context, token, target string) ([]byte, error) {
	req, err := c.newActionRequest(ctx, http.MethodGet, token, target, nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.httpClient().Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrUpstream, err)
	}
	defer func() { _ = resp.Body.Close() }()

	switch {
	case resp.StatusCode >= 200 && resp.StatusCode <= 299:
	case resp.StatusCode == http.StatusUnauthorized,
		resp.StatusCode == http.StatusForbidden:
		return nil, ErrForbidden
	default:
		return nil, fmt.Errorf("%w: status %d", ErrUpstream, resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, fmt.Errorf("%w: read response", ErrUpstream)
	}
	return body, nil
}
