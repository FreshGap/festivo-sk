"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  createDemoPdfBytes,
  type RedactionSeverity,
  type RedactionStyle,
} from "@/lib/gdprRedactionEngine";
import {
  exportRedactedPdf,
  loadAndAnalyzePdf,
  type LoadedPdfDocument,
  type ManualRedactionBox,
  type NormalizedBox,
  type PdfDetectedItem,
} from "@/lib/pdfClientRedactor";
import {
  buildRedactedDocxBlob,
  exportRenderedDocxToPdf,
  loadAndAnalyzeDocx,
  renderDocxPreview,
  type DocxDetectedItem,
  type LoadedDocxDocument,
} from "@/lib/docxClientRedactor";
import type {
  AnonymizerAccountPublic,
  AnonymizerUsageRecord,
  AnnualQuotaSummary,
} from "@/lib/anonymizerStore";
import {
  DEFAULT_ANONYMIZER_PLAN,
  formatDateSkShort,
  formatEur,
} from "@/lib/anonymizerConfig";

interface Props {
  isDemo?: boolean;
  account?: AnonymizerAccountPublic | null;
  quota?: AnnualQuotaSummary | null;
  recentUsage?: AnonymizerUsageRecord[];
  onQuotaUpdate?: (quota: AnnualQuotaSummary, recentUsage: AnonymizerUsageRecord[]) => void;
  onLogout?: () => void;
  onExitDemo?: () => void;
  autoLoadDemo?: boolean;
}

function getSeverityStyles(severity: RedactionSeverity): {
  badge: string;
  overlay: string;
  border: string;
  label: string;
} {
  if (severity === "critical") {
    return {
      badge: "bg-red-100 text-red-800 border-red-200",
      overlay: "bg-red-500/25 border-red-600",
      border: "border-red-300",
      label: "Kritické",
    };
  }
  if (severity === "high") {
    return {
      badge: "bg-amber-100 text-amber-800 border-amber-200",
      overlay: "bg-amber-500/25 border-amber-600",
      border: "border-amber-300",
      label: "Vysoké",
    };
  }
  return {
    badge: "bg-sky-100 text-sky-800 border-sky-200",
    overlay: "bg-sky-500/25 border-sky-600",
    border: "border-sky-300",
    label: "Stredné",
  };
}

function makeDownloadName(originalName: string, ext: "pdf" | "docx"): string {
  const base = originalName.replace(/\.(pdf|docx)$/i, "").replace(/[^\p{L}\p{N}_-]+/gu, "_");
  return `${base || "dokument"}_ANONYMIZOVANE.${ext}`;
}

