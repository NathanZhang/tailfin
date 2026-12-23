package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

type browser struct {
	name string
	open func(string) error
}

func browserChoices(options []browser) string {
	names := []string{"auto"}
	for _, option := range options {
		names = append(names, option.name)
	}
	return strings.Join(names, ", ")
}

func openWindow(choice string, options []browser) error {
	choice = strings.ToLower(strings.TrimSpace(choice))
	for _, option := range options {
		if choice != "auto" && choice != option.name {
			continue
		}
		err := option.open(origin + "/")
		if err == nil {
			return nil
		}
		if choice != "auto" {
			return fmt.Errorf("Tailfin couldn't open the selected browser (%s). Check its installation or try --browser=auto.\n\n%w", choice, err)
		}
	}
	if choice != "auto" {
		return fmt.Errorf("Unknown browser. Choose --browser with one of these values: %s.", browserChoices(options))
	}
	return errors.New("Tailfin couldn't open a browser. Install a browser with WebGPU support or set your default browser, then try again.")
}

func browserArgs(name, url string) []string {
	if name == "firefox" {
		return []string{"-new-window", url}
	}
	return []string{"--app=" + url}
}

func installedBrowser(name string, roots []string, binaries ...string) browser {
	return browser{name, func(url string) error {
		args := browserArgs(name, url)
		var lastErr error = os.ErrNotExist
		for _, path := range installations(roots, binaries) {
			cmd := exec.Command(path, args...)
			if lastErr = cmd.Start(); lastErr == nil {
				go cmd.Wait()
				return nil
			}
		}
		return lastErr
	}}
}

func localRoot(root string) bool {
	return filepath.IsAbs(root) && (runtime.GOOS != "windows" || !os.IsPathSeparator(root[0]))
}

func installations(roots, binaries []string) []string {
	var paths []string
	for _, binary := range binaries {
		for _, root := range roots {
			if localRoot(root) {
				paths = append(paths, filepath.Join(root, binary))
			}
		}
	}
	return paths
}
