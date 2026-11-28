import { describe, expect, it } from "vitest";
import { QQAdapter } from "../../examples/plugins/onebotv11/src/qq/adapter.js";
import type { RawMessage, QQSession } from "../../examples/plugins/onebotv11/src/qq/types.js";
import type { OneBotEvent } from "../../examples/plugins/onebotv11/src/onebot/types.js";

const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

function makeSession(options: { selfUin?: string; selfUid?: string } = {}) {
  const selfUin = options.selfUin ?? "10001";
  const selfUid = options.selfUid ?? "u_self";
  const listeners: any[] = [];
  const sent: any = {};
  const groupMembers = new Map<string, any>([
    ["u_alice", { uid: "u_alice", uin: "20002", nick: "Alice", cardName: "A", role: 2 }],
  ]);
  const msgService = {
    addKernelMsgListener(listener: any) { listeners.push(listener); return 1; },
    removeKernelMsgListener() {},
    generateMsgUniqueId() { return "send-tag"; },
    async sendMsg(_msgId: string, peer: any, elements: any[], _extra: Map<number, unknown>) {
      sent.peer = peer;
      sent.elements = elements;
      setTimeout(() => {
        const raw = {
          guildId: "send-tag",
          msgRandom: "r",
          msgId: "sent-msg-id",
          msgTime: "1700000000",
          msgSeq: "4",
          msgType: 2,
          subMsgType: 0,
          senderUid: selfUid,
          senderUin: selfUin,
          peerUid: peer.peerUid,
          peerUin: peer.peerUid,
          peerName: "Group",
          sendNickName: "Bot",
          chatType: peer.chatType,
          sendStatus: 2,
          elements,
        };
        for (const listener of listeners) listener.onAddSendMsg(raw);
      }, 1);
      return { result: 0 };
    },
    async recallMsg() { return { result: 0 }; },
  };
  const session: QQSession = {
    getMsgService: () => msgService as any,
    getGroupService: () => ({
      getAllMemberList: async () => ({ errCode: 0, result: { infos: groupMembers } }),
      getUinByUids: async (uids: string[]) => ({ uins: new Map(uids.map((uid) => [uid, uid === selfUid ? selfUin : "20002"])) }),
      getUidByUins: async (uins: string[]) => ({ uids: new Map(uins.map((uin) => [uin, uin === selfUin ? selfUid : "u_alice"])) }),
    }) as any,
    getUixConvertService: () => ({
      getUin: async (uids: string[]) => ({ uinInfo: new Map(uids.map((uid) => [uid, uid === selfUid ? selfUin : "20002"])) }),
      getUid: async (uins: string[]) => ({ uidInfo: new Map(uins.map((uin) => [uin, uin === selfUin ? selfUid : "u_alice"])) }),
    }) as any,
    getProfileService: () => ({
      getUserDetailInfo: async () => ({ nick: "Bot" }),
    }) as any,
    getMSFService: () => ({ getServerTime: () => 1700000000 }),
  };
  return { session, listeners, sent, selfUin, selfUid, msgService };
}

const rawGroupMessage: RawMessage = {
  guildId: "",
  msgRandom: "r1",
  msgId: "m1",
  msgTime: "1700000000",
  msgSeq: "1",
  msgType: 2,
  subMsgType: 0,
  senderUid: "u_alice",
  senderUin: "20002",
  peerUid: "123456",
  peerUin: "123456",
  peerName: "Test Group",
  sendNickName: "Alice",
  sendMemberName: "A",
  chatType: 2,
  elements: [
    { elementType: 1, elementId: "", textElement: { content: "hello ", atType: 0, atUid: "", atNtUid: "" } },
    { elementType: 1, elementId: "", textElement: { content: "@Bot", atType: 2, atUid: "10001", atNtUid: "u_self" } },
    { elementType: 6, elementId: "", faceElement: { faceIndex: 14 } },
    { elementType: 2, elementId: "", picElement: { fileName: "a.png", fileSize: 12, summary: "img", filePath: "/tmp/qq/a.png" } },
  ],
};

describe("QQAdapter", () => {
  it("converts QQ messages to OneBot v11 events", async () => {
    const events: OneBotEvent[] = [];
    const { session, listeners, selfUin, selfUid } = makeSession();
    const adapter = new QQAdapter(session, { uin: selfUin, uid: selfUid, nick: "Bot" }, logger, {
      reportSelfMessage: false,
      messageFormat: "array",
      onEvent: (event) => events.push(event),
      onOffline: () => {},
    });
    await adapter.start();
    listeners[0].onRecvMsg([rawGroupMessage]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events).toHaveLength(1);
    const event = events[0] as any;
    expect(event.post_type).toBe("message");
    expect(event.message_type).toBe("group");
    expect(event.group_id).toBe(123456);
    expect(event.user_id).toBe(20002);
    expect(event.sender.card).toBe("A");
    expect(event.raw_message).toContain("[CQ:at,qq=10001]");
    expect(event.raw_message).toContain("[CQ:face,id=14]");
    expect(event.raw_message).toContain("[CQ:image");
    expect(event.message).toEqual(expect.arrayContaining([
      { type: "text", data: { text: "hello " } },
      { type: "face", data: { id: "14" } },
    ]));

    listeners[0].onMsgRecall(2, "123456", "1");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(events[1]).toMatchObject({
      post_type: "notice",
      notice_type: "group_recall",
      group_id: 123456,
      user_id: 20002,
      message_id: event.message_id,
    });
    await adapter.stop();
  });

  it("sends group messages through QQ msg service and resolves the real message id", async () => {
    const events: OneBotEvent[] = [];
    const { session, sent, selfUin, selfUid } = makeSession();
    const adapter = new QQAdapter(session, { uin: selfUin, uid: selfUid, nick: "Bot" }, logger, {
      reportSelfMessage: true,
      messageFormat: "array",
      onEvent: (event) => events.push(event),
      onOffline: () => {},
    });
    await adapter.start();
    const result = await adapter.sendMessage(
      { chatType: 2, peerUid: "123456", guildId: "" },
      [{ type: "text", data: { text: "hello bot" } }],
    );
    expect(result.message_id).toBeGreaterThan(0);
    expect(sent.peer.peerUid).toBe("123456");
    expect(sent.elements[0].textElement.content).toBe("hello bot");
    await new Promise((resolve) => setTimeout(resolve, 20));
    const sentEvent = events.find((event) => event.post_type === "message_sent") as any;
    expect(sentEvent).toBeTruthy();
    expect(sentEvent.message_id).toBe(result.message_id);
    await adapter.stop();
  });

  it("lists group members and optionally maps group ids", async () => {
    const { session, selfUin, selfUid } = makeSession();
    const adapter = new QQAdapter(session, { uin: selfUin, uid: selfUid, nick: "Bot" }, logger, {
      reportSelfMessage: false,
      messageFormat: "array",
      onEvent: () => {},
      onOffline: () => {},
    });
    await adapter.start();
    const members = await adapter.getGroupMemberList("123456", true);
    expect(members[0]).toMatchObject({ group_id: 123456, user_id: 20002, nickname: "Alice" });
    await adapter.stop();
  });
});
