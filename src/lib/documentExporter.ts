import fs from "fs";
import path from "path";
import zlib from "zlib";
import { PDFDocument, rgb, PDFFont, PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type {
  GeneratedMunicipalDocument,
  DocumentSection,
  DocumentTable,
} from "./municipalDocumentGenerator";

let cachedRegularFontBytes: Buffer | null = null;
let cachedBoldFontBytes: Buffer | null = null;

function loadFontBytes(): { regular: Buffer; bold: Buffer } {
  if (!cachedRegularFontBytes || !cachedBoldFontBytes) {
    const fontsDir = path.join(process.cwd(), "public", "fonts");
    cachedRegularFontBytes = fs.readFileSync(path.join(fontsDir, "Roboto-Regular.ttf"));
    cachedBoldFontBytes = fs.readFileSync(path.join(fontsDir, "Roboto-Bold.ttf"));
  }
  return { regular: cachedRegularFontBytes, bold: cachedBoldFontBytes };
}

function sanitizePdfText(text: string): string {
  // Odstráni nepovolené riadiace znaky okrem \n a nahradí špeciálne medzery bežnou medzerou
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\u00A0/g, " ")
    .replace(/[\x00-\x09\x0B-\x1F]/g, "");
}

function wrapTextLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const cleaned = sanitizePdfText(text);
  const rawLines = cleaned.split("\n");
  const wrapped: string[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      wrapped.push("");
      continue;
    }
    const words = trimmed.split(/\s+/);
    let currentLine = "";

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      const width = font.widthOfTextAtSize(candidate, fontSize);
      if (width <= maxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine) wrapped.push(currentLine);
        // Ak je jedno slovo (napr. dlhý URL alebo bodky .....) dlhšie než stĺpec, rozdelíme ho po znakoch
        if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
          let chunk = "";
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) wrapped.push(chunk);
              chunk = ch;
            }
          }
          currentLine = chunk;
        } else {
          currentLine = word;
        }
      }
    }
    if (currentLine) wrapped.push(currentLine);
  }

  return wrapped;
}

