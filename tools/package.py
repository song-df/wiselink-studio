"""Build Tauri desktop distributions with a verified Node runtime and pinned Pi workspace."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
dist = root / "dist"
native = root / "src-tauri"
version = "v24.22.3"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--platform", choices=["mac", "windows", "linux", "all"], default="all")
parser.add_argument("--arch", choices=["x64","arm64"], default="arm64" if platform.machine().lower() in ("arm64","aarch64") else "x64")
parser.add_argument("--windows-arch", choices=["x64", "arm64"], default="x64")
parser.add_argument("--skip-mac", action="store_true", help="build Windows and source only")
parser.add_argument("--installer-only", action="store_true", help="wrap the existing Windows release ZIP in a new installer")
parser.add_argument("--cache", type=Path, default=native / "target/distribution")
args = parser.parse_args()
if args.installer_only and args.platform != "windows":
    parser.error("--installer-only requires --platform windows")
windows_cpu = {"x64": "x86_64", "arm64": "aarch64"}[args.windows_arch]
dist.mkdir(exist_ok=True)
cache = args.cache.resolve()
cache.mkdir(parents=True, exist_ok=True)

def command(argv, **kwargs):
    subprocess.run(argv, check=True, **kwargs)

def node_distribution(target):
    suffix = "win-" + args.windows_arch if target == "windows" else ("darwin-" if target == "mac" else "linux-") + args.arch
    name = f"node-{version}-{suffix}"
    folder = cache / "node"
    folder.mkdir(exist_ok=True)
    filename = name + (".zip" if target == "windows" else ".tar.gz")
    base = f"https://nodejs.org/dist/{version}/"
    for asset in ["SHASUMS256.txt", filename]:
        if not (folder / asset).is_file():
            partial = folder / (asset + ".part")
            command(["curl","-fsSL","--retry","2","-o",str(partial),base+asset])
            partial.replace(folder / asset)
    archive = folder / filename
    checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
    if f"{checksum}  {filename}" not in (folder / "SHASUMS256.txt").read_text().splitlines():
        archive.unlink()
        raise ValueError(f"{filename}: official checksum mismatch; retry the build")
    if not (folder / name).exists():
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            if target != "windows":
                with tarfile.open(archive) as tar:
                    tar.extractall(tmp, filter="data")
            else:
                with ZipFile(archive) as z:
                    z.extractall(tmp)
            (Path(tmp) / name).rename(folder / name)
    return folder / name

def dependencies(target):
    key = hashlib.sha256((root / "runtime/package-lock.json").read_bytes()).hexdigest()[:16]
    cache_target = "windows-arm64" if target == "windows" and args.windows_arch == "arm64" else target
    if target != "windows" and (target, args.arch) != ("mac", "arm64"):
        cache_target = target + "-" + args.arch
    folder = cache / ("modules-" + cache_target + "-" + key)
    if not folder.exists():
        with tempfile.TemporaryDirectory(dir=cache) as tmp:
            work = Path(tmp) / "runtime"
            shutil.copytree(root / "runtime", work, ignore=shutil.ignore_patterns("node_modules"))
            os_name, arch = ("win32",args.windows_arch) if target=="windows" else ("darwin" if target=="mac" else "linux", args.arch)
            command(["npm.cmd" if os.name=="nt" else "npm","ci","--omit=dev","--ignore-scripts","--no-audit","--no-fund",
                     "--os="+os_name,"--cpu="+arch],cwd=work)
            if target == "mac":
                for helper in work.glob(f"node_modules/**/prebuilds/darwin-{args.arch}/spawn-helper"):
                    helper.chmod(0o755)
            work.rename(folder)
    return folder

def binary(target):
    if target=="mac" and sys.platform!="darwin":
        raise SystemExit("Build macOS packages on macOS.")
    windows_abi = "msvc" if os.name == "nt" else "gnullvm"
    cpu = {"arm64":"aarch64","x64":"x86_64"}[args.arch]
    if target=="linux" and (sys.platform!="linux" or platform.machine()!=cpu):
        raise SystemExit("Build Linux packages on the matching Linux architecture.")
    triple = {"mac":f"{cpu}-apple-darwin","linux":f"{cpu}-unknown-linux-gnu","windows":f"{windows_cpu}-pc-windows-{windows_abi}"}[target]
    command(["cargo","build","--release","--locked","--manifest-path",str(native/"Cargo.toml"),"--target",triple])
    return native/"target"/triple/"release"/("wiselink-studio.exe" if target=="windows" else "wiselink-studio")

def windows_installer(archive, staging):
    # Microsoft/winget-pkgs: Microsoft.EdgeWebView2Runtime 158.0.4370.33.
    asset, expected = {
        "x64": ("63f7af19-5d22-43ab-af18-239a7b23b84c", "47bc51387aff95c1275ce38cfbbb5fbab99b43b33214049877bbcdbcc7a970d5"),
        "arm64": ("316cbab7-6ae8-4e78-adc2-3ea328af117b", "466691372c76a980d1803f2360906835443d2a65438d0f7b2f0d4a66cb2375ad"),
    }[args.windows_arch]
    filename = f"MicrosoftEdgeWebView2RuntimeInstaller{args.windows_arch.upper()}.exe"
    runtime = cache / "webview2" / "158.0.4370.33" / filename
    runtime.parent.mkdir(parents=True, exist_ok=True)
    if not runtime.is_file():
        url = f"https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/{asset}/{filename}"
        with tempfile.TemporaryDirectory(dir=runtime.parent) as tmp:
            download = Path(tmp) / filename
            command(["curl", "--proto", "=https", "--proto-redir", "=https", "-fsSL",
                     "--retry", "2", "-o", str(download), url])
            with download.open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() != expected:
                    raise ValueError("Downloaded WebView2 installer differs from the Microsoft WinGet manifest")
            download.replace(runtime)
    with runtime.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != expected:
            raise ValueError(f"WebView2 installer checksum mismatch. Remove the bad cache file: {runtime}")
    app_version = json.loads((root / "app/package.json").read_text())["version"]
    setup = staging / f"PiDash-{app_version}-Windows-{args.windows_arch}-Setup.exe"
    with ZipFile(archive) as bundle:
        if json.loads(bundle.read("PiDash/app/package.json"))["version"] != app_version:
            raise ValueError("Application ZIP and installer versions differ")
        with bundle.open("PiDash/PiDash.exe") as exe:
            header = exe.read(64)
            exe.seek(int.from_bytes(header[60:64], "little"))
            expected_pe = {"x64": b"PE\0\0\x64\x86", "arm64": b"PE\0\0\x64\xaa"}
            if header[:2] != b"MZ" or exe.read(6) != expected_pe[args.windows_arch]:
                raise ValueError("Application ZIP architecture differs from installer architecture")
        payload_size = sum(item.file_size for item in bundle.infolist())
    for src, name in [(archive, "studio.zip"), (runtime, filename)]:
        try:
            os.link(src, staging / name)
        except OSError:
            shutil.copyfile(src, staging / name)
    shutil.copyfile(root / "platform/windows/installer.iss", staging / "installer.iss")
    shutil.copyfile(native / "icons/icon.ico", staging / "Studio.ico")
    shutil.copyfile(native / "icons/icon.png", staging / "Studio.png")
    shutil.copyfile(root / "platform/windows/wizard.png", staging / "wizard.png")
    (staging / "owned").touch()
    compiler = os.environ.get("ISCC") or shutil.which("ISCC")
    if not compiler:
        raise SystemExit("Inno Setup 7 is required. Add ISCC to PATH or set ISCC to the compiler path.")
    command([compiler, "/Q", f"/DArch={args.windows_arch}", f"/DAppVersion={app_version}",
             f"/DWebViewFile={filename}", f"/DPayloadBytes={payload_size}", "installer.iss"], cwd=staging)
    setup.replace(dist / setup.name)
    print(dist / setup.name, flush=True)

def zip_tree(folder, target):
    pending=target.with_suffix(".tmp")
    with ZipFile(pending,"w",compression=ZIP_DEFLATED,compresslevel=4) as archive:
        for path in folder.rglob("*"):
            name=path.relative_to(folder.parent).as_posix()
            if path.is_symlink():
                info=ZipInfo(name);info.create_system=3;info.external_attr=(stat.S_IFLNK|0o777)<<16
                archive.writestr(info,os.readlink(path))
            elif path.is_file():
                archive.write(path,name)
    with ZipFile(pending) as archive:
        if archive.testzip() is not None: raise ValueError("Corrupt release archive")
    pending.replace(target)

def brand_workspace_copy(upstream):
    # The pinned web client ships its locale dictionaries inside two JS bundles.
    # Identify each locale by its own title so dictionary order is immaterial.
    headlines = {
        "探索未至之境": "开始新会话", "Into the Unknown": "Start a new chat",
        "未知への挑戦": "新しいチャット", "Hacia lo desconocido": "Iniciar un chat",
        "Dans l'inconnu": "Nouvelle discussion", "Ins Unbekannte": "Neuen Chat starten",
        "В неизвестность": "Начать новый чат", "Para o desconhecido": "Iniciar uma conversa",
    }
    notices = {
        "预览版说明": "选择工作区即可开始新会话。你也可以从侧栏继续以前的会话。",
        "Preview Notice": "Choose a workspace to start a chat, or open an earlier conversation from the sidebar.",
        "プレビューに関するお知らせ": "ワークスペースを選んでチャットを始めるか、サイドバーから以前の会話を開いてください。",
        "Aviso previo": "Elige un espacio de trabajo o abre una conversación de la barra lateral.",
        "Avis d'aperçu": "Choisissez un espace de travail ou ouvrez une conversation dans la barre latérale.",
        "Vorschauhinweis": "Wähle einen Arbeitsbereich oder öffne einen Chat über die Seitenleiste.",
        "Уведомление о предварительном просмотре": "Выберите рабочую область или откройте чат на боковой панели.",
        "Aviso de visualização": "Escolha um espaço de trabalho ou abra uma conversa na barra lateral.",
    }
    conversation = upstream / "dsh-client-ui-conversation/lib/client.js"
    content = conversation.read_text(encoding="utf-8")
    for title, label in headlines.items():
        key = f'"hero.headline":`{title}`'
        if content.count(key) != 1:
            raise ValueError(f"Missing workspace headline: {title}")
        content = content.replace(key, f'"hero.headline":`{label}`')
    conversation.write_text(content, encoding="utf-8")
    models = upstream / "dsh-client-ui-settings-models/lib/client.js"
    content = models.read_text(encoding="utf-8")
    for title, message in notices.items():
        pattern = r'"?welcomeTitle"?:`' + re.escape(title) + r'`,"?welcomeBody"?:`[^`]*`'
        content, count = re.subn(pattern, f'welcomeTitle:"PiDash",welcomeBody:`{message}`', content)
        if count != 1:
            raise ValueError(f"Missing welcome notice: {title}")
    models.write_text(content, encoding="utf-8")

def release(target):
    exe, node, modules = binary(target), node_distribution(target), dependencies(target)
    with tempfile.TemporaryDirectory(dir=dist) as tmp:
        folder=Path(tmp)/("PiDash.app" if target=="mac" else "PiDash")
        resources=folder/"Contents/Resources" if target=="mac" else folder
        if target=="linux": resources=folder/"usr/lib/pidash"
        resources.mkdir(parents=True)
        if target=="mac":
            program=folder/"Contents/MacOS/PiDash"
            program.parent.mkdir();shutil.copy2(root/"platform/Info.plist",folder/"Contents")
            shutil.copy2(root/"platform/icons/Studio.icns",resources)
        elif target=="linux":
            program=folder/"usr/bin/pidash"
            program.parent.mkdir(parents=True)
        else: program=folder/"PiDash.exe"
        shutil.copy2(exe,program)
        if target=="windows":
            loader=exe.parent/"WebView2Loader.dll"
            if loader.is_file(): shutil.copy2(loader,folder)
            if os.name!="nt":
                toolchain = f"{windows_cpu}-w64-mingw32"
                linker=Path(shutil.which(toolchain + "-clang") or "")
                shutil.copy2(linker.parent.parent/toolchain/"bin/libunwind.dll",folder)
                if not loader.is_file(): raise FileNotFoundError(loader)
        shutil.copytree(node,resources/"node",symlinks=target!="windows")
        shutil.copytree(modules,resources/"runtime",symlinks=target!="windows",
                        ignore=shutil.ignore_patterns(".bin") if target=="windows" else None)
        # Both speech UIs guard accountSignIn at runtime. Their upstream manifests
        # also require the DeepSeek login page, which Studio deliberately omits.
        speech_packages = (("dsh-experimental-client-ui-voice-input", "dsh-experimental-voice-input-bundle"),
                           ("dsh-client-ui-read-aloud", "dsh-read-aloud-bundle"))
        upstream = resources / "runtime/node_modules/@deepseek-ai"
        brand_workspace_copy(upstream)
        for name, bundle in speech_packages:
            manifest = upstream / name / "package.json"
            package = json.loads(manifest.read_text(encoding="utf-8"))
            package["dsh"]["client"]["inject"].remove("@deepseek-ai/dsh-client-ui-settings-account")
            manifest.write_text(json.dumps(package, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            # The Chinese setup prompts and card descriptions still advertise the removed login.
            for text_file in (upstream / name / "lib/client.js", upstream / bundle / "locale/zh.json"):
                content = text_file.read_text(encoding="utf-8")
                for original, replacement in {
                    "登录 DeepSeek 账号或配置 API Key": "配置 DeepSeek API Key",
                    "已登录 DeepSeek 或配置了 API Key": "已配置 DeepSeek API Key",
                    "登录 DeepSeek 账号，或在模型设置中配置 API Key": "在模型设置中配置 DeepSeek API Key",
                    "DeepSeek 账号或 API Key": "DeepSeek API Key",
                    "DeepSeek 账号登录、API Key 或账户余额": "DeepSeek API Key 和账户余额",
                    "DeepSeek 登录已失效，请重新登录": "请在模型设置中检查 DeepSeek API Key",
                    "运行 DSH 的机器": "运行 PiDash 的电脑",
                }.items():
                    content = content.replace(original, replacement)
                text_file.write_text(content, encoding="utf-8")
        shutil.copytree(root/"app",resources/"app")
        for f in ["UPSTREAM-LICENSE.txt","README.md"]: shutil.copy2(root/f,resources)
        if target=="mac": command(["codesign","--force","--sign","-",str(folder)])
        app_version=json.loads((root/"app/package.json").read_text())["version"]
        if target=="linux":
            arch={"x64":"amd64","arm64":"arm64"}[args.arch]
            control=folder/"DEBIAN/control"
            control.parent.mkdir()
            control.write_text(f"Package: pidash\nVersion: {app_version}\nArchitecture: {arch}\nMaintainer: T粒加油站 <support@wiselink.cc>\nDepends: libwebkit2gtk-4.1-0, libgtk-3-0, libsecret-tools, xdg-utils\nDescription: PiDash desktop AI assistant\n")
            for src,dest in [(root/"platform/linux/pidash.desktop","usr/share/applications/pidash.desktop"),(native/"icons/icon.png","usr/share/icons/hicolor/256x256/apps/pidash.png")]:
                path=folder/dest
                path.parent.mkdir(parents=True)
                shutil.copy2(src,path)
            command(["dpkg-deb","--root-owner-group","-Zxz","-z3","--build",str(folder),str(dist/f"PiDash-{app_version}-Linux-{args.arch}.deb")])
            return
        if target=="mac":
            pkg=dist/f"PiDash-{app_version}-macOS-{args.arch}.pkg"
            command(["pkgbuild","--component",str(folder),"--install-location","/Applications","--identifier","cc.wiselinkstudio.desktop","--version",app_version,str(pkg)])
        archive=dist/(f"PiDash-{app_version}-macOS-{args.arch}.zip" if target=="mac" else f"PiDash-Windows-{args.windows_arch}.zip")
        zip_tree(folder,archive)
        if target == "windows":
            windows_installer(archive, Path(tmp))
        if target=="mac":
            current=dist/(folder.name if args.arch=="arm64" else "PiDash-Intel.app")
            old=Path(tmp)/"previous.app"
            if current.exists(): current.rename(old)
            try: folder.rename(current)
            except OSError:
                if old.exists():old.rename(current)
                raise
        print(archive,flush=True)

targets=["windows"] if args.skip_mac else (["mac","windows"] if args.platform=="all" else [args.platform])
if args.installer_only:
    with tempfile.TemporaryDirectory(dir=dist) as tmp:
        windows_installer(dist / f"PiDash-Windows-{args.windows_arch}.zip", Path(tmp))
else:
    for target in targets: release(target)
with tempfile.TemporaryDirectory(dir=dist) as tmp:
    source=Path(tmp)/"PiDash";source.mkdir()
    for folder in ["app","platform","runtime","src-tauri","tools","tests","docs"]:
        shutil.copytree(root/folder,source/folder,ignore=shutil.ignore_patterns(
            "target","gen","node_modules","__pycache__","WiseLinkStudio账号与用量接口需求.md","WiseLink会员授权与NewAPI接口需求.md"))
    for name in ["README.md","UPSTREAM-LICENSE.txt",".gitignore"]:shutil.copy2(root/name,source)
    zip_tree(source,dist/"PiDash-Source.zip")
