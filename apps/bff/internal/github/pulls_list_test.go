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
	listPullsPath    = "/repos/octocat/draft/pulls"
	listPullsFixture = `[{"number":7,"title":"Review pass","html_url":"https://github.example/octocat/draft/pull/7",` +
		`"user":{"login":"budi"},"head":{"ref":"od-budi/intro","label":"budi:od-budi/intro","sha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}]`
)

// TestListOpenPullsDecodesPulls checks ListOpenPulls requests open pulls and
// decodes number, title, author login, head ref and head sha.
func TestListOpenPullsDecodesPulls(t *testing.T) {
	fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", testContentType)
		_, _ = w.Write([]byte(listPullsFixture))
	}}
	server := httptest.NewServer(fake.handler())
	t.Cleanup(server.Close)

	pulls, err := testClient(server.URL, time.Now()).ListOpenPulls(
		context.Background(), testToken, testOwner, testRepo)
	if err != nil {
		t.Fatalf("ListOpenPulls: %v", err)
	}
	if len(pulls) != 1 {
		t.Fatalf("pulls = %d, want 1", len(pulls))
	}
	pull := pulls[0]
	if pull.Number != 7 {
		t.Errorf("Number = %d, want 7", pull.Number)
	}
	if pull.Title != "Review pass" {
		t.Errorf("Title = %q", pull.Title)
	}
	if pull.Author != "budi" {
		t.Errorf("Author = %q, want budi", pull.Author)
	}
	if pull.HeadRef != "od-budi/intro" {
		t.Errorf("HeadRef = %q", pull.HeadRef)
	}
	if pull.HeadSHA != "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" {
		t.Errorf("HeadSHA = %q", pull.HeadSHA)
	}
	if pull.HeadLabel != "budi:od-budi/intro" {
		t.Errorf("HeadLabel = %q", pull.HeadLabel)
	}
	if pull.URL != "https://github.example/octocat/draft/pull/7" {
		t.Errorf("URL = %q", pull.URL)
	}

	calls := fake.snapshot()
	if len(calls) != 1 {
		t.Fatalf("calls = %d, want 1", len(calls))
	}
	if calls[0].method != http.MethodGet {
		t.Errorf("method = %q, want GET", calls[0].method)
	}
	if calls[0].path != listPullsPath {
		t.Errorf(pathFormat, calls[0].path)
	}
	if calls[0].auth != testBearer {
		t.Errorf("Authorization = %q", calls[0].auth)
	}
	if calls[0].query != "per_page=100&state=open" {
		t.Errorf("query = %q", calls[0].query)
	}
}

// TestPullCommitsReturnsSHAsInOrder checks PullCommits reads the commits
// endpoint and keeps the commit order of the response.
func TestPullCommitsReturnsSHAsInOrder(t *testing.T) {
	fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", testContentType)
		_, _ = w.Write([]byte(`[{"sha":"c3c3c3"},{"sha":"b2b2b2"},{"sha":"a1a1a1"}]`))
	}}
	server := httptest.NewServer(fake.handler())
	t.Cleanup(server.Close)

	shas, err := testClient(server.URL, time.Now()).PullCommits(
		context.Background(), testToken, testOwner, testRepo, 7)
	if err != nil {
		t.Fatalf("PullCommits: %v", err)
	}
	want := []string{"c3c3c3", "b2b2b2", "a1a1a1"}
	if len(shas) != len(want) {
		t.Fatalf("shas = %v, want %v", shas, want)
	}
	for i := range want {
		if shas[i] != want[i] {
			t.Fatalf("shas = %v, want %v", shas, want)
		}
	}

	calls := fake.snapshot()
	if len(calls) != 1 {
		t.Fatalf("calls = %d, want 1", len(calls))
	}
	if calls[0].path != listPullsPath+"/7/commits" {
		t.Errorf(pathFormat, calls[0].path)
	}
	if calls[0].query != "per_page=100" {
		t.Errorf("query = %q", calls[0].query)
	}
	if calls[0].auth != testBearer {
		t.Errorf("Authorization = %q", calls[0].auth)
	}
}

// TestPullsListErrorMapping checks 401/403 map to ErrForbidden and other
// statuses to ErrUpstream for both list calls.
func TestPullsListErrorMapping(t *testing.T) {
	for _, status := range []int{http.StatusUnauthorized, http.StatusForbidden} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(status)
			}}
			server := httptest.NewServer(fake.handler())
			t.Cleanup(server.Close)

			client := testClient(server.URL, time.Now())
			if _, err := client.ListOpenPulls(context.Background(), testToken, testOwner, testRepo); !errors.Is(err, ErrForbidden) {
				t.Fatalf("ListOpenPulls err = %v, want ErrForbidden", err)
			}
			if _, err := client.PullCommits(context.Background(), testToken, testOwner, testRepo, 7); !errors.Is(err, ErrForbidden) {
				t.Fatalf("PullCommits err = %v, want ErrForbidden", err)
			}
		})
	}

	fake := &fakeActions{router: func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}}
	server := httptest.NewServer(fake.handler())
	t.Cleanup(server.Close)

	client := testClient(server.URL, time.Now())
	if _, err := client.ListOpenPulls(context.Background(), testToken, testOwner, testRepo); !errors.Is(err, ErrUpstream) {
		t.Fatalf("ListOpenPulls err = %v, want ErrUpstream", err)
	}
	if _, err := client.PullCommits(context.Background(), testToken, testOwner, testRepo, 7); !errors.Is(err, ErrUpstream) {
		t.Fatalf("PullCommits err = %v, want ErrUpstream", err)
	}
}
