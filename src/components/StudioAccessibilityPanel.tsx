"use client";

import React, { useState } from "react";
import type { AccessibilityAuditSummary } from "@/lib/accessibilityScanner";

interface Props {
  onOpenInGenerator: (municipalityName: string, websiteUrl: string) => void;
}

export default function StudioAccessibilityPanel({ onOpenInGenerator }: Props) {
  const [municipalityName, setMunicipalityName] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audit, setAudit] = useState<AccessibilityAuditSummary | null>(null);
  const [copiedKey, setCopiedKey] = useState<"webmaster" | "html" | null>(null);

  const handleRunAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAudit(null);
    setRunning(true);
    try {
      const res = await fetch("/api/accessibility-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          municipalityName: municipalityName.trim() || "Obec",
          websiteUrl: websiteUrl.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data?.error || "Audit prístupnosti sa nepodarilo dokončiť.");
        return;
      }
      setAudit(data.audit as AccessibilityAuditSummary);
    } catch {
      setError("Chyba spojenia počas auditu webovej prístupnosti.");
    } finally {
      setRunning(false);
    }
  };

  const copyText = async (text: string, key: "webmaster" | "html") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6 text-slate-900">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 no-print">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900">
            Audit webovej prístupnosti a PDF dokumentov (MIRRI č. 78/2020 Z. z. &amp; WCAG 2.1 AA)
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Automaticky skontroluje povinné <strong>Vyhlásenie o prístupnosti</strong> (vrátane neplatných odkazov na starý ÚPVII namiesto MIRRI SR), technické chyby HTML kódu podľa WCAG 2.1 AA a otestuje vzorku PDF príloh (čitateľné textové PDF vs. slepé obrázkové skeny).
          </p>
        </div>

        <form onSubmit={handleRunAudit} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="block text-xs font-bold text-slate-700 mb-1">Názov obce / mesta</label>
            <input
              type="text"
              required
              value={municipalityName}
              onChange={(e) => setMunicipalityName(e.target.value)}
              placeholder="napr. Obec Trstín"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
          <div className="md:col-span-5">
            <label className="block text-xs font-bold text-slate-700 mb-1">URL adresa webu obce</label>
            <input
              type="text"
              required
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://www.obec.sk"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={running}
              className="w-full py-2.5 px-4 rounded-xl bg-blue-900 hover:bg-blue-800 disabled:opacity-60 text-white font-bold text-sm transition cursor-pointer"
            >
              {running ? "Prehľadávam web a PDF..." : "Spustiť audit prístupnosti"}
            </button>
          </div>
        </form>

        {error && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">
            {error}
          </div>
        )}
      </div>

      {audit && (
        <div className="space-y-5">
          {/* Súhrnný panel pre tlač aj náhľad */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="text-xs font-bold uppercase text-teal-700">
                  Audit prístupnosti • Vyhláška MIRRI SR č. 78/2020 Z. z.
                </div>
                <h3 className="text-2xl font-extrabold text-slate-900 mt-1">
                  {audit.municipalityName}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {audit.websiteUrl} • Prehľadaných {audit.pagesAnalyzed} podstránok a {audit.pdfsSampled} PDF dokumentov • {new Date(audit.scannedAt).toLocaleString("sk-SK")}
                </p>
              </div>
              <div className="text-right">
                <div
                  className={`text-4xl font-extrabold ${
                    audit.score < 50
                      ? "text-red-600"
                      : audit.score < 80
                      ? "text-amber-600"
                      : "text-emerald-600"
                  }`}
                >
                  {audit.score} %
                </div>
                <div className="text-xs font-bold uppercase text-slate-600">
                  {audit.complianceLevel}
                </div>
              </div>
            </div>

            {/* 3 kľúčové karty */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div
                className={`rounded-xl border p-4 ${
                  audit.statementCheck.statusLabel === "Platné"
                    ? "bg-emerald-50 border-emerald-200"
                    : audit.statementCheck.statusLabel === "Chýba"
                    ? "bg-red-50 border-red-200"
                    : "bg-amber-50 border-amber-200"
                }`}
              >
                <div className="text-xs font-bold uppercase text-slate-600">
                  Vyhlásenie o prístupnosti
                </div>
                <div className="text-xl font-extrabold text-slate-900 mt-1">
                  {audit.statementCheck.statusLabel}
                </div>
                <div className="text-xs text-slate-700 mt-1 space-y-0.5">
                  <div>MIRRI SR kontakt: {audit.statementCheck.hasMirriEnforcement ? "✓ Áno" : "✕ Chýba"}</div>
                  <div>Starý odkaz ÚPVII: {audit.statementCheck.hasObsoleteUpviiReference ? "⚠ Áno (opraviť!)" : "✓ Nie"}</div>
                  <div>Spätná väzba: {audit.statementCheck.hasFeedbackContact ? "✓ Áno" : "✕ Chýba"}</div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-bold uppercase text-slate-600">
                  Test PDF dokumentov
                </div>
                <div className="text-xl font-extrabold text-slate-900 mt-1">
                  {audit.pdfsSampled === 0
                    ? "Žiadne PDF vo vzorke"
                    : `${audit.inaccessiblePdfsCount} z ${audit.pdfsSampled} neprístupných`}
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Prístupných textových PDF: <strong>{audit.accessiblePdfsCount}</strong> • Slepých obrázkových skenov bez textovej vrstvy: <strong>{audit.inaccessiblePdfsCount}</strong>
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-bold uppercase text-slate-600">
                  Zistené nedostatky spolu
                </div>
                <div className="text-xl font-extrabold text-slate-900 mt-1">
                  {audit.findings.length}
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Kritické: <strong>{audit.findings.filter((f) => f.severity === "critical").length}</strong> • Vysoké: <strong>{audit.findings.filter((f) => f.severity === "high").length}</strong> • Stredné: <strong>{audit.findings.filter((f) => f.severity === "medium").length}</strong>
                </p>
              </div>
            </div>

            {/* Akčná lišta (predaj a odovzdanie výstupu obci) */}
            <div className="flex flex-wrap gap-2.5 pt-2 no-print">
              <button
                onClick={() => window.print()}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs cursor-pointer"
              >
                🖨 Vytlačiť / Uložiť PDF Audit Report
              </button>
              <button
                onClick={() => void copyText(audit.webmasterChecklistText, "webmaster")}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs cursor-pointer"
              >
                {copiedKey === "webmaster"
                  ? "✓ Zadanie skopírované!"
                  : "📋 Kopírovať zadanie pre správcu webu"}
              </button>
              <button
                onClick={() => void copyText(audit.readyHtmlStatement, "html")}
                className="px-4 py-2 rounded-xl bg-blue-900 hover:bg-blue-800 text-white font-bold text-xs cursor-pointer"
              >
                {copiedKey === "html"
                  ? "✓ HTML skopírovaný!"
                  : "🧩 Kopírovať HTML Vyhlásenia na web"}
              </button>
              <button
                onClick={() => onOpenInGenerator(audit.municipalityName, audit.websiteUrl)}
                className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs cursor-pointer"
              >
                📄 Otvoriť v AI Generátore (Vyhlásenie + Metodika • balík 79 €)
              </button>
            </div>

            {/* Zoznam zistených nedostatkov */}
            <div className="space-y-3">
              <h4 className="font-extrabold text-slate-900 text-base">
                Detailný prehľad nálezov a úloh na nápravu
              </h4>
              {audit.findings.length === 0 ? (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                  Automatizovaná kontrola nezistila žiadne kritické ani stredné bariéry prístupnosti. Odporúčame manuálne overiť farebný kontrast a ovládanie webu klávesnicou (kláves Tab).
                </div>
              ) : (
                audit.findings.map((f) => (
                  <div
                    key={f.id}
                    className={`rounded-xl border p-4 space-y-1.5 ${
                      f.severity === "critical"
                        ? "bg-red-50/60 border-red-200"
                        : f.severity === "high"
                        ? "bg-amber-50/60 border-amber-200"
                        : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900">{f.title}</span>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-700">
                        {f.wcagCriterion}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700">{f.description}</p>
                    <p className="text-xs text-slate-600">
                      <strong>Právny základ:</strong> {f.lawReference}
                    </p>
                    <p className="text-xs text-teal-900 bg-teal-50/80 border border-teal-200 rounded-lg px-2.5 py-1.5">
                      <strong>Úloha pre webmastra:</strong> {f.taskForWebmaster}
                    </p>
                    {f.affectedUrls.length > 0 && (
                      <div className="text-[11px] text-slate-500 space-y-0.5 pt-1">
                        {f.affectedUrls.map((u) => (
                          <div key={u} className="truncate font-mono">
                            • {u}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Ukážka testovaných PDF */}
            {audit.pdfSamples.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <h4 className="font-bold text-slate-900 text-sm">
                  Otestovaná vzorka PDF dokumentov ({audit.pdfSamples.length})
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                  {audit.pdfSamples.map((s) => (
                    <div
                      key={s.url}
                      className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                        s.isAccessibleText
                          ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                          : "bg-red-50 border-red-200 text-red-900"
                      }`}
                    >
                      <span className="truncate font-medium">{s.label}</span>
                      <span className="shrink-0 font-bold">
                        {s.isAccessibleText ? "✓ Textové PDF" : "✕ Slepý sken"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
