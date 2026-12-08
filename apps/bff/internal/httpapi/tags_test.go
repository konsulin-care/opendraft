package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

const testTagsAPIPath = testRepoAPIPath + "/tags"

const testTagName = "v1.2.3"

const testTagCommitSHA = "0123456789abcdef0123456789abcdef01234567"

const testTagObjectSHA = "fedcba9876543210fedcba9876543210fedcba98"

const testTagMessage = "Round 3 approved"

const testGitTagsPath = testRepoPath + "/git/tags"

const testGitRefsPath = testRepoPath + "/git/refs"

// newTagFake answers the git tag object and ref endpoints, using refStatus for
// the ref creation so tests can simulate an existing tag.
func newTagFake(t *testing.T, refStatus int) *fakeRepoActions {
	t.Helper()
	return &fakeRepoActions{router: func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testGitTagsPath:
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte(`{"` + shaField + `":"` + testTagObjectSHA + `"}`))
		case testGitRefsPath:
			w.WriteHeader(refStatus)
			_, _ = w.Write([]byte(`{"ref":"refs/tags/` + testTagName + `"}`))
		default:
			t.Errorf("unexpected path %q", r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}}
}

// TestTagsEndpointRejectsInvalidInput checks malformed tags and shas answer
// 400 without calling GitHub.
func TestTagsEndpointRejectsInvalidInput(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	cases := []struct {
		name  string
		body  map[string]any
		field string
	}{
		{"tag without patch", map[string]any{tagField: "v1.2", shaField: testTagCommitSHA}, tagField},
		{"tag without v", map[string]any{tagField: "1.2.3", shaField: testTagCommitSHA}, tagField},
		{"pre-release tag", map[string]any{tagField: "v1.2.3-rc.1", shaField: testTagCommitSHA}, tagField},
		{"short sha", map[string]any{tagField: testTagName, shaField: testTagCommitSHA[:7]}, shaField},
		{"uppercase sha", map[string]any{tagField: testTagName, shaField: "0123456789ABCDEF0123456789ABCDEF01234567"}, shaField},
		{"empty body", map[string]any{}, tagField},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			assertRejectedRepoActionBody(t, now, http.MethodPost, testTagsAPIPath, tc.body, tc.field)
		})
	}
}

// TestTagsEndpointCreatesTag checks a valid request creates the tag object and
// the refs/tags ref and answers 201 with the tag and commit sha.
func TestTagsEndpointCreatesTag(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	fake := newTagFake(t, http.StatusCreated)
	handler, sealer := newRepoActionsServer(t, fake, now)

	rec := serveRepoAction(t, handler, sealer, now, http.MethodPost, testTagsAPIPath,
		map[string]any{tagField: testTagName, shaField: testTagCommitSHA, "message": testTagMessage})

	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, want 201: %s", rec.Code, rec.Body.String())
	}
	body := decodeJSON(t, rec)
	if body[tagField] != testTagName || body[shaField] != testTagCommitSHA {
		t.Errorf("body = %v, want tag %q sha %q", body, testTagName, testTagCommitSHA)
	}
	if fake.count() != 2 {
		t.Fatalf("GitHub received %d requests, want 2", fake.count())
	}
	if fake.paths[0] != testGitTagsPath || fake.paths[1] != testGitRefsPath {
		t.Errorf("paths = %v", fake.paths)
	}
	if fake.bodies[0]["object"] != testTagCommitSHA {
		t.Errorf("tag object body = %v", fake.bodies[0])
	}
	if fake.bodies[1]["ref"] != "refs/tags/"+testTagName || fake.bodies[1][shaField] != testTagObjectSHA {
		t.Errorf("tag ref body = %v", fake.bodies[1])
	}
}

// TestTagsEndpointAnswersConflictWhenTagExists checks an existing tag maps to
// 409 tag_exists.
func TestTagsEndpointAnswersConflictWhenTagExists(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	fake := newTagFake(t, http.StatusUnprocessableEntity)
	handler, sealer := newRepoActionsServer(t, fake, now)

	rec := serveRepoAction(t, handler, sealer, now, http.MethodPost, testTagsAPIPath,
		map[string]any{tagField: testTagName, shaField: testTagCommitSHA, "message": testTagMessage})

	if rec.Code != http.StatusConflict {
		t.Fatalf("status = %d, want 409: %s", rec.Code, rec.Body.String())
	}
	if body := decodeJSON(t, rec); body[errorKey] != tagExistsCode {
		t.Errorf("error = %q, want %q", body[errorKey], tagExistsCode)
	}
}

// TestTagsEndpointRequiresSession checks the endpoint answers 401 without a
// session and makes no GitHub call.
func TestTagsEndpointRequiresSession(t *testing.T) {
	now := time.Unix(authTestNowUnix, 0).UTC()
	fake := newTagFake(t, http.StatusCreated)
	handler, _ := newRepoActionsServer(t, fake, now)

	req := httptest.NewRequest(http.MethodPost, testTagsAPIPath, nil)
	req.Header.Set("Origin", reposTestOrigin)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401: %s", rec.Code, rec.Body.String())
	}
	if fake.count() != 0 {
		t.Errorf("GitHub received %d requests, want 0", fake.count())
	}
}
