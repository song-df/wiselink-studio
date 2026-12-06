"""Assemble both online launchers and their editable source archive."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import plistlib
import stat

root = Path(__file__).resolve().parents[1]
out = root.parent / "dist"
out.mkdir(exist_ok=True)


def put(archive, name, data, executable=False):
    info = ZipInfo(name)
    info.create_system = 3
    info.external_attr = (stat.S_IFREG | (0o755 if executable else 0o644)) << 16
    archive.writestr(info, data, compress_type=ZIP_DEFLATED)


def cmd(path):
    return path.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")


for mac in (True, False):
    target = out / ("WiseLinkStudio-Mac-M5.zip" if mac else "WiseLinkStudio-Windows-x64.zip")
    bundle = "WiseLink Studio.app/Contents/"
    base = bundle + "Resources/" if mac else "WiseLinkStudio/"
    with ZipFile(target, "w") as z:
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
            put(z, base + "Start.cmd", cmd(root / "platform/Start.cmd"))
    with ZipFile(target) as z:
        assert z.testzip() is None
        if mac:
            exe = plistlib.loads(z.read(bundle + "Info.plist"))["CFBundleExecutable"]
            assert z.getinfo(bundle + "MacOS/" + exe).external_attr >> 16 & 0o111
        else:
            assert base + "Start.cmd" in z.namelist()
    print(target)

with ZipFile(out / "WiseLinkStudio-Source.zip", "w") as z:
    for folder in ["app", "platform", "tools", "tests", "docs", ".github"]:
        for file in sorted((root / folder).rglob("*")):
            if file.is_file() and "__pycache__" not in file.parts and "node_modules" not in file.parts:
                put(z, "WiseLinkStudio/" + file.relative_to(root).as_posix(), file.read_bytes(), file.name == "mac-launch")
    for name in ("README.md", "UPSTREAM-LICENSE.txt"):
        put(z, "WiseLinkStudio/" + name, (root / name).read_bytes())
