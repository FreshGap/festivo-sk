"use client";

import React, { useState, useEffect, useCallback } from "react";
import type {
  SafeOutreachStateForClient,
  OutreachCampaign,
} from "@/lib/festivoOutreach";
import { getMunicipalitySizeInfo } from "@/lib/municipalPopulation";

function previewSpintaxClient(
  template: string,
  vars: { obec: string; oslovenie: string; web: string }
): string {
  let out = String(template || "")
    .replace(/\{\{\s*obec\s*\}\}/gi, vars.obec)
    .replace(/\{\{\s*oslovenie\s*\}\}/gi, vars.oslovenie)
    .replace(/\{\{\s*web\s*\}\}/gi, vars.web);

  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    out = out.replace(/\{\{\s*RANDOM\s*\|([^{}]+)\}\}/gi, (_, inner: string) => {
      changed = true;
      const opts = inner
        .split("|")
        .map((s) => s.trim())
        .filter(Boolean);
      return opts.length ? opts[Math.floor(Math.random() * opts.length)] : "";
    });
    out = out.replace(/(?<!\{)\{([^{}|]+\|[^{}]+)\}(?!\})/g, (_, inner: string) => {
      changed = true;
      const opts = inner
        .split("|")
        .map((s) => s.trim())
        .filter(Boolean);
      return opts.length ? opts[Math.floor(Math.random() * opts.length)] : "";
    });
    if (!changed) break;
  }
  return out;
}

