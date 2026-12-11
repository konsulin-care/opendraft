package github

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

const (
	mergePullNumber = 7
	mergePullPath   = pullsPath + "/7/merge"
	mergePullHead   = "abc123def456"
	mergeCommitSHA  = "0123456789abcdef0123456789abcdef01234567"
)

// TestMergePullSendsMergeCommit checks MergePull issues an authenticated PUT
// with merge_method "merge" and the guarded head sha, returning the merge
// commit sha from the response.
func TestMergePullSendsMergeCommit(t *testing.T) {
	fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"sha":"` + mergeCommitSHA + `"}`))
	}}
	server := httptest.NewServer(fake.handler())
	t.Cleanup(server.Close)

	sha, err := testClient(server.URL, time.Now()).MergePull(
		context.Background(), testToken, testOwner, testRepo, mergePullNumber, mergePullHead)
	if err != nil {
		t.Fatalf("MergePull: %v", err)
	}
	if sha != mergeCommitSHA {
		t.Errorf("sha = %q, want %q", sha, mergeCommitSHA)
	}
	calls := fake.snapshot()
	if len(calls) != 1 {
		t.Fatalf("calls = %d, want 1", len(calls))
	}
	call := calls[0]
	if call.method != http.MethodPut {
		t.Errorf("method = %q, want PUT", call.method)
	}
	if call.path != mergePullPath {
		t.Errorf(pathFormat, call.path)
	}
	if call.auth != testBearer {
		t.Errorf("Authorization = %q", call.auth)
	}
	if got := call.body["merge_method"]; got != "merge" {
		t.Errorf("merge_method = %v, want merge", got)
	}
	if got := call.body["sha"]; got != mergePullHead {
		t.Errorf("sha = %v, want %q", got, mergePullHead)
	}
}

// TestMergePullNotMergeable checks 405 maps to ErrNotMergeable and 409 to
// ErrHeadMoved.
func TestMergePullNotMergeable(t *testing.T) {
	tests := []struct {
		want   error
		name   string
		status int
	}{
		{name: "not mergeable", status: http.StatusMethodNotAllowed, want: ErrNotMergeable},
		{name: "head moved", status: http.StatusConflict, want: ErrHeadMoved},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tt.status)
			}}
			server := httptest.NewServer(fake.handler())
			t.Cleanup(server.Close)

			_, err := testClient(server.URL, time.Now()).MergePull(
				context.Background(), testToken, testOwner, testRepo, mergePullNumber, mergePullHead)
			if !errors.Is(err, tt.want) {
				t.Fatalf("err = %v, want %v", err, tt.want)
			}
		})
	}
}

// TestMergePullForbidden checks 401 and 403 map to ErrForbidden and any other
// status to ErrUpstream.
func TestMergePullForbidden(t *testing.T) {
	for _, status := range []int{http.StatusUnauthorized, http.StatusForbidden} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(status)
			}}
			server := httptest.NewServer(fake.handler())
			t.Cleanup(server.Close)

			_, err := testClient(server.URL, time.Now()).MergePull(
				context.Background(), testToken, testOwner, testRepo, mergePullNumber, mergePullHead)
			if !errors.Is(err, ErrForbidden) {
				t.Fatalf("err = %v, want ErrForbidden", err)
			}
		})
	}

	fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}}
	server := httptest.NewServer(fake.handler())
	t.Cleanup(server.Close)

	_, err := testClient(server.URL, time.Now()).MergePull(
		context.Background(), testToken, testOwner, testRepo, mergePullNumber, mergePullHead)
	if !errors.Is(err, ErrUpstream) {
		t.Fatalf("err = %v, want ErrUpstream", err)
	}
}
