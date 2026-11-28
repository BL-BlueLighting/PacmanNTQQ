# 架构与安全说明

## 总览

```text
                    ┌─────────────────────────────────────────────┐
                    │                 pacntqq CLI                 │
                    │ config/state · sources · git · host · lock  │
                    └───────────────┬─────────────────────────────┘
                                    │ copies / patches / writes
                                    ▼
┌─────────────────────────────── DATA ROOT ───────────────────────────────┐
│ qq/            hosted QQ copy + loader (resources/app/pacntqq)           │
│ qq-home/       isolated HOME/XDG + Electron profile/data                 │
│ plugins/       git checkouts (disabled by default)                       │
│ plugin-data/   per-plugin JSON and files                                 │
│ guard/         libqqguard.so + guard.conf + events.jsonl                 │
│ run/           runtime.json (launch snapshot) + launch lock              │
│ state.json config.json privacy-lock.json                                 │
└───────────────────────────────────┬──────────────────────────────────────┘
                                    │ exec with isolated env + LD_PRELOAD
                                    ▼
                    ┌──────────────────────────────────┐
                    │             QQ (hosted)          │
                    │  package.json → bootstrap.cjs    │
                    │   → loader/main.cjs              │
                    │     · privacy preflight          │
                    │     · Electron BrowserWindow hook│
                    │     · main plugins               │
                    │     · require(original QQ main)  │
                    │   → preload.cjs → renderer boot  │
                    │   → renderer plugins (main world)│
                    └──────────────────────────────────┘
```

PacmanNTQQ **不修改** `/opt/QQ`、`~/.config/QQ` 或系统服务。每次运行都从数据目录启动托管副本，
所有状态位于 `$XDG_DATA_HOME/pacmanntqq`（可用 `--root` 覆盖）。

## 主要模块

| 模块 | 职责 |
| --- | --- |
| `src/cli` | 命令、提示、表格/JSON 输出、统一错误处理 |
| `src/core/config.ts` | 配置归一化、源增删 |
| `src/core/sources.ts` | 内置/URL/本地 `plugins.json` 拉取、缓存、合并、冲突覆盖 |
| `src/core/index-file.ts` | 索引字段校验、RepoLink/Path 安全检查 |
| `src/core/git.ts` | Git 命令封装、ref/URL 校验、clone/fetch/tag/resolve |
| `src/core/plugin-manager.ts` | 安装/快照/版本 checkout/依赖/启用/卸载/更新 |
| `src/core/host.ts` | QQ 发现、复制、loader 注入、原生守卫编译 |
| `src/core/runner.ts` | 启动快照、隔离环境、守卫策略、子进程与锁 |
| `src/core/privacy.ts` | 锁读写、守卫策略、事件解析 |
| `src/core/doctor.ts` | 自检与原生守卫自测 |
| `src/runtime/main.ts` | loader 入口、隐私 preflight、违规处理、启动原 QQ |
| `src/runtime/electron-hook.ts` | `Module._load("electron")` 与 `BrowserWindow` 代理、preload 注入 |
| `src/runtime/plugin-runtime.ts` | main 插件上下文与生命周期、自动卸载 |
| `src/runtime/preload.ts` | bridge、preload 插件、renderer 启动注入 |
| `src/runtime/renderer.ts` | 主世界 boot、DOM/CSS/iframe/页面 API、Vue 观察器 |
| `src/runtime/protocol.ts` | `pacntqq://` 资源服务（loader/plugin 白名单） |
| `native/guard.c` | `LD_PRELOAD` 读取拦截、阻断和事件日志 |
| `examples/plugins/onebotv11` | 设置页 navtab、OneBot v11 传输/动作、QQ wrapper 会话适配 |

## 托管 QQ 安装

