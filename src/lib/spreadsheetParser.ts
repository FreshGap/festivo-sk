import zlib from "zlib";

function decodeXmlEntities(str: string): string {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function decodeCp1250Buffer(buf: Buffer): string {
  const CP1250_MAP: Record<number, string> = {
    0x80: "€",
    0x8a: "Š",
    0x8c: "Ś",
    0x8d: "Ť",
    0x8e: "Ž",
    0x8f: "Ź",
    0x9a: "š",
    0x9c: "ś",
    0x9d: "ť",
    0x9e: "ž",
    0x9f: "ź",
    0xa1: "ˇ",
    0xa3: "Ł",
    0xa5: "Ą",
    0xaa: "Ş",
    0xaf: "Ż",
    0xb3: "ł",
    0xb9: "ą",
    0xba: "ş",
    0xbc: "Ľ",
    0xbe: "ľ",
    0xbf: "ż",
    0xc0: "Ŕ",
    0xc1: "Á",
    0xc2: "Â",
    0xc3: "Ă",
    0xc4: "Ä",
    0xc5: "Ĺ",
    0xc6: "Ć",
    0xc7: "Ç",
    0xc8: "Č",
    0xc9: "É",
    0xca: "Ę",
    0xcb: "Ë",
    0xcc: "Ě",
    0xcd: "Í",
    0xce: "Î",
    0xcf: "Ď",
    0xd0: "Đ",
    0xd1: "Ń",
    0xd2: "Ň",
    0xd3: "Ó",
    0xd4: "Ô",
    0xd5: "Ő",
    0xd6: "Ö",
    0xd8: "Ř",
    0xd9: "Ů",
    0xda: "Ú",
    0xdb: "Ű",
    0xdc: "Ü",
    0xdd: "Ý",
    0xde: "Ţ",
    0xdf: "ß",
    0xe0: "ŕ",
    0xe1: "á",
    0xe2: "â",
    0xe3: "ă",
    0xe4: "ä",
    0xe5: "ĺ",
    0xe6: "ć",
    0xe7: "ç",
    0xe8: "č",
    0xe9: "é",
    0xea: "ę",
    0xeb: "ë",
    0xec: "ě",
    0xed: "í",
    0xee: "î",
    0xef: "ď",
    0xf0: "đ",
    0xf1: "ń",
    0xf2: "ň",
    0xf3: "ó",
    0xf4: "ô",
    0xf5: "ő",
    0xf6: "ö",
    0xf8: "ř",
    0xf9: "ů",
    0xfa: "ú",
    0xfb: "ű",
    0xfc: "ü",
    0xfd: "ý",
    0xfe: "ţ",
  };

  let out = "";
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    if (b < 0x80) out += String.fromCharCode(b);
    else if (CP1250_MAP[b]) out += CP1250_MAP[b];
    else if (b >= 0xa0) out += String.fromCharCode(b);
  }
  return out;
}

function smartDecodeCsvBuffer(buf: Buffer): string {
  // UTF-8 BOM
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.slice(3).toString("utf8");
  }
  // UTF-16LE BOM
  if (buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.slice(2).toString("utf16le");
  }
  const utf8 = buf.toString("utf8");
  // Ak UTF-8 vytvorilo náhradný znak \uFFFD, slovenský Excel uložil CSV v Windows-1250
  if (utf8.includes("\uFFFD")) {
    return decodeCp1250Buffer(buf);
  }
  return utf8;
}

export function parseCsvMatrix(rawText: string): string[][] {
  const text = String(rawText || "").replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/)[0] || "";

  let delimiter = ";";
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  if (tabCount > semiCount && tabCount > commaCount) delimiter = "\t";
  else if (commaCount > semiCount) delimiter = ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      row.push(current.trim());
      current = "";
    } else if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(current.trim());
      current = "";
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
    } else {
      current += ch;
    }
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }

  return rows;
}