// ============================================================================
// 1. EXPORT DO NATÍVNEHO PDF (A4, SLOVENSKÁ DIAKRITIKA, TABUĽKY, ČÍSLOVANIE STRÁN)
// ============================================================================
export async function exportDocumentToPdfBuffer(
  doc: GeneratedMunicipalDocument
): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const { regular, bold } = loadFontBytes();
  const fontReg = await pdfDoc.embedFont(regular);
  const fontBold = await pdfDoc.embedFont(bold);

  const PAGE_W = 595.28; // A4 width pt
  const PAGE_H = 841.89; // A4 height pt
  const MARGIN_X = 52;
  const MARGIN_TOP = 50;
  const MARGIN_BOTTOM = 54;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;

  const COLOR_NAVY = rgb(0.08, 0.16, 0.32);
  const COLOR_TEXT = rgb(0.09, 0.11, 0.15);
  const COLOR_MUTED = rgb(0.35, 0.4, 0.48);
  const COLOR_LINE = rgb(0.75, 0.79, 0.85);
  const COLOR_BG_HEADER = rgb(0.94, 0.96, 0.99);
  const COLOR_BG_BOX = rgb(0.97, 0.98, 0.99);

  let page: PDFPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let cursorY = PAGE_H - MARGIN_TOP;

  const addNewPage = () => {
    page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    cursorY = PAGE_H - MARGIN_TOP;
  };

  const ensureSpace = (neededPt: number) => {
    if (cursorY - neededPt < MARGIN_BOTTOM) {
      addNewPage();
    }
  };

  const drawCenteredLines = (
    lines: string[],
    font: PDFFont,
    size: number,
    lineHeight: number,
    color = COLOR_TEXT
  ) => {
    for (const ln of lines) {
      ensureSpace(lineHeight + 4);
      const w = font.widthOfTextAtSize(ln, size);
      page.drawText(ln, {
        x: MARGIN_X + Math.max(0, (CONTENT_W - w) / 2),
        y: cursorY - size,
        size,
        font,
        color,
      });
      cursorY -= lineHeight;
    }
  };

  const drawParagraph = (
    text: string,
    opts?: {
      font?: PDFFont;
      size?: number;
      lineHeight?: number;
      indent?: number;
      color?: ReturnType<typeof rgb>;
      spaceAfter?: number;
    }
  ) => {
    const font = opts?.font || fontReg;
    const size = opts?.size || 9.8;
    const lineHeight = opts?.lineHeight || 14.2;
    const indent = opts?.indent || 0;
    const color = opts?.color || COLOR_TEXT;
    const spaceAfter = opts?.spaceAfter ?? 5;

    const lines = wrapTextLines(text, font, size, CONTENT_W - indent);
    for (const ln of lines) {
      if (!ln) {
        cursorY -= lineHeight * 0.5;
        continue;
      }
      ensureSpace(lineHeight + 2);
      page.drawText(ln, {
        x: MARGIN_X + indent,
        y: cursorY - size,
        size,
        font,
        color,
      });
      cursorY -= lineHeight;
    }
    cursorY -= spaceAfter;
  };

  const drawTable = (tbl: DocumentTable) => {
    const colCount = tbl.headers.length;
    if (colCount === 0) return;

    // Inteligentné rozloženie šírky stĺpcov (prvý stĺpec užší ak je poradové č. / pásmo)
    let colWidths: number[] = [];
    if (colCount === 4 && tbl.headers[0].length <= 12) {
      colWidths = [
        CONTENT_W * 0.16,
        CONTENT_W * 0.24,
        CONTENT_W * 0.34,
        CONTENT_W * 0.26,
      ];
    } else if (colCount === 5 && tbl.headers[0].length <= 10) {
      colWidths = [
        CONTENT_W * 0.08,
        CONTENT_W * 0.34,
        CONTENT_W * 0.22,
        CONTENT_W * 0.18,
        CONTENT_W * 0.18,
      ];
    } else if (colCount === 3) {
      colWidths = [CONTENT_W * 0.36, CONTENT_W * 0.26, CONTENT_W * 0.38];
    } else {
      colWidths = Array(colCount).fill(CONTENT_W / colCount);
    }

    const cellPadX = 5;
    const cellPadY = 5;
    const fontSize = 8.4;
    const lineH = 11.5;

    const renderRow = (cells: string[], isHeader: boolean) => {
      const wrappedCells = cells.map((cellText, idx) =>
        wrapTextLines(
          cellText || "",
          isHeader ? fontBold : fontReg,
          fontSize,
          colWidths[idx] - cellPadX * 2
        )
      );
      const maxLines = Math.max(1, ...wrappedCells.map((c) => c.length));
      const rowH = maxLines * lineH + cellPadY * 2;

      ensureSpace(rowH + 6);

      const rowTop = cursorY;
      let xOffset = MARGIN_X;

      for (let c = 0; c < colCount; c++) {
        const cw = colWidths[c];
        page.drawRectangle({
          x: xOffset,
          y: rowTop - rowH,
          width: cw,
          height: rowH,
          color: isHeader ? COLOR_BG_HEADER : rgb(1, 1, 1),
          borderColor: COLOR_LINE,
          borderWidth: 0.7,
        });

        const cellLines = wrappedCells[c];
        let textY = rowTop - cellPadY - fontSize;
        for (const ln of cellLines) {
          if (ln) {
            page.drawText(ln, {
              x: xOffset + cellPadX,
              y: textY,
              size: fontSize,
              font: isHeader ? fontBold : fontReg,
              color: isHeader ? COLOR_NAVY : COLOR_TEXT,
            });
          }
          textY -= lineH;
        }
        xOffset += cw;
      }

      cursorY -= rowH;
    };

    cursorY -= 3;
    renderRow(tbl.headers, true);
    for (const row of tbl.rows) {
      renderRow(row, false);
    }
    cursorY -= 8;
  };

  const renderSection = (sec: DocumentSection) => {
    ensureSpace(44);
    cursorY -= 6;
    const headingLines = wrapTextLines(sec.heading, fontBold, 10.8, CONTENT_W);
    for (const hLine of headingLines) {
      ensureSpace(16);
      page.drawText(hLine, {
        x: MARGIN_X,
        y: cursorY - 10.8,
        size: 10.8,
        font: fontBold,
        color: COLOR_NAVY,
      });
      cursorY -= 15;
    }
    cursorY -= 2;

    for (const pText of sec.paragraphs) {
      drawParagraph(pText);
    }

    if (sec.bullets && sec.bullets.length > 0) {
      for (const bText of sec.bullets) {
        ensureSpace(18);
        page.drawText("•", {
          x: MARGIN_X + 8,
          y: cursorY - 9.8,
          size: 10,
          font: fontBold,
          color: COLOR_NAVY,
        });
        drawParagraph(bText, { indent: 20, spaceAfter: 3 });
      }
      cursorY -= 3;
    }

    if (sec.table) {
      drawTable(sec.table);
    }
  };

  // --- HLAVIČKA OBCE / MESTA ---
  page.drawText(sanitizePdfText(doc.headerOrgTitle), {
    x: MARGIN_X,
    y: cursorY - 13,
    size: 13,
    font: fontBold,
    color: COLOR_NAVY,
  });
  cursorY -= 17;

  drawParagraph(doc.headerSubTitle, {
    size: 8.5,
    lineHeight: 12,
    color: COLOR_MUTED,
    spaceAfter: 2,
  });
  drawParagraph(doc.lawComplianceBadge, {
    size: 7.8,
    lineHeight: 11,
    color: COLOR_MUTED,
    spaceAfter: 6,
  });

  page.drawLine({
    start: { x: MARGIN_X, y: cursorY },
    end: { x: PAGE_W - MARGIN_X, y: cursorY },
    thickness: 1.5,
    color: COLOR_NAVY,
  });
  cursorY -= 18;

  // --- HLAVNÝ NÁZOV PREDPISU ---
  drawCenteredLines([doc.regulationKindLabel], fontBold, 10, 15, COLOR_MUTED);
  const mainTitleLines = wrapTextLines(doc.mainTitle, fontBold, 12.2, CONTENT_W - 16);
  drawCenteredLines(mainTitleLines, fontBold, 12.2, 17, COLOR_NAVY);
  cursorY -= 8;

  // --- PREAMBULA (SPLNOMOCŇOVACIE USTANOVENIE) ---
  const preambleLines = wrapTextLines(doc.preamble, fontReg, 9.4, CONTENT_W - 20);
  const preambleBoxH = preambleLines.length * 13.5 + 14;
  ensureSpace(preambleBoxH + 10);
  page.drawRectangle({
    x: MARGIN_X,
    y: cursorY - preambleBoxH,
    width: CONTENT_W,
    height: preambleBoxH,
    color: COLOR_BG_BOX,
    borderColor: COLOR_LINE,
    borderWidth: 0.7,
  });
  let py = cursorY - 8 - 9.4;
  for (const pl of preambleLines) {
    page.drawText(pl, {
      x: MARGIN_X + 10,
      y: py,
      size: 9.4,
      font: fontReg,
      color: COLOR_TEXT,
    });
    py -= 13.5;
  }
  cursorY -= preambleBoxH + 10;

  // --- JEDNOTLIVÉ ČLÁNKY / PARAGRAFY ---
  for (const sec of doc.sections) {
    renderSection(sec);
  }

  // --- DOLOŽKA PLATNOSTI A PODPISOVÝ BLOK ---
  ensureSpace(135);
  cursorY -= 10;
  page.drawLine({
    start: { x: MARGIN_X, y: cursorY },
    end: { x: PAGE_W - MARGIN_X, y: cursorY },
    thickness: 0.8,
    color: COLOR_LINE,
  });
  cursorY -= 12;

  for (const cl of doc.closingClauseLines) {
    drawParagraph(cl, { size: 9, lineHeight: 13, color: COLOR_MUTED, spaceAfter: 2 });
  }

  cursorY -= 18;
  ensureSpace(75);
  page.drawText(sanitizePdfText(doc.signatureBlock.placeAndDate), {
    x: MARGIN_X,
    y: cursorY - 9.8,
    size: 9.8,
    font: fontReg,
    color: COLOR_TEXT,
  });

  const sigX = PAGE_W - MARGIN_X - 210;
  const sigLineY = cursorY - 26;
  page.drawText("....................................................................", {
    x: sigX,
    y: sigLineY,
    size: 9.5,
    font: fontReg,
    color: COLOR_MUTED,
  });
  page.drawText(sanitizePdfText(doc.signatureBlock.signerName), {
    x: sigX + 10,
    y: sigLineY - 14,
    size: 10,
    font: fontBold,
    color: COLOR_NAVY,
  });
  page.drawText(sanitizePdfText(doc.signatureBlock.signerRole), {
    x: sigX + 10,
    y: sigLineY - 27,
    size: 9,
    font: fontReg,
    color: COLOR_MUTED,
  });
  cursorY = sigLineY - 40;

  // --- PRÍLOHY (KAŽDÁ NA NOVEJ STRANE) ---
  for (const app of doc.appendices) {
    addNewPage();
    drawCenteredLines([app.label], fontBold, 9.5, 14, COLOR_MUTED);
    const appTitleLines = wrapTextLines(app.title, fontBold, 11.5, CONTENT_W - 10);
    drawCenteredLines(appTitleLines, fontBold, 11.5, 16, COLOR_NAVY);
    cursorY -= 6;
    page.drawLine({
      start: { x: MARGIN_X, y: cursorY },
      end: { x: PAGE_W - MARGIN_X, y: cursorY },
      thickness: 1,
      color: COLOR_LINE,
    });
    cursorY -= 10;

    for (const sec of app.sections) {
      renderSection(sec);
    }
  }

  // --- PÄTA A ČÍSLOVANIE STRÁN NA KAŽDEJ STRANE ---
  const allPages = pdfDoc.getPages();
  const totalPages = allPages.length;
  for (let i = 0; i < totalPages; i++) {
    const pg = allPages[i];
    pg.drawLine({
      start: { x: MARGIN_X, y: 36 },
      end: { x: PAGE_W - MARGIN_X, y: 36 },
      thickness: 0.5,
      color: COLOR_LINE,
    });
    const leftFooter = sanitizePdfText(`${doc.headerOrgTitle} • ${doc.regulationKindLabel}`);
    const rightFooter = `Strana ${i + 1} z ${totalPages}`;
    pg.drawText(leftFooter, {
      x: MARGIN_X,
      y: 23,
      size: 7.8,
      font: fontReg,
      color: COLOR_MUTED,
    });
    const rw = fontBold.widthOfTextAtSize(rightFooter, 8);
    pg.drawText(rightFooter, {
      x: PAGE_W - MARGIN_X - rw,
      y: 23,
      size: 8,
      font: fontBold,
      color: COLOR_MUTED,
    });
  }

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

