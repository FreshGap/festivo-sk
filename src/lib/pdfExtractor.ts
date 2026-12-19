import zlib from "zlib";

/**
 * Tabuľka WinAnsi / CP1250 pre horné bajty (0x80 - 0xFF) bežne používané v slovenských PDF
 */
const CP1250_MAP: Record<number, string> = {
  0x8a: "Š", 0x8d: "Ť", 0x8e: "Ž", 0x8f: "Ź",
  0x9a: "š", 0x9d: "ť", 0x9e: "ž", 0x9f: "ź",
  0xa0: " ", 0xa7: "§", 0xb0: "°",
  0xbc: "Ľ", 0xbe: "ľ",
  0xc1: "Á", 0xc4: "Ä", 0xc8: "Č", 0xc9: "É", 0xcc: "Ě", 0xcd: "Í", 0xcf: "Ď",
  0xd2: "Ň", 0xd3: "Ó", 0xd4: "Ô", 0xd6: "Ö", 0xd8: "Ř", 0xd9: "Ů", 0xda: "Ú", 0xdc: "Ü", 0xdd: "Ý",
  0xdf: "ß",
  0xe0: "ŕ", 0xe1: "á", 0xe4: "ä", 0xe8: "č", 0xe9: "é", 0xec: "ě", 0xed: "í", 0xef: "ď",
  0xf2: "ň", 0xf3: "ó", 0xf4: "ô", 0xf6: "ö", 0xf8: "ř", 0xf9: "ů", 0xfa: "ú", 0xfc: "ü", 0xfd: "ý",
};

function decodePdfByte(b: number): string {
  if (CP1250_MAP[b]) return CP1250_MAP[b];
  if (b >= 0x20 && b <= 0x7e) return String.fromCharCode(b);
  if (b >= 0xa1 && b <= 0xff) return String.fromCharCode(b);
  return " ";
}

function unescapePdfLiteral(raw: string): string {
  let out = "";
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch === "\\") {
      i++;
      if (i >= raw.length) break;
      const next = raw[i];
      if (next >= "0" && next <= "7") {
        let oct = next;
        if (i + 1 < raw.length && raw[i + 1] >= "0" && raw[i + 1] <= "7") {
          oct += raw[++i];
          if (i + 1 < raw.length && raw[i + 1] >= "0" && raw[i + 1] <= "7") {
            oct += raw[++i];
          }
        }
        out += decodePdfByte(parseInt(oct, 8));
      } else if (next === "n") out += "\n";
      else if (next === "r") out += " ";
      else if (next === "t") out += " ";
      else if (next === "\r" || next === "\n") {
        // line continuation
      } else {
        out += next;
      }
    } else {
      out += decodePdfByte(raw.charCodeAt(i) & 0xff);
    }
    i++;
  }
  return out;
}

function hexToUnicodeString(hex: string): string {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length === 0) return "";
  if (clean.length % 4 === 0) {
    let out = "";
    for (let i = 0; i < clean.length; i += 4) {
      const code = parseInt(clean.slice(i, i + 4), 16);
      if (!isNaN(code) && code > 0) out += String.fromCodePoint(code);
    }
    return out;
  }
  if (clean.length % 2 === 0) {
    let out = "";
    for (let i = 0; i < clean.length; i += 2) {
      const code = parseInt(clean.slice(i, i + 2), 16);
      if (!isNaN(code) && code > 0) out += decodePdfByte(code);
    }
    return out;
  }
  return "";
}

/**
 * Parsuje PDF ToUnicode CMap stream (beginbfchar / beginbfrange)
 */
function parseToUnicodeCMap(cmapText: string): { map: Map<number, string>; keyBytes: 1 | 2 } {
  const map = new Map<number, string>();
  let keyBytes: 1 | 2 = 2;

  const csMatch = cmapText.match(/begincodespacerange[\s\S]*?<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>[\s\S]*?endcodespacerange/);
  if (csMatch && csMatch[1].length === 2) {
    keyBytes = 1;
  }

  // 1. beginbfchar ... endbfchar
  const bfCharRegex = /beginbfchar([\s\S]*?)endbfchar/g;
  let m: RegExpExecArray | null;
  while ((m = bfCharRegex.exec(cmapText)) !== null) {
    const pairRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let pm: RegExpExecArray | null;
    while ((pm = pairRe.exec(m[1])) !== null) {
      if (pm[1].length === 2) keyBytes = 1;
      const src = parseInt(pm[1], 16);
      const dst = hexToUnicodeString(pm[2]);
      if (!isNaN(src) && dst) map.set(src, dst);
    }
  }

  // 2. beginbfrange ... endbfrange
  const bfRangeRegex = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfRangeRegex.exec(cmapText)) !== null) {
    const lines = m[1].trim().split(/[\r\n]+/);
    for (const line of lines) {
      // Forma A: <start> <end> <dstStart>
      const direct = line.match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/);
      if (direct) {
        if (direct[1].length === 2) keyBytes = 1;
        const start = parseInt(direct[1], 16);
        const end = parseInt(direct[2], 16);
        const dstStart = parseInt(direct[3], 16);
        if (!isNaN(start) && !isNaN(end) && !isNaN(dstStart) && end - start <= 1024) {
          for (let code = start; code <= end; code++) {
            const cp = dstStart + (code - start);
            if (cp > 0 && cp <= 0x10ffff) {
              map.set(code, String.fromCodePoint(cp));
            }
          }
        }
        continue;
      }

      // Forma B: <start> <end> [ <u1> <u2> ... ]
      const arrMatch = line.match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([\s\S]*?)\]/);
      if (arrMatch) {
        if (arrMatch[1].length === 2) keyBytes = 1;
        const start = parseInt(arrMatch[1], 16);
        const hexes = [...arrMatch[3].matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => x[1]);
        for (let idx = 0; idx < hexes.length; idx++) {
          map.set(start + idx, hexToUnicodeString(hexes[idx]));
        }
      }
    }
  }

  return { map, keyBytes };
}

