"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import GdprAnonymizerWorkspace from "@/components/GdprAnonymizerWorkspace";
import { DEFAULT_ANONYMIZER_PLAN, formatEur } from "@/lib/anonymizerConfig";
import type {
  AnonymizerAccountPublic,
  AnonymizerUsageRecord,
  AnnualQuotaSummary,
} from "@/lib/anonymizerStore";

export default function AnonymizatorPortalPage() {
  const [authState, setAuthState] = useState<"checking" | "authenticated" | "guest">("checking");
  const [demoMode, setDemoMode] = useState(false);

  const [account, setAccount] = useState<AnonymizerAccountPublic | null>(null);
  const [quota, setQuota] = useState<AnnualQuotaSummary | null>(null);
  const [recentUsage, setRecentUsage] = useState<AnonymizerUsageRecord[]>([]);

  const [cardTab, setCardTab] = useState<"login" | "request">("login");

  const [email, setEmail] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [reqOrg, setReqOrg] = useState("");
  const [reqIco, setReqIco] = useState("");
  const [reqEmail, setReqEmail] = useState("");
  const [reqPhone, setReqPhone] = useState("");
  const [reqBusy, setReqBusy] = useState(false);
  const [reqSuccess, setReqSuccess] = useState<string | null>(null);
  const [reqError, setReqError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/anonymizer/auth", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.authenticated && data.account && data.quota) {
          setAccount(data.account);
          setQuota(data.quota);
          setRecentUsage(Array.isArray(data.recentUsage) ? data.recentUsage : []);
          setAuthState("authenticated");
        } else {
          setAuthState("guest");
        }
      })
      .catch(() => {
        if (!cancelled) setAuthState("guest");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginBusy(true);
    try {
      const res = await fetch("/api/anonymizer/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, accessCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.authenticated) {
        setLoginError(data?.error || "Nesprávny e-mail alebo prístupový kód.");
        return;
      }
      setAccount(data.account);
      setQuota(data.quota);
      setRecentUsage(Array.isArray(data.recentUsage) ? data.recentUsage : []);
      setDemoMode(false);
      setAuthState("authenticated");
    } catch {
      setLoginError("Prihlásenie zlyhalo. Skontrolujte pripojenie a skúste znova.");
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/anonymizer/auth", { method: "DELETE" }).catch(() => {});
    setAccount(null);
    setQuota(null);
    setRecentUsage([]);
    setAuthState("guest");
  };

  const handleRequestAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    setReqError(null);
    setReqSuccess(null);
    setReqBusy(true);
    try {
      const res = await fetch("/api/lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audienceType: "obec",
          organizationName: reqOrg,
          domainOrIco: reqIco,
          contactEmail: reqEmail,
          contactPhone: reqPhone,
          inquiryType: "gdpr_anonymizer",
          selectedServices: [
            `GDPR Anonymizátor zmlúv a zápisníc – ${formatEur(DEFAULT_ANONYMIZER_PLAN.annualPriceEur)} / technický rok (${DEFAULT_ANONYMIZER_PLAN.annualLimit} dokumentov)`,
          ],
          estimatedPriceEur: DEFAULT_ANONYMIZER_PLAN.annualPriceEur,
          procurementMode: "priama_objednavka",
          notes: `Žiadosť o aktiváciu účtu GDPR Anonymizátora (${formatEur(DEFAULT_ANONYMIZER_PLAN.annualPriceEur)}/rok za ${DEFAULT_ANONYMIZER_PLAN.annualLimit} dok., ďalších ${DEFAULT_ANONYMIZER_PLAN.extraPackDocs} dok. za ${formatEur(DEFAULT_ANONYMIZER_PLAN.extraPackPriceEur)}). Technický rok sa spúšťa od prvého prihlásenia.`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReqError(data?.error || "Nepodarilo sa odoslať žiadosť.");
        return;
      }
      setReqSuccess(
        "Ďakujeme! Vašu žiadosť sme prijali. Po vystavení prístupu vám pošleme odkaz a prístupový kód e-mailom (technický rok sa spustí až dňom vášho prvého prihlásenia)."
      );
      setReqOrg("");
      setReqIco("");
      setReqEmail("");
      setReqPhone("");
    } catch {
      setReqError("Nastala chyba pri odosielaní žiadosti.");
    } finally {
      setReqBusy(false);
    }
  };

  if (authState === "checking") {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-teal-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-slate-600 font-medium">Overujem prístup obce...</p>
        </div>
      </div>
    );
  }

  if (authState === "authenticated" && account && quota) {
    return (
      <GdprAnonymizerWorkspace
        account={account}
        quota={quota}
        recentUsage={recentUsage}
        onQuotaUpdate={(q, logs) => {
          setQuota(q);
          setRecentUsage(logs);
        }}
        onLogout={handleLogout}
      />
    );
  }

  if (demoMode) {
    return (
      <GdprAnonymizerWorkspace
        isDemo
        autoLoadDemo
        onExitDemo={() => setDemoMode(false)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-teal-50/40 text-slate-900">
      <header className="border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3">
            <img src="/festivo-logo-light.svg" alt="FESTIVO.SK" className="h-10 w-auto object-contain" />
          </Link>
          <Link
            href="/"
            className="text-sm font-semibold text-slate-600 hover:text-blue-900 transition"
          >
            ← Späť na festivo.sk
          </Link>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-12 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-teal-100 text-teal-800 text-xs font-bold border border-teal-200">
              <span>Pre obce a mestá na Slovensku</span>
              <span>•</span>
              <span>Zero-PII / Zero Retention</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold text-slate-900 leading-tight tracking-tight">
              GDPR Anonymizátor zmlúv a zápisníc{" "}
              <span className="text-teal-600">na 1 klik</span>
            </h1>

            <p className="text-lg text-slate-600 leading-relaxed max-w-2xl">
              Nahrajte <strong>PDF</strong> alebo <strong>Word (.docx)</strong> pred
              zverejnením na webe obce. Systém sám označí rodné čísla, OP, súkromné
              IBAN-y, adresy, kontakty a zdravotné údaje občana – a{" "}
              <strong>trvalo ich zničí</strong> pod čiernymi poľami tak, aby sa nedali
              skopírovať.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                <div className="font-bold text-slate-900 text-sm mb-1">
                  Nenávratné začiernenie bez textovej vrstvy
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Žiadne nebezpečné čierne obdĺžniky vo Worde/PDF, pod ktorými zostane rodné číslo skopírovateľné. Odstráni sa aj skrytá história a autor súboru.
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
                <div className="font-bold text-slate-900 text-sm mb-1">
                  Prísne Zero-PII: ani názvy súborov neukladáme
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  100 % spracovanie prebieha priamo v prehliadači. Na náš server sa nikdy neposiela dokument, osobné údaje ani názov súboru – len anonymný odpis kreditu.
                </p>
              </div>
            </div>

            {/* Finálny ročný cenník */}
            <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-teal-300 mb-1">
                  Prehľadný ročný balík • 1 faktúra za rok
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold">
                    {formatEur(DEFAULT_ANONYMIZER_PLAN.annualPriceEur)}
                  </span>
                  <span className="text-slate-300 text-sm">
                    / technický rok ({DEFAULT_ANONYMIZER_PLAN.annualLimit} dokumentov)
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-1">
                  Každých ďalších {DEFAULT_ANONYMIZER_PLAN.extraPackDocs} dokumentov:{" "}
                  <strong className="text-white">
                    +{formatEur(DEFAULT_ANONYMIZER_PLAN.extraPackPriceEur)}
                  </strong>{" "}
                  • rok sa počíta od prvého prihlásenia (napr. 11. 3. – 10. 3.). Konečná cena (nie sme platcom DPH).
                </p>
              </div>
              <button
                onClick={() => setDemoMode(true)}
                className="shrink-0 px-5 py-3 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-sm transition cursor-pointer shadow"
              >
                Vyskúšať DEMO zadarmo →
              </button>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="bg-white rounded-3xl border border-slate-200 shadow-xl overflow-hidden">
              <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50">
                <button
                  onClick={() => setCardTab("login")}
                  className={`py-3.5 text-sm font-bold transition cursor-pointer ${
                    cardTab === "login"
                      ? "bg-white text-blue-900 border-b-2 border-teal-600"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Prihlásenie obce
                </button>
                <button
                  onClick={() => setCardTab("request")}
                  className={`py-3.5 text-sm font-bold transition cursor-pointer ${
                    cardTab === "request"
                      ? "bg-white text-blue-900 border-b-2 border-teal-600"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Aktivovať prístup
                </button>
              </div>

              <div className="p-6 sm:p-7">
                {cardTab === "login" ? (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <h2 className="text-lg font-extrabold text-slate-900">
                        Vstup pre registrovanú obec
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Zadajte e-mail obce a prístupový kód od FESTIVO.SK. Prvým prihlásením sa aktivuje váš technický rok.
                      </p>
                    </div>

                    {loginError && (
                      <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                        {loginError}
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        E-mail obce
                      </label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="napr. urad@vaseobec.sk"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Prístupový kód
                      </label>
                      <input
                        type="text"
                        required
                        value={accessCode}
                        onChange={(e) => setAccessCode(e.target.value)}
                        placeholder="FST-XXXX-XXXX"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loginBusy}
                      className="w-full py-3 rounded-xl bg-blue-900 hover:bg-blue-800 disabled:opacity-60 text-white font-bold text-sm transition cursor-pointer"
                    >
                      {loginBusy ? "Prihlasujem..." : "Vstúpiť do Anonymizátora"}
                    </button>

                    <div className="pt-2 text-center">
                      <button
                        type="button"
                        onClick={() => setDemoMode(true)}
                        className="text-xs font-bold text-teal-700 hover:underline cursor-pointer"
                      >
                        Nemáte ešte kód? Vyskúšajte si ukážku (DEMO)
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleRequestAccess} className="space-y-4">
                    <div>
                      <h2 className="text-lg font-extrabold text-slate-900">
                        Objednať prístup pre obec ({formatEur(DEFAULT_ANONYMIZER_PLAN.annualPriceEur)}/rok)
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Vytvoríme vám vlastný prístup na technický rok ({DEFAULT_ANONYMIZER_PLAN.annualLimit} dokumentov). Každých ďalších {DEFAULT_ANONYMIZER_PLAN.extraPackDocs} dok. je za {formatEur(DEFAULT_ANONYMIZER_PLAN.extraPackPriceEur)}.
                      </p>
                    </div>

                    {reqError && (
                      <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                        {reqError}
                      </div>
                    )}
                    {reqSuccess && (
                      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                        {reqSuccess}
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Názov obce / mesta *
                      </label>
                      <input
                        type="text"
                        required
                        value={reqOrg}
                        onChange={(e) => setReqOrg(e.target.value)}
                        placeholder="napr. Obec Horná Dolná"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        IČO (voliteľné)
                      </label>
                      <input
                        type="text"
                        value={reqIco}
                        onChange={(e) => setReqIco(e.target.value)}
                        placeholder="00304812"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Oficiálny e-mail obce *
                      </label>
                      <input
                        type="email"
                        required
                        value={reqEmail}
                        onChange={(e) => setReqEmail(e.target.value)}
                        placeholder="urad@obec.sk"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Telefón (voliteľné)
                      </label>
                      <input
                        type="text"
                        value={reqPhone}
                        onChange={(e) => setReqPhone(e.target.value)}
                        placeholder="+421 905 ..."
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={reqBusy}
                      className="w-full py-3 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white font-bold text-sm transition cursor-pointer"
                    >
                      {reqBusy ? "Odosielam..." : "Objednať ročný prístup"}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