// ============================================================================
// 2. EXPORT DO NATÍVNEHO MICROSOFT WORD .DOCX (ECMA-376 OOXML + PKZIP)
// ============================================================================
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipArchive(files: { name: string; content: Buffer }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, "utf8");
    const uncompressed = file.content;
    const compressed = zlib.deflateRawSync(uncompressed, { level: 6 });
    const checksum = crc32(uncompressed);

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4);         // version needed 2.0
    localHeader.writeUInt16LE(0x0800, 6);     // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8);          // method 8 = deflate
    localHeader.writeUInt16LE(0x4000, 10);    // mod time
    localHeader.writeUInt16LE(0x5821, 12);    // mod date
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // signature
    centralHeader.writeUInt16LE(20, 4);         // version made by
    centralHeader.writeUInt16LE(20, 6);         // version needed
    centralHeader.writeUInt16LE(0x0800, 8);     // UTF-8 flag
    centralHeader.writeUInt16LE(8, 10);         // deflate
    centralHeader.writeUInt16LE(0x4000, 12);
    centralHeader.writeUInt16LE(0x5821, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

function xmlEsc(str: string): string {
  return str
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wParagraph(
  text: string,
  opts?: {
    bold?: boolean;
    italic?: boolean;
    sizeHalfPt?: number; // 22 = 11pt
    colorHex?: string;
    align?: "left" | "center" | "right" | "both";
    spaceBeforeTwips?: number;
    spaceAfterTwips?: number;
    keepNext?: boolean;
    leftIndentTwips?: number;
    bottomBorder?: boolean;
    pageBreakBefore?: boolean;
  }
): string {
  const size = opts?.sizeHalfPt || 21; // 10.5pt
  const align = opts?.align || "both";
  const before = opts?.spaceBeforeTwips ?? 0;
  const after = opts?.spaceAfterTwips ?? 120;

  // Prísne poradie prvkov v CT_PPr podľa schémy ECMA-376 (aby MS Word otváral súbor bez akejkoľvek výstrahy)
  const pPrParts: string[] = [];
  if (opts?.keepNext) pPrParts.push("<w:keepNext/>");
  if (opts?.pageBreakBefore) pPrParts.push("<w:pageBreakBefore/>");
  if (opts?.bottomBorder) {
    pPrParts.push(
      '<w:pBdr><w:bottom w:val="single" w:sz="12" w:space="4" w:color="142952"/></w:pBdr>'
    );
  }
  pPrParts.push(`<w:spacing w:before="${before}" w:after="${after}" w:line="276" w:lineRule="auto"/>`);
  if (opts?.leftIndentTwips) {
    pPrParts.push(`<w:ind w:left="${opts.leftIndentTwips}"/>`);
  }
  pPrParts.push(`<w:jc w:val="${align}"/>`);

  // Prísne poradie prvkov v CT_RPr podľa schémy ECMA-376
  const rPrParts: string[] = [
    '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>',
  ];
  if (opts?.bold) rPrParts.push("<w:b/><w:bCs/>");
  if (opts?.italic) rPrParts.push("<w:i/><w:iCs/>");
  if (opts?.colorHex) rPrParts.push(`<w:color w:val="${opts.colorHex}"/>`);
  rPrParts.push(`<w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`);

  const lines = text.split("\n");
  const runChildren = lines
    .map((ln, idx) =>
      `${idx > 0 ? "<w:br/>" : ""}<w:t xml:space="preserve">${xmlEsc(ln)}</w:t>`
    )
    .join("");

  return `<w:p><w:pPr>${pPrParts.join("")}</w:pPr><w:r><w:rPr>${rPrParts.join(
    ""
  )}</w:rPr>${runChildren}</w:r></w:p>`;
}

function wTable(tbl: DocumentTable): string {
  const colCount = tbl.headers.length;
  if (colCount === 0) return "";
  const totalWidthDxa = 9360; // šírka obsahu A4 v twipsoch
  const colW = Math.floor(totalWidthDxa / colCount);

  const gridCols = Array(colCount)
    .fill(`<w:gridCol w:w="${colW}"/>`)
    .join("");

  const renderTr = (cells: string[], isHeader: boolean) => {
    const tcs = cells
      .map((cellText) => {
        const shd = isHeader
          ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF3FA"/>'
          : "";
        const para = wParagraph(cellText || "", {
          bold: isHeader,
          sizeHalfPt: 18,
          colorHex: isHeader ? "142952" : "181C26",
          align: "left",
          spaceBeforeTwips: 40,
          spaceAfterTwips: 40,
        });
        return `<w:tc><w:tcPr><w:tcW w:w="${colW}" w:type="dxa"/>${shd}</w:tcPr>${para}</w:tc>`;
      })
      .join("");
    return `<w:tr>${tcs}</w:tr>`;
  };

  return `<w:tbl>
    <w:tblPr>
      <w:tblW w:w="${totalWidthDxa}" w:type="dxa"/>
      <w:tblBorders>
        <w:top w:val="single" w:sz="6" w:space="0" w:color="BFC9D6"/>
        <w:left w:val="single" w:sz="6" w:space="0" w:color="BFC9D6"/>
        <w:bottom w:val="single" w:sz="6" w:space="0" w:color="BFC9D6"/>
        <w:right w:val="single" w:sz="6" w:space="0" w:color="BFC9D6"/>
        <w:insideH w:val="single" w:sz="6" w:space="0" w:color="BFC9D6"/>
        <w:insideV w:val="single" w:sz="6" w:space="0" w:color="BFC9D6"/>
      </w:tblBorders>
      <w:tblCellMar>
        <w:top w:w="60" w:type="dxa"/>
        <w:left w:w="100" w:type="dxa"/>
        <w:bottom w:w="60" w:type="dxa"/>
        <w:right w:w="100" w:type="dxa"/>
      </w:tblCellMar>
    </w:tblPr>
    <w:tblGrid>${gridCols}</w:tblGrid>
    ${renderTr(tbl.headers, true)}
    ${tbl.rows.map((r) => renderTr(r, false)).join("")}
  </w:tbl>`;
}

export function exportDocumentToDocxBuffer(doc: GeneratedMunicipalDocument): Buffer {
  const bodyParts: string[] = [];

  // Hlavička obce
  bodyParts.push(
    wParagraph(doc.headerOrgTitle, {
      bold: true,
      sizeHalfPt: 26,
      colorHex: "142952",
      align: "left",
      spaceAfterTwips: 40,
    }),
    wParagraph(doc.headerSubTitle, {
      sizeHalfPt: 18,
      colorHex: "59657A",
      align: "left",
      spaceAfterTwips: 30,
    }),
    wParagraph(doc.lawComplianceBadge, {
      italic: true,
      sizeHalfPt: 17,
      colorHex: "59657A",
      align: "left",
      spaceAfterTwips: 160,
      bottomBorder: true,
    })
  );

  // Názov predpisu
  bodyParts.push(
    wParagraph(doc.regulationKindLabel, {
      bold: true,
      sizeHalfPt: 21,
      colorHex: "59657A",
      align: "center",
      spaceBeforeTwips: 160,
      spaceAfterTwips: 60,
      keepNext: true,
    }),
    wParagraph(doc.mainTitle, {
      bold: true,
      sizeHalfPt: 25,
      colorHex: "142952",
      align: "center",
      spaceAfterTwips: 200,
      keepNext: true,
    }),
    wParagraph(doc.preamble, {
      italic: true,
      sizeHalfPt: 20,
      align: "both",
      spaceAfterTwips: 220,
    })
  );

  const appendSectionXml = (sec: DocumentSection) => {
    bodyParts.push(
      wParagraph(sec.heading, {
        bold: true,
        sizeHalfPt: 23,
        colorHex: "142952",
        align: "left",
        spaceBeforeTwips: 180,
        spaceAfterTwips: 80,
        keepNext: true,
      })
    );
    for (const p of sec.paragraphs) {
      bodyParts.push(wParagraph(p, { sizeHalfPt: 21, align: "both", spaceAfterTwips: 110 }));
    }
    if (sec.bullets) {
      for (const b of sec.bullets) {
        bodyParts.push(
          wParagraph(`•  ${b}`, {
            sizeHalfPt: 21,
            align: "both",
            leftIndentTwips: 360,
            spaceAfterTwips: 70,
          })
        );
      }
    }
    if (sec.table) {
      bodyParts.push(wTable(sec.table));
      bodyParts.push(wParagraph("", { spaceAfterTwips: 80 }));
    }
  };

  for (const sec of doc.sections) {
    appendSectionXml(sec);
  }

  // Doložka platnosti a podpis
  bodyParts.push(wParagraph("", { spaceBeforeTwips: 120, bottomBorder: true, spaceAfterTwips: 120 }));
  for (const cl of doc.closingClauseLines) {
    bodyParts.push(
      wParagraph(cl, { sizeHalfPt: 19, colorHex: "475569", align: "left", spaceAfterTwips: 50 })
    );
  }

  bodyParts.push(
    wParagraph(doc.signatureBlock.placeAndDate, {
      sizeHalfPt: 21,
      align: "left",
      spaceBeforeTwips: 260,
      spaceAfterTwips: 280,
      keepNext: true,
    }),
    wParagraph("....................................................................", {
      sizeHalfPt: 20,
      align: "right",
      spaceAfterTwips: 40,
      keepNext: true,
    }),
    wParagraph(doc.signatureBlock.signerName, {
      bold: true,
      sizeHalfPt: 21,
      colorHex: "142952",
      align: "right",
      spaceAfterTwips: 30,
      keepNext: true,
    }),
    wParagraph(doc.signatureBlock.signerRole, {
      sizeHalfPt: 19,
      colorHex: "475569",
      align: "right",
      spaceAfterTwips: 120,
    })
  );

  // Prílohy na nových stranách
  for (const app of doc.appendices) {
    bodyParts.push(
      wParagraph(app.label, {
        bold: true,
        sizeHalfPt: 20,
        colorHex: "59657A",
        align: "center",
        pageBreakBefore: true,
        spaceAfterTwips: 60,
        keepNext: true,
      }),
      wParagraph(app.title, {
        bold: true,
        sizeHalfPt: 24,
        colorHex: "142952",
        align: "center",
        spaceAfterTwips: 180,
        bottomBorder: true,
        keepNext: true,
      })
    );
    for (const sec of app.sections) {
      appendSectionXml(sec);
    }
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyParts.join("\n")}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1270" w:right="1270" w:bottom="1270" w:left="1270" w:header="708" w:footer="708" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
        <w:sz w:val="21"/>
        <w:szCs w:val="21"/>
        <w:lang w:val="sk-SK" w:eastAsia="en-US" w:bidi="ar-SA"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
  </w:style>
</w:styles>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  return buildZipArchive([
    { name: "[Content_Types].xml", content: Buffer.from(contentTypesXml, "utf8") },
    { name: "_rels/.rels", content: Buffer.from(rootRelsXml, "utf8") },
    { name: "word/document.xml", content: Buffer.from(documentXml, "utf8") },
    { name: "word/styles.xml", content: Buffer.from(stylesXml, "utf8") },
    { name: "word/_rels/document.xml.rels", content: Buffer.from(docRelsXml, "utf8") },
  ]);
}

// ============================================================================
// 3. EXPORT DO KLASICKÉHO WORD .DOC (WORD 97-2003 / OPENOFFICE KOMPATIBILNÝ)
// ============================================================================
export function exportDocumentToDocHtmlBuffer(doc: GeneratedMunicipalDocument): Buffer {
  const esc = xmlEsc;

  const renderSecHtml = (sec: DocumentSection) => {
    let html = `<h2 style="font-size:11.5pt;color:#142952;margin-top:14pt;margin-bottom:5pt;page-break-after:avoid;">${esc(
      sec.heading
    )}</h2>`;
    for (const p of sec.paragraphs) {
      html += `<p style="margin:0 0 6pt 0;text-align:justify;line-height:1.38;">${esc(p).replace(
        /\n/g,
        "<br/>"
      )}</p>`;
    }
    if (sec.bullets && sec.bullets.length > 0) {
      html += `<ul style="margin:2pt 0 8pt 18pt;padding:0;">`;
      for (const b of sec.bullets) {
        html += `<li style="margin-bottom:4pt;text-align:justify;">${esc(b)}</li>`;
      }
      html += `</ul>`;
    }
    if (sec.table) {
      html += `<table style="width:100%;border-collapse:collapse;margin:6pt 0 10pt 0;font-size:9.5pt;"><thead><tr>`;
      for (const h of sec.table.headers) {
        html += `<th style="border:1px solid #94A3B8;background:#EEF3FA;color:#142952;padding:5pt;text-align:left;">${esc(
          h
        )}</th>`;
      }
      html += `</tr></thead><tbody>`;
      for (const r of sec.table.rows) {
        html += `<tr>`;
        for (const c of r) {
          html += `<td style="border:1px solid #CBD5E1;padding:5pt;vertical-align:top;">${esc(
            c
          ).replace(/\n/g, "<br/>")}</td>`;
        }
        html += `</tr>`;
      }
      html += `</tbody></table>`;
    }
    return html;
  };

  const htmlDoc = `\uFEFF<html xmlns:o="urn:schemas-microsoft-com:office:office"
xmlns:w="urn:schemas-microsoft-com:office:word"
xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<title>${esc(doc.mainTitle)}</title>
<!--[if gte mso 9]><xml>
<w:WordDocument>
<w:View>Print</w:View>
<w:Zoom>100</w:Zoom>
<w:DoNotOptimizeForBrowser/>
</w:WordDocument>
</xml><![endif]-->
<style>
  @page WordSection1 { size: 595.3pt 841.9pt; margin: 65pt 65pt 65pt 65pt; }
  div.WordSection1 { page: WordSection1; font-family: Calibri, Arial, sans-serif; font-size: 10.5pt; color: #181C26; }
</style>
</head>
<body>
<div class="WordSection1">
  <div style="border-bottom:2px solid #142952;padding-bottom:8pt;margin-bottom:14pt;">
    <div style="font-size:13pt;font-weight:bold;color:#142952;">${esc(doc.headerOrgTitle)}</div>
    <div style="font-size:9pt;color:#475569;">${esc(doc.headerSubTitle)}</div>
    <div style="font-size:8.5pt;color:#64748B;font-style:italic;">${esc(doc.lawComplianceBadge)}</div>
  </div>

  <div style="text-align:center;margin-bottom:14pt;">
    <div style="font-size:10pt;font-weight:bold;color:#475569;">${esc(doc.regulationKindLabel)}</div>
    <h1 style="font-size:13pt;color:#142952;margin:4pt 0 0 0;">${esc(doc.mainTitle)}</h1>
  </div>

  <p style="background:#F8FAFC;border:1px solid #CBD5E1;padding:8pt;font-style:italic;text-align:justify;margin-bottom:12pt;">
    ${esc(doc.preamble)}
  </p>

  ${doc.sections.map(renderSecHtml).join("\n")}

  <hr style="border:none;border-top:1px solid #CBD5E1;margin:16pt 0 8pt 0;"/>
  ${doc.closingClauseLines
    .map((cl) => `<div style="font-size:9.5pt;color:#475569;margin-bottom:2pt;">${esc(cl)}</div>`)
    .join("")}

  <table style="width:100%;margin-top:24pt;border:none;">
    <tr>
      <td style="width:50%;vertical-align:top;">${esc(doc.signatureBlock.placeAndDate)}</td>
      <td style="width:50%;text-align:right;vertical-align:top;">
        <div>........................................................</div>
        <div style="font-weight:bold;color:#142952;margin-top:3pt;">${esc(
          doc.signatureBlock.signerName
        )}</div>
        <div style="font-size:9.5pt;color:#475569;">${esc(doc.signatureBlock.signerRole)}</div>
      </td>
    </tr>
  </table>

  ${doc.appendices
    .map(
      (app) => `
    <br clear="all" style="page-break-before:always;mso-break-type:section-break"/>
    <div style="text-align:center;border-bottom:1px solid #CBD5E1;padding-bottom:8pt;margin-bottom:12pt;">
      <div style="font-size:9.5pt;font-weight:bold;color:#64748B;">${esc(app.label)}</div>
      <h2 style="font-size:12pt;color:#142952;margin:4pt 0 0 0;">${esc(app.title)}</h2>
    </div>
    ${app.sections.map(renderSecHtml).join("\n")}
  `
    )
    .join("\n")}
</div>
</body>
</html>`;

  return Buffer.from(htmlDoc, "utf8");
}
