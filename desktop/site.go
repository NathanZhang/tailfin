package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"path"
	"strings"
	"time"
)

const watchPage = `<script>window.__TAILFIN_DESKTOP__=%s;
(() => {
  const connect = () => new EventSource('/_tailfin/session');
  let session = connect();
  addEventListener('pagehide', () => session.close());
  addEventListener('pageshow', event => { if (event.persisted) session = connect(); });
})();
</script>`

func newSite(root fs.FS, build desktop, windows *windowTracker, client *http.Client) (http.Handler, error) {
	html, err := fs.ReadFile(root, "index.html")
	if err != nil {
		return nil, err
	}
	if !bytes.Contains(html, []byte("<head>")) {
		return nil, errors.New("Tailfin is missing its startup page. Reinstall the application.")
	}
	if _, err := parseVersion(build.Version); err != nil {
		return nil, err
	}
	metadata, err := json.Marshal(build)
	if err != nil {
		return nil, err
	}
	head := "<head>" + fmt.Sprintf(watchPage, metadata)
	index := bytes.Replace(html, []byte("<head>"), []byte(head), 1)
	files := http.FileServerFS(root)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		source := r.Header.Get("Sec-Fetch-Site")
		originHeader := r.Header.Get("Origin")
		if r.Host != host || (originHeader != "" && originHeader != origin) || source == "cross-site" || source == "same-site" {
			http.NotFound(w, r)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}
		switch r.URL.Path {
		case "/", "/index.html":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			http.ServeContent(w, r, "index.html", time.Time{}, bytes.NewReader(index))
		case "/_tailfin/session", "/_tailfin/updates":
			if r.Method != http.MethodGet || source != "same-origin" {
				http.NotFound(w, r)
				return
			}
			if r.URL.Path == "/_tailfin/session" {
				windows.session(w, r)
				return
			}
			build.checkForUpdates(w, r, client)
		default:
			if !fs.ValidPath(strings.TrimPrefix(r.URL.Path, "/")) {
				http.NotFound(w, r)
				return
			}
			switch path.Ext(r.URL.Path) {
			case ".js":
				w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			case ".wasm":
				w.Header().Set("Content-Type", "application/wasm")
			}
			files.ServeHTTP(w, r)
		}
	}), nil
}
