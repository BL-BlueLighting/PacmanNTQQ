# PacmanNTQQ

> 面向 Linux QQNT 的、类似 pacman 的 Git 插件包管理器与隔离运行时。

PacmanNTQQ 在 LiteLoaderQQNT 的架构思路上重新设计：把 QQ 复制到自己的数据目录，使用独立的
`HOME` / XDG 目录运行，绝不动系统 QQ 和日常使用的 `~/.config/QQ`。插件通过 Git 安装、更新和
回滚，安装后默认禁用，必须手动启用。运行时提供 TypeScript API，主进程、preload 和渲染进程都
可以被插件完全控制，并支持注入 CSS、DOM、iframe 和独立沙箱网页窗口。

> [!WARNING]
> 修改 QQ 客户端可能违反腾讯的服务条款，也可能触发风控、设备下线或账号限制。请使用小号测试。
> PacmanNTQQ 不是腾讯官方项目，也不提供绕过 QQ 安全检测、反作弊或账号封禁保证。所谓“反检测”
> 在本项目中仅指减少系统污染、隔离用户目录、清理调试参数等**降低痕迹**的工程措施。

## 功能概览

- **独立 QQ 主机**：把 `/opt/QQ` 等干净安装复制到 `$XDG_DATA_HOME/pacmanntqq/qq`，只修改托管副本。
- **完全隔离的配置**：托管 QQ 使用自己的 `HOME`、`XDG_CONFIG_HOME`、`XDG_CACHE_HOME`、
  `XDG_DATA_HOME`、`XDG_STATE_HOME`、临时目录和 Electron profile。
- **Git 包管理器 `pacntqq`**：`sync / search / install / update / remove`，每个插件都是一个带
  commit 记录的 Git 工作区；本地目录会做 Git 快照。
- **可配置插件源**：默认内置源为本仓库的 `plugins.json`（GitHub raw），也可以添加任意
  `plugins.json` URL 或本地路径；后添加的源覆盖同名插件。
- **插件默认禁用**：安装、更新都不会执行插件代码；只有 `pacntqq enable` 后的下一次启动才加载。
- **完整 TypeScript 插件 API**：main（Node/Electron 全权限）、preload、renderer（QQ 主世界 DOM）
  三层上下文，支持任意注入与页面创建。
- **隐私守卫与自动禁用**：原生 `LD_PRELOAD` 守卫拦截并上报 QQ 对真实用户目录的读取；检测到
  越界读取时，PacmanNTQQ 立即禁用本次会话的插件、持久化隐私锁并提示用户，默认退出 QQ。
- **OneBot v11 插件**：内置 `onebotv11` 插件，在 QQ 设置页添加 PacmanNTQQ navtab，并提供 HTTP /
  WebSocket 的正向、反向连接、认证 Key、媒体/富消息、申请与群通知事件，以及 QQ 原始透传。

## 环境要求

- Linux x86_64/aarch64，Node.js >= 20，git。
- 官方 Linux QQ 安装（当前主要针对 `/opt/QQ` 的 Electron 版本）。
- C 编译器（`cc`/`gcc`/`clang`），用于构建隐私守卫；没有编译器时 `pacntqq run` 会拒绝启动
  插件（可通过配置显式关闭守卫，不建议）。
- Wayland/X11、DBus、桌面门户按你的发行版正常配置。

## 安装与快速开始

从源码安装：

```bash
git clone https://github.com/<your-account>/PacmanNTQQ.git
cd PacmanNTQQ
npm install
npm run build
npm link            # 或 npm install -g .
```

初始化托管 QQ（会复制几百 MiB，不会触碰 `/opt/QQ` 和 `~/.config/QQ`）：

```bash
pacntqq init --qq /opt/QQ
pacntqq doctor
```

安装并启用 OneBot v11 插件：

```bash
pacntqq search
pacntqq install onebotv11 --yes
pacntqq enable onebotv11
pacntqq run
```

首次启动是全新的 QQ 数据目录，需要重新登录。登录后打开 QQ 设置，左侧会出现 **PacmanNTQQ**：
页面会显示 PacmanNTQQ/QQ/OneBot 运行状态，并可配置 HTTP、WebSocket、反向连接和认证 Key。默认
HTTP API 为 `http://127.0.0.1:3000`，WebSocket 为 `ws://127.0.0.1:3001`。