function readZipEntries(buf: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  // Hľadáme End of Central Directory (PK\x05\x06) od konca
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset >= 0) {
    const cdSize = buf.readUInt32LE(eocdOffset + 12);
    const cdOffset = buf.readUInt32LE(eocdOffset + 16);
    let ptr = cdOffset;
    const endCd = cdOffset + cdSize;

    while (ptr + 46 <= buf.length && ptr < endCd) {
      if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
      const compressionMethod = buf.readUInt16LE(ptr + 10);
      const compressedSize = buf.readUInt32LE(ptr + 20);
      const nameLen = buf.readUInt16LE(ptr + 28);
      const extraLen = buf.readUInt16LE(ptr + 30);
      const commentLen = buf.readUInt16LE(ptr + 32);
      const localHeaderOffset = buf.readUInt32LE(ptr + 42);
      const fileName = buf.slice(ptr + 46, ptr + 46 + nameLen).toString("utf8");

      if (localHeaderOffset + 30 <= buf.length && buf.readUInt32LE(localHeaderOffset) === 0x04034b50) {
        const lhNameLen = buf.readUInt16LE(localHeaderOffset + 26);
        const lhExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        const compData = buf.slice(dataStart, dataStart + compressedSize);
        try {
          if (compressionMethod === 0) {
            files.set(fileName, compData);
          } else if (compressionMethod === 8) {
            files.set(fileName, zlib.inflateRawSync(compData));
          }
        } catch {
          // preskoč poškodenú položku
        }
      }

      ptr += 46 + nameLen + extraLen + commentLen;
    }
  }

  return files;
}

function colRefToIndex(ref: string): number {
  const lettersMatch = ref.match(/^([A-Z]+)/i);
  if (!lettersMatch) return 0;
  const letters = lettersMatch[1].toUpperCase();
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseXlsxMatrix(buf: Buffer): string[][] {
  const entries = readZipEntries(buf);
  if (entries.size === 0) {
    throw new Error("Súbor .xlsx sa nepodarilo rozbaliť (poškodený ZIP archív).");
  }

  // 1. Načítanie SharedStrings (ak existuje)
  const sharedStrings: string[] = [];
  const ssBuf = entries.get("xl/sharedStrings.xml");
  if (ssBuf) {
    const ssXml = ssBuf.toString("utf8");
    const siMatches = ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi);
    for (const si of siMatches) {
      const tMatches = [...si[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)];
      const combined = tMatches.map((m) => decodeXmlEntities(m[1])).join("");
      sharedStrings.push(combined);
    }
  }

  // 2. Zistenie cesty prvého worksheetu cez xl/_rels/workbook.xml.rels (alebo fallback xl/worksheets/sheet1.xml)
  let sheetXmlBuf = entries.get("xl/worksheets/sheet1.xml");
  const wbRelsBuf = entries.get("xl/_rels/workbook.xml.rels");
  if (!sheetXmlBuf && wbRelsBuf) {
    const relsText = wbRelsBuf.toString("utf8");
    const targetMatch = relsText.match(/Target=["']([^"']*worksheets\/[^"']+\.xml)["']/i);
    if (targetMatch) {
      const targetPath = targetMatch[1].startsWith("/")
        ? targetMatch[1].slice(1)
        : targetMatch[1].startsWith("xl/")
        ? targetMatch[1]
        : `xl/${targetMatch[1]}`;
      sheetXmlBuf = entries.get(targetPath);
    }
  }
  if (!sheetXmlBuf) {
    for (const [k, v] of entries.entries()) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(k)) {
        sheetXmlBuf = v;
        break;
      }
    }
  }
  if (!sheetXmlBuf) {
    throw new Error("V .xlsx súbore sa nenašiel žiadny hárok (worksheet).");
  }

  const sheetXml = sheetXmlBuf.toString("utf8");
  const matrix: string[][] = [];

  const rowMatches = sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/gi);
  for (const rm of rowMatches) {
    const rowArr: string[] = [];
    const cellMatches = rm[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi);
    for (const cm of cellMatches) {
      const attrs = cm[1];
      const inner = cm[2];
      const rMatch = attrs.match(/\br=["']([A-Z]+\d+)["']/i);
      const tMatch = attrs.match(/\bt=["']([^"']+)["']/i);
      const cellType = tMatch ? tMatch[1] : "";

      let value = "";
      if (cellType === "inlineStr") {
        const tTexts = [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)];
        value = tTexts.map((m) => decodeXmlEntities(m[1])).join("");
      } else {
        const vMatch = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        if (vMatch) {
          const rawVal = decodeXmlEntities(vMatch[1]).trim();
          if (cellType === "s") {
            const sIdx = parseInt(rawVal, 10);
            value = sharedStrings[sIdx] ?? "";
          } else {
            value = rawVal;
          }
        }
      }

      const colIdx = rMatch ? colRefToIndex(rMatch[1]) : rowArr.length;
      while (rowArr.length <= colIdx) rowArr.push("");
      rowArr[colIdx] = value.trim();
    }

    if (rowArr.some((c) => c.length > 0)) {
      matrix.push(rowArr);
    }
  }

  return matrix;
}

