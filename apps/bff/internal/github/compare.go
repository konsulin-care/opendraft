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
	"time"
)

// ErrRateLimited is the sentinel matched by *RateLimitError, so callers can
// test for rate limiting with errors.Is.
var ErrRateLimited = errors.New("github: rate limited")

// rateLimitFloor is the minimum retry window when only the reset header is
// available and it lies in the past.
const rateLimitFloor = 60 * time.Second

// Freshness is the compare result between an upstream default branch and the
// draft's head commit.
type Freshness struct {
	// UpstreamSHA is the sha of the upstream default branch head
	// (base_commit.sha).
	UpstreamSHA string
	// MergeBaseSHA is the common ancestor of base and head
	// (merge_base_commit.sha).
	MergeBaseSHA string
	// ETag is the response ETag header, empty when GitHub sends none.
	ETag string
	// BehindBy counts the commits head is behind the upstream default branch.
	BehindBy int
	// AheadBy counts the commits head is ahead of the upstream default branch.
	AheadBy int
	// NotModified reports a 304 answer, meaning nothing changed since the
	// request's If-None-Match etag.
	NotModified bool
}

// RateLimitError reports a GitHub rate-limiting answer together with the
// window the caller should wait before retrying.
type RateLimitError struct {
	// RetryAfter is the time to wait before the next upstream call.
	RetryAfter time.Duration
}

// Error renders the retry window of the rate limit answer.
func (e *RateLimitError) Error() string {
	return fmt.Sprintf("github: rate limited for %s", e.RetryAfter)
}

// Is reports whether target is ErrRateLimited, so errors.Is matches the
// sentinel.
func (e *RateLimitError) Is(target error) bool {
	return target == ErrRateLimited
}

// checkCompareResponse mirrors the compare fields CompareFreshness reads.
type checkCompareResponse struct {
	BaseCommit struct {
		SHA string `json:"sha"`
	} `json:"base_commit"`
	MergeBaseCommit struct {
		SHA string `json:"sha"`
	} `json:"merge_base_commit"`
	BehindBy int `json:"behind_by"`
	AheadBy  int `json:"ahead_by"`
}

// CompareFreshness compares the base ref of owner/repo (the upstream default
// branch) with head and reports how far the two sides diverged. A non-empty
// etag is sent as If-None-Match and a 304 answer returns NotModified with the
// response ETag. 401/403/404 map to ErrForbidden, rate limiting on 403/429 to
// *RateLimitError and any other failure to ErrUpstream.
func (c *Client) CompareFreshness(ctx context.Context, token, owner, repo, base, head, etag string) (Freshness, error) {
	query := url.Values{}
	query.Set("per_page", "1")
	target := c.APIURL + "/repos/" + url.PathEscape(owner) + "/" + url.PathEscape(repo) +
		"/compare/" + url.PathEscape(base) + "..." + url.PathEscape(head) +
		"?" + query.Encode()

	req, err := c.newActionRequest(ctx, http.MethodGet, token, target, nil)
	if err != nil {
		return Freshness{}, err
	}
	if etag != "" {
		req.Header.Set("If-None-Match", etag)
	}

	resp, err := c.httpClient().Do(req)
	if err != nil {
		return Freshness{}, fmt.Errorf("%w: %v", ErrUpstream, err)
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode == http.StatusNotModified {
		return Freshness{ETag: resp.Header.Get("ETag"), NotModified: true}, nil
	}

	switch {
	case resp.StatusCode >= 200 && resp.StatusCode <= 299:
	case resp.StatusCode == http.StatusForbidden,
		resp.StatusCode == http.StatusTooManyRequests:
		wait, limited := c.compareRateLimit(resp.Header)
		if limited {
			return Freshness{}, &RateLimitError{RetryAfter: wait}
		}
		if resp.StatusCode == http.StatusForbidden {
			return Freshness{}, ErrForbidden
		}
		return Freshness{}, fmt.Errorf("%w: status %d", ErrUpstream, resp.StatusCode)
	case resp.StatusCode == http.StatusUnauthorized,
		resp.StatusCode == http.StatusNotFound:
		return Freshness{}, ErrForbidden
	default:
		return Freshness{}, fmt.Errorf("%w: status %d", ErrUpstream, resp.StatusCode)
	}

	var parsed checkCompareResponse
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&parsed); err != nil {
		return Freshness{}, fmt.Errorf("%w: decode compare", ErrUpstream)
	}
	return Freshness{
		UpstreamSHA:  parsed.BaseCommit.SHA,
		MergeBaseSHA: parsed.MergeBaseCommit.SHA,
		BehindBy:     parsed.BehindBy,
		AheadBy:      parsed.AheadBy,
		ETag:         resp.Header.Get("ETag"),
	}, nil
}

// compareRateLimit reads the rate-limit headers of a 403/429 answer. It
// reports false when neither retry-after nor an exhausted remaining count is
// present. The window is retry-after seconds, else the reset epoch minus the
// current time floored at one minute.
func (c *Client) compareRateLimit(header http.Header) (time.Duration, bool) {
	if raw := header.Get("Retry-After"); raw != "" {
		if seconds, err := strconv.Atoi(raw); err == nil && seconds > 0 {
			return time.Duration(seconds) * time.Second, true
		}
	}
	if header.Get("X-RateLimit-Remaining") != "0" {
		return 0, false
	}
	if raw := header.Get("X-RateLimit-Reset"); raw != "" {
		if reset, err := strconv.ParseInt(raw, 10, 64); err == nil {
			wait := time.Unix(reset, 0).Sub(c.now())
			if wait < rateLimitFloor {
				wait = rateLimitFloor
			}
			return wait, true
		}
	}
	return rateLimitFloor, true
}
