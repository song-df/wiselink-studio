# WiseLink Studio

面向 Apple Silicon Mac（含 M5）和 Windows x64 的个人桌面工作台。Electron 窗口运行本机 DeepSeek Harness 的 Web 界面，沿用原版会话、文件工作区、历史记录和工具审批。每个操作系统用户拥有独立的会话和授权。

## 使用

Mac 解压后将 WiseLink Studio.app 拖入“应用程序”，双击打开。Windows 10/11 x64 请完整解压，双击 WiseLink Studio.exe。首次启动时，图形窗口显示 Node.js 下载进度以及桌面组件和 Pi 核心的安装阶段。原先通过 Start.cmd 下载的完整组件也会自动复用。当前两个发行包都是未签名的联网启动包。首次安装从 Node.js、npm 和 Electron 的发布源下载运行组件，后续复用本机缓存。Mac 的 Gatekeeper 或 Windows 的组织策略可能要求管理员批准此本地构建。

首次打开后点击「前往 t.wiselink.cc」完成注册或登录。在平台输入会员兑换码，或购买已有的 Claude Plus、Pro 套餐。已开通月付或年付的账号可直接授权。返回应用点击「登录并授权」，在系统浏览器确认设备即可进入工作区。会员开通与设备确认是两个步骤。已授权设备可直接点「已开通，检查会员」。首次进入 Harness 时按提示选择工作区。

## 会员与模型接入

进入工作区后，点击输入框右下角的「WiseLink 自动模型」，再点「模型」，即可搜索并选择当前订阅可用的 Claude 模型。指定模型从下一条消息生效，当前会话会记住选择。选中的模型额度不足时，本轮停止。要换模型，可以重新打开同一菜单。

客户端启动时用当前账号的短期票据读取平台模型目录。启动、查看列表和选择模型均不消耗对话额度。自动模式优先使用目录中的 Haiku。只有平台在转发前判定当前模型的请求超过可用额度时，才尝试账号获准使用的其他 Claude 模型。对话标题取自首条消息，可手动重命名。

已登录设备在系统用户加密存储中保存会员刷新凭证。在「会员」菜单可打开会员中心或退出账号。登录过期时可重新授权。旧版设备 Key 不参与会员验证。设备上的会话文件仍由该操作系统用户保管。两种启动包都需要联网，授权与到期时间以平台记录为准。

## Pi 执行核心

WiseLink Studio 1.3.0 使用 Pi Agent Core 1.8.0 执行对话与工具调用。启动器自动准备 Pi，Mac 和 Windows 使用同一入口逻辑。现有工作区界面、工具审批和历史由固定版本的 Harness 提供，模型请求通过 WiseLink 会员网关。实测结果见[验收记录](docs/Pi执行循环原型验收.md)。

## 源码与构建

自有部分包括桌面外壳、会员模型目录、模型路由、会员登录及会话刷新、回环网关和两个平台的启动器。默认分发运行时使用官方 npm 包 @deepseek-ai/dsh 0.2.3-alpha.3。完整上游代码在构建时获取，固定在官方提交 841f76d3c51966375ebed9b25512ebce4ac02079。官方仓库 https://github.com/deepseek-ai/deepseek-harness ，许可证 MIT。上游版权和第三方声明随上游源码保留。

在已安装 Git、Node.js 24.22.3、Corepack 及上游平台编译工具的机器上，可从原仓库编译。以下脚本校验提交、修改原版 Web 入口和应用清单，然后使用上游锁文件编译。将命令最后打印的 WLS_DSH_CLI 作为绝对路径注入启动器，即可用自行编译版本运行工作台。首次准备启动组件仍会安装固定版本的 npm 运行时。

```sh
node tools/build-upstream.mjs
node --test tests/gateway.test.cjs tests/membership.test.cjs
python tools/package.py
```

打包脚本需要 Python 3.9+ 和 Go 1.23+，Go 用于编译 Windows x64 图形启动器。运行 python3 tools/package.py --skip-mac 可只更新 Windows 包和源码包。Mac 应用和压缩包在项目内的 dist 目录生成。启动包内无需 Python。Mac 的系统用户数据和会话位于 ~/Library/Application Support/WiseLink Studio；Windows 的会话位于 %APPDATA%\WiseLink Studio，运行时缓存位于 %LOCALAPPDATA%\WiseLink Studio。两端各自保留历史。

## 验证范围

Mac 版已通过正式启动器验证生产设备授权、Plus 权益和模型目录。1.1.1 的验收账号在极简模式收到生产 Claude 的回复 `OK`。1.2.0 的标准模式已在本机隔离工作区验证模型列表、手动选模、流式回复及额度不足提示。Windows x64 已校验 GUI 可执行文件、从官方源下载并解压 Node.js、复用已有缓存。桌面组件和 Pi 的安装阶段提示已通过模拟启动验证，新版图形启动器尚待 Windows 实机验收。
