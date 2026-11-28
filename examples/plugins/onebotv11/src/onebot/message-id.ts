export interface PeerLike {
  chatType: number;
  peerUid: string;
  guildId?: string;
}

export interface RawMessageLike {
  msgId: string;
  msgSeq: string;
  msgTime: string;
  chatType: number;
  peerUid: string;
  peerUin?: string;
  senderUid: string;
  senderUin: string;
  guildId?: string;
  [key: string]: unknown;
}

export interface StoredMessage {
  shortId: number;
  peer: PeerLike;
  raw: RawMessageLike;
}

export class MessageIdStore {
  #next = 1;
  #byShort = new Map<number, StoredMessage>();
  #byRaw = new Map<string, number>();
  #bySeq = new Map<string, number>();
  readonly #limit: number;

  constructor(limit = 10_000) {
    this.#limit = limit;
  }

  register(peer: PeerLike, raw: RawMessageLike): number {
    const rawKey = this.#rawKey(peer, raw.msgId);
    const existing = this.#byRaw.get(rawKey);
    if (existing) return existing;
    const shortId = this.#next++;
    const entry: StoredMessage = { shortId, peer: { ...peer }, raw };
    this.#byShort.set(shortId, entry);
    this.#byRaw.set(rawKey, shortId);
    if (raw.msgSeq) this.#bySeq.set(this.#seqKey(peer, raw.msgSeq), shortId);
    this.#trim();
    return shortId;
  }

  registerSynthetic(peer: PeerLike, raw: RawMessageLike): number {
    return this.register(peer, raw);
  }

  get(shortId: number | string): StoredMessage | undefined {
    return this.#byShort.get(Number(shortId));
  }

  byRaw(peer: PeerLike, msgId: string): StoredMessage | undefined {
    const shortId = this.#byRaw.get(this.#rawKey(peer, msgId));
    return shortId ? this.#byShort.get(shortId) : undefined;
  }

  bySeq(peer: PeerLike, seq: string): StoredMessage | undefined {
    const shortId = this.#bySeq.get(this.#seqKey(peer, seq));
    return shortId ? this.#byShort.get(shortId) : undefined;
  }

  #rawKey(peer: PeerLike, msgId: string): string {
    return `${peer.chatType}:${peer.peerUid}:${msgId}`;
  }

  #seqKey(peer: PeerLike, seq: string): string {
    return `${peer.chatType}:${peer.peerUid}:${seq}`;
  }

  #trim(): void {
    while (this.#byShort.size > this.#limit) {
      const oldest = this.#byShort.keys().next().value as number | undefined;
      if (oldest === undefined) return;
      const entry = this.#byShort.get(oldest);
      this.#byShort.delete(oldest);
      if (entry) {
        this.#byRaw.delete(this.#rawKey(entry.peer, entry.raw.msgId));
        if (entry.raw.msgSeq) this.#bySeq.delete(this.#seqKey(entry.peer, entry.raw.msgSeq));
      }
    }
  }
}
