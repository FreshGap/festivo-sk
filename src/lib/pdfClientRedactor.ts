"use client";

import {
  detectRedactionTargets,
  type RedactionMatch,
  type RedactionStyle,
} from "./gdprRedactionEngine";

export interface NormalizedBox {
  xPct: number; // 0..1 odľava
  yPct: number; // 0..1 zhora
  wPct: number; // 0..1 šírka
  hPct: number; // 0..1 výška
}

export interface PdfDetectedItem extends RedactionMatch {
  pageIndex: number;
  boxes: NormalizedBox[];
  selected: boolean;
}

export interface ManualRedactionBox {
  id: string;
  pageIndex: number;
  box: NormalizedBox;
  label: string;
}

export interface LoadedPdfPage {
  pageIndex: number;
  widthPt: number;
  heightPt: number;
  previewDataUrl: string;
  isScanned: boolean;
  extractedCharCount: number;
}

export interface LoadedPdfDocument {
  fileName: string;
  pageCount: number;
  pages: LoadedPdfPage[];
  items: PdfDetectedItem[];
  rawBytes: Uint8Array;
  truncatedByPageCap: boolean;
}

interface TextItemSegment {
  str: string;
  start: number;
  end: number;
  tx: number;
  ty: number;
  width: number;
  height: number;
}

async function getPdfJs() {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  return pdfjs;
}

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function mergeSameLineBoxes(boxes: NormalizedBox[]): NormalizedBox[] {
  if (boxes.length <= 1) return boxes;
  const sorted = [...boxes].sort((a, b) => a.yPct - b.yPct || a.xPct - b.xPct);
  const merged: NormalizedBox[] = [];

  for (const box of sorted) {
    const last = merged[merged.length - 1];
    if (!last) {
      merged.push({ ...box });
      continue;
    }
    const midYLast = last.yPct + last.hPct / 2;
    const midYCurr = box.yPct + box.hPct / 2;
    const sameLine = Math.abs(midYLast - midYCurr) < Math.max(last.hPct, box.hPct) * 0.55;
    const closeX = box.xPct <= last.xPct + last.wPct + 0.025;

    if (sameLine && closeX) {
      const minX = Math.min(last.xPct, box.xPct);
      const minY = Math.min(last.yPct, box.yPct);
      const maxX = Math.max(last.xPct + last.wPct, box.xPct + box.wPct);
      const maxY = Math.max(last.yPct + last.hPct, box.yPct + box.hPct);
      last.xPct = minX;
      last.yPct = minY;
      last.wPct = maxX - minX;
      last.hPct = maxY - minY;
    } else {
      merged.push({ ...box });
    }
  }

  return merged;
}

function drawRedactionRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  style: RedactionStyle
) {
  ctx.fillStyle = "#000000";
  ctx.fillRect(x, y, w, h);

  if (style === "label" && w >= 42 && h >= 12) {
    const fontSize = Math.max(8, Math.min(13, Math.floor(h * 0.58)));
    ctx.font = `bold ${fontSize}px sans-serif`;
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const text = w < 95 ? "GDPR" : "[ANONYMIZOVANÉ]";
    ctx.fillText(text, x + w / 2, y + h / 2, Math.max(10, w - 4));
  }
}

function drawDemoWatermark(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate(-Math.PI / 6);
  ctx.font = `bold ${Math.round(width * 0.065)}px sans-serif`;
  ctx.fillStyle = "rgba(13, 148, 136, 0.16)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("DEMO UKÁŽKA – FESTIVO.SK", 0, -40);
  ctx.fillText("DEMO UKÁŽKA – FESTIVO.SK", 0, 120);
  ctx.restore();
}

