package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

const (
	testMergePullPath    = testRepoPath + "/pulls/7/merge"
	testMergePullAPIPath = testRepoAPIPath + "/pulls/7/merge"
	testMergeHeadSHA     = "0123456789abcdef0123456789abcdef01234567"
	testMergeCommitSHA   = "fedcba9876543210fedcba9876543210fedcba98"
)

// TestMergePullEndpoint checks a valid head sha is merged and answered with the
// merge commit sha.
func TestMergePullEndpoint(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	fake := &fakeRepoActions{router: func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != testMergePullPath {
			t.Errorf("path = %q", r.URL.Path)
		}
		if r.Method != http.MethodPut {
			t.Errorf("method = %q, want PUT", r.Method)
		}
		_, _ = w.Write([]byte(`{"sha":"` + testMergeCommitSHA + `","merged":true}`))
	}}
	handler, sealer := newRepoActionsServer(t, fake, now)

	rec := serveRepoAction(t, handler, sealer, now, http.MethodPost, testMergePullAPIPath,
		map[string]any{shaField: testMergeHeadSHA})

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200: %s", rec.Code, rec.Body.String())
	}
	body := decodeAnyJSON(t, rec)
	if body["merged"] != true {
		t.Errorf("merged = %v, want true", body["merged"])
	}
	if body["sha"] != testMergeCommitSHA {
		t.Errorf("sha = %v, want %s", body["sha"], testMergeCommitSHA)
	}
	if len(fake.bodies) != 1 {
		t.Fatalf("GitHub received %d requests, want 1", len(fake.bodies))
	}
	if fake.bodies[0]["merge_method"] != "merge" {
		t.Errorf("merge_method = %v, want merge", fake.bodies[0]["merge_method"])
	}
	if fake.bodies[0]["sha"] != testMergeHeadSHA {
		t.Errorf("sha = %v, want %s", fake.bodies[0]["sha"], testMergeHeadSHA)
	}
}

// TestMergePullEndpointConflictAnswers checks GitHub 405 and 409 answers map to
// the stable not_mergeable and head_moved codes.
func TestMergePullEndpointConflictAnswers(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	tests := []struct {
		name       string
		wantCode   string
		status     int
		wantStatus int
	}{
		{name: "not mergeable", status: http.StatusMethodNotAllowed, wantStatus: http.StatusConflict, wantCode: notMergeableCode},
		{name: "head moved", status: http.StatusConflict, wantStatus: http.StatusConflict, wantCode: headMovedCode},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			fake := &fakeRepoActions{router: func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(tt.status)
			}}
			handler, sealer := newRepoActionsServer(t, fake, now)

			rec := serveRepoAction(t, handler, sealer, now, http.MethodPost, testMergePullAPIPath,
				map[string]any{shaField: testMergeHeadSHA})

			if rec.Code != tt.wantStatus {
				t.Fatalf("status = %d, want %d", rec.Code, tt.wantStatus)
			}
			body := decodeJSON(t, rec)
			if body[errorKey] != tt.wantCode {
				t.Errorf("error = %q, want %q", body[errorKey], tt.wantCode)
			}
		})
	}
}

// TestMergePullEndpointRejectsInvalidSHA checks a missing or non-hex sha is
// rejected before any GitHub call.
func TestMergePullEndpointRejectsInvalidSHA(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	tests := []struct {
		body map[string]any
		name string
	}{
		{name: "missing sha", body: nil},
		{name: "empty sha", body: map[string]any{shaField: ""}},
		{name: "short sha", body: map[string]any{shaField: "abc123"}},
		{name: "non-hex sha", body: map[string]any{shaField: "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assertRejectedRepoActionBody(t, now, http.MethodPost, testMergePullAPIPath, tt.body, shaField)
		})
	}
}

// TestMergePullEndpointRejectsInvalidNumber checks a non-numeric pull request
// number is rejected before any GitHub call.
func TestMergePullEndpointRejectsInvalidNumber(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	for _, number := range []string{"abc", "0", "-1"} {
		t.Run(number, func(t *testing.T) {
			assertRejectedRepoAction(t, now, http.MethodPost,
				testRepoAPIPath+"/pulls/"+number+"/merge", numberParam)
		})
	}
}

// TestMergePullEndpointRequiresSession checks the endpoint answers 401 without
// a session and never calls GitHub.
func TestMergePullEndpointRequiresSession(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	fake := &fakeRepoActions{router: func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}}
	handler, _ := newRepoActionsServer(t, fake, now)

	req := httptest.NewRequest(http.MethodPost, testMergePullAPIPath, nil)
	req.Header.Set("Origin", reposTestOrigin)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", rec.Code)
	}
	if fake.count() != 0 {
		t.Errorf("GitHub received %d requests, want 0", fake.count())
	}
}
