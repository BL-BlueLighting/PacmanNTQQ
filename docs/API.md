# PacmanNTQQ 插件 API

API 版本：**1.0**（`manifest.json` 的 `apiVersion` 必须匹配 `1.x`）。

PacmanNTQQ 的插件是**完全可信代码**：main 和 preload 插件拥有完整 Node.js/Electron 权限，
renderer 插件直接运行在 QQ 的主世界中。所谓 API 主要是生命周期、隔离式 IPC、配置存储和 UI
注入工具；你随时可以绕过它们直接使用 `require("electron")`、`require("node:fs")` 或修改 DOM。

因此：

- 只安装你信任其源码和发布者的插件；
- 插件安装后默认禁用，启用即代表你接受其全部行为；
- QQ 更新后内部结构可能变化，直接修改私有对象属于插件自己的兼容性责任。

## 插件的三个入口

`manifest.json` 中按需声明：

```json
{
    "apiVersion": "1.0",
    "slug": "example",
    "name": "Example",
    "version": "1.0.0",
    "platform": ["linux"],
    "injects": {
        "main": "dist/main.cjs",
        "preload": "dist/preload.cjs",
        "renderer": "dist/renderer.js"
    }
}
```

| 入口 | 运行位置 | 模块格式 | 能力 |
| --- | --- | --- | --- |
| `main` | QQ Electron 主进程 | CommonJS | 完整 Node/Electron；窗口、协议、IPC、文件、进程 |
| `preload` | 每个 QQ 顶层 frame 的 preload | CommonJS | `ipcRenderer`、`contextBridge`、`webFrame`；可操作 preload 环境 |
| `renderer` | QQ renderer 的**主世界** | ESM | 直接 DOM/CSS、全局对象、QQ 私有 JS 对象 |

至少声明一个入口。依赖通过 `dependencies` 声明并按拓扑加载；依赖必须已安装且已启用。

## 类型支持

安装或链接本包后：

```ts
import type {
  MainPluginContext,
  MainPluginModule,
  PreloadPluginContext,
  RendererPluginContext,
  RendererPluginModule,
} from "pacmanntqq";
```

完整类型位于 [`types/pacmanntqq.d.ts`](../types/pacmanntqq.d.ts)。

## 通用能力

三个上下文都提供：

```ts
ctx.apiVersion;        // "1.0"
ctx.manifest;          // 原始 manifest
ctx.slug;              // 插件 slug
ctx.log;               // debug/info/warn/error，前缀带插件名
ctx.paths;             // main/preload 有绝对路径；renderer 没有文件系统路径
ctx.config;            // 每插件独立 JSON 配置
ctx.onCleanup(fn);     // 注册卸载/隐私禁用时的清理函数
```

main/preload 的 `ctx.paths`：

```ts
{
  root;    // PacmanNTQQ 数据根
  plugin;  // 插件安装目录（manifest 所在目录）
  data;    // 插件可写数据目录
  loader;  // loader 目录
  app;     // 托管 QQ 的 resources/app
  qq;      // 托管 QQ 安装根（main 才有）
}
```

配置存储示例（main/preload 同步）：

```js
const config = ctx.config.get();
ctx.config.set({ ...config, theme: "dark" });
const next = ctx.config.patch({ compact: true });
ctx.config.path; // <data>/config.json
```

renderer 端为异步 RPC：

```js
const config = await ctx.config.get();
await ctx.config.patch({ compact: true });
```

插件数据目录与插件代码目录分离，`pacntqq remove --purge` 才会删除数据。

## Main 进程 API

```js
module.exports = {
  onLoad(ctx) {
    // 1. 任意 Electron/Node 能力
    const { app, BrowserWindow, ipcMain } = ctx.electron;
    const fs = require("node:fs");

    // 2. 命名空间化的 renderer IPC
    ctx.ipc.handle("get-state", async (_event, key) => {
      return { key, value: ctx.config.get()[key] ?? null };
    });
    ctx.ipc.broadcast("state-changed", { theme: "dark" });

    // 3. 监听生命周期
    ctx.hooks.on("onBrowserWindowCreated", (window) => {
      // 可以随意修改窗口、webContents、session、协议...
    });

    // 4. 创建隔离网页窗口
    ctx.web.openPage({
      title: "Plugin dashboard",
      width: 900,
      height: 640,
      path: "web/dashboard.html", // 相对于插件目录
    });

    // 5. 清理
    ctx.onCleanup(() => {
      // 移除定时器、原生监听器、临时文件等
    });
  },

  onLogin(uid, api) {
    // 模块级生命周期钩子会把 ctx 作为最后一个参数传入。
    api.log.info("logged in", uid);
  },

  onPrivacyViolation(event, api) {
    // loader 检测到隐私违规时调用；随后插件被卸载
  },

  onUnload(reason, api) {
    // "privacy-violation" 或 loader 生命周期原因
  },
};
```

### `ctx.ipc`

