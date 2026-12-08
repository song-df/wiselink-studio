package main

import (
	"bufio"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
)

func launch() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	boot := filepath.Join(filepath.Dir(exe), "app", "boot.cjs")
	if _, err := os.Stat(boot); err != nil {
		return fmt.Errorf("找不到 app\\boot.cjs。请完整解压 Windows 发行包后再双击启动")
	}
	local, err := os.UserCacheDir()
	if err != nil {
		return err
	}
	cache := filepath.Join(local, "WiseLink Studio", "components")
	if err := os.MkdirAll(cache, 0700); err != nil {
		return err
	}
	dialog, err := newProgress()
	if err != nil {
		return err
	}
	closeProgress := func() {
		if dialog != nil {
			dialog.close()
			dialog = nil
		}
	}
	defer closeProgress()
	dialog.status("正在启动 WiseLink Studio", "正在检查本机运行组件…")
	client := &http.Client{Timeout: 10 * time.Minute, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if req.URL.Scheme != "https" || len(via) >= 10 {
			return fmt.Errorf("无效的下载重定向")
		}
		return nil
	}}
	if err := prepareNode(cache, nodeRelease, client, dialog.status); err != nil {
		return fmt.Errorf("准备 Node.js 失败。请检查网络或磁盘空间后重试。\n\n%w", err)
	}

	logPath := filepath.Join(cache, "launch.log")
	log, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer log.Close()
	cmd := exec.Command(filepath.Join(cache, nodeFolder, "node.exe"), append([]string{boot, cache}, os.Args[1:]...)...)
	cmd.Env = append(os.Environ(), "WLS_WINDOWS_LAUNCHER=1")
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x08000000} // CREATE_NO_WINDOW for node.exe.
	cmd.Stderr = log
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	lines := bufio.NewReader(out)
	for {
		line, readErr := lines.ReadString('\n')
		switch strings.TrimSpace(line) {
		case "WLS:desktop":
			if dialog != nil {
				dialog.status("正在下载并安装桌面组件", "首次安装可能需要几分钟。")
			}
		case "WLS:pi":
			if dialog != nil {
				dialog.status("正在下载并安装 Pi 核心", "")
			}
		case "WLS:ready":
			closeProgress()
		default:
			if dialog != nil && line != "" {
				fmt.Fprint(log, line)
			}
		}
		if readErr != nil {
			if readErr != io.EOF {
				fmt.Fprintln(log, readErr)
			}
			break
		}
	}
	if err := cmd.Wait(); err != nil {
		return fmt.Errorf("WiseLink Studio 启动或运行失败。请查看日志后重试。\n\n%s", logPath)
	}
	return nil
}

func main() {
	runtime.LockOSThread()
	hr, _, _ := ole.NewProc("CoInitializeEx").Call(0, 2)
	if int32(hr) < 0 {
		showError("Windows 图形组件初始化失败。")
		os.Exit(1)
	}
	err := launch()
	ole.NewProc("CoUninitialize").Call()
	if err != nil {
		showError(err.Error())
		os.Exit(1)
	}
}
