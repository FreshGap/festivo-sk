"use client";

import JSZip from "jszip";
import {
  detectRedactionTargets,
  type RedactionMatch,
  type RedactionStyle,
} from "./gdprRedactionEngine";
import type { ManualRedactionBox } from "./pdfClientRedactor";

export interface DocxDetectedItem extends RedactionMatch {
  partPath: string;
  paragraphIndex: number;
  selected: boolean;
}

export interface LoadedDocxDocument {
  fileName: string;
  rawBytes: ArrayBuffer;
  items: DocxDetectedItem[];
}

function getRelevantXmlParts(zip: JSZip): string[] {
  return Object.keys(zip.files).filter((name) => {
    if (zip.files[name].dir) return false;
    return (
      name === "word/document.xml" ||
      /^word\/header\d*\.xml$/i.test(name) ||
      /^word\/footer\d*\.xml$/i.test(name) ||
      name === "word/footnotes.xml" ||
      name === "word/endnotes.xml" ||
      name === "word/comments.xml"
    );
  });
}

function getWordElements(parent: Element | Document, localName: string): Element[] {
  const all = parent.getElementsByTagName("*");
  const result: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (el.localName === localName) {
      result.push(el);
    }
  }
  return result;
}

function getParagraphTextNodes(paragraph: Element): Element[] {
  const all = paragraph.getElementsByTagName("*");
  const nodes: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (el.localName === "t" && el.parentElement?.localName === "r") {
      // Ignorovať vnorený textbox odsek, aby sa text neriešil 2x
      let anc: Element | null = el.parentElement;
      let insideNestedP = false;
      while (anc && anc !== paragraph) {
        if (anc.localName === "p") {
          insideNestedP = true;
          break;
        }
        anc = anc.parentElement;
      }
      if (!insideNestedP) {
        nodes.push(el);
      }
    }
  }
  return nodes;
}

function buildReplacementString(length: number, style: RedactionStyle): string {
  if (style === "label") return "[ANONYMIZOVANÉ]";
  const barLen = Math.max(6, Math.min(20, length));
  return "█".repeat(barLen);
}

export async function loadAndAnalyzeDocx(
  buffer: ArrayBuffer,
  fileName: string
): Promise<LoadedDocxDocument> {
  const copy = buffer.slice(0);
  const zip = await JSZip.loadAsync(copy);
  const parts = getRelevantXmlParts(zip);
  const parser = new DOMParser();
  const items: DocxDetectedItem[] = [];

  for (const partPath of parts) {
    const xmlStr = await zip.file(partPath)?.async("text");
    if (!xmlStr) continue;
    const xmlDoc = parser.parseFromString(xmlStr, "application/xml");
    if (xmlDoc.getElementsByTagName("parsererror").length > 0) continue;

    const paragraphs = getWordElements(xmlDoc, "p");
    for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
      const tNodes = getParagraphTextNodes(paragraphs[pIdx]);
      if (tNodes.length === 0) continue;
      const paragraphText = tNodes.map((n) => n.textContent || "").join("");
      if (paragraphText.trim().length < 4) continue;

      const safePartSlug = partPath.replace(/[^a-z0-9]/gi, "_");
      const matches = detectRedactionTargets(paragraphText, `d_${safePartSlug}_p${pIdx}`);
      for (const hit of matches) {
        items.push({
          ...hit,
          partPath,
          paragraphIndex: pIdx,
          selected: hit.defaultSelected,
        });
      }
    }
  }

  return {
    fileName,
    rawBytes: copy,
    items,
  };
}

function scrubMetadataXml(xmlStr: string, tags: string[]): string {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlStr, "application/xml");
  if (xmlDoc.getElementsByTagName("parsererror").length > 0) return xmlStr;
  const tagSet = new Set(tags.map((t) => t.toLowerCase()));
  const all = xmlDoc.getElementsByTagName("*");
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (tagSet.has((el.localName || "").toLowerCase())) {
      el.textContent = "";
    }
  }
  return new XMLSerializer().serializeToString(xmlDoc);
}

/**
 * Aplikuje vybrané anonymizácie priamo do XML uzlov (<w:t>) aj pri rozdelených Word runoch
 * a vymaže skryté metadáta z docProps/core.xml a docProps/app.xml.
 */
