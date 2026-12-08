package github

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

const (
	roundPullNumber    = 9
	roundBody          = "Brief for round 1"
	roundReviewersPath = pullsPath + "/9/requested_reviewers"
	roundPullPath      = pullsPath + "/9"
)

// TestRequestReviewersPostsLogins checks RequestReviewers posts the logins to
// the requested_reviewers endpoint.
func TestRequestReviewersPostsLogins(t *testing.T) {
	fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusCreated)
	}}
	server := httptest.NewServer(fake.handler())
	t.Cleanup(server.Close)

	logins := []string{"octocat", "reviewer"}
	err := testClient(server.URL, time.Now()).RequestReviewers(
		context.Background(), testToken, testOwner, testRepo, roundPullNumber, logins)
	if err != nil {
		t.Fatalf("RequestReviewers: %v", err)
	}
	calls := fake.snapshot()
	if len(calls) != 1 {
		t.Fatalf("calls = %d, want 1", len(calls))
	}
	call := calls[0]
	if call.method != http.MethodPost {
		t.Errorf("method = %q, want POST", call.method)
	}
	if call.path != roundReviewersPath {
		t.Errorf(pathFormat, call.path)
	}
	if call.auth != testBearer {
		t.Errorf("Authorization = %q", call.auth)
	}
	got, ok := call.body["reviewers"].([]any)
	if !ok {
		t.Fatalf("reviewers = %v, want list", call.body["reviewers"])
	}
	if len(got) != len(logins) {
		t.Fatalf("reviewers = %v, want %v", got, logins)
	}
	for i, login := range logins {
		if got[i] != login {
			t.Errorf("reviewers[%d] = %v, want %q", i, got[i], login)
		}
	}
}

// TestRequestReviewersEmptySkipsCall checks an empty login list makes no call.
func TestRequestReviewersEmptySkipsCall(t *testing.T) {
	fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
		t.Error("RequestReviewers called the API for an empty login list")
	}}
	server := httptest.NewServer(fake.handler())
	t.Cleanup(server.Close)

	err := testClient(server.URL, time.Now()).RequestReviewers(
		context.Background(), testToken, testOwner, testRepo, roundPullNumber, nil)
	if err != nil {
		t.Fatalf("RequestReviewers: %v", err)
	}
	if calls := fake.snapshot(); len(calls) != 0 {
		t.Fatalf("calls = %d, want 0", len(calls))
	}
}

// TestUpdatePullBodyPatchesBody checks UpdatePullBody patches the pull request
// body.
func TestUpdatePullBodyPatchesBody(t *testing.T) {
	fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}}
	server := httptest.NewServer(fake.handler())
	t.Cleanup(server.Close)

	err := testClient(server.URL, time.Now()).UpdatePullBody(
		context.Background(), testToken, testOwner, testRepo, roundPullNumber, roundBody)
	if err != nil {
		t.Fatalf("UpdatePullBody: %v", err)
	}
	calls := fake.snapshot()
	if len(calls) != 1 {
		t.Fatalf("calls = %d, want 1", len(calls))
	}
	call := calls[0]
	if call.method != http.MethodPatch {
		t.Errorf("method = %q, want PATCH", call.method)
	}
	if call.path != roundPullPath {
		t.Errorf(pathFormat, call.path)
	}
	if call.auth != testBearer {
		t.Errorf("Authorization = %q", call.auth)
	}
	if got := call.body["body"]; got != roundBody {
		t.Errorf("body = %v, want %q", got, roundBody)
	}
}
