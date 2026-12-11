package httpapi

import (
	"net/http"
	"testing"
	"time"
)

const (
	testPullRoundAPIPath = testRepoAPIPath + "/pulls/7/round"
	testPullRoundPath    = testRepoPath + "/pulls/7"
	testPullRoundBody    = "Please review round 1"
	testReviewerLogin    = "ada-lovelace"
)

// TestPullRoundRejectsInvalidReviewer checks a reviewer that is not a GitHub
// login is rejected with 400 before any GitHub call.
func TestPullRoundRejectsInvalidReviewer(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	tests := []struct {
		name      string
		reviewers []string
	}{
		{name: "space", reviewers: []string{"bad reviewer"}},
		{name: "leading dash", reviewers: []string{"-ada"}},
		{name: "too long", reviewers: []string{"a234567890123456789012345678901234567890"}},
		{name: "one of many", reviewers: []string{testReviewerLogin, "not a login"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assertRejectedRepoActionBody(t, now, http.MethodPost, testPullRoundAPIPath, map[string]any{
				reviewersField: tt.reviewers,
				roundBodyField: testPullRoundBody,
			}, reviewersField)
		})
	}
}

// TestPullRoundUpdatesBodyAndRequestsReviewers checks a valid round updates the
// pull body, requests the reviewers and answers 204.
func TestPullRoundUpdatesBodyAndRequestsReviewers(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	fake := &fakeRepoActions{router: func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPatch && r.URL.Path == testPullRoundPath:
			_, _ = w.Write([]byte(`{}`))
		case r.Method == http.MethodPost && r.URL.Path == testPullRoundPath+"/requested_reviewers":
			_, _ = w.Write([]byte(`{}`))
		default:
			t.Errorf("unexpected call %s %s", r.Method, r.URL.Path)
		}
	}}
	handler, sealer := newRepoActionsServer(t, fake, now)

	rec := serveRepoAction(t, handler, sealer, now, http.MethodPost, testPullRoundAPIPath, map[string]any{
		reviewersField: []string{testReviewerLogin},
		roundBodyField: testPullRoundBody,
	})

	if rec.Code != http.StatusNoContent {
		t.Fatalf("status = %d, want 204: %s", rec.Code, rec.Body.String())
	}
	if len(fake.bodies) != 2 {
		t.Fatalf("GitHub received %d requests, want 2", len(fake.bodies))
	}
	if fake.bodies[0][roundBodyField] != testPullRoundBody {
		t.Errorf("body = %v, want %q", fake.bodies[0][roundBodyField], testPullRoundBody)
	}
	reviewers, ok := fake.bodies[1][reviewersField].([]any)
	if !ok || len(reviewers) != 1 || reviewers[0] != testReviewerLogin {
		t.Errorf("reviewers = %v, want [%s]", fake.bodies[1][reviewersField], testReviewerLogin)
	}
}
