/**
 * Renderer example. This module runs in QQ's renderer main world with direct
 * DOM access. It demonstrates CSS/DOM injection, a custom webpage, and renderer
 * to main-process IPC.
 */
export async function onLoad(ctx) {
    ctx.log.info("Hello from the renderer process");

    ctx.ui.injectCSS(`
        .pacman-hello {
            position: fixed;
            right: 18px;
            bottom: 18px;
            z-index: 2147483000;
            display: flex;
            gap: 8px;
            align-items: center;
            padding: 8px 10px;
            border-radius: 10px;
            background: color-mix(in srgb, var(--bg_bottom_standard, #1b1d22) 88%, transparent);
            color: var(--text_primary, #e7e9ee);
            border: 1px solid color-mix(in srgb, var(--text_primary, #e7e9ee) 18%, transparent);
            box-shadow: 0 8px 28px rgba(0, 0, 0, 0.25);
            font: 12px/1.4 system-ui, sans-serif;
            backdrop-filter: blur(10px);
        }
        .pacman-hello button {
            border: 0;
            border-radius: 6px;
            padding: 4px 9px;
            cursor: pointer;
            background: #4c8dff;
            color: white;
            font: inherit;
        }
        .pacman-hello button:hover { filter: brightness(1.12); }
    `, { id: "pacman-hello-style" });

    const card = document.createElement("div");
    card.className = "pacman-hello";
    card.innerHTML = `
        <strong>Pacman Hello</strong>
        <span data-status>loaded</span>
        <button type="button">Open demo page</button>
    `;
    const mounted = ctx.ui.mount(document.body, card, { position: "append" });
    const button = mounted.element.querySelector("button");
    const status = mounted.element.querySelector("[data-status]");

    try {
        const result = await ctx.ipc.invoke("ping", "renderer is alive");
        if (status) status.textContent = `ipc ${result.ok ? "ok" : "error"}`;
    } catch (error) {
        ctx.log.warn("IPC ping failed", error);
        if (status) status.textContent = "ipc unavailable";
    }

    ctx.hooks.on("hello-event", (message) => {
        ctx.log.info("Got broadcast:", message);
    });

    const onClick = () => {
        ctx.web.openPage({
            title: "Pacman Hello",
            width: 560,
            height: 380,
            html: `<!doctype html>
                <html>
                <head>
                    <meta charset="utf-8">
                    <style>
                        body { margin: 0; display: grid; place-items: center; min-height: 100vh;
                               font: 15px system-ui, sans-serif; color: #e8eaf0;
                               background: radial-gradient(circle at 30% 20%, #2d4f7a, #14161b 70%); }
                        main { text-align: center; padding: 28px; }
                        code { color: #8fc1ff; }
                    </style>
                </head>
                <body>
                    <main>
                        <h1>Hello from PacmanNTQQ</h1>
                        <p>This page was injected by a plugin through <code>ctx.web.openPage</code>.</p>
                        <p>Pages run in an isolated, sandboxed window.</p>
                    </main>
                </body>
                </html>`
        }).catch((error) => ctx.log.error("Unable to open page", error));
    };
    button?.addEventListener("click", onClick);
    ctx.onCleanup(() => button?.removeEventListener("click", onClick));
}

export function onUnload(reason) {
    console.log(`[pacman-hello] renderer unloaded: ${reason}`);
}