function parseHtmlTableMatrix(html: string): string[][] {
  const rows: string[][] = [];
  const trMatches = html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi);
  for (const tr of trMatches) {
    const cells: string[] = [];
    const tdMatches = tr[1].matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi);
    for (const td of tdMatches) {
      const clean = decodeXmlEntities(td[1].replace(/<[^>]+>/g, " "))
        .replace(/\s+/g, " ")
        .trim();
      cells.push(clean);
    }
    if (cells.some((c) => c.length > 0)) rows.push(cells);
  }
  return rows;
}

function parseBinaryXlsFallback(buf: Buffer): string[][] {
  // Binárny OLE2 .xls (Word/Excel 97-2003): vytiahneme UTF-16LE aj ASCII/CP1250 reťazce a zoskupíme okolo e-mailov
  const utf16Text = buf.toString("utf16le");
  const asciiText = decodeCp1250Buffer(buf);

  const tokens: string[] = [];
  const seen = new Set<string>();

  const extractReadableChunks = (src: string) => {
    const re = /[A-Za-z0-9áčďéíĺľňóôŕšťúýžÁČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ._%+-][A-Za-z0-9áčďéíĺľňóôŕšťúýžÁČĎÉÍĹĽŇÓÔŔŠŤÚÝŽ\s.,:/@_-]{2,120}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src)) !== null) {
      const t = m[0].replace(/\s+/g, " ").trim();
      if (t.length >= 3 && !seen.has(t)) {
        seen.add(t);
        tokens.push(t);
      }
    }
  };

  extractReadableChunks(utf16Text);
  extractReadableChunks(asciiText);

  const emailRe = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10}$/;
  const rows: string[][] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!emailRe.test(tok)) continue;
    // Pozrieme na predchádzajúce/nasledujúce tokeny v okne ±3 (kde býva názov obce a web)
    const context = tokens.slice(Math.max(0, i - 3), Math.min(tokens.length, i + 4));
    const obecGuess =
      context.find((x) => x !== tok && /^(obec|mesto)\s+/i.test(x)) ||
      context.find((x) => x !== tok && !x.includes("@") && !/^https?:/i.test(x) && x.length >= 4) ||
      "";
    const webGuess =
      context.find((x) => x !== tok && (/^www\.|^https?:\/\//i.test(x) || /\.[a-z]{2,4}$/i.test(x)) && !x.includes("@")) ||
      "";

    rows.push([obecGuess, tok, webGuess]);
  }

  return rows;
}

/**
 * Univerzálny parser nahratého súboru (.csv, .xlsx, .xls, .txt) na maticu riadkov.
 */
export function parseSpreadsheetBuffer(buffer: Buffer, fileName: string): string[][] {
  const lowerName = String(fileName || "").toLowerCase();

  // XLSX (PKZIP)
  if (lowerName.endsWith(".xlsx") || (buffer[0] === 0x50 && buffer[1] === 0x4b)) {
    return parseXlsxMatrix(buffer);
  }

  // XLS (buď HTML tabuľka uložená ako .xls, XML 2003, alebo binárny OLE2)
  if (lowerName.endsWith(".xls")) {
    const head = buffer.slice(0, 600).toString("utf8").toLowerCase();
    if (head.includes("<html") || head.includes("<table") || head.includes("<tr")) {
      return parseHtmlTableMatrix(smartDecodeCsvBuffer(buffer));
    }
    if (buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0) {
      const rows = parseBinaryXlsFallback(buffer);
      if (rows.length > 0) return rows;
      throw new Error(
        "Starý binárny formát .xls neobsahuje čitateľné kontakty – v Exceli ho uložte ako .xlsx alebo .csv (prípadne skopírujte bunky do textového poľa)."
      );
    }
    // Niekedy má .xls príponu aj obyčajný CSV/TSV text
    return parseCsvMatrix(smartDecodeCsvBuffer(buffer));
  }

  // CSV / TXT
  return parseCsvMatrix(smartDecodeCsvBuffer(buffer));
}

