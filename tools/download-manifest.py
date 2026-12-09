"""Generate a download feed from the installers present in a versioned release directory."""
import hashlib
import json
from pathlib import Path
import sys

directory = Path(sys.argv[1])
version = json.loads((Path(__file__).resolve().parents[1] / "app/package.json").read_text())["version"]
formats = {"win32": ("Windows", "-Setup.exe"), "darwin": ("macOS", ".pkg"), "linux": ("Linux", ".deb")}
files = []
for platform, (label, suffix) in formats.items():
    for arch in ("x64", "arm64"):
        name = f"PiDash-{version}-{label}-{arch}{suffix}"
        path = directory / name
        if path.is_file():
            with path.open("rb") as source:
                digest = hashlib.file_digest(source, "sha256").hexdigest()
            files.append(dict(platform=platform, arch=arch, bytes=path.stat().st_size,
                              sha256=digest, url=f"./{version}/{name}"))
if not files:
    sys.exit("No matching installers")
print(json.dumps({"version": version, "files": files}, indent=2))