1. 自动查找干净 QQ（`--qq`、`PACNTQQ_QQ_PATH`、`/opt/QQ`、`which qq/linuxqq`）。
2. 校验 `qq` 可执行文件、`resources/app/package.json`、`application.asar`。
3. 复制到暂存目录；优先使用 `cp --reflink=auto`，失败回退 Node 递归复制。
4. 向副本注入：
   - `resources/app/pacntqq/bootstrap.cjs`；
   - `resources/app/pacntqq/loader/{main.cjs,preload.cjs,renderer.mjs}`；
   - `resources/app/pacntqq/host.json`（数据根、原始 main、版本）。
5. 只修改副本的 `resources/app/package.json.main` 为 `./pacntqq/bootstrap.cjs`。
6. 原子替换旧托管副本；失败时恢复备份。
7. 编译 `native/guard.c` 为数据目录内的 `libqqguard.so`。

`pacntqq run` 每次都会重新写入 loader 文件并修复入口，因此升级 PacmanNTQQ 后直接运行即可；
升级 QQ 本身请重新执行 `pacntqq init --force`，插件与数据保持不变。

## 启动时序

1. QQ 加载 `bootstrap.cjs` → `loader/main.cjs`。
2. 读取 `host.json` 和 `run/runtime.json`。
3. 若隐私锁存在、runtime 配置损坏：不安装任何 hook，直接加载原 QQ main（安全回退）。
4. 如启用监控：
   - 读取守卫事件日志，确认守卫写入的 `ready`；
   - 若已有违规事件：写锁、提示、退出；
   - 若守卫未就绪：fail-closed，提示用户，退出（退出码 87），不加载插件。
5. 清理调试环境/参数，安装 Electron hook：
   - 代理后续的 `require("electron")`，包装 `BrowserWindow`；
   - 为窗口 session 注册 `pacntqq://` 协议处理器与 preload；
   - 打补丁以向 session/webContents 追加 loader preload；
   - 注入 renderer 启动代码（preload 失败时的兜底）。
6. 加载已启用 main 插件（拓扑排序、逐插件错误隔离）。
7. 启动隐私事件监控（日志 tail + `/proc` fd 看门狗）。
8. 加载 QQ 原始 `main`，设置 `global.launcher.installPathPkgJson.main` 兼容 shim。
9. preload 读取 main 提供的 bootstrap 配置：
   - 暴露 `window.__pacntqq` IPC bridge；
   - 通过 `contextBridge.executeInMainWorld` 导入 `pacntqq://loader/renderer.mjs`；
   - 加载 preload 插件。
10. renderer 等待 DOM ready，按拓扑加载 renderer 插件。

### Preload 注入策略

Electron 不同版本对额外 preload 的支持方式不同，loader 同时使用：

- 新 Electron 的 `session.registerPreloadScript()`；
- 旧 Electron 的 `session.setPreloads/getPreloads`；
- 补丁 `session.getPreloadScripts()`；
- 补丁 `webContents._getPreloadPaths()`；
- main 进程的 `dom-ready` `executeJavaScript` 兜底导入 renderer。

只要其中一条生效，UI 注入即可工作；bridge 依赖 preload，若 preload 完全不可用，renderer 插件仍会
加载，但 `bridgeAvailable` 为 false，IPC/页面 API 会报错。受限 sandbox renderer 中 loader 自身的
preload 仍可暴露 bridge 并启动 renderer（其只依赖 `electron`），但 preload 插件对任意文件的
`require()` 会被 Electron 拒绝并逐插件跳过。

自定义协议已注册为 `standard/secure/bypassCSP/supportFetchAPI/corsEnabled/stream`，只服务：

- `pacntqq://loader/*` → loader 目录；
- `pacntqq://plugin/<slug>/*` → 当前 runtime 中已启用插件目录。

路径解析拒绝 `..`、空字节、绝对路径和逃逸的符号链接。

## Git 包模型

- 每个插件安装点是独立 Git 工作区；本地非 Git 目录会复制后 `git init` 并创建快照 commit。
- 索引 `Version` 优先匹配 `v<version>` 或 `<version>` tag；无 tag 时安装默认分支 HEAD 并警告。
- `update` 使用 `git fetch --tags` 后 checkout 新 tag；无 tag 时使用记录的远端分支。
- 有本地修改时拒绝更新，除非 `--force`；更新后重新校验 manifest/注入文件，失败则 `reset --hard`
  回滚旧 commit。
