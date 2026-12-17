"use client";

import React, { useState, useEffect, useCallback } from "react";

interface SecurityStatus {
  passwordSource: "studio" | "env";
  passwordUpdatedAt: string | null;
  totpEnabled: boolean;
  totpEnabledAt: string | null;
  remainingRecoveryCodes: number;
}

export default function StudioSecurityModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<SecurityStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Change Password Form
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Enable 2FA Flow
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<string | null>(null);
  const [setupCode, setSetupCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  // Disable 2FA Flow
  const [showDisable2FA, setShowDisable2FA] = useState(false);
  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/studio-auth/security");
      const json = await res.json();
      if (res.ok && json.ok) {
        setStatus({
          passwordSource: json.passwordSource,
          passwordUpdatedAt: json.passwordUpdatedAt,
          totpEnabled: Boolean(json.totpEnabled),
          totpEnabledAt: json.totpEnabledAt,
          remainingRecoveryCodes: json.remainingRecoveryCodes ?? 0,
        });
      }
    } catch {
      setNotice({ type: "err", text: "Nepodarilo sa načítať stav zabezpečenia." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setNotice(null);
      setRecoveryCodes(null);
      setQrDataUrl(null);
      setManualSecret(null);
      setSetupCode("");
      setShowDisable2FA(false);
      fetchStatus();
    }
  }, [open, fetchStatus]);

  if (!open) return null;

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (newPassword.trim().length < 8) {
      setNotice({ type: "err", text: "Nové heslo musí mať aspoň 8 znakov." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setNotice({ type: "err", text: "Nové heslo a potvrdenie sa nezhodujú." });
      return;
    }

    setBusy("PW");
    try {
      const res = await fetch("/api/studio-auth/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CHANGE_PASSWORD",
          currentPassword,
          newPassword,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setNotice({ type: "ok", text: json.message });
        await fetchStatus();
      } else {
        setNotice({ type: "err", text: json.error || "Zmena hesla zlyhala." });
      }
    } catch {
      setNotice({ type: "err", text: "Chyba komunikácie so serverom." });
    } finally {
      setBusy(null);
    }
  };

  const handleStart2FA = async () => {
    setBusy("START_2FA");
    setNotice(null);
    setRecoveryCodes(null);
    try {
      const res = await fetch("/api/studio-auth/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "START_2FA_SETUP" }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setQrDataUrl(json.qrDataUrl);
        setManualSecret(json.manualSecret);
      } else {
        setNotice({ type: "err", text: json.error || "Nepodarilo sa spustiť nastavenie 2FA." });
      }
    } catch {
      setNotice({ type: "err", text: "Chyba komunikácie so serverom." });
    } finally {
      setBusy(null);
    }
  };

  const handleConfirm2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("CONFIRM_2FA");
    setNotice(null);
    try {
      const res = await fetch("/api/studio-auth/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CONFIRM_2FA_SETUP",
          code: setupCode,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setQrDataUrl(null);
        setManualSecret(null);
        setSetupCode("");
        setRecoveryCodes(json.recoveryCodes || []);
        setNotice({ type: "ok", text: json.message });
        await fetchStatus();
      } else {
        setNotice({ type: "err", text: json.error || "Overenie 2FA kódu zlyhalo." });
      }
    } catch {
      setNotice({ type: "err", text: "Chyba komunikácie so serverom." });
    } finally {
      setBusy(null);
    }
  };

  const handleDisable2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("DISABLE_2FA");
    setNotice(null);
    try {
      const res = await fetch("/api/studio-auth/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "DISABLE_2FA",
          currentPassword: disablePassword,
          code: disableCode,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setDisablePassword("");
        setDisableCode("");
        setShowDisable2FA(false);
        setNotice({ type: "ok", text: json.message });
        await fetchStatus();
      } else {
        setNotice({ type: "err", text: json.error || "Vypnutie 2FA zlyhalo." });
      }
    } catch {
      setNotice({ type: "err", text: "Chyba komunikácie so serverom." });
    } finally {
      setBusy(null);
    }
  };

  const copyRecoveryCodes = () => {
    if (!recoveryCodes) return;
    navigator.clipboard.writeText(recoveryCodes.join("\n"));
    setCopiedRecovery(true);
    setTimeout(() => setCopiedRecovery(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl my-8">
        <div className="flex items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-extrabold text-white">
              🔐 Zabezpečenie Štúdia (Heslo &amp; 2FA)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Zmena administrátorského hesla a dvojfaktorové overenie cez telefón.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
          >
            ✕ Zavrieť
          </button>
        </div>

        {notice && (
          <div
            className={`p-3.5 rounded-2xl border text-xs font-semibold ${
              notice.type === "ok"
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
                : "bg-rose-500/15 border-rose-500/40 text-rose-200"
            }`}
          >
            {notice.text}
          </div>
        )}

        {loading && !status ? (
          <div className="py-8 text-center text-xs text-slate-400">⏳ Načítavam nastavenia...</div>
        ) : (
          <div className="space-y-6">
            {/* SEKCIA 1: ZMENA HESLA */}
            <form
              onSubmit={handleChangePassword}
              className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-extrabold text-white">1. Zmena hesla do Štúdia</h3>
                <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-[11px] text-slate-300">
                  Zdroj:{" "}
                  <strong className="text-teal-300">
                    {status?.passwordSource === "studio"
                      ? "Vlastné heslo uložené v Štúdiu"
                      : "Predvolené (.env / Vercel)"}
                  </strong>
                </span>
              </div>

              <div className="grid sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Súčasné heslo</label>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">
                    Nové heslo (min. 8 znakov)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Silné heslo"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Potvrdiť nové heslo</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Zopakujte heslo"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-400">
                  {status?.passwordUpdatedAt
                    ? `Naposledy zmenené: ${new Date(status.passwordUpdatedAt).toLocaleString("sk-SK")}`
                    : "Heslo sa uloží šifrovane (scrypt hash) priamo v úložisku Festivo."}
                </span>
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-xs cursor-pointer disabled:opacity-60"
                >
                  {busy === "PW" ? "Ukladám..." : "💾 Zmeniť heslo"}
                </button>
              </div>
            </form>

            {/* SEKCIA 2: 2FA AUTHENTICATOR */}
            <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-white">
                    2. Dvojfaktorové overenie (2FA)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Google Authenticator, Microsoft Authenticator alebo Apple Passwords.
                  </p>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-[11px] font-extrabold border ${
                    status?.totpEnabled
                      ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                      : "bg-slate-800 border-slate-700 text-slate-300"
                  }`}
                >
                  {status?.totpEnabled ? "✅ 2FA je AKTÍVNE" : "⚪ 2FA vypnuté"}
                </span>
              </div>

              {recoveryCodes && (
                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/50 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-amber-300">
                      ⚠️ Jednorazové záložné kódy (uložte si ich na bezpečné miesto!)
                    </span>
                    <button
                      type="button"
                      onClick={copyRecoveryCodes}
                      className="px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-extrabold text-[11px] cursor-pointer"
                    >
                      {copiedRecovery ? "✓ Skopírované" : "📋 Kopírovať kódy"}
                    </button>
                  </div>
                  <p className="text-[11px] text-amber-100/80">
                    Ak stratíte telefón, ktorýkoľvek z týchto 8 kódov môžete použiť na prihlásenie
                    (každý platí raz):
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs text-white">
                    {recoveryCodes.map((c) => (
                      <div
                        key={c}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-center font-bold"
                      >
                        {c}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {!status?.totpEnabled && !qrDataUrl && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={handleStart2FA}
                  className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs cursor-pointer disabled:opacity-60"
                >
                  {busy === "START_2FA"
                    ? "Generujem QR kód..."
                    : "📱 Aktivovať 2FA (vygenerovať QR kód)"}
                </button>
              )}

              {!status?.totpEnabled && qrDataUrl && (
                <form
                  onSubmit={handleConfirm2FA}
                  className="p-4 rounded-2xl bg-slate-900 border border-teal-500/40 flex flex-col sm:flex-row items-center gap-5"
                >
                  <img
                    src={qrDataUrl}
                    alt="2FA QR kód"
                    className="w-44 h-44 rounded-xl bg-white p-2 shrink-0"
                  />
                  <div className="space-y-3 text-xs flex-1">
                    <div className="font-bold text-teal-300">
                      1. Naskenujte QR kód v Authenticator aplikácii v mobile
                    </div>
                    {manualSecret && (
                      <div className="text-[11px] text-slate-300">
                        Alebo zadajte kľúč ručne:{" "}
                        <code className="px-2 py-0.5 rounded bg-slate-950 text-amber-300 font-mono select-all">
                          {manualSecret}
                        </code>
                      </div>
                    )}
                    <div>
                      <label className="block font-bold text-slate-300 mb-1">
                        2. Zadajte 6-miestny kód z aplikácie:
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          required
                          maxLength={8}
                          value={setupCode}
                          onChange={(e) => setSetupCode(e.target.value)}
                          placeholder="123456"
                          className="w-36 px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono text-center tracking-widest"
                        />
                        <button
                          type="submit"
                          disabled={busy !== null}
                          className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold cursor-pointer"
                        >
                          {busy === "CONFIRM_2FA" ? "Overujem..." : "✅ Overiť a zapnúť 2FA"}
                        </button>
                      </div>
                    </div>
                  </div>
                </form>
              )}

              {status?.totpEnabled && (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300">
                    <span>
                      Zostávajúce záložné kódy:{" "}
                      <strong className="text-white">{status.remainingRecoveryCodes} / 8</strong>
                      {status.totpEnabledAt && (
                        <>
                          {" "}
                          • Aktivované: {new Date(status.totpEnabledAt).toLocaleString("sk-SK")}
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowDisable2FA((v) => !v)}
                      className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-200 font-bold cursor-pointer"
                    >
                      {showDisable2FA ? "Zrušiť" : "Vypnúť 2FA"}
                    </button>
                  </div>

                  {showDisable2FA && (
                    <form
                      onSubmit={handleDisable2FA}
                      className="p-4 rounded-xl bg-rose-950/25 border border-rose-500/30 grid sm:grid-cols-3 gap-3 items-end"
                    >
                      <div>
                        <label className="block font-bold text-slate-300 mb-1">Heslo</label>
                        <input
                          type="password"
                          required
                          value={disablePassword}
                          onChange={(e) => setDisablePassword(e.target.value)}
                          placeholder="Súčasné heslo"
                          className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-300 mb-1">
                          2FA / záložný kód
                        </label>
                        <input
                          type="text"
                          required
                          value={disableCode}
                          onChange={(e) => setDisableCode(e.target.value)}
                          placeholder="123456"
                          className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy !== null}
                        className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-extrabold cursor-pointer"
                      >
                        {busy === "DISABLE_2FA" ? "Vypínam..." : "Potvrdiť vypnutie"}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