function decodeHexWithCmaps(
  hex: string,
  cmaps: { map: Map<number, string>; keyBytes: 1 | 2 }[],
  activeCmap?: { map: Map<number, string>; keyBytes: 1 | 2 }
): string {
  const clean = hex.replace(/\s+/g, "");
  if (!clean) return "";

  const candidates = activeCmap ? [activeCmap, ...cmaps] : cmaps;

  for (const cmap of candidates) {
    if (cmap.map.size === 0) continue;
    const step = cmap.keyBytes * 2;
    if (clean.length % step !== 0) continue;
    let hits = 0;
    let total = 0;
    let out = "";
    for (let i = 0; i < clean.length; i += step) {
      total++;
      const code = parseInt(clean.slice(i, i + step), 16);
      const mapped = cmap.map.get(code);
      if (mapped !== undefined) {
        hits++;
        out += mapped;
      } else {
        out += step === 4 && code >= 0x20 && code <= 0x017e ? String.fromCharCode(code) : "";
      }
    }
    if (total > 0 && hits / total >= 0.6) {
      return out;
    }
  }

  // UTF-16BE BOM alebo bežný 2-bajtový / 1-bajtový fallback
  if (clean.toUpperCase().startsWith("FEFF")) {
    return hexToUnicodeString(clean.slice(4));
  }
  return hexToUnicodeString(clean);
}

/**
 * Vytiahne plnohodnotný slovenský text z PDF dokumentu (vrátane ToUnicode CMap a 1-znakových TJ polí)
 */
