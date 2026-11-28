import { afterEach, describe, expect, it } from "vitest";
import { QQSessionCapture } from "../../examples/plugins/onebotv11/src/qq/capture.js";
import type { QQSession, SelfInfo } from "../../examples/plugins/onebotv11/src/qq/types.js";

const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

afterEach(() => {
  // Tests restore the real process.dlopen below.
});

describe("QQSessionCapture", () => {
  it("captures the wrapped QQ wrapper/session, login info and exports a session proxy", async () => {
    const realDlopen = process.dlopen;
    let loginListener: any = null;
    let captured: { session: QQSession; self: SelfInfo } | null = null;
    const fakeSession: any = {
      init(_config: unknown, _a: unknown, _b: unknown, _listener: unknown) {
        return undefined;
      },
      startNT() {
        return undefined;
      },
      getMsgService() {
        return {};
      },
    };
    const loginService = {
      addKernelLoginListener(listener: any) {
        loginListener = listener;
        return 1;
      },
      removeKernelLoginListener() {},
    };
    const fakeWrapperApi: any = {
      NodeIKernelLoginService: { get: () => loginService },
      NodeIQQNTWrapperSession: { create: () => fakeSession },
    };
    const fakeOriginalDlopen = ((module: any) => {
      module.exports = fakeWrapperApi;
    }) as unknown as typeof process.dlopen;
    process.dlopen = fakeOriginalDlopen;

    const capture = new QQSessionCapture(logger, {
      onSession: async (session, self) => {
        captured = { session, self };
      },
      onOffline: () => {},
      onStatus: () => {},
    });

    try {
      capture.start();
      const moduleObject = { exports: {} as any };
      (process.dlopen as any)(moduleObject, "/tmp/test-wrapper.node", 0);
      const exported = moduleObject.exports;
      expect(exported.NodeIQQNTWrapperSession).toBeTruthy();
      const sessionProxy = exported.NodeIQQNTWrapperSession.create();
      const listener = { onSessionInitComplete() {} };
      sessionProxy.init({ selfUin: "10001", selfUid: "u_self" }, {}, {}, listener);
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
