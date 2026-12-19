import zlib from "zlib";

export type SupportedDocumentFormat = "pdf" | "docx" | "doc" | "rtf" | "unknown";

export interface OfficeExtractionResult {
  text: string;
  hasEmbeddedImages: boolean;
}

/**
 * Spoľahlivo určí skutočný formát stiahnutého súboru podľa magic bytes, Content-Type,
 * Content-Disposition (napr. Galileo download.php) a URL prípony.
 */
export function detectDocumentFormat(
  buf: Buffer,
  contentType: string,
  docUrl: string,
  contentDisposition: string
): SupportedDocumentFormat {
  if (!buf || buf.length < 4) return "unknown";

  const headAscii = buf.subarray(0, 16).toString("latin1");
  if (headAscii.startsWith("%PDF-")) return "pdf";
  if (headAscii.startsWith("{\\rtf")) return "rtf";

  const ct = (contentType || "").toLowerCase();
  const cd = (contentDisposition || "").toLowerCase();
  const urlLower = (docUrl || "").toLowerCase().split("#")[0];
  const combinedHint = `${cd} ${urlLower}`;

  // OLE2 Compound Document (.doc) – D0 CF 11 E0 A1 B1 1A E1
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) {
    if (ct.includes("ms-excel") || /\.xlsx?(?:["';\s&]|$)/i.test(combinedHint)) {
      return "unknown";
    }
    return "doc";
  }

  // PKZIP (.docx)
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    const asLatin = buf.subarray(0, Math.min(buf.length, 65536)).toString("latin1");
    if (
      ct.includes("wordprocessingml") ||
      /\.docx(?:["';\s&]|$)/i.test(combinedHint) ||
      asLatin.includes("word/document.xml")
    ) {
      return "docx";
    }
    // Ak je Central Directory na konci súboru, skúsime aj tam nájsť word/document.xml
    const tailLatin = buf.subarray(Math.max(0, buf.length - 65536)).toString("latin1");
    if (tailLatin.includes("word/document.xml")) {
      return "docx";
    }
    return "unknown";
  }

  if (ct.includes("application/pdf")) return "pdf";
  if (ct.includes("application/rtf") || ct.includes("text/rtf") || /\.rtf(?:["';\s&]|$)/i.test(combinedHint)) {
    return "rtf";
  }
  if (
    ct.includes("application/msword") ||
    /\.doc(?:["';\s&]|$)/i.test(combinedHint)
  ) {
    // Niekedy majú staršie .doc súbory v skutočnosti HTML obsah
    const headTrim = buf.subarray(0, 200).toString("utf8").trim().toLowerCase();
    if (headTrim.startsWith("<!doctype") || headTrim.startsWith("<html")) {
      return "doc";
    }
  }

  return "unknown";
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : " ";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : " ";
    })
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripWordXmlToText(xml: string): string {
  return decodeXmlEntities(
    xml
      .replace(/<\/w:p>/gi, "\n")
      .replace(/<\/w:tr>/gi, "\n")
      .replace(/<\/w:tc>/gi, " | ")
      .replace(/<w:tab\s*\/>/gi, " ")
      .replace(/<w:br\s*\/>/gi, "\n")
      .replace(/<[^>]+>/g, "")
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractDocxEntries(buf: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();

  // 1. Nájdi End of Central Directory (0x06054b50) od konca buffera
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (
      buf[i] === 0x50 &&
      buf[i + 1] === 0x4b &&
      buf[i + 2] === 0x05 &&
      buf[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset !== -1) {
    const cdSize = buf.readUInt32LE(eocdOffset + 12);
    const cdOffset = buf.readUInt32LE(eocdOffset + 16);
    let pos = cdOffset;
    const cdEnd = Math.min(buf.length, cdOffset + cdSize);

    while (pos + 46 <= cdEnd) {
      if (buf.readUInt32LE(pos) !== 0x02014b50) break;
      const method = buf.readUInt16LE(pos + 10);
      const compSize = buf.readUInt32LE(pos + 20);
      const nameLen = buf.readUInt16LE(pos + 28);
      const extraLen = buf.readUInt16LE(pos + 30);
      const commentLen = buf.readUInt16LE(pos + 32);
      const localHeaderOffset = buf.readUInt32LE(pos + 42);
      const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");

      const wantXml =
        name === "word/document.xml" ||
        /^word\/(header|footer)\d*\.xml$/i.test(name) ||
        name === "word/footnotes.xml" ||
        name === "word/endnotes.xml";
      const isMediaImg = /^word\/media\/image/i.test(name);

      if (isMediaImg) {
        entries.set(name, Buffer.alloc(0));
      } else if (wantXml && localHeaderOffset + 30 <= buf.length) {
        if (buf.readUInt32LE(localHeaderOffset) === 0x04034b50) {
          const lNameLen = buf.readUInt16LE(localHeaderOffset + 26);
          const lExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
          const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
          const dataEnd = dataStart + compSize;
          if (dataEnd <= buf.length && compSize > 0) {
            const rawSlice = buf.subarray(dataStart, dataEnd);
            try {
              if (method === 0) {
                entries.set(name, rawSlice);
              } else if (method === 8) {
                entries.set(name, zlib.inflateRawSync(rawSlice));
              }
            } catch {
              // ignore corrupt XML part
            }
          }
        }
      }

      pos += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  return entries;
}

function extractDocxText(buf: Buffer): OfficeExtractionResult {
  const entries = extractDocxEntries(buf);
  const parts: string[] = [];
  let hasEmbeddedImages = false;

  const sortedKeys = [...entries.keys()].sort((a, b) => {
    if (a === "word/document.xml") return -1;
    if (b === "word/document.xml") return 1;
    return a.localeCompare(b);
  });

  for (const key of sortedKeys) {
    if (/^word\/media\/image/i.test(key)) {
      hasEmbeddedImages = true;
      continue;
    }
    const contentBuf = entries.get(key);
    if (!contentBuf || contentBuf.length === 0) continue;
    const text = stripWordXmlToText(contentBuf.toString("utf8"));
    if (text) parts.push(text);
  }

  return {
    text: parts.join("\n").replace(/\s+/g, " ").trim(),
    hasEmbeddedImages,
  };
}

function decodeCp1250Bytes(bytes: number[]): string {
  const raw = Buffer.from(bytes);
  try {
    return new TextDecoder("windows-1250").decode(raw);
  } catch {
    return raw.toString("latin1");
  }
}

function extractRtfText(buf: Buffer): OfficeExtractionResult {
  const raw = buf.toString("latin1");
  const hasEmbeddedImages = /\\pict\b/i.test(raw);

  // Odstráni najprv bežné metadata skupiny (fonttbl, colortbl, stylesheet, pict, info)
  const skipDestinations = new Set([
    "fonttbl",
    "colortbl",
    "stylesheet",
    "pict",
    "object",
    "themedata",
    "colorschememapping",
    "datastore",
    "latentstyles",
    "info",
    "listtable",
    "listoverridetable",
    "rsidtbl",
    "generator",
  ]);

  let out = "";
  let byteBuf: number[] = [];
  const flushBytes = () => {
    if (byteBuf.length > 0) {
      out += decodeCp1250Bytes(byteBuf);
      byteBuf = [];
    }
  };

  let i = 0;
  let depth = 0;
  let skipDepth = -1;

  while (i < raw.length) {
    const ch = raw[i];
    if (ch === "{") {
      flushBytes();
      depth++;
      if (skipDepth === -1) {
        const peek = raw.slice(i + 1, i + 30);
        if (peek.startsWith("\\*\\")) {
          skipDepth = depth;
        } else {
          const dm = peek.match(/^\\([a-zA-Z]+)/);
          if (dm && skipDestinations.has(dm[1].toLowerCase())) {
            skipDepth = depth;
          }
        }
      }
      i++;
      continue;
    }

    if (ch === "}") {
      flushBytes();
      if (skipDepth === depth) skipDepth = -1;
      depth = Math.max(0, depth - 1);
      i++;
      continue;
    }

    if (skipDepth !== -1) {
      i++;
      continue;
    }

    if (ch === "\\") {
      const next = raw[i + 1];
      if (next === "'") {
        const hex = raw.slice(i + 2, i + 4);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          byteBuf.push(parseInt(hex, 16));
          i += 4;
          continue;
        }
      }
      if (next === "\\" || next === "{" || next === "}") {
        byteBuf.push(next.charCodeAt(0));
        i += 2;
        continue;
      }
      if (next === "\r" || next === "\n") {
        flushBytes();
        out += " ";
        i += 2;
        continue;
      }
      if (next === "~") {
        flushBytes();
        out += " ";
        i += 2;
        continue;
      }

      const cmdMatch = raw.slice(i + 1).match(/^([a-zA-Z]+)(-?\d+)?[ ]?/);
      if (cmdMatch) {
        flushBytes();
        const word = cmdMatch[1].toLowerCase();
        const numArg = cmdMatch[2];
        i += 1 + cmdMatch[0].length;

        if (word === "u" && numArg !== undefined) {
          let code = parseInt(numArg, 10);
          if (code < 0) code += 65536;
          if (code >= 0 && code <= 0x10ffff) {
            out += String.fromCodePoint(code);
          }
          // preskočí zástupný ASCII znak po \uN (štandardne '?')
          if (raw[i] === "?") i++;
        } else if (word === "par" || word === "line") {
          out += "\n";
        } else if (word === "tab" || word === "cell") {
          out += " ";
        } else if (word === "row") {
          out += "\n";
        } else if (word === "emdash" || word === "endash") {
          out += "–";
        } else if (word === "lquote" || word === "rquote") {
          out += "'";
        } else if (word === "ldblquote" || word === "rdblquote") {
          out += '"';
        }
        continue;
      }
      i += 2;
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      i++;
      continue;
    }

    byteBuf.push(ch.charCodeAt(0) & 0xff);
    i++;
  }

  flushBytes();
  return {
    text: out.replace(/\s+/g, " ").trim(),
    hasEmbeddedImages,
  };
}

function isAllowedDocChar(code: number): boolean {
  if (code === 0x09 || code === 0x0a || code === 0x0d) return true;
  if (code >= 0x20 && code <= 0x7e) return true;
  // Latin-1 supplement & Central European Slovak letters (ÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ...)
  if (code >= 0x00a0 && code <= 0x017f) return true;
  // Dashes, quotes, euro sign, bullet
  if (code >= 0x2010 && code <= 0x203a) return true;
  if (code === 0x20ac || code === 0x00b0 || code === 0x00a7) return true;
  return false;
}

const DOC_META_NOISE_RE =
  /^(Root Entry|WordDocument|SummaryInformation|DocumentSummaryInformation|CompObj|Data|1Table|0Table|ObjectPool|MsoDataStore|Microsoft (Office )?Word|Normal\.dotm?|Times New Roman|Calibri|Arial|Courier New|Cambria|Tahoma|Symbol|Wingdings|Heading \d|Default Paragraph Font|Table Normal|No List|Hyperlink)$/i;

function extractLegacyDocText(buf: Buffer): OfficeExtractionResult {
  // Niektoré súbory s príponou .doc sú v skutočnosti RTF alebo HTML
  const headTrim = buf.subarray(0, 200).toString("latin1").trimStart();
  if (headTrim.startsWith("{\\rtf")) {
    return extractRtfText(buf);
  }
  if (/^<!doctype\s+html|^<html/i.test(headTrim)) {
    const htmlStr = new TextDecoder("utf-8").decode(buf);
    const cleaned = decodeXmlEntities(
      htmlStr
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
    )
      .replace(/\s+/g, " ")
      .trim();
    return {
      text: cleaned,
      hasEmbeddedImages: /<img\b/i.test(htmlStr),
    };
  }

  // Detekcia vložených obrázkov v OLE2 .doc (JPEG/PNG magic bytes)
  const hasEmbeddedImages =
    buf.includes(Buffer.from([0xff, 0xd8, 0xff])) ||
    buf.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

  // Extrakcia čitateľných UTF-16LE behov (bežné pre slovenskú diakritiku v .doc)
  const chunks: string[] = [];
  let current = "";
  for (let i = 0; i + 1 < buf.length; i += 2) {
    const code = buf.readUInt16LE(i);
    if (isAllowedDocChar(code)) {
      current += code === 0x0d || code === 0x0a ? " " : String.fromCharCode(code);
    } else {
      const trimmed = current.trim();
      if (trimmed.length >= 6 && /[A-Za-zÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽáäčďéíĺľňóôŕšťúýž]{3,}/.test(trimmed)) {
        if (!DOC_META_NOISE_RE.test(trimmed)) {
          chunks.push(trimmed);
        }
      }
      current = "";
    }
  }
  if (current.trim().length >= 6 && !DOC_META_NOISE_RE.test(current.trim())) {
    chunks.push(current.trim());
  }

  // Ak sa našlo málo UTF-16LE textu, doplníme CP1250 1-bajtové čitateľné úseky
  let combined = chunks.join(" ").replace(/\s+/g, " ").trim();
  if (combined.length < 180) {
    const cpBytes: number[] = [];
    const cpChunks: string[] = [];
    const flushCp = () => {
      if (cpBytes.length >= 8) {
        const s = decodeCp1250Bytes(cpBytes).trim();
        if (
          /[A-Za-zÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽáäčďéíĺľňóôŕšťúýž]{3,}/.test(s) &&
          !DOC_META_NOISE_RE.test(s) &&
          !s.includes("<?xml")
        ) {
          cpChunks.push(s);
        }
      }
      cpBytes.length = 0;
    };
    for (let i = 0; i < buf.length; i++) {
      const b = buf[i];
      if ((b >= 0x20 && b <= 0x7e) || b >= 0xc0 || b === 0x8a || b === 0x8d || b === 0x8e || b === 0x9a || b === 0x9d || b === 0x9e || b === 0xbc || b === 0xbe || b === 0xa7) {
        cpBytes.push(b);
      } else {
        flushCp();
      }
    }
    flushCp();
    const cpText = cpChunks.join(" ").replace(/\s+/g, " ").trim();
    if (cpText.length > combined.length) {
      combined = `${combined} ${cpText}`.trim();
    }
  }

  return {
    text: combined.slice(0, 120000),
    hasEmbeddedImages,
  };
}

export function extractOfficeDocumentText(
  buf: Buffer,
  format: "docx" | "doc" | "rtf"
): OfficeExtractionResult {
  if (format === "docx") return extractDocxText(buf);
  if (format === "rtf") return extractRtfText(buf);
  return extractLegacyDocText(buf);
}
