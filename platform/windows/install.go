package main

import (
	"archive/zip"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const nodeFolder = "node-v24.22.3-win-x64"
const nodeRelease = "https://nodejs.org/dist/v24.22.3/"

func installed(dir string) bool {
	for _, name := range []string{"node.exe", "node_modules/npm/bin/npm-cli.js"} {
		if info, err := os.Stat(filepath.Join(dir, name)); err != nil || !info.Mode().IsRegular() {
			return false
		}
	}
	return true
}

func get(client *http.Client, url string) (*http.Response, error) {
	r, err := client.Get(url)
	if err != nil {
		return nil, err
	}
	if r.StatusCode != http.StatusOK {
		r.Body.Close()
		return nil, fmt.Errorf("下载失败：HTTP %d", r.StatusCode)
	}
	return r, nil
}

func download(client *http.Client, base, archive string, update func(string)) error {
	sums, err := get(client, base+"SHASUMS256.txt")
	if err != nil {
		return err
	}
	data, err := io.ReadAll(io.LimitReader(sums.Body, 1<<20))
	sums.Body.Close()
	if err != nil {
		return err
	}
	var expected string
	for _, line := range strings.Split(string(data), "\n") {
		fields := strings.Fields(line)
		if len(fields) == 2 && fields[1] == nodeFolder+".zip" {
			expected = fields[0]
			break
		}
	}
	if len(expected) != 64 {
		return fmt.Errorf("官方校验清单缺少 %s.zip", nodeFolder)
	}

	r, err := get(client, base+nodeFolder+".zip")
	if err != nil {
		return err
	}
	defer r.Body.Close()
	f, err := os.Create(archive)
	if err != nil {
		return err
	}
	defer f.Close()
	hash := sha256.New()
	dest := io.MultiWriter(f, hash)
	var total int64
	var lastUpdate time.Time
	buf := make([]byte, 128*1024)
	for {
		n, readErr := r.Body.Read(buf)
		if n > 0 {
			if _, err := dest.Write(buf[:n]); err != nil {
				return err
			}
			total += int64(n)
			if time.Since(lastUpdate) >= 250*time.Millisecond || total == r.ContentLength {
				line := fmt.Sprintf("已下载 %.1f MiB", float64(total)/(1<<20))
				if r.ContentLength > 0 {
					line += fmt.Sprintf("（%d%%）", 100*total/r.ContentLength)
				}
				update(line)
				lastUpdate = time.Now()
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return readErr
		}
	}
	if fmt.Sprintf("%x", hash.Sum(nil)) != expected {
		return fmt.Errorf("Node.js 下载文件的 SHA-256 校验失败")
	}
	return f.Sync()
}

func unpack(archive, stage string) error {
	z, err := zip.OpenReader(archive)
	if err != nil {
		return err
	}
	defer z.Close()
	for _, item := range z.File {
		name := strings.TrimSuffix(item.Name, "/")
		rel, err := filepath.Localize(name)
		if err != nil || (name != nodeFolder && !strings.HasPrefix(name, nodeFolder+"/")) {
			return fmt.Errorf("运行组件压缩包包含无效路径")
		}
		path := filepath.Join(stage, rel)
		if item.FileInfo().IsDir() {
			if err := os.MkdirAll(path, 0700); err != nil {
				return err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			return err
		}
		if err := extractFile(item, path); err != nil {
			return err
		}
	}
	return nil
}

func extractFile(item *zip.File, path string) error {
	src, err := item.Open()
	if err != nil {
		return err
	}
	defer src.Close()
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	_, err = io.Copy(f, src)
	closeErr := f.Close()
	if err != nil {
		return err
	}
	return closeErr
}

func prepareNode(cache, base string, client *http.Client, status func(string, string)) error {
	dest := filepath.Join(cache, nodeFolder)
	if installed(dest) {
		return nil
	}
	stage, err := os.MkdirTemp(cache, "node-install-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	status("正在下载 Node.js", "正在读取官方校验清单…")
	archive := filepath.Join(stage, "node.zip")
	// A short-lived network failure can be retried in the same private staging directory.
	for attempt := 0; attempt < 3; attempt++ {
		err = download(client, base, archive, func(line string) { status("正在下载 Node.js", line) })
		if err == nil {
			break
		}
		if attempt < 2 {
			status("正在重试下载 Node.js", err.Error())
		}
	}
	if err != nil {
		return err
	}
	status("正在解压已校验的 Node.js", "")
	if err := unpack(archive, stage); err != nil {
		return err
	}
	source := filepath.Join(stage, nodeFolder)
	if !installed(source) {
		return fmt.Errorf("Node.js 运行组件不完整，请重新启动")
	}
	if err := os.Rename(source, dest); err != nil && !installed(dest) {
		return err
	}
	return nil
}
