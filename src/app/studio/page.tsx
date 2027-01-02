"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import StudioOutreachPanel from "@/components/StudioOutreachPanel";
import StudioInboxPanel from "@/components/StudioInboxPanel";
import StudioSecurityModal from "@/components/StudioSecurityModal";
import StudioAnonymizerPanel from "@/components/StudioAnonymizerPanel";
import StudioAccessibilityPanel from "@/components/StudioAccessibilityPanel";
import {
  ChecklistItemStatus,
  LEGISLATION_LAST_REVIEWED,
} from "@/lib/municipalChecklist";
import type { GdprIncident, GdprScanSummary, GdprSeverity } from "@/lib/gdprScanner";
import {
  DOCUMENT_CATALOG,
  DEFAULT_GENERATOR_PARAMS,
  generateMunicipalDocument,
  type DocumentGeneratorParams,
  type GeneratedMunicipalDocument,
  type MunicipalDocType,
  type MunicipalityKind,
} from "@/lib/municipalDocumentGenerator";

interface ChecklistResultItem {
  id: string;
  category:
    | "vzn_povinne"
    | "plany_strategicke"
    | "vzn_situacne"
    | "smernice_interne"
    | "web_povinnosti";
  title: string;
  lawReference: string;
  mustPublishOnWeb: boolean;
  publicationNote: string;
  status: ChecklistItemStatus;
  evidenceUrl?: string;
  evidenceLabel?: string;
  detectedYear?: number | null;
  detectedPeriod?: string | null;
  actualityWarning?: string;
  generatorDocType?: MunicipalDocType;
}

interface ScanResult {
  municipalityName: string;
  websiteUrl: string;
  pagesScannedCount?: number;
  docsDiscoveredCount?: number;
  crawledSubpages?: string[];
  fetchReachable: boolean;
  score: number;
  outdatedCount?: number;
  currentCount?: number;
  missingMandatoryCount?: number;
  throttledByTargetServer?: boolean;
  legislationReviewed?: string;
  checklistResults: ChecklistResultItem[];
  generatedSubject: string;
  generatedBody: string;
  savedToDb: boolean;
  emailSent: boolean;
}

interface LeadRecord {
  id: string;
  created_at?: string;
  createdAt?: string;
  audience_type?: string;
  organization_name?: string;
  organizationName?: string;
  domain_or_ico?: string;
  contact_name?: string;
  contact_email?: string;
  contactEmail?: string;
  estimated_price_eur?: number;
  procurement_mode?: string;
  notes?: string;
}

const CATEGORY_TITLES: Record<ChecklistResultItem["category"], { title: string; subtitle: string }> = {
  vzn_povinne: {
    title: "A. Povinné VZN obce (musia byť zverejnené na webe)",
    subtitle: "Vonkajšie právne predpisy obce pre verejnosť schvaľované obecným zastupiteľstvom",
  },
  plany_strategicke: {
    title: "B. Povinné strategické, rozvojové a krízové plány obce (PHSR, KPSS, Povodne, PO)",
    subtitle: "Povinné rozvojové a bezpečnostné dokumenty (nutné aj pre eurofondy a dotácie)",
  },
  vzn_situacne: {
    title: "C. Situačné VZN a základné samosprávne normy (Majetok, Štatút, Byty, Cintorín)",
    subtitle: "Zásady hospodárenia s majetkom, Štatút a Rokovací poriadok OZ, nájomné byty ŠFRB, pohrebiská",
  },
  smernice_interne: {
    title: "D. Povinné interné smernice (nemusia byť zverejnené na webe, ale musia byť schválené)",
    subtitle: "Vnútorné akty riadenia – kontrolujeme ich, ak sú na webe alebo ak nám ich obec pošle v prílohe",
  },
  web_povinnosti: {
    title: "E. Zákonné povinnosti webového sídla obce",
    subtitle: "Povinné moduly a štandardy prístupnosti na webe obce",
  },
};

