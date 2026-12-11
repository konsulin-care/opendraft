package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

const testProposalsAPIPath = testRepoAPIPath + "/proposals"
const testProposalCommitsAPIPrefix = testProposalsAPIPath + "/"
const testPullsListPath = testRepoPath + "/pulls"
const testComparePathPrefix = testRepoPath + "/compare/"
const testHeadSHA = "abc123"
const testBaseSHA = "mergeabc"
const testSecondBaseSHA = "mergedef"

// TestProposalsEndpointListsOpenPulls checks the proposals endpoint returns the
// open pull requests of the repository with their review fields.
func TestProposalsEndpointListsOpenPulls(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	fake := &fakeRepoActions{router: func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testPullsListPath:
			if r.URL.Query().Get("state") != "open" {
				t.Errorf("state = %q, want open", r.URL.Query().Get("state"))
			}
			_, _ = w.Write([]byte(`[
				{"number":7,"title":"Draft paper","html_url":"https://example/pull/7","user":{"login":"ada"},"base":{"ref":"main"},"head":{"ref":"od-ada/paper","label":"ada:od-ada/paper","sha":"abc123"}},
				{"number":8,"title":"Fix intro","html_url":"https://example/pull/8","user":{"login":"budi"},"base":{"ref":"develop"},"head":{"ref":"od-budi/fix","label":"budi:od-budi/fix","sha":"def456"}}
			]`))
		case testComparePathPrefix + "main...abc123":
			_, _ = w.Write([]byte(`{"merge_base_commit":{"sha":"` + testBaseSHA + `"}}`))
		case testComparePathPrefix + "develop...def456":
			_, _ = w.Write([]byte(`{"merge_base_commit":{"sha":"` + testSecondBaseSHA + `"}}`))
		default:
			t.Errorf("path = %q", r.URL.Path)
		}
	}}
	handler, sealer := newRepoActionsServer(t, fake, now)

	rec := serveRepoAction(t, handler, sealer, now, http.MethodGet, testProposalsAPIPath, nil)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var body []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	if len(body) != 2 {
		t.Fatalf("body = %v, want 2 entries", body)
	}
	want := map[string]any{
		"number":    float64(7),
		"title":     "Draft paper",
		"author":    "ada",
		"headRef":   "od-ada/paper",
		"headLabel": "ada:od-ada/paper",
		"headSha":   testHeadSHA,
		"baseSha":   testBaseSHA,
		"url":       "https://example/pull/7",
	}
	for key, value := range want {
		if body[0][key] != value {
			t.Errorf("body[0][%q] = %v, want %v", key, body[0][key], value)
		}
	}
	if body[1]["number"] != float64(8) || body[1]["author"] != "budi" {
		t.Errorf("body[1] = %v", body[1])
	}
	if body[1]["baseSha"] != testSecondBaseSHA {
		t.Errorf("body[1][baseSha] = %v, want %v", body[1]["baseSha"], testSecondBaseSHA)
	}
}

// TestProposalsEndpointCompareErrorMapping checks a failed compare call maps to
// the same error answer as the pull listing: forbidden to 403 forbidden and
// other failures to 502 upstream_error.
func TestProposalsEndpointCompareErrorMapping(t *testing.T) {
	tests := []struct {
		name       string
		wantCode   string
		status     int
		wantStatus int
	}{
		{name: forbiddenCode, status: http.StatusForbidden, wantStatus: http.StatusForbidden, wantCode: forbiddenCode},
		{name: upstreamErrorCode, status: http.StatusInternalServerError, wantStatus: http.StatusBadGateway, wantCode: upstreamErrorCode},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			now := time.Unix(authTestNowUnix, 0).UTC()
			fake := &fakeRepoActions{router: func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path == testPullsListPath {
					_, _ = w.Write([]byte(`[{"number":7,"title":"Draft paper","html_url":"https://example/pull/7","user":{"login":"ada"},"base":{"ref":"main"},"head":{"ref":"od-ada/paper","label":"ada:od-ada/paper","sha":"abc123"}}]`))
					return
				}
				w.WriteHeader(tt.status)
			}}
			handler, sealer := newRepoActionsServer(t, fake, now)

			rec := serveRepoAction(t, handler, sealer, now, http.MethodGet, testProposalsAPIPath, nil)

			if rec.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d: %s", rec.Code, tt.wantStatus, rec.Body.String())
			}
			if body := decodeJSON(t, rec); body[errorKey] != tt.wantCode {
				t.Errorf("error = %q, want %q", body[errorKey], tt.wantCode)
			}
		})
	}
}

// TestProposalCommitsEndpointReturnsShas checks the commits endpoint returns the
// commit SHAs of the requested pull request.
func TestProposalCommitsEndpointReturnsShas(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	fake := &fakeRepoActions{router: func(w http.ResponseWriter, r *http.Request) {
		want := testRepoPath + "/pulls/7/commits"
		if r.URL.Path != want {
			t.Errorf("path = %q, want %q", r.URL.Path, want)
		}
		_, _ = w.Write([]byte(`[{"sha":"aaa111"},{"sha":"bbb222"}]`))
	}}
	handler, sealer := newRepoActionsServer(t, fake, now)

	rec := serveRepoAction(t, handler, sealer, now, http.MethodGet,
		testProposalCommitsAPIPrefix+"7/commits", nil)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	var body struct {
		SHAs []string `json:"shas"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	if len(body.SHAs) != 2 || body.SHAs[0] != "aaa111" || body.SHAs[1] != "bbb222" {
		t.Errorf("shas = %v, want [aaa111 bbb222]", body.SHAs)
	}
}

// TestProposalEndpointsRequireSession checks both proposal endpoints answer 401
// with the unauthenticated JSON code and make no GitHub request without a
// session cookie.
func TestProposalEndpointsRequireSession(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	paths := []string{
		testProposalsAPIPath,
		testProposalCommitsAPIPrefix + "7/commits",
	}
	for _, path := range paths {
		t.Run(path, func(t *testing.T) {
			fake := &fakeRepoActions{router: func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusOK)
			}}
			handler, _ := newRepoActionsServer(t, fake, now)

			req := httptest.NewRequest(http.MethodGet, path, nil)
			req.Header.Set("Origin", reposTestOrigin)
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)

			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("status = %d, want 401: %s", rec.Code, rec.Body.String())
			}
			if body := decodeJSON(t, rec); body[errorKey] != unauthenticatedCode {
				t.Errorf("error = %q, want %q", body[errorKey], unauthenticatedCode)
			}
			if fake.count() != 0 {
				t.Errorf("GitHub received %d requests, want 0", fake.count())
			}
		})
	}
}