export function extractFullPdfText(buf: Buffer): {
  text: string;
  isScannedImageOnly: boolean;
  hasFilledRectanglesOverText: boolean;
  hasEmbeddedImages: boolean;
} {
  const raw = buf.toString("latin1");

  // 1. Decompress all FlateDecode / raw streams mapped by object ID
  const objStreamRe = /(\d+)\s+0\s+obj([\s\S]*?)stream[\r\n]+([\s\S]*?)[\r\n]+endstream/g;
  const inflatedByObj = new Map<number, string>();
  const cmapsByObj = new Map<number, { map: Map<number, string>; keyBytes: 1 | 2 }>();
  const allCmaps: { map: Map<number, string>; keyBytes: 1 | 2 }[] = [];
  const contentStreams: string[] = [];

  let m: RegExpExecArray | null;
  let count = 0;
  while ((m = objStreamRe.exec(raw)) !== null && count < 220) {
    count++;
    const objId = parseInt(m[1], 10);
    const dictPart = m[2];
    const streamBytes = Buffer.from(m[3], "latin1");

    // Preskočiť veľké obrázkové streamy (/Subtype /Image alebo /DCTDecode)
    if (/\/Subtype\s*\/Image/i.test(dictPart) || /\/DCTDecode/i.test(dictPart)) {
      continue;
    }

    let decoded = "";
    if (/\/FlateDecode/i.test(dictPart)) {
      try {
        decoded = zlib.inflateSync(streamBytes).toString("latin1");
      } catch {
        try {
          decoded = zlib.inflateRawSync(streamBytes).toString("latin1");
        } catch {
          continue;
        }
      }
    } else if (!/\/Filter/i.test(dictPart)) {
      decoded = m[3];
    } else {
      continue;
    }

    inflatedByObj.set(objId, decoded);

    if (decoded.includes("beginbfchar") || decoded.includes("beginbfrange")) {
      const parsed = parseToUnicodeCMap(decoded);
      if (parsed.map.size > 0) {
        cmapsByObj.set(objId, parsed);
        allCmaps.push(parsed);
      }
    } else if (decoded.includes("BT") && decoded.includes("ET")) {
      contentStreams.push(decoded);
    }
  }

  // Prepojenie /Font << /F1 X 0 R >> -> /ToUnicode Y 0 R
  const fontObjToUnicodeObj = new Map<number, number>();
  const objDictRe = /(\d+)\s+0\s+obj([\s\S]*?)endobj/g;
  let dm: RegExpExecArray | null;
  while ((dm = objDictRe.exec(raw)) !== null) {
    const id = parseInt(dm[1], 10);
    const body = dm[2];
    const tu = body.match(/\/ToUnicode\s+(\d+)\s+0\s+R/);
    if (tu) {
      fontObjToUnicodeObj.set(id, parseInt(tu[1], 10));
    }
  }

  const fontNameToCmap = new Map<string, { map: Map<number, string>; keyBytes: 1 | 2 }>();
  const fontResRe = /\/(F\d+|TT\d+|C\d+_\d+|T1_\d+)\s+(\d+)\s+0\s+R/g;
  let fm: RegExpExecArray | null;
  while ((fm = fontResRe.exec(raw)) !== null) {
    const fontName = fm[1];
    const fontObj = parseInt(fm[2], 10);
    const tuObj = fontObjToUnicodeObj.get(fontObj);
    if (tuObj && cmapsByObj.has(tuObj)) {
      fontNameToCmap.set(fontName, cmapsByObj.get(tuObj)!);
    }
  }

  // 2. Parsovanie textových blokov BT ... ET
  const textFragments: string[] = [];
  let hasFilledRectanglesOverText = false;

  for (const stream of contentStreams) {
    if (/\b0\s+0\s+0\s+rg\b[\s\S]{0,120}\bre\s+f\b/.test(stream)) {
      hasFilledRectanglesOverText = true;
    }

    let currentCmap: { map: Map<number, string>; keyBytes: 1 | 2 } | undefined = allCmaps[0];
    const btRegex = /BT([\s\S]*?)ET/g;
    let bm: RegExpExecArray | null;

    while ((bm = btRegex.exec(stream)) !== null) {
      const block = bm[1];
      // Tokenizácia zmien fontu, TJ polí, Tj reťazcov a nových riadkov Td/TD/T*
      const tokenRe =
        /\/([A-Za-z0-9_]+)\s+[\d.]+\s+Tf|\[([\s\S]*?)\]\s*TJ|\((?:\\.|[^\\()])*\)\s*(?:Tj|'|")|<([0-9A-Fa-f\s]+)>\s*Tj|\b(?:T\*|TD|Td)\b/g;
      let tm: RegExpExecArray | null;
      let blockText = "";

      while ((tm = tokenRe.exec(block)) !== null) {
        const full = tm[0];
        if (tm[1]) {
          // Zmena fontu /F1 12 Tf
          const fName = tm[1];
          if (fontNameToCmap.has(fName)) {
            currentCmap = fontNameToCmap.get(fName);
          }
        } else if (tm[2] !== undefined) {
          // Pole [...] TJ
          const arrBody = tm[2];
          const itemRe = /\((?:\\.|[^\\()])*\)|<([0-9A-Fa-f\s]+)>|(-?\d+(?:\.\d+)?)/g;
          let im: RegExpExecArray | null;
          while ((im = itemRe.exec(arrBody)) !== null) {
            const tok = im[0];
            if (tok.startsWith("(")) {
              const inner = tok.slice(1, -1);
              if (currentCmap && currentCmap.keyBytes === 1 && inner.length > 0) {
                const rawUnesc = unescapePdfLiteral(inner);
                blockText += rawUnesc;
              } else {
                blockText += unescapePdfLiteral(inner);
              }
            } else if (im[1] !== undefined) {
              blockText += decodeHexWithCmaps(im[1], allCmaps, currentCmap);
            } else if (im[2] !== undefined) {
              const kern = parseFloat(im[2]);
              if (kern < -180) blockText += " ";
            }
          }
        } else if (tm[3] !== undefined) {
          // <hex> Tj
          blockText += decodeHexWithCmaps(tm[3], allCmaps, currentCmap);
        } else if (full.startsWith("(")) {
          // (literal) Tj
          const endParen = full.lastIndexOf(")");
          const inner = full.slice(1, endParen);
          blockText += unescapePdfLiteral(inner);
        } else {
          // Td / TD / T* posun pozície -> medzera
          blockText += " ";
        }
      }

      if (blockText.trim().length > 0) {
        textFragments.push(blockText);
      }
    }
  }

  const finalText = textFragments
    .join(" ")
    .replace(/\u0000/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const hasImages = /\/Subtype\s*\/Image/i.test(raw) || /\/DCTDecode/i.test(raw);
  const isScannedImageOnly = buf.length > 25000 && finalText.length < 80 && hasImages;

  return {
    text: finalText,
    isScannedImageOnly,
    hasFilledRectanglesOverText,
    hasEmbeddedImages: hasImages,
  };
}