export default function FestivoStudioPage() {
  const [authStatus, setAuthStatus] = useState<"checking" | "unauthenticated" | "authenticated">(
    "checking"
  );
  const [authConfigured, setAuthConfigured] = useState(true);
  const [loginPassword, setLoginPassword] = useState("");
  const [loginStep, setLoginStep] = useState<"password" | "totp">("password");
  const [challengeToken, setChallengeToken] = useState("");
  const [totpInput, setTotpInput] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);
  const [showSecurityModal, setShowSecurityModal] = useState(false);

  const [activeTab, setActiveTab] = useState<
    "scanner" | "gdpr" | "anonymizer" | "accessibility" | "generator" | "leads" | "outreach" | "inbox"
  >("scanner");

  // TAB 1: Scanner & AI Diagnostika State
  const [legislationVerified, setLegislationVerified] = useState(false);
  const [checkingLegislation, setCheckingLegislation] = useState(false);
  const [legislationResults, setLegislationResults] = useState<
    {
      code: string;
      name: string;
      url: string;
      reachable: boolean;
      statusText: string;
      effectiveDateHint: string | null;
    }[]
  >([]);
  const [legislationCheckedAt, setLegislationCheckedAt] = useState<string | null>(null);
  const [scanObecName, setScanObecName] = useState("Obec Trstín");
  const [scanUrl, setScanUrl] = useState("https://www.trstin.sk");
  const [scanMayorName, setScanMayorName] = useState("pán starosta / pani starostka");
  const [scanMayorEmail, setScanMayorEmail] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [printReportMode, setPrintReportMode] = useState(false);

  // TAB 2: GDPR AI Automat State
  const [gdprObecName, setGdprObecName] = useState("Obec Trstín");
  const [gdprUrl, setGdprUrl] = useState("https://www.trstin.sk");
  const [gdprScanning, setGdprScanning] = useState(false);
  const [gdprContinuing, setGdprContinuing] = useState(false);
  const [gdprAutoRunning, setGdprAutoRunning] = useState(false);
  const gdprAutoStopRef = useRef(false);
  const [gdprSummary, setGdprSummary] = useState<GdprScanSummary | null>(null);
  const [gdprPrintMode, setGdprPrintMode] = useState(false);

  // Manuálne pridanie GDPR incidentu (napr. po otvorení naskenovaného PDF)
  const [manualType, setManualType] = useState("Nezačiernené rodné číslo / podpis v skenovanej PDF zmluve");
  const [manualSeverity, setManualSeverity] = useState<GdprSeverity>("critical");
  const [manualPageUrl, setManualPageUrl] = useState("");
  const [manualDocUrl, setManualDocUrl] = useState("");
  const [manualDocName, setManualDocName] = useState("");
  const [manualSnippet, setManualSnippet] = useState("");

  // TAB 3: Document Generator State
  const [genParams, setGenParams] = useState<DocumentGeneratorParams>(DEFAULT_GENERATOR_PARAMS);
  const [liveEditMode, setLiveEditMode] = useState(false);
  const [customEditedDoc, setCustomEditedDoc] = useState<GeneratedMunicipalDocument | null>(null);
  const [downloadingFormat, setDownloadingFormat] = useState<"pdf" | "docx" | "doc" | null>(null);
  const [generatorError, setGeneratorError] = useState<string | null>(null);

  const previewDoc: GeneratedMunicipalDocument =
    liveEditMode && customEditedDoc ? customEditedDoc : generateMunicipalDocument(genParams);

  const updateGenParam = <K extends keyof DocumentGeneratorParams>(
    key: K,
    val: DocumentGeneratorParams[K]
  ) => {
    setGenParams((prev) => {
      const next = { ...prev, [key]: val };
      if (key === "municipalityKind") {
        const isMesto = val === "mesto";
        next.mayorRole = isMesto ? "primátor mesta" : "starosta obce";
        if (prev.municipalityName.startsWith("Obec ") && isMesto) {
          const core = prev.municipalityName.replace(/^Obec\s+/i, "");
          next.municipalityName = `Mesto ${core}`;
          next.municipalityGenitive = `Mesta ${core}`;
        } else if (prev.municipalityName.startsWith("Mesto ") && !isMesto) {
          const core = prev.municipalityName.replace(/^Mesto\s+/i, "");
          next.municipalityName = `Obec ${core}`;
          next.municipalityGenitive = `Obce ${core}`;
        }
      }
      return next;
    });
    if (liveEditMode) {
      setLiveEditMode(false);
      setCustomEditedDoc(null);
    }
  };

  const syncGeneratorFromScanner = () => {
    const rawName = (scanResult?.municipalityName || scanObecName || "Obec Trstín").trim();
    const isMesto = /^mesto\b/i.test(rawName);
    const core = rawName.replace(/^(obec|mesto)\s+/i, "").trim();
    const rawWeb = (scanResult?.websiteUrl || scanUrl || "www.obec.sk")
      .replace(/^https?:\/\//i, "")
      .replace(/\/+$/, "");

    setGenParams((prev) => ({
      ...prev,
      municipalityKind: isMesto ? "mesto" : "obec",
      municipalityName: rawName,
      municipalityGenitive: isMesto ? `Mesta ${core}` : `Obce ${core}`,
      websiteUrl: rawWeb,
      issuePlace: `V ${core}`,
      mayorRole: isMesto ? "primátor mesta" : "starosta obce",
    }));
    setLiveEditMode(false);
    setCustomEditedDoc(null);
  };

  const toggleLiveEditMode = () => {
    if (!liveEditMode) {
      setCustomEditedDoc(structuredClone(generateMunicipalDocument(genParams)));
      setLiveEditMode(true);
    } else {
      setLiveEditMode(false);
      setCustomEditedDoc(null);
    }
  };

  const handleDownloadDocument = async (format: "pdf" | "docx" | "doc") => {
    setDownloadingFormat(format);
    setGeneratorError(null);
    try {
      const payload =
        liveEditMode && customEditedDoc
          ? { format, customDoc: customEditedDoc }
          : { format, params: genParams };

      const res = await fetch("/api/generate-document", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Nepodarilo sa vygenerovať súbor.");
      }

      const blob = await res.blob();
      const disp = res.headers.get("Content-Disposition") || "";
      const fnMatch = disp.match(/filename="([^"]+)"/);
      const fileName = fnMatch ? fnMatch[1] : `${previewDoc.fileNameBase}.${format}`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setGeneratorError(
        err instanceof Error ? err.message : "Chyba pri sťahovaní vygenerovaného dokumentu."
      );
    } finally {
      setDownloadingFormat(null);
    }
  };

  // TAB 4: Leads State
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [leadsSource, setLeadsSource] = useState<string>("");

  useEffect(() => {
    let active = true;
    fetch("/api/studio-auth")
      .then((r) => r.json())
      .then((d) => {
        if (!active) return;
        setAuthConfigured(d.configured !== false);
        setAuthStatus(d.authenticated ? "authenticated" : "unauthenticated");
      })
      .catch(() => {
        if (active) setAuthStatus("unauthenticated");
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (authStatus === "authenticated" && activeTab === "leads") {
      fetch("/api/lead")
        .then((r) => {
          if (r.status === 401) {
            setAuthStatus("unauthenticated");
            return null;
          }
          return r.json();
        })
        .then((d) => {
          if (!d) return;
          setLeads(d.leads || []);
          setLeadsSource(d.source || "");
        })
        .catch(() => {});
    }
  }, [activeTab, authStatus]);

  const handleCheckLegislation = async () => {
    setCheckingLegislation(true);
    try {
      const res = await fetch("/api/legislation-check", { method: "POST" });
      const data = await res.json();
      if (res.ok && data.results) {
        setLegislationResults(data.results);
        setLegislationCheckedAt(data.checkedAt);
        setLegislationVerified(true);
      }
    } finally {
      setCheckingLegislation(false);
    }
  };

  const handleRunScan = async (sendEmailNow = false) => {
    setScanning(true);
    setCopied(false);
    try {
      const res = await fetch("/api/scanner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          municipalityName: scanObecName,
          websiteUrl: scanUrl,
          mayorName: scanMayorName,
          mayorEmail: scanMayorEmail,
          sendEmailNow,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setScanResult(data);
      } else {
        alert(data?.error || "AI Diagnostiku obce sa nepodarilo spustiť.");
      }
    } catch {
      alert("Nastala chyba spojenia pri spúšťaní AI Diagnostiky obce.");
    } finally {
      setScanning(false);
    }
  };

  const handleRunGdprScan = async () => {
    setGdprScanning(true);
    try {
      const res = await fetch("/api/gdpr-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          municipalityName: gdprObecName,
          websiteUrl: gdprUrl,
        }),
      });
      const data = await res.json();
      if (res.ok && data.summary) {
        let current: GdprScanSummary = data.summary;
        setGdprSummary(current);

        // Automatické doplnenie až 2 šetrných vĺn pre veľké weby (napr. ModernéObce.sk),
        // aby prvé spustenie bezpečne preskenovalo 250+ podstránok bez spustenia rate-limitu
        for (let wave = 0; wave < 2; wave++) {
          if ((current.remainingPagesCount || 0) === 0 || current.pagesScanned >= 260) {
            break;
          }
          const pauseMs = current.throttledByTargetServer ? 3500 : 1800;
          await new Promise((resolve) => setTimeout(resolve, pauseMs));
          const next = await runSingleGdprBatch(current);
          if (!next) break;
          current = next;
        }
      } else {
        alert(data?.error || "GDPR AI Diagnostiku sa nepodarilo spustiť.");
      }
    } catch {
      alert("Nastala chyba spojenia pri spúšťaní GDPR AI Diagnostiky.");
    } finally {
      setGdprScanning(false);
    }
  };

  const runSingleGdprBatch = async (
    currentSummary: GdprScanSummary
  ): Promise<GdprScanSummary | null> => {
    const res = await fetch("/api/gdpr-scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "CONTINUE_BATCH",
        websiteUrl: currentSummary.websiteUrl,
        remainingDocTargets: currentSummary.remainingDocTargets || [],
        remainingPageUrls: currentSummary.remainingPageUrls || [],
        crawledUrls: currentSummary.crawledUrls || [],
        knownDocUrls: currentSummary.knownDocUrls || [],
        maxBatch: 80,
      }),
    });
    const data = await res.json();
    if (res.ok && data.success) {
      const nextHasDpo = currentSummary.hasDpoContact || Boolean(data.extraDpoFound);
      const nextHasGdprPage = currentSummary.hasGdprPage || Boolean(data.extraGdprPageFound);

      let baseIncidents = currentSummary.incidents;
      if (!currentSummary.hasDpoContact && data.extraDpoFound) {
        baseIncidents = baseIncidents.filter(
          (i) => !i.incidentType.includes("Zodpovednú osobu (DPO)")
        );
      }
      if (!currentSummary.hasGdprPage && data.extraGdprPageFound) {
        baseIncidents = baseIncidents.filter(
          (i) => !i.incidentType.includes("informačné povinnosti prevádzkovateľa")
        );
      }

      const mergedIncidents: GdprIncident[] = [
        ...baseIncidents,
        ...(data.batchIncidents || []),
      ];
      const hasCritical = mergedIncidents.some((i) => i.severity === "critical");
      const hasHigh = mergedIncidents.some((i) => i.severity === "high");
      const nextRisk: GdprScanSummary["riskLevel"] = hasCritical
        ? "VYSOKÉ RIZIKO"
        : hasHigh || mergedIncidents.length >= 2
        ? "STREDNÉ RIZIKO"
        : "NÍZKE RIZIKO";

      const mergedCrawledUrls = Array.from(
        new Set([...(currentSummary.crawledUrls || []), ...(data.newCrawledUrls || [])])
      );
      const mergedKnownDocUrls = Array.from(
        new Set([...(currentSummary.knownDocUrls || []), ...(data.newKnownDocUrls || [])])
      );

      const updated: GdprScanSummary = {
        ...currentSummary,
        pagesScanned: currentSummary.pagesScanned + (data.pagesScannedDelta || 0),
        totalDocsFound: (currentSummary.totalDocsFound || 0) + (data.totalDocsFoundDelta || 0),
        crawledUrls: mergedCrawledUrls,
        knownDocUrls: mergedKnownDocUrls,
        hasDpoContact: nextHasDpo,
        dpoEvidenceUrl: currentSummary.dpoEvidenceUrl || data.extraDpoEvidenceUrl || "",
        hasGdprPage: nextHasGdprPage,
        pdfsScanned: currentSummary.pdfsScanned + (data.pdfsScanned || 0),
        officeDocsScanned:
          (currentSummary.officeDocsScanned || 0) + (data.officeDocsScanned || 0),
        preGdprCriticalDocsChecked:
          (currentSummary.preGdprCriticalDocsChecked || 0) +
          (data.preGdprCriticalDocsChecked || 0),
        skippedPreGdprCount:
          (currentSummary.skippedPreGdprCount || 0) + (data.skippedPreGdprCount || 0),
        remainingDocTargets: data.remainingDocTargets || [],
        remainingDocsCount: data.remainingDocsCount ?? 0,
        remainingPageUrls: data.remainingPageUrls || [],
        remainingPagesCount: data.remainingPagesCount ?? 0,
        throttledByTargetServer:
          Boolean(currentSummary.throttledByTargetServer) || Boolean(data.throttledByTargetServer),
        riskLevel: nextRisk,
        incidents: mergedIncidents,
      };
      setGdprSummary(updated);
      return updated;
    }
    alert(data?.error || "Doskenovanie ďalšej dávky sa nepodarilo.");
    return null;
  };

  const handleContinueGdprBatch = async () => {
    if (
      !gdprSummary ||
      (!gdprSummary.remainingDocTargets?.length && !gdprSummary.remainingPageUrls?.length)
    ) {
      return;
    }
    setGdprContinuing(true);
    try {
      await runSingleGdprBatch(gdprSummary);
    } catch {
      alert("Nastala chyba spojenia pri doskenovaní ďalšej dávky.");
    } finally {
      setGdprContinuing(false);
    }
  };

  const handleAutoContinueAllGdprBatches = async () => {
    if (gdprAutoRunning) {
      gdprAutoStopRef.current = true;
      return;
    }
    if (
      !gdprSummary ||
      (!gdprSummary.remainingDocTargets?.length && !gdprSummary.remainingPageUrls?.length)
    ) {
      return;
    }
    gdprAutoStopRef.current = false;
    setGdprAutoRunning(true);
    setGdprContinuing(true);
    try {
      let current: GdprScanSummary | null = gdprSummary;
      for (let step = 0; step < 25; step++) {
        if (gdprAutoStopRef.current || !current) break;
        const hasMoreDocs = (current.remainingDocsCount || 0) > 0;
        const hasMorePages = (current.remainingPagesCount || 0) > 0;
        if (!hasMoreDocs && !hasMorePages) break;

        const next = await runSingleGdprBatch(current);
        if (!next) break;
        current = next;
      }
    } catch {
      alert("Nastala chyba spojenia pri automatickom doskenovaní.");
    } finally {
      setGdprAutoRunning(false);
      setGdprContinuing(false);
      gdprAutoStopRef.current = false;
    }
  };

  const removeGdprIncident = (id: string) => {
    if (!gdprSummary) return;
    setGdprSummary({
      ...gdprSummary,
      incidents: gdprSummary.incidents.filter((i) => i.id !== id),
    });
  };

  const addManualGdprIncident = (e: React.FormEvent) => {
    e.preventDefault();
    if (!gdprSummary || !manualDocName) return;
    const newInc: GdprIncident = {
      id: crypto.randomUUID(),
      severity: manualSeverity,
      incidentType: manualType,
      documentDateLabel: "Manuálne overené (po 25. 5. 2018)",
      pageUrl: manualPageUrl || gdprSummary.websiteUrl,
      documentUrl: manualDocUrl || manualPageUrl || gdprSummary.websiteUrl,
      documentName: manualDocName,
      sourceType: "Skenované PDF (obrázkový sken)",
      maskedSnippet: manualSnippet || "Zistený neanonymizovaný osobný údaj v dokumente.",
      lawReference:
        "Čl. 5 ods. 1 písm. c) GDPR (od 25. 5. 2018) & § 5a zákona č. 211/2000 Z. z.",
      remediation:
        "Stiahnuť dokument z webu, trvalo odstrániť osobné údaje (rodné číslo, dátum narodenia, číslo OP, podpis FO) a nahrať anonymizované PDF.",
    };
    setGdprSummary({
      ...gdprSummary,
      incidents: [newInc, ...gdprSummary.incidents],
    });
    setManualDocName("");
    setManualSnippet("");
  };

  const handlePrintGdprReport = () => {
    setGdprPrintMode(true);
    setTimeout(() => {
      window.print();
      setGdprPrintMode(false);
    }, 150);
  };

  const updateChecklistStatus = (itemId: string, newStatus: ChecklistItemStatus) => {
    if (!scanResult) return;
    const updated = scanResult.checklistResults.map((item) =>
      item.id === itemId ? { ...item, status: newStatus } : item
    );
    const mandatoryItems = updated.filter((i) => i.mustPublishOnWeb);
    const mandCurrent = mandatoryItems.filter(
      (i) => i.status === "found_on_web" || i.status === "verified_from_attachment"
    ).length;
    const mandOutdated = mandatoryItems.filter((i) => i.status === "outdated_on_web").length;
    const mandMissing = mandatoryItems.filter((i) => i.status === "not_found_on_web").length;
    const newScore =
      mandatoryItems.length > 0
        ? Math.min(100, Math.round(((mandCurrent + 0.5 * mandOutdated) / mandatoryItems.length) * 100))
        : 0;
    setScanResult({
      ...scanResult,
      checklistResults: updated,
      score: newScore,
      outdatedCount: updated.filter((i) => i.status === "outdated_on_web").length,
      currentCount: updated.filter(
        (i) => i.status === "found_on_web" || i.status === "verified_from_attachment"
      ).length,
      missingMandatoryCount: mandMissing,
    });
  };

  const copyOutreachToClipboard = () => {
    if (!scanResult) return;
    navigator.clipboard.writeText(
      `Predmet: ${scanResult.generatedSubject}\n\n${scanResult.generatedBody}`
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  const handlePrintDiagnostikaReport = () => {
    setPrintReportMode(true);
    setTimeout(() => {
      window.print();
      setPrintReportMode(false);
    }, 150);
  };

  const categoriesOrder: ChecklistResultItem["category"][] = [
    "vzn_povinne",
    "plany_strategicke",
    "vzn_situacne",
    "smernice_interne",
    "web_povinnosti",
  ];

  const openItemInGenerator = (docType: MunicipalDocType) => {
    syncGeneratorFromScanner();
    setGenParams((prev) => ({ ...prev, docType }));
    setActiveTab("generator");
  };

  const handleStudioLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError(null);
    try {
      const payload =
        loginStep === "totp"
          ? { challengeToken, totpCode: totpInput }
          : { password: loginPassword };

      const res = await fetch("/api/studio-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (json.requires2FA && json.challengeToken) {
        setLoginPassword("");
        setChallengeToken(json.challengeToken);
        setTotpInput("");
        setLoginStep("totp");
      } else if (res.ok && json.ok) {
        setLoginPassword("");
        setChallengeToken("");
        setTotpInput("");
        setLoginStep("password");
        setAuthStatus("authenticated");
      } else {
        setLoginError(
          json.error ||
            (loginStep === "totp" ? "Neplatný 2FA kód." : "Nesprávne heslo.")
        );
      }
    } catch {
      setLoginError("Chyba pripojenia pri overovaní.");
    } finally {
      setLoginBusy(false);
    }
  };

  const handleStudioLogout = async () => {
    await fetch("/api/studio-auth", { method: "DELETE" }).catch(() => {});
    setLoginStep("password");
    setChallengeToken("");
    setTotpInput("");
    setShowSecurityModal(false);
    setAuthStatus("unauthenticated");
  };

  if (authStatus === "checking") {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center p-6">
        <div className="text-sm font-semibold animate-pulse">
          ⏳ Overujem prístup do Interného AI Štúdia Festivo.sk...
        </div>
      </div>
    );
  }

  if (authStatus === "unauthenticated") {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <form
          onSubmit={handleStudioLogin}
          className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-8 space-y-5 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-3">
            <img src="/festivo-logo-dark.svg" alt="Festivo.sk" className="h-9 w-auto" />
            <span className="px-2.5 py-1 rounded-full bg-teal-500/15 border border-teal-500/40 text-teal-300 text-[11px] font-extrabold">
              🔒 Admin zóna
            </span>
          </div>

          <div>
            <h1 className="text-xl font-extrabold text-white">
              Festivo.sk – Interné AI Štúdio
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Prístup k skeneru obcí, GDPR automatu, generátoru VZN a cold-email kampaniam je
              chránený heslom.
            </p>
          </div>

          {!authConfigured && (
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs">
              Upozornenie: V prostredí servera nie je nastavená premenná{" "}
              <code>FESTIVO_ADMIN_PASSWORD</code>.
            </div>
          )}

          {loginError && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-200 text-xs font-semibold">
              {loginError}
            </div>
          )}

          {loginStep === "password" ? (
            <div>
              <label className="block text-xs font-bold text-slate-300 mb-1.5">
                Administrátorské heslo
              </label>
              <input
                type="password"
                required
                autoFocus
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Zadajte heslo..."
                className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white focus:outline-none focus:border-teal-400"
              />
            </div>
          ) : (
            <div className="space-y-2">
              <div className="p-3 rounded-xl bg-teal-500/10 border border-teal-500/30 text-teal-200 text-xs">
                📱 Krok 2/2: Zadajte 6-miestny kód z Authenticator aplikácie (alebo záložný kód).
              </div>
              <label className="block text-xs font-bold text-slate-300">
                2FA / Záložný kód
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                autoFocus
                value={totpInput}
                onChange={(e) => setTotpInput(e.target.value)}
                placeholder="123456"
                className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-base text-white font-mono text-center tracking-widest focus:outline-none focus:border-teal-400"
              />
              <button
                type="button"
                onClick={() => {
                  setLoginStep("password");
                  setChallengeToken("");
                  setTotpInput("");
                  setLoginError(null);
                }}
                className="text-[11px] text-slate-400 hover:text-white underline cursor-pointer"
              >
                &larr; Späť na zadanie hesla
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={loginBusy}
            className="w-full py-3 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-sm cursor-pointer transition disabled:opacity-60"
          >
            {loginBusy
              ? "Overujem..."
              : loginStep === "totp"
              ? "✅ Overiť 2FA kód a vstúpiť"
              : "🔓 Prihlásiť sa do Štúdia"}
          </button>

          <div className="text-center pt-1">
            <Link href="/" className="text-xs text-slate-400 hover:text-white underline">
              &larr; Späť na verejný web festivo.sk
            </Link>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* HEADER */}
      <header className="bg-slate-900 border-b border-slate-800 px-6 py-4 no-print">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link href="/">
              <img src="/festivo-logo-dark.svg" alt="Festivo.sk" className="h-10 w-auto" />
            </Link>
            <span className="px-3 py-1 rounded-full bg-teal-500/20 border border-teal-500/40 text-teal-300 text-xs font-extrabold uppercase tracking-wider">
              🤖 Interné AI Štúdio &amp; Diagnostika Obcí
            </span>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition"
            >
              &larr; Späť na verejný web festivo.sk
            </Link>
            <button
              type="button"
              onClick={() => setShowSecurityModal(true)}
              className="px-4 py-2 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 border border-teal-500/40 text-teal-200 text-xs font-bold cursor-pointer transition"
            >
              🔐 Heslo &amp; 2FA
            </button>
            <button
              type="button"
              onClick={handleStudioLogout}
              className="px-4 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 text-xs font-bold cursor-pointer transition"
            >
              🚪 Odhlásiť sa
            </button>
          </div>
        </div>
      </header>

      {/* STUDIO NAVIGATION TABS */}
      <div className="bg-slate-900/60 border-b border-slate-800 px-6 py-3 no-print">
        <div className="max-w-7xl mx-auto flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("scanner")}
            className={`px-5 py-2.5 rounded-xl text-xs font-extrabold transition ${
              activeTab === "scanner"
                ? "bg-teal-500 text-slate-950 shadow-md"
                : "bg-slate-800/80 text-slate-300 hover:bg-slate-800"
            }`}
          >
            🔍 1. AI Diagnostika Obcí (Checklist VZN &amp; Smernice • 50 €)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("gdpr")}
            className={`px-5 py-2.5 rounded-xl text-xs font-extrabold transition ${
              activeTab === "gdpr"
                ? "bg-rose-500 text-white shadow-md"
                : "bg-slate-800/80 text-slate-300 hover:bg-slate-800"
            }`}
          >
            🛡️ 2. GDPR AI Automat &amp; PDF Report (50 €)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("generator")}
            className={`px-5 py-2.5 rounded-xl text-xs font-extrabold transition ${
              activeTab === "generator"
                ? "bg-amber-400 text-slate-950 shadow-md"
                : "bg-slate-800/80 text-slate-300 hover:bg-slate-800"
            }`}
          >
            📄 3. AI Generátor Smerníc &amp; VZN (PDF • DOCX • DOC)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("leads")}
            className={`px-5 py-2.5 rounded-xl text-xs font-extrabold transition ${
              activeTab === "leads"
                ? "bg-blue-500 text-white shadow-md"
                : "bg-slate-800/80 text-slate-300 hover:bg-slate-800"
            }`}
          >
            📬 4. Prijaté dopyty z webu
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("outreach")}
            className={`px-5 py-2.5 rounded-xl text-xs font-extrabold transition ${
              activeTab === "outreach"
                ? "bg-emerald-500 text-slate-950 shadow-md"
                : "bg-slate-800/80 text-slate-300 hover:bg-slate-800"
            }`}
          >
            📨 5. Cold Email &amp; Kampane Obcí
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("inbox")}
            className={`px-5 py-2.5 rounded-xl text-xs font-extrabold transition ${
              activeTab === "inbox"
                ? "bg-indigo-500 text-white shadow-md"
                : "bg-slate-800/80 text-slate-300 hover:bg-slate-800"
            }`}
          >
            📥 6. Smart AI Inbox &amp; Odpovede (Zoho)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("anonymizer")}
            className={`px-5 py-2.5 rounded-xl text-xs font-extrabold transition ${
              activeTab === "anonymizer"
                ? "bg-cyan-500 text-slate-950 shadow-md"
                : "bg-slate-800/80 text-slate-300 hover:bg-slate-800"
            }`}
          >
            🖤 7. Anonymizátor (Obce)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("accessibility")}
            className={`px-5 py-2.5 rounded-xl text-xs font-extrabold transition ${
              activeTab === "accessibility"
                ? "bg-violet-500 text-white shadow-md"
                : "bg-slate-800/80 text-slate-300 hover:bg-slate-800"
            }`}
          >
            ♿ 8. Webová prístupnosť (MIRRI)
          </button>
        </div>
      </div>

      {/* MAIN WORKSPACE */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
        {/* TAB 1: AI MUNICIPAL DIAGNOSTIKA & STRUCTURED CHECKLIST */}
        {activeTab === "scanner" && (
          <div className="space-y-6">
            <div className="bg-amber-500/10 border border-amber-400/40 rounded-2xl p-4 sm:p-5 space-y-4 no-print">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-amber-300 font-extrabold text-xs uppercase tracking-wider">
                    <span>⚖️ Krok 0 pred každou AI Diagnostikou: Automatické overenie legislatívy</span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Posledná revízia checklistu:{" "}
                    <strong className="text-white">{LEGISLATION_LAST_REVIEWED}</strong>. Klikni na
                    tlačidlo vpravo a systém automaticky preverí dostupnosť a posledné zmeny kľúčových
                    zákonov priamo na Slov-Lex.sk.
                  </p>
                  <div className="flex flex-wrap gap-3 pt-1 text-xs">
                    <a
                      href="https://www.slov-lex.sk"
                      target="_blank"
                      rel="noreferrer"
                      className="text-teal-300 hover:underline font-bold"
                    >
                      ↗ Slov-Lex.sk
                    </a>
                    <a
                      href="https://www.uvo.gov.sk"
                      target="_blank"
                      rel="noreferrer"
                      className="text-teal-300 hover:underline font-bold"
                    >
                      ↗ ÚVO.gov.sk (limity VO)
                    </a>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    disabled={checkingLegislation}
                    onClick={handleCheckLegislation}
                    className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs shadow cursor-pointer disabled:opacity-50"
                  >
                    {checkingLegislation
                      ? "🔄 Overujem Slov-Lex.sk..."
                      : "🔄 Automaticky overiť na Slov-Lex.sk"}
                  </button>

                  <label className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-amber-400/40 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={legislationVerified}
                      onChange={(e) => setLegislationVerified(e.target.checked)}
                      className="w-4 h-4 accent-amber-400"
                    />
                    <span className="text-xs font-bold text-white">
                      {legislationVerified ? "✅ Overené" : "Potvrdiť"}
                    </span>
                  </label>
                </div>
              </div>

              {legislationResults.length > 0 && (
                <div className="pt-3 border-t border-amber-400/20 space-y-2">
                  <div className="text-[11px] text-amber-200 font-bold">
                    Živá kontrola kľúčových zákonov (skontrolované:{" "}
                    {legislationCheckedAt
                      ? new Date(legislationCheckedAt).toLocaleString("sk-SK")
                      : "teraz"}
                    ):
                  </div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
                    {legislationResults.map((law) => (
                      <a
                        key={law.code}
                        href={law.url}
                        target="_blank"
                        rel="noreferrer"
                        className="p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 hover:border-teal-500 transition block"
                      >
                        <div className="flex items-center justify-between gap-1 font-bold text-white">
                          <span>{law.code}</span>
                          <span className={law.reachable ? "text-emerald-400" : "text-amber-400"}>
                            {law.reachable ? "● Online" : "○ Limit"}
                          </span>
                        </div>
                        <div className="text-slate-400 truncate mt-0.5">{law.name}</div>
                        {law.effectiveDateHint && (
                          <div className="text-teal-300 font-mono mt-1">
                            Účinnosť/dátum: {law.effectiveDateHint}
                          </div>
                        )}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="grid lg:grid-cols-12 gap-8">
              <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4 h-fit no-print">
                <div>
                  <span className="text-xs font-mono uppercase text-teal-400">
                    AI Diagnostika Samosprávy
                  </span>
                  <h1 className="text-xl font-extrabold text-white mt-1">
                    Skener webu &amp; Checklist povinností
                  </h1>
                  <p className="text-xs text-slate-400 mt-1">
                    Skener prejde úvodnú stránku aj podstránky (VZN, smernice, úradná tabuľa) a
                    označí nájdené vs. nenájdené predpisy.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    Názov obce / mesta
                  </label>
                  <input
                    type="text"
                    value={scanObecName}
                    onChange={(e) => setScanObecName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    Webová adresa obce (URL)
                  </label>
                  <input
                    type="text"
                    value={scanUrl}
                    onChange={(e) => setScanUrl(e.target.value)}
                    placeholder="https://www.obec.sk"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1">
                      Oslovenie starostu
                    </label>
                    <input
                      type="text"
                      value={scanMayorName}
                      onChange={(e) => setScanMayorName(e.target.value)}
                      placeholder="pán starosta Novák"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-1">
                      E-mail starostu
                    </label>
                    <input
                      type="email"
                      value={scanMayorEmail}
                      onChange={(e) => setScanMayorEmail(e.target.value)}
                      placeholder="starosta@obec.sk"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
                    />
                  </div>
                </div>

                <div className="pt-2 space-y-2.5">
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={() => handleRunScan(false)}
                    className="w-full py-3.5 rounded-xl bg-gradient-to-r from-teal-400 to-emerald-500 text-slate-950 font-extrabold text-sm shadow-lg cursor-pointer disabled:opacity-50"
                  >
                    {scanning
                      ? "🔍 Prehľadávam web a podstránky..."
                      : "🔍 Spustiť AI Diagnostiku obce"}
                  </button>
                </div>
              </div>

              <div className="lg:col-span-8 space-y-6">
                {!scanResult ? (
                  <div className="bg-slate-900/50 border border-slate-800 rounded-3xl p-10 text-center text-slate-400">
                    <div className="text-4xl mb-3">🏛️</div>
                    <div className="font-bold text-white text-base">
                      Pripravené na AI Diagnostiku obce
                    </div>
                  </div>
                ) : (
                  <>
                    <div
                      className={`rounded-3xl p-6 sm:p-8 space-y-6 ${
                        printReportMode
                          ? "bg-white text-slate-900"
                          : "bg-slate-900 border border-slate-800 text-slate-100"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-700/60 pb-4">
                        <div>
                          <span className="text-xs font-mono uppercase text-teal-400 print:text-teal-700">
                            Výstupný Report AI Diagnostiky • {scanResult.websiteUrl}
                          </span>
                          <h2 className="text-xl font-extrabold mt-0.5">
                            {scanResult.municipalityName} – Prehľad plnenia povinností
                          </h2>
                          <div className="text-[11px] opacity-75 mt-1">
                            Dátum: {new Date().toLocaleDateString("sk-SK")} • Prehľadaných{" "}
                            <strong>{scanResult.pagesScannedCount || 1} podstránok</strong> a{" "}
                            <strong>{scanResult.docsDiscoveredCount || 0} dokumentov</strong> •{" "}
                            {scanResult.legislationReviewed || LEGISLATION_LAST_REVIEWED}
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="px-4 py-2 rounded-2xl bg-slate-950/70 border border-slate-700 text-center print:bg-slate-100 print:text-slate-900">
                            <span className="text-[10px] uppercase opacity-70 block">
                              Overené položky
                            </span>
                            <span className="text-xl font-extrabold text-amber-400 print:text-slate-900">
                              {scanResult.score} %
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handlePrintDiagnostikaReport}
                            className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs shadow cursor-pointer no-print"
                          >
                            🖨️ Vytlačiť / Uložiť PDF Report
                          </button>
                        </div>
                      </div>

                      {scanResult.throttledByTargetServer && (
                        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 print:text-amber-900 print:bg-amber-50">
                          ℹ️ Web obce má zapnutú ochranu proti rýchlemu sťahovaniu – skener automaticky znížil rýchlosť, aby predišiel zablokovaniu.
                        </div>
                      )}

                      <div className="grid grid-cols-3 gap-3 text-xs">
                        <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 print:bg-emerald-50 print:text-emerald-900">
                          <span className="opacity-75 block text-[11px]">✅ Aktuálne na webe</span>
                          <strong className="text-lg font-extrabold">
                            {scanResult.currentCount ??
                              scanResult.checklistResults.filter(
                                (i) =>
                                  i.status === "found_on_web" ||
                                  i.status === "verified_from_attachment"
                              ).length}
                          </strong>
                        </div>
                        <div className="p-3 rounded-2xl bg-orange-500/10 border border-orange-500/30 text-orange-200 print:bg-orange-50 print:text-orange-900">
                          <span className="opacity-75 block text-[11px]">⏳ Zastarané / Na aktualizáciu</span>
                          <strong className="text-lg font-extrabold">
                            {scanResult.outdatedCount ??
                              scanResult.checklistResults.filter((i) => i.status === "outdated_on_web")
                                .length}
                          </strong>
                        </div>
                        <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 print:bg-amber-50 print:text-amber-900">
                          <span className="opacity-75 block text-[11px]">⚠️ Nenájdené (povinné na webe)</span>
                          <strong className="text-lg font-extrabold">
                            {scanResult.missingMandatoryCount ??
                              scanResult.checklistResults.filter(
                                (i) => i.mustPublishOnWeb && i.status === "not_found_on_web"
                              ).length}
                          </strong>
                        </div>
                      </div>

                      <div className="space-y-6">
                        {categoriesOrder.map((catKey) => {
                          const catItems = scanResult.checklistResults.filter(
                            (i) => i.category === catKey
                          );
                          const catMeta = CATEGORY_TITLES[catKey];
                          return (
                            <div key={catKey} className="space-y-2.5">
                              <div className="border-b border-slate-700/50 pb-1.5">
                                <h3 className="text-sm font-extrabold text-teal-300 print:text-slate-900">
                                  {catMeta.title}
                                </h3>
                                <p className="text-[11px] opacity-70">{catMeta.subtitle}</p>
                              </div>

                              <div className="space-y-2">
                                {catItems.map((item) => (
                                  <div
                                    key={item.id}
                                    className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs print:bg-white print:border-slate-300"
                                  >
                                    <div>
                                      <div className="font-bold text-sm print:text-slate-900">
                                        {item.title}
                                      </div>
                                      <div className="opacity-75 mt-0.5 flex flex-wrap gap-2">
                                        <span>📜 {item.lawReference}</span>
                                        <span>•</span>
                                        <span>{item.publicationNote}</span>
                                      </div>
                                        {item.evidenceUrl && (
                                          <div
                                            className={`mt-1 text-[11px] ${
                                              item.status === "outdated_on_web"
                                                ? "text-orange-300 print:text-orange-800"
                                                : "text-emerald-300 print:text-emerald-800"
                                            }`}
                                          >
                                            🔗 Nájdené:{" "}
                                            <a
                                              href={item.evidenceUrl}
                                              target="_blank"
                                              rel="noreferrer"
                                              className="underline font-semibold break-all"
                                            >
                                              {item.evidenceLabel || item.evidenceUrl}
                                            </a>
                                            {(item.detectedPeriod || item.detectedYear) && (
                                              <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-200 border border-slate-700 font-mono text-[10px] print:bg-slate-100 print:text-slate-800">
                                                📅{" "}
                                                {item.detectedPeriod
                                                  ? `Obdobie ${item.detectedPeriod}`
                                                  : `Rok ${item.detectedYear}`}
                                              </span>
                                            )}
                                          </div>
                                        )}
                                        {item.status === "outdated_on_web" && item.actualityWarning && (
                                          <div className="mt-1.5 p-2 rounded-lg bg-orange-500/15 border border-orange-500/35 text-[11px] text-orange-200 print:bg-orange-50 print:text-orange-900">
                                            ⚠️ {item.actualityWarning}
                                          </div>
                                        )}
                                      </div>

                                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                        <span
                                          className={`px-2.5 py-1 rounded-lg font-extrabold text-[11px] ${
                                            item.status === "found_on_web"
                                              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 print:text-emerald-800"
                                              : item.status === "outdated_on_web"
                                              ? "bg-orange-500/20 text-orange-300 border border-orange-500/40 print:text-orange-800"
                                              : item.status === "verified_from_attachment"
                                              ? "bg-sky-500/20 text-sky-300 border border-sky-500/40 print:text-blue-800"
                                              : "bg-amber-500/15 text-amber-300 border border-amber-500/30 print:text-amber-800"
                                          }`}
                                        >
                                          {item.status === "found_on_web" && "✅ Nájdené na webe"}
                                          {item.status === "outdated_on_web" &&
                                            "⏳ Zastarané – nutná aktualizácia"}
                                          {item.status === "verified_from_attachment" &&
                                            "📎 Overené z prílohy"}
                                          {item.status === "not_found_on_web" &&
                                            "⚠️ Nenájdené na vašom webe"}
                                        </span>

                                        <div className="flex items-center gap-1 ml-1 no-print">
                                          {item.generatorDocType && (
                                            <button
                                              type="button"
                                              onClick={() => openItemInGenerator(item.generatorDocType!)}
                                              className="px-2.5 py-1 rounded bg-amber-400/20 hover:bg-amber-400 text-amber-300 hover:text-slate-950 border border-amber-400/40 text-[10px] font-extrabold cursor-pointer transition"
                                              title="Otvoriť a vygenerovať tento dokument v AI Generátore"
                                            >
                                              📄 Vygenerovať
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateChecklistStatus(item.id, "found_on_web")
                                            }
                                            title="Označiť ako aktuálne na webe"
                                            className="px-2 py-1 rounded bg-slate-800 hover:bg-emerald-700 text-[10px]"
                                          >
                                            ✅
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateChecklistStatus(item.id, "outdated_on_web")
                                            }
                                            title="Označiť ako zastarané – nutná aktualizácia"
                                            className="px-2 py-1 rounded bg-slate-800 hover:bg-orange-700 text-[10px]"
                                          >
                                            ⏳
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateChecklistStatus(
                                                item.id,
                                                "verified_from_attachment"
                                              )
                                            }
                                            title="Overené z prílohy"
                                            className="px-2 py-1 rounded bg-slate-800 hover:bg-sky-700 text-[10px]"
                                          >
                                            📎
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              updateChecklistStatus(item.id, "not_found_on_web")
                                            }
                                            title="Označiť ako nenájdené na webe"
                                            className="px-2 py-1 rounded bg-slate-800 hover:bg-amber-700 text-[10px]"
                                          >
                                            ⚠️
                                          </button>
                                        </div>
                                      </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="bg-slate-900 border border-teal-500/40 rounded-3xl p-6 space-y-4 no-print">
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-extrabold text-white">
                          {scanResult.generatedSubject}
                        </h3>
                        <button
                          type="button"
                          onClick={copyOutreachToClipboard}
                          className="px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-xs cursor-pointer"
                        >
                          {copied ? "✅ Skopírované!" : "📋 Kopírovať e-mail"}
                        </button>
                      </div>
                      <pre className="whitespace-pre-wrap font-sans text-xs text-slate-200 bg-slate-950 p-4 rounded-2xl border border-slate-800 leading-relaxed">
                        {scanResult.generatedBody}
                      </pre>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: GDPR AI AUTOMAT & PDF REPORT (50 €) */}
        {activeTab === "gdpr" && (
          <div className="grid lg:grid-cols-12 gap-8">
            {/* Left Controls */}
            <div className="lg:col-span-4 space-y-6 no-print">
              <div className="bg-slate-900 border border-rose-500/30 rounded-3xl p-6 space-y-4">
                <div>
                  <span className="text-xs font-mono uppercase text-rose-400">
                    GDPR AI Automat • 50 € (0 € ak bez nálezu)
                  </span>
                  <h1 className="text-xl font-extrabold text-white mt-1">
                    Hĺbková kontrola úniku osobných údajov na webe a v PDF
                  </h1>
                  <p className="text-xs text-slate-400 mt-1">
                    Automat prehľadá až 110 podstránok (Zmluvy, Faktúry, Uznesenia, Zápisnice OZ,
                    Úradná tabuľa) a analyzuje <strong>PDF, DOCX, DOC aj RTF</strong>. Kontroluje
                    rodné čísla, OP, pasy/VP, IBAN FO, adresy FO, dátumy narodenia, súkromné
                    e-maily/telefóny, EČV, dlžníkov pod 160 €, čl. 9 GDPR a podpisy.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    Názov obce / mesta / organizácie
                  </label>
                  <input
                    type="text"
                    value={gdprObecName}
                    onChange={(e) => setGdprObecName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">
                    Webové sídlo obce (URL)
                  </label>
                  <input
                    type="text"
                    value={gdprUrl}
                    onChange={(e) => setGdprUrl(e.target.value)}
                    placeholder="https://www.obec.sk"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white"
                  />
                </div>

                <button
                  type="button"
                  disabled={gdprScanning}
                  onClick={handleRunGdprScan}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 hover:from-rose-400 hover:to-amber-400 text-white font-extrabold text-sm shadow-lg cursor-pointer disabled:opacity-50"
                >
                  {gdprScanning
                    ? "🛡️ Prehľadávam podstránky a analyzujem PDF / DOCX / DOC..."
                    : "🛡️ Spustiť GDPR AI Diagnostiku (Web + PDF + DOCX/DOC)"}
                </button>
              </div>

              {/* Manuálne doplnenie incidentu */}
              {gdprSummary && (
                <form
                  onSubmit={addManualGdprIncident}
                  className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-3"
                >
                  <div className="text-xs font-extrabold uppercase text-amber-400">
                    ➕ Doplniť nález z vizuálnej kontroly skenu
                  </div>
                  <input
                    type="text"
                    value={manualType}
                    onChange={(e) => setManualType(e.target.value)}
                    placeholder="Typ incidentu (napr. Nezačiernené RČ v zmluve)"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={manualDocName}
                    onChange={(e) => setManualDocName(e.target.value)}
                    placeholder="Názov dokumentu (napr. Nájomná zmluva č. 12/2025.pdf) *"
                    required
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={manualPageUrl}
                    onChange={(e) => setManualPageUrl(e.target.value)}
                    placeholder="Link na podstránku (napr. https://obec.sk/zmluvy)"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={manualDocUrl}
                    onChange={(e) => setManualDocUrl(e.target.value)}
                    placeholder="Priamy link na PDF súbor"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={manualSnippet}
                    onChange={(e) => setManualSnippet(e.target.value)}
                    placeholder="Detail nálezu (napr. Na str. 1 zmluvy je čitateľné RČ a podpis)"
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
                  />
                  <select
                    value={manualSeverity}
                    onChange={(e) => setManualSeverity(e.target.value as GdprSeverity)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
                  >
                    <option value="critical">Kritické porušenie GDPR</option>
                    <option value="high">Vysoké riziko</option>
                    <option value="medium">Stredné riziko / Upozornenie</option>
                  </select>
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs cursor-pointer"
                  >
                    + Pridať incident do PDF Reportu
                  </button>
                </form>
              )}
            </div>

            {/* Right: Printable GDPR PDF Report */}
            <div className="lg:col-span-8">
              {!gdprSummary ? (
                <div className="bg-slate-900/50 border border-slate-800 rounded-3xl p-12 text-center text-slate-400">
                  <div className="text-4xl mb-3">🛡️</div>
                  <div className="font-bold text-white text-base">
                    GDPR AI Automat je pripravený
                  </div>
                  <p className="text-xs mt-1 max-w-md mx-auto">
                    Zadaj URL adresu obce vľavo. Systém automaticky prehľadá podstránky a PDF
                    dokumenty, vypíše presné URL odkazy na každý GDPR incident a vygeneruje PDF
                    report pripravený na odoslanie e-mailom.
                  </p>
                </div>
              ) : (
                <div
                  className={`rounded-3xl p-6 sm:p-10 space-y-6 ${
                    gdprPrintMode
                      ? "bg-white text-slate-900"
                      : "bg-slate-900 border border-slate-800 text-slate-100"
                  }`}
                >
                  {/* Official Report Header */}
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-700/70 pb-5">
                    <div>
                      <span className="text-xs font-mono uppercase text-rose-400 print:text-rose-700 font-bold">
                        FESTIVO.SK • PROTOKOL Z GDPR AI DIAGNOSTIKY WEBOVÉHO SÍDLA
                      </span>
                      <h2 className="text-2xl font-extrabold mt-1">
                        {gdprSummary.municipalityName}
                      </h2>
                      <div className="text-xs opacity-75 mt-1">
                        Kontrolované webové sídlo:{" "}
                        <a
                          href={gdprSummary.websiteUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="underline font-semibold"
                        >
                          {gdprSummary.websiteUrl}
                        </a>{" "}
                        • Dátum kontroly:{" "}
                        {new Date(gdprSummary.scannedAt).toLocaleDateString("sk-SK")}
                      </div>
                      <div className="mt-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-400/30 text-[11px] text-amber-200 print:bg-slate-50 print:border-slate-300 print:text-slate-800 leading-relaxed">
                        <strong>⚖️ Posudzované obdobie podľa GDPR:</strong>{" "}
                        {gdprSummary.gdprScopeStatement ||
                          `Skenujeme primárne posudzované obdobie od ${
                            gdprSummary.gdprEffectiveCutoff || "25. 05. 2018"
                          }.`}{" "}
                        (Vynechaných{" "}
                        <strong>{gdprSummary.skippedPreGdprCount || 0}</strong> archívnych položiek
                        spred 25. 5. 2018
                        {(gdprSummary.preGdprCriticalDocsChecked || 0) > 0
                          ? `; preverených ${gdprSummary.preGdprCriticalDocsChecked} starších zmlúv/uznesení len na trvajúce kritické úniky`
                          : ""}
                        .)
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span
                        className={`px-3.5 py-1.5 rounded-xl font-extrabold text-xs ${
                          gdprSummary.riskLevel === "VYSOKÉ RIZIKO"
                            ? "bg-rose-500/20 text-rose-300 border border-rose-500/40 print:text-rose-800 print:border-rose-600"
                            : gdprSummary.riskLevel === "STREDNÉ RIZIKO"
                            ? "bg-amber-500/20 text-amber-300 border border-amber-500/40 print:text-amber-800"
                            : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 print:text-emerald-800"
                        }`}
                      >
                        {gdprSummary.riskLevel} ({gdprSummary.incidents.length} zistení)
                      </span>
                      <button
                        type="button"
                        onClick={handlePrintGdprReport}
                        className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs shadow cursor-pointer no-print"
                      >
                        🖨️ Vytlačiť / Uložiť PDF Report
                      </button>
                    </div>
                  </div>

                  {/* Summary Metrics */}
                  {gdprSummary.throttledByTargetServer && (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 print:text-amber-900 print:bg-amber-50">
                      ℹ️ Web obce má zapnutú ochranu proti rýchlemu sťahovaniu – skener automaticky
                      znížil rýchlosť a zachoval všetky zostávajúce podstránky vo fronte bez straty
                      dát.
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 print:bg-slate-50 print:border-slate-300">
                      <span className="opacity-70 block">Prehľadané podstránky / dok.</span>
                      <strong className="text-lg font-extrabold">
                        {gdprSummary.pagesScanned} / {gdprSummary.totalDocsFound || 0}
                      </strong>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 print:bg-slate-50 print:border-slate-300">
                      <span className="opacity-70 block">Analyzované PDF + Word</span>
                      <strong className="text-lg font-extrabold">
                        {gdprSummary.pdfsScanned + (gdprSummary.officeDocsScanned || 0)}{" "}
                        <span className="text-[11px] font-normal opacity-75">
                          ({gdprSummary.pdfsScanned} PDF / {gdprSummary.officeDocsScanned || 0}{" "}
                          DOC/DOCX)
                        </span>
                      </strong>
                      <div className="text-[10px] mt-0.5 text-teal-300 print:text-slate-700 font-semibold">
                        {(gdprSummary.remainingDocsCount || 0) === 0 &&
                        (gdprSummary.remainingPagesCount || 0) === 0
                          ? "✅ 100 % pokrytie relevantných dok. a podstránok"
                          : `⏳ Zostáva ${gdprSummary.remainingPagesCount || 0} podstr. / ${gdprSummary.remainingDocsCount || 0} dok.`}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 print:bg-slate-50 print:border-slate-300">
                      <span className="opacity-70 block">Kontakt na DPO (Čl. 37)</span>
                      <strong className="text-sm font-extrabold">
                        {gdprSummary.hasDpoContact ? "✅ Zverejnený" : "❌ Nenájdene"}
                      </strong>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 print:bg-slate-50 print:border-slate-300">
                      <span className="opacity-70 block">Zistené GDPR incidenty</span>
                      <strong className="text-lg font-extrabold text-rose-400 print:text-rose-700">
                        {gdprSummary.incidents.length}
                      </strong>
                    </div>
                  </div>

                  {((gdprSummary.remainingDocsCount || 0) > 0 ||
                    (gdprSummary.remainingPagesCount || 0) > 0) && (
                    <div className="p-4 rounded-2xl bg-indigo-500/15 border border-indigo-400/40 flex flex-wrap items-center justify-between gap-3 no-print">
                      <div className="text-xs text-indigo-100">
                        <strong>Pokrytie ešte nie je 100 %:</strong> na webe zostáva ešte{" "}
                        <strong>{gdprSummary.remainingPagesCount || 0} podstránok</strong> a{" "}
                        <strong>{gdprSummary.remainingDocsCount || 0} dokumentov</strong> na hĺbkovú
                        analýzu (HTML / PDF / DOCX / DOC / RTF). Kliknutím doskenujete ďalšiu dávku
                        do toho istého protokolu.
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={gdprContinuing || gdprAutoRunning}
                          onClick={handleContinueGdprBatch}
                          className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-extrabold text-xs cursor-pointer disabled:opacity-60"
                        >
                          {gdprContinuing && !gdprAutoRunning
                            ? "⏳ Doskenúvam dávku..."
                            : `➕ Doskenovať 1 dávku`}
                        </button>
                        <button
                          type="button"
                          onClick={handleAutoContinueAllGdprBatches}
                          className={`px-4 py-2 rounded-xl font-extrabold text-xs cursor-pointer ${
                            gdprAutoRunning
                              ? "bg-rose-600 hover:bg-rose-500 text-white"
                              : "bg-teal-500 hover:bg-teal-400 text-slate-950"
                          }`}
                        >
                          {gdprAutoRunning
                            ? "⏹ Zastaviť automatické doskenovanie"
                            : "🚀 Doskenovať všetko automaticky (100 %)"}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Incidents List */}
                  <div className="space-y-4">
                    <h3 className="text-sm font-extrabold uppercase tracking-wider text-teal-300 print:text-slate-900">
                      Detailný zoznam zistených GDPR incidentov na odstránenie:
                    </h3>

                    {gdprSummary.incidents.length === 0 ? (
                      <div className="p-6 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 print:text-emerald-900">
                        ✅ V automaticky prehľadaných HTML podstránkach a strojovo čitateľných PDF
                        dokumentoch neboli detegované žiadne zjavné rodné čísla ani čísla OP.
                      </div>
                    ) : (
                      gdprSummary.incidents.map((inc, idx) => (
                        <div
                          key={inc.id}
                          className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-2 text-xs print:bg-white print:border-slate-300"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-extrabold text-sm print:text-slate-900">
                              #{idx + 1} • {inc.incidentType}{" "}
                              <span className="text-[11px] font-normal opacity-75">
                                ({inc.documentDateLabel})
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2.5 py-0.5 rounded-full font-bold text-[11px] ${
                                  inc.severity === "critical"
                                    ? "bg-rose-500/20 text-rose-300 border border-rose-500/40 print:text-rose-800"
                                    : inc.severity === "high"
                                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40 print:text-amber-800"
                                    : "bg-sky-500/20 text-sky-300 border border-sky-500/40 print:text-blue-800"
                                }`}
                              >
                                {inc.severity === "critical"
                                  ? "KRITICKÝ INCIDENT"
                                  : inc.severity === "high"
                                  ? "VYSOKÉ RIZIKO"
                                  : "STREDNÉ RIZIKO"}
                              </span>
                              <button
                                type="button"
                                onClick={() => removeGdprIncident(inc.id)}
                                className="text-slate-500 hover:text-rose-400 font-bold no-print"
                                title="Odstrániť položku z reportu"
                              >
                                ✕
                              </button>
                            </div>
                          </div>

                          <div className="grid sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                            <div>
                              <span className="opacity-65 block">
                                📍 Na ktorej stránke sa našlo (Link):
                              </span>
                              <a
                                href={inc.pageUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-teal-300 print:text-blue-800 underline break-all font-medium"
                              >
                                {inc.pageUrl}
                              </a>
                            </div>
                            <div>
                              <span className="opacity-65 block">
                                📄 V ktorom dokumente ({inc.sourceType}):
                              </span>
                              <a
                                href={inc.documentUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-amber-300 print:text-slate-900 underline break-all font-bold"
                              >
                                {inc.documentName} ({inc.documentUrl})
                              </a>
                            </div>
                          </div>

                          <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 font-mono text-[11px] print:bg-slate-100 print:border-slate-300 print:text-slate-900">
                            <strong>Zistený nález:</strong> {inc.maskedSnippet}
                          </div>

                          <div className="text-[11px] opacity-80">
                            <strong>Právny základ:</strong> {inc.lawReference}
                          </div>
                          <div className="text-[11px] text-emerald-300 print:text-emerald-900 font-semibold">
                            🛠️ <strong>Ako odstrániť:</strong> {inc.remediation}
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="p-3.5 rounded-xl bg-teal-500/10 border border-teal-500/30 text-xs space-y-1 print:bg-slate-50 print:border-slate-300 print:text-slate-900">
                    <div className="font-bold text-teal-300 print:text-teal-900">
                      💡 Odporúčanie na prevenciu ďalších GDPR únikov pri zverejňovaní dokumentov:
                    </div>
                    <p className="text-slate-200 print:text-slate-800 leading-relaxed">
                      Pre rýchlu a nenávratnú anonymizáciu nových zmlúv, uznesení a zápisníc pred
                      zverejnením (bez rizika skopírovateľného textu pod čiernym obdĺžnikom a so
                      zakrytím podpisov na skenoch) môže obec využívať nástroj{" "}
                      <strong>FESTIVO GDPR Anonymizátor</strong> (
                      <a
                        href="https://festivo.sk/anonymizator"
                        target="_blank"
                        rel="noreferrer"
                        className="text-teal-300 print:text-blue-800 underline font-semibold"
                      >
                        https://festivo.sk/anonymizator
                      </a>
                      ) – <strong>60 € / technický rok</strong> za 100 dokumentov (+12 € za každých
                      ďalších 20 dokumentov, 100 % spracovanie v prehliadači v režime Zero-PII bez
                      ukladania súborov na server).
                    </p>
                  </div>

                  <div className="pt-4 border-t border-slate-700/50 text-[11px] opacity-75">
                    Vypracoval: Systém FESTIVO.SK – GDPR AI Diagnostika pre samosprávy. Tento
                    protokol slúži ako podklad pre prevádzkovateľa (obec) a Zodpovednú osobu (DPO) na
                    bezodkladnú anonymizáciu osobných údajov na webovom sídle podľa čl. 5 ods. 1
                    písm. c) Nariadenia GDPR.
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: AI DOCUMENT GENERATOR */}
        {activeTab === "generator" && (
          <div className="grid lg:grid-cols-12 gap-8">
            {/* LEFT PANEL: COMPREHENSIVE MUNICIPAL PARAMETERS & EXPORT CONTROLS */}
            <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5 h-fit no-print">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-4">
                <div>
                  <span className="text-xs font-mono uppercase text-amber-400">
                    AI Generátor Predpisov • Legislatíva SR 2026
                  </span>
                  <h2 className="text-lg font-extrabold text-white mt-0.5">
                    Personalizácia VZN &amp; Smerníc na mieru
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={syncGeneratorFromScanner}
                  className="px-3 py-1.5 rounded-xl bg-teal-500/20 hover:bg-teal-500/30 border border-teal-500/40 text-teal-300 text-[11px] font-bold cursor-pointer"
                  title="Prenesie názov obce a web zo záložky AI Diagnostika"
                >
                  ⚡ Preniesť z AI Diagnostiky
                </button>
              </div>

              {/* VÝBER DOKUMENTU */}
              <div className="space-y-1.5">
                <label className="block text-xs font-extrabold text-amber-300 uppercase tracking-wider">
                  1. Vyber generovanú Smernicu alebo VZN:
                </label>
                <select
                  value={genParams.docType}
                  onChange={(e) => updateGenParam("docType", e.target.value as MunicipalDocType)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-amber-400/50 text-xs font-bold text-white"
                >
                  {DOCUMENT_CATALOG.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <div className="text-[11px] text-teal-300 font-medium pt-0.5">
                  📜 Právny základ:{" "}
                  {DOCUMENT_CATALOG.find((d) => d.id === genParams.docType)?.shortLaw}
                </div>
              </div>

              {/* A. IDENTIFIKÁCIA SAMOSPRÁVY A ZODPOVEDNÝCH OSÔB */}
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
                <div className="text-xs font-extrabold text-teal-300 uppercase tracking-wider">
                  A. Identifikačné údaje obce / mesta a osôb
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Druh samosprávy
                    </label>
                    <select
                      value={genParams.municipalityKind}
                      onChange={(e) =>
                        updateGenParam("municipalityKind", e.target.value as MunicipalityKind)
                      }
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white"
                    >
                      <option value="obec">Obec (OZ / starosta)</option>
                      <option value="mesto">Mesto (MsZ / primátor)</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Oficiálny názov (1. pád)
                    </label>
                    <input
                      type="text"
                      value={genParams.municipalityName}
                      onChange={(e) => updateGenParam("municipalityName", e.target.value)}
                      placeholder="Obec Trstín / Mesto Modra"
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Názov v 2. páde (koho/čoho)
                    </label>
                    <input
                      type="text"
                      value={genParams.municipalityGenitive}
                      onChange={(e) => updateGenParam("municipalityGenitive", e.target.value)}
                      placeholder="Obce Trstín / Mesta Modra"
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Sídlo a adresa úradu (vrátane PSČ)
                    </label>
                    <input
                      type="text"
                      value={genParams.seatAddress}
                      onChange={(e) => updateGenParam("seatAddress", e.target.value)}
                      placeholder="Hlavná 1, 919 05 Trstín"
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">IČO</label>
                    <input
                      type="text"
                      value={genParams.ico}
                      onChange={(e) => updateGenParam("ico", e.target.value)}
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">DIČ</label>
                    <input
                      type="text"
                      value={genParams.dic}
                      onChange={(e) => updateGenParam("dic", e.target.value)}
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Webové sídlo obce
                    </label>
                    <input
                      type="text"
                      value={genParams.websiteUrl}
                      onChange={(e) => updateGenParam("websiteUrl", e.target.value)}
                      placeholder="www.obec.sk"
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Meno a tituly štatutára
                    </label>
                    <input
                      type="text"
                      value={genParams.mayorName}
                      onChange={(e) => updateGenParam("mayorName", e.target.value)}
                      placeholder="Ing. Peter Novák"
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Funkcia štatutára (pod podpis)
                    </label>
                    <select
                      value={genParams.mayorRole}
                      onChange={(e) => updateGenParam("mayorRole", e.target.value)}
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    >
                      <option value="starosta obce">starosta obce</option>
                      <option value="starostka obce">starostka obce</option>
                      <option value="primátor mesta">primátor mesta</option>
                      <option value="primátorka mesta">primátorka mesta</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Hlavný kontrolór (meno + funkcia)
                    </label>
                    <input
                      type="text"
                      value={genParams.controllerName}
                      onChange={(e) => updateGenParam("controllerName", e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Účtovník / rozpočtár (1. stupeň ZFK)
                    </label>
                    <input
                      type="text"
                      value={genParams.accountantName}
                      onChange={(e) => updateGenParam("accountantName", e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    E-mail podateľne úradu (pre pripomienky k VZN / faktúry)
                  </label>
                  <input
                    type="email"
                    value={genParams.officialEmail}
                    onChange={(e) => updateGenParam("officialEmail", e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                  />
                </div>
              </div>

              {/* B. EVIDENČNÉ A SCHVAĽOVACIE DOLOŽKY */}
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
                <div className="text-xs font-extrabold text-teal-300 uppercase tracking-wider">
                  B. Číslovanie, schválenie a dátumy účinnosti
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Číslo predpisu
                    </label>
                    <input
                      type="text"
                      value={genParams.docNumber}
                      onChange={(e) => updateGenParam("docNumber", e.target.value)}
                      placeholder="1/2026"
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Miesto vydania
                    </label>
                    <input
                      type="text"
                      value={genParams.issuePlace}
                      onChange={(e) => updateGenParam("issuePlace", e.target.value)}
                      placeholder="V Trstíne"
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Účinnosť od
                    </label>
                    <input
                      type="text"
                      value={genParams.effectiveDate}
                      onChange={(e) => updateGenParam("effectiveDate", e.target.value)}
                      placeholder="01. 01. 2027"
                      className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      {previewDoc.category === "vzn"
                        ? "Dátum schválenia na OZ/MsZ"
                        : "Dátum podpisu smernice"}
                    </label>
                    <input
                      type="text"
                      value={genParams.approvalDate}
                      onChange={(e) => updateGenParam("approvalDate", e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-400 mb-1">
                      Zrušované VZN / stará smernica
                    </label>
                    <input
                      type="text"
                      value={genParams.repealedRegulation}
                      onChange={(e) => updateGenParam("repealedRegulation", e.target.value)}
                      placeholder="napr. VZN č. 3/2021 zo dňa..."
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                </div>

                {previewDoc.category === "vzn" && (
                  <div className="grid grid-cols-3 gap-2.5 pt-1 border-t border-slate-800/80">
                    <div>
                      <label className="block text-[10px] font-bold text-amber-300 mb-1">
                        Vyvesenie návrhu (§ 6 ods. 3)
                      </label>
                      <input
                        type="text"
                        value={genParams.draftPostedDate}
                        onChange={(e) => updateGenParam("draftPostedDate", e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-slate-900 border border-amber-500/40 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-amber-300 mb-1">
                        Číslo uznesenia OZ
                      </label>
                      <input
                        type="text"
                        value={genParams.resolutionNumber}
                        onChange={(e) => updateGenParam("resolutionNumber", e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-slate-900 border border-amber-500/40 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-amber-300 mb-1">
                        Vyvesenie VZN (§ 6 ods. 8)
                      </label>
                      <input
                        type="text"
                        value={genParams.finalPostedDate}
                        onChange={(e) => updateGenParam("finalPostedDate", e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-slate-900 border border-amber-500/40 text-xs text-white"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* C. ŠPECIFICKÉ PARAMETRE PODĽA TYPU DOKUMENTU */}
              <div className="p-4 rounded-2xl bg-amber-500/5 border border-amber-400/30 space-y-3">
                <div className="text-xs font-extrabold text-amber-300 uppercase tracking-wider">
                  C. Nastavenie vecných limitov a sadzieb pre tento dokument
                </div>

                {genParams.docType === "smernica-vo" && (
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Hotovostný nákup (€ bez DPH)
                      </label>
                      <input
                        type="text"
                        value={genParams.voCashLimit}
                        onChange={(e) => updateGenParam("voCashLimit", e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Priama objednávka (€ bez DPH)
                      </label>
                      <input
                        type="text"
                        value={genParams.voDirectOrderLimit}
                        onChange={(e) => updateGenParam("voDirectOrderLimit", e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Zjednoduš. prieskum (€ bez DPH)
                      </label>
                      <input
                        type="text"
                        value={genParams.voSimpleSurveyLimit}
                        onChange={(e) => updateGenParam("voSimpleSurveyLimit", e.target.value)}
                        className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>
                  </div>
                )}

                {genParams.docType === "smernica-zfk" && (
                  <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={genParams.zfkSmallMunicipalityMode}
                      onChange={(e) =>
                        updateGenParam("zfkSmallMunicipalityMode", e.target.checked)
                      }
                      className="mt-0.5 w-4 h-4 accent-amber-400"
                    />
                    <span>
                      <strong>Režim malej obce (§ 7 ods. 2 zákona č. 357/2015 Z. z.):</strong> Obec
                      nemá dostatočný počet zamestnancov (ZFK vykonáva starosta + iná osoba /
                      poslanec určený uznesením OZ).
                    </span>
                  </label>
                )}

                {genParams.docType === "smernica-obeh" && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Hranica evidencie drobného majetku (€)
                        </label>
                        <input
                          type="text"
                          value={genParams.dhmMinThreshold}
                          onChange={(e) => updateGenParam("dhmMinThreshold", e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Lehota kontroly faktúry (prac. dni)
                        </label>
                        <input
                          type="text"
                          value={genParams.invoiceApprovalDays}
                          onChange={(e) => updateGenParam("invoiceApprovalDays", e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Hlavný bankový účet obce (IBAN)
                      </label>
                      <input
                        type="text"
                        value={genParams.bankIban}
                        onChange={(e) => updateGenParam("bankIban", e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>
                  </div>
                )}

                {genParams.docType === "smernica-whistleblowing" && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Vyhradený 24/7 e-mail pre oznamovanie protispoločenskej činnosti (hlavný kontrolór)
                    </label>
                    <input
                      type="email"
                      value={genParams.whistleblowingEmail}
                      onChange={(e) => updateGenParam("whistleblowingEmail", e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                )}

                {genParams.docType === "vzn-byty" && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Adresa a súpisné čísla nájomných bytových domov (ŠFRB)
                      </label>
                      <input
                        type="text"
                        value={genParams.apartmentsAddress}
                        onChange={(e) => updateGenParam("apartmentsAddress", e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Zábezpeka (max. 6 mes.)
                        </label>
                        <input
                          type="text"
                          value={genParams.depositMonths}
                          onChange={(e) => updateGenParam("depositMonths", e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Osobitný účet zábezpeky (§ 12 ods. 8 IBAN)
                        </label>
                        <input
                          type="text"
                          value={genParams.depositBankIban}
                          onChange={(e) => updateGenParam("depositBankIban", e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {genParams.docType === "vzn-odpady" && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Zmluvná zberová spoločnosť
                        </label>
                        <input
                          type="text"
                          value={genParams.wasteCollectionCompany}
                          onChange={(e) => updateGenParam("wasteCollectionCompany", e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Interval vývozu zmesového KO
                        </label>
                        <input
                          type="text"
                          value={genParams.mixedWasteInterval}
                          onChange={(e) => updateGenParam("mixedWasteInterval", e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Zberný dvor (adresa a prevádzkové hodiny)
                      </label>
                      <input
                        type="text"
                        value={genParams.collectionYardAddress}
                        onChange={(e) => updateGenParam("collectionYardAddress", e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Spôsob triedeného zberu textilu (povinnosť od 1. 1. 2025)
                      </label>
                      <input
                        type="text"
                        value={genParams.textileCollectionMethod}
                        onChange={(e) => updateGenParam("textileCollectionMethod", e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>
                  </div>
                )}

                {genParams.docType === "vzn-dane-poplatky" && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Sadzba KO (€ / osoba / deň)
                        </label>
                        <input
                          type="text"
                          value={genParams.koRatePerPersonDay}
                          onChange={(e) => updateGenParam("koRatePerPersonDay", e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Sadzba DSO (€ / kg, 0,015–0,078)
                        </label>
                        <input
                          type="text"
                          value={genParams.dsoRatePerKg}
                          onChange={(e) => updateGenParam("dsoRatePerKg", e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Daň zo stavieb na bývanie (€ / m2)
                        </label>
                        <input
                          type="text"
                          value={genParams.buildingLandTaxRate}
                          onChange={(e) => updateGenParam("buildingLandTaxRate", e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Daň za psa (€ / pes / rok)
                        </label>
                        <input
                          type="text"
                          value={genParams.dogTaxRate}
                          onChange={(e) => updateGenParam("dogTaxRate", e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Bankový účet správcu dane pre úhrady (IBAN)
                      </label>
                      <input
                        type="text"
                        value={genParams.bankIban}
                        onChange={(e) => updateGenParam("bankIban", e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>
                  </div>
                )}

                {genParams.docType === "vzn-pohrebisko" && (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-300 mb-1">
                        Prevádzkovateľ pohrebiska
                      </label>
                      <input
                        type="text"
                        value={genParams.cemeteryOperator}
                        onChange={(e) => updateGenParam("cemeteryOperator", e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Tlecia doba (min. 10 r.)
                        </label>
                        <input
                          type="text"
                          value={genParams.cemeteryDecompositionYears}
                          onChange={(e) =>
                            updateGenParam("cemeteryDecompositionYears", e.target.value)
                          }
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Jednohrob / 10 r. (€)
                        </label>
                        <input
                          type="text"
                          value={genParams.graveFeeSingle10Y}
                          onChange={(e) => updateGenParam("graveFeeSingle10Y", e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Dvojhrob / 10 r. (€)
                        </label>
                        <input
                          type="text"
                          value={genParams.graveFeeDouble10Y}
                          onChange={(e) => updateGenParam("graveFeeDouble10Y", e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {(genParams.docType === "plan-phsr" ||
                  genParams.docType === "plan-komunitny-socialny" ||
                  genParams.docType === "plan-povodnovy") && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Programové obdobie
                        </label>
                        <input
                          type="text"
                          value={genParams.phsrPeriod}
                          onChange={(e) => updateGenParam("phsrPeriod", e.target.value)}
                          placeholder="2026 – 2032"
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Počet obyvateľov
                        </label>
                        <input
                          type="text"
                          value={genParams.phsrPopulation}
                          onChange={(e) => updateGenParam("phsrPopulation", e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-300 mb-1">
                          Výmera katastra (km²)
                        </label>
                        <input
                          type="text"
                          value={genParams.phsrAreaKm2}
                          onChange={(e) => updateGenParam("phsrAreaKm2", e.target.value)}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                        />
                      </div>
                    </div>

                    {genParams.docType === "plan-phsr" && (
                      <>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-300 mb-1">
                            Okres a samosprávny kraj
                          </label>
                          <input
                            type="text"
                            value={genParams.phsrDistrictAndRegion}
                            onChange={(e) =>
                              updateGenParam("phsrDistrictAndRegion", e.target.value)
                            }
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-300 mb-1">
                            Strategická vízia obce / mesta
                          </label>
                          <textarea
                            rows={2}
                            value={genParams.phsrVision}
                            onChange={(e) => updateGenParam("phsrVision", e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-300 mb-1">
                            Kľúčové projektové zámery obce pre eurofondy a dotácie
                          </label>
                          <textarea
                            rows={2}
                            value={genParams.phsrKeyProjects}
                            onChange={(e) => updateGenParam("phsrKeyProjects", e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                          />
                        </div>
                      </>
                    )}
                  </div>
                )}

                {genParams.docType === "vzn-socialne-sluzby" && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Sadzba úhrady za domácu opatrovateľskú službu (€ / hodina)
                    </label>
                    <input
                      type="text"
                      value={genParams.socialCareHourlyRate}
                      onChange={(e) => updateGenParam("socialCareHourlyRate", e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                )}

                {genParams.docType === "predpis-zasady-majetok" && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Limit starostu/primátora pri nakladaní s hnuteľným majetkom (€)
                    </label>
                    <input
                      type="text"
                      value={genParams.propertyMayorLimit}
                      onChange={(e) => updateGenParam("propertyMayorLimit", e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                )}

                {genParams.docType === "smernica-gdpr" && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      Kontakt na Zodpovednú osobu (DPO – čl. 37 GDPR)
                    </label>
                    <input
                      type="text"
                      value={genParams.dpoContact}
                      onChange={(e) => updateGenParam("dpoContact", e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
                    />
                  </div>
                )}
              </div>

              {/* EXPORT TLAČIDLÁ: NATÍVNE PDF, WORD .DOCX, WORD .DOC & TLAČ */}
              {generatorError && (
                <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs">
                  ⚠️ {generatorError}
                </div>
              )}

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  disabled={downloadingFormat !== null}
                  onClick={() => handleDownloadDocument("pdf")}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-slate-950 font-extrabold text-sm shadow-lg cursor-pointer disabled:opacity-50"
                >
                  {downloadingFormat === "pdf"
                    ? "⏳ Generujem viacstranové A4 PDF..."
                    : "📥 Stiahnuť hotové PDF (.pdf – A4 s prílohami a číslovaním strán)"}
                </button>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={downloadingFormat !== null}
                    onClick={() => handleDownloadDocument("docx")}
                    className="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs shadow cursor-pointer disabled:opacity-50"
                  >
                    {downloadingFormat === "docx"
                      ? "⏳ Generujem .docx..."
                      : "📝 Stiahnuť Word (.docx)"}
                  </button>
                  <button
                    type="button"
                    disabled={downloadingFormat !== null}
                    onClick={() => handleDownloadDocument("doc")}
                    className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {downloadingFormat === "doc"
                      ? "⏳ Generujem .doc..."
                      : "📄 Stiahnuť Word 97–2003 (.doc)"}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={toggleLiveEditMode}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border cursor-pointer transition ${
                      liveEditMode
                        ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                        : "bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500"
                    }`}
                  >
                    {liveEditMode
                      ? "✅ Živá úprava textu zapnutá"
                      : "✏️ Upraviť text priamo v náhľade"}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="py-2 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 font-bold text-xs cursor-pointer"
                  >
                    🖨️ Vytlačiť z prehliadača
                  </button>
                </div>
              </div>
            </div>

            {/* RIGHT PANEL: FULL LIVE LEGAL DOCUMENT PREVIEW + INLINE EDITOR */}
            <div className="lg:col-span-7 bg-white text-slate-900 rounded-3xl p-8 sm:p-11 shadow-2xl border border-slate-200 space-y-6">
              {/* HLAVIČKA DOKUMENTU */}
              <div className="border-b-2 border-slate-900 pb-4 space-y-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="text-lg font-extrabold uppercase tracking-wide text-slate-900">
                    {previewDoc.headerOrgTitle}
                  </div>
                  <span className="px-2.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold no-print">
                    {previewDoc.sections.length} článkov/§ + {previewDoc.appendices.length} prílohy
                  </span>
                </div>
                <div className="text-xs text-slate-600">{previewDoc.headerSubTitle}</div>
                <div className="text-[11px] text-slate-500 italic">
                  {previewDoc.lawComplianceBadge}
                </div>
              </div>

              {/* NÁZOV PREDPISU */}
              <div className="text-center space-y-1.5 py-2">
                <div className="text-xs font-extrabold uppercase tracking-widest text-slate-500">
                  {previewDoc.regulationKindLabel}
                </div>
                {liveEditMode && customEditedDoc ? (
                  <textarea
                    value={customEditedDoc.mainTitle}
                    onChange={(e) =>
                      setCustomEditedDoc({ ...customEditedDoc, mainTitle: e.target.value })
                    }
                    rows={2}
                    className="w-full text-center text-base font-extrabold uppercase text-slate-900 border border-amber-400 rounded-lg p-2 bg-amber-50/40"
                  />
                ) : (
                  <h1 className="text-base sm:text-lg font-extrabold uppercase text-slate-900 leading-snug">
                    {previewDoc.mainTitle}
                  </h1>
                )}
              </div>

              {/* PREAMBULA / SPLNOMOCŇOVACIE USTANOVENIE */}
              {liveEditMode && customEditedDoc ? (
                <textarea
                  value={customEditedDoc.preamble}
                  onChange={(e) =>
                    setCustomEditedDoc({ ...customEditedDoc, preamble: e.target.value })
                  }
                  rows={4}
                  className="w-full text-xs italic text-slate-800 border border-amber-400 rounded-xl p-3 bg-amber-50/40"
                />
              ) : (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs italic text-slate-800 leading-relaxed text-justify">
                  {previewDoc.preamble}
                </div>
              )}

              {/* ČLÁNKY / PARAGRAFY */}
              <div className="space-y-5 text-xs sm:text-[13px] leading-relaxed">
                {previewDoc.sections.map((sec, sIdx) => (
                  <div key={sIdx} className="space-y-2">
                    {liveEditMode && customEditedDoc ? (
                      <input
                        type="text"
                        value={sec.heading}
                        onChange={(e) => {
                          const nextSecs = [...customEditedDoc.sections];
                          nextSecs[sIdx] = { ...nextSecs[sIdx], heading: e.target.value };
                          setCustomEditedDoc({ ...customEditedDoc, sections: nextSecs });
                        }}
                        className="w-full font-extrabold text-sm text-blue-950 border border-amber-400 rounded-lg px-2.5 py-1 bg-amber-50/40"
                      />
                    ) : (
                      <h3 className="font-extrabold text-sm text-blue-950 pt-1">{sec.heading}</h3>
                    )}

                    {sec.paragraphs.map((para, pIdx) =>
                      liveEditMode && customEditedDoc ? (
                        <textarea
                          key={pIdx}
                          value={para}
                          onChange={(e) => {
                            const nextSecs = [...customEditedDoc.sections];
                            const nextParas = [...nextSecs[sIdx].paragraphs];
                            nextParas[pIdx] = e.target.value;
                            nextSecs[sIdx] = { ...nextSecs[sIdx], paragraphs: nextParas };
                            setCustomEditedDoc({ ...customEditedDoc, sections: nextSecs });
                          }}
                          rows={3}
                          className="w-full text-xs text-slate-900 border border-amber-300 rounded-lg p-2 bg-amber-50/30"
                        />
                      ) : (
                        <p key={pIdx} className="text-justify whitespace-pre-line text-slate-800">
                          {para}
                        </p>
                      )
                    )}

                    {sec.bullets && sec.bullets.length > 0 && (
                      <ul className="list-disc pl-6 space-y-1 text-slate-800">
                        {sec.bullets.map((b, bIdx) => (
                          <li key={bIdx} className="text-justify">
                            {b}
                          </li>
                        ))}
                      </ul>
                    )}

                    {sec.table && (
                      <div className="overflow-x-auto my-2">
                        <table className="w-full border-collapse text-[11px]">
                          <thead>
                            <tr className="bg-slate-100 text-blue-950">
                              {sec.table.headers.map((h, hIdx) => (
                                <th
                                  key={hIdx}
                                  className="border border-slate-300 px-2.5 py-2 text-left font-extrabold"
                                >
                                  {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {sec.table.rows.map((r, rIdx) => (
                              <tr key={rIdx} className="bg-white">
                                {r.map((c, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="border border-slate-300 px-2.5 py-2 align-top whitespace-pre-line text-slate-800"
                                  >
                                    {c}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* DOLOŽKA PLATNOSTI A PODPIS */}
              <div className="border-t border-slate-300 pt-4 space-y-1 text-xs text-slate-600">
                {previewDoc.closingClauseLines.map((cl, idx) => (
                  <div key={idx}>{cl}</div>
                ))}
              </div>

              <div className="pt-6 pb-2 flex flex-wrap items-end justify-between gap-6 text-xs">
                <div className="text-slate-700">{previewDoc.signatureBlock.placeAndDate}</div>
                <div className="text-right">
                  <div className="text-slate-400">
                    ....................................................................
                  </div>
                  <div className="font-extrabold text-slate-900 mt-1">
                    {previewDoc.signatureBlock.signerName}
                  </div>
                  <div className="text-slate-600">{previewDoc.signatureBlock.signerRole}</div>
                </div>
              </div>

              {/* PRÍLOHY (DÔVODOVÁ SPRÁVA, UZNESENIE OZ, KRYCÍ LIST ZFK) */}
              {previewDoc.appendices.map((app, aIdx) => (
                <div
                  key={aIdx}
                  className="page-break-before border-t-2 border-dashed border-slate-300 pt-8 mt-8 space-y-4"
                >
                  <div className="text-center border-b border-slate-200 pb-3">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      {app.label}
                    </div>
                    <h2 className="text-sm sm:text-base font-extrabold text-blue-950 mt-0.5">
                      {app.title}
                    </h2>
                  </div>

                  <div className="space-y-4 text-xs leading-relaxed">
                    {app.sections.map((sec, sIdx) => (
                      <div key={sIdx} className="space-y-2">
                        <h3 className="font-extrabold text-blue-950">{sec.heading}</h3>
                        {sec.paragraphs.map((p, pIdx) => (
                          <p key={pIdx} className="text-justify whitespace-pre-line text-slate-800">
                            {p}
                          </p>
                        ))}
                        {sec.table && (
                          <div className="overflow-x-auto my-2">
                            <table className="w-full border-collapse text-[11px]">
                              <thead>
                                <tr className="bg-slate-100 text-blue-950">
                                  {sec.table.headers.map((h, hIdx) => (
                                    <th
                                      key={hIdx}
                                      className="border border-slate-300 px-2.5 py-2 text-left font-extrabold"
                                    >
                                      {h}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {sec.table.rows.map((r, rIdx) => (
                                  <tr key={rIdx}>
                                    {r.map((c, cIdx) => (
                                      <td
                                        key={cIdx}
                                        className="border border-slate-300 px-2.5 py-2 align-top whitespace-pre-line text-slate-800"
                                      >
                                        {c}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: LEADS */}
        {activeTab === "leads" && (
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4">
            <div>
              <span className="text-xs font-mono text-teal-400 uppercase">
                CRM &amp; Prehľad dopytov (Zdroj: {leadsSource || "Supabase / Lokálne úložisko"})
              </span>
              <h2 className="text-xl font-extrabold text-white mt-0.5">
                Prijaté dopyty na AI Diagnostiku, GDPR a Služby
              </h2>
            </div>

            {leads.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-sm">
                Zatiaľ neboli odoslané žiadne dopyty cez formulár na úvodnej stránke.
              </div>
            ) : (
              <div className="space-y-3">
                {leads.map((l) => (
                  <div
                    key={l.id}
                    className="p-4 rounded-2xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs"
                  >
                    <div>
                      <div className="font-extrabold text-white text-sm">
                        {l.organization_name || l.organizationName} ({l.domain_or_ico || "bez IČO"})
                      </div>
                      <div className="text-slate-400 mt-0.5">
                        Kontakt: {l.contact_name} • {l.contact_email || l.contactEmail}
                      </div>
                      {l.notes && <pre className="mt-2 text-slate-300 font-sans">{l.notes}</pre>}
                    </div>
                    <div className="text-right">
                      <span className="px-3 py-1 rounded-full bg-teal-500/20 text-teal-300 font-bold">
                        {l.estimated_price_eur ? `${l.estimated_price_eur} €` : "AI Diagnostika"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: COLD EMAIL & CAMPAIGNS FOR MUNICIPALITIES */}
        {activeTab === "outreach" && <StudioOutreachPanel />}

        {/* TAB 6: SMART AI INBOX (ZOHO IMAP + AI AUTO-REPLIES) */}
        {activeTab === "inbox" && <StudioInboxPanel />}

        {/* TAB 7: GDPR ANONYMIZÁTOR – ÚČTY OBCÍ A KREDITY */}
        {activeTab === "anonymizer" && <StudioAnonymizerPanel />}

        {/* TAB 8: AUDIT WEBOVEJ PRÍSTUPNOSTI (MIRRI č. 78/2020 Z. z. & WCAG 2.1 AA) */}
        {activeTab === "accessibility" && (
          <StudioAccessibilityPanel
            onOpenInGenerator={(muniName, url) => {
              setGenParams((prev) => ({
                ...prev,
                municipalityName: muniName || prev.municipalityName,
                websiteUrl: url || prev.websiteUrl,
                docType: "vyhlasenie-pristupnost",
              }));
              setActiveTab("generator");
            }}
          />
        )}
      </main>

      <StudioSecurityModal
        open={showSecurityModal}
        onClose={() => setShowSecurityModal(false)}
      />
    </div>
  );
}