function triggerDownload(bytesOrBlob: Uint8Array | Blob, filename: string, mime: string) {
  const blob =
    bytesOrBlob instanceof Blob
      ? bytesOrBlob
      : new Blob([bytesOrBlob as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function formatDateSk(iso: string): string {
  try {
    return new Date(iso).toLocaleString("sk-SK", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export default function GdprAnonymizerWorkspace({
  isDemo = false,
  account = null,
  quota = null,
  recentUsage = [],
  onQuotaUpdate,
  onLogout,
  onExitDemo,
  autoLoadDemo = false,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pdfStageRef = useRef<HTMLDivElement | null>(null);
  const docxHostRef = useRef<HTMLDivElement | null>(null);
  const docxPageElsRef = useRef<HTMLElement[]>([]);

  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [processingMsg, setProcessingMsg] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);

  // Relácia nahraného dokumentu (rovnaké ID = 1 kredit aj pri PDF + DOCX stiahnutí)
  const [docSessionId, setDocSessionId] = useState<string>("");
  const [docType, setDocType] = useState<"pdf" | "docx" | null>(null);
  const [pdfDoc, setPdfDoc] = useState<LoadedPdfDocument | null>(null);
  const [pdfItems, setPdfItems] = useState<PdfDetectedItem[]>([]);
  const [docxDoc, setDocxDoc] = useState<LoadedDocxDocument | null>(null);
  const [docxItems, setDocxItems] = useState<DocxDetectedItem[]>([]);
  const [docxPageCount, setDocxPageCount] = useState<number>(1);
  const [docxPageRects, setDocxPageRects] = useState<
    Array<{ top: number; left: number; width: number; height: number }>
  >([]);

  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [zoom, setZoom] = useState<number>(1);
  const [redactionStyle, setRedactionStyle] = useState<RedactionStyle>("blackout");
  const [brushMode, setBrushMode] = useState(false);
  const [manualBoxes, setManualBoxes] = useState<ManualRedactionBox[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [orderBusy, setOrderBusy] = useState<"pack" | "renew" | null>(null);

  // Stav ťahania myšou pre Čierny štetec
  const [drawDraft, setDrawDraft] = useState<{
    pageIndex: number;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
  } | null>(null);

  const resetDocument = useCallback(() => {
    setDocType(null);
    setDocSessionId("");
    setPdfDoc(null);
    setPdfItems([]);
    setDocxDoc(null);
    setDocxItems([]);
    setDocxPageCount(1);
    setDocxPageRects([]);
    setCurrentPageIndex(0);
    setManualBoxes([]);
    setBrushMode(false);
    setDrawDraft(null);
    setStatusError(null);
    setStatusSuccess(null);
    if (docxHostRef.current) docxHostRef.current.innerHTML = "";
    docxPageElsRef.current = [];
  }, []);

  const handleLoadDemoContract = useCallback(async () => {
    setStatusError(null);
    setStatusSuccess(null);
    setProcessingMsg("Generujem a analyzujem ukážkovú obecnú zmluvu...");
    try {
      const demoBytes = await createDemoPdfBytes();
      const loaded = await loadAndAnalyzePdf(
        demoBytes,
        "Ukazkova_najomna_zmluva_2026_0148.pdf",
        DEFAULT_ANONYMIZER_PLAN.maxPdfPages
      );
      setDocType("pdf");
      setDocSessionId(crypto.randomUUID());
      setPdfDoc(loaded);
      setPdfItems(loaded.items);
      setDocxDoc(null);
      setDocxItems([]);
      setCurrentPageIndex(0);
      setManualBoxes([]);
      setStatusSuccess(
        `Načítaná ukážková zmluva: automaticky odhalených ${loaded.items.length} osobných údajov občana. Údaje obce a firmy s.r.o. zostali nedotknuté!`
      );
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : "Nepodarilo sa načítať ukážkovú zmluvu."
      );
    } finally {
      setProcessingMsg(null);
    }
  }, []);

  useEffect(() => {
    if (autoLoadDemo && !docType) {
      void handleLoadDemoContract();
    }
  }, [autoLoadDemo, docType, handleLoadDemoContract]);

  // Prekreslenie DOCX náhľadu pri zmene checkboxov alebo štýlu začiernenia
  const measureDocxPages = useCallback(() => {
    const host = docxHostRef.current;
    if (!host) return;
    const hostRect = host.getBoundingClientRect();
    const els = docxPageElsRef.current;
    setDocxPageRects(
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return {
          top: r.top - hostRect.top,
          left: r.left - hostRect.left,
          width: r.width,
          height: r.height,
        };
      })
    );
  }, []);

  useEffect(() => {
    if (docType !== "docx" || !docxDoc || !docxHostRef.current) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const blob = await buildRedactedDocxBlob({
          rawBytes: docxDoc.rawBytes,
          items: docxItems,
          redactionStyle,
        });
        if (cancelled || !docxHostRef.current) return;
        const els = await renderDocxPreview(blob, docxHostRef.current);
        if (cancelled) return;
        docxPageElsRef.current = els;
        setDocxPageCount(els.length);
        // Počkame 1 frame na vykreslenie rozmerov A4 stránok
        requestAnimationFrame(() => {
          if (!cancelled) measureDocxPages();
        });
      } catch (err) {
        if (!cancelled) {
          setStatusError(
            err instanceof Error
              ? `Chyba pri náhľade DOCX: ${err.message}`
              : "Nepodarilo sa vykresliť DOCX náhľad."
          );
        }
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [docType, docxDoc, docxItems, redactionStyle, measureDocxPages]);

  useEffect(() => {
    if (docType !== "docx") return;
    const onResize = () => measureDocxPages();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [docType, measureDocxPages, zoom]);

  const handleFile = async (file: File) => {
    setStatusError(null);
    setStatusSuccess(null);

    const lower = file.name.toLowerCase();
    const isPdf = lower.endsWith(".pdf") || file.type === "application/pdf";
    const isDocx =
      lower.endsWith(".docx") ||
      file.type ===
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

    if (!isPdf && !isDocx) {
      setStatusError("Podporované sú iba súbory PDF (.pdf) a Word (.docx).");
      return;
    }

    const maxBytes = DEFAULT_ANONYMIZER_PLAN.maxUploadSizeMb * 1024 * 1024;
    if (file.size > maxBytes) {
      setStatusError(
        `Súbor presahuje maximálnu veľkosť ${DEFAULT_ANONYMIZER_PLAN.maxUploadSizeMb} MB.`
      );
      return;
    }

    setManualBoxes([]);
    setBrushMode(false);
    setCurrentPageIndex(0);
    setDocSessionId(crypto.randomUUID());

    if (isPdf) {
      setProcessingMsg("Analyzujem strany a textovú vrstvu PDF priamo v prehliadači...");
      try {
        const buffer = await file.arrayBuffer();
        const loaded = await loadAndAnalyzePdf(
          new Uint8Array(buffer),
          file.name,
          DEFAULT_ANONYMIZER_PLAN.maxPdfPages
        );
        setDocxDoc(null);
        setDocxItems([]);
        setPdfDoc(loaded);
        setPdfItems(loaded.items);
        setDocType("pdf");
        const scannedCount = loaded.pages.filter((p) => p.isScanned).length;
        if (scannedCount === loaded.pageCount) {
          setBrushMode(true);
          setStatusSuccess(
            `Nahrané skenované PDF (${loaded.pageCount} str.) bez textovej vrstvy. Aktivovali sme Čierny štetec – potiahnutím myši zakryte citlivé údaje a podpisy.`
          );
        } else {
          setStatusSuccess(
            `Analyzovaných ${loaded.pageCount} strán: automaticky nájdených ${loaded.items.length} osobných údajov.${
              scannedCount > 0 ? ` (${scannedCount} str. vyzerá ako sken – overte ich ručne.)` : ""
            }${loaded.truncatedByPageCap ? ` (Zobrazených prvých ${DEFAULT_ANONYMIZER_PLAN.maxPdfPages} strán.)` : ""}`
          );
        }
      } catch (err) {
        setStatusError(
          err instanceof Error
            ? `Nepodarilo sa otvoriť PDF: ${err.message}`
            : "PDF súbor sa nepodarilo načítať (môže byť zaheslovaný alebo poškodený)."
        );
      } finally {
        setProcessingMsg(null);
      }
    } else {
      setProcessingMsg("Rozbaľujem a kontrolujem DOCX dokument priamo v prehliadači...");
      try {
        const buffer = await file.arrayBuffer();
        const loaded = await loadAndAnalyzeDocx(buffer, file.name);
        setPdfDoc(null);
        setPdfItems([]);
        setDocxDoc(loaded);
        setDocxItems(loaded.items);
        setDocType("docx");
        setStatusSuccess(
          `DOCX dokument načítaný: automaticky nájdených ${loaded.items.length} osobných údajov. V náhľade vidíte živý stav po anonymizácii.`
        );
      } catch (err) {
        setStatusError(
          err instanceof Error
            ? `Nepodarilo sa načítať DOCX: ${err.message}`
            : "DOCX súbor sa nepodarilo spracovať."
        );
      } finally {
        setProcessingMsg(null);
      }
    }
  };

  const togglePdfItem = (id: string) => {
    setPdfItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, selected: !it.selected } : it))
    );
  };

  const toggleDocxItem = (id: string) => {
    setDocxItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, selected: !it.selected } : it))
    );
  };

  const setAllSelected = (val: boolean) => {
    if (docType === "pdf") {
      setPdfItems((prev) => prev.map((it) => ({ ...it, selected: val })));
    } else if (docType === "docx") {
      setDocxItems((prev) => prev.map((it) => ({ ...it, selected: val })));
    }
  };

  // Kreslenie ručného čierneho boxu (myš / pointer)
  const startBrushDraw = (
    e: React.PointerEvent<HTMLDivElement>,
    pageIndex: number
  ) => {
    if (!brushMode) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrawDraft({ pageIndex, startX: x, startY: y, curX: x, curY: y });
  };

  const moveBrushDraw = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawDraft) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setDrawDraft((prev) => (prev ? { ...prev, curX: x, curY: y } : null));
  };

  const finishBrushDraw = () => {
    if (!drawDraft) return;
    const xPct = Math.min(drawDraft.startX, drawDraft.curX);
    const yPct = Math.min(drawDraft.startY, drawDraft.curY);
    const wPct = Math.abs(drawDraft.curX - drawDraft.startX);
    const hPct = Math.abs(drawDraft.curY - drawDraft.startY);
    if (wPct >= 0.01 && hPct >= 0.008) {
      const box: NormalizedBox = { xPct, yPct, wPct, hPct };
      setManualBoxes((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          pageIndex: drawDraft.pageIndex,
          box,
          label: `Ručné prekrytie #${prev.length + 1}`,
        },
      ]);
    }
    setDrawDraft(null);
  };

  const undoLastManualBox = () => {
    setManualBoxes((prev) => prev.slice(0, -1));
  };

  const removeManualBox = (id: string) => {
    setManualBoxes((prev) => prev.filter((b) => b.id !== id));
  };

  const activeItems = docType === "pdf" ? pdfItems : docxItems;
  const selectedAutoCount = activeItems.filter((i) => i.selected).length;
  const criticalCount = activeItems.filter((i) => i.severity === "critical").length;
  const highCount = activeItems.filter((i) => i.severity === "high").length;
  const mediumCount = activeItems.filter((i) => i.severity === "medium").length;

  const consumeCreditIfAuthenticated = async (
    exportFormat: "pdf" | "docx"
  ): Promise<boolean> => {
    if (isDemo) return true;
    const pageCount = docType === "pdf" ? pdfDoc?.pageCount || 1 : docxPageCount;

    // PRÍSNE ZERO-PII: Neposiela sa ani obsah dokumentu, ani jeho názov!
    const res = await fetch("/api/anonymizer/consume", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        documentSessionId: docSessionId,
        fileType: docType || "pdf",
        exportFormat,
        pageCount,
        autoRedactionsCount: selectedAutoCount,
        manualRedactionsCount: manualBoxes.length,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      setStatusError(
        data?.error ||
          "Nepodarilo sa zaevidovať dokument z vášho mesačného limitu. Skúste sa prosím znova prihlásiť."
      );
      return false;
    }

    if (data.quota && onQuotaUpdate) {
      onQuotaUpdate(data.quota, Array.isArray(data.recentUsage) ? data.recentUsage : recentUsage);
    }
    return true;
  };

  const handleExportPdf = async () => {
    if (!docType) return;
    setStatusError(null);
    setStatusSuccess(null);
    setExporting(true);
    try {
      const ok = await consumeCreditIfAuthenticated("pdf");
      if (!ok) return;

      if (docType === "pdf" && pdfDoc) {
        const bytes = await exportRedactedPdf({
          rawBytes: pdfDoc.rawBytes,
          items: pdfItems,
          manualBoxes,
          redactionStyle,
          isDemo,
          maxPages: DEFAULT_ANONYMIZER_PLAN.maxPdfPages,
        });
        triggerDownload(
          bytes,
          makeDownloadName(pdfDoc.fileName, "pdf"),
          "application/pdf"
        );
        setStatusSuccess(
          `Hotovo! Stiahnuté bezpečne anonymizované PDF (${selectedAutoCount} automatických + ${manualBoxes.length} ručných prekrytí). Text pod čiernymi poľami je nenávratne zničený a metadáta sú vymazané.`
        );
      } else if (docType === "docx" && docxDoc) {
        const pageEls =
          docxPageElsRef.current.length > 0
            ? docxPageElsRef.current
            : docxHostRef.current
            ? [docxHostRef.current]
            : [];
        if (pageEls.length === 0) {
          throw new Error("Náhľad DOCX stránok ešte nie je pripravený.");
        }
        const bytes = await exportRenderedDocxToPdf({
          pageElements: pageEls,
          manualBoxes,
          isDemo,
        });
        triggerDownload(
          bytes,
          makeDownloadName(docxDoc.fileName, "pdf"),
          "application/pdf"
        );
        setStatusSuccess(
          `Hotovo! Stiahnuté anonymizované PDF z Word dokumentu (${selectedAutoCount} automatických + ${manualBoxes.length} ručných prekrytí).`
        );
      }
    } catch (err) {
      setStatusError(
        err instanceof Error ? `Chyba pri exporte PDF: ${err.message}` : "Export PDF zlyhal."
      );
    } finally {
      setExporting(false);
    }
  };

  const handleExportDocx = async () => {
    if (docType !== "docx" || !docxDoc) return;
    setStatusError(null);
    setStatusSuccess(null);
    setExporting(true);
    try {
      const ok = await consumeCreditIfAuthenticated("docx");
      if (!ok) return;

      const blob = await buildRedactedDocxBlob({
        rawBytes: docxDoc.rawBytes,
        items: docxItems,
        redactionStyle,
      });
      triggerDownload(
        blob,
        makeDownloadName(docxDoc.fileName, "docx"),
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      );
      setStatusSuccess(
        "Hotovo! Stiahnutý anonymizovaný súbor DOCX s vymazanými metadátami. (Použitý rovnaký 1 kredit ako pri exporte PDF.)"
      );
    } catch (err) {
      setStatusError(
        err instanceof Error ? `Chyba pri exporte DOCX: ${err.message}` : "Export DOCX zlyhal."
      );
    } finally {
      setExporting(false);
    }
  };

  const handleOrderFromWorkspace = async (kind: "pack" | "renew") => {
    if (!account || !quota) return;
    setOrderBusy(kind);
    setStatusError(null);
    setStatusSuccess(null);
    try {
      const isPack = kind === "pack";
      const estimatedPriceEur = isPack ? quota.extraPackPriceEur : quota.annualPriceEur;
      const serviceLabel = isPack
        ? `Doobjednávka balíka +${quota.extraPackDocs} dokumentov do GDPR Anonymizátora (${formatEur(estimatedPriceEur)})`
        : `Predĺženie GDPR Anonymizátora na ďalší technický rok (${quota.annualLimit} dok. / ${formatEur(estimatedPriceEur)})`;
      const res = await fetch("/api/lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audienceType: "obec",
          organizationName: account.municipality_name,
          domainOrIco: account.ico,
          contactEmail: account.contact_email,
          inquiryType: isPack ? "gdpr_anonymizer_pack" : "gdpr_anonymizer_renew",
          selectedServices: [serviceLabel],
          estimatedPriceEur,
          procurementMode: "priama_objednavka",
          notes: `Automatická žiadosť z portálu /anonymizator (cyklus #${quota.subscriptionCycle}). Aktuálna platnosť: ${formatDateSkShort(quota.subscriptionStartedAt)} – ${formatDateSkShort(quota.subscriptionEndsAt)}.`,
        }),
      });
      if (!res.ok) throw new Error("Nepodarilo sa odoslať žiadosť.");
      setStatusSuccess(
        isPack
          ? `Žiadosť o balík +${quota.extraPackDocs} dokumentov (${formatEur(estimatedPriceEur)}) bola odoslaná. Po vystavení a úhrade faktúry vám kredity hneď pripíšeme.`
          : `Žiadosť o predĺženie na ďalší technický rok (${formatEur(estimatedPriceEur)}) bola odoslaná. Po úhrade faktúry vám aktivujeme nový ročný limit ${quota.annualLimit} dokumentov.`
      );
    } catch {
      setStatusError("Nepodarilo sa odoslať požiadavku. Napíšte nám prosím na info@festivo.sk.");
    } finally {
      setOrderBusy(null);
    }
  };

  const currentPdfPage = pdfDoc ? pdfDoc.pages[currentPageIndex] : null;
  const quotaPct = quota
    ? quota.annualLimit > 0
      ? Math.min(100, Math.round((quota.usedBase / quota.annualLimit) * 100))
      : 100
    : 0;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Horná lišta aplikácie */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <Link href="/" className="shrink-0">
              <img
                src="/festivo-logo-light.svg"
                alt="FESTIVO.SK"
                className="h-10 w-auto object-contain"
              />
            </Link>
            <div className="hidden sm:block h-6 w-px bg-slate-200" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-900 text-sm sm:text-base truncate">
                  GDPR Anonymizátor
                </span>
                {isDemo ? (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                    DEMO režim
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-teal-100 text-teal-800 border border-teal-200">
                    Zero Retention
                  </span>
                )}
              </div>
              {account && (
                <p className="text-xs text-slate-500 truncate">
                  {account.municipality_name} • {account.contact_email}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
              100 % v prehliadači – súbory sa neukladajú na server
            </div>
            {isDemo && onExitDemo && (
              <button
                onClick={onExitDemo}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-900 text-white hover:bg-blue-800 transition cursor-pointer"
              >
                Prihlásiť sa / Aktivovať
              </button>
            )}
            {!isDemo && onLogout && (
              <button
                onClick={onLogout}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 border border-slate-200 hover:bg-slate-100 transition cursor-pointer"
              >
                Odhlásiť sa
              </button>
            )}
          </div>
        </div>

        {/* Pruh s ročným technickým limitom obce */}
        {!isDemo && quota && (
          <div className="bg-slate-900 text-white">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="font-semibold text-teal-300">
                  {quota.awaitingFirstLogin
                    ? "Technický rok: spúšťa sa dnes"
                    : `Platnosť: ${formatDateSkShort(quota.subscriptionStartedAt)} – ${formatDateSkShort(quota.subscriptionEndsAt)}`}
                </span>
                {quota.daysUntilExpiry !== null && !quota.isExpired && (
                  <span
                    className={`px-2 py-0.5 rounded font-semibold ${
                      quota.isExpiringSoon
                        ? "bg-amber-500/25 text-amber-300 border border-amber-400/40"
                        : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    zostáva {quota.daysUntilExpiry} dní
                  </span>
                )}
                {quota.isExpired && (
                  <span className="px-2 py-0.5 rounded bg-red-500/30 text-red-200 border border-red-400/40 font-bold">
                    Expirované
                  </span>
                )}
                <span>
                  Zostáva{" "}
                  <strong className="text-white">
                    {quota.totalRemainingCredits}
                  </strong>{" "}
                  dok. (základ {quota.remainingBase}/{quota.annualLimit}
                  {quota.purchasedExtraCredits > 0
                    ? ` + ${quota.purchasedExtraCredits} extra`
                    : ""}
                  )
                </span>
                <div className="w-24 h-2 bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      quota.totalRemainingCredits === 0 ? "bg-amber-400" : "bg-teal-400"
                    }`}
                    style={{ width: `${quotaPct}%` }}
                  />
                </div>
              </div>
              <div className="flex items-center gap-3 flex-wrap">
                {quota.totalRemainingCredits <= 10 && !quota.isExpired && (
                  <button
                    disabled={orderBusy !== null}
                    onClick={() => void handleOrderFromWorkspace("pack")}
                    className="px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold cursor-pointer disabled:opacity-60"
                  >
                    {orderBusy === "pack"
                      ? "Odosielam..."
                      : `+${quota.extraPackDocs} dok. (${formatEur(quota.extraPackPriceEur)})`}
                  </button>
                )}
                {(quota.isExpiringSoon || quota.isExpired) && (
                  <button
                    disabled={orderBusy !== null}
                    onClick={() => void handleOrderFromWorkspace("renew")}
                    className="px-2.5 py-1 rounded-lg bg-teal-400 hover:bg-teal-300 text-slate-950 font-bold cursor-pointer disabled:opacity-60"
                  >
                    {orderBusy === "renew"
                      ? "Odosielam..."
                      : `Predĺžiť rok (${formatEur(quota.annualPriceEur)})`}
                  </button>
                )}
                <button
                  onClick={() => setShowHistory((v) => !v)}
                  className="text-teal-300 hover:text-teal-200 underline font-semibold cursor-pointer"
                >
                  {showHistory ? "Skryť históriu" : `História (${recentUsage.length})`}
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Rozbaľovacia anonymná história čerpania */}
        {!isDemo && showHistory && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
            <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
              <div>
                <h3 className="font-bold text-slate-900">
                  Anonymná história čerpania (cyklus #{quota?.subscriptionCycle})
                </h3>
                <p className="text-xs text-emerald-700 font-medium">
                  Prísne Zero-PII: Názvy súborov ani ich obsah sa z bezpečnostných dôvodov nikde neukladajú.
                </p>
              </div>
              <button
                onClick={() => setShowHistory(false)}
                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Zavrieť
              </button>
            </div>
            {recentUsage.length === 0 ? (
              <p className="text-sm text-slate-500">
                V aktuálnom technickom roku zatiaľ nebol spracovaný žiadny dokument.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-4">Dátum a čas</th>
                      <th className="py-2 pr-4">Formát</th>
                      <th className="py-2 pr-4">Strany</th>
                      <th className="py-2 pr-4">Začiernené položky</th>
                      <th className="py-2">Zdroj kreditu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentUsage.map((rec) => (
                      <tr key={rec.id} className="text-slate-700">
                        <td className="py-2 pr-4 whitespace-nowrap text-xs text-slate-500">
                          {formatDateSk(rec.created_at)}
                        </td>
                        <td className="py-2 pr-4 uppercase text-xs font-bold text-slate-600">
                          {rec.file_type} → {rec.export_format}
                        </td>
                        <td className="py-2 pr-4">{rec.page_count}</td>
                        <td className="py-2 pr-4">
                          {rec.auto_redactions_count} auto
                          {rec.manual_redactions_count > 0
                            ? ` + ${rec.manual_redactions_count} ručne`
                            : ""}
                        </td>
                        <td className="py-2">
                          {rec.charge_type === "annual_base" && (
                            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-teal-50 text-teal-700 border border-teal-200">
                              Ročný balík
                            </span>
                          )}
                          {rec.charge_type === "extra_pack" && (
                            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Extra balík (+{quota?.extraPackDocs || 20})
                            </span>
                          )}
                          {rec.charge_type === "overage" && (
                            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                              Rezerva nad limit
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Stavové správy */}
        {statusError && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start justify-between gap-3">
            <span>{statusError}</span>
            <button
              onClick={() => setStatusError(null)}
              className="text-red-500 hover:text-red-700 font-bold text-xs cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}
        {statusSuccess && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-start justify-between gap-3">
            <span>{statusSuccess}</span>
            <button
              onClick={() => setStatusSuccess(null)}
              className="text-emerald-600 hover:text-emerald-800 font-bold text-xs cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* Obrazovka nahrávania dokumentu */}
        {!docType && (
          <div className="max-w-3xl mx-auto py-8">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFile(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-3xl border-2 border-dashed p-12 text-center transition cursor-pointer bg-white shadow-sm ${
                isDraggingFile
                  ? "border-teal-500 bg-teal-50/60"
                  : "border-slate-300 hover:border-teal-500 hover:bg-slate-50/60"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                  e.target.value = "";
                }}
              />
              <div className="w-16 h-16 mx-auto mb-5 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-600">
                <svg className="w-8 h-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                </svg>
              </div>

              {processingMsg ? (
                <div className="space-y-3">
                  <div className="w-8 h-8 border-4 border-teal-500 border-t-transparent rounded-full animate-spin mx-auto" />
                  <p className="font-bold text-slate-900">{processingMsg}</p>
                </div>
              ) : (
                <>
                  <h2 className="text-2xl font-extrabold text-slate-900 mb-2">
                    Nahrajte zmluvu, uznesenie alebo zápisnicu
                  </h2>
                  <p className="text-slate-600 mb-6 max-w-lg mx-auto">
                    Podporované formáty: <strong>PDF</strong> (textové aj skenované) a{" "}
                    <strong>Word (.docx)</strong> do {DEFAULT_ANONYMIZER_PLAN.maxUploadSizeMb} MB.
                    Dokument sa spracúva priamo vo vašom počítači a nikdy neopúšťa prehliadač.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    <span className="px-6 py-3 rounded-xl bg-teal-600 text-white font-bold shadow-sm hover:bg-teal-700 transition">
                      Vybrať súbor PDF alebo DOCX
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleLoadDemoContract();
                      }}
                      className="px-5 py-3 rounded-xl bg-slate-100 text-slate-800 font-bold hover:bg-slate-200 transition cursor-pointer"
                    >
                      Otestovať na ukážkovej zmluve
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-8">
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs font-bold uppercase text-teal-700 mb-1">1. Automatická kontrola</div>
                <p className="text-sm text-slate-600">
                  Odhalí RČ (overené modulo 11), OP, pas/VP, súkromný IBAN, dátum narodenia, bydlisko, mobil, e-mail, EČV a údaje podľa čl. 9 GDPR.
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs font-bold uppercase text-teal-700 mb-1">2. Čierny štetec na podpisy</div>
                <p className="text-sm text-slate-600">
                  Pri skenovaných zmluvách jednoducho myšou zakryjete vlastnoručný podpis občana alebo akýkoľvek obrázok na stránke.
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4">
                <div className="text-xs font-bold uppercase text-teal-700 mb-1">3. Nenávratný export</div>
                <p className="text-sm text-slate-600">
                  Text pod čiernymi poľami je fyzicky zničený a metadáta súboru vymazané – nedá sa označiť ani skopírovať.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Hlavný pracovný priestor po načítaní dokumentu */}
        {docType && (
          <div className="space-y-4">
            {/* Nástrojová lišta */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-xs font-bold uppercase">
                  {docType}
                </span>
                <span className="font-semibold text-sm text-slate-800 truncate max-w-[240px]">
                  {docType === "pdf" ? pdfDoc?.fileName : docxDoc?.fileName}
                </span>
                <button
                  onClick={resetDocument}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
                >
                  Nahrať iný
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Navigácia strán pre PDF */}
                {docType === "pdf" && pdfDoc && pdfDoc.pageCount > 1 && (
                  <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1 text-xs font-bold">
                    <button
                      disabled={currentPageIndex === 0}
                      onClick={() => setCurrentPageIndex((p) => Math.max(0, p - 1))}
                      className="px-2 py-1 rounded hover:bg-white disabled:opacity-40 cursor-pointer"
                    >
                      ◀
                    </button>
                    <span className="px-2 text-slate-700">
                      Strana {currentPageIndex + 1} / {pdfDoc.pageCount}
                    </span>
                    <button
                      disabled={currentPageIndex >= pdfDoc.pageCount - 1}
                      onClick={() =>
                        setCurrentPageIndex((p) => Math.min(pdfDoc.pageCount - 1, p + 1))
                      }
                      className="px-2 py-1 rounded hover:bg-white disabled:opacity-40 cursor-pointer"
                    >
                      ▶
                    </button>
                  </div>
                )}

                {/* Lupa */}
                <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1 text-xs font-bold">
                  <button
                    onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
                    className="px-2 py-1 rounded hover:bg-white cursor-pointer"
                    title="Zmenšiť"
                  >
                    −
                  </button>
                  <span className="px-1.5 text-slate-700">{Math.round(zoom * 100)}%</span>
                  <button
                    onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))))}
                    className="px-2 py-1 rounded hover:bg-white cursor-pointer"
                    title="Zväčšiť"
                  >
                    +
                  </button>
                </div>

                {/* Štýl anonymizácie */}
                <div className="flex items-center bg-slate-100 rounded-lg p-1 text-xs font-semibold">
                  <button
                    onClick={() => setRedactionStyle("blackout")}
                    className={`px-2.5 py-1 rounded cursor-pointer transition ${
                      redactionStyle === "blackout"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    ████ Blok
                  </button>
                  <button
                    onClick={() => setRedactionStyle("label")}
                    className={`px-2.5 py-1 rounded cursor-pointer transition ${
                      redactionStyle === "label"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    [ANONYMIZOVANÉ]
                  </button>
                </div>

                {/* Čierny štetec */}
                <button
                  onClick={() => setBrushMode((b) => !b)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer border ${
                    brushMode
                      ? "bg-amber-500 text-white border-amber-600 shadow-sm"
                      : "bg-white text-slate-800 border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  <span className="inline-block w-3 h-3 rounded-sm bg-slate-900 border border-white/60" />
                  {brushMode ? "Čierny štetec ZAPNUTÝ" : "Čierny štetec (zakryť podpis)"}
                </button>

                {manualBoxes.length > 0 && (
                  <button
                    onClick={undoLastManualBox}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer"
                    title="Vrátiť posledný ručný obdĺžnik"
                  >
                    ↶ Späť
                  </button>
                )}
              </div>
            </div>

            {brushMode && (
              <div className="px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-center justify-between gap-2">
                <span>
                  Režim <strong>Čierny štetec</strong> je aktívny: podržte ľavé tlačidlo myši a potiahnite obdĺžnik cez vlastnoručný podpis, pečiatku alebo údaj na skene.
                </span>
                <button
                  onClick={() => setBrushMode(false)}
                  className="underline cursor-pointer shrink-0"
                >
                  Ukončiť kreslenie
                </button>
              </div>
            )}

            {/* Hlavný grid: Náhľad vľavo (68%) + Panel nálezov vpravo (32%) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Náhľad dokumentu */}
              <div className="lg:col-span-8 bg-slate-200/70 rounded-2xl border border-slate-300 p-4 overflow-auto max-h-[calc(100vh-210px)]">
                {docType === "pdf" && currentPdfPage && (
                  <div className="flex flex-col items-center gap-3">
                    {currentPdfPage.isScanned && (
                      <div className="w-full max-w-2xl p-3 rounded-xl bg-amber-100 border border-amber-300 text-amber-900 text-xs font-semibold">
                        Táto strana je obrázkový sken bez textovej vrstvy. Použite prosím{" "}
                        <strong>Čierny štetec</strong> v hornej lište a ručne zakryte osobné údaje a podpisy.
                      </div>
                    )}

                    <div
                      ref={pdfStageRef}
                      onPointerDown={(e) => startBrushDraw(e, currentPageIndex)}
                      onPointerMove={moveBrushDraw}
                      onPointerUp={finishBrushDraw}
                      style={{ width: `${Math.round(760 * zoom)}px` }}
                      className={`relative bg-white shadow-lg rounded overflow-hidden select-none ${
                        brushMode ? "cursor-crosshair" : "cursor-default"
                      }`}
                    >
                      <img
                        src={currentPdfPage.previewDataUrl}
                        alt={`Strana ${currentPageIndex + 1}`}
                        draggable={false}
                        className="w-full h-auto block pointer-events-none"
                      />

                      {/* Interaktívne zvýraznenia automaticky nájdených údajov */}
                      {pdfItems
                        .filter((it) => it.pageIndex === currentPageIndex)
                        .map((item) => {
                          const sev = getSeverityStyles(item.severity);
                          return item.boxes.map((box, bIdx) => (
                            <button
                              key={`${item.id}-${bIdx}`}
                              type="button"
                              onClick={(e) => {
                                if (brushMode) return;
                                e.stopPropagation();
                                togglePdfItem(item.id);
                              }}
                              title={`${item.label}: ${item.maskedValue} (kliknutím ${
                                item.selected ? "ponecháte" : "začiernite"
                              })`}
                              style={{
                                left: `${box.xPct * 100}%`,
                                top: `${box.yPct * 100}%`,
                                width: `${box.wPct * 100}%`,
                                height: `${box.hPct * 100}%`,
                              }}
                              className={`absolute transition flex items-center justify-center ${
                                brushMode ? "pointer-events-none" : "cursor-pointer"
                              } ${
                                item.selected
                                  ? "bg-slate-950/92 border border-teal-400"
                                  : `border-2 border-dashed ${sev.overlay} opacity-70 hover:opacity-100`
                              }`}
                            >
                              {item.selected &&
                                redactionStyle === "label" &&
                                box.wPct > 0.08 && (
                                  <span className="text-[8px] font-bold text-white leading-none truncate px-0.5">
                                    GDPR
                                  </span>
                                )}
                            </button>
                          ));
                        })}

                      {/* Ručne nakreslené čierne obdĺžniky */}
                      {manualBoxes
                        .filter((b) => b.pageIndex === currentPageIndex)
                        .map((mb) => (
                          <div
                            key={mb.id}
                            style={{
                              left: `${mb.box.xPct * 100}%`,
                              top: `${mb.box.yPct * 100}%`,
                              width: `${mb.box.wPct * 100}%`,
                              height: `${mb.box.hPct * 100}%`,
                            }}
                            className="absolute bg-black border border-amber-400 group"
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeManualBox(mb.id);
                              }}
                              title="Odstrániť ručné prekrytie"
                              className="opacity-0 group-hover:opacity-100 absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center shadow cursor-pointer"
                            >
                              ✕
                            </button>
                          </div>
                        ))}

                      {/* Aktuálne ťahaný obdĺžnik */}
                      {drawDraft && drawDraft.pageIndex === currentPageIndex && (
                        <div
                          style={{
                            left: `${Math.min(drawDraft.startX, drawDraft.curX) * 100}%`,
                            top: `${Math.min(drawDraft.startY, drawDraft.curY) * 100}%`,
                            width: `${Math.abs(drawDraft.curX - drawDraft.startX) * 100}%`,
                            height: `${Math.abs(drawDraft.curY - drawDraft.startY) * 100}%`,
                          }}
                          className="absolute bg-black/70 border-2 border-amber-400 pointer-events-none"
                        />
                      )}
                    </div>

                    {/* Miniatúry strán */}
                    {pdfDoc && pdfDoc.pageCount > 1 && (
                      <div className="flex items-center gap-2 flex-wrap justify-center pt-2">
                        {pdfDoc.pages.map((p) => {
                          const hitCount = pdfItems.filter(
                            (it) => it.pageIndex === p.pageIndex && it.selected
                          ).length;
                          const manCount = manualBoxes.filter(
                            (b) => b.pageIndex === p.pageIndex
                          ).length;
                          return (
                            <button
                              key={p.pageIndex}
                              onClick={() => setCurrentPageIndex(p.pageIndex)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer transition ${
                                p.pageIndex === currentPageIndex
                                  ? "bg-slate-900 text-white border-slate-900"
                                  : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                              }`}
                            >
                              Str. {p.pageIndex + 1}
                              {hitCount + manCount > 0 ? ` (${hitCount + manCount})` : ""}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {docType === "docx" && (
                  <div className="flex flex-col items-center">
                    <div
                      className="relative origin-top"
                      style={{
                        transform: `scale(${zoom})`,
                        transformOrigin: "top center",
                      }}
                    >
                      <div ref={docxHostRef} className="docx-preview-host" />

                      {/* Prekrytie pre ručný Čierny štetec nad každou A4 stranou DOCX */}
                      {docxPageRects.map((rect, pIdx) => (
                        <div
                          key={pIdx}
                          onPointerDown={(e) => startBrushDraw(e, pIdx)}
                          onPointerMove={moveBrushDraw}
                          onPointerUp={finishBrushDraw}
                          style={{
                            position: "absolute",
                            top: rect.top,
                            left: rect.left,
                            width: rect.width,
                            height: rect.height,
                          }}
                          className={`${
                            brushMode
                              ? "pointer-events-auto cursor-crosshair z-20"
                              : "pointer-events-none z-10"
                          }`}
                        >
                          {manualBoxes
                            .filter((b) => b.pageIndex === pIdx)
                            .map((mb) => (
                              <div
                                key={mb.id}
                                style={{
                                  left: `${mb.box.xPct * 100}%`,
                                  top: `${mb.box.yPct * 100}%`,
                                  width: `${mb.box.wPct * 100}%`,
                                  height: `${mb.box.hPct * 100}%`,
                                }}
                                className="absolute bg-black border border-amber-400 pointer-events-auto group"
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeManualBox(mb.id);
                                  }}
                                  className="opacity-0 group-hover:opacity-100 absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center shadow cursor-pointer"
                                >
                                  ✕
                                </button>
                              </div>
                            ))}

                          {drawDraft && drawDraft.pageIndex === pIdx && (
                            <div
                              style={{
                                left: `${Math.min(drawDraft.startX, drawDraft.curX) * 100}%`,
                                top: `${Math.min(drawDraft.startY, drawDraft.curY) * 100}%`,
                                width: `${Math.abs(drawDraft.curX - drawDraft.startX) * 100}%`,
                                height: `${Math.abs(drawDraft.curY - drawDraft.startY) * 100}%`,
                              }}
                              className="absolute bg-black/70 border-2 border-amber-400 pointer-events-none"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Pravý bočný panel: zoznam nálezov + export */}
              <div className="lg:col-span-4 space-y-4">
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-extrabold text-slate-900">
                      Nájdené osobné údaje ({activeItems.length})
                    </h3>
                    {activeItems.length > 0 && (
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <button
                          onClick={() => setAllSelected(true)}
                          className="text-teal-700 hover:underline cursor-pointer"
                        >
                          Všetky
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          onClick={() => setAllSelected(false)}
                          className="text-slate-500 hover:underline cursor-pointer"
                        >
                          Zrušiť
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Súhrn závažnosti */}
                  <div className="grid grid-cols-4 gap-2 text-center">
                    <div className="rounded-xl bg-red-50 border border-red-200 py-2 px-1">
                      <div className="text-lg font-extrabold text-red-700">{criticalCount}</div>
                      <div className="text-[10px] font-bold uppercase text-red-600">Kritické</div>
                    </div>
                    <div className="rounded-xl bg-amber-50 border border-amber-200 py-2 px-1">
                      <div className="text-lg font-extrabold text-amber-700">{highCount}</div>
                      <div className="text-[10px] font-bold uppercase text-amber-600">Vysoké</div>
                    </div>
                    <div className="rounded-xl bg-sky-50 border border-sky-200 py-2 px-1">
                      <div className="text-lg font-extrabold text-sky-700">{mediumCount}</div>
                      <div className="text-[10px] font-bold uppercase text-sky-600">Stredné</div>
                    </div>
                    <div className="rounded-xl bg-slate-100 border border-slate-300 py-2 px-1">
                      <div className="text-lg font-extrabold text-slate-800">{manualBoxes.length}</div>
                      <div className="text-[10px] font-bold uppercase text-slate-600">Ručne</div>
                    </div>
                  </div>

                  {/* Zoznam nálezov */}
                  <div className="max-h-[380px] overflow-y-auto space-y-2 pr-1">
                    {activeItems.length === 0 ? (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-xs text-emerald-900">
                        Automatická kontrola nezistila žiadne citlivé textové údaje FO. Pred zverejnením odporúčame vizuálne skontrolovať vlastnoručné podpisy na poslednej strane a prípadne ich zakryť <strong>Čiernym štetcom</strong>.
                      </div>
                    ) : (
                      activeItems.map((item) => {
                        const sev = getSeverityStyles(item.severity);
                        const isPdfItem = "pageIndex" in item;
                        return (
                          <div
                            key={item.id}
                            className={`rounded-xl border p-3 transition ${
                              item.selected
                                ? "bg-slate-50 border-slate-300"
                                : "bg-white border-slate-200 opacity-65"
                            }`}
                          >
                            <div className="flex items-start gap-2.5">
                              <input
                                type="checkbox"
                                checked={item.selected}
                                onChange={() =>
                                  isPdfItem
                                    ? togglePdfItem(item.id)
                                    : toggleDocxItem(item.id)
                                }
                                className="mt-1 h-4 w-4 rounded accent-teal-600 cursor-pointer"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="font-bold text-xs text-slate-900">
                                    {item.label}
                                  </span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${sev.badge}`}
                                  >
                                    {sev.label}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-600 mt-1 break-words font-mono bg-white border border-slate-200 rounded px-2 py-1">
                                  {item.maskedValue}
                                </p>
                                <div className="flex items-center justify-between gap-2 mt-1.5">
                                  <span className="text-[10px] text-slate-500 truncate">
                                    {item.lawReference}
                                  </span>
                                  {isPdfItem && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCurrentPageIndex((item as PdfDetectedItem).pageIndex)
                                      }
                                      className="text-[10px] font-bold text-teal-700 hover:underline shrink-0 cursor-pointer"
                                    >
                                      Str. {(item as PdfDetectedItem).pageIndex + 1} →
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Export tlačidlá */}
                  <div className="space-y-2.5 pt-2 border-t border-slate-200">
                    <button
                      disabled={exporting || (!isDemo && quota ? !quota.canProcessNextDoc : false)}
                      onClick={handleExportPdf}
                      className="w-full py-3.5 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-extrabold text-sm shadow-sm transition cursor-pointer flex items-center justify-center gap-2"
                    >
                      {exporting ? (
                        <>
                          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          Vytváram bezpečné PDF...
                        </>
                      ) : (
                        <>Anonymizovať a uložiť PDF na zverejnenie</>
                      )}
                    </button>

                    {docType === "docx" && (
                      <button
                        disabled={exporting || (!isDemo && quota ? !quota.canProcessNextDoc : false)}
                        onClick={handleExportDocx}
                        className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 font-bold text-xs transition cursor-pointer"
                      >
                        Stiahnuť aj anonymizovaný DOCX (rovnaký 1 kredit)
                      </button>
                    )}

                    <p className="text-[11px] text-slate-500 leading-relaxed text-center">
                      {isDemo
                        ? "V DEMO režime sa súbor sťahuje s jemnou vodotlačou zadarmo."
                        : `Export odoberie 1 dokument z vášho limitu. Opakované stiahnutie PDF + DOCX tohto istého súboru sa počíta len raz.`}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
