# PiDash

<img src="app/Studio.png" width="96" height="96" alt="PiDash 应用图标">

**极简内核 · 极速响应 · 极致省钱——基于 Pi 定制的智能体。**

PiDash 是一款基于开源智能体内核 Pi 深度定制的 AI 助手，搭配 T粒加油站（t.wiselink.cc）大模型中转服务，为你提供又快又省的智能体验。

- **快**　极简架构，只保留必要的执行循环，响应快人一步。
- **省**　复用你已有的模型订阅，按需调用，不做无谓开销。
- **稳**　核心开源可审计，工作流由你定义，而非被工具绑架。

<details>
<summary>详细描述</summary>

PiDash 延续了 Pi “大道至简”的设计哲学——默认只保留最核心的能力，把花哨但用不上的功能交给扩展。通过 T粒加油站接入 Claude、GPT、Gemini、DeepSeek 等主流模型，随时切换，按量计费。适合追求效率与成本平衡的开发者、重度 AI 用户与效率工具爱好者。

快到 3.14，省到 3.14——你需要的，刚刚好。

</details>

PiDash 1.4.2 是面向 macOS、Windows 及桌面 Linux 的 x64、ARM64 的桌面工作台。Tauri 负责窗口、菜单和系统凭据，随包提供的 Node.js 运行工作区与 Pi Agent Core。聊天、工具审批、设置和会员页面沿用 1.3.0 的界面。

## 安装与升级

