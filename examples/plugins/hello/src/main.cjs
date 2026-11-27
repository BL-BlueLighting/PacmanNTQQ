"use strict";

/**
 * Main-process example.
 *
 * The API is deliberately thin: plugins run in QQ's main process with full
 * Node/Electron access. `ctx` adds lifecycle hooks, namespaced renderer IPC,
 * a JSON config store and helpers for plugin pages.
 */
module.exports = {
    onLoad(ctx) {
        ctx.log.info("Hello from the main process");
        ctx.log.info(`Plugin path: ${ctx.paths.plugin}`);
        ctx.log.info(`Data path:   ${ctx.paths.data}`);

        // Renderer calls ctx.ipc.invoke("ping").
        ctx.ipc.handle("ping", (_event, value) => ({
            ok: true,
            plugin: ctx.slug,
            version: ctx.manifest.version,
            received: value ?? null,
            time: new Date().toISOString()
        }));

        // Broadcast a custom event to every renderer that listens on this channel.
        ctx.ipc.broadcast("hello-event", "main process loaded");

        ctx.hooks.on("onBrowserWindowCreated", (window) => {
            ctx.log.debug(`QQ window created (${window.webContents.id})`);
        });

        ctx.onCleanup(() => ctx.log.info("Main plugin cleanup"));
    },

    onBrowserWindowCreated(window) {
        // Module-level hooks are also supported and receive the raw arguments.
        void window;
    },

    onPrivacyViolation(event) {
        console.warn("[pacman-hello] privacy violation observed", event);
    },

    onUnload(reason) {
        console.log(`[pacman-hello] main unloaded: ${reason}`);
    }
};
