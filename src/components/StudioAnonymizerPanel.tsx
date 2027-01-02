"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  DEFAULT_ANONYMIZER_PLAN,
  formatDateSkShort,
  formatEur,
} from "@/lib/anonymizerConfig";
import type { AccountWithUsage } from "@/lib/anonymizerStore";

interface AdminResponse {
  ok: boolean;
  backend: "postgres" | "storage";
  backendReason?: string;
  summary: {
    totalAccountsCount: number;
    activeAccountsCount: number;
    expiringSoonCount: number;
    totalDocsInCycles: number;
    totalExtraPacksSold: number;
    totalAnnualRevenueEur: number;
    totalExtraPacksRevenueEur: number;
    totalRevenueEur: number;
  };
  items: AccountWithUsage[];
}

export default function StudioAnonymizerPanel() {
  const [data, setData] = useState<AdminResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkingExpiry, setCheckingExpiry] = useState(false);

  const [issuedCreds, setIssuedCreds] = useState<{
    municipalityName: string;
    email: string;
    accessCode: string;
    welcomeEmailSent?: boolean;
  } | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newIco, setNewIco] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newAnnualLimit, setNewAnnualLimit] = useState(DEFAULT_ANONYMIZER_PLAN.annualLimit);
  const [newAnnualPrice, setNewAnnualPrice] = useState(DEFAULT_ANONYMIZER_PLAN.annualPriceEur);
  const [newPackDocs, setNewPackDocs] = useState(DEFAULT_ANONYMIZER_PLAN.extraPackDocs);
  const [newPackPrice, setNewPackPrice] = useState(DEFAULT_ANONYMIZER_PLAN.extraPackPriceEur);
  const [newAllowOverage, setNewAllowOverage] = useState(DEFAULT_ANONYMIZER_PLAN.allowOverage);
  const [newSendEmail, setNewSendEmail] = useState(true);
  const [creating, setCreating] = useState(false);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    annualLimit: number;
    annualPriceEur: number;
    extraPackDocs: number;
    extraPackPriceEur: number;
    purchasedExtraCredits: number;
    allowOverage: boolean;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/anonymizer/admin", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || "Nepodarilo sa načítať účty obcí.");
        return;
      }
      setData(json as AdminResponse);
    } catch {
      setError("Chyba spojenia pri načítavaní účtov Anonymizátora.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setNotice(null);
    setIssuedCreds(null);
    try {
      const res = await fetch("/api/anonymizer/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          municipalityName: newName,
          ico: newIco,
          contactEmail: newEmail,
          annualLimit: newAnnualLimit,
          annualPriceEur: newAnnualPrice,
          extraPackDocs: newPackDocs,
          extraPackPriceEur: newPackPrice,
          allowOverage: newAllowOverage,
          sendWelcomeEmail: newSendEmail,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || "Účet sa nepodarilo vytvoriť.");
        return;
      }
      setIssuedCreds({
        municipalityName: json.account.municipality_name,
        email: json.account.contact_email,
        accessCode: json.plainAccessCode,
        welcomeEmailSent: json.welcomeEmailSent,
      });
      setNewName("");
      setNewIco("");
      setNewEmail("");
      setShowAddForm(false);
      await loadData();
    } catch {
      setError("Chyba pri vytváraní účtu obce.");
    } finally {
      setCreating(false);
    }
  };

  const handlePatch = async (
    id: string,
    patch: Record<string, unknown>,
    successMsg: string
  ) => {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/anonymizer/admin", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...patch }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || "Úprava sa nepodarila.");
        return;
      }
      if (json.newPlainAccessCode) {
        setIssuedCreds({
          municipalityName: json.account.municipality_name,
          email: json.account.contact_email,
          accessCode: json.newPlainAccessCode,
        });
      }
      setNotice(successMsg);
      setEditDraft(null);
      await loadData();
    } catch {
      setError("Chyba spojenia pri úprave účtu.");
    }
  };

  const handleCheckExpiringNow = async () => {
    setCheckingExpiry(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/anonymizer/admin", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check_expiring" }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || "Kontrola končiacich predplatných zlyhala.");
        return;
      }
      if (json.notifiedCount > 0) {
        setNotice(
          `Odoslané e-mailové upozornenie na info@festivo.sk pre ${json.notifiedCount} končiacich účtov: ${(json.municipalities || []).join(", ")}.`
        );
      } else {
        setNotice(
          "Žiadnej obci nekončí predplatné do 31 dní bez už odoslanej pripomienky."
        );
      }
      await loadData();
    } catch {
      setError("Chyba pri kontrole expirácií.");
    } finally {
      setCheckingExpiry(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Naozaj chcete zmazať účet obce "${name}" vrátane anonymnej histórie?`)) return;
    setError(null);
    try {
      const res = await fetch(`/api/anonymizer/admin?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json?.error || "Mazanie sa nepodarilo.");
        return;
      }
      setNotice(`Účet "${name}" bol odstránený.`);
      await loadData();
    } catch {
      setError("Chyba pri mazaní účtu.");
    }
  };

  const expiringItems =
    data?.items.filter((i) => i.account.is_active && (i.quota.isExpiringSoon || i.quota.isExpired)) ||
    [];

  return (
    <div className="space-y-6 text-slate-900">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-xl font-extrabold text-slate-900">
              GDPR Anonymizátor – Ročné účty obcí (Zero-PII)
            </h2>
            {data && (
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                  data.backend === "postgres"
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-amber-50 text-amber-800 border-amber-200"
                }`}
              >
                {data.backend === "postgres" ? "Supabase Postgres" : "Fallback JSON Storage"}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-600 mt-1">
            Štandard: <strong>{formatEur(DEFAULT_ANONYMIZER_PLAN.annualPriceEur)} / technický rok</strong> ({DEFAULT_ANONYMIZER_PLAN.annualLimit} dok.) •{" "}
            <strong>+{formatEur(DEFAULT_ANONYMIZER_PLAN.extraPackPriceEur)}</strong> za každých ďalších {DEFAULT_ANONYMIZER_PLAN.extraPackDocs} dok. • Portál:{" "}
            <a
              href="/anonymizator"
              target="_blank"
              rel="noreferrer"
              className="font-bold text-teal-700 hover:underline"
            >
              festivo.sk/anonymizator
            </a>
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            disabled={loading}
            onClick={() => void loadData()}
            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition cursor-pointer disabled:opacity-50"
          >
            🔄 Obnoviť
          </button>
          <button
            disabled={checkingExpiry}
            onClick={() => void handleCheckExpiringNow()}
            className="px-3.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-xs transition cursor-pointer disabled:opacity-50"
          >
            {checkingExpiry ? "Kontrolujem..." : "🔔 Skontrolovať expirácie (1 mes. vopred)"}
          </button>
          <button
            onClick={() => setShowAddForm((v) => !v)}
            className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-sm transition cursor-pointer"
          >
            {showAddForm ? "Zavrieť formulár" : "+ Pridať obec"}
          </button>
        </div>
      </div>

      {/* Diagnostika fallback režimu, ak nie je pripojený Supabase Postgres */}
      {data && data.backend !== "postgres" && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-1">
          <div className="font-extrabold">
            ℹ Beží v režime Fallback JSON Storage (namiesto Supabase Postgres)
          </div>
          {data.backendReason && (
            <div className="font-mono break-all text-[11px] bg-white/80 border border-amber-200 rounded-lg px-2.5 py-1.5">
              Dôvod: {data.backendReason}
            </div>
          )}
        </div>
      )}

      {/* Alert pri končiacich predplatných */}
      {expiringItems.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 text-sm space-y-1">
          <div className="font-extrabold">
            ⚠ Pozor: {expiringItems.length}{" "}
            {expiringItems.length === 1 ? "obci končí" : "obciam končí"} technický rok do 1 mesiaca (alebo už expiroval):
          </div>
          <p className="text-xs">
            {expiringItems
              .map(
                (i) =>
                  `${i.account.municipality_name} (do ${formatDateSkShort(i.quota.subscriptionEndsAt)})`
              )
              .join(" • ")}{" "}
            — po vystavení a úhrade 60 € faktúry kliknite nižšie na <strong>„Predĺžiť o 1 rok (60 €)“</strong>.
          </p>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
          {notice}
        </div>
      )}

      {issuedCreds && (
        <div className="bg-blue-950 text-white rounded-2xl p-5 shadow-md space-y-2 border border-blue-800">
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-base text-teal-300">
              Prihlasovacie údaje pre {issuedCreds.municipalityName} (zobrazené len raz!)
            </h3>
            <button
              onClick={() => setIssuedCreds(null)}
              className="text-slate-300 hover:text-white text-xs font-bold cursor-pointer"
            >
              Zavrieť
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm bg-blue-900/60 p-4 rounded-xl">
            <div>
              <div className="text-[11px] uppercase text-slate-300">Odkaz</div>
              <div className="font-mono font-bold">https://festivo.sk/anonymizator</div>
            </div>
            <div>
              <div className="text-[11px] uppercase text-slate-300">E-mail obce</div>
              <div className="font-mono font-bold">{issuedCreds.email}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase text-slate-300">Prístupový kód</div>
              <div className="font-mono font-bold text-amber-300 text-base">
                {issuedCreds.accessCode}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-300">
              {issuedCreds.welcomeEmailSent === true
                ? "Uvítací e-mail s údajmi bol odoslaný obci. Technický rok začne plynúť od jej 1. prihlásenia."
                : issuedCreds.welcomeEmailSent === false
                ? "E-mail sa nepodarilo odoslať automaticky – pošlite údaje obci ručne."
                : "Skopírujte si údaje a pošlite ich obci."}
            </span>
            <button
              onClick={() => {
                const txt = `FESTIVO GDPR Anonymizátor\nOdkaz: https://festivo.sk/anonymizator\nE-mail: ${issuedCreds.email}\nPrístupový kód: ${issuedCreds.accessCode}`;
                void navigator.clipboard.writeText(txt);
                setNotice("Prihlasovacie údaje boli skopírované do schránky.");
              }}
              className="px-3 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-xs cursor-pointer"
            >
              Kopírovať údaje
            </button>
          </div>
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-2xl border-2 border-teal-200 p-6 shadow-sm space-y-4"
        >
          <h3 className="font-extrabold text-slate-900">
            Nový účet obce (technický rok sa spustí od 1. prihlásenia)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Názov obce *</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Obec Horná Dolná"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">IČO</label>
              <input
                type="text"
                value={newIco}
                onChange={(e) => setNewIco(e.target.value)}
                placeholder="00304812"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">E-mail obce *</label>
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="urad@obec.sk"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Ročný limit (dok.)
              </label>
              <input
                type="number"
                min={0}
                value={newAnnualLimit}
                onChange={(e) => setNewAnnualLimit(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Ročná cena (€)
              </label>
              <input
                type="number"
                min={0}
                step="1"
                value={newAnnualPrice}
                onChange={(e) => setNewAnnualPrice(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Extra balík (dok.)
              </label>
              <input
                type="number"
                min={1}
                value={newPackDocs}
                onChange={(e) => setNewPackDocs(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Cena extra balíka (€)
              </label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={newPackPrice}
                onChange={(e) => setNewPackPrice(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-sm text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={newAllowOverage}
                onChange={(e) => setNewAllowOverage(e.target.checked)}
                className="h-4 w-4 accent-teal-600"
              />
              Povoliť núdzovú prácu aj po vyčerpaní limitu (inak zastaví a ponúkne +{newPackDocs} dok.)
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={newSendEmail}
                onChange={(e) => setNewSendEmail(e.target.checked)}
                className="h-4 w-4 accent-teal-600"
              />
              Odoslať prístupové údaje obci e-mailom
            </label>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="px-5 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 disabled:opacity-50 text-white font-bold text-sm cursor-pointer"
          >
            {creating ? "Vytváram účet..." : "Vytvoriť účet a vygenerovať kód"}
          </button>
        </form>
      )}

      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="text-xs font-bold uppercase text-slate-500">Aktívne obce</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">
              {data.summary.activeAccountsCount}{" "}
              <span className="text-sm font-semibold text-slate-400">
                / {data.summary.totalAccountsCount}
              </span>
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="text-xs font-bold uppercase text-slate-500">Končí do 30 dní</div>
            <div className="text-2xl font-extrabold text-amber-600 mt-1">
              {data.summary.expiringSoonCount}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="text-xs font-bold uppercase text-slate-500">Spracované dok.</div>
            <div className="text-2xl font-extrabold text-teal-700 mt-1">
              {data.summary.totalDocsInCycles}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="text-xs font-bold uppercase text-slate-500">Ročný objem + balíky</div>
            <div className="text-2xl font-extrabold text-blue-900 mt-1">
              {formatEur(data.summary.totalRevenueEur)}
            </div>
            <div className="text-[11px] text-slate-500">
              Ročné {formatEur(data.summary.totalAnnualRevenueEur)} + extra{" "}
              {formatEur(data.summary.totalExtraPacksRevenueEur)} ({data.summary.totalExtraPacksSold}×)
            </div>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-slate-500 text-sm">Načítavam účty obcí...</div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="font-bold text-slate-800">Zatiaľ nemáte vytvorený žiadny účet obce.</p>
            <p className="text-sm text-slate-500">
              Kliknite na <strong>„+ Pridať obec“</strong> vyššie a vygenerujte prvý prístupový kód.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {data.items.map(({ account, quota, recentUsage }) => {
              const isExpanded = expandedId === account.id;
              const pct =
                quota.annualLimit > 0
                  ? Math.min(100, Math.round((quota.usedBase / quota.annualLimit) * 100))
                  : 100;

              return (
                <div key={account.id} className="p-5 hover:bg-slate-50/70 transition space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-[230px]">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-slate-900">
                          {account.municipality_name}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            !account.is_active
                              ? "bg-slate-200 text-slate-600"
                              : quota.isExpired
                              ? "bg-red-100 text-red-800"
                              : quota.isExpiringSoon
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {!account.is_active
                            ? "Pozastavený"
                            : quota.isExpired
                            ? "Expirované"
                            : quota.awaitingFirstLogin
                            ? "Čaká na 1. prihlásenie"
                            : quota.isExpiringSoon
                            ? `Končí o ${quota.daysUntilExpiry} dní`
                            : "Aktívny"}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {account.contact_email}
                        {account.ico ? ` • IČO: ${account.ico}` : ""}
                      </div>
                      <div className="text-xs font-semibold text-blue-900 mt-0.5">
                        {quota.awaitingFirstLogin
                          ? `Cyklus #${quota.subscriptionCycle}: technický rok začne dňom 1. prihlásenia`
                          : `Cyklus #${quota.subscriptionCycle}: ${formatDateSkShort(quota.subscriptionStartedAt)} – ${formatDateSkShort(quota.subscriptionEndsAt)}`}
                      </div>
                    </div>

                    <div className="min-w-[180px]">
                      <div className="text-xs font-semibold text-slate-700 mb-1">
                        Využité: {quota.usedBase} / {quota.annualLimit}
                        {quota.purchasedExtraCredits > 0
                          ? ` (+${quota.purchasedExtraCredits} extra)`
                          : ""}
                      </div>
                      <div className="w-44 h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${
                            quota.totalRemainingCredits === 0 ? "bg-amber-500" : "bg-teal-500"
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Zostáva celkom: <strong>{quota.totalRemainingCredits} dok.</strong>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() =>
                          handlePatch(
                            account.id,
                            { action: "add_pack" },
                            `Pre ${account.municipality_name} bolo pripísaných +${account.extra_pack_docs} dokumentov (${formatEur(account.extra_pack_price_eur)}).`
                          )
                        }
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
                      >
                        +{account.extra_pack_docs} dok. ({formatEur(account.extra_pack_price_eur)})
                      </button>
                      <button
                        onClick={() => {
                          if (
                            confirm(
                              `Potvrdiť prijatie úhrady a predĺžiť ${account.municipality_name} o ďalší technický rok (${formatEur(account.annual_price_eur)} / ${account.annual_limit} dok.)?`
                            )
                          ) {
                            void handlePatch(
                              account.id,
                              { action: "renew_year" },
                              `Predplatné pre ${account.municipality_name} bolo predĺžené o ďalší technický rok.`
                            );
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-900 hover:bg-blue-800 text-white cursor-pointer"
                      >
                        Predĺžiť o 1 rok ({formatEur(account.annual_price_eur)})
                      </button>
                      <button
                        onClick={() => {
                          if (isExpanded) {
                            setExpandedId(null);
                            setEditDraft(null);
                          } else {
                            setExpandedId(account.id);
                            setEditDraft({
                              annualLimit: account.annual_limit,
                              annualPriceEur: account.annual_price_eur,
                              extraPackDocs: account.extra_pack_docs,
                              extraPackPriceEur: account.extra_pack_price_eur,
                              purchasedExtraCredits: account.purchased_extra_credits,
                              allowOverage: account.allow_overage,
                            });
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer"
                      >
                        {isExpanded ? "Zavrieť" : "Upraviť"}
                      </button>
                    </div>
                  </div>

                  {isExpanded && editDraft && (
                    <div className="pt-4 border-t border-slate-200 space-y-4">
                      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Ročný limit
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={editDraft.annualLimit}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, annualLimit: Number(e.target.value) })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Ročná cena (€)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="1"
                            value={editDraft.annualPriceEur}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                annualPriceEur: Number(e.target.value),
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Extra balík (dok.)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={editDraft.extraPackDocs}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, extraPackDocs: Number(e.target.value) })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Cena balíka (€)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.5"
                            value={editDraft.extraPackPriceEur}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                extraPackPriceEur: Number(e.target.value),
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Extra kredity teraz
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={editDraft.purchasedExtraCredits}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                purchasedExtraCredits: Number(e.target.value),
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                        </div>
                        <div className="flex items-end">
                          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 pb-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editDraft.allowOverage}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, allowOverage: e.target.checked })
                              }
                              className="h-4 w-4 accent-teal-600"
                            />
                            Núdzovo nad limit
                          </label>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() =>
                              handlePatch(
                                account.id,
                                editDraft,
                                `Nastavenia pre ${account.municipality_name} boli uložené.`
                              )
                            }
                            className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs cursor-pointer"
                          >
                            Uložiť zmeny
                          </button>
                          <button
                            onClick={() =>
                              handlePatch(
                                account.id,
                                { resetAccessCode: true },
                                `Pre ${account.municipality_name} bol vygenerovaný nový prístupový kód.`
                              )
                            }
                            className="px-3 py-2 rounded-lg text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-900 cursor-pointer"
                          >
                            Nový kód
                          </button>
                          <button
                            onClick={() =>
                              handlePatch(
                                account.id,
                                { isActive: !account.is_active },
                                account.is_active ? "Účet bol pozastavený." : "Účet bol aktivovaný."
                              )
                            }
                            className="px-3 py-2 rounded-lg text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 cursor-pointer"
                          >
                            {account.is_active ? "Pozastaviť" : "Aktivovať"}
                          </button>
                        </div>
                        <button
                          onClick={() => handleDelete(account.id, account.municipality_name)}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold text-red-700 hover:bg-red-50 cursor-pointer"
                        >
                          Zmazať účet obce
                        </button>
                      </div>

                      {recentUsage.length > 0 && (
                        <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
                          <div className="text-xs font-bold text-slate-700 mb-2">
                            Anonymný log čerpania v cykle #{quota.subscriptionCycle} ({recentUsage.length} záznamov, bez názvov súborov)
                          </div>
                          <div className="space-y-1 text-xs text-slate-600 max-h-36 overflow-y-auto">
                            {recentUsage.map((u) => (
                              <div key={u.id} className="flex items-center justify-between gap-2">
                                <span>
                                  {formatDateSkShort(u.created_at)} • {u.file_type.toUpperCase()}→
                                  {u.export_format.toUpperCase()} • {u.page_count} str. •{" "}
                                  {u.auto_redactions_count}+{u.manual_redactions_count} prekrytí
                                </span>
                                <span className="font-bold text-slate-800">
                                  {u.charge_type === "extra_pack"
                                    ? "Extra balík"
                                    : u.charge_type === "overage"
                                    ? "Nad limit"
                                    : "Ročný balík"}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