日常 QQ 仍可照常从系统菜单启动，两者互不影响。

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `pacntqq init [--qq PATH] [--force]` | 复制 QQ、安装 loader、编译隐私守卫、同步源 |
| `pacntqq run [-q] [-- <QQ 参数>]` | 启动托管 QQ |
| `pacntqq status [--json]` | 主机、loader、插件、隐私锁状态 |
| `pacntqq doctor [--json]` | 全面诊断（含原生守卫自测） |
| `pacntqq list [--enabled/--disabled]` | 列出已安装插件 |
| `pacntqq search [QUERY] [--refresh]` | 搜索所有已配置源，`*` 表示已安装 |
| `pacntqq info PLUGIN` | 查看源信息、安装状态和 commit |
| `pacntqq install PLUGIN... [--source ID] [--ref REF] [--refresh]` | 从源/Git URL/本地路径安装（默认禁用） |
| `pacntqq remove PLUGIN... [--purge]` | 卸载插件，`--purge` 同时删除插件数据 |
| `pacntqq enable PLUGIN...` / `disable PLUGIN...` | 启用/禁用插件，下次启动生效 |
| `pacntqq update [PLUGIN...] [--offline] [--force]` | 按源版本/tag 或远端分支更新，保留启用状态 |
| `pacntqq sync` | 拉取全部插件源 |
| `pacntqq source add ID LOCATION [--name NAME]` | 添加插件源（URL/本地路径/`builtin`） |
| `pacntqq source list/remove ID` | 管理插件源 |
| `pacntqq privacy status/events/unlock` | 查看或解除隐私锁 |
| `pacntqq where` | 打印当前数据目录 |

全局参数：`--root DIR`、`--yes`、`--json`。给 QQ 传参数请使用 `--`，例如
`pacntqq run -- --enable-features=...`。程序退出码 `86` 表示隐私违规自动禁用，`87` 表示隐私
守卫无法启动。

## plugins.json 格式

默认内置源指向本仓库内的 [`plugins.json`](plugins.json)：

```text
https://raw.githubusercontent.com/BL-BlueLighting/PacmanNTQQ/main/plugins.json
```

该索引当前内容：

```json
{
    "onebotv11": {
        "Name": "OneBot v11",
        "Version": "1.1.0",
        "Description": "Expose QQNT to bot frameworks through OneBot v11 HTTP and WebSocket transports, with a PacmanNTQQ settings panel.",
        "Author": "PacmanNTQQ",
        "RepoLink": "https://github.com/BL-BlueLighting/PacmanNTQQ.git",
        "Path": "examples/plugins/onebotv11",
        "Ref": "main"
    }
}
```

`RepoLink` 应指向插件 Git 仓库；`Path` 用于 monorepo 中的子目录，`Ref` 可指定分支/tag/commit。
本地非 Git 目录在安装时会自动初始化为 Git 快照。可选扩展字段：`Homepage`、`License`。

离线或使用镜像时，可通过环境变量覆盖内置源地址：

```bash
PACNTQQ_OFFICIAL_INDEX=/path/to/plugins.json pacntqq sync
```

或者删除内置 `official` 源后，用 `pacntqq source add` 添加自己的索引。

安装规则：

1. 索引 `Version` 优先匹配 Git tag（`v1.0.0` 或 `1.0.0`）。
2. 没有匹配 tag 时安装仓库 HEAD 并给出警告。
3. 插件清单缺失、slug 不匹配、注入文件不存在、未声明 Linux 支持时拒绝安装。
4. 不执行 `npm install`、构建脚本或 Git hook；插件必须自带构建产物。
5. 所有插件安装后 `enabled: false`。
6. 非 Git 本地目录会变成 Git 快照；快照安装无法用 `pacntqq update` 增量更新，需重新安装。

添加社区源：

```bash
pacntqq source add community https://example.org/pacman-plugins.json
pacntqq sync
pacntqq search --refresh
```

后添加的源排在后面，同名插件由后面的源覆盖；`source list` 可查看缓存时间与条目数。

## 配置

`config.json` 由 `pacntqq init` 生成，可手动编辑（修改后无需同步）：

```json
{
    "schemaVersion": 1,
    "qqSource": "/opt/QQ",
    "privacy": {
        "monitor": true,
        "block": true,
        "exitOnViolation": true,
        "allowedPaths": ["/home/you/Downloads"]
    },
    "launch": {
        "extraArgs": [],
        "env": {},
        "disableCrashReporter": true,
        "stripDebugFlags": true
    },
    "sources": [
        {
            "id": "official",
            "name": "PacmanNTQQ Official",
            "location": "https://raw.githubusercontent.com/BL-BlueLighting/PacmanNTQQ/main/plugins.json"
        }
    ]
}
```

