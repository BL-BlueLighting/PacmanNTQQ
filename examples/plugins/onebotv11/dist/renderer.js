// examples/plugins/onebotv11/src/renderer.ts
var ctxRef = null;
var currentStatusListener = null;
var pollTimer = null;
var injected = false;
var CSS = `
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
function escapeText(value) {
  return String(value ?? "");
}
function setText(view, selector, value) {
  const element = view.querySelector(selector);
  if (element) element.textContent = escapeText(value);
}
function formatUptime(seconds) {
  const value = Math.max(0, Math.floor(seconds));
  const h = Math.floor(value / 3600);
  const m = Math.floor(value % 3600 / 60);
  const s = value % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`;
}
function updateStatus(view, status, error) {
  if (!status) {
    setText(view, "[data-field=state]", error ? `\u65E0\u6CD5\u83B7\u53D6 OneBot \u72B6\u6001\uFF1A${error}` : "\u6B63\u5728\u8BFB\u53D6\u72B6\u6001...");
    return;
  }
  setText(view, "[data-field=state]", "PacmanNTQQ \u6B63\u5728\u8FD0\u884C");
  setText(view, "[data-field=loader]", status.pacman.loaderVersion || "\u5F00\u53D1\u7248");
  setText(view, "[data-field=api]", status.pacman.apiVersion);
  setText(view, "[data-field=plugin-version]", status.pacman.plugin.version);
  setText(view, "[data-field=qq-version]", status.pacman.qqVersion || "\u672A\u77E5");
  setText(view, "[data-field=electron]", status.pacman.versions.electron || "\u672A\u77E5");
  setText(view, "[data-field=chrome]", status.pacman.versions.chrome || "\u672A\u77E5");
  setText(view, "[data-field=node]", status.pacman.versions.node || "\u672A\u77E5");
  setText(view, "[data-field=data-root]", status.pacman.dataRoot || "");
  setText(view, "[data-field=config-path]", status.configPath || "");
  setText(view, "[data-field=qq-phase]", `${status.qq.phase} \xB7 ${status.qq.message}`);
  setText(view, "[data-field=bot-uin]", status.qq.self?.uin || status.onebot.self?.user_id || "\u5C1A\u672A\u767B\u5F55");
  setText(view, "[data-field=bot-nick]", status.qq.self?.nick || status.onebot.self?.nickname || "-");
  setText(view, "[data-field=uptime]", formatUptime(status.onebot.uptime));
  setText(view, "[data-field=actions]", String(status.onebot.actions));
  setText(view, "[data-field=last-event]", status.onebot.lastEventType || "\u6682\u65E0\u4E8B\u4EF6");
  setText(view, "[data-field=last-error]", status.lastError || "\u65E0");
  const stateEl = view.querySelector("[data-field=state]");
  if (stateEl) stateEl.classList.remove("pnt-warn", "pnt-err");
  const transportBody = view.querySelector("[data-field=transports]");
  if (transportBody) {
    transportBody.textContent = "";
    if (!status.onebot.transports.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 4;
      cell.className = "pnt-off";
      cell.textContent = "\u6CA1\u6709\u542F\u7528\u4EFB\u4F55\u7F51\u7EDC\u4F20\u8F93";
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
        state.textContent = transport.active ? "\u5DF2\u542F\u52A8" : "\u672A\u542F\u52A8";
        state.className = transport.active ? "pnt-ok" : "pnt-off";
        const clients = document.createElement("td");
        clients.textContent = transport.clients !== void 0 ? String(transport.clients) : "-";
        row.append(kind, endpoint, state, clients);
        transportBody.append(row);
      }
    }
  }
}
async function loadConfig(view) {
  if (!ctxRef) return;
  try {
    const config = await ctxRef.ipc.invoke("config.get");
    const set = (role, value) => {
      const input = view.querySelector(`[data-role="${role}"]`);
      if (input) input.value = value === void 0 || value === null ? "" : String(value);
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
    const checkbox = (role, value) => {
      const input = view.querySelector(`[data-role="${role}"]`);
      if (input) input.checked = Boolean(value);
    };
    checkbox("http-enabled", config.http?.enabled);
    checkbox("ws-enabled", config.ws?.enabled);
    checkbox("reverse-ws-enabled", config.reverseWs?.enabled);
    checkbox("reverse-http-enabled", config.reverseHttp?.enabled);
    checkbox("report-self", config.reportSelfMessage);
    checkbox("emit-raw-events", config.emitRawEvents);
  } catch (error) {
    setMessage(view, `\u8BFB\u53D6\u914D\u7F6E\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`, true);
  }
}
function setMessage(view, message, error = false) {
  const el = view.querySelector("[data-field=save-message]");
  if (!el) return;
  el.textContent = message;
  el.className = `pnt-message ${error ? "pnt-err" : "pnt-ok"}`;
}
async function saveConfig(view, button) {
  if (!ctxRef) return;
  const value = (role) => view.querySelector(`[data-role="${role}"]`)?.value ?? "";
  const checked = (role) => Boolean(view.querySelector(`[data-role="${role}"]`)?.checked);
  const port = (role, fallback) => {
    const number = Number(value(role));
    return Number.isInteger(number) && number > 0 && number <= 65535 ? number : fallback;
  };
  const heartbeat = () => {
    const number = Number(value("heartbeat"));
    return Number.isFinite(number) && number >= 1e3 && number <= 36e5 ? Math.floor(number) : 3e4;
  };
  button.disabled = true;
  setMessage(view, "\u6B63\u5728\u4FDD\u5B58\u5E76\u91CD\u8F7D\u7F51\u7EDC\u670D\u52A1...");
  try {
    const base = await ctxRef.ipc.invoke("config.get");
    const payload = {
      ...base,
      accessToken: value("token"),
      http: { ...base.http ?? {}, enabled: checked("http-enabled"), host: value("http-host") || "127.0.0.1", port: port("http-port", 3e3) },
      ws: { ...base.ws ?? {}, enabled: checked("ws-enabled"), host: value("ws-host") || "127.0.0.1", port: port("ws-port", 3001) },
      reverseWs: { ...base.reverseWs ?? {}, enabled: checked("reverse-ws-enabled"), url: value("reverse-ws-url") || "ws://127.0.0.1:8080/onebot/v11/ws" },
      reverseHttp: { ...base.reverseHttp ?? {}, enabled: checked("reverse-http-enabled"), url: value("reverse-http-url") || "http://127.0.0.1:8080/onebot/v11", secret: value("reverse-http-secret") },
      heartbeatInterval: heartbeat(),
      reportSelfMessage: checked("report-self"),
      emitRawEvents: checked("emit-raw-events")
    };
    await ctxRef.ipc.invoke("config.apply", payload);
    const status = await ctxRef.ipc.invoke("status");
    updateStatus(view, status);
    setMessage(view, "\u914D\u7F6E\u5DF2\u4FDD\u5B58\uFF0C\u7F51\u7EDC\u670D\u52A1\u5DF2\u91CD\u8F7D\u3002");
  } catch (error) {
    setMessage(view, `\u4FDD\u5B58\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`, true);
  } finally {
    button.disabled = false;
  }
}
function renderPage(view) {
  view.innerHTML = `
    <div class="pnt-hero">
      <div>
        <div class="pnt-title">PacmanNTQQ <span class="pnt-badge"><span class="pnt-dot"></span><span data-field="state">\u8FD0\u884C\u4E2D</span></span></div>
        <div class="pnt-subtitle">OneBot v11 \u901A\u8BAF\u63D2\u4EF6 \xB7 \u6258\u7BA1 QQ \u8FD0\u884C\u72B6\u6001\u4E0E Bot \u8FDE\u63A5</div>
      </div>
      <span class="pnt-badge">OneBot v11</span>
    </div>
    <div class="pnt-grid">
      <div class="pnt-card">
        <h3>PacmanNTQQ</h3>
        <div class="pnt-kv"><span>Loader</span><span data-field="loader">-</span></div>
        <div class="pnt-kv"><span>API</span><span data-field="api">-</span></div>
        <div class="pnt-kv"><span>\u63D2\u4EF6\u7248\u672C</span><span data-field="plugin-version">-</span></div>
        <div class="pnt-kv"><span>\u6570\u636E\u76EE\u5F55</span><span class="pnt-path" data-field="data-root">-</span></div>
      </div>
      <div class="pnt-card">
        <h3>\u8FD0\u884C\u65F6</h3>
        <div class="pnt-kv"><span>QQ</span><span data-field="qq-version">-</span></div>
        <div class="pnt-kv"><span>Electron</span><span data-field="electron">-</span></div>
        <div class="pnt-kv"><span>Chromium</span><span data-field="chrome">-</span></div>
        <div class="pnt-kv"><span>Node.js</span><span data-field="node">-</span></div>
      </div>
      <div class="pnt-card">
        <h3>\u673A\u5668\u4EBA\u4E0E OneBot</h3>
        <div class="pnt-kv"><span>QQ \u72B6\u6001</span><span data-field="qq-phase">-</span></div>
        <div class="pnt-kv"><span>Bot QQ</span><span data-field="bot-uin">\u5C1A\u672A\u767B\u5F55</span></div>
        <div class="pnt-kv"><span>\u6635\u79F0</span><span data-field="bot-nick">-</span></div>
        <div class="pnt-kv"><span>\u8FD0\u884C\u65F6\u957F</span><span data-field="uptime">-</span></div>
        <div class="pnt-kv"><span>API \u6570</span><span data-field="actions">-</span></div>
        <div class="pnt-kv"><span>\u6700\u8FD1\u4E8B\u4EF6</span><span data-field="last-event">\u6682\u65E0\u4E8B\u4EF6</span></div>
      </div>
    </div>
    <div class="pnt-section">
      <h2>\u7F51\u7EDC\u8FDE\u63A5</h2>
      <table class="pnt-table">
        <thead><tr><th>\u7C7B\u578B</th><th>\u5730\u5740 / \u72B6\u6001</th><th>\u8FDE\u63A5</th><th>\u4E8B\u4EF6\u5BA2\u6237\u7AEF</th></tr></thead>
        <tbody data-field="transports"></tbody>
      </table>
      <div class="pnt-note" style="margin-top:8px;">\u6B63\u5411 HTTP / WebSocket \u4F9B Bot \u6846\u67B6\u8FDE\u63A5\uFF1B\u53CD\u5411 WebSocket / HTTP \u7531\u672C\u63D2\u4EF6\u4E3B\u52A8\u8FDE\u63A5\u3002\u8BA4\u8BC1 Key \u4F1A\u7528\u4E8E\u6240\u6709\u5165\u7AD9\u8BF7\u6C42\u53CA\u53CD\u5411\u8FDE\u63A5\u3002</div>
    </div>
    <div class="pnt-section">
      <h2>\u8FDE\u63A5\u914D\u7F6E</h2>
      <div class="pnt-form">
        <label class="pnt-field">\u8BA4\u8BC1 Key\uFF08\u53EF\u7559\u7A7A\uFF0C\u4EC5\u5EFA\u8BAE\u76D1\u542C loopback\uFF09
          <input data-role="token" type="password" autocomplete="new-password" placeholder="access token">
        </label>
        <label class="pnt-field inline"><input data-role="http-enabled" type="checkbox"> \u542F\u7528\u6B63\u5411 HTTP API</label>
        <label class="pnt-field">HTTP Host <input data-role="http-host" type="text" placeholder="127.0.0.1"></label>
        <label class="pnt-field">HTTP Port <input data-role="http-port" type="number" min="1" max="65535"></label>
        <label class="pnt-field inline"><input data-role="ws-enabled" type="checkbox"> \u542F\u7528\u6B63\u5411 WebSocket</label>
        <label class="pnt-field">WS Host <input data-role="ws-host" type="text" placeholder="127.0.0.1"></label>
        <label class="pnt-field">WS Port <input data-role="ws-port" type="number" min="1" max="65535"></label>
        <label class="pnt-field inline"><input data-role="reverse-ws-enabled" type="checkbox"> \u542F\u7528\u53CD\u5411 WebSocket</label>
        <label class="pnt-field" style="grid-column:1/-1;">\u53CD\u5411 WS URL <input data-role="reverse-ws-url" type="text" placeholder="ws://127.0.0.1:8080/onebot/v11/ws"></label>
        <label class="pnt-field inline"><input data-role="reverse-http-enabled" type="checkbox"> \u542F\u7528\u53CD\u5411 HTTP \u4E0A\u62A5</label>
        <label class="pnt-field" style="grid-column:1/-1;">\u53CD\u5411 HTTP URL <input data-role="reverse-http-url" type="text" placeholder="http://127.0.0.1:8080/onebot/v11"></label>
        <label class="pnt-field">\u53CD\u5411 HTTP Secret\uFF08HMAC-SHA1\uFF0C\u53EF\u7559\u7A7A\uFF09<input data-role="reverse-http-secret" type="password" autocomplete="new-password"></label>
        <label class="pnt-field">\u5FC3\u8DF3\u95F4\u9694 (ms) <input data-role="heartbeat" type="number" min="1000" max="3600000"></label>
        <label class="pnt-field inline"><input data-role="report-self" type="checkbox"> \u4E0A\u62A5\u673A\u5668\u4EBA\u81EA\u5DF1\u53D1\u9001\u7684\u6D88\u606F</label>
        <label class="pnt-field inline"><input data-role="emit-raw-events" type="checkbox"> \u989D\u5916\u4E0A\u62A5\u539F\u59CB QQ \u6D88\u606F\u4E8B\u4EF6\uFF08qq_raw\uFF09</label>
      </div>
      <div class="pnt-actions">
        <button class="pnt-btn" data-action="save">\u4FDD\u5B58\u5E76\u91CD\u8F7D</button>
        <button class="pnt-btn secondary" data-action="refresh">\u5237\u65B0\u72B6\u6001</button>
        <span class="pnt-message" data-field="save-message"></span>
      </div>
      <div class="pnt-note" style="margin-top:10px;">\u914D\u7F6E\u6587\u4EF6\uFF1A<span class="pnt-path" data-field="config-path">-</span></div>
      <div class="pnt-note">\u6700\u540E\u9519\u8BEF\uFF1A<span class="pnt-warn" data-field="last-error">\u65E0</span></div>
    </div>
  `;
  const save = view.querySelector("[data-action=save]");
  save?.addEventListener("click", () => {
    if (save) void saveConfig(view, save);
  });
  const refresh = view.querySelector("[data-action=refresh]");
  refresh?.addEventListener("click", () => void refreshStatus(view));
  void loadConfig(view);
}
async function refreshStatus(view) {
  if (!ctxRef) return;
  try {
    const status = await ctxRef.ipc.invoke("status");
    updateStatus(view, status);
  } catch (error) {
    updateStatus(view, null, error instanceof Error ? error.message : String(error));
  }
}
function inject(ctx) {
  if (injected) return;
  const tab = document.querySelector(".setting-tab");
  const mainContent = document.querySelector(".setting-main .setting-main__content");
  const baseNavBar = tab?.querySelector(".nav-bar");
  const baseNavItem = baseNavBar?.querySelector(".nav-item");
  if (!tab || !mainContent || !baseNavItem) return;
  if (tab.querySelector(".pnt-nav")) return;
  injected = true;
  currentStatusListener?.();
  const navGroup = document.createElement("div");
  navGroup.className = "nav-bar pnt-nav";
  const navItem = baseNavItem.cloneNode(true);
  navItem.classList.remove("nav-item-active");
  navItem.dataset.pacmanntqq = "true";
  const name = navItem.querySelector(".name");
  if (name) name.textContent = "PacmanNTQQ";
  const icon = navItem.querySelector(".q-icon");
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
  const title = document.querySelector(".setting-main .setting-title");
  const showPage = () => {
    const bases = [...mainContent.parentElement?.querySelectorAll(".q-scroll-view") ?? []].filter((element) => !element.classList.contains("pnt-page"));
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
    const target = event.target;
    if (!target || navGroup.contains(target)) return;
    if (!target.closest(".nav-item")) return;
    page.style.display = "none";
    navItem.classList.remove("nav-item-active");
  });
  const off = ctx.ipc.on("onebot:status", (payload) => updateStatus(page, payload));
  currentStatusListener = off;
  const poll = () => {
    if (page.isConnected) void refreshStatus(page);
  };
  if (pollTimer !== null) window.clearInterval(pollTimer);
  pollTimer = window.setInterval(poll, 2500);
  void refreshStatus(page);
}
function init(ctx) {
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
function onLoad(ctx) {
  init(ctx);
}
export {
  onLoad
};
