"""Assemble both online launchers and their editable source archive."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import argparse
import os
import plistlib
import stat
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
out = root / "dist"
out.mkdir(exist_ok=True)


def put(archive, name, data, executable=False):
    info = ZipInfo(name)
    info.create_system = 3
    info.external_attr = (stat.S_IFREG | (0o755 if executable else 0o644)) << 16
    archive.writestr(info, data, compress_type=ZIP_DEFLATED)


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--skip-mac", action="store_true", help="build only the Windows and source archives")
options = parser.parse_args()
with tempfile.TemporaryDirectory() as tmp:
    exe_path = Path(tmp) / "WiseLink Studio.exe"
    subprocess.run(
        ["go", "build", "-trimpath", "-ldflags=-s -w -H=windowsgui -buildid=", "-o", str(exe_path), "."],
        cwd=root / "platform/windows", check=True,
        env={**os.environ, "GO111MODULE": "off", "GOOS": "windows", "GOARCH": "amd64", "CGO_ENABLED": "0"},
    )
    launcher = exe_path.read_bytes()


for mac in ((False,) if options.skip_mac else (True, False)):
    target = out / ("WiseLinkStudio-Mac-M5.zip" if mac else "WiseLinkStudio-Windows-x64.zip")
    bundle = "WiseLink Studio.app/Contents/"
    base = bundle + "Resources/" if mac else "WiseLinkStudio/"
    pending = target.with_suffix(".tmp")
    with ZipFile(pending, "w") as z:
        for file in sorted((root / "app").iterdir()):
            if file.is_file():
                put(z, base + "app/" + file.name, file.read_bytes())
        for name in ("README.md", "UPSTREAM-LICENSE.txt"):
            put(z, ("" if mac else base) + name, (root / name).read_bytes())
        if mac:
            put(z, bundle + "Info.plist", (root / "platform/Info.plist").read_bytes())
            put(z, bundle + "MacOS/WiseLinkStudio", (root / "platform/mac-launch").read_bytes(), True)
            put(z, base + "Studio.icns", (root / "platform/icons/Studio.icns").read_bytes())
        else:
            put(z, base + "WiseLink Studio.exe", launcher, True)
    with ZipFile(pending) as z:
        assert z.testzip() is None
        if mac:
            exe = plistlib.loads(z.read(bundle + "Info.plist"))["CFBundleExecutable"]
            assert z.getinfo(bundle + "MacOS/" + exe).external_attr >> 16 & 0o111
            for member in z.infolist():
                if member.filename.startswith(bundle):
                    path = Path(z.extract(member, out))
                    path.chmod((member.external_attr >> 16) & 0o777)
        else:
            assert z.read(base + "WiseLink Studio.exe") == launcher
    pending.replace(target)
    print(target)

with ZipFile(out / "WiseLinkStudio-Source.zip", "w") as z:
    for folder in ["app", "platform", "tools", "tests", ".github"]:
        for file in sorted((root / folder).rglob("*")):
            if file.is_file() and "__pycache__" not in file.parts and "node_modules" not in file.parts:
                put(z, "WiseLinkStudio/" + file.relative_to(root).as_posix(), file.read_bytes(), file.name == "mac-launch")
    for name in ("README.md", "UPSTREAM-LICENSE.txt", "docs/Pi执行循环原型验收.md"):
        put(z, "WiseLinkStudio/" + name, (root / name).read_bytes())