- `allowedPaths` 必须位于真实 HOME 之下；`/`、HOME 本身及其祖先会被拒绝。
- `block=false` 只记录不拦截；`monitor=false` 完全关闭守卫（不建议）。
- `launch.env` 不能覆盖 HOME/XDG/TMPDIR/LD_PRELOAD/调试变量等受保护项。
- `exitOnViolation=false` 时违规后插件卸载并锁定本次会话，但 QQ 继续运行；下一次启动仍会因锁被拒绝。
- `extraArgs` 会先经过 inspector/remote-debugging 参数清洗。

## 插件 manifest.json

```json
{
    "apiVersion": "1.0",
    "slug": "my-plugin",
    "name": "My Plugin",
    "version": "1.2.0",
    "description": "Does something useful",
    "author": "you",
    "platform": ["linux"],
    "dependencies": ["other-plugin"],
    "injects": {
        "main": "dist/main.cjs",
        "preload": "dist/preload.cjs",
        "renderer": "dist/renderer.js"
    }
}
```

- `main`/`preload` 必须是 CommonJS，`renderer` 是 ESM。
- 至少需要一个 `injects` 入口。
- 依赖关系按拓扑顺序加载；启用插件前必须手动启用其依赖。
- 完整 API 见 [docs/API.md](docs/API.md)；OneBot v11 插件见
  [examples/plugins/onebotv11](examples/plugins/onebotv11)。

## OneBot v11 插件

`onebotv11` 在 QQ 设置页添加 **PacmanNTQQ** navtab，页面顶部明确显示 PacmanNTQQ 正在运行，
并展示 QQ 登录阶段、Bot QQ、传输端点、连接数、事件数等状态。

支持：

- **HTTP 正向**：Bot 框架调用 `POST http://127.0.0.1:3000` OneBot API；
- **WebSocket 正向**：Bot 框架连接 `ws://127.0.0.1:3001`；
- **WebSocket 反向**：插件主动连接 Bot 框架并自动重连；
- **HTTP 反向**：事件 POST 到 Bot 框架，支持 Bearer Key 和 HMAC-SHA1 签名；
- **媒体与富消息**：发送图片/文件/商城表情，入站解析图片、文件、语音、视频、回复、合并转发、
  ark、Markdown 等，未识别元素以 `qq` 原始段透传；
- **事件与动作补全**：好友/群申请、管理员变更、成员增减、群文件上传、申请处理、群信息查询与
  管理等；
- **原始透传**：可选用 `emitRawEvents` 输出完整 QQ 原始消息，通过 `qq_send_raw_msg`、
  `qq_call`、`qq_services` 直接调用 QQ wrapper 元素与服务；
- 统一 **认证 Key**、心跳、生命周期事件，以及常用消息/查询/群管理 API。

设置页中可实时修改认证 Key、Host/Port、反向 URL、心跳间隔和原始事件上报，保存后立即生效。
详细配置、支持的动作、媒体格式与原始透传约定见
[插件 README](examples/plugins/onebotv11/README.md)。

> 插件实现的是常用 OneBot v11 子集加 QQ 原始透传兜底，不是 NapCat 的完整替代品；语音/视频/
> 合并转发的标准发送仍依赖原始元素。它依赖 QQ wrapper 内部接口，QQ 客户端升级可能导致需要适配。

## 隔离与“反检测”

托管 QQ 的启动方式：

- 复制整个 QQ 安装到数据目录，只修改副本的 `resources/app/package.json` 入口。
- 使用独立 `HOME=$DATA_ROOT/qq-home`，并将 XDG 配置/缓存/数据/状态、`TMPDIR`、Electron
  `--user-data-dir` 全部指向数据目录。
- 启动前移除 `NODE_OPTIONS`、`ELECTRON_RUN_AS_NODE`、调试/日志变量和 `--inspect`、
  `--remote-debugging-*` 等参数，默认关闭 crash reporter/breakpad。
- loader 位于托管副本内部，不监听 TCP 端口；渲染进程只通过 Electron IPC 通信。
- 不修改系统 QQ 文件，不写入日常 `~/.config/QQ`，不注册系统服务。

这些措施减少对系统的影响和显眼的调试面，但**不能保证** QQ 不发现被修改的客户端。请勿把
PacmanNTQQ 当作反检测/反封禁工具。

## 隐私守卫与自动禁用

`pacntqq init` 会从 [`native/guard.c`](native/guard.c) 编译 `libqqguard.so`，由 `pacntqq run`
通过 `LD_PRELOAD` 注入整个 QQ 进程树：

- 拦截 libc 的 `open/openat/fopen/opendir` 等读路径调用；
- 只监视**真实用户 HOME**，放行 `/usr`、`/etc` 等系统路径，以及托管 QQ、插件代码/数据、
  runtime/守卫等 loader 必需的受管子目录；PacmanNTQQ 的 config/state/日志/源缓存不在放行范围内；
