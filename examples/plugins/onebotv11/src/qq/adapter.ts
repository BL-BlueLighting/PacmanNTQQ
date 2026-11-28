import fs from "node:fs";
import type { Logger } from "../types.js";
import { encodeCQ, type Segment } from "../onebot/cq.js";
import { MessageIdStore, type PeerLike, type RawMessageLike } from "../onebot/message-id.js";
import type { OneBotEvent } from "../onebot/types.js";
import { toJsonSafe, reviveJson } from "../onebot/json-safe.js";
import { buildFileElement, buildImageElement, buildMarketFaceElement } from "./media.js";
import {
  AtType,
  ChatType,
  ElementType,
  SendStatus,
  type BuddyReq,
  type GeneralCallResult,
  type GroupNotify,
  type QQBuddyService,
  type QQGroup,
  type QQGroupMember,
  type QQGroupService,
  type QQMessageService,
  type QQSession,
  type RawMessage,
  type SelfInfo,
} from "./types.js";

interface AdapterOptions {
  reportSelfMessage: boolean;
  messageFormat: "array" | "string";
  emitRawEvents: boolean;
  tempDir: string;
  onEvent(event: OneBotEvent): void;
  onOffline(reason: string): void;
}

interface PendingSend {
  resolve(raw: RawMessage | null): void;
  timer: NodeJS.Timeout;
}

const MAX_MEMBER_CACHE = 32;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: NodeJS.Timeout | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), ms);
        timer.unref?.();
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function numberId(value: string | number | undefined | null): number {
  const result = Number(value);
  return Number.isFinite(result) && result > 0 ? result : 0;
}

function secondsOf(value: string | number | undefined): number {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return Math.floor(Date.now() / 1000);
  return number > 1e12 ? Math.floor(number / 1000) : Math.floor(number);
}

function roleName(role: number | undefined): "owner" | "admin" | "member" | undefined {
  if (role === 4) return "owner";
  if (role === 3) return "admin";
  if (role === 2) return "member";
  return undefined;
}

export class QQAdapter {
  readonly #session: QQSession;
  readonly #log: Logger;
  readonly #options: AdapterOptions;
  readonly #ids = new MessageIdStore();
  readonly #pending = new Map<string, PendingSend>();
  readonly #seen = new Set<string>();
  readonly #memberCache = new Map<string, Map<string, QQGroupMember>>();
  readonly #buddyRequests = new Map<string, BuddyReq>();
  readonly #groupNotifies = new Map<string, GroupNotify>();
  readonly #seenNotices = new Set<string>();
  #self: SelfInfo;
  #listenerId: number | string | null = null;
  #buddyListenerId: number | null = null;
  #groupListenerId: number | null = null;
  #started = false;
  #stopped = false;
  #msgService: QQMessageService | null = null;
  #buddyService: QQBuddyService | null = null;
  #groupService: QQGroupService | null = null;

  constructor(session: QQSession, self: SelfInfo, logger: Logger, options: AdapterOptions) {
    this.#session = session;
    this.#self = self;
    this.#log = logger;
    this.#options = options;
    fs.mkdirSync(options.tempDir, { recursive: true, mode: 0o700 });
  }

  get self(): SelfInfo {
    return this.#self;
  }

  setRuntimeOptions(options: {
    reportSelfMessage?: boolean;
    messageFormat?: "array" | "string";
    emitRawEvents?: boolean;
  }): void {
    if (typeof options.reportSelfMessage === "boolean") {
      this.#options.reportSelfMessage = options.reportSelfMessage;
    }
    if (options.messageFormat === "array" || options.messageFormat === "string") {
      this.#options.messageFormat = options.messageFormat;
    }
    if (typeof options.emitRawEvents === "boolean") {
      this.#options.emitRawEvents = options.emitRawEvents;
    }
  }

