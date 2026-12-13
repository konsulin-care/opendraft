package httpapi

import (
	"io/fs"
	"net/http"
	"strings"
)

const (
	storybookPrefix  = "/@storybook"
	storybookDirName = "@storybook"
	frameSameOrigin  = "SAMEORIGIN"
)

// serveStorybook serves the statically built Storybook under dir/@storybook.
// name is the request path with storybookPrefix removed. The bare prefix
// redirects to the trailing-slash form, the directory root serves index.html,
// and every other request resolves within dir/@storybook. Missing or invalid
// paths answer 404 instead of the SPA index.html. Storybook renders stories in
// a same-origin iframe, so frame embedding is allowed only for this subtree.
func serveStorybook(w http.ResponseWriter, r *http.Request, fsys fs.FS, name string) {
	w.Header().Set("X-Frame-Options", frameSameOrigin)

	if name == "" {
		http.Redirect(w, r, storybookPrefix+"/", http.StatusMovedPermanently)
		return
	}

	clean := strings.TrimPrefix(name, "/")
	if clean == "" {
		clean = indexFile
	}

	if !serveStaticFile(w, r, fsys, storybookDirName+"/"+clean) {
		http.NotFound(w, r)
	}
}
