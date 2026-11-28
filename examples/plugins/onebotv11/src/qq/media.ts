import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Logger } from "../types.js";
import { ElementType, type QQMessageService } from "./types.js";

const MAX_MEDIA_BYTES = 50 * 1024 * 1024;

const PIC_TYPE_BY_EXT: Record<string, number> = {
  png: 1001,
  apng: 2001,
  jpg: 1000,
  jpeg: 1000,
  gif: 2000,
  webp: 1002,
  bmp: 1005,
};

interface MediaContext {
  msgService: QQMessageService;
  tempDir: string;
  logger: Logger;
}

interface ResolvedSource {
  filePath: string;
  fileName: string;
  isTemp: boolean;
}

function randomName(extension: string): string {
  return `pnt-${crypto.randomUUID()}${extension ? `.${extension}` : ""}`;
}

function extensionFromName(name: string): string {
  return path.extname(name).slice(1).toLowerCase();
}

function safeName(value: string): string {
  return path.basename(value).replace(/[^\w.\-]+/g, "_").slice(0, 180) || "media";
}

function imageInfo(buffer: Buffer): { ext: string; picType: number; width: number; height: number } | null {
  if (buffer.length >= 24 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    const apng = buffer.includes(Buffer.from("acTL"));
    return { ext: apng ? "apng" : "png", picType: apng ? 2001 : 1001, width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.length >= 10 && buffer.subarray(0, 3).toString("ascii") === "GIF") {
    return { ext: "gif", picType: 2000, width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  }
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) { offset += 1; continue; }
      const marker = buffer[offset + 1]!;
      if (marker >= 0xc0 && marker <= 0xc3) {
        return {
          ext: "jpg",
          picType: PIC_TYPE_BY_EXT.jpg!,
          height: buffer.readUInt16BE(offset + 5),
          width: buffer.readUInt16BE(offset + 7),
        };
      }
      const length = buffer.readUInt16BE(offset + 2);
      if (!length) break;
      offset += 2 + length;
    }
    return { ext: "jpg", picType: PIC_TYPE_BY_EXT.jpg!, width: 0, height: 0 };
  }
  if (buffer.length >= 30 && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    const kind = buffer.subarray(12, 16).toString("ascii");
    if (kind === "VP8X") {
      return {
        ext: "webp",
        picType: PIC_TYPE_BY_EXT.webp!,
        width: 1 + buffer.readUIntLE(24, 3),
        height: 1 + buffer.readUIntLE(27, 3),
      };
    }
    if (kind === "VP8L" && buffer.length >= 25) {
      const bits = buffer.readUInt32LE(21);
      return {
        ext: "webp",
        picType: PIC_TYPE_BY_EXT.webp!,
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    return { ext: "webp", picType: PIC_TYPE_BY_EXT.webp!, width: 0, height: 0 };
  }
  if (buffer.length >= 26 && buffer.subarray(0, 2).toString("ascii") === "BM") {
    return {
      ext: "bmp",
      picType: PIC_TYPE_BY_EXT.bmp!,
      width: Math.abs(buffer.readInt32LE(18)),
      height: Math.abs(buffer.readInt32LE(22)),
    };
  }
  return null;
}

async function download(url: string, tempDir: string): Promise<{ filePath: string; fileName: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  timer.unref?.();
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: "follow" });
    if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_MEDIA_BYTES) throw new Error("媒体文件超过 50 MiB");
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_MEDIA_BYTES) throw new Error("媒体文件超过 50 MiB");
    const urlName = safeName(decodeURIComponent(new URL(url).pathname.split("/").pop() || "remote-media"));
    const filePath = path.join(tempDir, randomName(extensionFromName(urlName)));
    fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(filePath, buffer, { mode: 0o600 });
    return { filePath, fileName: urlName };
  } finally {
    clearTimeout(timer);
  }
}