export async function buildRedactedDocxBlob(params: {
  rawBytes: ArrayBuffer;
  items: DocxDetectedItem[];
  redactionStyle: RedactionStyle;
}): Promise<Blob> {
  const { rawBytes, items, redactionStyle } = params;
  const zip = await JSZip.loadAsync(rawBytes.slice(0));

  const selectedByPart = new Map<string, Map<number, DocxDetectedItem[]>>();
  for (const item of items) {
    if (!item.selected) continue;
    let partMap = selectedByPart.get(item.partPath);
    if (!partMap) {
      partMap = new Map<number, DocxDetectedItem[]>();
      selectedByPart.set(item.partPath, partMap);
    }
    const list = partMap.get(item.paragraphIndex) || [];
    list.push(item);
    partMap.set(item.paragraphIndex, list);
  }

  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  for (const [partPath, partMap] of selectedByPart.entries()) {
    const xmlStr = await zip.file(partPath)?.async("text");
    if (!xmlStr) continue;
    const xmlDoc = parser.parseFromString(xmlStr, "application/xml");
    if (xmlDoc.getElementsByTagName("parsererror").length > 0) continue;

    const paragraphs = getWordElements(xmlDoc, "p");

    for (const [pIdx, pItems] of partMap.entries()) {
      const paragraph = paragraphs[pIdx];
      if (!paragraph) continue;
      const tNodes = getParagraphTextNodes(paragraph);
      if (tNodes.length === 0) continue;

      const nodeTexts = tNodes.map((n) => n.textContent || "");
      const nodeStarts: number[] = [];
      let cursor = 0;
      for (const s of nodeTexts) {
        nodeStarts.push(cursor);
        cursor += s.length;
      }

      // Spracuj zmeny odzadu dopredu, aby sa indexy neposúvali!
      const sorted = [...pItems].sort((a, b) => b.start - a.start);

      for (const item of sorted) {
        const replacement = buildReplacementString(item.end - item.start, redactionStyle);
        let placed = false;

        for (let ni = 0; ni < tNodes.length; ni++) {
          const nStart = nodeStarts[ni];
          const nEnd = nStart + nodeTexts[ni].length;
          if (nEnd <= item.start || nStart >= item.end) continue;

          const localStart = Math.max(0, item.start - nStart);
          const localEnd = Math.min(nodeTexts[ni].length, item.end - nStart);
          const insertText = placed ? "" : replacement;
          placed = true;

          nodeTexts[ni] =
            nodeTexts[ni].slice(0, localStart) + insertText + nodeTexts[ni].slice(localEnd);
        }

        // Prepočítaj začiatky pre prípad ďalšej náhrady v tom istom odseku
        cursor = 0;
        for (let ni = 0; ni < nodeTexts.length; ni++) {
          nodeStarts[ni] = cursor;
          cursor += nodeTexts[ni].length;
        }
      }

      for (let ni = 0; ni < tNodes.length; ni++) {
        tNodes[ni].textContent = nodeTexts[ni];
      }
    }

    zip.file(partPath, serializer.serializeToString(xmlDoc));
  }

  // Vyčistenie metadát dokumentu
  const coreXml = await zip.file("docProps/core.xml")?.async("text");
  if (coreXml) {
    zip.file(
      "docProps/core.xml",
      scrubMetadataXml(coreXml, [
        "creator",
        "lastModifiedBy",
        "title",
        "subject",
        "description",
        "keywords",
        "category",
        "lastPrinted",
      ])
    );
  }
  const appXml = await zip.file("docProps/app.xml")?.async("text");
  if (appXml) {
    zip.file("docProps/app.xml", scrubMetadataXml(appXml, ["Company", "Manager", "HyperlinkBase"]));
  }

  return await zip.generateAsync({
    type: "blob",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

export async function renderDocxPreview(
  docxBlob: Blob,
  containerEl: HTMLElement
): Promise<HTMLElement[]> {
  const { renderAsync } = await import("docx-preview");
  containerEl.innerHTML = "";
  await renderAsync(docxBlob, containerEl, undefined, {
    className: "docx",
    inWrapper: true,
    ignoreWidth: false,
    ignoreHeight: false,
    ignoreFonts: false,
    breakPages: true,
    ignoreLastRenderedPageBreak: true,
    experimental: false,
    trimXmlDeclaration: true,
    useBase64URL: true,
  });

  const sections = Array.from(
    containerEl.querySelectorAll("section.docx")
  ) as HTMLElement[];
  if (sections.length > 0) return sections;
  return [containerEl];
}

export async function exportRenderedDocxToPdf(params: {
  pageElements: HTMLElement[];
  manualBoxes: ManualRedactionBox[];
  isDemo: boolean;
}): Promise<Uint8Array> {
  const { pageElements, manualBoxes, isDemo } = params;
  const [{ toCanvas }, { PDFDocument }] = await Promise.all([
    import("html-to-image"),
    import("pdf-lib"),
  ]);

  const outDoc = await PDFDocument.create();
  const A4_W = 595.28;
  const A4_H = 841.89;

  for (let i = 0; i < pageElements.length; i++) {
    const el = pageElements[i];
    const canvas = await toCanvas(el, {
      pixelRatio: 2,
      backgroundColor: "#ffffff",
      skipFonts: true,
      cacheBust: false,
    });

    const ctx = canvas.getContext("2d");
    if (ctx) {
      const boxes = manualBoxes.filter((b) => b.pageIndex === i);
      ctx.fillStyle = "#000000";
      for (const mb of boxes) {
        ctx.fillRect(
          mb.box.xPct * canvas.width,
          mb.box.yPct * canvas.height,
          mb.box.wPct * canvas.width,
          mb.box.hPct * canvas.height
        );
      }

      if (isDemo) {
        ctx.save();
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(-Math.PI / 6);
        ctx.font = `bold ${Math.round(canvas.width * 0.065)}px sans-serif`;
        ctx.fillStyle = "rgba(13, 148, 136, 0.16)";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("DEMO UKÁŽKA – FESTIVO.SK", 0, 0);
        ctx.restore();
      }
    }

    const jpegDataUrl = canvas.toDataURL("image/jpeg", 0.9);
    const jpegBytes = Uint8Array.from(atob(jpegDataUrl.split(",")[1]), (c) =>
      c.charCodeAt(0)
    );
    const img = await outDoc.embedJpg(jpegBytes);

    // Proporcionálne umiestnenie na A4 stránku
    const imgAspect = canvas.width / Math.max(1, canvas.height);
    const pageAspect = A4_W / A4_H;
    let drawW = A4_W;
    let drawH = A4_H;
    if (imgAspect > pageAspect) {
      drawH = A4_W / imgAspect;
    } else {
      drawW = A4_H * imgAspect;
    }
    const page = outDoc.addPage([A4_W, A4_H]);
    page.drawImage(img, {
      x: (A4_W - drawW) / 2,
      y: A4_H - drawH,
      width: drawW,
      height: drawH,
    });
  }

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