  async start(): Promise<void> {
    if (this.#started) return;
    this.#started = true;
    const msgService = await this.#waitForMsgService();
    this.#msgService = msgService;
    const listener = {
      onRecvMsg: (messages: RawMessage[]) => {
        void this.#handleIncoming(messages).catch((error) => this.#log.warn("[onebot] incoming message failed", error));
      },
      onAddSendMsg: (message: RawMessage) => {
        void this.#handleSent([message]).catch((error) => this.#log.warn("[onebot] sent message failed", error));
      },
      onMsgInfoListUpdate: (messages: RawMessage[]) => {
        void this.#handleSent(messages).catch((error) => this.#log.warn("[onebot] message update failed", error));
      },
      onMsgRecall: (chatType: number, peerUid: string, msgSeq: string) => {
        void this.#handleRecall(chatType, peerUid, msgSeq).catch((error: unknown) => this.#log.warn("[onebot] recall failed", error));
      },
      onKickedOffLine: (info: unknown) => {
        const record = info && typeof info === "object" ? info as Record<string, unknown> : {};
        const text = [record.tipsTitle, record.tipsDesc].filter(Boolean).join(": ");
        this.#options.onOffline(text || "QQ 已离线");
      },
    };
    this.#listenerId = msgService.addKernelMsgListener(listener);
    this.#log.info("[onebot] QQ message listener attached");
    this.#attachBuddyListener();
    this.#attachGroupListener();
    await this.#resolveNickname();
  }

  async stop(): Promise<void> {
    if (this.#stopped) return;
    this.#stopped = true;
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.resolve(null);
    }
    this.#pending.clear();
    if (this.#msgService && this.#listenerId !== null) {
      try {
        this.#msgService.removeKernelMsgListener?.(this.#listenerId);
      } catch (error) {
        this.#log.debug("[onebot] remove message listener failed", error);
      }
    }
    if (this.#buddyService && this.#buddyListenerId !== null) {
      try { this.#buddyService.removeKernelBuddyListener?.(this.#buddyListenerId); } catch { /* ignore */ }
    }
    if (this.#groupService && this.#groupListenerId !== null) {
      try { this.#groupService.removeKernelGroupListener?.(this.#groupListenerId); } catch { /* ignore */ }
    }
    this.#listenerId = null;
    this.#buddyListenerId = null;
    this.#groupListenerId = null;
  }

  async resolveUinByUid(uid: string): Promise<string> {
    if (!uid) return "0";
    try {
      const result = await this.#session.getUixConvertService?.()?.getUin?.([uid]);
      const uin = result?.uinInfo?.get(uid);
      if (uin) return uin;
    } catch {
      // Fall through.
    }
    try {
      const service = this.#session.getGroupService?.();
      const result = await service?.getUinByUids?.([uid]);
      const uin = result?.uins?.get(uid);
      if (uin) return uin;
    } catch {
      // Fall through.
    }
    try {
      const profile = this.#session.getProfileService?.();
      const map = await Promise.resolve(profile?.getUinByUid?.("FriendsServiceImpl", [uid]));
      const uin = map?.get(uid);
      if (uin) return uin;
    } catch {
      // Fall through.
    }
    return "0";
  }

  async resolveUidByUin(uin: string | number): Promise<string> {
    const value = String(uin);
    if (!value || value === "0") throw new Error("无效的 QQ 号");
    try {
      const result = await this.#session.getUixConvertService?.()?.getUid?.([value]);
      const uid = result?.uidInfo?.get(value);
      if (uid) return uid;
    } catch {
      // Fall through.
    }
    try {
      const result = await this.#session.getGroupService?.()?.getUidByUins?.([value]);
      const uid = result?.uids?.get(value);
      if (uid) return uid;
    } catch {
      // Fall through.
    }
    try {
      const profile = this.#session.getProfileService?.();
      const map = await Promise.resolve(profile?.getUidByUin?.("FriendsServiceImpl", [value]));
      const uid = map?.get(value);
      if (uid) return uid;
    } catch {
      // Fall through.
    }
    throw new Error(`无法解析 QQ ${value} 的 UID`);
  }

  async sendMessage(peer: PeerLike, segments: Segment[]): Promise<{ message_id: number }> {
    const elements = await this.#buildElements(peer, segments);
    if (!elements.length) throw new Error("消息为空");
    return this.#sendElements(peer, elements);
  }

  async sendRawMessage(peer: PeerLike, rawElements: unknown[]): Promise<{ message_id: number }> {
    if (!Array.isArray(rawElements) || !rawElements.length) throw new Error("elements 不能为空");
    const elements = rawElements.map((item) => reviveJson(item));
    for (const element of elements) {
      if (!element || typeof element !== "object" || typeof (element as Record<string, unknown>).elementType !== "number") {
        throw new Error("每个原始 QQ 消息元素都必须包含数字 elementType");
      }
    }
    return this.#sendElements(peer, elements);
  }

  async callQQService(serviceName: string, method: string, args: unknown[]): Promise<unknown> {
    const aliases: Record<string, string> = {
      uix: "getUixConvertService",
      msf: "getMSFService",
      richmedia: "getRichMediaService",
      recent: "getRecentContactService",
      recentcontact: "getRecentContactService",
      file: "getFileAssistantService",
      fileassistant: "getFileAssistantService",
      online: "getOnlineStatusService",
      onlinestatus: "getOnlineStatusService",
      profilelike: "getProfileLikeService",
      node: "getNodeMiscService",
      nodemisc: "getNodeMiscService",
    };
    const normalized = serviceName.toLowerCase();
    const getterName = aliases[normalized]
      ?? (serviceName.startsWith("get") && serviceName.endsWith("Service")
        ? serviceName
        : `get${serviceName.charAt(0).toUpperCase()}${serviceName.slice(1)}Service`);
    if (!/^get[A-Za-z0-9_]+Service$/.test(getterName)) throw new Error("无效的 QQ service 名称");
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(method) || method === "constructor" || method === "__proto__") {
      throw new Error("无效的 QQ service 方法名");
    }
    const getter = (this.#session as Record<string, unknown>)[getterName];
    if (typeof getter !== "function") throw new Error(`QQ service 不存在: ${getterName}`);
    const service = (getter as () => unknown).call(this.#session);
    if (!service || (typeof service !== "object" && typeof service !== "function")) {
      throw new Error(`QQ service 未初始化: ${getterName}`);
    }
    const fn = (service as Record<string, unknown>)[method];
    if (typeof fn !== "function") throw new Error(`${getterName}.${method} 不存在`);
    const revivedArgs = reviveJson(args);
    if (!Array.isArray(revivedArgs)) throw new Error("args 必须是数组");
    const result = await Promise.resolve(
      Reflect.apply(fn as (...input: unknown[]) => unknown, service, revivedArgs),
    );
    return toJsonSafe(result);
  }

  listQQServices(): Record<string, string[]> {
    const output: Record<string, string[]> = {};
    const getters = new Set<string>();
    let sessionCursor: object | null = this.#session as unknown as object;
    while (sessionCursor && sessionCursor !== Object.prototype) {
      for (const name of Object.getOwnPropertyNames(sessionCursor)) {
        if (/^get[A-Za-z0-9_]+Service$/.test(name)) getters.add(name);
      }
      sessionCursor = Object.getPrototypeOf(sessionCursor);
    }
    for (const key of getters) {
      try {
        const service = (this.#session as unknown as Record<string, unknown>)[key];
        if (typeof service !== "function") continue;
        const instance = (service as () => unknown).call(this.#session);
        if (!instance) {
          output[key] = [];
          continue;
        }
        const methods = new Set<string>();
        let cursor: object | null = instance as object;
        while (cursor && cursor !== Object.prototype) {
          for (const name of Object.getOwnPropertyNames(cursor)) {
            if (name === "constructor") continue;
            const value = (cursor as Record<string, unknown>)[name];
            if (typeof value === "function") methods.add(name);
          }
          cursor = Object.getPrototypeOf(cursor);
          if (methods.size > 500) break;
        }
        output[key] = [...methods].sort();
      } catch {
        output[key] = [];
      }
    }
    return output;
  }

  async getGroupInfo(groupId: string): Promise<Record<string, unknown>> {
    const groups = await this.getGroupList(true);
    const group = groups.find((item) => Number(item.group_id) === Number(groupId));
    if (!group) throw new Error("群不存在或不可见");
    return group;
  }

  async setGroupAdmin(groupId: string, userId: string, enable: boolean): Promise<void> {
    const service = this.#session.getGroupService?.();
    if (!service?.modifyMemberRole) throw new Error("QQ 群管理员接口不可用");
    const uid = await this.resolveUidByUin(userId);
    await Promise.resolve(service.modifyMemberRole(groupId, uid, enable ? 3 : 2));
  }

  async leaveGroup(groupId: string, dismiss: boolean): Promise<void> {
    const service = this.#session.getGroupService?.();
    if (dismiss) {
      if (!service?.destroyGroup) throw new Error("QQ 解散群接口不可用");
      const result = await service.destroyGroup(groupId);
      if (result?.result !== 0) throw new Error(result?.errMsg || "解散群失败");
      return;
    }
    if (!service?.quitGroup) throw new Error("QQ 退群接口不可用");
    const result = await service.quitGroup(groupId);
    if (result?.result !== 0) throw new Error(result?.errMsg || "退群失败");
  }

  async requestFriend(flag: string, approve: boolean, remark?: string): Promise<void> {
    const service = this.#buddyService ?? this.#session.getBuddyService?.();
    if (!service?.approvalFriendRequest) throw new Error("QQ 好友请求接口不可用");
    const request = this.#buddyRequests.get(flag)
      ?? (await service.getBuddyReq?.().catch(() => null))?.buddyReqs?.find(
        (item) => String(item.reqTime) === flag || item.friendUid === flag,
      );
    if (!request) throw new Error("好友请求不存在或已过期");
    await service.approvalFriendRequest({
      friendUid: request.friendUid,
      reqTime: String(request.reqTime),
      accept: approve,
    });
    if (approve && remark) service.setBuddyRemark?.(request.friendUid, remark);
    this.#buddyRequests.delete(flag);
  }

  async requestGroup(flag: string, approve: boolean, reason = " "): Promise<void> {
    const service = this.#groupService ?? this.#session.getGroupService?.();
    if (!service?.operateSysNotify) throw new Error("QQ 群请求接口不可用");
    const notify = this.#groupNotifies.get(flag);
    if (!notify) throw new Error("群请求不存在或已过期");
    const result = await service.operateSysNotify(false, {
      operateType: approve ? 1 : 2,
      targetMsg: {
        seq: notify.seq,
        type: notify.type,
        groupCode: notify.group.groupCode,
        postscript: reason || " ",
      },
    });
    if (result?.result !== 0) throw new Error(result?.errMsg || "处理群请求失败");
    this.#groupNotifies.delete(flag);
  }

  async recall(shortId: number): Promise<void> {
    const entry = this.#ids.get(shortId);
    if (!entry) throw new Error("消息不存在或已过期");
    const service = this.#msgService ?? this.#session.getMsgService?.();
    if (!service?.recallMsg) throw new Error("QQ 撤回接口不可用");
    const result = await service.recallMsg(entry.peer, [entry.raw.msgId]);
    if (result && typeof result.result === "number" && result.result !== 0) {
      throw new Error(result.errMsg || `撤回失败 (${result.result})`);
    }
  }

  async getMessage(shortId: number): Promise<Record<string, unknown> | null> {
    const entry = this.#ids.get(shortId);
    if (!entry) return null;
    const raw = entry.raw as unknown as RawMessage;
    const peer = entry.peer;
    const segments = await this.#convertElements(raw, peer);
    const rawMessage = encodeCQ(segments);
    const group = raw.chatType === ChatType.GROUP;
    return {
      time: Number(raw.msgTime) || 0,
      message_type: group ? "group" : "private",
      message_id: entry.shortId,
      real_id: entry.shortId,
      message_seq: entry.shortId,
      user_id: numberId(raw.senderUin),
      raw_message: rawMessage,
      font: 14,
      message: this.#options.messageFormat === "string" ? rawMessage : segments,
      message_format: this.#options.messageFormat,
      sender: {
        user_id: numberId(raw.senderUin),
        nickname: raw.sendNickName ?? "",
        card: raw.sendMemberName ?? "",
      },
      ...(group ? { group_id: numberId(raw.peerUin || raw.peerUid), group_name: raw.peerName ?? "" } : {}),
    };
  }

  async getFriendList(): Promise<Array<Record<string, unknown>>> {
    const buddy = this.#session.getBuddyService?.();
    if (!buddy) return [];
    let categories: Array<{ buddyUids?: string[] }> = [];
    try {
      const result = buddy.getBuddyListV2
        ? await (buddy.getBuddyListV2 as (...args: unknown[]) => Promise<any>)("0", true, 0)
        : [];
      categories = result?.data ?? [];
    } catch {
      try {
        const result = buddy.getBuddyListV2
          ? await (buddy.getBuddyListV2 as (...args: unknown[]) => Promise<any>)("0", 0)
          : [];
        categories = result?.data ?? [];
      } catch (error) {
        this.#log.warn("[onebot] getBuddyListV2 failed", error);
      }
    }
    const uids = [...new Set(categories.flatMap((category) => category.buddyUids ?? []))];
    if (!uids.length) return [];
    const profileService = this.#session.getProfileService?.();
    let profiles: Map<string, any> | null = null;
    try {
      profiles = (await withTimeout(Promise.resolve(profileService?.getCoreAndBaseInfo?.("nodeStore", uids)), 3000)) ?? null;
    } catch {
      profiles = null;
    }
    let uinMap: Map<string, string> | undefined;
    try {
      const missing = uids.filter((uid) => !profiles?.get(uid)?.coreInfo?.uin);
      if (missing.length) {
        const converted = await this.#session.getUixConvertService?.()?.getUin?.(missing);
        uinMap = converted?.uinInfo;
      }
    } catch {
      uinMap = undefined;
    }
    const users: Array<Record<string, unknown>> = [];
    for (const uid of uids) {
      const profile = profiles?.get(uid);
      const uin = profile?.coreInfo?.uin ?? uinMap?.get(uid);
      if (!uin) continue;
      users.push({
        user_id: numberId(uin),
        nickname: profile?.coreInfo?.nick ?? "",
        remark: profile?.coreInfo?.remark ?? "",
      });
    }
    return users;
  }

  async getGroupList(force = false): Promise<Array<Record<string, unknown>>> {
    const service = this.#session.getGroupService?.();
    if (!service?.getGroupList) return [];
    const groups = await this.#waitGroupList(service, force);
    return groups.map((group) => ({
      group_id: numberId(group.groupCode),
      group_name: group.groupName ?? "",
      group_remark: group.remarkName ?? "",
      member_count: Number(group.memberCount ?? 0),
      max_member_count: Number(group.maxMember ?? 0),
      group_all_shut: Number(group.groupShutupExpireTime ?? 0) > 0 ? -1 : 0,
    }));
  }

  async getGroupMemberList(groupId: number | string, force = false): Promise<Array<Record<string, unknown>>> {
    const members = await this.#loadGroupMembers(String(groupId), force);
    return [...members.values()]
      .map((member) => this.#groupMemberPayload(member, String(groupId)))
      .filter((member) => numberId(member.user_id as number) > 0);
  }

  async getGroupMemberInfo(groupId: number | string, userId: number | string): Promise<Record<string, unknown>> {
    const members = await this.#loadGroupMembers(String(groupId), true);
    const wanted = String(userId);
    const member = [...members.values()].find((item) => String(item.uin) === wanted || String(item.uid) === wanted);
    if (!member) throw new Error("群成员不存在");
    return this.#groupMemberPayload(member, String(groupId));
  }

  async getStrangerInfo(userId: number | string): Promise<Record<string, unknown>> {
    const uin = String(userId);
    const uid = await this.resolveUidByUin(uin);
    const profileService = this.#session.getProfileService?.();
    try {
      const detail = await withTimeout(Promise.resolve(profileService?.getUserDetailInfo?.(uid)), 4000);
      if (detail) {
        return { user_id: numberId(uin), nickname: detail.nick ?? "" };
      }
    } catch {
      // Fall through.
    }
    return { user_id: numberId(uin), nickname: "" };
  }

  async setGroupBan(groupId: string, userId: string, duration: number): Promise<void> {
    const service = this.#session.getGroupService?.();
    if (!service?.setMemberShutUp) throw new Error("QQ 群禁言接口不可用");
    const uid = await this.resolveUidByUin(userId);
    const result = await service.setMemberShutUp(groupId, [{ uid, timeStamp: Math.max(0, duration) }]);
    if (result?.result !== 0) throw new Error(result?.errMsg || "禁言失败");
  }

  async setGroupWholeBan(groupId: string, enable: boolean): Promise<void> {
    const service = this.#session.getGroupService?.();
    if (!service?.setGroupShutUp) throw new Error("QQ 全员禁言接口不可用");
    const result = await service.setGroupShutUp(groupId, enable);
    if (result?.result !== 0) throw new Error(result?.errMsg || "全员禁言失败");
  }

  async kickGroupMember(groupId: string, userId: string, rejectForever: boolean): Promise<void> {
    const service = this.#session.getGroupService?.();
    if (!service?.kickMember) throw new Error("QQ 踢人接口不可用");
    const uid = await this.resolveUidByUin(userId);
    await service.kickMember(groupId, [uid], rejectForever, "");
  }

  async setGroupCard(groupId: string, userId: string, card: string): Promise<void> {
    const service = this.#session.getGroupService?.();
    if (!service?.modifyMemberCardName) throw new Error("QQ 群名片接口不可用");
    const uid = await this.resolveUidByUin(userId);
    await service.modifyMemberCardName(groupId, uid, card);
  }

  async setGroupName(groupId: string, name: string): Promise<void> {
    const service = this.#session.getGroupService?.();
    if (!service?.modifyGroupName) throw new Error("QQ 群名称接口不可用");
    let result = await service.modifyGroupName(groupId, name);
    if (result?.result === 1287) result = await service.modifyGroupName(groupId, name, true);
    if (result?.result !== 0) throw new Error(result?.errMsg || "修改群名失败");
  }

  async #waitForMsgService(): Promise<QQMessageService> {
    for (let i = 0; i < 60; i += 1) {
      const service = this.#session.getMsgService?.();
      if (service?.addKernelMsgListener) return service;
      await sleep(500);
    }
    throw new Error("等待 QQ 消息服务超时");
  }

  async #resolveNickname(): Promise<void> {
    const profile = this.#session.getProfileService?.();
    try {
      const detail = await withTimeout(Promise.resolve(profile?.getUserDetailInfo?.(this.#self.uid)), 3000);
      const nickname = detail?.nick
        ?? detail?.coreInfo?.nick
        ?? detail?.simpleInfo?.coreInfo?.nick
        ?? detail?.commonExt?.nick;
      if (typeof nickname === "string" && nickname) this.#self = { ...this.#self, nick: nickname };
    } catch {
      // Nickname is informational only.
    }
  }

  #attachBuddyListener(): void {
    const service = this.#session.getBuddyService?.();
    if (!service?.addKernelBuddyListener) return;
    this.#buddyService = service;
    try {
      this.#buddyListenerId = service.addKernelBuddyListener({
        onBuddyReqChange: (notify: unknown) => {
          void this.#handleBuddyRequests(notify).catch((error) => this.#log.warn("[onebot] buddy request event failed", error));
        },
      });
    } catch (error) {
      this.#log.warn("[onebot] unable to attach buddy listener", error);
    }
  }

  #attachGroupListener(): void {
    const service = this.#session.getGroupService?.();
    if (!service?.addKernelGroupListener) return;
    this.#groupService = service;
    try {
      this.#groupListenerId = service.addKernelGroupListener({
        onGroupNotifiesUpdated: (_doubt: unknown, notifies: GroupNotify[]) => {
          void this.#handleGroupNotifies(notifies).catch((error) => this.#log.warn("[onebot] group notify event failed", error));
        },
        onGroupSingleScreenNotifies: (_doubt: unknown, _seq: unknown, notifies: GroupNotify[]) => {
          void this.#handleGroupNotifies(notifies).catch((error) => this.#log.warn("[onebot] group notify event failed", error));
        },
      });
    } catch (error) {
      this.#log.warn("[onebot] unable to attach group listener", error);
    }
  }

  async #handleBuddyRequests(notify: unknown): Promise<void> {
    if (!notify || typeof notify !== "object") return;
    const record = notify as Record<string, unknown>;
    const requests = Array.isArray(record.buddyReqs) ? record.buddyReqs as BuddyReq[] : [];
    for (const request of requests) {
      if (!request?.friendUid || request.isInitiator || request.isDecide) continue;
      const flag = String(request.reqTime ?? request.friendUid);
      if (this.#buddyRequests.has(flag)) continue;
      this.#buddyRequests.set(flag, request);
      const userId = numberId(await this.resolveUinByUid(request.friendUid));
      if (!userId) continue;
      this.#options.onEvent({
        time: secondsOf(request.reqTime),
        self_id: numberId(this.#self.uin),
        post_type: "request",
        request_type: "friend",
        user_id: userId,
        comment: String(request.extWords ?? ""),
        flag,
      });
    }
  }

  async #handleGroupNotifies(notifies: GroupNotify[]): Promise<void> {
    if (!Array.isArray(notifies)) return;
    for (const notify of notifies) {
      if (!notify || !notify.seq) continue;
      const key = `${notify.seq}:${notify.type}:${notify.status}`;
      if (this.#seenNotices.has(key)) continue;
      this.#seenNotices.add(key);
      if (this.#seenNotices.size > 5000) {
        const first = this.#seenNotices.values().next().value as string | undefined;
        if (first) this.#seenNotices.delete(first);
      }
      this.#groupNotifies.set(String(notify.seq), notify);
      const groupId = numberId(notify.group?.groupCode);
      const groupName = notify.group?.groupName ?? "";
      const targetUin = numberId(await this.resolveUinByUid(notify.user1?.uid ?? ""));
      const operatorUin = numberId(await this.resolveUinByUid(notify.user2?.uid ?? ""));
      const time = secondsOf(notify.actionTime);
      const base = {
        time,
        self_id: numberId(this.#self.uin),
        post_type: "notice",
        group_id: groupId,
        user_id: targetUin,
        operator_id: operatorUin,
      };
      if ((notify.type === 5 || notify.type === 7) && notify.status === 1) {
        this.#options.onEvent({
          time,
          self_id: numberId(this.#self.uin),
          post_type: "request",
          request_type: "group",
          sub_type: notify.type === 7 ? "add" : "invite",
          group_id: groupId,
          user_id: targetUin,
          comment: String(notify.postscript ?? ""),
          flag: String(notify.seq),
        });
        continue;
      }
      if (notify.type === 8 || notify.type === 12 || notify.type === 13) {
        this.#options.onEvent({
          ...base,
          notice_type: "group_admin",
          sub_type: notify.type === 8 ? "set" : "unset",
        });
      } else if (notify.type === 9 || notify.type === 10 || notify.type === 11) {
        this.#options.onEvent({
          ...base,
          notice_type: "group_decrease",
          sub_type: notify.type === 11 ? "leave" : "kick",
        });
      } else if (notify.type === 4 || notify.type === 6) {
        this.#options.onEvent({
          ...base,
          notice_type: "group_increase",
          sub_type: "approve",
        });
      } else if (this.#options.emitRawEvents) {
        this.#options.onEvent({
          time,
          self_id: numberId(this.#self.uin),
          post_type: "notice",
          notice_type: "group_notify",
          group_id: groupId,
          group_name: groupName,
          raw: toJsonSafe(notify),
        });
      }
    }
  }

  async #sendElements(peer: PeerLike, elements: unknown[]): Promise<{ message_id: number }> {
    const msgService = this.#msgService ?? this.#session.getMsgService?.();
    if (!msgService) throw new Error("QQ 消息服务尚未就绪");
    const chatType = peer.chatType;
    const time = String(this.#session.getMSFService?.()?.getServerTime?.() ?? Math.floor(Date.now() / 1000));
    const tag = msgService.generateMsgUniqueId?.(chatType, time) ?? `pnt-${Date.now()}-${Math.random()}`;
    const sendPeer = { ...peer, guildId: tag };
    const pending = new Promise<RawMessage | null>((resolve) => {
      const timer = setTimeout(() => {
        this.#pending.delete(tag);
        resolve(null);
      }, 8000);
      timer.unref?.();
      this.#pending.set(tag, { resolve, timer });
    });
    const result = await Promise.resolve(msgService.sendMsg("0", sendPeer, elements, new Map())) as GeneralCallResult;
    if (result && typeof result.result === "number" && result.result !== 0) {
      this.#cancelPending(tag);
      throw new Error(result.errMsg || `发送失败 (${result.result})`);
    }
    const raw = await pending;
    if (!raw || !raw.msgId) return { message_id: this.#syntheticId(peer) };
    const shortId = this.#ids.register(peer, raw as unknown as RawMessageLike);
    if (this.#options.reportSelfMessage) await this.#emitRaw(raw, peer, "message_sent");
    return { message_id: shortId };
  }

  #syntheticId(peer: PeerLike): number {
    return this.#ids.registerSynthetic(peer, {
      msgId: `local-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      msgSeq: "",
      msgTime: String(Math.floor(Date.now() / 1000)),
      chatType: peer.chatType,
      peerUid: peer.peerUid,
      senderUid: this.#self.uid,
      senderUin: this.#self.uin,
      guildId: "",
    });
  }

  #cancelPending(tag: string): void {
    const item = this.#pending.get(tag);
    if (!item) return;
    clearTimeout(item.timer);
    this.#pending.delete(tag);
    item.resolve(null);
  }

  #takePendingRaw(raw: RawMessage): boolean {
    const tag = raw.guildId;
    if (!tag) return false;
    const pending = this.#pending.get(tag);
    if (!pending) return false;
    clearTimeout(pending.timer);
    this.#pending.delete(tag);
    pending.resolve(raw);
    return true;
  }

  async #handleSent(messages: RawMessage[]): Promise<void> {
    for (const message of messages) {
      this.#takePendingRaw(message);
      if (!this.#options.reportSelfMessage) continue;
      if (String(message.senderUin) !== String(this.#self.uin)) continue;
      const sendStatus = Number(message.sendStatus);
      if (sendStatus !== SendStatus.SUCCESS && sendStatus !== SendStatus.SUCCESS_NOSEQ && sendStatus !== SendStatus.SENDING) continue;
      const peer = { chatType: message.chatType, peerUid: message.peerUid, guildId: "" };
      await this.#emitRaw(message, peer, "message_sent");
    }
  }

  async #handleIncoming(messages: RawMessage[]): Promise<void> {
    for (const message of messages) {
      if (!message || typeof message !== "object") continue;
      if (String(message.senderUin) === String(this.#self.uin)) continue;
      const peer = { chatType: message.chatType, peerUid: message.peerUid, guildId: "" };
      await this.#emitRaw(message, peer, "message");
    }
  }

  async #emitRaw(message: RawMessage, peer: PeerLike, postType: "message" | "message_sent"): Promise<void> {
    if (![ChatType.C2C, ChatType.GROUP, ChatType.TEMP_C2C_FROM_GROUP].includes(message.chatType as 1 | 2 | 100)) {
      return;
    }
    const dedupKey = `${postType}:${peer.chatType}:${peer.peerUid}:${message.msgId}`;
    if (this.#seen.has(dedupKey)) return;
    this.#seen.add(dedupKey);
    if (this.#seen.size > 5000) {
      const first = this.#seen.values().next().value as string | undefined;
      if (first) this.#seen.delete(first);
    }
    const shortId = this.#ids.register(peer, message as unknown as RawMessageLike);
    let senderUin = message.senderUin;
    if (!senderUin || senderUin === "0") senderUin = await this.resolveUinByUid(message.senderUid);
    if (this.#options.emitRawEvents) {
      this.#options.onEvent({
        time: secondsOf(message.msgTime),
        self_id: numberId(this.#self.uin),
        post_type: "qq_raw",
        sub_type: postType,
        raw: toJsonSafe(message),
      });
    }
    const group = message.chatType === ChatType.GROUP;
    if (group && postType === "message") {
      const fileElement = (message.elements ?? []).find((element) => element.fileElement)?.fileElement;
      if (fileElement) {
        const uploadKey = `group_upload:${message.peerUid}:${message.msgId}`;
        if (!this.#seenNotices.has(uploadKey)) {
          this.#seenNotices.add(uploadKey);
          this.#options.onEvent({
            time: secondsOf(message.msgTime),
            self_id: numberId(this.#self.uin),
            post_type: "notice",
            notice_type: "group_upload",
            group_id: numberId(message.peerUin || message.peerUid),
            user_id: numberId(senderUin),
            file: {
              id: fileElement.fileUuid ?? "",
              name: fileElement.fileName ?? "",
              size: Number(fileElement.fileSize ?? 0),
              busid: 0,
              ...(fileElement.filePath ? { path: fileElement.filePath } : {}),
            },
          });
        }
      }
    }
    const segments = await this.#convertElements(message, peer);
    const rawMessage = encodeCQ(segments);
    const event: OneBotEvent = {
      time: Number(message.msgTime) || Math.floor(Date.now() / 1000),
      self_id: numberId(this.#self.uin),
      post_type: postType,
      message_type: group ? "group" : "private",
      sub_type: group ? "normal" : message.chatType === ChatType.TEMP_C2C_FROM_GROUP ? "group" : "friend",
      message_id: shortId,
      message_seq: shortId,
      real_id: shortId,
      user_id: numberId(senderUin),
      raw_message: rawMessage,
      font: 14,
      message: this.#options.messageFormat === "string" ? rawMessage : segments,
      message_format: this.#options.messageFormat,
      sender: {
        user_id: numberId(senderUin),
        nickname: message.sendNickName ?? message.peerName ?? "",
        card: message.sendMemberName ?? "",
      },
      ...(group
        ? { group_id: numberId(message.peerUin || message.peerUid), group_name: message.peerName ?? "" }
        : {}),
    };
    this.#options.onEvent(event);
  }

  async #convertElements(message: RawMessage, peer: PeerLike): Promise<Segment[]> {
    const segments: Segment[] = [];
    for (const rawElement of message.elements ?? []) {
      const element = rawElement as Record<string, any>;
      let handled = true;
      if (element.textElement) {
        const atType = element.textElement.atType ?? AtType.UNKNOWN;
        if (atType === AtType.UNKNOWN) {
          const text = element.textElement.content ?? "";
          if (text) segments.push({ type: "text", data: { text } });
        } else {
          let qq = "all";
          if (atType !== AtType.ALL) {
            const atUid = element.textElement.atNtUid ?? "";
            qq = numberId(element.textElement.atUid)
              ? String(numberId(element.textElement.atUid))
              : await this.resolveUinByUid(atUid);
          }
          segments.push({ type: "at", data: { qq } });
        }
      } else if (element.faceElement) {
        segments.push({ type: "face", data: { id: String(element.faceElement.faceIndex ?? 0) } });
      } else if (element.marketFaceElement) {
        segments.push({
          type: "mface",
          data: {
            emoji_package_id: String(element.marketFaceElement.emojiPackageId ?? ""),
            emoji_id: String(element.marketFaceElement.emojiId ?? ""),
            key: String(element.marketFaceElement.key ?? ""),
            summary: element.marketFaceElement.faceName ?? "[商城表情]",
          },
        });
      } else if (element.picElement) {
        segments.push({
          type: "image",
          data: {
            file: element.picElement.fileName ?? "",
            url: element.picElement.originImageUrl ?? element.picElement.filePath ?? "",
            file_size: Number(element.picElement.fileSize ?? 0),
            summary: element.picElement.summary ?? "",
          },
        });
      } else if (element.fileElement) {
        segments.push({
          type: "file",
          data: {
            file: element.fileElement.fileName ?? "",
            file_size: Number(element.fileElement.fileSize ?? 0),
            ...(element.fileElement.filePath ? { path: element.fileElement.filePath } : {}),
            ...(element.fileElement.fileUuid ? { file_id: element.fileElement.fileUuid } : {}),
          },
        });
      } else if (element.pttElement) {
        segments.push({
          type: "record",
          data: {
            file: element.pttElement.fileName ?? "",
            ...(element.pttElement.filePath ? { path: element.pttElement.filePath } : {}),
          },
        });
      } else if (element.videoElement) {
        segments.push({
          type: "video",
          data: {
            file: element.videoElement.fileName ?? "",
            ...(element.videoElement.filePath ? { path: element.videoElement.filePath } : {}),
          },
        });
      } else if (element.replyElement) {
        const rawId = element.replyElement.replayMsgId ?? "";
        const reply = rawId ? this.#ids.byRaw(peer, rawId) : undefined;
        segments.push({ type: "reply", data: { id: reply?.shortId ?? 0, seq: reply?.shortId ?? 0 } });
      } else if (element.arkElement?.bytesData) {
        segments.push({ type: "json", data: { data: element.arkElement.bytesData } });
      } else if (element.multiForwardMsgElement) {
        segments.push({
          type: "forward",
          data: {
            id: message.msgId,
            res_id: String(element.multiForwardMsgElement.resId ?? ""),
            summary: element.multiForwardMsgElement.fileName ?? "",
          },
        });
      } else if (element.giphyElement) {
        segments.push({
          type: "gif",
          data: {
            id: String(element.giphyElement.id ?? ""),
            width: Number(element.giphyElement.width ?? 0),
            height: Number(element.giphyElement.height ?? 0),
          },
        });
      } else if (element.markdownElement) {
        segments.push({ type: "markdown", data: { content: String(element.markdownElement.content ?? "") } });
      } else if (element.grayTipElement || element.inlineKeyboardElement) {
        handled = false;
      } else {
        handled = false;
      }
      if (!handled) {
        segments.push({ type: "qq", data: { element: toJsonSafe(element) as any } });
      }
    }
    return segments.length ? segments : [{ type: "text", data: { text: "[暂不支持的消息类型]" } }];
  }

  async #buildElements(peer: PeerLike, segments: Segment[]): Promise<unknown[]> {
    const elements: unknown[] = [];
    for (const segment of segments) {
      switch (segment.type) {
        case "text":
          elements.push({
            elementType: ElementType.TEXT,
            elementId: "",
            textElement: {
              content: String(segment.data.text ?? ""),
              atType: AtType.UNKNOWN,
              atUid: "",
              atTinyId: "",
              atNtUid: "",
            },
          });
          break;
        case "at": {
          if (peer.chatType !== ChatType.GROUP) break;
          const qq = String(segment.data.qq ?? "");
          if (!qq) break;
          if (qq === "all") {
            elements.push({
              elementType: ElementType.TEXT,
              elementId: "",
              textElement: {
                content: "@全体成员",
                atType: AtType.ALL,
                atUid: "all",
                atTinyId: "all",
                atNtUid: "all",
              },
            });
            break;
          }
          const members = await this.#loadGroupMembers(peer.peerUid, false);
          const member = [...members.values()].find((item) => String(item.uin) === qq);
          if (!member) throw new Error(`群成员 ${qq} 不存在或缓存缺失`);
          elements.push({
            elementType: ElementType.TEXT,
            elementId: "",
            textElement: {
              content: `@${member.cardName || member.nick || qq}`,
              atType: AtType.ONE,
              atUid: qq,
              atTinyId: "",
              atNtUid: member.uid,
            },
          });
          break;
        }
        case "face": {
          const id = Number(segment.data.id ?? 0);
          if (!Number.isFinite(id) || id <= 0) throw new Error("无效的表情 ID");
          const faceType = id >= 222 ? 2 : 1;
          elements.push({
            elementType: ElementType.FACE,
            elementId: "",
            faceElement: {
              faceIndex: id,
              faceType,
              faceText: "",
              sourceType: 1,
              stickerType: faceType === 2 ? 2 : 0,
              packId: "",
              stickerId: "",
            },
          });
          break;
        }
        case "reply": {
          const entry = this.#ids.get(Number(segment.data.id ?? 0));
          if (!entry) throw new Error("回复的消息不存在或已过期");
          elements.push({
            elementType: ElementType.REPLY,
            elementId: "",
            replyElement: {
              replayMsgId: entry.raw.msgId,
              replayMsgSeq: entry.raw.msgSeq,
              senderUin: entry.raw.senderUin,
              senderUinStr: entry.raw.senderUin,
              replyMsgTime: entry.raw.msgTime,
              replyMsgClientSeq: (entry.raw as unknown as Record<string, unknown>).clientSeq,
              _replyMsgPeer: entry.peer,
            },
          });
          break;
        }
        case "json": {
          const data = segment.data.data;
          elements.push({
            elementType: ElementType.ARK,
            elementId: "",
            arkElement: { bytesData: typeof data === "string" ? data : JSON.stringify(data) },
          });
          break;
        }
        case "image": {
          const msgService = this.#msgService ?? this.#session.getMsgService?.();
          if (!msgService) throw new Error("QQ 消息服务尚未就绪");
          elements.push(await buildImageElement({
            msgService,
            tempDir: this.#options.tempDir,
            logger: this.#log,
          }, segment.data));
          break;
        }
        case "file": {
          const msgService = this.#msgService ?? this.#session.getMsgService?.();
          if (!msgService) throw new Error("QQ 消息服务尚未就绪");
          elements.push(await buildFileElement({
            msgService,
            tempDir: this.#options.tempDir,
            logger: this.#log,
          }, segment.data));
          break;
        }
        case "mface":
          elements.push(buildMarketFaceElement(segment.data));
          break;
        case "qq": {
          const raw = reviveJson(segment.data.element ?? segment.data);
          if (!raw || typeof raw !== "object" || typeof (raw as Record<string, unknown>).elementType !== "number") {
            throw new Error("qq 消息段需要 element 原始 QQ 元素对象");
          }
          elements.push(raw);
          break;
        }
        case "record":
        case "video":
        case "forward":
          throw new Error(`标准 ${segment.type} 发送尚未实现；可使用 qq 消息段透传原始元素，或通过 qq_call 上传后发送`);
        default:
          throw new Error(`不支持的 OneBot 消息段: ${segment.type}`);
      }
    }
    return elements;
  }

  async #loadGroupMembers(groupCode: string, force: boolean): Promise<Map<string, QQGroupMember>> {
    const cached = this.#memberCache.get(groupCode);
    if (cached && !force) return cached;
    const service = this.#session.getGroupService?.();
    if (!service?.getAllMemberList) return cached ?? new Map();
    const result = await service.getAllMemberList(groupCode, force);
    const infos = result?.result?.infos;
    if (infos instanceof Map) {
      if (this.#memberCache.size >= MAX_MEMBER_CACHE) {
        const first = this.#memberCache.keys().next().value as string | undefined;
        if (first) this.#memberCache.delete(first);
      }
      this.#memberCache.set(groupCode, infos);
      return infos;
    }
    return cached ?? new Map();
  }

  #groupMemberPayload(member: QQGroupMember, groupId: string): Record<string, unknown> {
    return {
      group_id: numberId(groupId),
      user_id: numberId(member.uin),
      nickname: member.nick ?? "",
      card: member.cardName ?? "",
      role: roleName(member.role),
      join_time: Number(member.joinTime ?? 0),
      last_sent_time: Number(member.lastSpeakTime ?? 0),
      shut_up_timestamp: Number(member.shutUpTime ?? 0),
      is_robot: Boolean(member.isRobot),
      sex: member.sex === 1 ? "male" : member.sex === 2 ? "female" : "unknown",
      age: Number(member.age ?? 0),
    };
  }

  async #waitGroupList(service: QQGroupService, force: boolean): Promise<QQGroup[]> {
    const addListener = service.addKernelGroupListener?.bind(service);
    const getGroupList = service.getGroupList?.bind(service);
    if (!addListener || !getGroupList) return [];
    return new Promise<QQGroup[]>((resolve) => {
      let listenerId: number | null = null;
      let settled = false;
      let timer: NodeJS.Timeout | null = null;
      const finish = (groups: QQGroup[]): void => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (listenerId !== null) {
          try { service.removeKernelGroupListener?.(listenerId); } catch { /* ignore */ }
        }
        resolve(groups);
      };
      const listener = {
        onGroupListUpdate: (_type: unknown, groups: QQGroup[]) => {
          if (Array.isArray(groups)) finish(groups);
        },
      };
      try {
        listenerId = addListener(listener);
      } catch {
        resolve([]);
        return;
      }
      timer = setTimeout(() => finish([]), 4000);
      timer.unref?.();
      Promise.resolve(getGroupList(force)).then((result) => {
        const record = result as unknown as Record<string, unknown>;
        const groups = record.groupList ?? record.groups ?? record.data;
        if (Array.isArray(groups)) finish(groups as QQGroup[]);
      }).catch(() => finish([]));
    });
  }

  async #handleRecall(chatType: number, peerUid: string, msgSeq: string): Promise<void> {
    const peer = { chatType, peerUid, guildId: "" };
    const entry = this.#ids.bySeq(peer, msgSeq);
    if (!entry) return;
    const raw = entry.raw as unknown as RawMessage;
    const group = chatType === ChatType.GROUP;
    const userId = numberId(raw.senderUin);
    const event: OneBotEvent = {
      time: Math.floor(Date.now() / 1000),
      self_id: numberId(this.#self.uin),
      post_type: "notice",
      notice_type: group ? "group_recall" : "friend_recall",
      message_id: entry.shortId,
      user_id: userId,
      operator_id: numberId(this.#self.uin),
      ...(group ? { group_id: numberId(raw.peerUin || peerUid) } : {}),
    };
    this.#options.onEvent(event);
  }
}