- 删除插件默认保留 `plugin-data/`，`--purge` 才删除。
- 不执行 npm 安装、构建脚本、Git hook 或子模块；插件必须提供构建后的代码。

插件安装后始终 `enabled=false`。`runtime.json` 在启动时生成并冻结本次启用的插件集合；运行期间
enable/disable 不影响当前实例。

## 隐私守卫

### 用户态策略

- 真实用户 HOME 之外的系统路径不监控。
- 只放行 loader 必需的受管子目录（托管 QQ、QQ 隔离 HOME/data、plugins、plugin-data、run、guard）；
  PacmanNTQQ 的 config/state/cache/logs 不属于 QQ 数据，不在放行列表内。
- 可通过 `privacy.allowedPaths` 添加额外例外；`/` 和真实 HOME 本身会被拒绝。
- `block` 控制是否拒绝越界读取；`monitor=false` 完全关闭监控（显式降低保护）。

### 原生 `LD_PRELOAD`

`guard.c` 在构造函数中读取同目录 `guard.conf`，通过 `dladdr` 定位自身，使用裸 syscall 读取配置和
写事件，避免递归。初始化完成后 interposer 覆盖：

- `open/open64/openat/openat64` 及其 fortify 变体；
- `fopen/fopen64/freopen/freopen64/opendir`。

对于可读打开：

1. 解析绝对路径（`openat` 通过 `/proc/self/fd`），做词法归一化；
2. 若路径位于 `home` 下且不属于允许根：写一条 JSONL 事件并返回 `EACCES`（`block=1`）；
3. 每进程最多记录 512 条事件，防止日志洪水。

符号链接会被词法路径判断而不是 realpath 解析，因此守卫不会为了解析链接去读取更多用户文件；
这是刻意的取舍。非 libc 的直接 syscall、静态链接、`mmap` 已打开 fd 等路径无法被完全覆盖。

每个 QQ 进程（主进程、utility/child）都继承 `LD_PRELOAD`，守卫各自写同一事件文件。事件写入使用
`O_APPEND` + 单次 `write`，读取端容忍不完整行。

### 运行时监控

main loader 在加载任何插件之前：

- 预检事件日志里是否有 `ready`（必要）或已发生的违规；
- 启动 250ms 轮询读取新增行；
- 启动 2s 的 `/proc` 看门狗，跟踪 QQ 进程树（含历史后代），检查打开的 fd 与 `/proc/<pid>/fdinfo`
  访问模式，发现 HOME 内非允许根的读句柄时同样触发。

如果事件日志消失，也按 fail-closed 处理。

### 违规处理

```text
read blocked + reported
        │
        ▼
PrivacyMonitor → write privacy-lock.json
        │
        ▼
MainPluginRuntime.shutdownForPrivacy
  · renderer broadcast "$shutdown"
  · module.onPrivacyViolation
  · module.onUnload + cleanup
  · close plugin pages
        │
        ▼
dialog prompt
        │
        ├─ exitOnViolation=true → app.exit(86)
        └─ false → QQ 继续，但插件已全部卸载且本会话锁定
```

之后 CLI 的 `pacntqq run` 会因锁存在而拒绝启动。`pacntqq privacy unlock` 会归档事件日志、删除锁，
并**禁用所有插件**，再要求用户逐个手动启用。

### 这层保护是什么、不是什么

是：对 QQ 读取真实 HOME 内容的运行时行为检测与阻断；隔离 HOME 使很多访问自然无处可去；故障时
fail-closed。

不是：内核沙箱、对抗恶意 QQ 的强制隔离、对绕过 libc 的完整覆盖、网络行为审查，或 QQ 风控规避。
需要更强隔离时请使用独立用户/容器/VM。

