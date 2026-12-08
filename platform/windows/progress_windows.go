package main

import (
	"fmt"
	"runtime"
	"syscall"
	"unsafe"
)

// The Shell's IProgressDialog owns its window and UI thread. Keep the COM
// interface on the launcher's locked thread for the full preparation phase.
type progressMethods struct {
	query, addRef, release, start, stop, title, animation, cancelled uintptr
	progress, progress64, line, cancelMessage, timer                 uintptr
}
type shellProgress struct{ methods *progressMethods }

var ole = syscall.NewLazyDLL("ole32.dll")
var user = syscall.NewLazyDLL("user32.dll")

func utf16(s string) *uint16 { return syscall.StringToUTF16Ptr(s) }

func newProgress() (*shellProgress, error) {
	class := syscall.GUID{Data1: 0xf8383852, Data2: 0xfcd3, Data3: 0x11d1, Data4: [8]byte{0xa6, 0xb9, 0, 0x60, 0x97, 0xdf, 0x5b, 0xd4}}
	iid := syscall.GUID{Data1: 0xebbc7c04, Data2: 0x315e, Data3: 0x11d2, Data4: [8]byte{0xb6, 0x2f, 0, 0x60, 0x97, 0xdf, 0x5b, 0xd4}}
	var d *shellProgress
	hr, _, _ := ole.NewProc("CoCreateInstance").Call(uintptr(unsafe.Pointer(&class)), 0, 1, uintptr(unsafe.Pointer(&iid)), uintptr(unsafe.Pointer(&d)))
	if int32(hr) < 0 {
		return nil, fmt.Errorf("无法创建启动进度窗口（0x%08x）", uint32(hr))
	}
	title := utf16("WiseLink Studio")
	self := uintptr(unsafe.Pointer(d))
	syscall.SyscallN(d.methods.title, self, uintptr(unsafe.Pointer(title)))
	runtime.KeepAlive(title)
	// No time estimate or cancellation while npm is publishing components.
	const noTime, marquee, noCancel = 4, 32, 64
	hr, _, _ = syscall.SyscallN(d.methods.start, self, 0, 0, noTime|marquee|noCancel, 0)
	if int32(hr) < 0 {
		syscall.SyscallN(d.methods.release, self)
		return nil, fmt.Errorf("无法显示启动进度（0x%08x）", uint32(hr))
	}
	return d, nil
}

func (d *shellProgress) status(stage, detail string) {
	for i, text := range []string{stage, detail} {
		line := utf16(text)
		syscall.SyscallN(d.methods.line, uintptr(unsafe.Pointer(d)), uintptr(i+1), uintptr(unsafe.Pointer(line)), 0, 0)
		runtime.KeepAlive(line)
	}
}

func (d *shellProgress) close() {
	if d.methods != nil {
		// The COM object is released here; callers must never access it again.
		syscall.SyscallN(d.methods.stop, uintptr(unsafe.Pointer(d)))
		syscall.SyscallN(d.methods.release, uintptr(unsafe.Pointer(d)))
	}
}

func showError(message string) {
	body, title := utf16(message), utf16("WiseLink Studio")
	user.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(body)), uintptr(unsafe.Pointer(title)), 0x10)
	runtime.KeepAlive(body)
	runtime.KeepAlive(title)
}
