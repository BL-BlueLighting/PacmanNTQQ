import type { RendererContext } from "./types.js";

interface TransportStatusLike {
  name: string;
  kind: string;
  enabled: boolean;
  active: boolean;
  detail: string;
  clients?: number;
  lastError?: string | null;
}

interface StatusLike {
  pacman: {
    running: boolean;
    apiVersion: string;
    loaderVersion: string;
    qqVersion: string;
    dataRoot: string;
    plugin: { slug: string; version: string; description: string };
    versions: { electron: string; chrome: string; node: string };
  };
  qq: {
    phase: string;
    message: string;
    self: { uin: string; uid: string; nick: string } | null;
    adapterReady: boolean;
  };
  onebot: {
    online: boolean;
    self: { user_id: number; nickname: string } | null;
    uptime: number;
    actions: number;
    transports: TransportStatusLike[];
    lastEventType: string | null;
  };
  configPath: string;
  lastError: string | null;
}

let ctxRef: RendererContext | null = null;
let currentStatusListener: (() => void) | null = null;
let pollTimer: number | null = null;
let injected = false;

const CSS = `
.pnt-page { padding: 24px 32px 48px; box-sizing: border-box; color: var(--text_primary, #e8eaf2); }
.pnt-hero { display:flex; align-items:center; justify-content:space-between; gap:16px; margin-bottom:20px; }
.pnt-title { font-size:22px; font-weight:650; letter-spacing:.2px; display:flex; align-items:center; gap:10px; }
.pnt-subtitle { margin-top:6px; color:var(--text_secondary, #9aa0b0); font-size:13px; }
.pnt-badge { display:inline-flex; align-items:center; gap:6px; border-radius:999px; padding:5px 10px; font-size:12px;
  background:color-mix(in srgb, var(--brand_standard, #4c8dff) 15%, transparent); color:var(--brand_standard,#4c8dff);
  border:1px solid color-mix(in srgb, var(--brand_standard,#4c8dff) 35%, transparent); }
.pnt-dot { width:7px; height:7px; border-radius:50%; background:#30c46b; box-shadow:0 0 8px rgba(48,196,107,.8); }
.pnt-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(230px,1fr)); gap:12px; margin-bottom:20px; }
.pnt-card { padding:14px 16px; border-radius:12px; border:1px solid color-mix(in srgb,var(--text_primary,#fff) 10%,transparent);
  background:color-mix(in srgb,var(--bg_bottom_standard,#15171d) 92%,transparent); }
.pnt-card h3 { margin:0 0 8px; font-size:13px; font-weight:600; color:var(--text_secondary,#9aa0b0); }
.pnt-kv { display:flex; justify-content:space-between; gap:12px; padding:4px 0; font-size:13px; }
.pnt-kv span:first-child { color:var(--text_secondary,#9aa0b0); }
.pnt-kv span:last-child { text-align:right; word-break:break-all; }
.pnt-section { margin:22px 0; }
.pnt-section h2 { font-size:15px; margin:0 0 10px; }
.pnt-table { width:100%; border-collapse:collapse; font-size:13px; }
.pnt-table th, .pnt-table td { text-align:left; padding:8px 10px; border-bottom:1px solid color-mix(in srgb,var(--text_primary,#fff) 8%,transparent); }
.pnt-table th { color:var(--text_secondary,#9aa0b0); font-weight:500; }
.pnt-ok { color:#32c96e; } .pnt-off { color:#f0a23a; } .pnt-err { color:#ff6464; }
.pnt-form { display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:12px; }
.pnt-field { display:flex; flex-direction:column; gap:6px; font-size:12px; color:var(--text_secondary,#9aa0b0); }
.pnt-field.inline { flex-direction:row; align-items:center; gap:8px; color:var(--text_primary,#e8eaf2); font-size:13px; }
.pnt-field input[type=text], .pnt-field input[type=password], .pnt-field input[type=number] {
  background:color-mix(in srgb,var(--bg_bottom_standard,#15171d) 90%,#fff 4%); color:var(--text_primary,#e8eaf2);
  border:1px solid color-mix(in srgb,var(--text_primary,#fff) 14%,transparent); border-radius:8px; padding:8px 10px; outline:none;
  font:inherit; font-size:13px; }
.pnt-field input:focus { border-color:var(--brand_standard,#4c8dff); }
.pnt-actions { display:flex; align-items:center; gap:12px; margin-top:14px; flex-wrap:wrap; }
.pnt-btn { border:0; border-radius:8px; padding:9px 16px; background:var(--brand_standard,#4c8dff); color:#fff; cursor:pointer; font:inherit; font-size:13px; }
.pnt-btn.secondary { background:transparent; color:var(--text_primary,#e8eaf2); border:1px solid color-mix(in srgb,var(--text_primary,#fff) 18%,transparent); }
.pnt-btn:disabled { opacity:.55; cursor:wait; }
.pnt-note { color:var(--text_secondary,#9aa0b0); font-size:12px; line-height:1.7; }
.pnt-warn { color:#f0a23a; }
.pnt-message { min-height:18px; font-size:12px; color:var(--text_secondary,#9aa0b0); }
.pnt-path { font-family:ui-monospace,monospace; font-size:12px; word-break:break-all; }
`;