```ts
ctx.ipc.handle(channel, (electronEvent, ...args) => result);
ctx.ipc.removeHandler(channel);
ctx.ipc.on(channel, (electronEvent, ...args) => {}); // renderer -> main 事件
ctx.ipc.broadcast(channel, ...args);                  // main -> 所有 renderer
ctx.ipc.sendToWindow(windowOrWebContents, channel, ...args);
ctx.ipc.raw;                                          // Electron ipcMain
```

- `channel` 不能以 `$` 开头（系统保留）。
- renderer 的 `ctx.ipc.invoke(channel, ...args)` 调用 `handle`；
  `ctx.ipc.send` 触发 `on`；main 的 `broadcast` 只能被同一 slug 的 renderer 上下文收到。
- 如果你需要拦截 QQ 自身的任意 IPC，请直接使用 `ctx.electron.ipcMain`。

### `ctx.hooks`

```ts
const off = ctx.hooks.on("onBrowserWindowCreated", (window) => {});
ctx.hooks.once("onAppReady", (app) => {});
ctx.hooks.off("onBrowserWindowCreated", handler);
ctx.hooks.emit("my-event", payload); // 调用所有插件的同名模块钩子和监听器
```

内置钩子：

| 钩子 | 参数 | 说明 |
| --- | --- | --- |
| `onLoad` | `ctx` | 插件入口加载时调用一次 |
| `onBrowserWindowCreating` | `options` | `new BrowserWindow(options)` 之前，可修改参数 |
| `onBrowserWindowCreated` | `window` | 窗口构造完成，preload/协议已注入 |
| `onLogin` | `uid` | 基于 QQ IPC 事件的 best-effort 登录检测 |
| `onAppReady` | `app` | Electron ready |
| `onBeforeQuit` | — | QQ 退出前 |
| `onPrivacyViolation` | `event` | 隐私守卫命中，随后自动卸载 |
| `onUnload` | `reason` | 插件卸载 |

模块导出的同名函数和 `ctx.hooks.on` 注册的回调都会被调用。模块生命周期函数会在原有参数后
追加 `ctx`（`onLoad` 本身直接接收 `ctx`）。错误会被隔离并记录，不会阻止其他插件，除非 loader
本身出错。

### `ctx.web` / 页面注入

```ts
const page = await ctx.web.openPage({
  html: "<h1>Hello</h1>",
  width: 640,
  height: 480,
  title: "Hello",
});
ctx.web.closePage(page.id);
ctx.web.asset("web/index.html"); // pacntqq://plugin/<slug>/web/index.html
```

`openPage` 使用独立 session、`contextIsolation: true`、`sandbox: true`、无 Node 集成，适合加载
不受信任的 HTML/URL。支持的参数：`url`、`html`、`path`（三选一）、`title`、`width`、`height`、
`resizable`、`modal`、`parent`、`show`、`devTools`、`id`。URL 协议限于 `http:`, `https:`,
`pacntqq:`, `data:`, `about:blank`。

### 完全访问

```js
const { app, BrowserWindow } = require("electron");
// 修改 QQ 主进程任何对象、协议、session、webContents、asar 内对象等
```

## Preload API

```js
module.exports = {
  onLoad(ctx) {
    const { ipcRenderer, contextBridge, webFrame } = ctx.electron;
    ipcRenderer.on("some-qq-channel", (...args) => {});

    ctx.expose("myPluginBridge", {
      version: ctx.manifest.version,
      ping: () => "pong",
    });

    ctx.ipc.on("from-renderer", (event, ...args) => {});
    ctx.ipc.send("to-main", 1);
  },
  onUnload(reason) {},
};
```

- `ctx.expose` 是 `contextBridge.exposeInMainWorld` 的错误隔离包装。
- `ctx.config` 在 preload 中使用同步 Node 文件系统；若 QQ 启用了受限 sandbox preload，Node
  `fs` 和任意文件 `require` 可能不可用。此时 preload 插件会被逐插件跳过，但桥接与 renderer
  boot 仍能工作；请改用主进程逻辑或 renderer 的异步配置。
- 每个顶层 frame 会执行一次 preload；子 frame 会被跳过。

## Renderer API

renderer 插件运行在 QQ 的主世界，**直接拥有 `document`、`window` 和 QQ 的 JS 环境**。API 只是
常用工具：

