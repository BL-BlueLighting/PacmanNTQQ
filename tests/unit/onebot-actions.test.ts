import { describe, expect, it } from "vitest";
import { OneBotCore } from "../../examples/plugins/onebotv11/src/onebot/core.js";
import { registerActions } from "../../examples/plugins/onebotv11/src/onebot/actions.js";

const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

describe("OneBot actions", () => {
  it("dispatches send_group_msg and get_login_info", async () => {
    const core = new OneBotCore({ logger, version: "1.0.0" });
    const sent: any[] = [];
    const adapter = {
      resolveUidByUin: async (uin: number) => `u_${uin}`,
      sendMessage: async (peer: any, segments: any[]) => {
        sent.push({ peer, segments });
        return { message_id: 123 };
      },
    };
    registerActions(core, {
      getAdapter: () => adapter as any,
      getSelf: () => ({ user_id: 10001, nickname: "Bot" }),
      version: "1.0.0",
    }, logger);

    const login = await core.dispatchAction("get_login_info", {}, null, "test");
    expect(login.status).toBe("ok");
    expect(login.data).toEqual({ user_id: 10001, nickname: "Bot" });

    const send = await core.dispatchAction(
      "send_group_msg",
      { group_id: "123456", message: "hello" },
      "e1",
      "test",
    );
    expect(send.status).toBe("ok");
    expect(send.echo).toBe("e1");
    expect(send.data).toEqual({ message_id: 123 });
    expect(sent[0].peer).toEqual({ chatType: 2, peerUid: "123456", guildId: "" });
    expect(sent[0].segments).toEqual([{ type: "text", data: { text: "hello" } }]);

    const unsupported = await core.dispatchAction("no_such_action", {}, null, "test");
    expect(unsupported.status).toBe("failed");
    expect(unsupported.retcode).toBe(1404);
  });

  it("rejects QQ-dependent actions before login", async () => {
    const core = new OneBotCore({ logger, version: "1.0.0" });
    registerActions(core, { getAdapter: () => null, getSelf: () => null, version: "1.0.0" }, logger);
    const result = await core.dispatchAction("send_private_msg", { user_id: 1, message: "x" }, null, "test");
    expect(result.status).toBe("failed");
    expect(result.message).toContain("QQ");
  });
});