## 环境与反检测取舍

启动环境：

```text
HOME=$ROOT/qq-home
XDG_CONFIG_HOME=$HOME/.config
XDG_DATA_HOME=$HOME/.local/share
XDG_CACHE_HOME=$HOME/.cache
XDG_STATE_HOME=$HOME/.local/state
TMPDIR=$ROOT/qq-tmp
--user-data-dir=$ROOT/qq-data
```

清理：

- `NODE_OPTIONS`、`ELECTRON_RUN_AS_NODE`、`ELECTRON_ENABLE_LOGGING` 等注入/调试变量；
- `PACNTQQ_*` 环境变量；
- 用户传入的 inspector/remote-debugging 参数；
- 默认关闭 crash reporter/breakpad；
- `XDG_DATA_DIRS` / `XDG_CONFIG_DIRS` / `PATH` 中属于真实 HOME 的条目；
- `PULSE_COOKIE`、`GTK*_RC_FILES`、`FONTCONFIG_*` 等显式指向真实 HOME 的桌面变量；
- `NODE_PATH`、`PYTHONPATH`、`PERL5LIB`、`RUBYLIB` 等用户代码注入路径。

不做的：

- 不伪造 QQ 版本、UA、签名或网络请求；
- 不绕过 QQ 完整性校验/安全检测；
- 不隐藏账号/设备风险。

因此“反检测”只代表更小的系统足迹和更干净的启动环境，不代表不可检测。

## 失败与恢复

- runtime 配置损坏/缺失 → 不装 hook，启动原 QQ。
- 隐私守卫缺失/加载失败 → 拒绝启动（退出码 87），用户可安装编译器修复或显式关闭监控。
- 启动锁存在且 PID 存活 → 拒绝第二个实例；PID 死亡时自动清理。
- 更新校验失败 → Git reset 回滚。
- 托管 QQ 损坏 → `pacntqq init --force`，插件/数据/config 保留。
- 隐私锁 → `pacntqq privacy status` / `unlock`。
- 所有数据均在单个数据根下，可整体备份或迁移后重新 init。

## 测试

- 单元测试覆盖索引/manifest/配置/git/依赖/隐私解析。
- 集成测试使用伪造 QQ 目录，验证初始化、安装、启用、更新、卸载和隐私锁。
- Electron loader 用 mock Electron 启动真实 loader，验证 preload 注入、插件加载、隐私守卫配合
  自动禁用（退出码 86）。
- 在安装有 Electron + Xvfb 的环境中，额外用真实 Electron 在虚拟显示器里验证 preload bridge、
  preload/renderer 插件、自定义协议与 IPC；不启动或登录真实 QQ。
- 原生守卫医生自测在临时 HOME 中运行 `/bin/cat`，验证阻断与事件上报，不读取真实用户文件。


## OneBot v11 插件

`examples/plugins/onebotv11` 是内置插件，也是设置页面来源：

- renderer 侧监听 `.setting-tab .nav-bar`/`.setting-main__content`，注入 PacmanNTQQ navtab，
  展示 PacmanNTQQ、QQ、OneBot 状态，并通过主进程 IPC 读写插件配置；
- 主进程在 QQ 原始 main 加载之前 hook `process.dlopen`，捕获 QQ 的 `wrapper.node` 会话和
  `NodeIKernelLoginService`，等待登录后注册消息 listener；
- `OneBotCore` 管理事件、心跳、生命周期和动作注册表；
- 四个传输：HTTP 正向 API、WebSocket 正向服务、WebSocket 反向客户端、HTTP 反向 webhook；
- 认证 Key 统一用于入站 HTTP/WS 与反向连接，反向 HTTP 可附加 HMAC-SHA1。

QQ wrapper 的消息/服务接口是运行时私有接口；适配层使用可选方法和逐个动作的错误隔离，
QQ 版本变化时可能在 UI 中显示为某传输/动作不可用，而不会让 PacmanNTQQ loader 本身崩溃。
