package httpapi

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const (
	indexMarker     = "<!doctype html><title>opendraft</title>"
	storybookMarker = "<!doctype html><title>storybook</title>"
)

func newStaticFixture(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	files := map[string]string{
		"index.html":              indexMarker,
		"favicon.ico":             "favicon-bytes",
		"sw.js":                   "self.addEventListener('install', () => {});",
		"manifest.webmanifest":    `{"name":"opendraft"}`,
		"robots.txt":              "User-agent: *",
		"assets/app-abc123.js":    "console.log('asset');",
		"assets/app-abc123.css":   "body{color:red}",
		"assets/nested/deep.css":  "main{color:blue}",
		"@assets/legacy.js":       "console.log('legacy');",
		"@storybook/index.html":   storybookMarker,
		"@storybook/iframe.html":  "<!doctype html><title>storybook iframe</title>",
		"@storybook/assets/sb.js": "console.log('storybook');",
	}
	for name, content := range files {
		path := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", path, err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			t.Fatalf("write %s: %v", path, err)
		}
	}
	return dir
}

func assertHeaders(t *testing.T, rec *httptest.ResponseRecorder, frame string) {
	t.Helper()
	if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}
	if got := rec.Header().Get("Referrer-Policy"); got != "strict-origin-when-cross-origin" {
		t.Errorf("Referrer-Policy = %q, want strict-origin-when-cross-origin", got)
	}
	if got := rec.Header().Get("X-Frame-Options"); got != frame {
		t.Errorf("X-Frame-Options = %q, want %s", got, frame)
	}
}

func assertSecurityHeaders(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	assertHeaders(t, rec, "DENY")
}

func getStatic(handler http.Handler, target string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, target, nil))
	return rec
}

func TestStaticHandlerAssets(t *testing.T) {
	handler := NewStaticHandler(newStaticFixture(t))

	rec := getStatic(handler, "/@assets/app-abc123.js")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if got := rec.Body.String(); got != "console.log('asset');" {
		t.Errorf("body = %q, want asset contents", got)
	}
	if got := rec.Header().Get("Cache-Control"); got != cacheImmutable {
		t.Errorf("Cache-Control = %q, want %q", got, cacheImmutable)
	}
	assertSecurityHeaders(t, rec)

	if nested := getStatic(handler, "/@assets/nested/deep.css"); nested.Code != http.StatusOK {
		t.Fatalf("nested asset status = %d, want 200", nested.Code)
	}
	if legacy := getStatic(handler, "/@assets/legacy.js"); legacy.Code != http.StatusOK {
		t.Fatalf("@assets layout status = %d, want 200", legacy.Code)
	}

	missing := getStatic(handler, "/@assets/missing.js")
	if missing.Code != http.StatusNotFound {
		t.Fatalf("missing asset status = %d, want 404", missing.Code)
	}
	if strings.Contains(missing.Body.String(), indexMarker) {
		t.Error("missing asset served index.html instead of 404")
	}
	if got := missing.Header().Get("Cache-Control"); got != cacheImmutable {
		t.Errorf("missing asset Cache-Control = %q, want %q", got, cacheImmutable)
	}
	assertSecurityHeaders(t, missing)
}