const XLSX_CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  XLSX_CRC_TABLE[i] = c >>> 0;
}

function xlsxCrc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = XLSX_CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function xlsxXmlEscape(str: string): string {
  return String(str || "")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function indexToColLetters(colIdx: number): string {
  let n = colIdx + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out || "A";
}

function createZipArchiveBuffer(files: Array<{ name: string; content: string | Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const { name, content } of files) {
    const nameBuf = Buffer.from(name, "utf8");
    const rawBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const compBuf = zlib.deflateRawSync(rawBuf, { level: 6 });
    const crc = xlsxCrc32(rawBuf);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(0, 10);
    lh.writeUInt16LE(0x5421, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    localParts.push(lh, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0x5421, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);

    cdParts.push(cd, nameBuf);
    offset += lh.length + nameBuf.length + compBuf.length;
  }

  const cdSize = cdParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...cdParts, eocd]);
}

export function buildStyledXlsxBuffer(params: {
  title: string;
  sheetName: string;
  headers: string[];
  rows: string[][];
  colWidths?: number[];
}): Buffer {
  const { title, sheetName, headers, rows, colWidths } = params;
  const colCount = Math.max(1, headers.length);
  const lastCol = indexToColLetters(colCount - 1);
  const totalRows = rows.length + 1;
  const nowIso = new Date().toISOString();
  const safeSheetName = xlsxXmlEscape(sheetName.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Data");

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

  const coreProps = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${xlsxXmlEscape(title)}</dc:title>
  <dc:creator>Festivo.sk</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified>
</cp:coreProperties>`;

  const appProps = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
  <Application>Festivo.sk Generator</Application>
</Properties>`;

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${safeSheetName}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="4">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
  </cellXfs>
</styleSheet>`;

  const colsXml = headers
    .map((_, idx) => {
      const w = colWidths?.[idx] ?? 28;
      return `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`;
    })
    .join("");

  const headerCells = headers
    .map(
      (h, idx) =>
        `<c r="${indexToColLetters(idx)}1" s="1" t="inlineStr"><is><t>${xlsxXmlEscape(h)}</t></is></c>`
    )
    .join("");

  const rowXmls: string[] = [`<row r="1" ht="26" customHeight="1">${headerCells}</row>`];

  for (let i = 0; i < rows.length; i++) {
    const r = i + 2;
    const styleIdx = i % 2 === 0 ? 2 : 3;
    const row = rows[i];
    const cells = headers
      .map((_, cIdx) => {
        const val = row[cIdx] ?? "";
        const ref = `${indexToColLetters(cIdx)}${r}`;
        return val
          ? `<c r="${ref}" s="${styleIdx}" t="inlineStr"><is><t>${xlsxXmlEscape(val)}</t></is></c>`
          : `<c r="${ref}" s="${styleIdx}"/>`;
      })
      .join("");
    rowXmls.push(`<row r="${r}" ht="19" customHeight="1">${cells}</row>`);
  }

  const sheet1 = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="A1:${lastCol}${totalRows}"/>
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
      <selection pane="bottomLeft" activeCell="A1" sqref="A1"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr baseColWidth="10" defaultRowHeight="15"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowXmls.join("")}</sheetData>
  <autoFilter ref="A1:${lastCol}${totalRows}"/>
</worksheet>`;

  return createZipArchiveBuffer([
    { name: "[Content_Types].xml", content: contentTypes },
    { name: "_rels/.rels", content: rootRels },
    { name: "docProps/core.xml", content: coreProps },
    { name: "docProps/app.xml", content: appProps },
    { name: "xl/workbook.xml", content: workbook },
    { name: "xl/_rels/workbook.xml.rels", content: wbRels },
    { name: "xl/styles.xml", content: styles },
    { name: "xl/worksheets/sheet1.xml", content: sheet1 },
  ]);
}