- 默认直接拒绝越界读取（`block=true`），并把路径、PID、调用写入 `guard/events.jsonl`；
- 运行时另有 `/proc/<pid>/fd` 看门狗，补充检查长期打开的句柄；
- 守卫无法初始化时 loader **fail-closed**，不加载插件并拒绝启动。

一旦检测到越界读取：

1. 写入 `privacy-lock.json`；
2. 立即停止调用插件钩子、广播 renderer shutdown、关闭插件页面、卸载插件；
3. 弹出提示，默认退出 QQ（退出码 86）；
4. 之后 `pacntqq run` 会拒绝启动，直到执行 `pacntqq privacy unlock`；
5. `unlock` 会归档证据并禁用所有插件，要求逐一手动重新启用。

可以通过 `config.json` 的 `privacy.allowedPaths` 增加例外（必须是**真实 HOME 下的严格子路径**），
或设置 `privacy.monitor=false` 关闭守卫。**这些操作会削弱保护**，请只对明确可信的路径使用。

> [!NOTE]
> 这是严格的“默认拒绝”策略：从 HOME 里选择文件发送、读取用户字体/主题、X11 的
> `~/.Xauthority` 等行为都可能被拦截并触发自动禁用。若你确实需要 QQ 访问某个目录（例如
> `~/Downloads`），请把它加入 `privacy.allowedPaths`；否则可依赖桌面门户/系统字体等隔离路径。
> 隔离的 HOME 也可能影响 X11 认证或音频凭据，必要时请只在 `launch.env` 中提供沙箱内副本。

### 守卫的局限

- 这是 best-effort 的文件读取拦截，不是系统级沙箱。绕过 libc 的原始 syscall、静态链接程序、
  内存映射等路径可能无法完整覆盖；`/proc` 看门狗也存在轮询窗口。
- 不监控 HOME 之外的系统目录，也不检查纯元数据查询（如 `stat`）。
- 插件本身也在同一受监控进程树中；插件越界读取同样会触发自动禁用。
- `allowedPaths` 和你自行关闭监控会改变策略。
- 托管 QQ 与日常 QQ 相互隔离，但网络侧的行为/账号风险仍由 QQ 决定。

如果你需要强隔离，建议额外使用独立系统用户、容器/虚拟机或桌面门户进行文件交换。PacmanNTQQ
本身不提供面向恶意客户端的强制安全边界。

## 数据目录

默认 `$XDG_DATA_HOME/pacmanntqq`（通常是 `~/.local/share/pacmanntqq`）：

```text
config.json              PacmanNTQQ 配置（源、隐私、启动参数）
state.json               已安装插件、commit、启用状态、主机版本
privacy-lock.json        隐私违规锁（存在即拒绝启动）
plugins/<slug>/          插件 Git 工作区
plugin-data/<slug>/      插件可写数据；config.json 为插件配置
qq/                      托管 QQ 完整副本（已安装 loader）
qq-home/                 托管 QQ 的隔离 HOME/XDG/profile
qq-data/                 Electron user-data 目录
guard/libqqguard.so      原生隐私守卫
guard/guard.conf         每次启动重新生成的守卫策略
guard/events.jsonl       最近一次启动的守卫事件
run/runtime.json         每次启动的插件快照
logs/                    隐私事件归档等
```

`pacntqq init --force` 会重建托管 QQ，保留 `plugins/`、`plugin-data/`、`config.json` 与
`state.json`。日常 QQ 完全不受影响。

## 开发

```bash
npm install
npm run typecheck
npm test          # 构建后运行单元 + 集成测试
npm run test:unit
npm run dev -- --help
```

测试使用伪造的 QQ 目录、mock Electron、mock QQ 会话和隔离的临时 HOME，不会登录真实 QQ。
覆盖 OneBot HTTP/WS 正向/反向传输、认证、HMAC、消息转换、媒体/原始元素发送、申请与群通知事件、
动作分发与设置页 navtab。若系统安装了
Electron 与 Xvfb，还会在虚拟显示器中运行真实 Electron 注入测试（preload bridge、renderer 插件、
自定义协议和插件 IPC）；否则该测试自动跳过。原生守卫有独立自测（见 `pacntqq doctor` 与
`tests/integration/guard.test.ts`）。

更多文档：

- [插件 API](docs/API.md)
- [架构与安全说明](docs/ARCHITECTURE.md)

## 许可

MIT。loader 架构参考了 MIT 许可的 [LiteLoaderQQNT](https://github.com/LiteLoaderQQNT/LiteLoaderQQNT)，
第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。QQ、LiteLoaderQQNT 及相关商标
归各自权利人所有。PacmanNTQQ 与腾讯、LiteLoaderQQNT 项目无隶属关系。