async function resolveSource(
  data: Record<string, string | number | boolean | undefined>,
  tempDir: string,
): Promise<ResolvedSource> {
  const fileField = typeof data.file === "string" ? data.file : "";
  const urlField = typeof data.url === "string" ? data.url : "";
  const preferredName = typeof data.name === "string" && data.name
    ? safeName(data.name)
    : typeof data.file_name === "string" && data.file_name
      ? safeName(data.file_name)
      : "";

  if (fileField.startsWith("base64://") || fileField.startsWith("data:")) {
    const base64 = fileField.startsWith("data:")
      ? fileField.slice(fileField.indexOf(",") + 1)
      : fileField.slice("base64://".length);
    const buffer = Buffer.from(base64, "base64");
    if (buffer.length > MAX_MEDIA_BYTES) throw new Error("媒体文件超过 50 MiB");
    const ext = extensionFromName(preferredName) || (imageInfo(buffer)?.ext ?? "bin");
    const fileName = preferredName || randomName(ext);
    const filePath = path.join(tempDir, randomName(ext));
    fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(filePath, buffer, { mode: 0o600 });
    return { filePath, fileName, isTemp: true };
  }

  const remote = fileField.startsWith("http://") || fileField.startsWith("https://")
    ? fileField
    : urlField.startsWith("http://") || urlField.startsWith("https://")
      ? urlField
      : "";
  if (remote) {
    const downloaded = await download(remote, tempDir);
    return {
      filePath: downloaded.filePath,
      fileName: preferredName || downloaded.fileName,
      isTemp: true,
    };
  }

  let localPath = fileField || urlField;
  if (localPath.startsWith("file://")) localPath = fileURLToPath(localPath);
  if (!localPath || !path.isAbsolute(localPath)) {
    throw new Error("媒体来源必须是 http(s) URL、base64://、data: URL、file:// 或绝对文件路径");
  }
  const stat = fs.statSync(localPath);
  if (!stat.isFile()) throw new Error(`媒体路径不是文件: ${localPath}`);
  if (stat.size > MAX_MEDIA_BYTES) throw new Error("媒体文件超过 50 MiB");
  return { filePath: localPath, fileName: preferredName || safeName(localPath), isTemp: false };
}

function mediaPathFor(
  context: MediaContext,
  source: ResolvedSource,
  elementType: number,
  elementSubType: number,
): string {
  const md5 = crypto.createHash("md5").update(fs.readFileSync(source.filePath)).digest("hex");
  const getter = context.msgService.getRichMediaFilePathForGuild;
  if (typeof getter !== "function") throw new Error("QQ 当前版本不支持构建媒体发送路径");
  const mediaPath = getter.call(context.msgService, {
    md5HexStr: md5,
    fileName: source.fileName,
    elementType,
    elementSubType,
    thumbSize: 0,
    needCreate: true,
    downloadType: 1,
    file_uuid: "",
  });
  if (!mediaPath || typeof mediaPath !== "string") throw new Error("QQ 未返回媒体保存路径");
  fs.mkdirSync(path.dirname(mediaPath), { recursive: true });
  fs.copyFileSync(source.filePath, mediaPath);
  return mediaPath;
}

export async function buildImageElement(
  context: MediaContext,
  data: Record<string, string | number | boolean | undefined>,
): Promise<unknown> {
  const source = await resolveSource(data, context.tempDir);
  try {
    const buffer = fs.readFileSync(source.filePath);
    const info = imageInfo(buffer);
    if (!info) throw new Error("无法识别图片格式（仅支持 PNG/JPEG/GIF/WebP/BMP）");
    const fileName = extensionFromName(source.fileName) === info.ext
      ? source.fileName
      : `${path.basename(source.fileName, path.extname(source.fileName))}.${info.ext}`;
    const withName = { ...source, fileName };
    const mediaPath = mediaPathFor(context, withName, ElementType.PIC, Number(data.sub_type ?? 0) || 0);
    return {
      elementType: ElementType.PIC,
      elementId: "",
      picElement: {
        md5HexStr: crypto.createHash("md5").update(buffer).digest("hex"),
        fileSize: String(buffer.length),
        picWidth: info.width,
        picHeight: info.height,
        fileName,
        sourcePath: mediaPath,
        original: true,
        picType: info.picType,
        picSubType: Number(data.sub_type ?? 0) || 0,
        fileUuid: "",
        fileSubId: "",
        thumbFileSize: 0,
        summary: String(data.summary ?? fileName),
      },
    };
  } finally {
    if (source.isTemp) fs.rmSync(source.filePath, { force: true });
  }
}

export async function buildFileElement(
  context: MediaContext,
  data: Record<string, string | number | boolean | undefined>,
): Promise<unknown> {
  const source = await resolveSource(data, context.tempDir);
  try {
    const stat = fs.statSync(source.filePath);
    if (!stat.size) throw new Error("文件大小为 0");
    const mediaPath = mediaPathFor(context, source, ElementType.FILE, 0);
    return {
      elementType: ElementType.FILE,
      elementId: "",
      fileElement: {
        fileName: source.fileName,
        folderId: String(data.folder_id ?? ""),
        filePath: mediaPath,
        fileSize: String(stat.size),
      },
    };
  } finally {
    if (source.isTemp) fs.rmSync(source.filePath, { force: true });
  }
}

export function buildMarketFaceElement(
  data: Record<string, string | number | boolean | undefined>,
): unknown {
  const packageId = String(data.emoji_package_id ?? data.package_id ?? "");
  const emojiId = String(data.emoji_id ?? data.id ?? "");
  if (!packageId || !emojiId) throw new Error("商城表情需要 emoji_package_id 和 emoji_id");
  return {
    elementType: ElementType.MFACE,
    elementId: "",
    marketFaceElement: {
      emojiPackageId: packageId,
      emojiId,
      key: String(data.key ?? ""),
      faceName: String(data.summary ?? "[商城表情]"),
    },
  };
}
