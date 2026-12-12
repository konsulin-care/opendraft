package github

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

const comparePath = "/repos/octocat/draft/compare/main...budi:od-budi/intro"

const compareUpstreamSHA = "1111111111111111111111111111111111111111"

const compareMergeBaseSHA = "2222222222222222222222222222222222222222"

const compareFixture = `{"ahead_by":2,"behind_by":3,` +
	`"base_commit":{"sha":"` + compareUpstreamSHA + `"},` +
	`"merge_base_commit":{"sha":"` + compareMergeBaseSHA + `"}}`

// compareFixedNow is the clock the rate-limit tests derive retry windows from.
var compareFixedNow = time.Unix(1000, 0)

// TestCompareFreshnessDecodesCompare checks CompareFreshness calls the compare
// endpoint, sends the pagination query, and returns the sha, counts and ETag.
func TestCompareFreshnessDecodesCompare(t *testing.T) {
	fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", testContentType)
		w.Header().Set("ETag", `W/"etag-1"`)
		_, _ = w.Write([]byte(compareFixture))
	}}
	server := httptest.NewServer(fake.handler())
	t.Cleanup(server.Close)

	fresh, err := testClient(server.URL, compareFixedNow).CompareFreshness(
		context.Background(), testToken, testOwner, testRepo, "main", "budi:od-budi/intro", "")
	if err != nil {
		t.Fatalf("CompareFreshness: %v", err)
	}
	if fresh.UpstreamSHA != compareUpstreamSHA {
		t.Errorf("UpstreamSHA = %q", fresh.UpstreamSHA)
	}
	if fresh.MergeBaseSHA != compareMergeBaseSHA {
		t.Errorf("MergeBaseSHA = %q", fresh.MergeBaseSHA)
	}
	if fresh.BehindBy != 3 {
		t.Errorf("BehindBy = %d, want 3", fresh.BehindBy)
	}
	if fresh.AheadBy != 2 {
		t.Errorf("AheadBy = %d, want 2", fresh.AheadBy)
	}
	if fresh.ETag != `W/"etag-1"` {
		t.Errorf("ETag = %q", fresh.ETag)
	}
	if fresh.NotModified {
		t.Error("NotModified = true, want false")
	}

	calls := fake.snapshot()
	if len(calls) != 1 {
		t.Fatalf("calls = %d, want 1", len(calls))
	}
	if calls[0].method != http.MethodGet {
		t.Errorf("method = %q, want GET", calls[0].method)
	}
	if calls[0].path != comparePath {
		t.Errorf(pathFormat, calls[0].path)
	}
	if calls[0].query != "per_page=1" {
		t.Errorf("query = %q, want per_page=1", calls[0].query)
	}
	if calls[0].auth != testBearer {
		t.Errorf("Authorization = %q", calls[0].auth)
	}
}

// TestCompareFreshnessSendsIfNoneMatch checks a given etag becomes an
// If-None-Match header and a 304 answer reports NotModified with the ETag.
func TestCompareFreshnessSendsIfNoneMatch(t *testing.T) {
	var gotIfNoneMatch string
	fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
		gotIfNoneMatch = r.Header.Get("If-None-Match")
		w.Header().Set("ETag", `W/"etag-2"`)
		w.WriteHeader(http.StatusNotModified)
	}}
	server := httptest.NewServer(fake.handler())
	t.Cleanup(server.Close)

	fresh, err := testClient(server.URL, compareFixedNow).CompareFreshness(
		context.Background(), testToken, testOwner, testRepo, "main", "budi:od-budi/intro", `W/"etag-2"`)
	if err != nil {
		t.Fatalf("CompareFreshness: %v", err)
	}
	if gotIfNoneMatch != `W/"etag-2"` {
		t.Errorf("If-None-Match = %q", gotIfNoneMatch)
	}
	if !fresh.NotModified {
		t.Error("NotModified = false, want true")
	}
	if fresh.ETag != `W/"etag-2"` {
		t.Errorf("ETag = %q", fresh.ETag)
	}
}

// TestCompareFreshnessRateLimit checks 403/429 answers carrying retry-after or
// an exhausted x-ratelimit-remaining map to a RateLimitError.
func TestCompareFreshnessRateLimit(t *testing.T) {
	tests := []struct {
		headers map[string]string
		name    string
		status  int
		want    time.Duration
	}{
		{
			name:    "forbidden retry-after",
			status:  http.StatusForbidden,
			headers: map[string]string{"Retry-After": "120"},
			want:    120 * time.Second,
		},
		{
			name:    "too many requests remaining zero",
			status:  http.StatusTooManyRequests,
			headers: map[string]string{"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "1120"},
			want:    120 * time.Second,
		},
		{
			name:    "reset floor",
			status:  http.StatusForbidden,
			headers: map[string]string{"X-RateLimit-Remaining": "0", "X-RateLimit-Reset": "1010"},
			want:    60 * time.Second,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
				for key, value := range tt.headers {
					w.Header().Set(key, value)
				}
				w.WriteHeader(tt.status)
			}}
			server := httptest.NewServer(fake.handler())
			t.Cleanup(server.Close)

			_, err := testClient(server.URL, compareFixedNow).CompareFreshness(
				context.Background(), testToken, testOwner, testRepo, "main", "budi:od-budi/intro", "")
			if !errors.Is(err, ErrRateLimited) {
				t.Fatalf("err = %v, want ErrRateLimited", err)
			}
			var rate *RateLimitError
			if !errors.As(err, &rate) {
				t.Fatalf("err = %v, want *RateLimitError", err)
			}
			if rate.RetryAfter != tt.want {
				t.Errorf("RetryAfter = %v, want %v", rate.RetryAfter, tt.want)
			}
		})
	}
}

// TestCompareFreshnessErrorMapping checks non-rate-limited statuses map like
// the other action endpoints.
func TestCompareFreshnessErrorMapping(t *testing.T) {
	tests := []struct {
		want   error
		status int
	}{
		{want: ErrForbidden, status: http.StatusUnauthorized},
		{want: ErrForbidden, status: http.StatusForbidden},
		{want: ErrForbidden, status: http.StatusNotFound},
		{want: ErrUpstream, status: http.StatusInternalServerError},
	}
	for _, tt := range tests {
		t.Run(http.StatusText(tt.status), func(t *testing.T) {
			fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tt.status)
			}}
			server := httptest.NewServer(fake.handler())
			t.Cleanup(server.Close)

			_, err := testClient(server.URL, compareFixedNow).CompareFreshness(
				context.Background(), testToken, testOwner, testRepo, "main", "budi:od-budi/intro", "")
			if !errors.Is(err, tt.want) {
				t.Fatalf("err = %v, want %v", err, tt.want)
			}
		})
	}
}