export async function loadAndAnalyzePdf(
  fileBytes: Uint8Array,
  fileName: string,
  maxPages = 60
): Promise<LoadedPdfDocument> {
  const pdfjs = await getPdfJs();
  // Kópia bytov, aby PDF.js worker nemutoval/neodpojil pôvodný ArrayBuffer
  const loadingCopy = fileBytes.slice();
  const loadingTask = pdfjs.getDocument({ data: loadingCopy });
  const pdfDoc = await loadingTask.promise;

  const totalPages = pdfDoc.numPages;
  const pageCount = Math.min(totalPages, maxPages);
  const pages: LoadedPdfPage[] = [];
  const items: PdfDetectedItem[] = [];

  for (let i = 0; i < pageCount; i++) {
    const page = await pdfDoc.getPage(i + 1);
    const baseViewport = page.getViewport({ scale: 1 });
    const previewScale = Math.min(1.5, 1350 / Math.max(1, baseViewport.width));
    const previewViewport = page.getViewport({ scale: previewScale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(previewViewport.width));
    canvas.height = Math.max(1, Math.floor(previewViewport.height));

    await page.render({ canvas, viewport: previewViewport }).promise;
    const previewDataUrl = canvas.toDataURL("image/jpeg", 0.86);

    const textContent = await page.getTextContent();
    const segments: TextItemSegment[] = [];
    let fullText = "";

    for (const rawItem of textContent.items) {
      if (!("str" in rawItem)) continue;
      const str = rawItem.str || "";
      if (!str) {
        if (rawItem.hasEOL) fullText += "\n";
        continue;
      }

      const start = fullText.length;
      fullText += str;
      const end = fullText.length;

      const t = rawItem.transform;
      const estHeight = Math.max(
        6,
        Number(rawItem.height) || Math.hypot(t[2], t[3]) || Math.abs(t[0]) || 10
      );
      const estWidth = Math.max(0, Number(rawItem.width) || 0);

      segments.push({
        str,
        start,
        end,
        tx: t[4],
        ty: t[5],
        width: estWidth,
        height: estHeight,
      });

      if (rawItem.hasEOL) {
        fullText += "\n";
      } else {
        fullText += " ";
      }
    }

    const extractedCharCount = fullText.replace(/\s+/g, "").length;
    const isScanned = extractedCharCount < 15;

    pages.push({
      pageIndex: i,
      widthPt: baseViewport.width,
      heightPt: baseViewport.height,
      previewDataUrl,
      isScanned,
      extractedCharCount,
    });

    if (!isScanned) {
      const detected = detectRedactionTargets(fullText, `p${i + 1}`);
      for (const hit of detected) {
        const rawBoxes: NormalizedBox[] = [];
        for (const seg of segments) {
          if (seg.end <= hit.start || seg.start >= hit.end) continue;
          const overlapStart = Math.max(hit.start, seg.start) - seg.start;
          const overlapEnd = Math.min(hit.end, seg.end) - seg.start;
          const segLen = Math.max(1, seg.str.length);
          const xStartPdf = seg.tx + (seg.width * overlapStart) / segLen;
          const xEndPdf = seg.tx + (seg.width * overlapEnd) / segLen;
          const yBottomPdf = seg.ty - seg.height * 0.22;
          const yTopPdf = seg.ty + seg.height * 1.05;

          const [vx1, vy1] = previewViewport.convertToViewportPoint(xStartPdf, yBottomPdf);
          const [vx2, vy2] = previewViewport.convertToViewportPoint(xEndPdf, yTopPdf);
          const minX = Math.min(vx1, vx2) - 2;
          const maxX = Math.max(vx1, vx2) + 2;
          const minY = Math.min(vy1, vy2) - 2;
          const maxY = Math.max(vy1, vy2) + 2;

          rawBoxes.push({
            xPct: clamp01(minX / canvas.width),
            yPct: clamp01(minY / canvas.height),
            wPct: clamp01((maxX - minX) / canvas.width),
            hPct: clamp01((maxY - minY) / canvas.height),
          });
        }

        const boxes = mergeSameLineBoxes(rawBoxes);
        if (boxes.length > 0) {
          items.push({
            ...hit,
            pageIndex: i,
            boxes,
            selected: hit.defaultSelected,
          });
        }
      }
    }
  }

  await loadingTask.destroy();

  return {
    fileName,
    pageCount,
    pages,
    items,
    rawBytes: fileBytes.slice(),
    truncatedByPageCap: totalPages > maxPages,
  };
}

export async function exportRedactedPdf(params: {
  rawBytes: Uint8Array;
  items: PdfDetectedItem[];
  manualBoxes: ManualRedactionBox[];
  redactionStyle: RedactionStyle;
  isDemo: boolean;
  maxPages?: number;
}): Promise<Uint8Array> {
  const {
    rawBytes,
    items,
    manualBoxes,
    redactionStyle,
    isDemo,
    maxPages = 60,
  } = params;

  const [pdfjs, { PDFDocument }] = await Promise.all([getPdfJs(), import("pdf-lib")]);
  const srcLoadingTask = pdfjs.getDocument({ data: rawBytes.slice() });
  const srcDoc = await srcLoadingTask.promise;
  const outDoc = await PDFDocument.create();

  const pageCount = Math.min(srcDoc.numPages, maxPages);

  for (let i = 0; i < pageCount; i++) {
    const page = await srcDoc.getPage(i + 1);
    const baseViewport = page.getViewport({ scale: 1 });
    const exportScale = Math.min(
      2.0,
      2400 / Math.max(1, baseViewport.width, baseViewport.height)
    );
    const viewport = page.getViewport({ scale: exportScale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    await page.render({ canvas, viewport }).promise;
    const ctx = canvas.getContext("2d");
    if (!ctx) continue;

    // 1. Trvalé začiernenie všetkých vybraných automatických nálezov
    const pageAutoItems = items.filter((it) => it.pageIndex === i && it.selected);
    for (const item of pageAutoItems) {
      for (const box of item.boxes) {
        drawRedactionRect(
          ctx,
          box.xPct * canvas.width,
          box.yPct * canvas.height,
          box.wPct * canvas.width,
          box.hPct * canvas.height,
          redactionStyle
        );
      }
    }

    // 2. Trvalé začiernenie všetkých ručných boxov (podpisy, skeny)
    const pageManualBoxes = manualBoxes.filter((b) => b.pageIndex === i);
    for (const mb of pageManualBoxes) {
      drawRedactionRect(
        ctx,
        mb.box.xPct * canvas.width,
        mb.box.yPct * canvas.height,
        mb.box.wPct * canvas.width,
        mb.box.hPct * canvas.height,
        "blackout"
      );
    }

    if (isDemo) {
      drawDemoWatermark(ctx, canvas.width, canvas.height);
    }

    const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.9);
    const jpegBytes = Uint8Array.from(atob(jpegDataUrl.split(",")[1]), (c) =>
      c.charCodeAt(0)
    );
    const embeddedImage = await outDoc.embedJpg(jpegBytes);
    const outPage = outDoc.addPage([baseViewport.width, baseViewport.height]);
    outPage.drawImage(embeddedImage, {
      x: 0,
      y: 0,
      width: baseViewport.width,
      height: baseViewport.height,
    });
  }

  await srcLoadingTask.destroy();

  // Vymazanie skrytých metadát súboru
  outDoc.setTitle("");
  outDoc.setAuthor("");
  outDoc.setSubject("");
  outDoc.setKeywords([]);
  outDoc.setCreator("FESTIVO.SK GDPR Anonymizátor");
  outDoc.setProducer("FESTIVO.SK");
  outDoc.setCreationDate(new Date());
  outDoc.setModificationDate(new Date());

  return await outDoc.save();
}
