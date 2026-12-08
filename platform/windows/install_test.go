package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type fixtureTransport func(*http.Request) (*http.Response, error)

func (f fixtureTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestPrepareNode(t *testing.T) {
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	for _, name := range []string{"node.exe", "node_modules/npm/bin/npm-cli.js"} {
		w, err := z.Create(nodeFolder + "/" + name)
		if err != nil {
			t.Fatal(err)
		}
		fmt.Fprint(w, "fixture")
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	for _, valid := range []bool{true, false} {
		t.Run(fmt.Sprintf("checksum-valid-%t", valid), func(t *testing.T) {
			cache := t.TempDir()
			checksum := sha256.Sum256(buf.Bytes())
			if !valid {
				checksum[0] ^= 1
			}
			calls := 0
			client := &http.Client{Transport: fixtureTransport(func(r *http.Request) (*http.Response, error) {
				calls++
				data := buf.Bytes()
				if strings.HasSuffix(r.URL.Path, "SHASUMS256.txt") {
					data = []byte(fmt.Sprintf("%x  %s.zip\n", checksum, nodeFolder))
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(data)), ContentLength: int64(len(data))}, nil
			})}
			var updates []string
			status := func(stage, detail string) { updates = append(updates, stage+" "+detail) }
			err := prepareNode(cache, "https://local.invalid/", client, status)
			if !valid {
				files, readErr := os.ReadDir(cache)
				if err == nil || readErr != nil || len(files) != 0 {
					t.Fatalf("invalid download published or left debris: %v", files)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(strings.Join(updates, " "), "100%") {
				t.Fatal("missing measured progress")
			}
			if err := prepareNode(cache, "https://local.invalid/", client, status); err != nil || calls != 2 {
				t.Fatal("warm launch accessed the network", calls, err)
			}
		})
	}
}

func TestArchiveStaysInsideStaging(t *testing.T) {
	stage := t.TempDir()
	file := filepath.Join(stage, "node.zip")
	f, err := os.Create(file)
	if err != nil {
		t.Fatal(err)
	}
	z := zip.NewWriter(f)
	w, err := z.Create(nodeFolder + "/../../outside")
	if err != nil {
		t.Fatal(err)
	}
	fmt.Fprint(w, "invalid")
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
	if err := unpack(file, stage); err == nil {
		t.Fatal("accepted invalid archive path")
	}
}
