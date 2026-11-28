import type { QQAdapter } from "../qq/adapter.js";
import { normalizeMessage, type Segment } from "./cq.js";
import { OneBotCore } from "./core.js";
import type { Logger } from "../types.js";

interface ActionContext {
  getAdapter(): QQAdapter | null;
  getSelf(): { user_id: number; nickname: string } | null;
  version: string;
}

function requireAdapter(context: ActionContext): QQAdapter {
  const adapter = context.getAdapter();
  if (!adapter) throw new Error("QQ 会话尚未就绪");
  return adapter;
}

function int(value: unknown, label: string): number {
  const result = Number(value);
  if (!Number.isFinite(result)) throw new Error(`${label} 无效`);
  return result;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string" || !value) throw new Error(`${label} 不能为空`);
  return value;
}

function idText(value: unknown, label: string): string {
  if (typeof value === "string" && value) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  throw new Error(`${label} 不能为空`);
}

function booleanValue(value: unknown, fallback = false): boolean {
  if (typeof value === "string") return value === "true" || value === "1";
  if (typeof value === "boolean") return value;
  return fallback;
}

function messageSegments(params: Record<string, unknown>): Segment[] {
  return normalizeMessage(params.message, booleanValue(params.auto_escape));
}

export function registerActions(core: OneBotCore, context: ActionContext, logger: Logger): void {
  core.registerAction("get_login_info", () => {
    const self = context.getSelf();
    if (!self) throw new Error("QQ 尚未登录");
    return { user_id: self.user_id, nickname: self.nickname };
  });

  core.registerAction("get_version_info", () => ({
    app_name: "PacmanNTQQ",
    app_version: context.version,
    protocol_version: "v11",
    extra: { onebot: "pacmanntqq-onebotv11" },
  }));

  core.registerAction("get_status", () => {
    const coreStatus = core.getStatus();
    return {
      online: coreStatus.online,
      good: coreStatus.online,
      app_initialized: true,
      app_enabled: true,
      plugins_good: true,
      stat: {
        uptime: coreStatus.uptime,
        actions: coreStatus.actions,
        transports: coreStatus.transports,
      },
    };
  });

  core.registerAction("can_send_image", () => ({ yes: context.getAdapter() !== null }));
  core.registerAction("can_send_record", () => ({ yes: false }));

  const resolvePeer = async (
    params: Record<string, unknown>,
    forcedChatType?: 1 | 2,
  ): Promise<{ chatType: 1 | 2; peerUid: string; guildId: string }> => {
    const adapter = requireAdapter(context);
    const chatType = forcedChatType
      ?? (params.message_type === "group" || (params.group_id !== undefined && params.user_id === undefined) ? 2 : 1);
    const peerUid = chatType === 2
      ? idText(params.group_id, "group_id")
      : await adapter.resolveUidByUin(idText(params.user_id, "user_id"));
    return { chatType, peerUid, guildId: "" };
  };

  const send = async (params: Record<string, unknown>, chatType: 1 | 2) => {
    const adapter = requireAdapter(context);
    return adapter.sendMessage(await resolvePeer(params, chatType), messageSegments(params));
  };

  core.registerAction("send_private_msg", (params) => send(params, 1));
  core.registerAction("send_group_msg", (params) => send(params, 2));
  core.registerAction("send_msg", async (params) => {
    if (params.message_type === "group" || (params.group_id !== undefined && params.user_id === undefined)) {
      return send(params, 2);
    }
    if (params.message_type === "private" || params.user_id !== undefined) {
      return send(params, 1);
    }
    throw new Error("send_msg 需要 user_id 或 group_id");
  });

  core.registerAction("get_msg", async (params) => {
    const adapter = requireAdapter(context);
    const message = await adapter.getMessage(int(params.message_id, "message_id"));
    if (!message) throw new Error("消息不存在或已过期");
    return message;
  });

  core.registerAction("delete_msg", async (params) => {
    const adapter = requireAdapter(context);
    await adapter.recall(int(params.message_id, "message_id"));
    return null;
  });

  core.registerAction("get_friend_list", async () => {
    return requireAdapter(context).getFriendList();
  });

  core.registerAction("get_group_list", async (params) => {
    return requireAdapter(context).getGroupList(booleanValue(params.no_cache));
  });

  core.registerAction("get_group_member_list", async (params) => {
    return requireAdapter(context).getGroupMemberList(
      idText(params.group_id, "group_id"),
      booleanValue(params.no_cache),
    );
  });

  core.registerAction("get_group_member_info", async (params) => {
    return requireAdapter(context).getGroupMemberInfo(
      idText(params.group_id, "group_id"),
      idText(params.user_id, "user_id"),
    );
  });

  core.registerAction("get_stranger_info", async (params) => {
    return requireAdapter(context).getStrangerInfo(int(params.user_id, "user_id"));
  });

  core.registerAction("set_group_ban", async (params) => {
    await requireAdapter(context).setGroupBan(
      idText(params.group_id, "group_id"),
      idText(params.user_id, "user_id"),
      int(params.duration ?? 1800, "duration"),
    );
    return null;
  });

  core.registerAction("set_group_whole_ban", async (params) => {
    await requireAdapter(context).setGroupWholeBan(
      idText(params.group_id, "group_id"),
      booleanValue(params.enable, true),
    );
    return null;
  });

  core.registerAction("set_group_kick", async (params) => {
    await requireAdapter(context).kickGroupMember(
      idText(params.group_id, "group_id"),
      idText(params.user_id, "user_id"),
      booleanValue(params.reject_add_request),
    );
    return null;
  });

  core.registerAction("set_group_card", async (params) => {
    await requireAdapter(context).setGroupCard(
      idText(params.group_id, "group_id"),
      idText(params.user_id, "user_id"),
      String(params.card ?? ""),
    );
    return null;
  });

  core.registerAction("set_group_name", async (params) => {
    await requireAdapter(context).setGroupName(
      idText(params.group_id, "group_id"),
      text(params.group_name, "group_name"),
    );
    return null;
  });

  core.registerAction("get_group_info", async (params) => {
    return requireAdapter(context).getGroupInfo(idText(params.group_id, "group_id"));
  });

  core.registerAction("set_group_admin", async (params) => {
    await requireAdapter(context).setGroupAdmin(
      idText(params.group_id, "group_id"),
      idText(params.user_id, "user_id"),
      booleanValue(params.enable, true),
    );
    return null;
  });

  core.registerAction("set_group_leave", async (params) => {
    await requireAdapter(context).leaveGroup(
      idText(params.group_id, "group_id"),
      booleanValue(params.is_dismiss, false),
    );
    return null;
  });

  core.registerAction("set_friend_add_request", async (params) => {
    await requireAdapter(context).requestFriend(
      idText(params.flag, "flag"),
      booleanValue(params.approve, true),
      typeof params.remark === "string" ? params.remark : undefined,
    );
    return null;
  });

  core.registerAction("set_group_add_request", async (params) => {
    await requireAdapter(context).requestGroup(
      idText(params.flag, "flag"),
      booleanValue(params.approve, true),
      typeof params.reason === "string" ? params.reason : " ",
    );
    return null;
  });

  core.registerAction("qq_send_raw_msg", async (params) => {
    const adapter = requireAdapter(context);
    const elements = Array.isArray(params.elements) ? params.elements : [];
    return adapter.sendRawMessage(await resolvePeer(params), elements);
  });

  core.registerAction("qq_call", async (params) => {
    const adapter = requireAdapter(context);
    const args = Array.isArray(params.args) ? params.args : [];
    return adapter.callQQService(
      text(params.service, "service"),
      text(params.method, "method"),
      args,
    );
  });

  core.registerAction("qq_services", () => {
    return requireAdapter(context).listQQServices();
  });

  logger.info(`[onebot] registered ${core.getStatus().actions} actions`);
}
