export const ChatType = {
  C2C: 1,
  GROUP: 2,
  TEMP_C2C_FROM_GROUP: 100,
} as const;

export const ElementType = {
  TEXT: 1,
  PIC: 2,
  FILE: 3,
  PTT: 4,
  VIDEO: 5,
  FACE: 6,
  REPLY: 7,
  GRAY_TIP: 8,
  ARK: 10,
  MFACE: 11,
  MULTI_FORWARD: 16,
} as const;

export const AtType = {
  UNKNOWN: 0,
  ALL: 1,
  ONE: 2,
} as const;

export const SendStatus = {
  FAILED: 0,
  SENDING: 1,
  SUCCESS: 2,
  SUCCESS_NOSEQ: 3,
} as const;

export interface Peer {
  chatType: number;
  peerUid: string;
  guildId?: string;
}

export interface RawElement {
  elementType?: number;
  elementId?: string;
  textElement?: {
    content?: string;
    atType?: number;
    atUid?: string;
    atNtUid?: string;
    atTinyId?: string;
  };
  faceElement?: {
    faceIndex?: number;
    faceType?: number;
    faceText?: string;
    sourceType?: number;
    [key: string]: unknown;
  };
  picElement?: {
    fileName?: string;
    fileSize?: string | number;
    summary?: string;
    filePath?: string;
    originImageUrl?: string;
    fileUuid?: string;
    md5HexStr?: string;
    [key: string]: unknown;
  };
  fileElement?: {
    fileName?: string;
    fileSize?: string | number;
    fileUuid?: string;
    filePath?: string;
    [key: string]: unknown;
  };
  pttElement?: {
    fileName?: string;
    filePath?: string;
    fileSize?: string | number;
    [key: string]: unknown;
  };
  videoElement?: {
    fileName?: string;
    filePath?: string;
    fileSize?: string | number;
    [key: string]: unknown;
  };
  replyElement?: {
    replayMsgId?: string;
    replayMsgSeq?: string;
    senderUin?: string;
    senderUinStr?: string;
    replyMsgTime?: string;
    replyMsgClientSeq?: string;
    [key: string]: unknown;
  };
  arkElement?: {
    bytesData?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface RawMessage {
  guildId: string;
  msgRandom: string;
  msgId: string;
  msgTime: string;
  msgSeq: string;
  msgType: number;
  subMsgType: number;
  senderUid: string;
  senderUin: string;
  peerUid: string;
  peerUin: string;
  peerName: string;
  sendNickName: string;
  sendMemberName?: string;
  sendRemarkName?: string;
  chatType: number;
  sendStatus?: number;
  clientSeq?: string;
  elements: RawElement[];
  records?: RawMessage[];
  [key: string]: unknown;
}

export interface GeneralCallResult {
  result: number;
  errMsg?: string;
  [key: string]: unknown;
}

export interface QQMessageService {
  generateMsgUniqueId?(chatType: number, time: string): string;
  sendMsg(msgId: string, peer: Peer, elements: unknown[], extra: Map<number, unknown>): Promise<GeneralCallResult> | GeneralCallResult;
  addKernelMsgListener(listener: unknown): number | string;
  removeKernelMsgListener?(id: number | string): void;
  recallMsg?(peer: Peer, msgIds: string[]): Promise<GeneralCallResult>;
  getMsgsByMsgId?(peer: Peer, ids: string[]): Promise<GeneralCallResult & { msgList?: RawMessage[] }>;
  getRichMediaFilePathForGuild?(arg: {
    md5HexStr: string;
    fileName: string;
    elementType: number;
    elementSubType: number;
    thumbSize: number;
    needCreate: boolean;
    downloadType: number;
    file_uuid: string;
  }): string;
}

export interface QQGroupMember {
  uid: string;
  uin: string;
  nick: string;
  cardName?: string;
  role?: number;
  joinTime?: string;
  lastSpeakTime?: string;
  shutUpTime?: number;
  isRobot?: boolean;
  sex?: number;
  age?: number;
  [key: string]: unknown;
}

export interface QQGroup {
  groupCode: string;
  groupName: string;
  remarkName?: string;
  memberCount?: number;
  maxMember?: number;
  groupShutupExpireTime?: string;
  [key: string]: unknown;
}

export interface QQGroupService {
  getAllMemberList?(groupCode: string, forceFetch: boolean): Promise<{
    errCode?: number;
    errMsg?: string;
    result?: { infos?: Map<string, QQGroupMember> };
  }>;
  getGroupList?(force: boolean): Promise<GeneralCallResult>;
  getMemberInfo?(groupCode: string, uids: string[], forceFetch: boolean): Promise<GeneralCallResult>;
  addKernelGroupListener?(listener: unknown): number;
  removeKernelGroupListener?(id: number): void;
  kickMember?(groupCode: string, memberUids: string[], refuseForever: boolean, reason: string): Promise<void>;
  setMemberShutUp?(groupCode: string, memberTimes: Array<{ uid: string; timeStamp: number }>): Promise<GeneralCallResult>;
  setGroupShutUp?(groupCode: string, shutUp: boolean): Promise<GeneralCallResult>;
  modifyMemberCardName?(groupCode: string, uid: string, card: string): Promise<GeneralCallResult> | void;
  modifyGroupName?(groupCode: string, name: string, isNormalMember?: boolean): Promise<GeneralCallResult>;
  getUinByUids?(uids: string[]): Promise<{ uins: Map<string, string> }>;
  getUidByUins?(uins: string[]): Promise<{ uids: Map<string, string> }>;
  addKernelGroupListener?(listener: unknown): number;
  removeKernelGroupListener?(id: number): void;
  operateSysNotify?(doubt: boolean, arg: unknown): Promise<GeneralCallResult>;
  modifyMemberRole?(groupCode: string, uid: string, role: number): void;
  quitGroup?(groupCode: string, needDeleteLocalMsg?: boolean): Promise<GeneralCallResult>;
  destroyGroup?(groupCode: string): Promise<GeneralCallResult>;
}

export interface QQUixConvertService {
  getUin?(uids: string[]): Promise<{ uinInfo: Map<string, string> }>;
  getUid?(uins: string[]): Promise<{ uidInfo: Map<string, string> }>;
}

export interface QQBuddyService {
  getBuddyListV2?(callFrom: string, reqType: number): Promise<GeneralCallResult & { data?: Array<{ buddyUids?: string[] }> }>;
  getBuddyListV2?(callFrom: string, isPullRefresh: boolean, reqType: number): Promise<GeneralCallResult & { data?: Array<{ buddyUids?: string[] }> }>;
  getBuddyListFromCache?(reqType: number): Promise<Array<{ buddyUids?: string[] }>>;
  addKernelBuddyListener?(listener: unknown): number;
  removeKernelBuddyListener?(id: number): void;
  getBuddyReq?(): Promise<GeneralCallResult & { buddyReqs?: BuddyReq[]; unreadNums?: number }>;
  approvalFriendRequest?(arg: { friendUid: string; reqTime: string; accept: boolean }): Promise<void>;
  setBuddyRemark?(uid: string, remark: string): void;
  clearBuddyReqUnreadCnt?(): Promise<GeneralCallResult>;
}

export interface BuddyReq {
  friendUid: string;
  reqTime: string;
  extWords?: string;
  isInitiator?: boolean;
  isDecide?: boolean;
  isUnread?: boolean;
  reqType?: number;
  [key: string]: unknown;
}

export interface GroupNotify {
  seq: string;
  type: number;
  status: number;
  group: { groupCode: string; groupName?: string };
  user1?: { uid: string; nickName?: string };
  user2?: { uid: string; nickName?: string };
  actionUser?: { uid: string; nickName?: string };
  actionTime?: string;
  postscript?: string;
  [key: string]: unknown;
}

export interface QQProfileService {
  getCoreAndBaseInfo?(callFrom: string, uids: string[]): Promise<Map<string, any>> | Map<string, any>;
  getUserDetailInfo?(uid: string): Promise<any>;
  getUidByUin?(callFrom: string, uins: string[]): Map<string, string> | Promise<Map<string, string>>;
  getUinByUid?(callFrom: string, uids: string[]): Map<string, string> | Promise<Map<string, string>>;
}

export interface QQSession {
  getMsgService?(): QQMessageService;
  getGroupService?(): QQGroupService;
  getBuddyService?(): QQBuddyService;
  getProfileService?(): QQProfileService;
  getUixConvertService?(): QQUixConvertService;
  getMSFService?(): { getServerTime?(): string | number };
  [key: string]: unknown;
}

export interface QQLoginService {
  addKernelLoginListener?(listener: unknown): number | string;
  removeKernelLoginListener?(id: number | string): void;
  [key: string]: unknown;
}

export interface WrapperNodeApi {
  NodeIKernelLoginService?: {
    get?(): QQLoginService;
    [key: string]: unknown;
  };
  NodeIQQNTWrapperSession?: {
    create?(...args: unknown[]): QQSession;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface SelfInfo {
  uid: string;
  uin: string;
  nick: string;
}
