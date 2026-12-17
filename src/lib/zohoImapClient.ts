import tls from "tls";

export interface ParsedImapEmail {
  imapUid: number;
  messageId: string;
  inReplyTo?: string;
  references?: string;
  fromRaw: string;
  senderName: string;
  senderEmail: string;
  toRaw: string;
  recipientEmail: string;
  subject: string;
  dateIso: string;
  textBody: string;
  htmlBody: string;
  attachments: Array<{ filename: string; contentType: string; sizeApprox: number }>;
  isAutoReplyHeader: boolean;
}

export interface ImapFetchResult {
  ok: boolean;
  hostUsed?: string;
  messages: ParsedImapEmail[];
  highestUid: number;
  error?: string;
}

export function resolveImapHosts(customHost?: string, smtpHost?: string): string[] {
  const custom = String(customHost || "").trim();
  if (custom) return [custom];

  const smtp = String(smtpHost || "").toLowerCase();
  if (smtp.includes("zoho.com")) {
    return ["imappro.zoho.com", "imap.zoho.com"];
  }
  if (smtp.includes("smtppro.zoho.eu")) {
    return ["imappro.zoho.eu", "imap.zoho.eu"];
  }
  return ["imap.zoho.eu", "imappro.zoho.eu"];
}

function escapeImapQuoted(val: string): string {
  return String(val || "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"');
}

function translateImapErrorToSlovak(errMsg: string): string {
  const lower = errMsg.toLowerCase();
  if (lower.includes("imap access is disabled") || lower.includes("imap disabled")) {
    return "V Zoho Mail máte vypnutý IMAP prístup. Otvorte Zoho Mail → Settings (Ozubené koliesko) → Mail Accounts → IMAP Access a zapnite ho.";
  }
  if (lower.includes("application-specific password") || lower.includes("app password")) {
    return "Zoho vyžaduje App Password (heslo aplikácie) kvôli 2FA. Vygenerujte si ho v accounts.zoho.eu → Security → App Passwords a vložte do nastavení schránky.";
  }
  if (lower.includes("authentication failed") || lower.includes("invalid credentials")) {
    return "Nesprávny Zoho e-mail alebo heslo (App Password) pre IMAP prihlásenie.";
  }
  if (lower.includes("timeout") || lower.includes("timed out")) {
    return "Časový limit spojenia so Zoho IMAP serverom vypršal.";
  }
  return errMsg;
}

function normalizeCharset(raw: string | undefined): string {
  const c = String(raw || "utf-8")
    .trim()
    .toLowerCase()
    .replace(/["']/g, "");
  if (!c || c === "utf8" || c === "utf-8") return "utf-8";
  if (c === "cp1250" || c === "windows-1250" || c === "win-1250") return "windows-1250";
  if (c === "iso8859-2" || c === "iso-8859-2" || c === "latin2" || c === "latin-2") {
    return "iso-8859-2";
  }
  if (c === "iso8859-1" || c === "iso-8859-1" || c === "latin1" || c === "us-ascii" || c === "ascii") {
    return "windows-1252";
  }
  return c;
}

function decodeBufferWithCharset(buf: Buffer, charset?: string): string {
  const norm = normalizeCharset(charset);
  try {
    return new TextDecoder(norm).decode(buf);
  } catch {
    try {
      return new TextDecoder("utf-8").decode(buf);
    } catch {
      return buf.toString("latin1");
    }
  }
}

function decodeQuotedPrintableBuffer(raw: string): Buffer {
  // Odstráni soft line breaks (=\r\n alebo =\n)
  const unfolded = raw.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < unfolded.length; i++) {
    const ch = unfolded[i];
    if (ch === "=" && i + 2 < unfolded.length) {
      const hex = unfolded.slice(i + 1, i + 3);
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        bytes.push(parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    bytes.push(unfolded.charCodeAt(i) & 0xff);
  }
  return Buffer.from(bytes);
}

function decodeRfc2047(text: string): string {
  if (!text) return "";
  // Zlúčenie susedných encoded words podľa RFC 2047 (odstránenie medzier medzi nimi)
  const merged = text.replace(/\?=\s+=\?/g, "?==?");
  return merged.replace(/=\?([^?]+)\?([BQbq])\?([^?]*)\?=/g, (_, charset, encoding, payload) => {
    try {
      if (String(encoding).toUpperCase() === "B") {
        const buf = Buffer.from(payload, "base64");
        return decodeBufferWithCharset(buf, charset);
      }
      const qpReplaced = String(payload).replace(/_/g, " ");
      const buf = decodeQuotedPrintableBuffer(qpReplaced);
      return decodeBufferWithCharset(buf, charset);
    } catch {
      return payload;
    }
  });
}

function parseHeadersMap(headerBlock: string): Record<string, string[]> {
  const unfolded = headerBlock.replace(/\r?\n[ \t]+/g, " ");
  const map: Record<string, string[]> = {};
  for (const line of unfolded.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (!map[key]) map[key] = [];
    map[key].push(val);
  }
  return map;
}

function extractParam(headerVal: string, paramName: string): string | undefined {
  const re = new RegExp(`${paramName}\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^;\\s]+))`, "i");
  const m = headerVal.match(re);
  return m ? (m[1] || m[2] || m[3] || "").trim() : undefined;
}

function parseAddressField(rawVal: string): { name: string; email: string } {
  const decoded = decodeRfc2047(rawVal || "").trim();
  const angle = decoded.match(/^(.*?)\s*<([^>]+)>$/);
  if (angle) {
    return {
      name: angle[1].replace(/^["']|["']$/g, "").trim(),
      email: angle[2].trim().toLowerCase(),
    };
  }
  const emailMatch = decoded.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return {
    name: "",
    email: emailMatch ? emailMatch[0].toLowerCase() : decoded.toLowerCase(),
  };
}

export function stripHtmlBasic(html: string): string {
  return String(html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function splitHeaderAndBody(rawStr: string): { headerStr: string; bodyStr: string } {
  const crlfIdx = rawStr.indexOf("\r\n\r\n");
  const lfIdx = rawStr.indexOf("\n\n");
  if (crlfIdx >= 0 && (lfIdx < 0 || crlfIdx < lfIdx)) {
    return { headerStr: rawStr.slice(0, crlfIdx), bodyStr: rawStr.slice(crlfIdx + 4) };
  }
  if (lfIdx >= 0) {
    return { headerStr: rawStr.slice(0, lfIdx), bodyStr: rawStr.slice(lfIdx + 2) };
  }
  return { headerStr: rawStr, bodyStr: "" };
}

function collectMimeParts(
  rawPartStr: string,
  out: {
    textParts: string[];
    htmlParts: string[];
    attachments: Array<{ filename: string; contentType: string; sizeApprox: number }>;
  }
) {
  const { headerStr, bodyStr } = splitHeaderAndBody(rawPartStr);
  const headers = parseHeadersMap(headerStr);
  const contentTypeRaw = headers["content-type"]?.[0] || "text/plain; charset=utf-8";
  const contentType = contentTypeRaw.split(";")[0].trim().toLowerCase();
  const transferEncoding = (headers["content-transfer-encoding"]?.[0] || "7bit")
    .trim()
    .toLowerCase();
  const disposition = (headers["content-disposition"]?.[0] || "").trim().toLowerCase();

  if (contentType.startsWith("multipart/")) {
    const boundary = extractParam(contentTypeRaw, "boundary");
    if (boundary) {
      const marker = `--${boundary}`;
      const segments = bodyStr.split(marker);
      for (let i = 1; i < segments.length; i++) {
        let seg = segments[i];
        if (seg.startsWith("--")) break; // záverečný boundary --boundary--
        seg = seg.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
        if (seg.trim()) {
          collectMimeParts(seg, out);
        }
      }
      return;
    }
  }

  const filename =
    decodeRfc2047(extractParam(disposition, "filename") || extractParam(contentTypeRaw, "name") || "") ||
    "";

  if (disposition.startsWith("attachment") || (filename && !contentType.startsWith("text/"))) {
    out.attachments.push({
      filename: filename || `priloha.${contentType.split("/")[1] || "bin"}`,
      contentType,
      sizeApprox: Math.round((bodyStr.length * 3) / 4),
    });
    return;
  }

  if (contentType === "text/plain" || contentType === "text/html") {
    const charset = extractParam(contentTypeRaw, "charset");
    let decodedBuf: Buffer;
    if (transferEncoding === "base64") {
      decodedBuf = Buffer.from(bodyStr.replace(/\s+/g, ""), "base64");
    } else if (transferEncoding === "quoted-printable") {
      decodedBuf = decodeQuotedPrintableBuffer(bodyStr);
    } else {
      decodedBuf = Buffer.from(bodyStr, "latin1");
    }
    const decodedText = decodeBufferWithCharset(decodedBuf, charset);
    if (contentType === "text/plain") {
      out.textParts.push(decodedText.trim());
    } else {
      out.htmlParts.push(decodedText.trim());
    }
  }
}

export function parseRawEmailBuffer(
  rawBuf: Buffer,
  imapUid = 0,
  fallbackDateIso?: string
): ParsedImapEmail {
  const rawStr = rawBuf.toString("latin1");
  const { headerStr } = splitHeaderAndBody(rawStr);
  const headers = parseHeadersMap(headerStr);

  const fromRaw = decodeRfc2047(headers["from"]?.[0] || "");
  const toRaw = decodeRfc2047(headers["to"]?.[0] || headers["delivered-to"]?.[0] || "");
  const fromParsed = parseAddressField(fromRaw);
  const toParsed = parseAddressField(toRaw);

  const subject = decodeRfc2047(headers["subject"]?.[0] || "(Bez predmetu)").trim() || "(Bez predmetu)";
  const messageId = (headers["message-id"]?.[0] || "").trim() || `uid-${imapUid}@imap.zoho`;
  const inReplyTo = (headers["in-reply-to"]?.[0] || "").trim() || undefined;
  const references = (headers["references"]?.[0] || "").trim() || undefined;

  const autoSubmitted = (headers["auto-submitted"]?.[0] || "").trim().toLowerCase();
  const xAutoResp = (headers["x-auto-response-suppress"]?.[0] || "").trim();
  const precedence = (headers["precedence"]?.[0] || "").trim().toLowerCase();
  const isAutoReplyHeader =
    (Boolean(autoSubmitted) && autoSubmitted !== "no") ||
    Boolean(xAutoResp) ||
    precedence === "bulk" ||
    precedence === "auto_reply" ||
    precedence === "junk";

  let dateIso = fallbackDateIso || new Date().toISOString();
  const rawDate = headers["date"]?.[0];
  if (rawDate) {
    const parsedTime = Date.parse(rawDate);
    if (!Number.isNaN(parsedTime)) {
      dateIso = new Date(parsedTime).toISOString();
    }
  }

  const collected = {
    textParts: [] as string[],
    htmlParts: [] as string[],
    attachments: [] as Array<{ filename: string; contentType: string; sizeApprox: number }>,
  };
  collectMimeParts(rawStr, collected);

  const htmlBody = collected.htmlParts.join("\n").trim();
  const textBody = (
    collected.textParts.join("\n\n").trim() || stripHtmlBasic(htmlBody)
  ).slice(0, 12000);

  return {
    imapUid,
    messageId,
    inReplyTo,
    references,
    fromRaw,
    senderName: fromParsed.name,
    senderEmail: fromParsed.email,
    toRaw,
    recipientEmail: toParsed.email,
    subject,
    dateIso,
    textBody,
    htmlBody: htmlBody.slice(0, 12000),
    attachments: collected.attachments,
    isAutoReplyHeader,
  };
}

/**
 * Skontroluje, či buffer obsahuje ukončovací riadok pre IMAP príkaz `<tag> OK|NO|BAD`,
 * pričom korektne preskakuje bajtové literály `{N}\r\n<N bytes>`, aby sa obsah e-mailu
 * nikdy omylom nevyhodnotil ako koniec odpovede.
 */
function findImapTagCompletion(
  buf: Buffer,
  tag: string
): { done: boolean; status?: "OK" | "NO" | "BAD"; statusLine?: string; responseBuf?: Buffer } {
  let offset = 0;
  while (offset < buf.length) {
    const crlf = buf.indexOf("\r\n", offset);
    if (crlf === -1) break;

    const line = buf.subarray(offset, crlf).toString("latin1");
    offset = crlf + 2;

    if (line.startsWith(`${tag} `)) {
      const rest = line.slice(tag.length + 1).trim();
      const status = rest.startsWith("OK")
        ? "OK"
        : rest.startsWith("NO")
        ? "NO"
        : rest.startsWith("BAD")
        ? "BAD"
        : undefined;
      if (status) {
        return {
          done: true,
          status,
          statusLine: rest,
          responseBuf: buf.subarray(0, offset),
        };
      }
    }

    const litMatch = line.match(/\{(\d+)\}$/);
    if (litMatch) {
      const litBytes = parseInt(litMatch[1], 10);
      if (offset + litBytes > buf.length) {
        // Čakáme na ďalšie pakety literálu
        return { done: false };
      }
      offset += litBytes;
    }
  }
  return { done: false };
}

function parseUidFetchBuffer(respBuf: Buffer): Array<{ uid: number; internalDate?: string; raw: Buffer }> {
  const results: Array<{ uid: number; internalDate?: string; raw: Buffer }> = [];
  let pos = 0;

  while (pos < respBuf.length) {
    const fetchIdx = respBuf.indexOf(" FETCH (", pos);
    if (fetchIdx === -1) break;

    // Skontrolujeme, či pred " FETCH (" je "* <seq>"
    const lineStart = Math.max(0, respBuf.lastIndexOf("\r\n", fetchIdx));
    const prefix = respBuf.subarray(lineStart, fetchIdx).toString("latin1").trim();
    if (!prefix.startsWith("* ")) {
      pos = fetchIdx + 8;
      continue;
    }

    // Nájdi koniec otváracieho hlavičkového riadku (kde je {literalBytes}\r\n)
    const headerEnd = respBuf.indexOf("\r\n", fetchIdx);
    if (headerEnd === -1) break;

    const metaLine = respBuf.subarray(fetchIdx, headerEnd).toString("latin1");
    const uidMatch = metaLine.match(/\bUID\s+(\d+)\b/i);
    const dateMatch = metaLine.match(/\bINTERNALDATE\s+"([^"]+)"/i);
    const litMatch = metaLine.match(/\{(\d+)\}$/);

    if (uidMatch && litMatch) {
      const uid = parseInt(uidMatch[1], 10);
      const byteLen = parseInt(litMatch[1], 10);
      const dataStart = headerEnd + 2;
      const dataEnd = dataStart + byteLen;
      if (dataEnd <= respBuf.length) {
        let internalDate: string | undefined;
        if (dateMatch) {
          const t = Date.parse(dateMatch[1]);
          if (!Number.isNaN(t)) internalDate = new Date(t).toISOString();
        }
        results.push({
          uid,
          internalDate,
          raw: Buffer.from(respBuf.subarray(dataStart, dataEnd)),
        });
        pos = dataEnd;
        continue;
      }
    }
    pos = headerEnd + 2;
  }

  return results;
}

class SimpleImapSession {
  private socket: tls.TLSSocket;
  private buffer: Buffer = Buffer.alloc(0);
  private cmdCounter = 0;
  private onDataCallback: (() => void) | null = null;
  private closedError: string | null = null;

  constructor(host: string, port: number) {
    this.socket = tls.connect({
      host,
      port,
      servername: host,
      rejectUnauthorized: true,
    });
    this.socket.setTimeout(15000);
    this.socket.on("data", (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.onDataCallback?.();
    });
    this.socket.on("timeout", () => {
      this.closedError = "IMAP spojenie vypršalo (timeout).";
      this.socket.destroy();
      this.onDataCallback?.();
    });
    this.socket.on("error", (err: Error) => {
      this.closedError = err.message;
      this.onDataCallback?.();
    });
    this.socket.on("close", () => {
      this.onDataCallback?.();
    });
  }

  async waitForGreeting(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const check = () => {
        if (this.closedError) {
          this.onDataCallback = null;
          reject(new Error(this.closedError));
          return;
        }
        const crlf = this.buffer.indexOf("\r\n");
        if (crlf !== -1) {
          const line = this.buffer.subarray(0, crlf).toString("latin1");
          this.buffer = this.buffer.subarray(crlf + 2);
          this.onDataCallback = null;
          if (line.startsWith("* OK") || line.startsWith("* PREAUTH")) {
            resolve();
          } else {
            reject(new Error(`Neočakávaný IMAP pozdrav: ${line}`));
          }
        }
      };
      this.onDataCallback = check;
      check();
    });
  }

  async command(cmdBody: string): Promise<Buffer> {
    this.cmdCounter++;
    const tag = `F${this.cmdCounter}`;
    const wire = `${tag} ${cmdBody}\r\n`;

    return new Promise<Buffer>((resolve, reject) => {
      const check = () => {
        if (this.closedError) {
          this.onDataCallback = null;
          reject(new Error(this.closedError));
          return;
        }
        const comp = findImapTagCompletion(this.buffer, tag);
        if (comp.done && comp.responseBuf) {
          this.buffer = this.buffer.subarray(comp.responseBuf.length);
          this.onDataCallback = null;
          if (comp.status === "OK") {
            resolve(comp.responseBuf);
          } else {
            reject(new Error(comp.statusLine || `IMAP príkaz ${tag} zlyhal (${comp.status})`));
          }
        }
      };
      this.onDataCallback = check;
      this.socket.write(wire, "utf8");
      check();
    });
  }

  async close(): Promise<void> {
    try {
      await Promise.race([
        this.command("LOGOUT"),
        new Promise((r) => setTimeout(r, 1500)),
      ]);
    } catch {
      // ignore logout error
    }
    try {
      this.socket.destroy();
    } catch {
      // ignore
    }
  }
}

export async function fetchZohoInboxMessages(params: {
  hosts: string[];
  port?: number;
  user: string;
  pass: string;
  sinceUid?: number;
  maxMessages?: number;
}): Promise<ImapFetchResult> {
  const port = params.port || 993;
  const sinceUid = Math.max(0, params.sinceUid || 0);
  const maxMessages = Math.max(1, Math.min(60, params.maxMessages || 30));

  let lastError = "Nepodarilo sa pripojiť k Zoho IMAP serveru.";

  for (const host of params.hosts) {
    const session = new SimpleImapSession(host, port);
    try {
      await session.waitForGreeting();
      await session.command(
        `LOGIN "${escapeImapQuoted(params.user)}" "${escapeImapQuoted(params.pass)}"`
      );
      await session.command("SELECT INBOX");

      const searchBuf = await session.command("UID SEARCH ALL");
      const searchStr = searchBuf.toString("latin1");
      const uidLineMatch = searchStr.match(/^\*\s+SEARCH(?:\s+(.*))?$/im);
      const allUids = uidLineMatch && uidLineMatch[1]
        ? uidLineMatch[1]
            .trim()
            .split(/\s+/)
            .map((u) => parseInt(u, 10))
            .filter((n) => Number.isFinite(n) && n > sinceUid)
        : [];

      allUids.sort((a, b) => a - b);
      const targetUids = allUids.slice(-maxMessages);
      const messages: ParsedImapEmail[] = [];
      let highestUid = sinceUid;

      for (let i = 0; i < targetUids.length; i += 10) {
        const chunk = targetUids.slice(i, i + 10);
        const fetchBuf = await session.command(
          `UID FETCH ${chunk.join(",")} (UID INTERNALDATE BODY.PEEK[])`
        );
        const rawItems = parseUidFetchBuffer(fetchBuf);
        for (const item of rawItems) {
          if (item.uid > highestUid) highestUid = item.uid;
          messages.push(parseRawEmailBuffer(item.raw, item.uid, item.internalDate));
        }
      }

      await session.close();
      return {
        ok: true,
        hostUsed: host,
        messages,
        highestUid,
      };
    } catch (e: unknown) {
      await session.close();
      lastError = translateImapErrorToSlovak(
        e instanceof Error ? e.message : "Chyba Zoho IMAP spojenia"
      );
    }
  }

  return {
    ok: false,
    messages: [],
    highestUid: sinceUid,
    error: lastError,
  };
}
