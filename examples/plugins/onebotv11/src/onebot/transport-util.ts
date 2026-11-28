import type { IncomingMessage, ServerResponse } from "node:http";
import type { Logger } from "../types.js";
import { OneBotCore } from "./core.js";
import type { OneBotApiResponse } from "./types.js";

const MAX_BODY = 16 * 1024 * 1024;

export function endpointTokenFromRequest(req: IncomingMessage, url: URL): string {
  const authorization = req.headers.authorization;
  if (typeof authorization === "string") {
    const bearer = /^Bearer\s+(.+)$/i.exec(authorization);
    if (bearer?.[1]) return bearer[1];
    if (authorization.trim()) return authorization.trim();
  }
  return url.searchParams.get("access_token") ?? "";
}

export function authorizeRequest(
  req: IncomingMessage,
  url: URL,
  token: string,
): boolean {
  return !token || endpointTokenFromRequest(req, url) === token;
}

export async function readBody(req: IncomingMessage): Promise<string> {
  let total = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > MAX_BODY) throw new Error("请求体过大");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function parseRequestBody(text: string, contentType: string | undefined): unknown {
  if (!text.trim()) return {};
  if (contentType?.includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(text));
  }
  return JSON.parse(text);
}

export function writeCors(res: ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
}

export async function handleHttpAction(
  core: OneBotCore,
  request: unknown,
  transport: string,
): Promise<OneBotApiResponse | OneBotApiResponse[]> {
  const requests = Array.isArray(request) ? request : [request];
  const results: OneBotApiResponse[] = [];
  for (const item of requests) {
    if (!item || typeof item !== "object") {
      results.push({ status: "failed", retcode: 1400, data: null, message: "请求格式错误" });
      continue;
    }
    const record = item as Record<string, unknown>;
    const action = typeof record.action === "string" ? record.action : "";
    const params = record.params && typeof record.params === "object" && !Array.isArray(record.params)
      ? record.params as Record<string, unknown>
      : {};
    const echo = record.echo;
    results.push(await core.dispatchAction(action, params, echo, transport));
  }
  return Array.isArray(request) ? results : results[0]!;
}

export function jsonSend(res: ServerResponse, statusCode: number, value: unknown): void {
  const body = JSON.stringify(value);
  writeCors(res);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Length", Buffer.byteLength(body));
  res.end(body);
}

export function logSafe(logger: Logger, label: string, error: unknown): void {
  logger.warn(label, error instanceof Error ? error.message : String(error));
}