func TestStaticHandlerRootFiles(t *testing.T) {
	handler := NewStaticHandler(newStaticFixture(t))
	cases := map[string]string{
		"/favicon.ico":          "favicon-bytes",
		"/sw.js":                "self.addEventListener('install', () => {});",
		"/manifest.webmanifest": `{"name":"opendraft"}`,
		"/robots.txt":           "User-agent: *",
	}
	for target, want := range cases {
		rec := getStatic(handler, target)
		if rec.Code != http.StatusOK {
			t.Errorf("%s status = %d, want 200", target, rec.Code)
			continue
		}
		if got := rec.Body.String(); got != want {
			t.Errorf("%s body = %q, want %q", target, got, want)
		}
		if got := rec.Header().Get("Cache-Control"); got != cacheRevalidate {
			t.Errorf("%s Cache-Control = %q, want %q", target, got, cacheRevalidate)
		}
		assertSecurityHeaders(t, rec)
	}
}
func TestStaticHandlerWebManifest(t *testing.T) {
	handler := NewStaticHandler(newStaticFixture(t))
	rec := getStatic(handler, "/manifest.webmanifest")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if got := rec.Header().Get("Content-Type"); got != "application/manifest+json" {
		t.Errorf("Content-Type = %q, want application/manifest+json", got)
	}
	if got := rec.Header().Get("Cache-Control"); got != cacheRevalidate {
		t.Errorf("Cache-Control = %q, want %q", got, cacheRevalidate)
	}
	assertSecurityHeaders(t, rec)
}
func TestStaticHandlerServiceWorker(t *testing.T) {
	handler := NewStaticHandler(newStaticFixture(t))
	rec := getStatic(handler, "/sw.js")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if got := rec.Header().Get("Content-Type"); !strings.Contains(got, "javascript") {
		t.Errorf("Content-Type = %q, want a JavaScript media type", got)
	}
	if got := rec.Header().Get("Cache-Control"); got != cacheRevalidate {
		t.Errorf("Cache-Control = %q, want %q", got, cacheRevalidate)
	}
	assertSecurityHeaders(t, rec)
}
func TestStaticHandlerMissingRootFile(t *testing.T) {
	handler := NewStaticHandler(newStaticFixture(t))
	for _, target := range []string{"/missing.js", "/nope.ico"} {
		rec := getStatic(handler, target)
		if rec.Code != http.StatusNotFound {
			t.Errorf("%s status = %d, want 404", target, rec.Code)
		}
		if strings.Contains(rec.Body.String(), indexMarker) {
			t.Errorf("%s served index.html instead of 404", target)
		}
		assertSecurityHeaders(t, rec)
	}
}
func TestStaticHandlerTraversal(t *testing.T) {
	dir := newStaticFixture(t)
	if err := os.WriteFile(filepath.Join(filepath.Dir(dir), "secret.txt"), []byte("secret"), 0o644); err != nil {
		t.Fatalf("write secret: %v", err)
	}
	handler := NewStaticHandler(dir)
	for _, target := range []string{
		"/../secret.txt",
		"/@assets/../../etc/passwd",
		"/@assets/../secret.txt",
		"/@assets/../index.html",
		"/..%2fetc/passwd",
	} {
		rec := getStatic(handler, target)
		if rec.Code != http.StatusNotFound {
			t.Errorf("%s status = %d, want 404", target, rec.Code)
		}
		if strings.Contains(rec.Body.String(), "secret") || strings.Contains(rec.Body.String(), indexMarker) {
			t.Errorf("%s escaped the static dir or fell back to index.html", target)
		}
		assertSecurityHeaders(t, rec)
	}
}
func TestStaticHandlerSPAFallback(t *testing.T) {
	handler := NewStaticHandler(newStaticFixture(t))
	for _, target := range []string{
		"/",
		"/konsulin-care/citizen-science",
		"/konsulin-care/citizen-science/tree/main",
		"/o/r/tree/feature%2Fbranch",
		"/a/b/blob/main/README.md/",
	} {
		rec := getStatic(handler, target)
		if rec.Code != http.StatusOK {
			t.Errorf("%s status = %d, want 200", target, rec.Code)
			continue
		}
		if got := rec.Body.String(); got != indexMarker {
			t.Errorf("%s body = %q, want index.html", target, got)
		}
		if got := rec.Header().Get("Cache-Control"); got != cacheRevalidate {
			t.Errorf("%s Cache-Control = %q, want %q", target, got, cacheRevalidate)
		}
		assertSecurityHeaders(t, rec)
	}
}
func TestStaticHandlerStorybook(t *testing.T) {
	handler := NewStaticHandler(newStaticFixture(t))
	cases := []struct{ target, want string }{
		{"/@storybook/", storybookMarker},
		{"/@storybook/iframe.html", "<!doctype html><title>storybook iframe</title>"},
		{"/@storybook/assets/sb.js", "console.log('storybook');"},
	}
	for _, tc := range cases {
		rec := getStatic(handler, tc.target)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s status = %d, want 200", tc.target, rec.Code)
		}
		if got := rec.Body.String(); got != tc.want {
			t.Errorf("%s body = %q, want %q", tc.target, got, tc.want)
		}
		if got := rec.Header().Get("Cache-Control"); got != cacheRevalidate {
			t.Errorf("%s Cache-Control = %q, want %q", tc.target, got, cacheRevalidate)
		}
		assertHeaders(t, rec, "SAMEORIGIN")
	}

	redirect := getStatic(handler, "/@storybook")
	if redirect.Code != http.StatusMovedPermanently {
		t.Fatalf("bare status = %d, want 301", redirect.Code)
	}
	if got := redirect.Header().Get("Location"); got != "/@storybook/" {
		t.Errorf("Location = %q, want /@storybook/", got)
	}
	assertHeaders(t, redirect, "SAMEORIGIN")
}
func TestStaticHandlerStorybookMissing(t *testing.T) {
	handler := NewStaticHandler(newStaticFixture(t))
	for _, target := range []string{
		"/@storybook/missing.html",
		"/@storybook/../index.html",
		"/@storybook/../secret.txt",
	} {
		rec := getStatic(handler, target)
		if rec.Code != http.StatusNotFound {
			t.Errorf("%s status = %d, want 404", target, rec.Code)
		}
		if strings.Contains(rec.Body.String(), indexMarker) || strings.Contains(rec.Body.String(), storybookMarker) {
			t.Errorf("%s served an index.html instead of 404", target)
		}
		assertHeaders(t, rec, "SAMEORIGIN")
	}
}
func TestStaticHandlerMethodNotAllowed(t *testing.T) {
	handler := NewStaticHandler(newStaticFixture(t))
	for _, method := range []string{http.MethodPost, http.MethodPut, http.MethodDelete, http.MethodPatch} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(method, "/", nil))
		if rec.Code != http.StatusMethodNotAllowed {
			t.Errorf("%s status = %d, want 405", method, rec.Code)
		}
		if got := rec.Header().Get("Allow"); got != "GET, HEAD" {
			t.Errorf("%s Allow = %q, want GET, HEAD", method, got)
		}
		assertSecurityHeaders(t, rec)
	}
}

func TestStaticHandlerHead(t *testing.T) {
	handler := NewStaticHandler(newStaticFixture(t))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodHead, "/@assets/app-abc123.js", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("HEAD status = %d, want 200", rec.Code)
	}
	if got := rec.Header().Get("Cache-Control"); got != cacheImmutable {
		t.Errorf("HEAD Cache-Control = %q, want %q", got, cacheImmutable)
	}
	assertSecurityHeaders(t, rec)
}

func TestStaticHandlerIndexMissing(t *testing.T) {
	handler := NewStaticHandler(t.TempDir())
	rec := getStatic(handler, "/")
	if rec.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want 404 when index.html is absent", rec.Code)
	}
	assertSecurityHeaders(t, rec)
}
