package httpapi

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/konsulin-care/opendraft/apps/bff/internal/session"
)

const (
	testCompareAPIPath  = testRepoAPIPath + "/compare"
	testCompareETag     = `"etag-1"`
	testCompareUpstream = "upstreamsha"
	testCompareMerge    = "mergesha"
)

// serveCompare issues an authenticated compare request with an optional
// If-None-Match header.
func serveCompare(t *testing.T, handler http.Handler, sealer *session.Sealer, now time.Time, path, ifNoneMatch string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, path, bytes.NewReader(nil))
	req.Header.Set("Origin", reposTestOrigin)
	if ifNoneMatch != "" {
		req.Header.Set("If-None-Match", ifNoneMatch)
	}
	req.AddCookie(sessionCookie(t, sealer, liveSession(now), now))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

// TestCompareEndpointReturnsFreshness checks the compare endpoint forwards the
// base and head query to the GitHub compare API and answers the freshness
// fields with an ETag and a no-cache directive.
func TestCompareEndpointReturnsFreshness(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	fake := &fakeRepoActions{router: func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != testComparePathPrefix+"main...ada:od-ada/x" {
			t.Errorf("path = %q", r.URL.Path)
		}
		if got := r.URL.Query().Get("per_page"); got != "1" {
			t.Errorf("per_page = %q, want 1", got)
		}
		w.Header().Set("ETag", testCompareETag)
		_, _ = w.Write([]byte(`{"base_commit":{"sha":"` + testCompareUpstream +
			`"},"merge_base_commit":{"sha":"` + testCompareMerge +
			`"},"behind_by":3,"ahead_by":1}`))
	}}
	handler, sealer := newRepoActionsServer(t, fake, now)

	rec := serveCompare(t, handler, sealer, now,
		testCompareAPIPath+"?base=main&head=ada:od-ada/x", "")

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	body := decodeAnyJSON(t, rec)
	want := map[string]any{
		"upstreamSha":  testCompareUpstream,
		"mergeBaseSha": testCompareMerge,
		"behindBy":     float64(3),
		"aheadBy":      float64(1),
	}
	for key, value := range want {
		if body[key] != value {
			t.Errorf("body[%q] = %v, want %v", key, body[key], value)
		}
	}
	if got := rec.Header().Get("ETag"); got != testCompareETag {
		t.Errorf("ETag = %q, want %q", got, testCompareETag)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
		t.Errorf("Cache-Control = %q, want no-cache", got)
	}
}

// TestCompareEndpointRejectsInvalidParams checks a missing or invalid base or
// head query answers 400 before any GitHub request.
func TestCompareEndpointRejectsInvalidParams(t *testing.T) {
	tests := []struct {
		name      string
		query     string
		wantField string
	}{
		{name: "missing base", query: "?head=ada:x", wantField: baseField},
		{name: "missing head", query: "?base=main", wantField: headField},
		{name: "invalid base", query: "?base=ma%20in&head=ada:x", wantField: baseField},
		{name: "invalid head", query: "?base=main&head=ada%20:x", wantField: headField},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			now := time.Unix(authTestNowUnix, 0).UTC()
			fake := &fakeRepoActions{router: func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusOK)
			}}
			handler, sealer := newRepoActionsServer(t, fake, now)

			rec := serveCompare(t, handler, sealer, now, testCompareAPIPath+tt.query, "")

			assertRejectedResponse(t, rec, fake, tt.wantField)
		})
	}
}

// TestCompareEndpointNotModified checks a forwarded If-None-Match that GitHub
// answers with 304 becomes a 304 with the ETag and an empty body.
func TestCompareEndpointNotModified(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	fake := &fakeRepoActions{router: func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("If-None-Match"); got != testCompareETag {
			t.Errorf("If-None-Match = %q, want %q", got, testCompareETag)
		}
		w.Header().Set("ETag", testCompareETag)
		w.WriteHeader(http.StatusNotModified)
	}}
	handler, sealer := newRepoActionsServer(t, fake, now)

	rec := serveCompare(t, handler, sealer, now,
		testCompareAPIPath+"?base=main&head=ada:od-ada/x", testCompareETag)

	if rec.Code != http.StatusNotModified {
		t.Fatalf("status = %d, want 304: %s", rec.Code, rec.Body.String())
	}
	if rec.Body.Len() != 0 {
		t.Errorf("body = %q, want empty", rec.Body.String())
	}
	if got := rec.Header().Get("ETag"); got != testCompareETag {
		t.Errorf("ETag = %q, want %q", got, testCompareETag)
	}
}

// TestCompareEndpointRateLimited checks a rate-limited GitHub answer becomes a
// 429 carrying the Retry-After seconds and the rate_limited error code.
func TestCompareEndpointRateLimited(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	fake := &fakeRepoActions{router: func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Retry-After", "120")
		w.WriteHeader(http.StatusTooManyRequests)
	}}
	handler, sealer := newRepoActionsServer(t, fake, now)

	rec := serveCompare(t, handler, sealer, now,
		testCompareAPIPath+"?base=main&head=ada:od-ada/x", "")

	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429: %s", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Retry-After"); got != "120" {
		t.Errorf("Retry-After = %q, want 120", got)
	}
	if body := decodeJSON(t, rec); body[errorKey] != rateLimitedCode {
		t.Errorf("error = %q, want %q", body[errorKey], rateLimitedCode)
	}
}
