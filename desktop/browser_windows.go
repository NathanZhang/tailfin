package main

import (
	"fmt"
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

func browserOptions() []browser {
	roots := []string{os.Getenv("ProgramFiles"), os.Getenv("ProgramFiles(x86)"), os.Getenv("LOCALAPPDATA")}
	return []browser{
		installedBrowser("chrome", roots, `Google\Chrome\Application\chrome.exe`),
		installedBrowser("edge", roots, `Microsoft\Edge\Application\msedge.exe`),
		installedBrowser("firefox", roots, `Mozilla Firefox\firefox.exe`, `Programs\Mozilla Firefox\firefox.exe`),
		{"default", openDefault},
	}
}

func openDefault(url string) error {
	root := os.Getenv("SystemRoot")
	if !localRoot(root) {
		return fmt.Errorf("Invalid Windows system directory")
	}
	target, err := syscall.UTF16PtrFromString(url)
	if err != nil {
		return err
	}
	open := syscall.NewLazyDLL(filepath.Join(root, "System32", "shell32.dll")).NewProc("ShellExecuteW")
	if err := open.Find(); err != nil {
		return err
	}
	const swShowNormal = 1
	result, _, _ := open.Call(0, 0, uintptr(unsafe.Pointer(target)), 0, 0, swShowNormal)
	if result <= 32 {
		return fmt.Errorf("ShellExecuteW failed with code %d", result)
	}
	return nil
}

func showError(msg string) {
	root := os.Getenv("SystemRoot")
	if !localRoot(root) {
		return
	}
	text, err := syscall.UTF16PtrFromString(msg)
	if err != nil {
		return
	}
	title, _ := syscall.UTF16PtrFromString("Tailfin")
	dialog := syscall.NewLazyDLL(filepath.Join(root, "System32", "user32.dll")).NewProc("MessageBoxW")
	const mbIconError = 0x10
	if dialog.Find() == nil {
		dialog.Call(0, uintptr(unsafe.Pointer(text)), uintptr(unsafe.Pointer(title)), mbIconError)
	}
}
