"use client";

import React, { useState, useEffect, useCallback } from "react";
import type {
  SafeInboxStateForClient,
  FestivoInboxMessage,
  FestivoInboxCategory,
  FestivoInboxStatus,
} from "@/lib/festivoSmartInbox";

type InboxFilter =
  | "ALL"
  | "ESCALATED"
  | "HOT_MUNICIPAL_LEAD"
  | "AUTO_REPLIED"
  | "IGNORED_OR_STOP"
  | "RESOLVED";

export default function StudioInboxPanel() {
  const [data, setData] = useState<SafeInboxStateForClient | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [filter, setFilter] = useState<InboxFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [draftReplies, setDraftReplies] = useState<Record<string, string>>({});
  const [draftSubjects, setDraftSubjects] = useState<Record<string, string>>({});

  // Settings Drawer
  const [showSettings, setShowSettings] = useState(false);
  const [aiAutoReplyEnabled, setAiAutoReplyEnabled] = useState(false);
  const [autoReplyFaq, setAutoReplyFaq] = useState(true);
  const [autoAcknowledgeHotLead, setAutoAcknowledgeHotLead] = useState(false);
  const [autoSyncOnCron, setAutoSyncOnCron] = useState(true);
  const [minConfidence, setMinConfidence] = useState(85);
  const [alertFounderEmail, setAlertFounderEmail] = useState("");
  const [imapHost, setImapHost] = useState("");
  const [customAiInstructions, setCustomAiInstructions] = useState("");
  const [replySignature, setReplySignature] = useState("");

  // Simulator Drawer
  const [showSimulator, setShowSimulator] = useState(false);
  const [simFrom, setSimFrom] = useState("starosta@obec-ukazka.sk");
  const [simSubject, setSimSubject] = useState("Otázka k cene VZN, DPH a verejnému obstarávaniu");
  const [simBody, setSimBody] = useState(
    "Dobrý deň,\n\nďakujeme za ponuku. Mohli by ste nám napísať, koľko stojí vypracovanie 1 smernice alebo VZN, či ste platcom DPH a či to môžeme riešiť priamou objednávkou v rámci ZVO? V akom formáte dokument dodáte?\n\nĎakujem, starosta obce"
  );

  const applyServerState = useCallback((st: SafeInboxStateForClient) => {
    setData(st);
    setAiAutoReplyEnabled(st.settings.aiAutoReplyEnabled);
    setAutoReplyFaq(st.settings.autoReplyFaq);
    setAutoAcknowledgeHotLead(st.settings.autoAcknowledgeHotLead);
    setAutoSyncOnCron(st.settings.autoSyncOnCron);
    setMinConfidence(st.settings.minConfidenceForAutoReply);
    setAlertFounderEmail(st.settings.alertFounderEmail || "");
    setImapHost(st.settings.imapHost || "");
    setCustomAiInstructions(st.settings.customAiInstructions || "");
    setReplySignature(st.settings.replySignature || "");

    setDraftReplies((prev) => {
      const next = { ...prev };
      for (const m of st.messages) {
        if (next[m.id] === undefined && m.aiDraftReply) {
          next[m.id] = m.aiDraftReply;
        }
      }
      return next;
    });
    setDraftSubjects((prev) => {
      const next = { ...prev };
      for (const m of st.messages) {
        if (next[m.id] === undefined && m.aiDraftSubject) {
          next[m.id] = m.aiDraftSubject;
        }
      }
      return next;
    });
  }, []);

  const loadInbox = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/inbox");
      const json = await res.json();
      if (res.ok && json.state) {
        applyServerState(json.state);
      } else {
        setNotice({ type: "err", text: json.error || "Nepodarilo sa načítať Smart Inbox." });
      }
    } catch {
      setNotice({ type: "err", text: "Chyba pri načítavaní Inboxu zo servera." });
    } finally {
      setLoading(false);
    }
  }, [applyServerState]);

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  const postInboxAction = async (
    busyKey: string,
    payload: Record<string, unknown>,
    forceOverwriteDraftId?: string
  ) => {
    setBusy(busyKey);
    setNotice(null);
    try {
      const res = await fetch("/api/inbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));

      if (json.state) {
        applyServerState(json.state);
        if (forceOverwriteDraftId) {
          const updated = (json.state as SafeInboxStateForClient).messages.find(
            (m) => m.id === forceOverwriteDraftId
          );
          if (updated) {
            setDraftReplies((prev) => ({
              ...prev,
              [forceOverwriteDraftId]: updated.aiDraftReply,
            }));
            setDraftSubjects((prev) => ({
              ...prev,
              [forceOverwriteDraftId]: updated.aiDraftSubject,
            }));
          }
        }
      }

      if (!res.ok || json.ok === false) {
        setNotice({
          type: "err",
          text: json.message || json.error || "Operácia zlyhala.",
        });
      } else if (json.message) {
        setNotice({ type: "ok", text: json.message });
      }
    } catch (e: unknown) {
      setNotice({
        type: "err",
        text: e instanceof Error ? e.message : "Chyba komunikácie so serverom.",
      });
    } finally {
      setBusy(null);
    }
  };

  if (loading || !data) {
    return (
      <div className="p-10 rounded-3xl bg-slate-900 border border-slate-800 text-center text-slate-400 text-sm">
        ⏳ Načítavam Smart AI Inbox a prepojenie na Zoho Mail...
      </div>
    );
  }

  const q = searchQuery.trim().toLowerCase();
  const visibleMessages = data.messages.filter((m) => {
    if (filter === "ESCALATED" && m.status !== "ESCALATED") return false;
    if (filter === "HOT_MUNICIPAL_LEAD" && m.category !== "HOT_MUNICIPAL_LEAD") return false;
    if (filter === "AUTO_REPLIED" && m.status !== "AUTO_REPLIED") return false;
    if (
      filter === "IGNORED_OR_STOP" &&
      m.status !== "IGNORED" &&
      m.status !== "UNSUBSCRIBED"
    ) {
      return false;
    }
    if (filter === "RESOLVED" && m.status !== "RESOLVED") return false;

    if (!q) return true;
    return (
      m.subject.toLowerCase().includes(q) ||
      m.senderEmail.toLowerCase().includes(q) ||
      (m.senderName || "").toLowerCase().includes(q) ||
      (m.matchedMunicipalityName || "").toLowerCase().includes(q) ||
      m.bodyText.toLowerCase().includes(q)
    );
  });

  const badgeStyle = (cat: FestivoInboxCategory, st: FestivoInboxStatus, isBounce?: boolean) => {
    if (isBounce) {
      return "bg-rose-500/20 text-rose-200 border-rose-500/40";
    }
    if (cat === "HOT_MUNICIPAL_LEAD") {
      return "bg-emerald-500/20 text-emerald-300 border-emerald-500/40";
    }
    if (st === "ESCALATED") return "bg-rose-500/20 text-rose-300 border-rose-500/40";
    if (st === "AUTO_REPLIED") return "bg-teal-500/20 text-teal-300 border-teal-500/40";
    if (st === "UNSUBSCRIBED") return "bg-amber-500/20 text-amber-300 border-amber-500/40";
    if (st === "RESOLVED") return "bg-blue-500/20 text-blue-300 border-blue-500/40";
    return "bg-slate-800 text-slate-400 border-slate-700";
  };

  const categoryLabel = (cat: FestivoInboxCategory, isBounce?: boolean) => {
    if (isBounce) return "⚠️ Nedoručený e-mail (Bounce)";
    switch (cat) {
      case "HOT_MUNICIPAL_LEAD":
        return "🔥 Záujem obce";
      case "AUTO_REPLY_FAQ":
        return "💬 FAQ otázka";
      case "UNSUBSCRIBE_STOP":
        return "🛑 STOP / Odhlásenie";
      case "IGNORE_NOISE":
        return "🔇 Systémová správa / OOO";
      default:
        return "🚨 Na vybavenie";
    }
  };

  const statusLabel = (st: FestivoInboxStatus, isBounce?: boolean) => {
    if (isBounce) return "Adresa vyradená";
    switch (st) {
      case "ESCALATED":
        return "Čaká na kontrolu";
      case "AUTO_REPLIED":
        return "AI automaticky odpísala";
      case "RESOLVED":
        return "Vybavené";
      case "UNSUBSCRIBED":
        return "Odhlásené z kampaní";
      default:
        return "Ignorované";
    }
  };

  return (
    <div className="space-y-6">
      {/* HLAVIČKA SMART INBOXU */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono uppercase text-teal-400 font-bold">
                Festivo Smart AI Inbox (Zoho IMAP Sync &amp; Auto-Odpovede)
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${
                  data.settings.aiAutoReplyEnabled
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                    : "bg-amber-500/20 text-amber-300 border-amber-500/40"
                }`}
              >
                {data.settings.aiAutoReplyEnabled
                  ? "🤖 AI Auto-odpovede ZAPNUTÉ"
                  : "✍️ Režim AI návrhov (schvaľujete Vy)"}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[10px] text-slate-300">
                Engine: {data.geminiConfigured ? "Gemini + Slovenský NLP" : "Slovenský Festivo NLP"}
              </span>
            </div>
            <h1 className="text-xl font-extrabold text-white mt-1">
              Prichádzajúce odpovede zo Zoho Mailu a AI asistent odpovedí
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              {data.zohoMailboxConfigured ? (
                <>
                  Prepojená schránka: <strong className="text-slate-200">{data.zohoMailboxEmail}</strong>
                  {data.settings.lastImapSyncAt && (
                    <>
                      {" "}
                      • Posledný sync:{" "}
                      <strong className="text-slate-300">
                        {new Date(data.settings.lastImapSyncAt).toLocaleString("sk-SK")}
                      </strong>
                    </>
                  )}
                </>
              ) : (
                <span className="text-amber-300">
                  Zoho / SMTP schránka zatiaľ nie je vyplnená (nastavte ju v záložke 5. Cold Email &amp; Kampane Obcí).
                </span>
              )}
            </p>
            {data.settings.lastImapSyncError && (
              <p className="text-xs text-rose-300 mt-1">
                ⚠️ Posledná chyba Zoho IMAP: {data.settings.lastImapSyncError}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => postInboxAction("SYNC", { action: "SYNC_ZOHO" })}
              className="px-4 py-2.5 rounded-2xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-xs shadow-lg cursor-pointer transition disabled:opacity-60"
            >
              {busy === "SYNC" ? "⏳ Sťahujem zo Zoho..." : "🔄 Synchronizovať Zoho Inbox"}
            </button>
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className="px-4 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
            >
              🤖 Nastavenia AI odpovedí
            </button>
            <button
              type="button"
              onClick={() => setShowSimulator((v) => !v)}
              className="px-4 py-2.5 rounded-2xl bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 font-bold text-xs cursor-pointer"
            >
              🧪 Otestovať AI (Simulácia)
            </button>
          </div>
        </div>

        {/* 5 KPI KARIET AKO VO FRESHGAP */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="p-4 rounded-2xl bg-slate-950 border border-rose-500/30">
            <span className="text-[11px] font-bold text-rose-300 uppercase block">
              🚨 Na riešenie
            </span>
            <div className="text-2xl font-extrabold text-rose-400 mt-1">
              {data.counts.escalated}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-950 border border-emerald-500/30">
            <span className="text-[11px] font-bold text-emerald-300 uppercase block">
              🔥 Záujem obcí
            </span>
            <div className="text-2xl font-extrabold text-emerald-400 mt-1">
              {data.counts.hotLeads}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-950 border border-teal-500/30">
            <span className="text-[11px] font-bold text-teal-300 uppercase block">
              🤖 AI Odpísala
            </span>
            <div className="text-2xl font-extrabold text-teal-400 mt-1">
              {data.counts.autoReplied}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-950 border border-amber-500/30">
            <span className="text-[11px] font-bold text-amber-300 uppercase block">
              🛑 STOP / Šum
            </span>
            <div className="text-2xl font-extrabold text-amber-300 mt-1">
              {data.counts.ignoredOrStop}
            </div>
          </div>
          <div className="p-4 rounded-2xl bg-slate-950 border border-blue-500/30">
            <span className="text-[11px] font-bold text-blue-300 uppercase block">
              ✅ Vybavené
            </span>
            <div className="text-2xl font-extrabold text-blue-400 mt-1">
              {data.counts.resolved}
            </div>
          </div>
        </div>

        {/* PANEL NASTAVENÍ AI ODPOVEDÍ A ZOHO IMAP */}
        {showSettings && (
          <div className="p-5 rounded-2xl bg-slate-950 border border-teal-500/40 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-teal-300">
                  🤖 Nastavenie AI automatických odpovedí &amp; Zoho IMAP synchronizácie
                </h3>
                <p className="text-[11px] text-slate-400">
                  AI pozná celý cenník Festivo.sk (50 € / 0 € GDPR, 50 € AI Diagnostika, VZN a smernice 99 € – 249 €, Povodňový plán 399 €, KPSS 499 €, PHSR 799 €, Strážca revízií 50 €/mes.), neplatcovstvo DPH a ZVO do 50 000 €.
                </p>
              </div>
              <label className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-extrabold cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiAutoReplyEnabled}
                  onChange={(e) => setAiAutoReplyEnabled(e.target.checked)}
                  className="accent-teal-400"
                />
                <span className={aiAutoReplyEnabled ? "text-emerald-300" : "text-amber-300"}>
                  Zapnúť automatické odosielanie AI odpovedí
                </span>
              </label>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <label className="flex items-start gap-2 p-3 rounded-xl bg-slate-900 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoReplyFaq}
                  onChange={(e) => setAutoReplyFaq(e.target.checked)}
                  className="mt-0.5 accent-teal-400"
                />
                <span>
                  <strong className="text-white block">Auto-odpoveď na FAQ</strong>
                  <span className="text-[11px] text-slate-400">
                    Otázky na ceny, DPH, ZVO a formát dodania
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 p-3 rounded-xl bg-slate-900 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoAcknowledgeHotLead}
                  onChange={(e) => setAutoAcknowledgeHotLead(e.target.checked)}
                  className="mt-0.5 accent-teal-400"
                />
                <span>
                  <strong className="text-white block">Auto-potvrdiť Hot Lead</strong>
                  <span className="text-[11px] text-slate-400">
                    Hneď poďakuje obci a vypýta si IČO / dokumenty
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 p-3 rounded-xl bg-slate-900 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSyncOnCron}
                  onChange={(e) => setAutoSyncOnCron(e.target.checked)}
                  className="mt-0.5 accent-teal-400"
                />
                <span>
                  <strong className="text-white block">Auto-sync pri crone</strong>
                  <span className="text-[11px] text-slate-400">
                    Sťahuje Zoho poštu pred každým denným behom kampaní
                  </span>
                </span>
              </label>

              <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                <label className="block font-bold text-slate-300 mb-1">
                  Min. istota AI na auto-odpoveď (%)
                </label>
                <input
                  type="number"
                  min={50}
                  max={99}
                  value={minConfidence}
                  onChange={(e) => setMinConfidence(Number(e.target.value))}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-white font-bold"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-300 mb-1">
                  E-mail pre okamžité upozornenia na Hot Leady a eskalácie
                </label>
                <input
                  type="email"
                  value={alertFounderEmail}
                  onChange={(e) => setAlertFounderEmail(e.target.value)}
                  placeholder="napr. vas.osobny@gmail.com (voliteľné)"
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-300 mb-1">
                  Zoho IMAP Server (nechajte prázdne pre automatické Zoho EU port 993)
                </label>
                <input
                  type="text"
                  value={imapHost}
                  onChange={(e) => setImapHost(e.target.value)}
                  placeholder="imap.zoho.eu (alebo imappro.zoho.eu)"
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                />
              </div>
            </div>

            <div className="grid lg:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-300 mb-1">
                  Vlastné pokyny a tón pre AI asistenta
                </label>
                <textarea
                  rows={4}
                  value={customAiInstructions}
                  onChange={(e) => setCustomAiInstructions(e.target.value)}
                  className="w-full p-3 rounded-xl bg-slate-900 border border-slate-700 text-white"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-300 mb-1">
                  Podpis automaticky pripojený pod každú odpoveď
                </label>
                <textarea
                  rows={4}
                  value={replySignature}
                  onChange={(e) => setReplySignature(e.target.value)}
                  className="w-full p-3 rounded-xl bg-slate-900 border border-slate-700 text-white"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  postInboxAction("SAVE_SETTINGS", {
                    action: "SAVE_SETTINGS",
                    settings: {
                      imapHost,
                      autoSyncOnCron,
                      aiAutoReplyEnabled,
                      autoReplyFaq,
                      autoAcknowledgeHotLead,
                      minConfidenceForAutoReply: minConfidence,
                      alertFounderEmail,
                      customAiInstructions,
                      replySignature,
                    },
                  })
                }
                className="px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-xs cursor-pointer"
              >
                {busy === "SAVE_SETTINGS" ? "Ukladám..." : "💾 Uložiť nastavenia AI Inboxu"}
              </button>
            </div>
          </div>
        )}

        {/* SIMULÁTOR PRE DOLADENIE AI ODPOVEDÍ */}
        {showSimulator && (
          <div className="p-5 rounded-2xl bg-slate-950 border border-indigo-500/40 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-indigo-300">
                  🧪 Simulátor prichádzajúcej pošty (otestujte si reakciu AI bez odoslania e-mailu)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Skúste scenáre nižšie a skontrolujte návrh odpovede ešte pred zapnutím autopilota.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setSimFrom("starosta@obec-ukazka.sk");
                    setSimSubject("Cena VZN, DPH a verejné obstarávanie");
                    setSimBody(
                      "Dobrý deň, zaujíma nás cena za vypracovanie 2 interných smerníc a VZN. Ste platcom DPH? Dá sa to objednať priamo bez verejného obstarávania a v akom formáte dokumenty dostaneme?"
                    );
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-teal-300 font-bold cursor-pointer"
                >
                  Scenár 1: FAQ Ceny &amp; DPH
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSimFrom("primator@mesto-ukazka.sk");
                    setSimSubject("Máme záujem o AI Diagnostiku a PHSR");
                    setSimBody(
                      "Dobrý deň, na základe vášho e-mailu máme záujem o AI Diagnostiku obce aj GDPR kontrolu webu a chceli by sme cenovú ponuku aj na nový PHSR. Pošlite nám prosím postup objednávky."
                    );
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 font-bold cursor-pointer"
                >
                  Scenár 2: Záujem (Hot Lead)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSimFrom("urad@obec-ukazka.sk");
                    setSimSubject("Re: Kontrola VZN");
                    setSimBody("Dobrý deň, nemáme záujem, prosím nezasielajte nám ďalšie ponuky. Ďakujeme.");
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-bold cursor-pointer"
                >
                  Scenár 3: STOP / Nezáujem
                </button>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-300 mb-1">Odosielateľ (From)</label>
                <input
                  type="text"
                  value={simFrom}
                  onChange={(e) => setSimFrom(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-300 mb-1">Predmet</label>
                <input
                  type="text"
                  value={simSubject}
                  onChange={(e) => setSimSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                />
              </div>
            </div>
            <div className="text-xs">
              <label className="block font-bold text-slate-300 mb-1">Text prichádzajúceho e-mailu</label>
              <textarea
                rows={3}
                value={simBody}
                onChange={(e) => setSimBody(e.target.value)}
                className="w-full p-3 rounded-xl bg-slate-900 border border-slate-700 text-white"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  postInboxAction("SIMULATE", {
                    action: "SIMULATE_INBOUND",
                    from: simFrom,
                    subject: simSubject,
                    bodyText: simBody,
                  })
                }
                className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-extrabold text-xs cursor-pointer"
              >
                {busy === "SIMULATE" ? "Analyzujem..." : "🚀 Spustiť AI analýzu a vygenerovať návrh"}
              </button>
            </div>
          </div>
        )}
      </div>

      {notice && (
        <div
          className={`p-4 rounded-2xl border text-xs font-bold ${
            notice.type === "ok"
              ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-200"
              : "bg-rose-500/15 border-rose-500/40 text-rose-200"
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* FILTRE A VYHĽADÁVANIE */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2 text-xs font-extrabold">
          {(
            [
              ["ALL", `Všetky (${data.counts.total})`],
              ["ESCALATED", `🚨 Na vybavenie (${data.counts.escalated})`],
              ["HOT_MUNICIPAL_LEAD", `🔥 Záujem obcí (${data.counts.hotLeads})`],
              ["AUTO_REPLIED", `🤖 AI Odpísala (${data.counts.autoReplied})`],
              ["IGNORED_OR_STOP", `🛑 STOP / Šum (${data.counts.ignoredOrStop})`],
              ["RESOLVED", `✅ Vybavené (${data.counts.resolved})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3.5 py-2 rounded-xl cursor-pointer transition ${
                filter === key
                  ? "bg-teal-500 text-slate-950"
                  : "bg-slate-900 border border-slate-800 text-slate-300 hover:bg-slate-800"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Hľadať obec, e-mail alebo predmet..."
          className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white w-full lg:w-64"
        />
      </div>

      {/* ZOZNAM SPRÁV */}
      {visibleMessages.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-10 text-center text-sm text-slate-400 space-y-2">
          <div>V tomto pohľade zatiaľ nie sú žiadne prijaté e-maily.</div>
          <div className="text-xs text-slate-500">
            Kliknite na <strong>„🔄 Synchronizovať Zoho Inbox“</strong> pre stiahnutie správ zo Zoho Mailu alebo na <strong>„🧪 Otestovať AI (Simulácia)“</strong> pre vyskúšanie automatických odpovedí.
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleMessages.map((msg: FestivoInboxMessage) => (
            <div
              key={msg.id}
              className="bg-slate-900 border border-slate-800 rounded-3xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${badgeStyle(
                        msg.category,
                        msg.status,
                        msg.isBounce
                      )}`}
                    >
                      {categoryLabel(msg.category, msg.isBounce)} •{" "}
                      {statusLabel(msg.status, msg.isBounce)}
                    </span>
                    {msg.isBounce &&
                      msg.bouncedRecipients &&
                      msg.bouncedRecipients.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-mono font-bold">
                          {msg.bouncedRecipients.join(", ")}
                        </span>
                      )}
                    <span className="text-[11px] font-bold text-slate-400">
                      Istota AI: {msg.confidence}%
                    </span>
                    {msg.matchedMunicipalityName && (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 text-[10px] font-bold">
                        🏛️ {msg.matchedMunicipalityName}
                      </span>
                    )}
                    {msg.isSimulated && (
                      <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-600 text-slate-300 text-[10px] font-bold">
                        🧪 Simulácia
                      </span>
                    )}
                    <span className="text-[11px] text-slate-500">
                      {new Date(msg.receivedAt || msg.createdAt).toLocaleString("sk-SK")}
                    </span>
                  </div>

                  <h2 className="text-base font-extrabold text-white">{msg.subject}</h2>
                  <p className="text-xs text-slate-400">
                    Od:{" "}
                    <strong className="text-slate-200">
                      {msg.senderName
                        ? `${msg.senderName} <${msg.senderEmail}>`
                        : msg.senderEmail}
                    </strong>
                    {msg.recipientEmail ? ` → ${msg.recipientEmail}` : ""}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {msg.status !== "RESOLVED" && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        postInboxAction(`RES_${msg.id}`, {
                          action: "MARK_STATUS",
                          id: msg.id,
                          status: "RESOLVED",
                        })
                      }
                      className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                    >
                      ✓ Vybavené
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      postInboxAction(`DEL_${msg.id}`, {
                        action: "DELETE_MESSAGE",
                        id: msg.id,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-900/50 text-rose-300 text-xs font-bold cursor-pointer"
                    title="Vymazať z Inboxu"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* AI ZHRNUTIE */}
              {msg.aiSummary && (
                <div className="bg-slate-950 border-l-4 border-teal-400 px-4 py-2.5 rounded-r-xl text-xs text-slate-200">
                  <strong className="text-teal-300">AI Zhrnutie:</strong> {msg.aiSummary}
                </div>
              )}

              {/* PRÍLOHY */}
              {msg.attachments && msg.attachments.length > 0 && (
                <div className="flex flex-wrap gap-2 text-[11px]">
                  {msg.attachments.map((att, idx) => (
                    <span
                      key={idx}
                      className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 text-slate-300"
                    >
                      📎 {att.filename} ({Math.max(1, Math.round(att.sizeApprox / 1024))} KB)
                    </span>
                  ))}
                </div>
              )}

              {/* TEXT PRIJATÉHO E-MAILU */}
              {msg.bodyText && (
                <details className="bg-slate-950 border border-slate-800 rounded-2xl p-3.5 text-xs text-slate-300">
                  <summary className="font-bold cursor-pointer text-slate-300 hover:text-white">
                    📩 Zobraziť celý text prijatého e-mailu
                  </summary>
                  <pre className="whitespace-pre-wrap font-sans mt-2.5 text-slate-300 leading-relaxed">
                    {msg.bodyText}
                  </pre>
                </details>
              )}

              {/* ODOSLANÁ ODPOVEĎ */}
              {msg.aiReplySent && (
                <div className="bg-emerald-950/30 border border-emerald-500/30 rounded-2xl p-4 text-xs text-emerald-100">
                  <strong className="block text-emerald-300 mb-1.5">
                    ✅ Odoslaná odpoveď ({msg.status === "AUTO_REPLIED" ? "automaticky AI" : "manuálne zo Štúdia"}):
                  </strong>
                  <pre className="whitespace-pre-wrap font-sans leading-relaxed">
                    {msg.aiReplySent}
                  </pre>
                </div>
              )}

              {/* EDITOVATEĽNÝ NÁVRH ODPOVEDE */}
              {!msg.aiReplySent &&
                msg.category !== "IGNORE_NOISE" &&
                msg.category !== "UNSUBSCRIBE_STOP" && (
                  <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-extrabold text-amber-300">
                        ✍️ Navrhnutá odpoveď AI (môžete upraviť a odoslať jedným klikom cez Zoho):
                      </label>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          postInboxAction(
                            `REGEN_${msg.id}`,
                            { action: "REGENERATE_DRAFT", id: msg.id },
                            msg.id
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 hover:bg-slate-800 text-[11px] font-bold text-slate-200 cursor-pointer"
                      >
                        🔄 Pregenerovať návrh AI
                      </button>
                    </div>

                    <input
                      type="text"
                      value={draftSubjects[msg.id] ?? msg.aiDraftSubject}
                      onChange={(e) =>
                        setDraftSubjects((prev) => ({
                          ...prev,
                          [msg.id]: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
                    />

                    <textarea
                      rows={6}
                      value={draftReplies[msg.id] ?? msg.aiDraftReply}
                      onChange={(e) =>
                        setDraftReplies((prev) => ({
                          ...prev,
                          [msg.id]: e.target.value,
                        }))
                      }
                      className="w-full p-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 leading-relaxed"
                    />

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={
                          busy !== null ||
                          !(draftReplies[msg.id] ?? msg.aiDraftReply ?? "").trim()
                        }
                        onClick={() =>
                          postInboxAction(`SEND_${msg.id}`, {
                            action: "SEND_REPLY",
                            id: msg.id,
                            replySubject:
                              draftSubjects[msg.id] ?? msg.aiDraftSubject,
                            replyText: draftReplies[msg.id] ?? msg.aiDraftReply,
                          })
                        }
                        className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs cursor-pointer transition disabled:opacity-50"
                      >
                        {busy === `SEND_${msg.id}`
                          ? "⏳ Odosielam..."
                          : "✉️ Odoslať odpoveď cez Zoho & vyriešiť"}
                      </button>
                      {msg.isSimulated && (
                        <span className="text-[11px] text-slate-400">
                          Pozn.: Pri reálnom e-maile sa odošle na {msg.senderEmail}.
                        </span>
                      )}
                    </div>
                  </div>
                )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