function isPartnerBlockedClient(
  contact: { municipalityName?: string; email?: string; websiteUrl?: string },
  settings: { blockPartnerTrstin: boolean; blockPartnerSmolenice: boolean }
): "trstin" | "smolenice" | null {
  const haystack = `${contact.municipalityName || ""} ${contact.email || ""} ${contact.websiteUrl || ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (settings.blockPartnerTrstin && /\btrstin\b|trstin\.sk|@trstin/.test(haystack)) {
    return "trstin";
  }
  if (settings.blockPartnerSmolenice && /smolenic/.test(haystack)) {
    return "smolenice";
  }
  return null;
}

export default function StudioOutreachPanel() {
  const [data, setData] = useState<SafeOutreachStateForClient | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Campaign Editor State
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>("");
  const [campName, setCampName] = useState("");
  const [campSubject, setCampSubject] = useState("");
  const [campBody, setCampBody] = useState("");
  const [previewSeed, setPreviewSeed] = useState(0);

  // Daily Limit & Schedule Form
  const [dailyLimitInput, setDailyLimitInput] = useState(20);
  const [minGapInput, setMinGapInput] = useState(5);
  const [hoursStartInput, setHoursStartInput] = useState(8);
  const [hoursEndInput, setHoursEndInput] = useState(16);
  const [onlyWorkdaysInput, setOnlyWorkdaysInput] = useState(true);
  const [allowSaturdayInput, setAllowSaturdayInput] = useState(true);
  const [deferOver5000Input, setDeferOver5000Input] = useState(true);

  // Mailbox Config Form
  const [showMailboxConfig, setShowMailboxConfig] = useState(false);
  const [mbProvider, setMbProvider] = useState<"smtp" | "resend">("smtp");
  const [mbFromEmail, setMbFromEmail] = useState("");
  const [mbDisplayName, setMbDisplayName] = useState("Festivo.sk pre Samosprávy");
  const [mbReplyTo, setMbReplyTo] = useState("");
  const [mbHost, setMbHost] = useState("smtp.zoho.eu");
  const [mbPort, setMbPort] = useState(465);
  const [mbUser, setMbUser] = useState("");
  const [mbPass, setMbPass] = useState("");
  const [testRecipient, setTestRecipient] = useState("");

  // Contacts Import & Harvester
  const [contactToolTab, setContactToolTab] = useState<"harvest" | "csv" | "manual">("harvest");
  const [harvestUrlsText, setHarvestUrlsText] = useState("");
  const [harvestResults, setHarvestResults] = useState<
    Array<{
      url: string;
      municipalityName: string;
      emails: string[];
      emailType?: "starosta" | "vseobecny" | "none";
      error?: string;
    }>
  >([]);
  const [csvImportText, setCsvImportText] = useState("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [manObec, setManObec] = useState("");
  const [manEmail, setManEmail] = useState("");
  const [manSalutation, setManSalutation] = useState("Vážený pán starosta / pani starostka");
  const [manWeb, setManWeb] = useState("");

  // List Filter Tab
  const [listView, setListView] = useState<"waiting" | "sent_in_campaign" | "all_db">("waiting");
  const [searchQuery, setSearchQuery] = useState("");
  const [visibleLimit, setVisibleLimit] = useState(100);

  useEffect(() => {
    setVisibleLimit(100);
  }, [listView, searchQuery]);

  const syncFromServerState = useCallback(
    (st: SafeOutreachStateForClient, keepSelectedCampId?: string) => {
      setData(st);
      setDailyLimitInput(st.settings.dailyLimit);
      setMinGapInput(Math.max(5, Number(st.settings.minMinutesBetweenEmails) || 5));
      setHoursStartInput(st.settings.activeHoursStart);
      setHoursEndInput(st.settings.activeHoursEnd);
      setOnlyWorkdaysInput(st.settings.onlyWorkingDays);
      setAllowSaturdayInput(st.settings.allowSaturday !== false);
      setDeferOver5000Input(st.settings.deferLargeMunicipalitiesOver5000 !== false);

      setMbProvider(st.mailbox.provider);
      setMbFromEmail(st.mailbox.fromEmail);
      setMbDisplayName(st.mailbox.displayName);
      setMbReplyTo(st.mailbox.replyTo);
      setMbHost(st.mailbox.smtpHost);
      setMbPort(st.mailbox.smtpPort);
      setMbUser(st.mailbox.smtpUser);
      if (!st.mailbox.fromEmail) {
        setShowMailboxConfig(true);
      }

      const targetId =
        keepSelectedCampId && st.campaigns.some((c) => c.id === keepSelectedCampId)
          ? keepSelectedCampId
          : st.settings.activeCampaignId || st.campaigns[0]?.id || "";

      setSelectedCampaignId(targetId);
      const activeCamp = st.campaigns.find((c) => c.id === targetId) || st.campaigns[0];
      if (activeCamp) {
        setCampName(activeCamp.name);
        setCampSubject(activeCamp.subjectSpintax);
        setCampBody(activeCamp.bodySpintax);
      }
    },
    []
  );

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/outreach");
      const json = await res.json();
      if (res.ok && json.state) {
        syncFromServerState(json.state);
      }
    } catch {
      setNotice({ type: "err", text: "Nepodarilo sa načítať dáta kampaní." });
    } finally {
      setLoading(false);
    }
  }, [syncFromServerState]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  // Ak je zapnutý Autopilot a odosielanie nie je pozastavené, každých 5 minút v otvorenom Štúdiu skontroluj odoslanie 1 e-mailu
  useEffect(() => {
    if (!data?.settings.autopilotEnabled || data?.settings.sendingPaused) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch("/api/outreach", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "SEND_BATCH",
            maxBatchSize: 1,
            forceIgnoreSchedule: false,
          }),
        });
        const json = await res.json();
        if (json.state) {
          setData(json.state);
        }
      } catch {
        // tichý tick
      }
    }, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [data?.settings.autopilotEnabled, data?.settings.sendingPaused]);

  const selectCampaign = async (campId: string) => {
    setSelectedCampaignId(campId);
    const found: OutreachCampaign | undefined = data?.campaigns.find((c) => c.id === campId);
    if (found) {
      setCampName(found.name);
      setCampSubject(found.subjectSpintax);
      setCampBody(found.bodySpintax);
    }
    // Ulož ako aktívnu kampaň
    const res = await fetch("/api/outreach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "SAVE_SETTINGS",
        settings: { activeCampaignId: campId },
      }),
    });
    const json = await res.json();
    if (json.state) setData(json.state);
  };

  const postAction = async (
    actionKey: string,
    payload: Record<string, unknown>,
    keepCampId?: string
  ) => {
    setBusy(actionKey);
    setNotice(null);
    try {
      const res = await fetch("/api/outreach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json.state) {
        syncFromServerState(json.state, keepCampId ?? selectedCampaignId);
      }
      if (!res.ok || json.ok === false) {
        setNotice({
          type: "err",
          text: json.error || json.skippedReason || json.message || "Akcia sa nepodarila.",
        });
      } else {
        if (json.harvested) {
          setHarvestResults(json.harvested);
        }
        if (json.sentCount !== undefined) {
          setNotice({
            type: json.failedCount > 0 && json.sentCount === 0 ? "err" : "ok",
            text:
              json.skippedReason ||
              `Odoslaných ${json.sentCount} e-mailov (zlyhalo: ${json.failedCount}). V tejto kampani zostáva osloviť ${json.remainingInCampaign} obcí.`,
          });
        } else if (json.message) {
          setNotice({ type: "ok", text: json.message });
        }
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

  const handleImportFileUpload = async () => {
    if (!uploadFile) return;
    setBusy("IMPORT_FILE");
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append("file", uploadFile);
      const res = await fetch("/api/outreach/import-file", {
        method: "POST",
        body: formData,
      });
      const json = await res.json();
      if (json.state) {
        syncFromServerState(json.state, selectedCampaignId);
      }
      if (!res.ok || json.ok === false) {
        setNotice({
          type: "err",
          text: json.error || "Súbor sa nepodarilo naimportovať.",
        });
      } else {
        setNotice({
          type: "ok",
          text: json.message || "Kontakty zo súboru boli naimportované.",
        });
        setUploadFile(null);
      }
    } catch (e: unknown) {
      setNotice({
        type: "err",
        text: e instanceof Error ? e.message : "Chyba pri nahrávaní súboru.",
      });
    } finally {
      setBusy(null);
    }
  };

  const handleCreateNewCampaign = () => {
    const num = (data?.campaigns.length || 0) + 1;
    postAction(
      "NEW_CAMP",
      {
        action: "SAVE_CAMPAIGN",
        campaign: {
          name: `Kampaň ${num}: Nová ponuka pre obce`,
          subjectSpintax: "{Nová ponuka pre samosprávu|Informácia pre obecný úrad} – {{obec}}",
          bodySpintax: `{{oslovenie}},\n\n{dovoľte mi krátko Vás osloviť s novou službou pre samosprávy|radi by sme Vám predstavili novinku pre obecné úrady} v rámci projektu FESTIVO.SK (https://festivo.sk).\n\n[Sem napíš text novej ponuky pre {{obec}}...]\n\nS úctou,\nTím FESTIVO.SK\nhttps://festivo.sk\n(Ak si neželáte dostávať správy, odpíšte prosím STOP.)`,
        },
      },
      "" // prepne na novovytvorenú kampaň
    );
  };

  if (loading || !data) {
    return (
      <div className="p-10 rounded-3xl bg-slate-900 border border-slate-800 text-center text-slate-400 text-sm">
        ⏳ Načítavam systém kampaní a databázu obcí...
      </div>
    );
  }

  // Výpočet štatistík pre aktuálne vybranú kampaň
  const sentRecordsInCampaign = data.sends.filter(
    (s) =>
      s.campaignId === selectedCampaignId && (s.status === "SENT" || s.status === "BOUNCED")
  );
  const sentEmailsInCampaignSet = new Set(
    sentRecordsInCampaign.map((s) => s.email.toLowerCase())
  );

  const rawWaitingContactsInCampaign = data.contacts.filter(
    (c) =>
      !c.unsubscribed &&
      !sentEmailsInCampaignSet.has(c.email.toLowerCase()) &&
      isPartnerBlockedClient(c, data.settings) === null
  );

  const deferOver5000Active = data.settings.deferLargeMunicipalitiesOver5000 !== false;
  const waitingUpTo5000 = rawWaitingContactsInCampaign.filter(
    (c) => !getMunicipalitySizeInfo(c).isOver5000
  );
  const waitingOver5000 = rawWaitingContactsInCampaign
    .map((contact) => ({ contact, info: getMunicipalitySizeInfo(contact) }))
    .filter((x) => x.info.isOver5000)
    .sort(
      (a, b) =>
        (a.info.population ?? Number.MAX_SAFE_INTEGER) -
        (b.info.population ?? Number.MAX_SAFE_INTEGER)
    )
    .map((x) => x.contact);

  const waitingContactsInCampaign = deferOver5000Active
    ? [...waitingUpTo5000, ...waitingOver5000]
    : rawWaitingContactsInCampaign;

  // Počet kampaní, v ktorých bola daná obec celkovo oslovená
  const campaignCountByEmail = new Map<string, number>();
  for (const s of data.sends) {
    if (s.status !== "SENT") continue;
    const key = s.email.toLowerCase();
    campaignCountByEmail.set(key, (campaignCountByEmail.get(key) || 0) + 1);
  }

  const sampleContact = waitingContactsInCampaign[0] ||
    data.contacts[0] || {
      municipalityName: "Obec Trstín",
      salutation: "Vážený pán starosta / pani starostka",
      websiteUrl: "www.trstin.sk",
    };

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _seed = previewSeed;
  const renderedPreviewSubject = previewSpintaxClient(campSubject, {
    obec: sampleContact.municipalityName,
    oslovenie: sampleContact.salutation,
    web: sampleContact.websiteUrl || "Vášho webu",
  });
  const renderedPreviewBody = previewSpintaxClient(campBody, {
    obec: sampleContact.municipalityName,
    oslovenie: sampleContact.salutation,
    web: sampleContact.websiteUrl || "Vášho webu",
  });

  const q = searchQuery.trim().toLowerCase();

  return (
    <div className="space-y-6">
      {/* 1. HLAVNÝ OVLÁDACÍ PANEL: PAUZA, DENNÝ LIMIT A KVÓTA */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-mono uppercase text-teal-400 font-bold">
                Cold Email &amp; Kampane pre Samosprávy (Zoho SMTP / Resend)
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                  data.settings.sendingPaused
                    ? "bg-amber-500/20 text-amber-300 border border-amber-400/40"
                    : "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
                }`}
              >
                {data.settings.sendingPaused
                  ? "⏸️ ODOSIELANIE POZASTAVENÉ"
                  : "▶️ ODOSIELANIE POVOLENÉ"}
              </span>
            </div>
            <h1 className="text-xl font-extrabold text-white mt-1">
              Správa kampaní, 1-krokový Spintax a história oslovených obcí
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">{data.scheduleNote}</p>
            <p className="text-[11px] text-teal-300/90 mt-1 font-semibold">
              Režim: {data.settings.allowSaturday !== false ? "Po–So" : "Po–Pi"} (max.{" "}
              {data.settings.dailyLimit}/deň ={" "}
              {data.settings.dailyLimit * (data.settings.allowSaturday !== false ? 6 : 5)}/týždeň) •
              ⏱️ Drip: po 1 e-maile s rozostupom min.{" "}
              {Math.max(5, Number(data.settings.minMinutesBetweenEmails) || 5)} min. •
              🎄 Sviatky 24.–26. 12. a 1. 1. blokované •{" "}
              {deferOver5000Active
                ? `🏘️ Najprv obce do 5 000 obyv. (${waitingUpTo5000.length}), nad 5 000 obyv. (${waitingOver5000.length}) idú na koniec`
                : "Všetky veľkosti obcí v poradí databázy"}
            </p>
            <p className="text-[11px] mt-1 font-semibold">
              {data.settings.lastCronTickAt ? (
                <span className="text-emerald-300">
                  🟢 Posledný tik cron-job.org:{" "}
                  {new Date(data.settings.lastCronTickAt).toLocaleString("sk-SK", {
                    timeZone: "Europe/Bratislava",
                  })}{" "}
                  {data.settings.lastCronTickSummary ? `– ${data.settings.lastCronTickSummary}` : ""}
                </span>
              ) : (
                <span className="text-amber-300">
                  🟡 Čaká na prvý tik z cron-job.org (nastavenie nájdeš nižšie pod tlačidlom odoslania)
                </span>
              )}
            </p>
          </div>

          {/* HLAVNÝ VYPÍNAČ (STOP PRI VEĽA OBJEDNÁVKACH) */}
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                postAction("TOGGLE_PAUSE", {
                  action: "SAVE_SETTINGS",
                  settings: data.settings.sendingPaused
                    ? { sendingPaused: false, autopilotEnabled: true }
                    : { sendingPaused: true },
                })
              }
              className={`px-5 py-3 rounded-2xl font-extrabold text-xs shadow-lg cursor-pointer transition ${
                data.settings.sendingPaused
                  ? "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                  : "bg-rose-500 hover:bg-rose-400 text-white"
              }`}
            >
              {data.settings.sendingPaused
                ? "▶️ Spustiť / Povoliť automatické odosielanie"
                : "⏸️ Zastaviť odosielanie (veľa objednávok)"}
            </button>

            <button
              type="button"
              onClick={() => setShowMailboxConfig((v) => !v)}
              className="px-4 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
            >
              ⚙️ Zoho / SMTP schránka{" "}
              {data.mailbox.fromEmail ? `(${data.mailbox.fromEmail})` : "(nenastavená)"}
            </button>
          </div>
        </div>

        {/* METRIKY A NASTAVENIE DENNÉHO LIMITU */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
            <span className="text-[11px] text-slate-400 block">
              Dnes odoslané ({data.todayBratislava})
            </span>
            <div className="text-2xl font-extrabold text-white mt-0.5">
              {data.sentTodayCount}{" "}
              <span className="text-sm font-normal text-slate-400">
                / {data.settings.dailyLimit} (denný limit)
              </span>
            </div>
            <span className="text-[11px] text-teal-400 font-semibold">
              Zostávajúca dnešná kvóta: {data.remainingToday} e-mailov
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
            <span className="text-[11px] text-slate-400 block">Databáza vyťažených obcí</span>
            <div className="text-2xl font-extrabold text-white mt-0.5">
              {data.contacts.length}{" "}
              <span className="text-xs font-normal text-slate-400">kontaktov</span>
            </div>
            <span className="text-[11px] text-slate-400">
              Pripravené aj pre budúce kampane
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800">
            <span className="text-[11px] text-slate-400 block">Stav vybranej kampane</span>
            <div className="text-2xl font-extrabold text-amber-400 mt-0.5">
              {sentRecordsInCampaign.length} oslovených
            </div>
            <span className="text-[11px] text-emerald-400 font-semibold">
              Čaká v tejto kampani: {waitingContactsInCampaign.length} obcí
            </span>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-bold text-slate-300">
                Denný limit e-mailov:
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={dailyLimitInput}
                onChange={(e) => setDailyLimitInput(Number(e.target.value))}
                className="w-20 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs font-extrabold text-white text-center"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-bold text-slate-300">
                Min. rozostup (min.):
              </label>
              <input
                type="number"
                min={5}
                max={120}
                value={minGapInput}
                onChange={(e) => setMinGapInput(Math.max(5, Number(e.target.value) || 5))}
                className="w-20 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs font-extrabold text-white text-center"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={data.settings.autopilotEnabled}
                  onChange={(e) =>
                    postAction("SAVE_AUTOPILOT", {
                      action: "SAVE_SETTINGS",
                      settings: { autopilotEnabled: e.target.checked },
                    })
                  }
                  className="accent-teal-400"
                />
                <span>
                  Autopilot ({allowSaturdayInput ? "Po–So" : "Po–Pi"} {hoursStartInput}–{hoursEndInput}h)
                </span>
              </label>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  postAction("SAVE_LIMIT", {
                    action: "SAVE_SETTINGS",
                    settings: {
                      dailyLimit: dailyLimitInput,
                      minMinutesBetweenEmails: Math.max(5, minGapInput),
                      activeHoursStart: hoursStartInput,
                      activeHoursEnd: hoursEndInput,
                      onlyWorkingDays: onlyWorkdaysInput,
                      allowSaturday: allowSaturdayInput,
                      deferLargeMunicipalitiesOver5000: deferOver5000Input,
                    },
                  })
                }
                className="px-2.5 py-1 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-[11px] cursor-pointer"
              >
                Uložiť limit
              </button>
            </div>
            <div className="flex flex-col gap-1 pt-1 border-t border-slate-800/80 text-[10px]">
              <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowSaturdayInput}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAllowSaturdayInput(checked);
                    postAction("SAVE_SAT", {
                      action: "SAVE_SETTINGS",
                      settings: { allowSaturday: checked },
                    });
                  }}
                  className="accent-teal-400"
                />
                <span>Sobota povolená (Po–So • do {dailyLimitInput * 6}/týždeň)</span>
              </label>
              <label className="flex items-center gap-1.5 text-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deferOver5000Input}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setDeferOver5000Input(checked);
                    postAction("SAVE_DEFER_5000", {
                      action: "SAVE_SETTINGS",
                      settings: { deferLargeMunicipalitiesOver5000: checked },
                    });
                  }}
                  className="accent-amber-400"
                />
                <span>Obce/mestá &gt; 5 000 obyv. až na koniec</span>
              </label>
            </div>
          </div>
        </div>

        {/* OCHRANA PARTNERSKÝCH OBCÍ (TRSTÍN & SMOLENICE) */}
        <div className="p-4 rounded-2xl bg-slate-950 border border-amber-500/30 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-extrabold text-amber-300">
              🤝 Ochrana partnerských obcí (priama spolupráca)
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Keď je obec zakázaná, automat jej nikdy nepošle kampaňový e-mail (ani po opätovnom importe CSV/XLSX/URL).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                postAction("TOGGLE_TRSTIN", {
                  action: "SAVE_SETTINGS",
                  settings: { blockPartnerTrstin: !data.settings.blockPartnerTrstin },
                })
              }
              className={`px-3.5 py-2 rounded-xl font-extrabold text-xs border cursor-pointer transition ${
                data.settings.blockPartnerTrstin
                  ? "bg-rose-500/15 border-rose-500/50 text-rose-200 hover:bg-rose-500/25"
                  : "bg-emerald-500/15 border-emerald-500/50 text-emerald-200 hover:bg-emerald-500/25"
              }`}
            >
              {data.settings.blockPartnerTrstin
                ? "🚫 Obec Trstín: ZAKÁZANÉ kontaktovať"
                : "✅ Obec Trstín: POVOLENÉ kontaktovať"}
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                postAction("TOGGLE_SMOLENICE", {
                  action: "SAVE_SETTINGS",
                  settings: { blockPartnerSmolenice: !data.settings.blockPartnerSmolenice },
                })
              }
              className={`px-3.5 py-2 rounded-xl font-extrabold text-xs border cursor-pointer transition ${
                data.settings.blockPartnerSmolenice
                  ? "bg-rose-500/15 border-rose-500/50 text-rose-200 hover:bg-rose-500/25"
                  : "bg-emerald-500/15 border-emerald-500/50 text-emerald-200 hover:bg-emerald-500/25"
              }`}
            >
              {data.settings.blockPartnerSmolenice
                ? "🚫 Obec Smolenice: ZAKÁZANÉ kontaktovať"
                : "✅ Obec Smolenice: POVOLENÉ kontaktovať"}
            </button>
          </div>
        </div>

        {/* NASTAVENIE ZOHO MAIL / SMTP SCHRÁNKY */}
        {showMailboxConfig && (
          <div className="p-5 rounded-2xl bg-slate-950 border border-teal-500/40 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-teal-300">
                  ⚙️ Nastavenie odosielacieho e-mailu (Zoho Mail EU / vlastné SMTP)
                </h3>
                <p className="text-[11px] text-slate-400">
                  Pre Zoho Mail (EÚ účet) použi server <strong>smtp.zoho.eu</strong> (alebo{" "}
                  <strong>smtppro.zoho.eu</strong> pre vlastnú doménu), port <strong>465</strong> a
                  ak máš zapnuté 2FA, vygeneruj si v Zoho <em>App Password (heslo aplikácie)</em>.
                </p>
              </div>
              <select
                value={mbProvider}
                onChange={(e) => setMbProvider(e.target.value as "smtp" | "resend")}
                className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white"
              >
                <option value="smtp">Zoho Mail / Vlastné SMTP (odporúčané)</option>
                <option value="resend">Resend API (.env.local)</option>
              </select>
            </div>

            <div className="grid sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-300 mb-1">
                  Odosielací e-mail (napr. info@festivo.sk) *
                </label>
                <input
                  type="email"
                  value={mbFromEmail}
                  onChange={(e) => {
                    setMbFromEmail(e.target.value);
                    if (!mbUser) setMbUser(e.target.value);
                  }}
                  placeholder="info@festivo.sk"
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-300 mb-1">
                  Zobrazované meno odosielateľa
                </label>
                <input
                  type="text"
                  value={mbDisplayName}
                  onChange={(e) => setMbDisplayName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-300 mb-1">
                  Reply-To (kam chodia odpovede starostov)
                </label>
                <input
                  type="email"
                  value={mbReplyTo}
                  onChange={(e) => setMbReplyTo(e.target.value)}
                  placeholder="nechaj prázdne = rovnaký e-mail"
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                />
              </div>
            </div>

            {mbProvider === "smtp" && (
              <div className="grid sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">SMTP Server</label>
                  <input
                    type="text"
                    value={mbHost}
                    onChange={(e) => setMbHost(e.target.value)}
                    placeholder="smtp.zoho.eu"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Port (465 = SSL)</label>
                  <input
                    type="number"
                    value={mbPort}
                    onChange={(e) => setMbPort(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">
                    SMTP prihlasovací e-mail
                  </label>
                  <input
                    type="text"
                    value={mbUser}
                    onChange={(e) => setMbUser(e.target.value)}
                    placeholder="info@festivo.sk"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-300 mb-1">
                    SMTP Heslo / App Password{" "}
                    {data.mailbox.hasPassword && (
                      <span className="text-emerald-400">(uložené ✓)</span>
                    )}
                  </label>
                  <input
                    type="password"
                    value={mbPass}
                    onChange={(e) => setMbPass(e.target.value)}
                    placeholder={
                      data.mailbox.hasPassword
                        ? "•••••••• (nechaj prázdne ak nemeníš)"
                        : "Zadaj heslo zo Zoho"
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-white"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  postAction("SAVE_MB", {
                    action: "SAVE_MAILBOX",
                    mailbox: {
                      provider: mbProvider,
                      fromEmail: mbFromEmail,
                      displayName: mbDisplayName,
                      replyTo: mbReplyTo,
                      smtpHost: mbHost,
                      smtpPort: mbPort,
                      smtpSecure: mbPort === 465,
                      smtpUser: mbUser || mbFromEmail,
                      smtpPass: mbPass,
                    },
                  });
                  setMbPass("");
                }}
                className="px-4 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-xs cursor-pointer"
              >
                💾 Uložiť nastavenia schránky
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="email"
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                  placeholder="tvoj.sukromny@email.sk (na test)"
                  className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white w-60"
                />
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    postAction("TEST_MB", {
                      action: "TEST_MAILBOX",
                      testRecipient,
                    })
                  }
                  className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs cursor-pointer"
                >
                  {busy === "TEST_MB" ? "⏳ Overujem SMTP..." : "📨 Overiť spojenie & Poslať test"}
                </button>
              </div>
            </div>
          </div>
        )}

        {notice && (
          <div
            className={`p-3.5 rounded-2xl text-xs font-bold border ${
              notice.type === "ok"
                ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-200"
                : "bg-rose-500/15 border-rose-400/40 text-rose-200"
            }`}
          >
            {notice.type === "ok" ? "✅ " : "⚠️ "}
            {notice.text}
          </div>
        )}
      </div>

      {/* 2. DVOJSTĹPCOVÉ PRACOVISKO: KAMPANE + 1-KROKOVÝ SPINTAX VĽAVO | KONTAKTY A HISTÓRIA VPRAVO */}
      <div className="grid lg:grid-cols-12 gap-8">
        {/* LEFT COLUMN: CAMPAIGN SELECTOR & 1-STEP SPINTAX EDITOR */}
        <div className="lg:col-span-6 space-y-6">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
                1. Výber kampane a 1-krokový Spintax e-mailu
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={handleCreateNewCampaign}
                  className="px-3 py-1.5 rounded-xl bg-teal-500/20 hover:bg-teal-500/30 border border-teal-500/40 text-teal-300 text-xs font-extrabold cursor-pointer"
                >
                  + Nová kampaň
                </button>
                {data.campaigns.length > 1 && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() =>
                      postAction("DEL_CAMP", {
                        action: "DELETE_CAMPAIGN",
                        campaignId: selectedCampaignId,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-900/50 text-slate-400 hover:text-rose-300 text-xs font-bold cursor-pointer"
                    title="Odstrániť túto kampaň"
                  >
                    🗑️
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-400 mb-1">
                Aktívna kampaň (každá kampaň má vlastný zoznam už oslovených obcí):
              </label>
              <select
                value={selectedCampaignId}
                onChange={(e) => selectCampaign(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-amber-400/50 text-xs font-extrabold text-white"
              >
                {data.campaigns.map((c) => {
                  const sentInC = data.sends.filter(
                    (s) =>
                      s.campaignId === c.id && (s.status === "SENT" || s.status === "BOUNCED")
                  ).length;
                  return (
                    <option key={c.id} value={c.id}>
                      {c.name} ({sentInC} oslovených)
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-400 mb-1">
                Názov kampane (pre tvoju evidenciu):
              </label>
              <input
                type="text"
                value={campName}
                onChange={(e) => setCampName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white"
              />
            </div>

            <div className="p-3 rounded-xl bg-slate-950/90 border border-slate-800 text-[11px] text-slate-300 space-y-1">
              <div className="font-bold text-teal-300">
                💡 Ako písať 1-krokový Spintax a premenné:
              </div>
              <div>
                • Premenné obce:{" "}
                <code className="text-amber-300 font-mono">{"{{obec}}"}</code> (názov obce),{" "}
                <code className="text-amber-300 font-mono">{"{{oslovenie}}"}</code> (oslovenie
                starostu), <code className="text-amber-300 font-mono">{"{{web}}"}</code> (web obce).
              </div>
              <div>
                • Spintax variácie:{" "}
                <code className="text-amber-300 font-mono">
                  {"{Kontrola VZN|Prehľad povinností}"}
                </code>{" "}
                – systém pri každej obci náhodne vyberie jednu z možností oddelených zvislou čiarou{" "}
                <code>|</code>.
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Predmet e-mailu (podporuje spintax aj {"{{obec}}"}):
              </label>
              <input
                type="text"
                value={campSubject}
                onChange={(e) => setCampSubject(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-medium"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Text e-mailu (1-krokový spintax):
              </label>
              <textarea
                rows={13}
                value={campBody}
                onChange={(e) => setCampBody(e.target.value)}
                className="w-full px-3.5 py-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono leading-relaxed"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    postAction("SAVE_CAMP", {
                      action: "SAVE_CAMPAIGN",
                      campaign: {
                        id: selectedCampaignId,
                        name: campName,
                        subjectSpintax: campSubject,
                        bodySpintax: campBody,
                      },
                    })
                  }
                  className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs shadow cursor-pointer"
                >
                  💾 Uložiť text kampane
                </button>

                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    postAction("SAVE_AND_START", {
                      action: "SAVE_AND_ACTIVATE_CAMPAIGN",
                      dailyLimit: dailyLimitInput,
                      minMinutesBetweenEmails: Math.max(5, minGapInput),
                      campaign: {
                        id: selectedCampaignId,
                        name: campName,
                        subjectSpintax: campSubject,
                        bodySpintax: campBody,
                      },
                    });
                  }}
                  className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs shadow cursor-pointer"
                >
                  🚀 Uložiť text a spustiť automat (od zajtra {allowSaturdayInput ? "Po–So" : "Po–Pi"})
                </button>
              </div>

              <button
                type="button"
                onClick={() => setPreviewSeed((s) => s + 1)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs cursor-pointer"
              >
                🎲 Náhodná variácia náhľadu
              </button>
            </div>

            {waitingContactsInCampaign.length === 0 && (
              <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[11px] font-semibold">
                ⚠️ V tejto kampani zatiaľ nečaká žiadna neoslovená obec! Vpravo prepni na kartu{" "}
                <strong>„📋 CSV / Excel (.xlsx/.xls) import“</strong> a klikni na{" "}
                <strong>„📥 Naimportovať zoznam obcí SR z projektu do databázy“</strong>.
              </div>
            )}

            {/* ŽIVÝ NÁHĽAD VÝSLEDNÉHO E-MAILU */}
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="text-[11px] font-bold text-teal-400 uppercase">
                👁️ Živý náhľad e-mailu (ukážka pre: {sampleContact.municipalityName})
              </div>
              <div className="text-xs font-bold text-white border-b border-slate-800 pb-1.5">
                Predmet: {renderedPreviewSubject}
              </div>
              <pre className="whitespace-pre-wrap font-sans text-xs text-slate-300 leading-relaxed">
                {renderedPreviewBody}
              </pre>
            </div>

            {/* BEZPEČNÉ DRIP ODOSLANIE (1 E-MAIL) & NÁVOD PRE CRON-JOB.ORG */}
            <div className="pt-2 border-t border-slate-800 space-y-3">
              <div className="text-[11px] text-slate-400">
                Ochrana reputácie domény: hromadné odoslanie celej dávky naraz je vypnuté. Systém
                posiela vždy len <strong>1 e-mail</strong> s povinným rozostupom min.{" "}
                <strong>{Math.max(5, Number(data.settings.minMinutesBetweenEmails) || 5)} min.</strong>{" "}
                (denný limit <strong>{data.settings.dailyLimit}/deň</strong>).
              </div>
              <button
                type="button"
                disabled={
                  busy !== null ||
                  data.settings.sendingPaused ||
                  data.remainingToday <= 0 ||
                  waitingContactsInCampaign.length === 0 ||
                  data.cooldownWaitMinutes > 0
                }
                onClick={() =>
                  postAction("SEND_1", {
                    action: "SEND_BATCH",
                    campaignId: selectedCampaignId,
                    maxBatchSize: 1,
                    forceIgnoreSchedule: true,
                  })
                }
                className="w-full py-2.5 px-4 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-xs cursor-pointer disabled:opacity-40"
              >
                {busy === "SEND_1"
                  ? "⏳ Odosielam 1 e-mail..."
                  : data.cooldownWaitMinutes > 0
                  ? `⏳ Čaká na rozostup (ešte ~${data.cooldownWaitMinutes} min.)`
                  : `⚡ Odoslať 1 obci teraz (rešpektuje ${Math.max(
                      5,
                      Number(data.settings.minMinutesBetweenEmails) || 5
                    )} min. rozostup)`}
              </button>

              <details className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-[11px] text-slate-300">
                <summary className="font-bold text-teal-300 cursor-pointer">
                  🔗 Parametre pre cron-job.org (automatické odosielanie po 1 e-maile)
                </summary>
                <div className="mt-2 space-y-1 text-slate-400">
                  <div>
                    • URL:{" "}
                    <code className="text-amber-300 font-mono">
                      https://festivo.sk/api/cron/festivo-outreach
                    </code>
                  </div>
                  <div>
                    • Metóda: <strong className="text-white">POST</strong> (alebo GET) • Rozvrh:{" "}
                    <strong className="text-white">každých 5 alebo 10 minút</strong> (Po–So)
                  </div>
                  <div>
                    • Hlavička (Request Header):{" "}
                    <code className="text-amber-300 font-mono">Authorization</code> →{" "}
                    <code className="text-amber-300 font-mono">Bearer &lt;CRON_SECRET z Vercelu&gt;</code>
                  </div>
                </div>
              </details>
              {data.settings.sendingPaused && (
                <div className="text-[11px] text-amber-300 font-semibold">
                  ℹ️ Pre odoslanie najprv hore klikni na zelené tlačidlo „▶️ Spustiť / Povoliť
                  odosielanie e-mailov“.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: HARVESTER / IMPORT + CAMPAIGN-SPECIFIC LISTS */}
        <div className="lg:col-span-6 space-y-6">
          {/* VYŤAŽOVANIE A IMPORT KONTAKTOV */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-teal-300">
                2. Plnenie databázy kontaktov obcí a miest
              </span>
              <div className="inline-flex rounded-xl bg-slate-950 p-1 border border-slate-800 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setContactToolTab("harvest")}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                    contactToolTab === "harvest"
                      ? "bg-teal-500 text-slate-950"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  🤖 Vyťažiť z URL webov
                </button>
                <button
                  type="button"
                  onClick={() => setContactToolTab("csv")}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                    contactToolTab === "csv"
                      ? "bg-teal-500 text-slate-950"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  📋 CSV / Excel (.xlsx/.xls) import
                </button>
                <button
                  type="button"
                  onClick={() => setContactToolTab("manual")}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                    contactToolTab === "manual"
                      ? "bg-teal-500 text-slate-950"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  ➕ Ručne
                </button>
              </div>
            </div>

            {contactToolTab === "harvest" && (
              <div className="space-y-3">
                <p className="text-xs text-slate-400">
                  Vlož pod seba webové adresy obcí (max. 15 naraz, napr.{" "}
                  <code>trstin.sk</code>, <code>smolenice.com</code>). Automat prehľadá najskôr
                  sekcie starostu / primátora a kontakty, a vždy{" "}
                  <strong className="text-teal-300">
                    uprednostní priamy e-mail starostu/primátora
                  </strong>{" "}
                  až potom všeobecný e-mail úradu.
                </p>
                <textarea
                  rows={4}
                  value={harvestUrlsText}
                  onChange={(e) => setHarvestUrlsText(e.target.value)}
                  placeholder={"https://www.trstin.sk\nhttps://www.smolenice.com"}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                />
                <button
                  type="button"
                  disabled={busy !== null || !harvestUrlsText.trim()}
                  onClick={() =>
                    postAction("HARVEST", {
                      action: "HARVEST_URLS",
                      urlsText: harvestUrlsText,
                    })
                  }
                  className="w-full py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-xs cursor-pointer disabled:opacity-50"
                >
                  {busy === "HARVEST"
                    ? "🔍 Hľadám priame e-maily starostov/primátorov a kontakty..."
                    : "🤖 Vyťažiť kontakty z webov obcí do databázy"}
                </button>

                {harvestResults.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2 max-h-48 overflow-y-auto text-[11px]">
                    {harvestResults.map((hr, idx) => (
                      <div key={idx} className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-200 truncate">
                          {hr.municipalityName} ({hr.url})
                        </span>
                        <div className="flex items-center gap-1.5">
                          {hr.emailType === "starosta" && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold">
                              ⭐ Starosta/Primátor
                            </span>
                          )}
                          {hr.emailType === "vseobecny" && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-300 text-[10px] font-bold">
                              🏛️ Všeobecný úrad
                            </span>
                          )}
                          <span className={hr.emails.length ? "text-emerald-300 font-semibold" : "text-amber-400"}>
                            {hr.emails[0] || hr.error || "E-mail nenájdený"}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {contactToolTab === "csv" && (
              <div className="space-y-4">
                {/* 0. ZABUDOVANÝ EXCEL ZOZNAM VŠETKÝCH MIEST A OBCÍ SR */}
                <div className="p-4 rounded-2xl bg-slate-950 border border-amber-400/40 space-y-3">
                  <div className="text-xs font-extrabold text-amber-300">
                    🏛️ Kompletný zoznam miest a obcí SR (A–Z) z projektu festivo.sk
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Zabudovaná Excel databáza <code>zoznam_obci_sr_a_z.xlsx</code> (oficiálny
                    register ŠÚ SR + weby obcí + overené e-maily starostov a primátorov). Jedným
                    kliknutím ju naimportuješ do kampaní (riadky bez e-mailu sa automaticky preskočia).
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() =>
                        postAction("IMPORT_PROJECT_XLSX", {
                          action: "IMPORT_PROJECT_XLSX",
                        })
                      }
                      className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs cursor-pointer disabled:opacity-40"
                    >
                      {busy === "IMPORT_PROJECT_XLSX"
                        ? "⏳ Importujem..."
                        : "📥 Naimportovať zoznam obcí SR z projektu do databázy"}
                    </button>
                    <a
                      href="/api/outreach/municipalities-xlsx"
                      download="zoznam_obci_sr_a_z.xlsx"
                      className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-xs"
                    >
                      ⬇️ Stiahnuť Excel (zoznam_obci_sr_a_z.xlsx)
                    </a>
                  </div>
                </div>

                {/* 1. NAHRATIE HOTOVÉHO SÚBORU (.CSV, .XLSX, .XLS) */}
                <div className="p-4 rounded-2xl bg-slate-950 border border-teal-500/40 space-y-3">
                  <div className="text-xs font-extrabold text-teal-300">
                    📁 Nahrať hotový súbor s kontaktmi obcí (.csv, .xlsx alebo .xls)
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Ak máš v tabuľke stĺpec pre starostu aj všeobecný e-mail úradu, systém
                    automaticky uprednostní priamy e-mail na starostu/primátora a podporuje aj
                    slovenskú Excel diakritiku.
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <input
                      type="file"
                      accept=".csv,.xlsx,.xls,.txt"
                      onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                      className="flex-1 min-w-[200px] text-xs text-slate-300 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:bg-slate-800 file:text-white file:font-bold hover:file:bg-slate-700 cursor-pointer"
                    />
                    <button
                      type="button"
                      disabled={busy !== null || !uploadFile}
                      onClick={handleImportFileUpload}
                      className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs cursor-pointer disabled:opacity-40"
                    >
                      {busy === "IMPORT_FILE"
                        ? "⏳ Nahrávam..."
                        : "📤 Nahrať súbor do databázy"}
                    </button>
                  </div>
                </div>

                {/* 2. ALEBO VLOŽENIE TEXTU Z EXCELU / CSV */}
                <div className="space-y-2">
                  <p className="text-xs text-slate-400">
                    Alebo vlož riadky priamo skopírované z Excelu / CSV (oddelené bodkočiarkou,
                    čiarkou alebo tabulátorom), napr.:{" "}
                    <code>Obec Trstín; starosta@trstin.sk; www.trstin.sk</code>
                  </p>
                  <textarea
                    rows={4}
                    value={csvImportText}
                    onChange={(e) => setCsvImportText(e.target.value)}
                    placeholder={
                      "Obec Trstín; obec@trstin.sk; starosta@trstin.sk; www.trstin.sk\nObec Boleráz; starosta@boleraz.sk; www.boleraz.sk"
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono"
                  />
                  <button
                    type="button"
                    disabled={busy !== null || !csvImportText.trim()}
                    onClick={() => {
                      postAction("IMPORT_CSV", {
                        action: "IMPORT_CONTACTS",
                        rawText: csvImportText,
                      });
                      setCsvImportText("");
                    }}
                    className="w-full py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-xs cursor-pointer disabled:opacity-50"
                  >
                    📋 Naimportovať vložený text do databázy
                  </button>
                </div>
              </div>
            )}

            {contactToolTab === "manual" && (
              <div className="space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={manObec}
                    onChange={(e) => setManObec(e.target.value)}
                    placeholder="Názov obce (napr. Obec Trstín) *"
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
                  />
                  <input
                    type="email"
                    value={manEmail}
                    onChange={(e) => setManEmail(e.target.value)}
                    placeholder="E-mail (napr. obec@trstin.sk) *"
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={manSalutation}
                    onChange={(e) => setManSalutation(e.target.value)}
                    placeholder="Oslovenie starostu"
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
                  />
                  <input
                    type="text"
                    value={manWeb}
                    onChange={(e) => setManWeb(e.target.value)}
                    placeholder="Web obce (napr. www.trstin.sk)"
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-white"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy !== null || !manObec.trim() || !manEmail.trim()}
                  onClick={() => {
                    postAction("ADD_ONE", {
                      action: "ADD_CONTACT",
                      municipalityName: manObec,
                      email: manEmail,
                      salutation: manSalutation,
                      websiteUrl: manWeb,
                    });
                    setManObec("");
                    setManEmail("");
                    setManWeb("");
                  }}
                  className="w-full py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-extrabold text-xs cursor-pointer disabled:opacity-50"
                >
                  ➕ Uložiť obec do databázy
                </button>
              </div>
            )}
          </div>

          {/* ZOZNAM OSLOVENÝCH OBCÍ PODĽA KAMPANÍ & ČAKAJÚCA FRONTA */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
                3. Zoznam obcí podľa vybranej kampane
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    postAction("CLEANUP_DELIV", {
                      action: "CLEANUP_DELIVERABILITY",
                    })
                  }
                  className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 font-bold text-[11px] cursor-pointer disabled:opacity-50"
                >
                  {busy === "CLEANUP_DELIV"
                    ? "⏳ Overujem MX & adresy..."
                    : "🛡️ Preveriť doručiteľnosť & vyčistiť chybné kontakty"}
                </button>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Hľadať obec alebo e-mail..."
                  className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white w-52"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-950 border border-slate-800 text-[11px] font-extrabold">
              <button
                type="button"
                onClick={() => setListView("waiting")}
                className={`py-2 px-2 rounded-xl cursor-pointer transition ${
                  listView === "waiting"
                    ? "bg-teal-500 text-slate-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                ⏳ Čakajúce v kampani ({waitingContactsInCampaign.length})
              </button>
              <button
                type="button"
                onClick={() => setListView("sent_in_campaign")}
                className={`py-2 px-2 rounded-xl cursor-pointer transition ${
                  listView === "sent_in_campaign"
                    ? "bg-amber-400 text-slate-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                ✅ Oslovené v kampani ({sentRecordsInCampaign.length})
              </button>
              <button
                type="button"
                onClick={() => setListView("all_db")}
                className={`py-2 px-2 rounded-xl cursor-pointer transition ${
                  listView === "all_db"
                    ? "bg-blue-500 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                🏛️ Celá databáza ({data.contacts.length})
              </button>
            </div>

            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {listView === "waiting" &&
                (waitingContactsInCampaign.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    V tejto kampani momentálne nečaká žiadna neoslovená obec (pridaj nové kontakty
                    vyššie alebo vytvor novú kampaň pre novú ponuku).
                  </div>
                ) : (() => {
                  const filtered = waitingContactsInCampaign.filter(
                    (c) =>
                      !q ||
                      c.municipalityName.toLowerCase().includes(q) ||
                      c.email.toLowerCase().includes(q)
                  );
                  const shown = filtered.slice(0, visibleLimit);
                  const remaining = filtered.length - shown.length;
                  return (
                    <>
                      {shown.map((c) => {
                        const sizeInfo = getMunicipalitySizeInfo(c);
                        return (
                          <div
                            key={c.id}
                            className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-white flex flex-wrap items-center gap-2">
                                <span className="truncate">{c.municipalityName}</span>
                                {sizeInfo.isOver5000 ? (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[10px] font-semibold">
                                    🏙️ nad 5 000 obyv.
                                    {sizeInfo.population
                                      ? ` (${sizeInfo.population.toLocaleString("sk-SK")})`
                                      : ""}{" "}
                                    – koniec kampane
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded bg-teal-500/15 border border-teal-500/35 text-teal-300 text-[10px] font-semibold">
                                    🏘️ do 5 000 obyv.
                                  </span>
                                )}
                              </div>
                              <div className="text-teal-300 text-[11px] truncate">{c.email}</div>
                              {c.websiteUrl && (
                                <div className="text-slate-500 text-[10px] truncate">
                                  {c.websiteUrl}
                                </div>
                              )}
                            </div>
                            <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[10px] text-slate-300 shrink-0">
                              {sizeInfo.isOver5000 && deferOver5000Active
                                ? "Na konci kampane"
                                : "Pripravené"}
                            </span>
                          </div>
                        );
                      })}
                      {remaining > 0 && (
                        <button
                          type="button"
                          onClick={() => setVisibleLimit((v) => v + 100)}
                          className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
                        >
                          Zobraziť ďalších 100 (zostáva {remaining})
                        </button>
                      )}
                    </>
                  );
                })())}

              {listView === "sent_in_campaign" &&
                (sentRecordsInCampaign.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    V tejto kampani zatiaľ nebola oslovená žiadna obec.
                  </div>
                ) : (
                  sentRecordsInCampaign
                    .filter(
                      (s) =>
                        !q ||
                        s.municipalityName.toLowerCase().includes(q) ||
                        s.email.toLowerCase().includes(q)
                    )
                    .map((s) => (
                      <div
                        key={s.id}
                        className={`p-3 rounded-xl bg-slate-950 border space-y-1 text-xs ${
                          s.status === "BOUNCED"
                            ? "border-rose-500/40"
                            : "border-emerald-500/30"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-white">{s.municipalityName}</span>
                          {s.status === "BOUNCED" ? (
                            <span className="px-2 py-0.5 rounded-md bg-rose-500/20 border border-rose-500/40 text-[10px] text-rose-300 font-bold">
                              ⚠️ Nedoručené (Bounce) • {new Date(s.sentAt).toLocaleString("sk-SK")}
                            </span>
                          ) : (
                            <span className="text-[10px] text-emerald-400 font-mono">
                              ✅ {new Date(s.sentAt).toLocaleString("sk-SK")}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-teal-300">{s.email}</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          Predmet: {s.subject}
                        </div>
                        {s.status === "BOUNCED" && s.errorMessage && (
                          <div className="text-[10px] text-rose-300">{s.errorMessage}</div>
                        )}
                      </div>
                    ))
                ))}

              {listView === "all_db" &&
                (data.contacts.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    Databáza kontaktov obcí je zatiaľ prázdna.
                  </div>
                ) : (() => {
                  const filtered = data.contacts.filter(
                    (c) =>
                      !q ||
                      c.municipalityName.toLowerCase().includes(q) ||
                      c.email.toLowerCase().includes(q)
                  );
                  const shown = filtered.slice(0, visibleLimit);
                  const remaining = filtered.length - shown.length;
                  return (
                    <>
                      {shown.map((c) => {
                        const totalCampsSent = campaignCountByEmail.get(c.email.toLowerCase()) || 0;
                        const inCurrent = sentEmailsInCampaignSet.has(c.email.toLowerCase());
                        const partnerBlocked = isPartnerBlockedClient(c, data.settings);
                        return (
                          <div
                            key={c.id}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${
                              c.unsubscribed || partnerBlocked
                                ? "bg-rose-950/20 border-rose-500/30 opacity-80"
                                : "bg-slate-950 border-slate-800"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-white flex flex-wrap items-center gap-2">
                                <span className="truncate">{c.municipalityName}</span>
                                {partnerBlocked && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px]">
                                    🤝 Partner – zakázané kontaktovať
                                  </span>
                                )}
                                {c.bounced ? (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-500/25 border border-rose-500/40 text-rose-200 text-[10px] font-bold">
                                    ⚠️ Nedoručiteľný (Bounce)
                                  </span>
                                ) : (
                                  c.unsubscribed && (
                                    <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">
                                      STOP / Neoslovovať
                                    </span>
                                  )
                                )}
                              </div>
                              <div className="text-teal-300 text-[11px] truncate">{c.email}</div>
                              {c.bounced && c.bounceReason && (
                                <div className="text-[10px] text-rose-300 truncate">
                                  {c.bounceReason}
                                </div>
                              )}
                              <div className="text-[10px] text-slate-400">
                                Oslovené celkovo v {totalCampsSent} kampaniach •{" "}
                                {inCurrent ? "V tejto kampani: ✅ Áno" : "V tejto kampani: ⏳ Nie"}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  postAction("UNSUB", {
                                    action: "TOGGLE_UNSUBSCRIBE",
                                    contactId: c.id,
                                  })
                                }
                                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 cursor-pointer"
                                title="Prepni stav STOP / Neoslovovať"
                              >
                                {c.unsubscribed ? "Povoliť" : "STOP"}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  postAction("DEL_C", {
                                    action: "DELETE_CONTACT",
                                    contactId: c.id,
                                  })
                                }
                                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-rose-900/60 text-[10px] text-rose-300 cursor-pointer"
                                title="Vymazať z databázy"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        );
                      })}
                      {remaining > 0 && (
                        <button
                          type="button"
                          onClick={() => setVisibleLimit((v) => v + 100)}
                          className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
                        >
                          Zobraziť ďalších 100 (zostáva {remaining})
                        </button>
                      )}
                    </>
                  );
                })())}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
