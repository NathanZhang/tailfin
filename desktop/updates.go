package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

const latestManifest = "https://github.com/felixpy/tailfin/releases/latest/download/latest.json"
const maxManifestSize = 64 << 10
const maxSafeInteger = 1<<53 - 1

var desktopFiles = map[string]string{
	"darwin-arm64":  "Tailfin-macOS-arm64.dmg",
	"darwin-amd64":  "Tailfin-macOS-x64.dmg",
	"windows-amd64": "Tailfin-Windows-x64.exe",
}

var releaseVersion = regexp.MustCompile(`^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-beta\.([1-9][0-9]*))?$`)
var checksum = regexp.MustCompile(`^[a-f0-9]{64}$`)

type asset struct {
	File   string `json:"file"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
}

type manifest struct {
	Version   string           `json:"version"`
	Platforms map[string]asset `json:"platforms"`
}

type update struct {
	Status  string `json:"status"`
	Version string `json:"version"`
}

func updateClient() *http.Client {
	return &http.Client{
		Timeout: 8 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			host := req.URL.Hostname()
			if len(via) > 5 || req.URL.Scheme != "https" || req.URL.User != nil || req.URL.Port() != "" ||
				(host != "github.com" && !strings.HasSuffix(host, ".githubusercontent.com")) {
				return http.ErrUseLastResponse
			}
			return nil
		},
	}
}

type releaseNumber struct {
	core [3]uint64
	beta bool
}

func parseVersion(value string) (releaseNumber, error) {
	var result releaseNumber
	parts := releaseVersion.FindStringSubmatch(value)
	if parts == nil {
		return result, errors.New("invalid release version")
	}
	for i := range result.core {
		n, err := strconv.ParseUint(parts[i+1], 10, 53)
		if err != nil {
			return result, err
		}
		result.core[i] = n
	}
	if parts[4] != "" {
		result.beta = true
		if _, err := strconv.ParseUint(parts[4], 10, 53); err != nil {
			return result, err
		}
	}
	return result, nil
}

func readManifest(ctx context.Context, client *http.Client) (manifest, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, latestManifest, nil)
	if err != nil {
		return manifest{}, err
	}
	resp, err := client.Do(req)
	if err != nil {
		return manifest{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return manifest{}, errors.New("release manifest unavailable")
	}
	content, err := io.ReadAll(io.LimitReader(resp.Body, maxManifestSize+1))
	if err != nil {
		return manifest{}, err
	}
	if len(content) > maxManifestSize {
		return manifest{}, errors.New("release manifest too large")
	}
	var release manifest
	if err := json.Unmarshal(content, &release); err != nil {
		return manifest{}, err
	}
	return release, nil
}

func (build desktop) compare(release manifest) (update, error) {
	if desktopFiles[build.Platform] == "" {
		return update{}, errors.New("unsupported platform")
	}
	for platform, name := range desktopFiles {
		file := release.Platforms[platform]
		if file.File != name || file.Size <= 0 || file.Size > maxSafeInteger || !checksum.MatchString(file.SHA256) {
			return update{}, errors.New("invalid desktop release asset")
		}
	}
	latest, err := parseVersion(release.Version)
	if err != nil || latest.beta {
		return update{}, errors.New("expected a stable release")
	}
	running, err := parseVersion(build.Version)
	if err != nil {
		return update{}, err
	}
	status := "current"
	if cmp := slices.Compare(latest.core[:], running.core[:]); cmp > 0 || (cmp == 0 && running.beta) {
		status = "available"
	}
	return update{status, release.Version}, nil
}

func (build desktop) checkForUpdates(w http.ResponseWriter, r *http.Request, client *http.Client) {
	latest, err := readManifest(r.Context(), client)
	var result update
	if err == nil {
		result, err = build.compare(latest)
	}
	if err != nil {
		http.Error(w, "Unable to check for updates", http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(result)
}
