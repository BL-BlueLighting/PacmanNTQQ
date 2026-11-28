"use strict";

/**
 * Preload example. Preload plugins can access ipcRenderer/contextBridge and
 * expose a small API to the page's main world.
 */
module.exports = {
    onLoad(ctx) {
        ctx.log.info("Hello from the preload process");
        ctx.expose("pacmanHelloPreload", {
            ready: true,
            version: ctx.manifest.version,
            ipc: {
                send: (channel, ...args) => ctx.ipc.send(channel, ...args)
            }
        });
    },

    onUnload(reason) {
        console.log(`[pacman-hello] preload unloaded: ${reason}`);
    }
};