[从 T粒加油站下载 PiDash](https://t.wiselink.cc/pidash/)。自 1.4.1 起，应用启动及运行期间每六小时检查对应架构是否已有新版本，由用户选择是否前往官网下载。更早的客户端需手动安装一次。

- **Windows 10/11 x64**　双击 PiDash-1.4.2-Windows-x64-Setup.exe，安装器会检测当前用户和计算机的 WebView2 版本。已有有效版本时直接跳过。缺少时使用内置的微软 x64 完整离线包静默安装，通过复查后继续。安装器使用图形窗口，在当前用户的 %LOCALAPPDATA%\Programs\PiDash 安装，并创建开始菜单入口。也可通过 Windows「已安装的应用」卸载。升级或卸载前请先退出 PiDash。另有便携 ZIP，适用于已安装 WebView2 的电脑。Windows 自定义标题栏左侧保留侧栏开关，右侧有最小化、最大化和关闭按钮。缩放、全屏和重新加载位于「设置 → 通用 → 桌面窗口」。拖动标题栏空白处可移动窗口，双击可切换最大化。[微软 WebView2 下载页](https://developer.microsoft.com/microsoft-edge/webview2/)
- **Windows 11 ARM64**　Apple Silicon Mac 上的 ARM64 Parallels 虚拟机请使用 PiDash-1.4.2-Windows-arm64-Setup.exe。该包内置 ARM64 的 PiDash、Node.js、工作区原生依赖和微软 WebView2 离线包，同样会自动检测运行时。
- **macOS 14 或更新版本**　Apple Silicon 选择 arm64 PKG，Intel Mac 选择 x64 PKG，安装至「应用程序」。
- **桌面 Linux**　Ubuntu 24.04 或兼容发行版选择对应架构的 DEB，在下载目录运行 `sudo apt install ./PiDash-1.4.2-Linux-*.deb`（目录内只保留本机架构的包）。
- **从 1.3.0 升级**　先完全退出旧版。新版使用原会话和工作区配置目录。首次启动需重新完成一次 WiseLink 设备授权，此后从当前系统用户的钥匙串或 Windows 凭据管理器读取授权。

各平台发行包均包含 Node.js 24.22.3、Pi 1.8.0 和锁定版本的工作区组件。首次启动无需下载这些组件。会员授权、模型目录与模型请求需要联网。Windows 可执行文件未签名，Mac 应用使用本地临时签名，未做 Apple 公证。

## 会员与模型

首次打开后点「前往 t.wiselink.cc」注册、登录或开通套餐。已有有效订阅可直接点「登录并授权」，在系统浏览器确认设备后返回应用。Windows 可在「设置 → 通用 → WiseLink 会员」打开会员中心或退出账号，macOS 可使用系统「会员」菜单。

输入框右下角的「WiseLink 自动模型」提供当前订阅可用的模型。手动选择从下一条消息生效，当前会话记住该选择。启动应用、读取模型列表和选择模型均不消耗对话额度。对话沿用 WiseLink 会员网关、模型授权和服务端扣量规则。侧栏显示当前会员的周用量与月用量。

在「设置 → 模型 → WiseLink 会员」展开「查看会员模型」可核对本次登录时取得的模型目录。使用自己的 API 密钥时，在同页编辑对应提供商或添加自定义模型；这些请求由所选提供商处理。

「设置 → 插件管理」可调整子智能体、网页搜索与获取、并行工具调用数和终端限制。添加第三方插件时使用 PiDash 随附的 pnpm，安装网上的插件需要联网。云端语音功能需要单独的 DeepSeek 服务凭据。

## 本地数据

| 系统 | 会话和工作区配置 | 默认工作文件夹 |
| --- | --- | --- |
| Windows | `%APPDATA%\WiseLink Studio\Harness` | 系统「文档」下的 `WiseLink Studio` |
| macOS | `~/Library/Application Support/WiseLink Studio/Harness` | `~/Documents/WiseLink Studio` |

会话位于 Harness 目录下的 sessions 子目录。每个系统用户使用自己的数据目录。回退时退出新版并打开原版，或从迁移前的 Git 提交构建原版。

## 源码与构建

桌面入口位于 src-tauri，会员和网关逻辑位于 app。runtime/package-lock.json 固定工作区和 Pi 的 npm 依赖，src-tauri/Cargo.lock 固定原生依赖。要使用自行编译的固定版本，可运行 node tools/build-upstream.mjs，再将输出的绝对路径设置为 WLS_DSH_CLI。上游工作区使用 @deepseek-ai/dsh 0.2.3-alpha.3，许可证和版权声明随包保留。[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)

构建环境需要 Python 3.12+、Rust/Cargo、Node.js 24 和 npm。Mac 使用 Xcode Command Line Tools。在 Windows ARM64 本机打包时选用 MSVC ARM64 工具链和 aarch64-pc-windows-msvc 目标，运行 python tools/package.py --platform windows --windows-arch arm64。制作 Windows 安装 EXE 使用 Inno Setup 7，将 ISCC.exe 所在目录加入 PATH，或用环境变量 ISCC 指定编译器的完整路径。Windows 本机使用 MSVC x64 构建工具与 Windows SDK，在安装好 x86_64-pc-windows-msvc Rust 目标后运行第二条命令。按目标平台选择一条执行。

```sh
python3 tools/package.py --platform mac
python tools/package.py --platform windows
```

在 Apple Silicon Mac 交叉编译 Windows 包时，安装 Rust 的 x86_64-pc-windows-gnullvm 目标及 llvm-mingw，将 llvm-mingw 的 bin 目录加入 PATH，然后执行以下命令。

```sh
CARGO_TARGET_X86_64_PC_WINDOWS_GNULLVM_LINKER=x86_64-w64-mingw32-clang \
RC_x86_64_pc_windows_gnullvm=x86_64-w64-mingw32-windres \
python3 tools/package.py --platform windows
```

在 Mac 上交叉打包 Windows 安装 EXE 时，将 ISCC 指向可在 Windows 或 Wine 中调用 Inno Setup 7 的包装脚本。脚本需在传入的工作目录执行，并透传命令行参数和退出码。

在 Mac 上交叉构建 ARM64 时，使用 aarch64-pc-windows-gnullvm 目标，将上述两个环境变量名和工具名前缀中的 X86_64 / x86_64 分别替换为 AARCH64 / aarch64，并追加 --windows-arch arm64。

打包脚本按官方 SHA-256 清单核对 Node.js 归档，从锁文件安装对应系统的依赖，编译桌面程序，并校验生成的 ZIP。Windows 目标一并生成中文图形离线安装 EXE。仅更换安装器时，可用 `python tools/package.py --platform windows --windows-arch arm64 --installer-only` 从现有便携 ZIP 重新生成安装 EXE，x64 版将架构参数改为 x64。打包时按 Microsoft WinGet 发布清单的 SHA-256 核对所选架构的 WebView2 离线包，安装到用户电脑时全程从 EXE 读取组件。运行结果在 dist 中，包含选定平台发行包和源码包。--cache 可指定重复构建共用的下载与依赖缓存。

## 验证

```sh
node --test tests/gateway.test.cjs tests/membership.test.cjs
node tests/pi-integration.mjs /绝对路径/@deepseek-ai/dsh/lib/bin.js /绝对路径/@earendil-works/pi-agent-core/dist/index.js
```

集成检查使用本地模型响应验证 Pi 多轮对话、审批拒绝与允许、重启后续聊。1.4.0 另用一份含 253 个事件的旧会话副本验证了续聊。macOS 已对照 1.3.0 的首页和浅色、深色设置页核对布局。Windows 包已交叉构建，原生 WebView2 和桌面窗口管理仍待 Windows 实机验收。本次桌面迁移未发起生产模型调用。此前 Pi 原型的费用与能力实测另见[历史验收记录](docs/Pi执行循环原型验收.md)。
