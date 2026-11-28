import { describe, expect, it } from "vitest";
import { QQAdapter } from "../../examples/plugins/onebotv11/src/qq/adapter.js";
import type { RawMessage, QQSession } from "../../examples/plugins/onebotv11/src/qq/types.js";
import type { OneBotEvent } from "../../examples/plugins/onebotv11/src/onebot/types.js";

const logger = { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} };

function makeSession(options: { selfUin?: string; selfUid?: string; tempDir?: string } = {}) {
  const selfUin = options.selfUin ?? "10001";
  const selfUid = options.selfUid ?? "u_self";
  const tempDir = options.tempDir ?? "/tmp/pacntqq-adapter-test";
  const listeners: any[] = [];
  let groupListener: any = null;
  let buddyListener: any = null;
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
    getRichMediaFilePathForGuild(arg: any) {
      return `${tempDir}/media/${arg.md5HexStr}-${arg.fileName}`;
    },
  };
  const session: QQSession = {
    getMsgService: () => msgService as any,
    getGroupService: () => ({
      getAllMemberList: async () => ({ errCode: 0, result: { infos: groupMembers } }),
      getUinByUids: async (uids: string[]) => ({ uins: new Map(uids.map((uid) => [uid, uid === selfUid ? selfUin : "20002"])) }),
      getUidByUins: async (uins: string[]) => ({ uids: new Map(uins.map((uin) => [uin, uin === selfUin ? selfUid : "u_alice"])) }),
      addKernelGroupListener: (listener: any) => { groupListener = listener; return 9; },
      removeKernelGroupListener: () => {},
    }) as any,
    getBuddyService: () => ({
      addKernelBuddyListener: (listener: any) => { buddyListener = listener; return 8; },
      removeKernelBuddyListener: () => {},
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
  return {
    session,
    listeners,
    sent,
    selfUin,
    selfUid,
    msgService,
    tempDir,
    groupListener: () => groupListener,
    buddyListener: () => buddyListener,
  };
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
      emitRawEvents: false,
      tempDir: "/tmp/pacntqq-adapter-test",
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
      emitRawEvents: false,
      tempDir: "/tmp/pacntqq-adapter-test",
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
      emitRawEvents: false,
      tempDir: "/tmp/pacntqq-adapter-test",
      onEvent: () => {},
      onOffline: () => {},
    });
    await adapter.start();
    const members = await adapter.getGroupMemberList("123456", true);
    expect(members[0]).toMatchObject({ group_id: 123456, user_id: 20002, nickname: "Alice" });
    await adapter.stop();
  });

  it("sends images and raw QQ elements, and exposes raw service calls", async () => {
    const fs = await import("node:fs");
    const base = fs.mkdtempSync("/tmp/pacntqq-adapter-media-");
    const { session, sent, selfUin, selfUid } = makeSession({ tempDir: base });
    const adapter = new QQAdapter(session, { uin: selfUin, uid: selfUid, nick: "Bot" }, logger, {
      reportSelfMessage: false,
      messageFormat: "array",
      emitRawEvents: false,
      tempDir: base,
      onEvent: () => {},
      onOffline: () => {},
    });
    await adapter.start();
    try {
      // 1x1 transparent PNG.
      const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
      const result = await adapter.sendMessage(
        { chatType: 2, peerUid: "123456", guildId: "" },
        [{ type: "image", data: { file: `base64://${png}` } }],
      );
      expect(result.message_id).toBeGreaterThan(0);
      expect(sent.elements[0].elementType).toBe(2);
      expect(sent.elements[0].picElement.picWidth).toBe(1);
      expect(sent.elements[0].picElement.picHeight).toBe(1);

      const rawResult = await adapter.sendRawMessage(
        { chatType: 2, peerUid: "123456", guildId: "" },
        [{ elementType: 1, elementId: "", textElement: { content: "raw", atType: 0 } }],
      );
      expect(rawResult.message_id).toBeGreaterThan(0);
      expect(sent.elements[0].textElement.content).toBe("raw");

      expect(Array.isArray(adapter.listQQServices().getMsgService)).toBe(true);
      const version = await adapter.callQQService("uix", "getUin", [["u_alice"]]);
      expect(version).toBeTruthy();

      await expect(adapter.sendMessage(
        { chatType: 2, peerUid: "123456", guildId: "" },
        [{ type: "record", data: { file: "x.amr" } }],
      )).rejects.toThrow(/qq 消息段/);
    } finally {
      await adapter.stop();
      fs.rmSync(base, { recursive: true, force: true });
    }
  }, 10_000);

  it("emits friend and group request events and raw message events", async () => {
    const events: OneBotEvent[] = [];
    const { session, listeners, selfUin, selfUid, groupListener, buddyListener } = makeSession();
    const adapter = new QQAdapter(session, { uin: selfUin, uid: selfUid, nick: "Bot" }, logger, {
      reportSelfMessage: false,
      messageFormat: "array",
      emitRawEvents: true,
      tempDir: "/tmp/pacntqq-adapter-events",
      onEvent: (event) => events.push(event),
      onOffline: () => {},
    });
    await adapter.start();
    buddyListener()?.onBuddyReqChange({
      buddyReqs: [{ friendUid: "u_alice", reqTime: "1700000000", extWords: "hi", isInitiator: false, isDecide: false }],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events.find((event) => event.post_type === "request" && event.request_type === "friend")).toMatchObject({
      user_id: 20002,
      comment: "hi",
      flag: "1700000000",
    });

    groupListener()?.onGroupNotifiesUpdated(false, [{
      seq: "12345",
      type: 7,
      status: 1,
      group: { groupCode: "123456", groupName: "Group" },
      user1: { uid: "u_alice" },
      user2: { uid: "u_self" },
      actionTime: "1700000000",
      postscript: "join",
    }]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events.find((event) => event.post_type === "request" && event.request_type === "group")).toMatchObject({
      group_id: 123456,
      user_id: 20002,
      flag: "12345",
      sub_type: "add",
    });

    listeners[0].onRecvMsg([rawGroupMessage]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events.some((event) => event.post_type === "qq_raw")).toBe(true);
    await adapter.stop();
  });
});
