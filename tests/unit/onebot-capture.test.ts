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
    const originalArgCounts: number[] = [];
    const fakeOriginalDlopen = ((module: any, _filename: string, ...rest: unknown[]) => {
      originalArgCounts.push(2 + rest.length);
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
      // Electron loads major.node with only two arguments. The wrapper must
      // not append an explicit undefined flags argument.
      const majorModule = { exports: {} as any };
      (process.dlopen as any)(majorModule, "/tmp/major.node");
      expect(originalArgCounts[0]).toBe(2);
      const moduleObject = { exports: {} as any };
      (process.dlopen as any)(moduleObject, "/tmp/test-wrapper.node");
      expect(originalArgCounts[1]).toBe(2);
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

  it("captures sessions from getNTWrapperSession when create() is absent", async () => {
    const realDlopen = process.dlopen;
    let loginListener: any = null;
    let captured: { session: QQSession; self: SelfInfo } | null = null;
    const fakeSession: any = {
      init() {},
      startNT() {},
      getMsgService() { return {}; },
    };
    const loginService = {
      addKernelLoginListener(listener: any) { loginListener = listener; return 2; },
      removeKernelLoginListener() {},
    };
    // Current QQNT builds do not expose NodeIQQNTWrapperSession.create().
    const fakeWrapperApi: any = {
      NodeIKernelLoginService: { get: () => loginService },
      NodeIQQNTWrapperSession: {
        getNTWrapperSession(_id: string) { return fakeSession; },
      },
    };
    process.dlopen = ((module: any) => { module.exports = fakeWrapperApi; }) as unknown as typeof process.dlopen;
    const capture = new QQSessionCapture(logger, {
      onSession: async (session, self) => { captured = { session, self }; },
      onOffline: () => {},
      onStatus: () => {},
    });
    try {
      capture.start();
      const moduleObject = { exports: {} as any };
      (process.dlopen as any)(moduleObject, "/tmp/test-wrapper.node");
      const session = moduleObject.exports.NodeIQQNTWrapperSession.getNTWrapperSession("nt_1");
      expect(session).toBeTruthy();
      (process.dlopen as any); // keep the module loaded
      loginListener.onQRCodeLoginSucceed({ uin: "10002", uid: "u_self2", nickName: "Bot2" });
      await new Promise((resolve) => setTimeout(resolve, 1200));
      expect(captured).not.toBeNull();
      expect(captured!.self.uin).toBe("10002");
      expect(captured!.session.getMsgService?.()).toBeTruthy();
      expect(capture.status.phase).toBe("ready");
    } finally {
      capture.stop();
      process.dlopen = realDlopen;
    }
  }, 10_000);
});