```js
export async function onLoad(ctx) {
  // styles
  const removeStyle = ctx.ui.injectCSS(`
    .my-theme { --my-accent: #4c8dff; }
  `, { id: "my-theme" });

  // DOM 注入
  const mounted = ctx.ui.mount(document.body, `<div class="my-fab">Hello</div>`, {
    position: "append",
    className: "my-widget",
  });
  mounted.element.addEventListener("click", () => {});
  ctx.onCleanup(() => mounted.remove());

  // 等待 QQ 异步渲染的节点
  const button = await ctx.ui.waitFor(".some-qq-button", { timeout: 10000 });
  button.style.display = "none";

  // 观察新增节点
  const disconnect = ctx.ui.observe(".qq-message", (el) => {
    if (el.textContent.includes("x")) el.classList.add("flagged");
  });
  ctx.onCleanup(disconnect);

  // 注入网页 iframe（可放在 QQ 任意位置）
  ctx.ui.injectWebPage(document.querySelector(".some-panel"), {
    html: "<button>Inside iframe</button>",
    height: 120,
  });

  // 打开独立沙箱网页窗口
  await ctx.web.openPage({ html: "<h1>Full page</h1>", title: "Page" });

  // 调用 main 插件
  const state = await ctx.ipc.invoke("get-state", "theme");
  ctx.ipc.on("state-changed", (payload) => console.log(payload));

  // 配置
  await ctx.config.patch({ enabled: true });
}

export function onUnload(reason) {
  // 清理定时器、全局补丁、观察器等
}
```

### DOM / CSS

- 插件可直接 `document.querySelector`、改样式、创建元素、monkeypatch 全局对象。
- `ui.mount` 返回的节点会在插件卸载时自动移除；`injectCSS` 返回移除函数。
- 复杂页面建议用 iframe 或 `ctx.web.openPage`，避免与 QQ 的样式冲突。

### 网页注入

三种方式：

1. `ctx.ui.injectWebPage(target, { url | html, sandbox, width, height, style })`：在 QQ 页面任意
   位置插入 iframe。默认 HTML iframe 仅允许脚本和表单，URL iframe 允许脚本、同源、表单、弹窗。
   可通过 `sandbox` 覆盖。
2. `ctx.web.openPage({ url | html | path })`：打开隔离的 Electron BrowserWindow；页面无 Node
   权限。
3. 插件可以直接创建 `<iframe>`、`<webview>` 或任何 DOM，loader 不做限制。

### IPC 与事件

- `ctx.ipc.invoke` / `send` 只会路由到**本插件**在 main 端注册的 handler/listener。
- `ctx.ipc.on` 只接收本插件（source = 当前 slug）的广播。
- main 使用 `ctx.ipc.broadcast` 发送；页面销毁时监听器自动失效。
- 系统内部通道以 `$` 开头，插件 API 禁止直接调用。

### 配置

```js
await ctx.config.get();                  // null 或对象
await ctx.config.set({ any: "json" });   // 覆盖
await ctx.config.patch({ theme: "dark" }); // 浅合并并返回新对象
```

## 渲染页与协议资源

- loader 协议：`pacntqq://loader/renderer.mjs`
- 插件资源：`pacntqq://plugin/<slug>/<相对路径>`
- `ctx.web.asset("img/logo.png")`（main 或 renderer）生成对应 URL。preload 没有 web API，
  可用字符串模板或主进程 IPC 获取资源 URL。

协议处理器只允许访问 loader 目录或已启用插件的目录，会拒绝 `..`/符号链接逃逸。资源带 CORS 和
`no-store`，自定义 scheme 已声明为 privileged 以绕过 QQ 页面 CSP，方便注入。

## Vue 观察（实验性）

```js
const stop = ctx.vue.observe((component) => {
  if (component?.type?.name === "SomeComponent") {
    // 检查/修改 Vue 组件内部
  }
});
```

首次调用时安装全局 `Proxy` 观察器，之后 Vue 3 构造响应式对象时会回调。QQ 的 Vue 内部结构不保证
稳定，使用前请做特性检测；不需要时应避免安装。

## 生命周期与隐私关闭

渲染插件的 `onLoad` 在 `DOMContentLoaded` 后执行；此时 `ctx.ui.root` 可用。main 插件在 QQ 主
进程启动前加载；preload 插件在每次页面加载时执行。

发生隐私违规时 loader 会：

1. 广播 `$shutdown` 到所有 renderer，卸载 renderer 插件；
2. 调用 main 插件的 `onPrivacyViolation`，然后执行 `onUnload("privacy-violation")` 和清理；
3. 写入持久化隐私锁（默认退出 QQ）。

插件不能阻止该流程。请确保 `onCleanup` 能移除全局补丁、定时器、监听器和插件创建的页面。

## 开发与发布清单

- 打包后的入口直接提交到 Git 仓库；安装器不会运行 npm/build。
- 推荐为版本打 tag（`v1.0.0` 或 `1.0.0`），与索引 `Version` 对应。
- 入口路径必须位于插件目录内；`main`/`preload` 为 CJS，`renderer` 为 ESM。
- 设置 `"platform": ["linux"]`。
- 索引 `plugins.json` 的 `RepoLink` 使用 Git URL；monorepo 通过可选 `Path` 指向子目录。
- 发布前在独立的 PacmanNTQQ 数据目录中测试：`pacntqq install <git-url>`、`enable`、`run`、
  `disable`、`remove --purge`。
- 插件被自动禁用后要先 `pacntqq privacy unlock`，再手动 enable。

## 限制

- QQ 内部模块、Vue 组件、IPC 名称均非稳定 API，可能随 QQ 更新变化。
- `onLogin` 是 best-effort 监听，不保证覆盖所有 QQ 登录路径。
- 页面/iframe 注入受 QQ 页面自身 DOM 和 CSP 影响；自定义协议已绕过 loader 资源的 CSP，但第三方
  资源仍遵循其自身策略。
- 隐私保护的边界与局限详见 [README](../README.md#隐私守卫与自动禁用) 和
  [ARCHITECTURE](ARCHITECTURE.md)。
