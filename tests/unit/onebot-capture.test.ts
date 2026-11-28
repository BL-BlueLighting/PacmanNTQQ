import { describe, expect, it } from "vitest";
import { QQSessionCapture } from "../../examples/plugins/onebotv11/src/qq/capture.js";
import type { QQSession, SelfInfo } from "../../examples/plugins/onebotv11/src/qq/types.js";

const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

describe("QQSessionCapture", () => {
  it("does not replace wrapper exports, forwards dlopen arity, and acquires nt_1 after login", async () => {
    const realDlopen = process.dlopen;
    let loginListener: any = null;
    let captured: { session: QQSession; self: SelfInfo } | null = null;
    const argCounts: number[] = [];
    const fakeSession: any = {
      getMsgService() { return {}; },
      getGroupService() { return {}; },
      getUixConvertService() { return {}; },
    };
    const loginService = {
      addKernelLoginListener(listener: any) { loginListener = listener; return 1; },
      removeKernelLoginListener() {},
    };
    const fakeWrapperApi: any = {
      NodeIKernelLoginService: { get: () => loginService },
      // Current QQNT shape: no create(), just getNTWrapperSession().
      NodeIQQNTWrapperSession: {
        getNTWrapperSession(id: string) {
          return id === "nt_1" ? fakeSession : undefined;
        },
      },
      NodeIQQNTStartupSessionWrapper: {
        create() { return {}; },
        createWithModuleList() { return {}; },
      },
      NodeIQQNTWrapperEngine: { get() { return {}; } },
    };
    const fakeOriginalDlopen = ((module: any, _filename: string, ...rest: unknown[]) => {
      argCounts.push(2 + rest.length);
      module.exports = fakeWrapperApi;
    }) as unknown as typeof process.dlopen;
    process.dlopen = fakeOriginalDlopen;

    const capture = new QQSessionCapture(logger, {
      onSession: async (session, self) => { captured = { session, self }; },
      onOffline: () => {},
      onStatus: () => {},
    });

    try {
      capture.start();
      const majorModule = { exports: {} as any };
      (process.dlopen as any)(majorModule, "/tmp/major.node");
      expect(argCounts[0]).toBe(2);
      const wrapperModule = { exports: {} as any };
      (process.dlopen as any)(wrapperModule, "/tmp/test-wrapper.node");
      expect(argCounts[1]).toBe(2);
      // The plugin must not replace module.exports with a proxy: doing so can
      // break QQ's own login window initialization.
      expect(wrapperModule.exports).toBe(fakeWrapperApi);
      expect(loginListener).toBeTruthy();

      loginListener.onQRCodeLoginSucceed({ uin: "10001", uid: "u_self", nickName: "Bot" });
      await new Promise((resolve) => setTimeout(resolve, 1200));
      expect(captured).not.toBeNull();
      expect(captured!.self.uin).toBe("10001");
      expect(captured!.session).toBe(fakeSession);
      expect(capture.status.phase).toBe("ready");
    } finally {
      capture.stop();
      process.dlopen = realDlopen;
    }
  }, 10_000);
});
