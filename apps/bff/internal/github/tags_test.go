package github

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

const tagPath = settingsPath + "/git/tags"

const tagRefsPath = settingsPath + "/git/refs"

const testTag = "v1.2.3"

const testTagSHA = "0123456789abcdef0123456789abcdef01234567"

const testTagObj = "fedcba9876543210fedcba9876543210fedcba98"

const testTagMsg = "Round 3 approved"

// tagRouter answers the tag object and ref endpoints, using refStatus for the
// ref creation response so tests can simulate an existing tag.
func tagRouter(t *testing.T, refStatus int) func(http.ResponseWriter, *http.Request) {
	return func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case tagPath:
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte(`{"sha":"` + testTagObj + `"}`))
		case tagRefsPath:
			w.WriteHeader(refStatus)
			_, _ = w.Write([]byte(`{"ref":"refs/tags/` + testTag + `"}`))
		default:
			t.Errorf(unexpectedPath, r.URL.Path)
			w.WriteHeader(http.StatusNotFound)
		}
	}
}

// assertTagObjectCall checks the git tag object request body.
func assertTagObjectCall(t *testing.T, call actionCall) {
	t.Helper()
	if call.method != http.MethodPost || call.path != tagPath {
		t.Errorf("tag call = %s %s", call.method, call.path)
	}
	if call.auth != testBearer {
		t.Errorf("Authorization = %q", call.auth)
	}
	if call.body["tag"] != testTag || call.body["message"] != testTagMsg ||
		call.body["object"] != testTagSHA || call.body["type"] != "commit" {
		t.Errorf("tag body = %+v", call.body)
	}
}

// assertTagRefCall checks the refs/tags ref request body.
func assertTagRefCall(t *testing.T, call actionCall) {
	t.Helper()
	if call.method != http.MethodPost || call.path != tagRefsPath {
		t.Errorf("ref call = %s %s", call.method, call.path)
	}
	if call.body["ref"] != "refs/tags/"+testTag || call.body["sha"] != testTagObj {
		t.Errorf("ref body = %+v", call.body)
	}
}

// TestCreateAnnotatedTagCreatesObjectThenRef checks CreateAnnotatedTag first
// posts the tag object and then creates the refs/tags ref pointing at the
// returned tag object sha.
func TestCreateAnnotatedTagCreatesObjectThenRef(t *testing.T) {
	fake := &fakeActions{router: tagRouter(t, http.StatusCreated)}
	server := httptest.NewServer(fake.handler())
	t.Cleanup(server.Close)

	err := testClient(server.URL, time.Now()).CreateAnnotatedTag(
		context.Background(), testToken, testOwner, testRepo, testTag, testTagSHA, testTagMsg)
	if err != nil {
		t.Fatalf("CreateAnnotatedTag: %v", err)
	}
	calls := fake.snapshot()
	if len(calls) != 2 {
		t.Fatalf("calls = %d, want 2", len(calls))
	}
	assertTagObjectCall(t, calls[0])
	assertTagRefCall(t, calls[1])
}

// TestCreateAnnotatedTagExists checks a 422 on the ref creation returns
// ErrTagExists.
func TestCreateAnnotatedTagExists(t *testing.T) {
	fake := &fakeActions{router: tagRouter(t, http.StatusUnprocessableEntity)}
	server := httptest.NewServer(fake.handler())
	t.Cleanup(server.Close)

	err := testClient(server.URL, time.Now()).CreateAnnotatedTag(
		context.Background(), testToken, testOwner, testRepo, testTag, testTagSHA, testTagMsg)
	if !errors.Is(err, ErrTagExists) {
		t.Fatalf("err = %v, want ErrTagExists", err)
	}
}
