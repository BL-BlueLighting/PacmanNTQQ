export interface Segment {
  type: string;
  data: Record<string, string | number | boolean | undefined>;
}

export function escapeCQText(text: string): string {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/\[/g, "&#91;")
    .replace(/\]/g, "&#93;")
    .replace(/,/g, "&#44;");
}

export function unescapeCQText(text: string): string {
  return String(text)
    .replace(/&#44;/g, ",")
    .replace(/&#93;/g, "]")
    .replace(/&#91;/g, "[")
    .replace(/&amp;/g, "&");
}

export function encodeCQ(segments: Segment[]): string {
  return segments.map((segment) => {
    if (segment.type === "text") {
      return escapeCQText(String(segment.data.text ?? ""));
    }
    if (segment.type === "qq") return "[CQ:qq]";
    const values = Object.entries(segment.data)
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .map(([key, value]) => `${key}=${escapeCQText(String(value))}`)
      .join(",");
    return `[CQ:${segment.type}${values ? `,${values}` : ""}]`;
  }).join("");
}

function parseCQData(raw: string): Record<string, string> {
  const output: Record<string, string> = {};
  for (const part of raw.split(",")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    output[part.slice(0, index)] = unescapeCQText(part.slice(index + 1));
  }
  return output;
}

export function decodeCQ(text: string, autoEscape = false): Segment[] {
  if (autoEscape) return [{ type: "text", data: { text } }];
  const segments: Segment[] = [];
  let offset = 0;
  const pattern = /\[CQ:([A-Za-z0-9_-]+)(?:,([^\]]*))?\]/g;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > offset) {
      segments.push({ type: "text", data: { text: unescapeCQText(text.slice(offset, index)) } });
    }
    segments.push({ type: match[1] ?? "unknown", data: parseCQData(match[2] ?? "") });
    offset = index + match[0].length;
  }
  if (offset < text.length) {
    segments.push({ type: "text", data: { text: unescapeCQText(text.slice(offset)) } });
  }
  return segments.filter((segment) => segment.type !== "text" || String(segment.data.text ?? ""));
}

export function normalizeMessage(message: unknown, autoEscape = false): Segment[] {
  if (typeof message === "string") return decodeCQ(message, autoEscape);
  if (Array.isArray(message)) {
    const segments: Segment[] = [];
    for (const item of message) {
      if (!item || typeof item !== "object") continue;
      const value = item as Record<string, unknown>;
      if (typeof value.type !== "string") continue;
      segments.push({
        type: value.type,
        data: value.data && typeof value.data === "object"
          ? value.data as Record<string, string | number | boolean>
          : {},
      });
    }
    return segments;
  }
  if (message && typeof message === "object" && typeof (message as Segment).type === "string") {
    const segment = message as Segment;
    return [{ type: segment.type, data: segment.data ?? {} }];
  }
  return [];
}