function escapeText(value: unknown): string {
  return String(value ?? "");
}

function setText(view: HTMLElement, selector: string, value: unknown): void {
  const element = view.querySelector(selector);
  if (element) element.textContent = escapeText(value);
}

function formatUptime(seconds: number): string {
  const value = Math.max(0, Math.floor(seconds));
  const h = Math.floor(value / 3600);
  const m = Math.floor((value % 3600) / 60);
  const s = value % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`;
}

function updateStatus(view: HTMLElement, status: StatusLike | null, error?: string): void {
  if (!status) {
    setText(view, "[data-field=state]", error ? `无法获取 OneBot 状态：${error}` : "正在读取状态...");
    return;
  }
  setText(view, "[data-field=state]", "PacmanNTQQ 正在运行");
  setText(view, "[data-field=loader]", status.pacman.loaderVersion || "开发版");
  setText(view, "[data-field=api]", status.pacman.apiVersion);
  setText(view, "[data-field=plugin-version]", status.pacman.plugin.version);
  setText(view, "[data-field=qq-version]", status.pacman.qqVersion || "未知");
  setText(view, "[data-field=electron]", status.pacman.versions.electron || "未知");
  setText(view, "[data-field=chrome]", status.pacman.versions.chrome || "未知");
  setText(view, "[data-field=node]", status.pacman.versions.node || "未知");
  setText(view, "[data-field=data-root]", status.pacman.dataRoot || "");
  setText(view, "[data-field=config-path]", status.configPath || "");
  setText(view, "[data-field=qq-phase]", `${status.qq.phase} · ${status.qq.message}`);
  setText(view, "[data-field=bot-uin]", status.qq.self?.uin || status.onebot.self?.user_id || "尚未登录");
  setText(view, "[data-field=bot-nick]", status.qq.self?.nick || status.onebot.self?.nickname || "-");
  setText(view, "[data-field=uptime]", formatUptime(status.onebot.uptime));
  setText(view, "[data-field=actions]", String(status.onebot.actions));
  setText(view, "[data-field=last-event]", status.onebot.lastEventType || "暂无事件");
  setText(view, "[data-field=last-error]", status.lastError || "无");
  const stateEl = view.querySelector("[data-field=state]");
  if (stateEl) stateEl.classList.remove("pnt-warn", "pnt-err");
  const transportBody = view.querySelector<HTMLElement>("[data-field=transports]");
  if (transportBody) {
    transportBody.textContent = "";
    if (!status.onebot.transports.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 4;
      cell.className = "pnt-off";
      cell.textContent = "没有启用任何网络传输";
      row.append(cell);
      transportBody.append(row);
    } else {
      for (const transport of status.onebot.transports) {
        const row = document.createElement("tr");
        const kind = document.createElement("td");
        kind.textContent = transport.kind;
        const endpoint = document.createElement("td");
        endpoint.textContent = transport.detail || "-";
        const state = document.createElement("td");
        state.textContent = transport.active ? "已启动" : "未启动";
        state.className = transport.active ? "pnt-ok" : "pnt-off";
        const clients = document.createElement("td");
        clients.textContent = transport.clients !== undefined ? String(transport.clients) : "-";
        row.append(kind, endpoint, state, clients);
        transportBody.append(row);
      }
    }
  }
}

async function loadConfig(view: HTMLElement): Promise<void> {
  if (!ctxRef) return;
  try {
    const config = await ctxRef.ipc.invoke("config.get") as Record<string, any>;
    const set = (role: string, value: unknown): void => {
      const input = view.querySelector<HTMLInputElement>(`[data-role="${role}"]`);
      if (input) input.value = value === undefined || value === null ? "" : String(value);
    };
    set("token", config.accessToken);
    set("http-host", config.http?.host);
    set("http-port", config.http?.port);
    set("ws-host", config.ws?.host);
    set("ws-port", config.ws?.port);
    set("reverse-ws-url", config.reverseWs?.url);
    set("reverse-http-url", config.reverseHttp?.url);
    set("reverse-http-secret", config.reverseHttp?.secret);
    set("heartbeat", config.heartbeatInterval);
    const checkbox = (role: string, value: boolean): void => {
      const input = view.querySelector<HTMLInputElement>(`[data-role="${role}"]`);
      if (input) input.checked = Boolean(value);
    };
    checkbox("http-enabled", config.http?.enabled);
    checkbox("ws-enabled", config.ws?.enabled);
    checkbox("reverse-ws-enabled", config.reverseWs?.enabled);
    checkbox("reverse-http-enabled", config.reverseHttp?.enabled);
    checkbox("report-self", config.reportSelfMessage);
    checkbox("emit-raw-events", config.emitRawEvents);
  } catch (error) {
    setMessage(view, `读取配置失败：${error instanceof Error ? error.message : String(error)}`, true);
  }
}

function setMessage(view: HTMLElement, message: string, error = false): void {
  const el = view.querySelector<HTMLElement>("[data-field=save-message]");
  if (!el) return;
  el.textContent = message;
  el.className = `pnt-message ${error ? "pnt-err" : "pnt-ok"}`;
}

async function saveConfig(view: HTMLElement, button: HTMLButtonElement): Promise<void> {
  if (!ctxRef) return;
  const value = (role: string): string => view.querySelector<HTMLInputElement>(`[data-role="${role}"]`)?.value ?? "";
  const checked = (role: string): boolean => Boolean(view.querySelector<HTMLInputElement>(`[data-role="${role}"]`)?.checked);
  const port = (role: string, fallback: number): number => {
    const number = Number(value(role));
    return Number.isInteger(number) && number > 0 && number <= 65535 ? number : fallback;
  };
  const heartbeat = (): number => {
    const number = Number(value("heartbeat"));
    return Number.isFinite(number) && number >= 1000 && number <= 3600000 ? Math.floor(number) : 30000;
  };
  button.disabled = true;
  setMessage(view, "正在保存并重载网络服务...");
  try {
    const base = await ctxRef.ipc.invoke("config.get") as Record<string, any>;
    const payload: Record<string, unknown> = {
      ...base,
      accessToken: value("token"),
      http: { ...(base.http ?? {}), enabled: checked("http-enabled"), host: value("http-host") || "127.0.0.1", port: port("http-port", 3000) },
      ws: { ...(base.ws ?? {}), enabled: checked("ws-enabled"), host: value("ws-host") || "127.0.0.1", port: port("ws-port", 3001) },
      reverseWs: { ...(base.reverseWs ?? {}), enabled: checked("reverse-ws-enabled"), url: value("reverse-ws-url") || "ws://127.0.0.1:8080/onebot/v11/ws" },
      reverseHttp: { ...(base.reverseHttp ?? {}), enabled: checked("reverse-http-enabled"), url: value("reverse-http-url") || "http://127.0.0.1:8080/onebot/v11", secret: value("reverse-http-secret") },
      heartbeatInterval: heartbeat(),
      reportSelfMessage: checked("report-self"),
      emitRawEvents: checked("emit-raw-events"),
    };
    await ctxRef.ipc.invoke("config.apply", payload);
    const status = await ctxRef.ipc.invoke("status") as StatusLike;
    updateStatus(view, status);
    setMessage(view, "配置已保存，网络服务已重载。");
  } catch (error) {
    setMessage(view, `保存失败：${error instanceof Error ? error.message : String(error)}`, true);
  } finally {
    button.disabled = false;
  }
}

function renderPage(view: HTMLElement): void {
  view.innerHTML = `
    <div class="pnt-hero">
      <div>
        <div class="pnt-title">PacmanNTQQ <span class="pnt-badge"><span class="pnt-dot"></span><span data-field="state">运行中</span></span></div>
        <div class="pnt-subtitle">OneBot v11 通讯插件 · 托管 QQ 运行状态与 Bot 连接</div>
      </div>
      <span class="pnt-badge">OneBot v11</span>
    </div>
    <div class="pnt-grid">
      <div class="pnt-card">
        <h3>PacmanNTQQ</h3>
        <div class="pnt-kv"><span>Loader</span><span data-field="loader">-</span></div>
        <div class="pnt-kv"><span>API</span><span data-field="api">-</span></div>
        <div class="pnt-kv"><span>插件版本</span><span data-field="plugin-version">-</span></div>
        <div class="pnt-kv"><span>数据目录</span><span class="pnt-path" data-field="data-root">-</span></div>
      </div>
      <div class="pnt-card">
        <h3>运行时</h3>
        <div class="pnt-kv"><span>QQ</span><span data-field="qq-version">-</span></div>
        <div class="pnt-kv"><span>Electron</span><span data-field="electron">-</span></div>
        <div class="pnt-kv"><span>Chromium</span><span data-field="chrome">-</span></div>
        <div class="pnt-kv"><span>Node.js</span><span data-field="node">-</span></div>
      </div>
      <div class="pnt-card">
        <h3>机器人与 OneBot</h3>
        <div class="pnt-kv"><span>QQ 状态</span><span data-field="qq-phase">-</span></div>
        <div class="pnt-kv"><span>Bot QQ</span><span data-field="bot-uin">尚未登录</span></div>
        <div class="pnt-kv"><span>昵称</span><span data-field="bot-nick">-</span></div>
        <div class="pnt-kv"><span>运行时长</span><span data-field="uptime">-</span></div>
        <div class="pnt-kv"><span>API 数</span><span data-field="actions">-</span></div>
        <div class="pnt-kv"><span>最近事件</span><span data-field="last-event">暂无事件</span></div>
      </div>
    </div>
    <div class="pnt-section">
      <h2>网络连接</h2>
      <table class="pnt-table">
        <thead><tr><th>类型</th><th>地址 / 状态</th><th>连接</th><th>事件客户端</th></tr></thead>
        <tbody data-field="transports"></tbody>
      </table>
      <div class="pnt-note" style="margin-top:8px;">正向 HTTP / WebSocket 供 Bot 框架连接；反向 WebSocket / HTTP 由本插件主动连接。认证 Key 会用于所有入站请求及反向连接。</div>
    </div>
    <div class="pnt-section">
      <h2>连接配置</h2>
      <div class="pnt-form">
        <label class="pnt-field">认证 Key（可留空，仅建议监听 loopback）
          <input data-role="token" type="password" autocomplete="new-password" placeholder="access token">
        </label>
        <label class="pnt-field inline"><input data-role="http-enabled" type="checkbox"> 启用正向 HTTP API</label>
        <label class="pnt-field">HTTP Host <input data-role="http-host" type="text" placeholder="127.0.0.1"></label>
        <label class="pnt-field">HTTP Port <input data-role="http-port" type="number" min="1" max="65535"></label>
        <label class="pnt-field inline"><input data-role="ws-enabled" type="checkbox"> 启用正向 WebSocket</label>
        <label class="pnt-field">WS Host <input data-role="ws-host" type="text" placeholder="127.0.0.1"></label>
        <label class="pnt-field">WS Port <input data-role="ws-port" type="number" min="1" max="65535"></label>
        <label class="pnt-field inline"><input data-role="reverse-ws-enabled" type="checkbox"> 启用反向 WebSocket</label>
        <label class="pnt-field" style="grid-column:1/-1;">反向 WS URL <input data-role="reverse-ws-url" type="text" placeholder="ws://127.0.0.1:8080/onebot/v11/ws"></label>
        <label class="pnt-field inline"><input data-role="reverse-http-enabled" type="checkbox"> 启用反向 HTTP 上报</label>
        <label class="pnt-field" style="grid-column:1/-1;">反向 HTTP URL <input data-role="reverse-http-url" type="text" placeholder="http://127.0.0.1:8080/onebot/v11"></label>
        <label class="pnt-field">反向 HTTP Secret（HMAC-SHA1，可留空）<input data-role="reverse-http-secret" type="password" autocomplete="new-password"></label>
        <label class="pnt-field">心跳间隔 (ms) <input data-role="heartbeat" type="number" min="1000" max="3600000"></label>
        <label class="pnt-field inline"><input data-role="report-self" type="checkbox"> 上报机器人自己发送的消息</label>
        <label class="pnt-field inline"><input data-role="emit-raw-events" type="checkbox"> 额外上报原始 QQ 消息事件（qq_raw）</label>
      </div>
      <div class="pnt-actions">
        <button class="pnt-btn" data-action="save">保存并重载</button>
        <button class="pnt-btn secondary" data-action="refresh">刷新状态</button>
        <span class="pnt-message" data-field="save-message"></span>
      </div>
      <div class="pnt-note" style="margin-top:10px;">配置文件：<span class="pnt-path" data-field="config-path">-</span></div>
      <div class="pnt-note">最后错误：<span class="pnt-warn" data-field="last-error">无</span></div>
    </div>
  `;
  const save = view.querySelector<HTMLButtonElement>("[data-action=save]");
  save?.addEventListener("click", () => { if (save) void saveConfig(view, save); });
  const refresh = view.querySelector<HTMLButtonElement>("[data-action=refresh]");
  refresh?.addEventListener("click", () => void refreshStatus(view));
  void loadConfig(view);
}

async function refreshStatus(view: HTMLElement): Promise<void> {
  if (!ctxRef) return;
  try {
    const status = await ctxRef.ipc.invoke("status") as StatusLike;
    updateStatus(view, status);
  } catch (error) {
    updateStatus(view, null, error instanceof Error ? error.message : String(error));
  }
}

function inject(ctx: RendererContext): void {
  if (injected) return;
  const tab = document.querySelector<HTMLElement>(".setting-tab");
  const mainContent = document.querySelector<HTMLElement>(".setting-main .setting-main__content");
  const baseNavBar = tab?.querySelector<HTMLElement>(".nav-bar");
  const baseNavItem = baseNavBar?.querySelector<HTMLElement>(".nav-item");
  if (!tab || !mainContent || !baseNavItem) return;
  if (tab.querySelector(".pnt-nav")) return;

  injected = true;
  currentStatusListener?.();
  const navGroup = document.createElement("div");
  navGroup.className = "nav-bar pnt-nav";
  const navItem = baseNavItem.cloneNode(true) as HTMLElement;
  navItem.classList.remove("nav-item-active");
  navItem.dataset.pacmanntqq = "true";
  const name = navItem.querySelector<HTMLElement>(".name");
  if (name) name.textContent = "PacmanNTQQ";
  const icon = navItem.querySelector<HTMLElement>(".q-icon");
  if (icon) {
    icon.innerHTML = `<svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg" width="18" height="18"><path fill="#ffd93b" d="M512 96a416 416 0 1 0 364 618 32 32 0 0 0-31-46H544a48 48 0 0 1 0-96h272a32 32 0 0 0 31-43A416 416 0 0 0 512 96Zm-176 256a64 64 0 1 1 0 128 64 64 0 0 1 0-128Z"/></svg>`;
  }
  navGroup.append(navItem);
  tab.append(navGroup);

  const page = document.createElement("div");
  page.className = "q-scroll-view scroll-view--show-scrollbar pnt-page";
  page.style.display = "none";
  mainContent.append(page);
  renderPage(page);

  const title = document.querySelector<HTMLElement>(".setting-main .setting-title");
  const showPage = (): void => {
    const bases = [...(mainContent.parentElement?.querySelectorAll<HTMLElement>(".q-scroll-view") ?? [])]
      .filter((element) => !element.classList.contains("pnt-page"));
    for (const base of bases) base.style.display = "none";
    page.style.display = "block";
    tab.querySelectorAll(".nav-item").forEach((element) => element.classList.remove("nav-item-active"));
    navItem.classList.add("nav-item-active");
    if (title && title.childNodes[1]) title.childNodes[1].textContent = "PacmanNTQQ";
  };
  navItem.addEventListener("click", (event) => {
    event.stopPropagation();
    showPage();
  });
  tab.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    if (!target || navGroup.contains(target)) return;
    if (!target.closest(".nav-item")) return;
    page.style.display = "none";
    navItem.classList.remove("nav-item-active");
  });

  const off = ctx.ipc.on("onebot:status", (payload) => updateStatus(page, payload as StatusLike));
  currentStatusListener = off;
  const poll = (): void => { if (page.isConnected) void refreshStatus(page); };
  if (pollTimer !== null) window.clearInterval(pollTimer);
  pollTimer = window.setInterval(poll, 2500);
  void refreshStatus(page);
}

function init(ctx: RendererContext): void {
  ctxRef = ctx;
  ctx.ui.injectCSS(CSS, { id: "pacmanntqq-onebot-style" });
  const observer = new MutationObserver(() => {
    if (!document.querySelector(".setting-tab .nav-bar")) {
      injected = false;
    }
    if (document.querySelector(".setting-tab .nav-bar") && !document.querySelector(".pnt-nav")) {
      inject(ctx);
    }
  });
  observer.observe(document.documentElement, { subtree: true, childList: true });
  ctx.ui.observe(".setting-tab .nav-bar", () => inject(ctx), { immediate: true });
  ctx.onCleanup(() => {
    observer.disconnect();
    currentStatusListener?.();
    if (pollTimer !== null) window.clearInterval(pollTimer);
  });
}

export function onLoad(ctx: RendererContext): void {
  init(ctx);
}
