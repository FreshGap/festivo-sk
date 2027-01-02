import crypto from "crypto";
import dns from "dns";
import fs from "fs";
import path from "path";
import nodemailer, { type Transporter } from "nodemailer";
import { Resend } from "resend";
import { loadFestivoJsonObject, saveFestivoJsonObject } from "./festivoStorage";
import { isValidEmail, validatePublicTargetUrl } from "./security";
import { crawlMunicipalWebsite, decodeHtmlEntities } from "./municipalCrawler";
import { parseCsvMatrix, parseSpreadsheetBuffer } from "./spreadsheetParser";
import { getMunicipalitySizeInfo } from "./municipalPopulation";
import {
  checkReoonBalance,
  verifySingleEmailWithReoon,
  createReoonBulkTask,
  getReoonBulkTaskStatus,
  loadReoonCacheMap,
  saveReoonCacheEntries,
  removeEmailsFromReoonCache,
  readActiveReoonBulkTask,
  writeActiveReoonBulkTask,
  clearActiveReoonBulkTask,
  isReoonHardRejectedStatus,
  isReoonStrictApprovedStatus,
  isReoonStatusAllowedForSending,
  type ReoonBalanceInfo,
  type ReoonCachedEntry,
  type ActiveFestivoReoonBulkTask,
} from "./reoonVerifier";

const OUTREACH_STORAGE_KEY = "festivo_outreach_v1.json";

export interface MunicipalContact {
  id: string;
  municipalityName: string;
  email: string;
  salutation: string;
  websiteUrl: string;
  phone: string;
  notes: string;
  unsubscribed: boolean;
  bounced?: boolean;
  bouncedAt?: string | null;
  bounceReason?: string;
  reoonStatus?: string;
  reoonSafeToSend?: boolean;
  reoonCheckedAt?: string | null;
  emailType?: "starosta" | "urad";
  createdAt: string;
}

export interface OutreachCampaign {
  id: string;
  name: string;
  subjectSpintax: string;
  bodySpintax: string;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignSendRecord {
  id: string;
  campaignId: string;
  campaignName: string;
  contactId: string;
  municipalityName: string;
  email: string;
  subject: string;
  status: "SENT" | "BOUNCED" | "FAILED";
  errorMessage?: string;
  sentAt: string;
  dateBratislava: string; // YYYY-MM-DD v Europe/Bratislava
}

export interface SmtpMailboxConfig {
  provider: "smtp" | "resend";
  fromEmail: string;
  displayName: string;
  replyTo: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  encryptedPass: string;
  verifiedAt: string | null;
  lastError: string | null;
}

export interface OutreachGlobalSettings {
  activeCampaignId: string;
  dailyLimit: number;
  sendingPaused: boolean;
  autopilotEnabled: boolean;
  activeHoursStart: number;
  activeHoursEnd: number;
  onlyWorkingDays: boolean;
  allowSaturday: boolean;
  deferLargeMunicipalitiesOver5000: boolean;
  minMinutesBetweenEmails: number;
  lastRunAt: string | null;
  lastCronTickAt: string | null;
  lastCronTickSummary: string | null;
  lastImapCronSyncAt: string | null;
  blockPartnerTrstin: boolean;
  blockPartnerSmolenice: boolean;
  deliverabilityMigrationVersion?: number;
  encryptedReoonApiKey?: string;
  reoonAllowCatchAll?: boolean;
  reoonPreSendGuard?: boolean;
}

export interface FestivoOutreachState {
  settings: OutreachGlobalSettings;
  mailbox: SmtpMailboxConfig;
  campaigns: OutreachCampaign[];
  contacts: MunicipalContact[];
  sends: CampaignSendRecord[];
  harvestAttemptedAt?: Record<string, string>;
}

export interface SafeOutreachStateForClient {
  settings: Omit<OutreachGlobalSettings, "encryptedReoonApiKey"> & {
    hasReoonApiKey: boolean;
  };
  mailbox: Omit<SmtpMailboxConfig, "encryptedPass"> & { hasPassword: boolean };
  campaigns: OutreachCampaign[];
  contacts: MunicipalContact[];
  sends: CampaignSendRecord[];
  todayBratislava: string;
  sentTodayCount: number;
  remainingToday: number;
  inBusinessHours: boolean;
  scheduleNote: string;
  lastSentAt: string | null;
  cooldownWaitMinutes: number;
  reoonStats: {
    verifiedSafeOrRole: number;
    catchAll: number;
    pending: number;
    rejected: number;
    unknown: number;
  };
  catalogStats: {
    totalCatalogMunicipalities: number;
    coveredMunicipalities: number;
    missingMunicipalities: number;
    brokenContactsToRepair: number;
    unknownContactsToRepair: number;
    remainingHarvestQueue: number;
    attemptedNoEmailCount: number;
    googleSearchEnabled: boolean;
  };
}

function getCipherKey(): Buffer {
  const seed =
    (process.env.SMTP_CREDENTIALS_KEY || "").trim() ||
    (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim() ||
    "festivo-local-smtp-secret-key-2026";
  return crypto.createHash("sha256").update(seed).digest();
}

export function encryptSecret(plain: string): string {
  const clean = String(plain || "");
  if (!clean) return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getCipherKey(), iv);
  const enc = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

export function decryptSecret(payload: string): string {
  const raw = String(payload || "").trim();
  if (!raw) return "";
  if (!raw.startsWith("v1:")) return raw;
  const parts = raw.split(":");
  if (parts.length !== 4) return "";
  const [, ivHex, tagHex, encHex] = parts;
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getCipherKey(),
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(encHex, "hex")),
    decipher.final(),
  ]).toString("utf8");
}

export function getBratislavaClock(
  startHour = 8,
  endHour = 17,
  onlyWorkingDays = true,
  allowSaturday = true,
  now = new Date()
) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Bratislava",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const year = get("year");
  const month = get("month");
  const day = get("day");
  const weekday = get("weekday");
  let hour = Number(get("hour") || 0);
  if (hour === 24) hour = 0;
  const minute = Number(get("minute") || 0);

  const dateStr = `${year}-${month}-${day}`;
  const isSaturday = weekday === "Sat";
  const isSunday = weekday === "Sun";
  const isWeekend = isSaturday || isSunday;
  // Tvrdý zákaz odosielania cold e-mailov počas vianočných a novoročných sviatkov (24.–26. 12. a 1. 1.)
  const isHoliday = ["01-01", "12-24", "12-25", "12-26"].includes(`${month}-${day}`);
  const weekdayAllowed = !onlyWorkingDays
    ? true
    : !isSunday && (allowSaturday || !isSaturday);
  const dayAllowed = !isHoliday && weekdayAllowed;
  const inHours = hour >= startHour && hour < endHour;
  const allowedNow = dayAllowed && inHours;
  const scheduleModeLabel = onlyWorkingDays ? (allowSaturday ? "Po–So" : "Po–Pi") : "Po–Ne";

  let note = `Odosielacie okno aktívne (${String(hour).padStart(2, "0")}:${String(minute).padStart(
    2,
    "0"
  )} Bratislava • ${scheduleModeLabel}, sviatky 24.–26. 12. a 1. 1. blokované)`;
  if (isHoliday) {
    note =
      "🎄 Sviatok (24.–26. 12. / 1. 1.) – automatické odosielanie cold e-mailov je počas sviatkov zakázané.";
  } else if (onlyWorkingDays && isSunday) {
    note = `Nedeľa – automatické odosielanie prebieha Pondelok až ${
      allowSaturday ? "Sobota (Po–So)" : "Piatok (Po–Pi)"
    }.`;
  } else if (onlyWorkingDays && isSaturday && !allowSaturday) {
    note = "Sobota – odosielanie v sobotu je vypnuté (iba Po–Pi).";
  } else if (!inHours) {
    note = `Mimo nastavených hodín (${String(hour).padStart(2, "0")}:${String(minute).padStart(
      2,
      "0"
    )}, okno ${startHour}:00–${endHour}:00 • režim ${scheduleModeLabel}).`;
  }

  return {
    dateStr,
    hour,
    minute,
    isSaturday,
    isSunday,
    isWeekend,
    isHoliday,
    allowedNow,
    note,
  };
}

export function resolveMunicipalSpintax(
  template: string,
  vars: { obec: string; oslovenie: string; web: string }
): string {
  let out = String(template || "")
    .replace(/\{\{\s*obec\s*\}\}/gi, vars.obec || "Vaša obec")
    .replace(/\{\{\s*oslovenie\s*\}\}/gi, vars.oslovenie || "Vážený pán starosta / pani starostka")
    .replace(/\{\{\s*web\s*\}\}/gi, vars.web || "");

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

  return out.replace(/\r\n/g, "\n").trim();
}

export function buildDefaultOutreachCampaigns(): OutreachCampaign[] {
  const nowIso = new Date().toISOString();
  const camp1Id = "camp-diagnostika-vzn-vo";
  const camp2Id = "camp-phsr-799";

  return [
    {
      id: camp1Id,
      name: "Kampaň 1: AI Diagnostika (50 €), GDPR (50 €) & VZN/Smernice (od 99 €)",
      subjectSpintax:
        "{Kontrola povinných VZN, smernice o VO (50 000 €) a GDPR|Prehľad legislatívnych povinností a GDPR na webe|Aktualizácia VZN, smerníc a kontrola GDPR} – {{obec}}",
      bodySpintax: `{{oslovenie}},

{dovoľte mi krátko sa Vám ozvať ako kolega z praxe samosprávy|ozývam sa Vám stručne z praxe obecného úradu a účtovníctva verejnej správy}. Niekoľko rokov som pôsobil priamo na obecnom úrade (majetok, obecné nájomné byty ŠFRB, zmluvy) a aktuálne sa venujem účtovníctvu vo verejnej správe.

V projekte FESTIVO.SK (https://festivo.sk) dnes spájame túto prax z úradu s AI nástrojmi a pomáhame obciam {dať do 100 % poriadku predpisy a web bez zbytočnej byrokracie|odbremeniť úrad od prácnej tvorby smerníc, VZN a kontrol}:

• Hĺbková GDPR AI Diagnostika webu a zverejnených PDF dokumentov {{web}} za 50 € ({ak sa na webe nenájde žiadny incident, neplatíte nič – 0 €|s férovou garanciou: bez nálezu neplatíte nič}).
• Kompletná AI Diagnostika povinných VZN a interných smerníc obce za 50 € (konečná cena – nie sme platcom DPH).
• Vypracovanie alebo aktualizácia jednotlivých VZN a účtovných/interných smerníc presne na mieru {{obec}} od 99 € / 129 € / 179 € (Smernica o VO do 50 000 € a Registratúrny poriadok za 249 €, vrátane dôvodovej správy, návrhu uznesenia OZ a krycích listov finančnej kontroly).
• GDPR Anonymizátor zmlúv a zápisníc na 1 klik (https://festivo.sk/anonymizator) – nenávratné začiernenie osobných údajov a podpisov v PDF a DOCX priamo v prehliadači (Zero-PII) za 60 € / technický rok (100 dokumentov).
• Audit webovej prístupnosti a PDF + Vyhlásenie o prístupnosti webu obce na kľúč podľa vyhlášky MIRRI SR č. 78/2020 Z. z. (WCAG 2.1 AA) vrátane metodiky pre úrad za 79 €.

{Ak máte záujem o nezáväznú ukážku alebo preverenie Vášho webu, stačí odpovedať na tento e-mail|V prípade záujmu stačí krátko odpísať na túto správu} alebo si naklikať presný rozpočet na https://festivo.sk.

S úctou a prianím pokojného dňa,

Tím FESTIVO.SK
Partner pre modernú samosprávu, predpisy a procesy
Web: https://festivo.sk
(Ak si neželáte dostávať informácie pre samosprávy, odpíšte prosím slovom STOP.)`,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: camp2Id,
      name: "Kampaň 2: Program rozvoja obce – PHSR / PRO za 799 €",
      subjectSpintax:
        "{Program hospodárskeho a sociálneho rozvoja (PHSR / PRO)|Aktualizácia PHSR / Programu rozvoja pre eurofondy a dotácie} – {{obec}}",
      bodySpintax: `{{oslovenie}},

{chystáte sa v najbližšom období žiadať o dotácie z Envirofondu, ŠFRB alebo z Programu Slovensko|plánujete v obci nové investičné projekty financované z dotácií a eurofondov}? Podmienkou každej žiadosti je platný Program hospodárskeho rozvoja a sociálneho rozvoja obce (PHSR / PRO) so zapísaným zásobníkom projektov.

Pre obce a mestá spracúvame kompletný PHSR / PRO na mieru (podľa § 8 zákona č. 539/2008 Z. z.) za pevnú konečnú cenu 799 € – vrátane analytickej a SWOT časti, zásobníka projektov, návrhu uznesenia OZ aj hotového Oznámenia o strategickom dokumente (SEA) pre Okresný úrad.

{Ak Vám končí platnosť doterajšieho PHSR alebo ho potrebujete doplniť, stačí krátko odpovedať na tento e-mail|V prípade záujmu Vám radi pošleme krátky vstupný dotazník – stačí odpísať na túto správu}.

S úctou,

Tím FESTIVO.SK
https://festivo.sk
(Ak si neželáte dostávať ďalšie správy, odpíšte prosím STOP.)`,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

function buildDefaultState(): FestivoOutreachState {
  const defaultCampaigns = buildDefaultOutreachCampaigns();

  return {
    settings: {
      activeCampaignId: defaultCampaigns[0].id,
      dailyLimit: 20,
      sendingPaused: true, // Predvolene pozastavené, kým si používateľ nenastaví svoj Zoho e-mail
      autopilotEnabled: false,
      activeHoursStart: 8,
      activeHoursEnd: 16,
      onlyWorkingDays: true,
      allowSaturday: true,
      deferLargeMunicipalitiesOver5000: true,
      minMinutesBetweenEmails: 5,
      lastRunAt: null,
      lastCronTickAt: null,
      lastCronTickSummary: null,
      lastImapCronSyncAt: null,
      blockPartnerTrstin: true,
      blockPartnerSmolenice: true,
      deliverabilityMigrationVersion: 0,
      encryptedReoonApiKey: "",
      reoonAllowCatchAll: false,
      reoonPreSendGuard: true,
    },
    mailbox: {
      provider: "smtp",
      fromEmail: "info@festivo.sk",
      displayName: "Festivo.sk pre Samosprávy",
      replyTo: "info@festivo.sk",
      smtpHost: "smtppro.zoho.eu",
      smtpPort: 465,
      smtpSecure: true,
      smtpUser: "info@festivo.sk",
      encryptedPass: "",
      verifiedAt: null,
      lastError: null,
    },
    campaigns: defaultCampaigns,
    contacts: [],
    sends: [],
    harvestAttemptedAt: {},
  };
}

export const EXACT_MUNICIPAL_EMAIL_FIXES: Record<
  string,
  { email: string; websiteUrl?: string; note: string }
> = {
  "odatelna@velkyfolkmar.sk": {
    email: "podatelna@velkyfolkmar.sk",
    note: "Opravený preklep z webu (odatelna -> podatelna)",
  },
  "bec@rimavskezaluzany.eu": {
    email: "obec@rimavskezaluzany.eu",
    note: "Opravený preklep z webu (bec -> obec)",
  },
  "tarosta@nimnica.eu": {
    email: "starosta@nimnica.eu",
    note: "Opravený preklep z webu (tarosta -> starosta)",
  },
  "nfo@obectelgart.sk": {
    email: "info@obectelgart.sk",
    note: "Opravený preklep z webu (nfo -> info)",
  },
  "nfo@biskupova.sk": {
    email: "info@biskupova.sk",
    note: "Opravený preklep z webu (nfo -> info)",
  },
  "podnetyzamestnancov@zemplinskybranc.sk": {
    email: "obec@zemplinskybranc.sk",
    note: "Nahradená neexistujúca whistleblowing adresa oficiálnym e-mailom úradu",
  },
  "podnety@spisskabela.sk": {
    email: "primator@spisskabela.sk",
    note: "Nahradená schránka na podnety priamym e-mailom primátora",
  },
  "starosta@hidrusa-hamre.sk": {
    email: "starosta@hodrusa-hamre.sk",
    websiteUrl: "https://www.hodrusa-hamre.sk",
    note: "Opravený preklep v doméne (hidrusa -> hodrusa)",
  },
  "starosta@lovce.sk": {
    email: "starosta@obeclovce.sk",
    websiteUrl: "https://www.obeclovce.sk",
    note: "Aktualizovaná doména obce (lovce.sk -> obeclovce.sk)",
  },
  "starosta@obecoravka.sk": {
    email: "starosta@oravka.sk",
    websiteUrl: "https://www.oravka.sk",
    note: "Aktualizovaná doména obce (obecoravka.sk -> oravka.sk)",
  },
  "starostka@bajka.sk": {
    email: "obecbajka@gmail.com",
    websiteUrl: "https://www.bajka.dcom.sk",
    note: "Doména bajka.sk nemá MX mailserver – nahradené oficiálnym e-mailom obecbajka@gmail.com",
  },
};

export const KNOWN_DEAD_BOUNCED_EMAILS: Record<string, string> = {
  "obec.zacharovce@jpnet.sk":
    "Hard Bounce (23. 12. 2026): Invalid recipient email address – zrušená historická schránka jpnet.sk",
};

const TRUNCATED_LOCAL_PREFIXES: Array<[RegExp, string]> = [
  [/^odatelna@/, "podatelna@"],
  [/^bec@/, "obec@"],
  [/^tarosta@/, "starosta@"],
  [/^tarostka@/, "starostka@"],
  [/^rimator@/, "primator@"],
  [/^rimatorka@/, "primatorka@"],
  [/^nfo@/, "info@"],
  [/^ontakt@/, "kontakt@"],
  [/^ekretariat@/, "sekretariat@"],
];

export function repairTruncatedMunicipalEmail(rawEmail: string): string {
  const clean = String(rawEmail || "").trim().toLowerCase();
  if (!clean) return clean;
  const exact = EXACT_MUNICIPAL_EMAIL_FIXES[clean];
  if (exact) return exact.email;
  for (const [pattern, replacement] of TRUNCATED_LOCAL_PREFIXES) {
    if (pattern.test(clean)) {
      return clean.replace(pattern, replacement);
    }
  }
  return clean;
}

export function isBlockedFunctionalRecipient(email: string): {
  blocked: boolean;
  reason?: string;
} {
  const clean = String(email || "").trim().toLowerCase();
  if (
    /^(podnety|podnetyzamestnancov|whistleblowing|protispolocenska|oznamenia|korupcia|noreply|no-reply|donotreply|mailer-daemon|postmaster)@/i.test(
      clean
    )
  ) {
    return {
      blocked: true,
      reason:
        "Účelová whistleblowing / systémová schránka – nevhodná pre oslovenie samosprávy",
    };
  }
  return { blocked: false };
}

export function sanitizeSubjectSpintaxAgainstSpam(subjectTemplate: string): string {
  return String(subjectTemplate || "")
    .replace(
      /prevencia\s+pok[úu]t\s+(?:na\s+webe|k\s+webu)?\s*\{\{\s*web\s*\}\}/gi,
      "Kontrola povinných dokumentov a GDPR – {{obec}}"
    )
    .replace(/prevencia\s+pok[úu]t/gi, "Kontrola povinných zverejnení a GDPR")
    .replace(/(?:na\s+webe|k\s+webu|pre\s+web)\s*\{\{\s*web\s*\}\}/gi, "k webu – {{obec}}")
    .replace(/\{\{\s*web\s*\}\}/gi, "{{obec}}")
    .replace(/https?:\/\/(?:www\.)?([^\s|},]+)/gi, "$1")
    .trim();
}

const MX_CACHE_TTL_MS = 30 * 60 * 1000;
const mxValidationCache = new Map<
  string,
  { ok: boolean; permanentFailure: boolean; reason?: string; checkedAt: number }
>();

export async function verifyRecipientDomainMx(email: string): Promise<{
  ok: boolean;
  permanentFailure: boolean;
  reason?: string;
}> {
  const clean = String(email || "").trim().toLowerCase();
  const atIdx = clean.lastIndexOf("@");
  if (atIdx < 1) {
    return {
      ok: false,
      permanentFailure: true,
      reason: "Neplatný formát e-mailovej adresy.",
    };
  }
  const domain = clean.slice(atIdx + 1).replace(/\.+$/, "");
  if (!domain || !domain.includes(".")) {
    return {
      ok: false,
      permanentFailure: true,
      reason: "Neplatná doména príjemcu.",
    };
  }

  const cached = mxValidationCache.get(domain);
  if (cached && Date.now() - cached.checkedAt < MX_CACHE_TTL_MS) {
    return {
      ok: cached.ok,
      permanentFailure: cached.permanentFailure,
      reason: cached.reason,
    };
  }

  try {
    const records = await Promise.race([
      dns.promises.resolveMx(domain),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(Object.assign(new Error("MX timeout"), { code: "ETIMEOUT" })), 4000)
      ),
    ]);

    const hasValidMx =
      Array.isArray(records) &&
      records.some((r) => typeof r?.exchange === "string" && r.exchange.trim() !== "" && r.exchange.trim() !== ".");

    if (!hasValidMx) {
      const result = {
        ok: false,
        permanentFailure: true,
        reason: "Doména príjemcu nemá nastavený platný MX mailserver (Null MX).",
        checkedAt: Date.now(),
      };
      mxValidationCache.set(domain, result);
      return result;
    }

    const result = { ok: true, permanentFailure: false, checkedAt: Date.now() };
    mxValidationCache.set(domain, result);
    return result;
  } catch (err: unknown) {
    const code = String((err as NodeJS.ErrnoException)?.code || "");
    if (code === "ENOTFOUND" || code === "ENODATA") {
      const result = {
        ok: false,
        permanentFailure: true,
        reason: `Doména ${domain} nemá funkčný e-mailový MX záznam (${code}).`,
        checkedAt: Date.now(),
      };
      mxValidationCache.set(domain, result);
      return result;
    }
    // Fail-open pri dočasnej DNS chybe / timeout-e, aby sme nezablokovali platnú obec
    return { ok: true, permanentFailure: false };
  }
}

export function applyDeliverabilityCleanupToState(state: FestivoOutreachState): {
  repairedContacts: number;
  deactivatedBounces: number;
  sanitizedCampaigns: number;
} {
  let repairedContacts = 0;
  let deactivatedBounces = 0;
  let sanitizedCampaigns = 0;

  // 1. Oprava kontaktov podľa presnej tabuľky a prefix pravidiel (s deduplikáciou)
  const existingByEmail = new Map<string, MunicipalContact>();
  for (const c of state.contacts) {
    existingByEmail.set(c.email.toLowerCase(), c);
  }

  const idsToRemove = new Set<string>();
  for (const c of state.contacts) {
    const oldEmail = c.email.toLowerCase().trim();
    const exactFix = EXACT_MUNICIPAL_EMAIL_FIXES[oldEmail];
    const targetEmail = repairTruncatedMunicipalEmail(oldEmail);

    if (targetEmail && targetEmail !== oldEmail && isValidEmail(targetEmail)) {
      const existingTarget = existingByEmail.get(targetEmail);
      const fixNote =
        exactFix?.note || `Automatická oprava skráteného prefixu (${oldEmail} -> ${targetEmail})`;

      if (existingTarget && existingTarget.id !== c.id) {
        if (exactFix?.websiteUrl && !existingTarget.websiteUrl) {
          existingTarget.websiteUrl = exactFix.websiteUrl;
        }
        if (!existingTarget.notes.includes(fixNote)) {
          existingTarget.notes = existingTarget.notes
            ? `${existingTarget.notes} | ${fixNote}`
            : fixNote;
        }
        idsToRemove.add(c.id);
      } else {
        existingByEmail.delete(oldEmail);
        c.email = targetEmail;
        if (exactFix?.websiteUrl) {
          c.websiteUrl = exactFix.websiteUrl;
        }
        // Opravený kontakt na novú funkčnú adresu znovu povolíme a resetujeme Reoon stav
        c.unsubscribed = false;
        c.bounced = false;
        c.bouncedAt = null;
        c.bounceReason = undefined;
        c.reoonStatus = "pending";
        c.reoonSafeToSend = undefined;
        c.reoonCheckedAt = null;
        if (!c.notes.includes(fixNote)) {
          c.notes = c.notes ? `${c.notes} | ${fixNote}` : fixNote;
        }
        existingByEmail.set(targetEmail, c);
      }
      repairedContacts++;
    }
  }

  if (idsToRemove.size > 0) {
    state.contacts = state.contacts.filter((c) => !idsToRemove.has(c.id));
  }

  // 2. Vyradenie známych mŕtvych bounce adries a blokovaných whistleblowing adries
  const nowIso = new Date().toISOString();
  for (const c of state.contacts) {
    const em = c.email.toLowerCase().trim();
    const knownReason = KNOWN_DEAD_BOUNCED_EMAILS[em];
    const functionalBlock = isBlockedFunctionalRecipient(em);
    const reason = knownReason || (functionalBlock.blocked ? functionalBlock.reason : undefined);
    if (reason) {
      if (!c.unsubscribed || !c.bounced || c.bounceReason !== reason) {
        c.unsubscribed = true;
        c.bounced = true;
        c.bouncedAt = c.bouncedAt || nowIso;
        c.bounceReason = reason;
        if (!c.notes.includes(reason)) {
          c.notes = c.notes ? `${c.notes} | ${reason}` : reason;
        }
        deactivatedBounces++;
      }
    }
  }

  // 3. Označenie historických bounce záznamov v odoslaných správach (sends)
  const historicalBounceReasons: Record<string, string> = {
    ...KNOWN_DEAD_BOUNCED_EMAILS,
    "podnetyzamestnancov@zemplinskybranc.sk":
      "Hard Bounce (22. 12. 2026): 550 5.1.1 User unknown – kontakt opravený na obec@zemplinskybranc.sk",
  };
  for (const s of state.sends) {
    const em = s.email.toLowerCase().trim();
    const bounceMsg = historicalBounceReasons[em];
    if (bounceMsg && s.status === "SENT") {
      s.status = "BOUNCED";
      s.errorMessage = bounceMsg;
    }
  }

  // 4. Sanitácia predmetov všetkých kampaní proti spam filtrom (odstránenie URL a "Prevencia pokút")
  for (const camp of state.campaigns) {
    const cleaned = sanitizeSubjectSpintaxAgainstSpam(camp.subjectSpintax);
    if (cleaned !== camp.subjectSpintax) {
      camp.subjectSpintax = cleaned;
      camp.updatedAt = nowIso;
      sanitizedCampaigns++;
    }
  }

  state.settings.deliverabilityMigrationVersion = 1;
  return { repairedContacts, deactivatedBounces, sanitizedCampaigns };
}

export async function loadOutreachState(): Promise<FestivoOutreachState> {
  const fallback = buildDefaultState();
  const { data } = await loadFestivoJsonObject<FestivoOutreachState>(
    OUTREACH_STORAGE_KEY,
    fallback
  );
  const state: FestivoOutreachState = {
    settings: {
      ...fallback.settings,
      ...(data.settings || {}),
      allowSaturday:
        typeof data.settings?.allowSaturday === "boolean"
          ? data.settings.allowSaturday
          : true,
      deferLargeMunicipalitiesOver5000:
        typeof data.settings?.deferLargeMunicipalitiesOver5000 === "boolean"
          ? data.settings.deferLargeMunicipalitiesOver5000
          : true,
      minMinutesBetweenEmails: Math.max(
        5,
        Math.min(120, Number(data.settings?.minMinutesBetweenEmails) || 5)
      ),
      lastCronTickAt:
        typeof data.settings?.lastCronTickAt === "string" ? data.settings.lastCronTickAt : null,
      lastCronTickSummary:
        typeof data.settings?.lastCronTickSummary === "string"
          ? data.settings.lastCronTickSummary
          : null,
      lastImapCronSyncAt:
        typeof data.settings?.lastImapCronSyncAt === "string"
          ? data.settings.lastImapCronSyncAt
          : null,
      blockPartnerTrstin:
        typeof data.settings?.blockPartnerTrstin === "boolean"
          ? data.settings.blockPartnerTrstin
          : true,
      blockPartnerSmolenice:
        typeof data.settings?.blockPartnerSmolenice === "boolean"
          ? data.settings.blockPartnerSmolenice
          : true,
      deliverabilityMigrationVersion: Number(data.settings?.deliverabilityMigrationVersion || 0),
      encryptedReoonApiKey:
        typeof data.settings?.encryptedReoonApiKey === "string"
          ? data.settings.encryptedReoonApiKey
          : "",
      reoonAllowCatchAll: Boolean(data.settings?.reoonAllowCatchAll),
      reoonPreSendGuard:
        typeof data.settings?.reoonPreSendGuard === "boolean"
          ? data.settings.reoonPreSendGuard
          : true,
    },
    mailbox: { ...fallback.mailbox, ...(data.mailbox || {}) },
    campaigns:
      Array.isArray(data.campaigns) && data.campaigns.length > 0
        ? data.campaigns
        : fallback.campaigns,
    contacts: Array.isArray(data.contacts) ? data.contacts : [],
    sends: Array.isArray(data.sends) ? data.sends : [],
    harvestAttemptedAt:
      data.harvestAttemptedAt && typeof data.harvestAttemptedAt === "object"
        ? data.harvestAttemptedAt
        : {},
  };

  if (
    (state.settings.deliverabilityMigrationVersion || 0) < 1 &&
    (state.contacts.length > 0 || state.campaigns.length > 0)
  ) {
    applyDeliverabilityCleanupToState(state);
    await saveOutreachState(state).catch(() => {});
  }

  if (state.contacts.length > 0 && healVendorCorruptedContacts(state)) {
    await saveOutreachState(state).catch(() => {});
  }

  return state;
}

/**
 * Skontroluje, či je obec chránená partnerstvom (Obec Trstín / Obec Smolenice)
 * a má momentálne zakázané cold-email kontaktovanie.
 */
export function isPartnerMunicipalityBlocked(
  contact: Pick<MunicipalContact, "municipalityName" | "email" | "websiteUrl">,
  settings: Pick<OutreachGlobalSettings, "blockPartnerTrstin" | "blockPartnerSmolenice">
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

export async function saveOutreachState(
  state: FestivoOutreachState
): Promise<{ savedToSupabase: boolean; supabaseError?: string }> {
  return saveFestivoJsonObject(OUTREACH_STORAGE_KEY, state);
}

/**
 * Zoradí čakajúce obce v kampani tak, aby obce do 5 000 obyvateľov odišli ako prvé
 * a mestá/obce nad 5 000 obyvateľov (vrátane Bratislavy a Košíc) boli zaradené až na koniec kampane.
 */
export function orderEligibleContactsForCampaign(
  contacts: MunicipalContact[],
  deferLargeOver5000: boolean
): MunicipalContact[] {
  if (!deferLargeOver5000) return contacts;
  const upTo5000: MunicipalContact[] = [];
  const over5000: Array<{ contact: MunicipalContact; pop: number }> = [];

  for (const c of contacts) {
    const info = getMunicipalitySizeInfo(c);
    if (info.isOver5000) {
      over5000.push({ contact: c, pop: info.population ?? Number.MAX_SAFE_INTEGER });
    } else {
      upTo5000.push(c);
    }
  }

  // Mestá/obce nad 5 000 obyvateľov radíme na konci od najmenších (~5 035) po najväčšie veľkomestá
  over5000.sort((a, b) => a.pop - b.pop);
  return [...upTo5000, ...over5000.map((x) => x.contact)];
}

/**
 * Ochrana reputácie domény: medzi dvoma úspešne odoslanými cold e-mailmi musí uplynúť
 * aspoň minMinutesBetweenEmails (minimum 5 minút, s malou toleranciou ~20 s na jitter cron-job.org).
 */
export function getEmailCooldownStatus(
  state: Pick<FestivoOutreachState, "settings" | "sends">,
  nowMs = Date.now()
): {
  ready: boolean;
  waitMinutes: number;
  lastSentAt: string | null;
  minGapMinutes: number;
} {
  const minGapMinutes = Math.max(5, Math.min(120, Number(state.settings.minMinutesBetweenEmails) || 5));
  let lastSentMs = 0;
  let lastSentAt: string | null = null;

  for (const s of state.sends) {
    if (s.status !== "SENT" && s.status !== "BOUNCED") continue;
    const ms = Date.parse(s.sentAt);
    if (Number.isFinite(ms) && ms > lastSentMs) {
      lastSentMs = ms;
      lastSentAt = s.sentAt;
    }
  }

  if (!lastSentMs) {
    return { ready: true, waitMinutes: 0, lastSentAt: null, minGapMinutes };
  }

  const elapsedMinutes = (nowMs - lastSentMs) / 60000;
  // Tolerancia 0.35 min (~21 s) pre odchýlku časovača cron-job.org pri */5 intervale
  const effectiveThresholdMinutes = Math.max(4.6, minGapMinutes - 0.35);

  if (elapsedMinutes < effectiveThresholdMinutes) {
    return {
      ready: false,
      waitMinutes: Math.max(1, Math.ceil(minGapMinutes - elapsedMinutes)),
      lastSentAt,
      minGapMinutes,
    };
  }

  return { ready: true, waitMinutes: 0, lastSentAt, minGapMinutes };
}

export function getEffectiveReoonApiKey(state: FestivoOutreachState): string {
  const fromSettings = decryptSecret(state.settings.encryptedReoonApiKey || "").trim();
  return fromSettings || String(process.env.REOON_API_KEY || "").trim();
}

interface CatalogMunicipalityItem {
  municipalityName: string;
  normKey: string;
  baseNormKey: string;
  websiteUrl: string;
  domainKey: string;
  excelEmail: string;
}

const GENERIC_CATALOG_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "centrum.sk",
  "azet.sk",
  "zoznam.sk",
  "post.sk",
  "atlas.sk",
  "pobox.sk",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "icloud.com",
  "zoho.eu",
  "zohomail.eu",
  "zoho.com",
  "e-obce.sk",
  "obce.sk",
  "dcom.sk",
  "wircom.sk",
  "stonline.sk",
  "slovanet.sk",
  "orangemail.sk",
  "szm.sk",
  "chello.sk",
  "inmail.sk",
  "nextra.sk",
  "vnet.sk",
  "satro.sk",
  "upcmail.sk",
  "telecom.sk",
  "t-com.sk",
  "mag-net.sk",
  "kis.sk",
  "obec.sk",
  "orava.sk",
  "slnet.sk",
  "levonetmail.sk",
  "gaya.sk",
  "lekosonline.sk",
  "mail.t-com.sk",
  "seznam.cz",
  "email.cz",
]);

function normalizeMunicipalityLookupKey(name: string): string {
  return String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(obec|mesto|mestska\s+cast)\b/g, " ")
    .replace(/[–—\-_,.;:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripDistrictParens(name: string): string {
  return String(name || "").replace(/\s*\(okres\s+[^)]+\)\s*/gi, " ").trim();
}

function extractSpecificDomainKey(urlOrEmail: string): string {
  const raw = String(urlOrEmail || "").trim().toLowerCase();
  if (!raw) return "";
  let host = "";
  if (raw.includes("@")) {
    host = raw.split("@")[1] || "";
  } else {
    try {
      const parsed = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
      host = parsed.hostname;
    } catch {
      host = raw.replace(/^https?:\/\//, "").split("/")[0] || "";
    }
  }
  host = host.replace(/^www\./, "").replace(/\.+$/, "");
  if (!host || !host.includes(".")) return "";
  if (GENERIC_CATALOG_DOMAINS.has(host) || host.endsWith(".dcom.sk")) return "";
  return host;
}

let cachedCatalog: CatalogMunicipalityItem[] | null = null;

function getMasterMunicipalityCatalog(): CatalogMunicipalityItem[] {
  if (cachedCatalog) return cachedCatalog;

  const candidates = [
    path.join(process.cwd(), "src", "data", "zoznam_obci_sr_a_z.xlsx"),
    path.join(process.cwd(), "zoznam_obci_sr_a_z.xlsx"),
  ];
  const filePath = candidates.find((p) => fs.existsSync(p));
  if (!filePath) return [];

  try {
    const buf = fs.readFileSync(filePath);
    const rows = parseSpreadsheetBuffer(buf, "zoznam_obci_sr_a_z.xlsx");
    if (rows.length < 2) return [];

    const items: CatalogMunicipalityItem[] = [];
    const seenKeys = new Set<string>();
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const municipalityName = String(r[0] || "").trim();
      if (!municipalityName) continue;
      const websiteUrl = String(r[1] || "").trim();
      const excelEmail = String(r[2] || "").trim().toLowerCase();
      const normKey = normalizeMunicipalityLookupKey(municipalityName);
      if (!normKey || seenKeys.has(normKey)) continue;
      seenKeys.add(normKey);

      const baseNormKey = normalizeMunicipalityLookupKey(stripDistrictParens(municipalityName));
      const domainKey = extractSpecificDomainKey(websiteUrl) || extractSpecificDomainKey(excelEmail);

      items.push({
        municipalityName,
        normKey,
        baseNormKey,
        websiteUrl,
        domainKey,
        excelEmail,
      });
    }

    cachedCatalog = items;
    return items;
  } catch (err) {
    console.warn("[FestivoOutreach] Failed to load master municipality catalog:", err);
    return [];
  }
}

function computeCatalogCoverage(state: FestivoOutreachState): {
  catalog: CatalogMunicipalityItem[];
  brokenContacts: MunicipalContact[];
  unknownContacts: MunicipalContact[];
  missingItems: CatalogMunicipalityItem[];
  remainingQueue: Array<
    | { kind: "REPAIR"; normKey: string; contact: MunicipalContact; catalogItem?: CatalogMunicipalityItem }
    | { kind: "MISSING"; normKey: string; catalogItem: CatalogMunicipalityItem }
  >;
  stats: SafeOutreachStateForClient["catalogStats"];
} {
  const catalog = getMasterMunicipalityCatalog();
  const attempted = state.harvestAttemptedAt || {};

  const contactsByNormKey = new Map<string, MunicipalContact>();
  const contactsByDomain = new Map<string, MunicipalContact>();
  const baseKeyCounts = new Map<string, number>();

  for (const item of catalog) {
    baseKeyCounts.set(item.baseNormKey, (baseKeyCounts.get(item.baseNormKey) || 0) + 1);
  }

  for (const c of state.contacts) {
    const nk = normalizeMunicipalityLookupKey(c.municipalityName);
    if (nk) contactsByNormKey.set(nk, c);
    const dk = extractSpecificDomainKey(c.websiteUrl) || extractSpecificDomainKey(c.email);
    if (dk) contactsByDomain.set(dk, c);
  }

  const findCatalogForContact = (c: MunicipalContact): CatalogMunicipalityItem | undefined => {
    const nk = normalizeMunicipalityLookupKey(c.municipalityName);
    const dk = extractSpecificDomainKey(c.websiteUrl) || extractSpecificDomainKey(c.email);
    return catalog.find(
      (item) =>
        item.normKey === nk ||
        (dk && item.domainKey && item.domainKey === dk) ||
        (item.baseNormKey === nk && baseKeyCounts.get(item.baseNormKey) === 1)
    );
  };

  const brokenContacts = state.contacts.filter((c) => {
    if (isPartnerMunicipalityBlocked(c, state.settings) !== null) return false;
    return Boolean(c.bounced) || isReoonHardRejectedStatus(c.reoonStatus);
  });

  const unknownContacts = state.contacts.filter((c) => {
    if (isPartnerMunicipalityBlocked(c, state.settings) !== null) return false;
    if (c.unsubscribed || c.bounced) return false;
    return String(c.reoonStatus || "").trim().toLowerCase() === "unknown";
  });

  const missingItems: CatalogMunicipalityItem[] = [];
  let coveredMunicipalities = 0;

  for (const item of catalog) {
    const directMatch =
      contactsByNormKey.get(item.normKey) ||
      (item.domainKey ? contactsByDomain.get(item.domainKey) : undefined) ||
      (baseKeyCounts.get(item.baseNormKey) === 1 ? contactsByNormKey.get(item.baseNormKey) : undefined);

    if (directMatch) {
      coveredMunicipalities++;
      continue;
    }

    if (
      isPartnerMunicipalityBlocked(
        { municipalityName: item.municipalityName, email: item.excelEmail, websiteUrl: item.websiteUrl },
        state.settings
      ) !== null
    ) {
      coveredMunicipalities++;
      continue;
    }

    missingItems.push(item);
  }

  const remainingQueue: Array<
    | { kind: "REPAIR"; normKey: string; contact: MunicipalContact; catalogItem?: CatalogMunicipalityItem }
    | { kind: "MISSING"; normKey: string; catalogItem: CatalogMunicipalityItem }
  > = [];

  for (const c of brokenContacts) {
    const nk = normalizeMunicipalityLookupKey(c.municipalityName) || c.id;
    const repairKey = `repair:${nk}:${c.email.toLowerCase()}`;
    const muniAttemptKey = `repair_muni:${nk}`;
    if (attempted[repairKey] || attempted[muniAttemptKey]) continue;
    remainingQueue.push({
      kind: "REPAIR",
      normKey: repairKey,
      contact: c,
      catalogItem: findCatalogForContact(c),
    });
  }

  for (const item of missingItems) {
    if (attempted[item.normKey]) continue;
    remainingQueue.push({
      kind: "MISSING",
      normKey: item.normKey,
      catalogItem: item,
    });
  }

  for (const c of unknownContacts) {
    const nk = normalizeMunicipalityLookupKey(c.municipalityName) || c.id;
    const repairKey = `repair:${nk}:${c.email.toLowerCase()}`;
    const muniAttemptKey = `repair_muni:${nk}`;
    if (attempted[repairKey] || attempted[muniAttemptKey]) continue;
    remainingQueue.push({
      kind: "REPAIR",
      normKey: repairKey,
      contact: c,
      catalogItem: findCatalogForContact(c),
    });
  }

  const attemptedNoEmailCount =
    missingItems.filter((item) => Boolean(attempted[item.normKey])).length +
    brokenContacts.filter((c) => {
      const nk = normalizeMunicipalityLookupKey(c.municipalityName) || c.id;
      return Boolean(
        attempted[`repair:${nk}:${c.email.toLowerCase()}`] || attempted[`repair_muni:${nk}`]
      );
    }).length +
    unknownContacts.filter((c) => {
      const nk = normalizeMunicipalityLookupKey(c.municipalityName) || c.id;
      return Boolean(
        attempted[`repair:${nk}:${c.email.toLowerCase()}`] || attempted[`repair_muni:${nk}`]
      );
    }).length;

  return {
    catalog,
    brokenContacts,
    unknownContacts,
    missingItems,
    remainingQueue,
    stats: {
      totalCatalogMunicipalities: catalog.length,
      coveredMunicipalities,
      missingMunicipalities: missingItems.length,
      brokenContactsToRepair: brokenContacts.length,
      unknownContactsToRepair: unknownContacts.length,
      remainingHarvestQueue: remainingQueue.length,
      attemptedNoEmailCount,
      googleSearchEnabled: Boolean((process.env.GEMINI_API_KEY || "").trim()),
    },
  };
}

export function toSafeClientState(state: FestivoOutreachState): SafeOutreachStateForClient {
  const clock = getBratislavaClock(
    state.settings.activeHoursStart,
    state.settings.activeHoursEnd,
    state.settings.onlyWorkingDays,
    state.settings.allowSaturday
  );
  const cooldown = getEmailCooldownStatus(state);

  const sentTodayCount = state.sends.filter(
    (s) => (s.status === "SENT" || s.status === "BOUNCED") && s.dateBratislava === clock.dateStr
  ).length;

  const remainingToday = Math.max(0, state.settings.dailyLimit - sentTodayCount);
  const { encryptedPass, ...restMailbox } = state.mailbox;
  const { encryptedReoonApiKey, ...restSettings } = state.settings;

  let verifiedSafeOrRole = 0;
  let catchAll = 0;
  let pending = 0;
  let rejected = 0;
  let unknown = 0;

  for (const c of state.contacts) {
    const st = String(c.reoonStatus || "").trim().toLowerCase();
    if (c.bounced || isReoonHardRejectedStatus(st)) {
      rejected++;
    } else if (isReoonStrictApprovedStatus(st)) {
      verifiedSafeOrRole++;
    } else if (st === "catch_all") {
      catchAll++;
    } else if (st === "unknown") {
      unknown++;
    } else if (!c.unsubscribed) {
      pending++;
    }
  }

  const coverage = computeCatalogCoverage(state);

  return {
    settings: {
      ...restSettings,
      hasReoonApiKey:
        Boolean(encryptedReoonApiKey) || Boolean((process.env.REOON_API_KEY || "").trim()),
    },
    mailbox: {
      ...restMailbox,
      hasPassword: Boolean(encryptedPass) || Boolean(process.env.SMTP_PASS),
    },
    campaigns: state.campaigns,
    contacts: state.contacts,
    sends: state.sends.slice(0, 500),
    todayBratislava: clock.dateStr,
    sentTodayCount,
    remainingToday,
    inBusinessHours: clock.allowedNow,
    scheduleNote: clock.note,
    lastSentAt: cooldown.lastSentAt,
    cooldownWaitMinutes: cooldown.waitMinutes,
    reoonStats: {
      verifiedSafeOrRole,
      catchAll,
      pending,
      rejected,
      unknown,
    },
    catalogStats: coverage.stats,
  };
}

async function dispatchSingleEmail(params: {
  mailbox: SmtpMailboxConfig;
  to: string;
  subject: string;
  text: string;
  html?: string;
  inReplyTo?: string;
  references?: string;
  replyToOverride?: string;
  sharedTransporter?: Transporter;
}): Promise<{ ok: boolean; error?: string }> {
  const {
    mailbox,
    to,
    subject,
    text,
    html,
    inReplyTo,
    references,
    replyToOverride,
    sharedTransporter,
  } = params;

  if (mailbox.provider === "resend") {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      return { ok: false, error: "Chýba RESEND_API_KEY v .env.local (alebo prepni na Zoho SMTP)." };
    }
    try {
      const resend = new Resend(apiKey);
      const fromAddr = mailbox.fromEmail || "onboarding@resend.dev";
      const replyAddr = replyToOverride || mailbox.replyTo || fromAddr;
      const customHeaders: Record<string, string> = {};
      if (inReplyTo) {
        customHeaders["In-Reply-To"] = inReplyTo;
      } else {
        customHeaders["List-Unsubscribe"] = `<mailto:${replyAddr}?subject=STOP>`;
      }
      if (references) customHeaders["References"] = references;

      const res = await resend.emails.send({
        from: `${mailbox.displayName || "Festivo.sk"} <${fromAddr}>`,
        to: [to],
        replyTo: replyAddr,
        subject,
        text,
        ...(html ? { html } : {}),
        ...(Object.keys(customHeaders).length > 0 ? { headers: customHeaders } : {}),
      });
      if (res.error) return { ok: false, error: res.error.message };
      return { ok: true };
    } catch (e: unknown) {
      return { ok: false, error: e instanceof Error ? e.message : "Chyba Resend API" };
    }
  }

  // Štandardne Zoho Mail / vlastné SMTP cez Nodemailer
  const host = (mailbox.smtpHost || process.env.SMTP_HOST || "smtp.zoho.eu").trim();
  const port = Number(mailbox.smtpPort || process.env.SMTP_PORT || 465);
  const secure = port === 465 ? true : Boolean(mailbox.smtpSecure);
  const user = (mailbox.smtpUser || mailbox.fromEmail || process.env.SMTP_USER || "").trim();
  const pass = decryptSecret(mailbox.encryptedPass) || (process.env.SMTP_PASS || "").trim();
  const fromEmail = (mailbox.fromEmail || user).trim();

  if (!user || !pass || !fromEmail) {
    return {
      ok: false,
      error: "Najprv vyplň a ulož prihlasovacie údaje k Zoho / SMTP e-mailu v nastaveniach schránky.",
    };
  }

  try {
    const transporter =
      sharedTransporter ||
      nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
        connectionTimeout: 12000,
        greetingTimeout: 12000,
        socketTimeout: 15000,
      });

    const replyAddr = replyToOverride || mailbox.replyTo || fromEmail;
    await transporter.sendMail({
      from: `"${(mailbox.displayName || "Festivo.sk").replace(/"/g, "")}" <${fromEmail}>`,
      to,
      replyTo: replyAddr,
      subject,
      text,
      ...(html ? { html } : {}),
      ...(inReplyTo ? { inReplyTo } : {}),
      ...(references ? { references } : {}),
      ...(!inReplyTo
        ? { headers: { "List-Unsubscribe": `<mailto:${replyAddr}?subject=STOP>` } }
        : {}),
    });

    return { ok: true };
  } catch (e: unknown) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Zlyhalo odoslanie cez SMTP server.",
    };
  }
}

export async function verifyAndTestMailbox(params: {
  testRecipient?: string;
}): Promise<{ ok: boolean; message: string; state: SafeOutreachStateForClient }> {
  const state = await loadOutreachState();
  const mb = state.mailbox;

  if (mb.provider === "smtp") {
    const host = (mb.smtpHost || "smtp.zoho.eu").trim();
    const port = Number(mb.smtpPort || 465);
    const secure = port === 465 ? true : Boolean(mb.smtpSecure);
    const user = (mb.smtpUser || mb.fromEmail).trim();
    const pass = decryptSecret(mb.encryptedPass) || (process.env.SMTP_PASS || "").trim();

    if (!user || !pass) {
      return {
        ok: false,
        message: "Zadaj e-mail a heslo (resp. App Password zo Zoho Mailu) a klikni na Uložiť.",
        state: toSafeClientState(state),
      };
    }

    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
        connectionTimeout: 10000,
      });
      await transporter.verify();
    } catch (e: unknown) {
      const errMsg = e instanceof Error ? e.message : "Nepodarilo sa pripojiť na SMTP server.";
      state.mailbox.lastError = errMsg;
      await saveOutreachState(state);
      return { ok: false, message: `SMTP chyba: ${errMsg}`, state: toSafeClientState(state) };
    }
  }

  if (params.testRecipient && isValidEmail(params.testRecipient.trim())) {
    const sendRes = await dispatchSingleEmail({
      mailbox: mb,
      to: params.testRecipient.trim(),
      subject: "Testovacia správa – Festivo.sk Outreach Systém",
      text: `Dobrý deň,\n\ntoto je testovacia správa z interného štúdia Festivo.sk.\nOdosielacia schránka (${mb.fromEmail}) funguje správne a je pripravená na kampane pre obce a mestá.\n\nTím FESTIVO.SK`,
    });
    if (!sendRes.ok) {
      state.mailbox.lastError = sendRes.error || "Chyba testu";
      await saveOutreachState(state);
      return {
        ok: false,
        message: sendRes.error || "Testovací e-mail sa nepodarilo odoslať.",
        state: toSafeClientState(state),
      };
    }
  }

  state.mailbox.verifiedAt = new Date().toISOString();
  state.mailbox.lastError = null;
  await saveOutreachState(state);

  return {
    ok: true,
    message: params.testRecipient
      ? `Spojenie overené a testovací e-mail odoslaný na ${params.testRecipient}!`
      : "SMTP spojenie so schránkou bolo úspešne overené!",
    state: toSafeClientState(state),
  };
}

function scoreEmailPriority(email: string, contexts: string[] = [], pageHints: string[] = []): number {
  const lower = email.toLowerCase();
  let score = 0;

  if (/^(starosta|starostka|primator|primatorka)@/i.test(lower)) {
    score += 220;
  } else if (/^(starosta|starostka|primator|primatorka)[._-]/i.test(lower)) {
    score += 180;
  } else if (/^(obec|mesto|ou|msu|sekretariat|podatelna|urad)@/i.test(lower)) {
    score += 60;
  } else if (/^(info|kontakt)@/i.test(lower)) {
    score += 40;
  } else if (/(podnet|whistle|protispolocensk|oznameni|korupci|noreply|no-reply)/i.test(lower)) {
    score -= 200;
  } else if (/(dpo|gdpr|kontrolor|skola|ms|kniznica|matrika|stavebny|webmaster|admin|farnost)/i.test(lower)) {
    score -= 60;
  } else {
    score += 15;
  }

  for (const ctx of contexts) {
    const cleanCtx = ctx.replace(/<[^>]+>/g, " ").toLowerCase();
    const mentionsMayor = /(starost[aey]|starostk[ay]|prim[aá]tor|prim[aá]tork|štatutár)/.test(cleanCtx);
    const mentionsExcludedRole = /(zástup|zastup|kontrol[oó]r|matrik|účt|uct|dpo|gdpr|stavebn|tajomník|prednost)/.test(cleanCtx);
    if (mentionsMayor && !mentionsExcludedRole) {
      score += 180;
      break;
    }
  }

  for (const hint of pageHints) {
    if (/(starost|primator|primátor|vedenie)/i.test(hint)) {
      score += 45;
      break;
    }
  }

  return score;
}

export function importRowsIntoState(
  state: FestivoOutreachState,
  rows: string[][]
): { addedCount: number; updatedCount: number; repairedCount: number; skippedCount: number } {
  const existingByEmail = new Map<string, MunicipalContact>();
  const existingByNormName = new Map<string, MunicipalContact>();
  for (const c of state.contacts) {
    existingByEmail.set(c.email.toLowerCase(), c);
    const nk = normalizeMunicipalityLookupKey(c.municipalityName);
    if (nk) existingByNormName.set(nk, c);
  }

  let addedCount = 0;
  let updatedCount = 0;
  let repairedCount = 0;
  let skippedCount = 0;
  const newlyAdded: MunicipalContact[] = [];

  if (!rows || rows.length === 0) {
    return { addedCount, updatedCount, repairedCount, skippedCount };
  }

  // Detekcia hlavičkového riadku a indexov stĺpcov
  let startRow = 0;
  let colName = -1;
  let colMayorEmail = -1;
  let colGeneralEmail = -1;
  let colNewEmail = -1;
  let colOldEmail = -1;
  const colMetaIgnoreSet = new Set<number>();
  let colWeb = -1;
  let colSalutation = -1;
  let colPhone = -1;

  const firstRow = rows[0].map((c) => c.trim().toLowerCase());
  const looksLikeHeader =
    firstRow.some((c) =>
      /(obec|mesto|názov|nazov|e-mail|email|starosta|primátor|primator|web|stránka|telefón|telefon)/i.test(c)
    ) && !firstRow.some((c) => isValidEmail(c));

  if (looksLikeHeader) {
    startRow = 1;
    firstRow.forEach((h, idx) => {
      if (colName === -1 && /(obec|mesto|názov|nazov|organiz|municipality)/i.test(h) && !/web|mail/i.test(h)) {
        colName = idx;
      } else if (/(nov[ýy]\s*e-?mail|opraven[ýy]\s*e-?mail|new[_\s-]*e-?mail)/i.test(h)) {
        colNewEmail = idx;
      } else if (
        /(doteraj[šs][íi]|p[ôo]vodn[ýy]|star[ýy]|neplatn[ýy]|zl[ýy]|old|bad)/i.test(h) &&
        /(e-?mail|mail)/i.test(h)
      ) {
        colOldEmail = idx;
      } else if (/(starost|prim[aá]tor)/i.test(h) && /(mail|kontakt|adresa)/i.test(h)) {
        colMayorEmail = idx;
      } else if (/(e-?mail|mail)/i.test(h)) {
        if (colGeneralEmail === -1) colGeneralEmail = idx;
      } else if (/(web|url|str[aá]nk|dom[eé]n)/i.test(h)) {
        colWeb = idx;
      } else if (/(oslovenie|funkcia|meno)/i.test(h)) {
        colSalutation = idx;
      } else if (/(tel|mobil|číslo|cislo)/i.test(h)) {
        colPhone = idx;
      } else if (/(stav|kateg[óo]ria|d[ôo]vod|pozn[áa]mka|status)/i.test(h)) {
        colMetaIgnoreSet.add(idx);
      }
    });
  }

  for (let rIdx = startRow; rIdx < rows.length; rIdx++) {
    const rawCells = rows[rIdx].map((c) => String(c || "").replace(/^["']|["']$/g, "").trim());
    if (rawCells.every((c) => !c)) continue;

    // Nazbierame všetky platné e-maily v riadku (ak je prítomný stĺpec "Nový e-mail", čítame výhradne z neho!)
    const emailCandidates: { email: string; score: number }[] = [];
    const seenInRow = new Set<string>();

    const scanCell = (cell: string, cIdx: number) => {
      const found = cell.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10}/g) || [];
      for (const f of found) {
        const em = repairTruncatedMunicipalEmail(f);
        if (!isValidEmail(em) || isBlockedFunctionalRecipient(em).blocked || seenInRow.has(em)) continue;
        seenInRow.add(em);
        let sc = scoreEmailPriority(em);
        if (cIdx === colMayorEmail) sc += 250;
        emailCandidates.push({ email: em, score: sc });
      }
    };

    if (colNewEmail >= 0) {
      scanCell(rawCells[colNewEmail] || "", colNewEmail);
    } else {
      rawCells.forEach((cell, cIdx) => {
        if (cIdx === colOldEmail) return;
        scanCell(cell, cIdx);
      });
    }

    if (emailCandidates.length === 0) {
      skippedCount++;
      continue;
    }

    emailCandidates.sort((a, b) => b.score - a.score);
    const cleanEmail = emailCandidates[0].email;
    const secondaryEmails = emailCandidates.slice(1).map((e) => e.email);

    const urlPart =
      (colWeb >= 0 && rawCells[colWeb]) ||
      rawCells.find(
        (p) => !p.includes("@") && (/^(https?:\/\/|www\.)/i.test(p) || /^[a-z0-9-]+\.(sk|eu|com|org)$/i.test(p))
      ) ||
      "";

    const phonePart =
      (colPhone >= 0 && rawCells[colPhone]) ||
      rawCells.find((p) => /^(\+421|0)\s*\d{2,3}[\s/-]?\d{3}[\s/-]?\d{3}/.test(p)) ||
      "";

    const nonSpecialCells = rawCells.filter(
      (p, idx) =>
        p &&
        !p.includes("@") &&
        p !== urlPart &&
        p !== phonePart &&
        idx !== colOldEmail &&
        !colMetaIgnoreSet.has(idx)
    );

    const municipalityName =
      (colName >= 0 && rawCells[colName]) ||
      nonSpecialCells[0] ||
      (urlPart
        ? `Obec (${urlPart.replace(/^https?:\/\/(www\.)?/i, "").split("/")[0]})`
        : `Obec (${cleanEmail.split("@")[1]})`);

    const salutation =
      (colSalutation >= 0 && rawCells[colSalutation]) ||
      nonSpecialCells[1] ||
      (/^mesto\b/i.test(municipalityName) || /prim[aá]tor/i.test(cleanEmail)
        ? "Vážený pán primátor / pani primátorka"
        : "Vážený pán starosta / pani starostka");

    const noteParts: string[] = [];
    if (emailCandidates[0].score >= 150) noteParts.push("Priamy e-mail starostu/primátora");
    if (secondaryEmails.length > 0) {
      noteParts.push(`Ďalšie e-maily zo súboru: ${secondaryEmails.join(", ")}`);
    }

    const existing = existingByEmail.get(cleanEmail);
    if (existing) {
      if (municipalityName && existing.municipalityName.startsWith("Obec (")) {
        existing.municipalityName = municipalityName;
      }
      if (urlPart && !existing.websiteUrl) existing.websiteUrl = urlPart;
      if (phonePart && !existing.phone) existing.phone = phonePart;
      if (
        colNewEmail >= 0 &&
        String(existing.reoonStatus || "").trim().toLowerCase() === "unknown" &&
        !existing.unsubscribed
      ) {
        existing.reoonStatus = "pending";
        existing.reoonCheckedAt = null;
      }
      updatedCount++;
    } else {
      const normName = normalizeMunicipalityLookupKey(municipalityName);
      const byName = normName ? existingByNormName.get(normName) : undefined;
      const isManualStop =
        byName &&
        byName.unsubscribed &&
        !byName.bounced &&
        !isReoonHardRejectedStatus(byName.reoonStatus);
      const isRepairableStatus =
        byName &&
        !isManualStop &&
        (Boolean(byName.bounced) ||
          isReoonHardRejectedStatus(byName.reoonStatus) ||
          String(byName.reoonStatus || "").trim().toLowerCase() === "unknown");

      if (byName && isRepairableStatus) {
        const oldEmail = byName.email;
        existingByEmail.delete(oldEmail.toLowerCase());
        byName.email = cleanEmail;
        if (urlPart) byName.websiteUrl = urlPart;
        if (phonePart && !byName.phone) byName.phone = phonePart;
        byName.unsubscribed = false;
        byName.bounced = false;
        byName.bouncedAt = null;
        byName.bounceReason = undefined;
        byName.reoonStatus = "pending";
        byName.reoonSafeToSend = undefined;
        byName.reoonCheckedAt = null;
        const note = `✏️ Ručne opravený e-mail (${oldEmail} -> ${cleanEmail})`;
        if (!byName.notes.includes(note)) {
          byName.notes = byName.notes ? `${byName.notes} | ${note}` : note;
        }
        existingByEmail.set(cleanEmail, byName);
        repairedCount++;
        updatedCount++;
      } else {
        const newContact: MunicipalContact = {
          id: crypto.randomUUID(),
          municipalityName,
          email: cleanEmail,
          salutation,
          websiteUrl: urlPart,
          phone: phonePart,
          notes: noteParts.join(" • "),
          unsubscribed: false,
          reoonStatus: "pending",
          reoonCheckedAt: null,
          createdAt: new Date().toISOString(),
        };
        newlyAdded.push(newContact);
        existingByEmail.set(cleanEmail, newContact);
        if (normName) existingByNormName.set(normName, newContact);
        addedCount++;
      }
    }
  }

  if (newlyAdded.length > 0) {
    state.contacts.unshift(...newlyAdded);
  }

  return { addedCount, updatedCount, repairedCount, skippedCount };
}

export function importContactsIntoState(
  state: FestivoOutreachState,
  rawText: string
): { addedCount: number; updatedCount: number; repairedCount: number; skippedCount: number } {
  const rows = parseCsvMatrix(rawText);
  return importRowsIntoState(state, rows);
}

const IGNORED_VENDOR_EMAIL_DOMAINS =
  /(webygroup|webyportal|igalileo|galileo|webex|osobnyudaj|lomtec|corageo|moderneobce|teledom|gemernet|eworks|wixpress|sentry|example\.|w3\.org|schema\.org|zdruzeniedeus|e-obce\.sk|obce\.sk|slovakregion\.sk|wordpress|jquery|bootstrap|cloudflare|dobraobec|mojeobce|virtualne|imesto|iobec|trioweb|munipolis|mobilnyrozhlas|municak|digitalneobce|spravcawebu|webhouse|websupport|forpsi|active24|wy\.sk|hostcreators)/i;

function healVendorCorruptedContacts(
  state: FestivoOutreachState,
  reoonCacheMap?: Record<string, ReoonCachedEntry>
): boolean {
  let changed = false;
  const emailInUse = new Map<string, string>();
  for (const c of state.contacts) {
    emailInUse.set(c.email.toLowerCase().trim(), c.id);
  }

  for (const c of state.contacts) {
    const rawNotes = String(c.notes || "");
    if (rawNotes.includes("Opravený kontakt (")) {
      const parts = rawNotes.split(/\s*\|\s*/);
      const seen = new Set<string>();
      const cleaned: string[] = [];
      let repairNotesSeen = 0;
      for (const p of parts) {
        const trimmed = p.trim();
        if (!trimmed) continue;
        if (seen.has(trimmed)) continue;
        if (trimmed.includes("Opravený kontakt (")) {
          repairNotesSeen++;
          if (repairNotesSeen > 2) continue;
        }
        seen.add(trimmed);
        cleaned.push(trimmed);
      }
      const nextNotes = cleaned.join(" | ");
      if (nextNotes !== rawNotes) {
        c.notes = nextNotes;
        changed = true;
      }
    }

    const curEmail = String(c.email || "").trim().toLowerCase();
    if (!IGNORED_VENDOR_EMAIL_DOMAINS.test(curEmail)) continue;

    // Skúsime obnoviť pôvodný ne-vendor e-mail zo záznamov opráv (napr. starosta@starina.sk)
    const histMatches = Array.from(
      rawNotes.matchAll(/Opravený kontakt \(([^)\s]+@[^)\s]+)\s*->/gi)
    );
    let restoredEmail = "";
    for (const m of histMatches) {
      const candidate = String(m[1] || "").trim().toLowerCase();
      if (
        candidate &&
        isValidEmail(candidate) &&
        !IGNORED_VENDOR_EMAIL_DOMAINS.test(candidate) &&
        !isBlockedFunctionalRecipient(candidate).blocked
      ) {
        const owner = emailInUse.get(candidate);
        if (!owner || owner === c.id) {
          restoredEmail = candidate;
          break;
        }
      }
    }

    if (restoredEmail) {
      emailInUse.delete(curEmail);
      c.email = restoredEmail;
      emailInUse.set(restoredEmail, c.id);
      const cached = reoonCacheMap?.[restoredEmail];
      c.reoonStatus = cached?.status || "pending";
      c.reoonSafeToSend = cached?.isSafeToSend;
      c.reoonCheckedAt = cached?.checkedAt || null;
      c.bounced = false;
      c.unsubscribed = false;
      c.bouncedAt = null;
      c.bounceReason = undefined;
      const healNote = `🛠️ Obnovený pôvodný kontakt po vyradení vendor adresy (${curEmail} -> ${restoredEmail})`;
      if (!c.notes.includes(healNote)) {
        c.notes = c.notes ? `${c.notes} | ${healNote}` : healNote;
      }
      changed = true;
    } else if (!c.bounced || !c.unsubscribed) {
      c.bounced = true;
      c.unsubscribed = true;
      c.bouncedAt = c.bouncedAt || new Date().toISOString();
      c.bounceReason = "Vyradený e-mail tvorcu webu (vendor)";
      if (!c.notes.includes(c.bounceReason)) {
        c.notes = c.notes ? `${c.notes} | ${c.bounceReason}` : c.bounceReason;
      }
      changed = true;
    }
  }

  return changed;
}

const NON_LEADERSHIP_LOCAL_RE =
  /^(matrika|skola|skolka|zs|ms|kniznica|dpo|gdpr|zodpovedna|stavebny|kontrolor|hlavnykontrolor|farnost|cintorin|odpad|odpady|uctaren)@/i;

function decodeCloudflareEmail(hex: string): string {
  try {
    const clean = String(hex || "").trim();
    if (clean.length < 4 || clean.length % 2 !== 0) return "";
    const key = parseInt(clean.slice(0, 2), 16);
    if (!Number.isFinite(key)) return "";
    let out = "";
    for (let i = 2; i < clean.length; i += 2) {
      const byte = parseInt(clean.slice(i, i + 2), 16);
      if (!Number.isFinite(byte)) return "";
      out += String.fromCharCode(byte ^ key);
    }
    return out.trim().toLowerCase();
  } catch {
    return "";
  }
}

function deobfuscateEmailText(raw: string): string {
  let out = decodeHtmlEntities(String(raw || ""));
  // Zlúč jednoduché JS reťazce typu "starosta" + "@" + "obec.sk"
  for (let pass = 0; pass < 3; pass++) {
    out = out.replace(
      /['"]([a-zA-Z0-9._%+-]+)['"]\s*\+\s*['"]([a-zA-Z0-9.@_%+-]+)['"]/g,
      "$1$2"
    );
  }
  out = out
    .replace(/(\[at\]|\(at\)|\[zavin[aá][čc]\]|\(zavin[aá][čc]\))/gi, "@")
    .replace(/(\[dot\]|\(dot\)|\[bodka\]|\(bodka\))/gi, ".");
  return out;
}

function extractRankedMunicipalEmails(
  pages: Array<{ url: string; title: string; html: string; text: string }>,
  websiteUrl: string,
  excludeEmails: Set<string>,
  reoonCacheMap: Record<string, ReoonCachedEntry>,
  options?: { disallowCachedUnknown?: boolean }
): Array<{ email: string; score: number; emailType: "starosta" | "urad" }> {
  const evidence = new Map<string, { contexts: string[]; pageHints: string[] }>();
  const siteBaseDomain = extractSpecificDomainKey(websiteUrl);
  const emailScanRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,10}/g;

  const register = (rawEmail: string, ctx: string, hint: string) => {
    const mail = repairTruncatedMunicipalEmail(rawEmail)
      .replace(/^[.,;:'"<>()[\]]+|[.,;:'"<>()[\]]+$/g, "")
      .trim()
      .toLowerCase();
    if (!mail || /\.(png|jpg|jpeg|gif|svg|webp|css|js|pdf|ico|woff|ttf|doc|docx|xls|xlsx)$/i.test(mail)) {
      return;
    }
    if (IGNORED_VENDOR_EMAIL_DOMAINS.test(mail)) return;
    if (NON_LEADERSHIP_LOCAL_RE.test(mail)) return;
    if (!isValidEmail(mail) || isBlockedFunctionalRecipient(mail).blocked) return;
    if (excludeEmails.has(mail)) return;
    const cached = reoonCacheMap[mail];
    if (cached && isReoonHardRejectedStatus(cached.status)) return;
    if (
      options?.disallowCachedUnknown &&
      cached &&
      String(cached.status || "").toLowerCase() === "unknown"
    ) {
      return;
    }

    const entry = evidence.get(mail) || { contexts: [], pageHints: [] };
    entry.contexts.push(ctx);
    entry.pageHints.push(hint);
    evidence.set(mail, entry);
  };

  for (const pg of pages) {
    const hint = `${pg.url} ${pg.title}`;
    const rawHtml = pg.html || "";

    // 1. Cloudflare XOR data-cfemail & /cdn-cgi/l/email-protection#...
    const cfAttrRe = /data-cfemail\s*=\s*["']([0-9a-fA-F]+)["']/gi;
    let cf: RegExpExecArray | null;
    while ((cf = cfAttrRe.exec(rawHtml)) !== null) {
      const decoded = decodeCloudflareEmail(cf[1]);
      if (decoded.includes("@")) {
        register(
          decoded,
          rawHtml.slice(Math.max(0, cf.index - 180), Math.min(rawHtml.length, cf.index + 120)),
          hint
        );
      }
    }
    const cfHrefRe = /\/cdn-cgi\/l\/email-protection#([0-9a-fA-F]+)/gi;
    while ((cf = cfHrefRe.exec(rawHtml)) !== null) {
      const decoded = decodeCloudflareEmail(cf[1]);
      if (decoded.includes("@")) {
        register(
          decoded,
          rawHtml.slice(Math.max(0, cf.index - 180), Math.min(rawHtml.length, cf.index + 120)),
          hint
        );
      }
    }

    // 2. mailto: odkazy s percent/HTML dekódovaním
    const mailtoRe = /href\s*=\s*["']mailto:([^"'?#]+)["']/gi;
    let mm: RegExpExecArray | null;
    while ((mm = mailtoRe.exec(rawHtml)) !== null) {
      let decoded = mm[1];
      try {
        decoded = decodeURIComponent(decoded);
      } catch {
        // ignore bad percent sequence
      }
      decoded = deobfuscateEmailText(decoded);
      const ctx = rawHtml.slice(Math.max(0, mm.index - 180), Math.min(rawHtml.length, mm.index + 120));
      for (const part of decoded.split(/[,;\s]+/)) {
        if (part.includes("@")) register(part, ctx, hint);
      }
    }

    // 3. De-obfuskovaný HTML text (vrátane JS concatenation pred odstránením <script>)
    const sources = [deobfuscateEmailText(pg.text || ""), deobfuscateEmailText(rawHtml)];
    for (const src of sources) {
      let m: RegExpExecArray | null;
      emailScanRe.lastIndex = 0;
      while ((m = emailScanRe.exec(src)) !== null) {
        const ctx = src.slice(Math.max(0, m.index - 180), Math.min(src.length, m.index + 120));
        register(m[0], ctx, hint);
      }
    }
  }

  const ranked = Array.from(evidence.entries()).map(([email, ev]) => {
    const lower = email.toLowerCase();
    const local = lower.split("@")[0] || "";
    const domain = lower.split("@")[1]?.replace(/^www\./, "") || "";
    let score = 0;
    let emailType: "starosta" | "urad" = "urad";

    if (/^(starosta|starostka|primator|primatorka|kancelaria[._-]?primator|sekretariat[._-]?starost)/i.test(local)) {
      score += 280;
      emailType = "starosta";
    } else if (/^(starosta|starostka|primator|primatorka)[._-]/i.test(local)) {
      score += 240;
      emailType = "starosta";
    } else if (/^(obec|ocu|ou|obecnyurad|obecny\.urad|urad|mesto|msu|sekretariat|podatelna|epodatelna|kancelaria)$/i.test(local)) {
      score += 115;
      emailType = "urad";
    } else if (/^(info|kontakt)$/i.test(local)) {
      score += 85;
      emailType = "urad";
    } else {
      score += 25;
    }

    const isGenericFreemail = GENERIC_CATALOG_DOMAINS.has(domain);
    const isOfficialDomain = Boolean(
      siteBaseDomain && (domain === siteBaseDomain || domain.endsWith(`.${siteBaseDomain}`))
    );
    const isContactLikePage = ev.pageHints.some((h) =>
      /(kontakt|starost|primator|primátor|vedenie|samospr[aá]v|urad|úrad|e-obce)/i.test(h)
    );

    for (const ctx of ev.contexts) {
      const cleanCtx = ctx.replace(/<[^>]+>/g, " ").toLowerCase();
      const mentionsMayor = /(starost[aeyk]|starostk[ay]|prim[aá]tor|prim[aá]tork|štatutár)/.test(cleanCtx);
      const mentionsExcludedRole = /(z[aá]stup|viceprim|kontrol[oó]r|matrik|[uú]čt|uct|dpo|gdpr|stavebn|tajomn[ií]k|prednost)/.test(cleanCtx);
      if (mentionsMayor && !mentionsExcludedRole) {
        if (isOfficialDomain || isContactLikePage) {
          score += 195;
          emailType = "starosta";
        } else {
          score += 30;
        }
        break;
      }
    }

    for (const h of ev.pageHints) {
      if (/(starost|primator|primátor|vedenie)/i.test(h)) {
        score += 35;
        break;
      }
    }

    if (isOfficialDomain) {
      score += 220;
    } else if (siteBaseDomain && isGenericFreemail) {
      score -= 60;
    }

    // Prefer cached safe/role addresses
    const cached = reoonCacheMap[lower];
    if (cached && isReoonStrictApprovedStatus(cached.status)) {
      score += 30;
    }

    return { email, score, emailType };
  });

  ranked.sort((a, b) => b.score - a.score);
  return ranked;
}

function toAsciiSlug(text: string): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

let eObceMasterIndexCache: { fetchedAt: number; map: Map<string, string[]> } | null = null;
const EOBCE_INDEX_TTL_MS = 6 * 3600 * 1000;

async function getEObceMasterUrlIndex(): Promise<Map<string, string[]>> {
  if (
    eObceMasterIndexCache &&
    Date.now() - eObceMasterIndexCache.fetchedAt < EOBCE_INDEX_TTL_MS &&
    eObceMasterIndexCache.map.size > 1000
  ) {
    return eObceMasterIndexCache.map;
  }

  const map = new Map<string, string[]>();
  const offsets = [0, 500, 1000, 1500, 2000, 2500];
  const linkRe = /<a[^>]+href=["'](https?:\/\/www\.e-obce\.sk\/obec\/[^"']+\.html)["'][^>]*>([^<]+)<\/a>/gi;

  await Promise.all(
    offsets.map(async (offset) => {
      try {
        const res = await fetch(
          `https://www.e-obce.sk/zoznam_vsetkych_obci.html?strana=${offset}`,
          {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
              "Accept-Language": "sk-SK,sk;q=0.9",
            },
            signal: AbortSignal.timeout(8000),
          }
        );
        if (!res.ok) return;
        const html = await res.text();
        let m: RegExpExecArray | null;
        linkRe.lastIndex = 0;
        while ((m = linkRe.exec(html)) !== null) {
          const url = m[1].trim();
          const label = decodeHtmlEntities(m[2]).trim();
          const nk = normalizeMunicipalityLookupKey(label);
          if (!nk) continue;
          const existing = map.get(nk) || [];
          if (!existing.includes(url)) {
            existing.push(url);
            map.set(nk, existing);
          }
        }
      } catch {
        // Ignore single offset failure
      }
    })
  );

  if (map.size > 500) {
    eObceMasterIndexCache = { fetchedAt: Date.now(), map };
  }
  return map;
}

async function fetchEObceDirectoryContact(
  municipalityName: string,
  excludeEmails: Set<string>,
  reoonCacheMap: Record<string, ReoonCachedEntry>,
  options?: { disallowCachedUnknown?: boolean }
): Promise<{ email: string | null; emailType: "starosta" | "urad"; websiteUrl: string } | null> {
  const districtMatch = municipalityName.match(/\(okres\s+([^)]+)\)/i);
  const districtNorm = districtMatch?.[1]
    ? normalizeMunicipalityLookupKey(districtMatch[1])
    : "";
  const districtSlug = districtMatch?.[1] ? toAsciiSlug(districtMatch[1]) : "";
  const baseName = stripDistrictParens(municipalityName)
    .replace(/^(obec|mesto)\s+/i, "")
    .replace(/^(Bratislava|Košice)\s*[-–]\s*mestsk[áa]\s+[čc]as[ťt]\s+/i, "")
    .trim();
  const baseSlug = toAsciiSlug(baseName);
  const compactSlug = baseSlug.replace(/-/g, "");
  if (!baseSlug || baseSlug.length < 2) return null;

  const baseNorm = normalizeMunicipalityLookupKey(baseName);
  const indexMap = await getEObceMasterUrlIndex();
  const indexUrls = [...(indexMap.get(baseNorm) || [])];

  if (indexUrls.length > 1 && districtSlug) {
    indexUrls.sort((a, b) => {
      const aMatch = a.toLowerCase().includes(districtSlug) ? 1 : 0;
      const bMatch = b.toLowerCase().includes(districtSlug) ? 1 : 0;
      return bMatch - aMatch;
    });
  }

  const candidateUrls: string[] = [...indexUrls];
  const pushUnique = (u: string) => {
    if (u && !candidateUrls.includes(u)) candidateUrls.push(u);
  };

  if (districtSlug) {
    pushUnique(`https://www.e-obce.sk/obec/${baseSlug}-${districtSlug}/${baseSlug}-${districtSlug}.html`);
    pushUnique(`https://www.e-obce.sk/obec/${baseSlug}-${districtSlug}/${baseSlug}.html`);
    pushUnique(`https://www.e-obce.sk/obec/${baseSlug}_${districtSlug}/${baseSlug}.html`);
  }
  pushUnique(`https://www.e-obce.sk/obec/${compactSlug}/${baseSlug}.html`);
  pushUnique(`https://www.e-obce.sk/obec/${baseSlug}/${baseSlug}.html`);

  for (const url of candidateUrls) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "Accept-Language": "sk-SK,sk;q=0.9",
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const html = await res.text();
      if (!html || html.length < 500) continue;

      // Pri rovnomenných obciach v rôznych okresoch overíme zhodu okresu na karte e-obce.sk
      if (indexUrls.length > 1 && districtNorm) {
        const okresMatch = html.match(/Okres:\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
        if (okresMatch?.[1]) {
          const pageOkresNorm = normalizeMunicipalityLookupKey(
            decodeHtmlEntities(okresMatch[1].replace(/<[^>]+>/g, " "))
          );
          if (pageOkresNorm && !pageOkresNorm.includes(districtNorm) && !districtNorm.includes(pageOkresNorm)) {
            continue;
          }
        }
      }

      let discoveredWeb = "";
      const webCellMatch = html.match(/Web:\s*<\/div>\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
      if (webCellMatch?.[1]) {
        const hrefMatch = webCellMatch[1].match(/href\s*=\s*["'](https?:\/\/[^"']+)["']/i);
        if (hrefMatch?.[1] && !/(e-obce\.sk|facebook\.com|instagram\.com)/i.test(hrefMatch[1])) {
          discoveredWeb = hrefMatch[1].trim();
        }
      }

      const emailCellMatch = html.match(/Email:\s*<\/div>\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i);
      const cellHtml = emailCellMatch?.[1] || "";

      if (cellHtml) {
        const ranked = extractRankedMunicipalEmails(
          [{ url, title: municipalityName, html: cellHtml, text: "" }],
          discoveredWeb,
          excludeEmails,
          reoonCacheMap,
          options
        );
        if (ranked.length > 0) {
          return {
            email: ranked[0].email,
            emailType: ranked[0].emailType,
            websiteUrl: discoveredWeb,
          };
        }
      }

      if (discoveredWeb) {
        return {
          email: null,
          emailType: "urad",
          websiteUrl: discoveredWeb,
        };
      }
    } catch {
      // Ignore unreachable directory page
    }
  }
  return null;
}

async function guessSlovakMunicipalWebsite(municipalityName: string): Promise<string> {
  const baseName = stripDistrictParens(municipalityName)
    .replace(/^(obec|mesto)\s+/i, "")
    .trim();
  const hyphenSlug = toAsciiSlug(baseName);
  const compactSlug = hyphenSlug.replace(/-/g, "");
  if (!compactSlug || compactSlug.length < 3) return "";

  const normalizedTarget = normalizeMunicipalityLookupKey(baseName);
  const candidates = Array.from(
    new Set([
      `https://www.obec${compactSlug}.sk`,
      `https://www.${compactSlug}.sk`,
      `https://obec${compactSlug}.sk`,
      `https://${compactSlug}.sk`,
      `https://www.obec-${hyphenSlug}.sk`,
      `https://www.${hyphenSlug}.sk`,
      `https://www.mesto${compactSlug}.sk`,
      `https://www.${compactSlug}.dcom.sk`,
    ])
  );

  const probeCandidate = async (url: string): Promise<string> => {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "Accept-Language": "sk-SK,sk;q=0.9",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) return "";
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (!ct.includes("html")) return "";
      const html = (await res.text()).slice(0, 6000);
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      const titleNorm = decodeHtmlEntities(titleMatch?.[1] || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      const bodyNorm = decodeHtmlEntities(
        `${h1Match?.[1] || ""} ${html.slice(0, 3000)}`.replace(/<[^>]+>/g, " ")
      )
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      const muniKw = /(obec|mesto|ofici[aá]ln|samospr[aá]v|[uú]rad|starost)/i;
      if (
        normalizedTarget.length >= 3 &&
        ((titleNorm.includes(normalizedTarget) && muniKw.test(titleNorm)) ||
          (bodyNorm.includes(normalizedTarget) && muniKw.test(bodyNorm)))
      ) {
        return res.url || url;
      }
      return "";
    } catch {
      return "";
    }
  };

  for (let i = 0; i < candidates.length; i += 3) {
    const chunk = candidates.slice(i, i + 3);
    const results = await Promise.all(chunk.map((u) => probeCandidate(u)));
    const hit = results.find(Boolean);
    if (hit) return hit;
  }
  return "";
}

async function fetchWikipediaMunicipalWebsite(municipalityName: string): Promise<string> {
  const baseName = stripDistrictParens(municipalityName)
    .replace(/^(obec|mesto)\s+/i, "")
    .trim();
  if (!baseName || baseName.length < 2) return "";
  const baseSlug = toAsciiSlug(baseName);
  const compactSlug = baseSlug.replace(/-/g, "");

  try {
    const wikiUrl = `https://sk.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      `${baseName} obec Slovensko`
    )}&gsrlimit=2&prop=extlinks&format=json`;
    const res = await fetch(wikiUrl, {
      headers: {
        "User-Agent": "FestivoOutreach/1.0 (https://festivo.sk)",
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return "";
    const json = (await res.json()) as {
      query?: { pages?: Record<string, { extlinks?: Array<{ "*": string }> }> };
    };
    const pages = Object.values(json?.query?.pages || {});
    const excludeHostRe =
      /(wikipedia|wikimedia|freemap|e-obce|obce\.sk|statistics\.sk|susr|slovakregion|slov-lex|pamiatky|registerkultury|zbgis|civil\.gov|pravda\.sk|sme\.sk|aktuality|facebook|youtube|google|instagram)/i;
    const candidates = pages
      .flatMap((p) => (p.extlinks || []).map((e) => String(e?.["*"] || "").trim()))
      .filter((u) => /^https?:\/\//i.test(u) && /\.sk(\/|$)|\.eu(\/|$)/i.test(u) && !excludeHostRe.test(u));

    if (candidates.length === 0) return "";

    candidates.sort((a, b) => {
      const scoreUrl = (u: string) => {
        try {
          const host = new URL(u).hostname.toLowerCase();
          let s = 0;
          if (compactSlug && host.includes(compactSlug)) s += 50;
          if (baseSlug && host.includes(baseSlug)) s += 30;
          if (host.includes("obec") || host.includes("mesto")) s += 20;
          if (u.startsWith("https://")) s += 5;
          return s;
        } catch {
          return -10;
        }
      };
      return scoreUrl(b) - scoreUrl(a);
    });

    const best = candidates[0];
    const check = validatePublicTargetUrl(best);
    return check.valid ? check.normalizedUrl : "";
  } catch {
    return "";
  }
}

async function searchMunicipalityViaGoogleGrounding(
  municipalityName: string,
  excludeEmails: Set<string>,
  reoonCacheMap: Record<string, ReoonCachedEntry>,
  options?: { disallowCachedUnknown?: boolean }
): Promise<{
  websiteUrl: string;
  email: string | null;
  emailType: "starosta" | "urad";
  phone: string;
} | null> {
  const geminiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!geminiKey) return null;

  const excludedList = Array.from(excludeEmails).slice(0, 5);
  const prompt = `Vyhľadaj na Google oficiálnu webstránku a aktuálny kontaktný e-mail starostu alebo obecného úradu pre slovenskú obec/mesto: "${municipalityName}".
Hľadaj napríklad: "${municipalityName}" starosta OR "obecný úrad" kontakt email.
Pravidlá:
- Uprednostni priamy e-mail starostu/primátora (napr. starosta@...), inak oficiálny e-mail obecného úradu (napr. obec@..., info@obec...) na vlastnej doméne obce.
- Nikdy si e-mail nevymýšľaj! Ak ho vo výsledkoch Google nenájdeš, vráť null.
- Ignoruj tieto vylúčené/neplatné adresy: ${excludedList.length > 0 ? excludedList.join(", ") : "žiadne"}.
- Vráť IBA čistý JSON objekt bez ďalšieho textu v tomto tvare:
{"websiteUrl": "https://... alebo prázdny reťazec", "email": "adresa@... alebo null", "emailType": "starosta" | "urad", "phone": "číslo alebo prázdny reťazec"}`;

  const models = ["gemini-2.5-flash", "gemini-2.0-flash"];
  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          geminiKey
        )}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            tools: [{ google_search: {} }],
            generationConfig: {
              temperature: 0.1,
            },
          }),
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!res.ok) {
        if (res.status === 400 || res.status === 404) continue;
        break;
      }
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = (json.candidates?.[0]?.content?.parts || [])
        .map((p) => p.text || "")
        .join("\n")
        .trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) continue;

      const parsed = JSON.parse(jsonMatch[0]) as {
        websiteUrl?: string | null;
        email?: string | null;
        emailType?: string;
        phone?: string | null;
      };

      let websiteUrl = "";
      const rawWeb = String(parsed.websiteUrl || "").trim();
      if (
        rawWeb &&
        !/(e-obce\.sk|obce\.sk|facebook\.com|wikipedia\.org|zlatestranky|finstat|azet\.sk|zoznam\.sk)/i.test(
          rawWeb
        )
      ) {
        const wCheck = validatePublicTargetUrl(rawWeb);
        if (wCheck.valid) websiteUrl = wCheck.normalizedUrl;
      }

      let validEmail: string | null = null;
      const rawEmail = String(parsed.email || "").trim().toLowerCase();
      if (rawEmail && rawEmail !== "null") {
        const em = repairTruncatedMunicipalEmail(rawEmail)
          .replace(/^[.,;:'"<>()[\]]+|[.,;:'"<>()[\]]+$/g, "")
          .trim()
          .toLowerCase();
        const cached = reoonCacheMap[em];
        const isDisallowedUnknown =
          Boolean(options?.disallowCachedUnknown) &&
          Boolean(cached) &&
          String(cached?.status || "").toLowerCase() === "unknown";
        if (
          em &&
          isValidEmail(em) &&
          !IGNORED_VENDOR_EMAIL_DOMAINS.test(em) &&
          !NON_LEADERSHIP_LOCAL_RE.test(em) &&
          !isBlockedFunctionalRecipient(em).blocked &&
          !excludeEmails.has(em) &&
          (!cached || !isReoonHardRejectedStatus(cached.status)) &&
          !isDisallowedUnknown
        ) {
          validEmail = em;
        }
      }

      if (!websiteUrl && !validEmail) return null;

      const emailType: "starosta" | "urad" =
        parsed.emailType === "starosta" ||
        (validEmail !== null && /^(starosta|starostka|primator|primatorka)/i.test(validEmail))
          ? "starosta"
          : "urad";

      return {
        websiteUrl,
        email: validEmail,
        emailType,
        phone: String(parsed.phone || "").trim(),
      };
    } catch {
      // Pri timeout/abort zbytočne nevoláme druhý model (šetrí 60s Vercel limit)
      break;
    }
  }
  return null;
}

export async function harvestMunicipalContactsFromUrls(
  urlsText: string
): Promise<{
  harvested: Array<{
    url: string;
    municipalityName: string;
    emails: string[];
    emailType: "starosta" | "vseobecny" | "none";
    error?: string;
  }>;
  addedCount: number;
  state: SafeOutreachStateForClient;
}> {
  const rawUrls = String(urlsText || "")
    .split(/[\r\n,;]+/)
    .map((u) => u.trim())
    .filter(Boolean)
    .slice(0, 15); // Max 15 webov obcí na jednu dávku

  const [state, reoonCacheMap] = await Promise.all([
    loadOutreachState(),
    loadReoonCacheMap(),
  ]);
  const existingByEmail = new Map(state.contacts.map((c) => [c.email.toLowerCase(), c]));
  const harvested: Array<{
    url: string;
    municipalityName: string;
    emails: string[];
    emailType: "starosta" | "vseobecny" | "none";
    error?: string;
  }> = [];
  let addedCount = 0;

  for (const rawUrl of rawUrls) {
    const check = validatePublicTargetUrl(rawUrl);
    if (!check.valid) {
      harvested.push({
        url: rawUrl,
        municipalityName: rawUrl,
        emails: [],
        emailType: "none",
        error: check.error || "Neplatná URL",
      });
      continue;
    }

    try {
      // focusMode: "contacts" prioritizuje podstránky /starosta, /primator, /vedenie-obce a /kontakty
      const crawl = await crawlMunicipalWebsite(check.normalizedUrl, {
        maxPages: 10,
        maxDocs: 5,
        focusMode: "contacts",
      });

      if (!crawl.reachable || crawl.pages.length === 0) {
        harvested.push({
          url: check.normalizedUrl,
          municipalityName: rawUrl,
          emails: [],
          emailType: "none",
          error: "Web obce je nedostupný",
        });
        continue;
      }

      const homeTitle = crawl.pages[0]?.title || "";
      let guessName = homeTitle
        .split(/[-|–•]/)[0]
        .replace(/oficiálna stránka|webové sídlo|vitajte/gi, "")
        .trim();
      if (!guessName || guessName.length < 3) {
        const host = new URL(crawl.rootUrl).hostname.replace(/^www\./i, "");
        guessName = `Obec ${host.split(".")[0]}`;
      }

      let foundPhone = "";
      for (const pg of crawl.pages) {
        if (!foundPhone) {
          const telMatch = pg.text.match(/(\+421|0)\s*\d{2,3}[\s/-]?\d{3}[\s/-]?\d{3}/);
          if (telMatch) foundPhone = telMatch[0].trim();
        }
      }

      const scoredEmails = extractRankedMunicipalEmails(
        crawl.pages,
        crawl.rootUrl,
        new Set(),
        reoonCacheMap
      );
      const top = scoredEmails[0];
      const rankedEmails = scoredEmails.map((s) => s.email);
      const emailType: "starosta" | "vseobecny" | "none" = !top
        ? "none"
        : top.emailType === "starosta"
        ? "starosta"
        : "vseobecny";

      if (top && !existingByEmail.has(top.email)) {
        const roleLabel =
          emailType === "starosta"
            ? "Priamy e-mail starostu/primátora"
            : "Všeobecný e-mail úradu (priamy e-mail starostu sa na webe nenašiel)";
        const cached = reoonCacheMap[top.email];

        const newContact: MunicipalContact = {
          id: crypto.randomUUID(),
          municipalityName: guessName.slice(0, 100),
          email: top.email,
          salutation: /^mesto\b/i.test(guessName)
            ? "Vážený pán primátor / pani primátorka"
            : "Vážený pán starosta / pani starostka",
          websiteUrl: crawl.rootUrl,
          phone: foundPhone,
          notes:
            rankedEmails.length > 1
              ? `${roleLabel} • Ďalšie e-maily: ${rankedEmails.slice(1, 4).join(", ")}`
              : roleLabel,
          unsubscribed: false,
          reoonStatus: cached?.status || "pending",
          reoonSafeToSend: cached?.isSafeToSend,
          reoonCheckedAt: cached?.checkedAt || null,
          emailType: top.emailType,
          createdAt: new Date().toISOString(),
        };
        state.contacts.unshift(newContact);
        existingByEmail.set(top.email, newContact);
        addedCount++;
      }

      harvested.push({
        url: crawl.rootUrl,
        municipalityName: guessName,
        emails: rankedEmails.slice(0, 5),
        emailType,
      });
    } catch (e: unknown) {
      harvested.push({
        url: check.normalizedUrl,
        municipalityName: rawUrl,
        emails: [],
        emailType: "none",
        error: e instanceof Error ? e.message : "Chyba pri sťahovaní",
      });
    }
  }

  if (addedCount > 0) {
    await saveOutreachState(state);
  }

  return { harvested, addedCount, state: toSafeClientState(state) };
}

export async function harvestMissingAndBrokenMunicipalitiesBatch(options?: {
  batchSize?: number;
  resetAttempted?: boolean;
}): Promise<{
  ok: boolean;
  processedInBatch: number;
  addedNewCount: number;
  repairedBrokenCount: number;
  mayorEmailsFound: number;
  officeEmailsFound: number;
  notFoundInBatch: number;
  remainingQueueCount: number;
  sampleFinds: Array<{
    municipalityName: string;
    email: string;
    emailType: "starosta" | "urad";
    action: "ADDED" | "REPAIRED";
  }>;
  state: SafeOutreachStateForClient;
}> {
  const [state, reoonCacheMap] = await Promise.all([
    loadOutreachState(),
    loadReoonCacheMap(),
  ]);

  const healedCorrupted = healVendorCorruptedContacts(state, reoonCacheMap);

  if (options?.resetAttempted) {
    state.harvestAttemptedAt = {};
  } else if (!state.harvestAttemptedAt) {
    state.harvestAttemptedAt = {};
  }

  const coverage = computeCatalogCoverage(state);
  const batchLimit = Math.max(1, Math.min(15, Number(options?.batchSize || 8) || 8));
  const batchItems = coverage.remainingQueue.slice(0, batchLimit);

  if (batchItems.length === 0) {
    if (options?.resetAttempted || healedCorrupted) {
      await saveOutreachState(state);
    }
    return {
      ok: true,
      processedInBatch: 0,
      addedNewCount: 0,
      repairedBrokenCount: 0,
      mayorEmailsFound: 0,
      officeEmailsFound: 0,
      notFoundInBatch: 0,
      remainingQueueCount: 0,
      sampleFinds: [],
      state: toSafeClientState(state),
    };
  }

  type HarvestOutcome = {
    item: (typeof batchItems)[number];
    found: {
      email: string;
      emailType: "starosta" | "urad";
      websiteUrl: string;
      phone: string;
      source: string;
    } | null;
  };

  // Všetky e-maily patriace iným aktívnym kontaktom vylúčime, aby sme nebrali duplicity iných obcí
  const allActiveEmails = new Map<string, string>();
  for (const c of state.contacts) {
    if (!c.bounced && c.email) {
      allActiveEmails.set(c.email.toLowerCase().trim(), c.id);
    }
  }

  const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
    Promise.race([
      promise,
      new Promise<T>((resolve) => {
        const t = setTimeout(() => resolve(fallback), ms);
        if (typeof (t as NodeJS.Timeout).unref === "function") {
          (t as NodeJS.Timeout).unref();
        }
      }),
    ]);

  const outcomes: Array<HarvestOutcome | undefined> = new Array(batchItems.length);
  let cursor = 0;
  const CONCURRENCY = Math.min(4, batchItems.length);
  const batchDeadline = Date.now() + 36_000;

  const worker = async () => {
    while (true) {
      if (Date.now() >= batchDeadline) return;
      const idx = cursor++;
      if (idx >= batchItems.length) return;
      const item = batchItems[idx];

      const municipalityName =
        item.kind === "REPAIR" ? item.contact.municipalityName : item.catalogItem.municipalityName;
      let websiteUrl =
        item.kind === "REPAIR"
          ? item.contact.websiteUrl || item.catalogItem?.websiteUrl || ""
          : item.catalogItem.websiteUrl || "";

      const excludeEmails = new Set<string>();
      const ownContactId = item.kind === "REPAIR" ? item.contact.id : "";
      for (const [em, ownerId] of allActiveEmails.entries()) {
        if (ownerId !== ownContactId) excludeEmails.add(em);
      }
      if (item.kind === "REPAIR") {
        if (item.contact.email) excludeEmails.add(item.contact.email.toLowerCase().trim());
        const histNote = String(item.contact.notes || "");
        if (histNote.includes("Opravený kontakt")) {
          const histMatches = histNote.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10}/g) || [];
          for (const hm of histMatches) excludeEmails.add(hm.toLowerCase().trim());
        }
      }

      const disallowCachedUnknown =
        item.kind === "REPAIR" &&
        !item.contact.bounced &&
        String(item.contact.reoonStatus || "").toLowerCase() === "unknown";
      const filterOpts = { disallowCachedUnknown };

      const triedOrigins = new Set<string>();
      const getOriginKey = (u: string): string => {
        try {
          return new URL(u).origin.replace(/^https?:\/\/www\./i, "https://").toLowerCase();
        } catch {
          return u.trim().toLowerCase();
        }
      };

      const crawlWebsiteForEmail = async (
        targetUrl: string
      ): Promise<HarvestOutcome["found"]> => {
        const cleanTarget = String(targetUrl || "").trim();
        if (!cleanTarget) return null;
        const originKey = getOriginKey(cleanTarget);
        if (triedOrigins.has(originKey)) return null;
        triedOrigins.add(originKey);

        const check = validatePublicTargetUrl(cleanTarget);
        if (!check.valid) return null;

        // concurrency: 1 zabraňuje anti-burst blokáciám na Webygroup / Lego2 obecných portáloch
        const crawl = await crawlMunicipalWebsite(check.normalizedUrl, {
          maxPages: 5,
          maxDocs: 0,
          focusMode: "contacts",
          concurrency: 1,
          timeBudgetMs: 7000,
        });
        if (!crawl.reachable || crawl.pages.length === 0) return null;

        const effectiveUrl = crawl.rootUrl || cleanTarget;
        triedOrigins.add(getOriginKey(effectiveUrl));

        const ranked = extractRankedMunicipalEmails(
          crawl.pages,
          effectiveUrl,
          excludeEmails,
          reoonCacheMap,
          filterOpts
        );
        if (ranked.length > 0) {
          let phone = "";
          for (const pg of crawl.pages) {
            const tm = pg.text.match(/(\+421|0)\s*\d{2,3}[\s/-]?\d{3}[\s/-]?\d{3}/);
            if (tm) {
              phone = tm[0].trim();
              break;
            }
          }
          return {
            email: ranked[0].email,
            emailType: ranked[0].emailType,
            websiteUrl: effectiveUrl,
            phone,
            source: "web",
          };
        }

        // Dve malé dávky po 3 podstránkach (max ~5 s namiesto 21 s)
        let origin = "";
        try {
          origin = new URL(effectiveUrl).origin;
        } catch {
          origin = "";
        }
        if (origin) {
          const directChunks = [
            ["/kontakt", "/kontakty", "/starosta"],
            ["/obec/samosprava/", "/obecny-urad", "/vedenie-obce"],
          ];
          for (const chunk of directChunks) {
            const extraPages: Array<{ url: string; title: string; html: string; text: string }> = [];
            await Promise.all(
              chunk.map(async (p) => {
                const subUrl = `${origin}${p}`;
                try {
                  const r = await fetch(subUrl, {
                    headers: {
                      "User-Agent":
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                      "Accept-Language": "sk-SK,sk;q=0.9",
                    },
                    signal: AbortSignal.timeout(2500),
                  });
                  if (!r.ok) return;
                  const ct = (r.headers.get("content-type") || "").toLowerCase();
                  if (!ct.includes("html")) return;
                  const html = await r.text();
                  if (html.length > 200) {
                    extraPages.push({ url: r.url || subUrl, title: municipalityName, html, text: "" });
                  }
                } catch {
                  // ignore unreachable subpage
                }
              })
            );
            if (extraPages.length > 0) {
              const extraRanked = extractRankedMunicipalEmails(
                extraPages,
                effectiveUrl,
                excludeEmails,
                reoonCacheMap,
                filterOpts
              );
              if (extraRanked.length > 0) {
                return {
                  email: extraRanked[0].email,
                  emailType: extraRanked[0].emailType,
                  websiteUrl: effectiveUrl,
                  phone: "",
                  source: "web-subpage",
                };
              }
            }
          }
        }
        return null;
      };

      const discoverForMunicipality = async (): Promise<HarvestOutcome["found"]> => {
        let found: HarvestOutcome["found"] = null;
        let eObceFallback: { email: string | null; emailType: "starosta" | "urad"; websiteUrl: string } | null = null;

        try {
          // Krok 1: Crawl známej oficiálnej stránky obce
          if (websiteUrl) {
            found = await crawlWebsiteForEmail(websiteUrl);
            if (found?.websiteUrl) websiteUrl = found.websiteUrl;
          }

          // Krok 2: Objavenie oficiálneho webu (e-obce.sk -> uhádnutie domény -> Wikipedia SR) + jeho crawl
          if (!found) {
            const dirHit = await fetchEObceDirectoryContact(
              municipalityName,
              excludeEmails,
              reoonCacheMap,
              filterOpts
            );
            if (dirHit) {
              eObceFallback = dirHit;
              if (dirHit.websiteUrl) {
                const crawledDirWeb = await crawlWebsiteForEmail(dirHit.websiteUrl);
                if (crawledDirWeb) {
                  found = crawledDirWeb;
                } else if (!websiteUrl) {
                  websiteUrl = dirHit.websiteUrl;
                }
              }
            }
          }

          if (!found) {
            const guessedUrl = await guessSlovakMunicipalWebsite(municipalityName);
            if (guessedUrl) {
              const crawledGuess = await crawlWebsiteForEmail(guessedUrl);
              if (crawledGuess) {
                found = crawledGuess;
              } else if (!websiteUrl) {
                websiteUrl = guessedUrl;
              }
            }
          }

          if (!found) {
            const wikiUrl = await fetchWikipediaMunicipalWebsite(municipalityName);
            if (wikiUrl) {
              const crawledWiki = await crawlWebsiteForEmail(wikiUrl);
              if (crawledWiki) {
                found = crawledWiki;
              } else if (!websiteUrl) {
                websiteUrl = wikiUrl;
              }
            }
          }

          // Krok 3: Skutočné Google vyhľadávanie cez Gemini Grounding
          if (!found) {
            const gHit = await searchMunicipalityViaGoogleGrounding(
              municipalityName,
              excludeEmails,
              reoonCacheMap,
              filterOpts
            );
            if (gHit) {
              if (gHit.websiteUrl) {
                const crawledGoogleWeb = await crawlWebsiteForEmail(gHit.websiteUrl);
                if (crawledGoogleWeb) {
                  found = crawledGoogleWeb;
                  if (!found.phone && gHit.phone) found.phone = gHit.phone;
                } else if (!websiteUrl) {
                  websiteUrl = gHit.websiteUrl;
                }
              }
              if (!found && gHit.email) {
                found = {
                  email: gHit.email,
                  emailType: gHit.emailType,
                  websiteUrl: gHit.websiteUrl || websiteUrl,
                  phone: gHit.phone,
                  source: "google-search",
                };
              }
            }
          }

          // Krok 4: Záložný fallback (e-obce.sk e-mail -> pôvodný Excel e-mail)
          if (!found && eObceFallback?.email) {
            found = {
              email: eObceFallback.email,
              emailType: eObceFallback.emailType,
              websiteUrl: eObceFallback.websiteUrl || websiteUrl,
              phone: "",
              source: "e-obce.sk",
            };
          }

          if (
            !found &&
            item.kind === "MISSING" &&
            item.catalogItem.excelEmail &&
            isValidEmail(item.catalogItem.excelEmail) &&
            !IGNORED_VENDOR_EMAIL_DOMAINS.test(item.catalogItem.excelEmail) &&
            !excludeEmails.has(item.catalogItem.excelEmail) &&
            !isBlockedFunctionalRecipient(item.catalogItem.excelEmail).blocked
          ) {
            const em = item.catalogItem.excelEmail.toLowerCase();
            const cached = reoonCacheMap[em];
            const isDisallowedUnknown =
              disallowCachedUnknown &&
              Boolean(cached) &&
              String(cached?.status || "").toLowerCase() === "unknown";
            if ((!cached || !isReoonHardRejectedStatus(cached.status)) && !isDisallowedUnknown) {
              found = {
                email: em,
                emailType: /^(starosta|starostka|primator|primatorka)/i.test(em)
                  ? "starosta"
                  : "urad",
                websiteUrl,
                phone: "",
                source: "excel",
              };
            }
          }
        } catch {
          found = null;
        }
        return found;
      };

      const found = await withTimeout(discoverForMunicipality(), 16_000, null);
      outcomes[idx] = { item, found };
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  const existingByEmail = new Map<string, MunicipalContact>();
  for (const c of state.contacts) {
    existingByEmail.set(c.email.toLowerCase(), c);
  }

  let actualProcessedCount = 0;
  let addedNewCount = 0;
  let repairedBrokenCount = 0;
  let mayorEmailsFound = 0;
  let officeEmailsFound = 0;
  let notFoundInBatch = 0;
  const sampleFinds: Array<{
    municipalityName: string;
    email: string;
    emailType: "starosta" | "urad";
    action: "ADDED" | "REPAIRED";
  }> = [];
  const nowIso = new Date().toISOString();

  for (const outcome of outcomes) {
    if (!outcome) continue;
    actualProcessedCount++;
    const { item, found } = outcome;
    state.harvestAttemptedAt![item.normKey] = nowIso;

    if (item.kind === "REPAIR") {
      const muniNk = normalizeMunicipalityLookupKey(item.contact.municipalityName) || item.contact.id;
      state.harvestAttemptedAt![`repair_muni:${muniNk}`] = nowIso;
    }

    if (!found) {
      notFoundInBatch++;
      continue;
    }

    const cached = reoonCacheMap[found.email];

    if (item.kind === "REPAIR") {
      const target = state.contacts.find((c) => c.id === item.contact.id);
      if (!target) {
        notFoundInBatch++;
        continue;
      }

      const duplicate = existingByEmail.get(found.email);
      if (duplicate && duplicate.id !== target.id) {
        notFoundInBatch++;
        continue;
      }

      const oldEmail = target.email;
      const muniNk = normalizeMunicipalityLookupKey(target.municipalityName) || target.id;
      existingByEmail.delete(oldEmail.toLowerCase());
      target.email = found.email;
      if (found.websiteUrl) target.websiteUrl = found.websiteUrl;
      if (found.phone && !target.phone) target.phone = found.phone;
      target.unsubscribed = false;
      target.bounced = false;
      target.bouncedAt = null;
      target.bounceReason = undefined;
      target.reoonStatus = cached?.status || "pending";
      target.reoonSafeToSend = cached?.isSafeToSend;
      target.reoonCheckedAt = cached?.checkedAt || null;
      target.emailType = found.emailType;
      const note = `🔄 Opravený kontakt (${oldEmail} -> ${found.email}, zdroj: ${found.source})`;
      if (!target.notes.includes(note)) {
        target.notes = target.notes ? `${target.notes} | ${note}` : note;
      }
      existingByEmail.set(found.email, target);
      state.harvestAttemptedAt![`repair_muni:${muniNk}`] = nowIso;
      state.harvestAttemptedAt![`repair:${muniNk}:${found.email.toLowerCase()}`] = nowIso;
      repairedBrokenCount++;
      if (found.emailType === "starosta") mayorEmailsFound++;
      else officeEmailsFound++;
      sampleFinds.push({
        municipalityName: target.municipalityName,
        email: found.email,
        emailType: found.emailType,
        action: "REPAIRED",
      });
    } else {
      const duplicate = existingByEmail.get(found.email);
      if (duplicate && !duplicate.bounced) {
        notFoundInBatch++;
        continue;
      }

      const name = item.catalogItem.municipalityName;
      const newContact: MunicipalContact = {
        id: crypto.randomUUID(),
        municipalityName: name,
        email: found.email,
        salutation: /^mesto\b/i.test(name) || /prim[aá]tor/i.test(found.email)
          ? "Vážený pán primátor / pani primátorka"
          : "Vážený pán starosta / pani starostka",
        websiteUrl: found.websiteUrl || item.catalogItem.websiteUrl || "",
        phone: found.phone,
        notes: `${
          found.emailType === "starosta" ? "Priamy e-mail starostu/primátora" : "Všeobecný e-mail úradu"
        } (Auto-Doťažovač SR, zdroj: ${found.source})`,
        unsubscribed: false,
        reoonStatus: cached?.status || "pending",
        reoonSafeToSend: cached?.isSafeToSend,
        reoonCheckedAt: cached?.checkedAt || null,
        emailType: found.emailType,
        createdAt: nowIso,
      };
      state.contacts.unshift(newContact);
      existingByEmail.set(found.email, newContact);
      addedNewCount++;
      if (found.emailType === "starosta") mayorEmailsFound++;
      else officeEmailsFound++;
      sampleFinds.push({
        municipalityName: name,
        email: found.email,
        emailType: found.emailType,
        action: "ADDED",
      });
    }
  }

  await saveOutreachState(state);
  const updatedCoverage = computeCatalogCoverage(state);

  return {
    ok: true,
    processedInBatch: actualProcessedCount,
    addedNewCount,
    repairedBrokenCount,
    mayorEmailsFound,
    officeEmailsFound,
    notFoundInBatch,
    remainingQueueCount: updatedCoverage.stats.remainingHarvestQueue,
    sampleFinds,
    state: toSafeClientState(state),
  };
}

function applyReoonEntriesToState(
  state: FestivoOutreachState,
  entriesByEmail: Map<string, ReoonCachedEntry>
): {
  approvedCount: number;
  catchAllCount: number;
  rejectedCount: number;
  unknownCount: number;
} {
  let approvedCount = 0;
  let catchAllCount = 0;
  let rejectedCount = 0;
  let unknownCount = 0;

  for (const c of state.contacts) {
    const em = String(c.email || "").trim().toLowerCase();
    const entry = entriesByEmail.get(em);
    if (!entry) continue;

    c.reoonStatus = entry.status;
    c.reoonSafeToSend = entry.isSafeToSend;
    c.reoonCheckedAt = entry.checkedAt;

    if (isReoonStrictApprovedStatus(entry.status)) {
      approvedCount++;
    } else if (isReoonHardRejectedStatus(entry.status)) {
      c.unsubscribed = true;
      c.bounced = true;
      c.bouncedAt = c.bouncedAt || entry.checkedAt;
      const reason = `Reoon zamietol: ${entry.status}`;
      c.bounceReason = reason;
      if (!c.notes.includes(reason)) {
        c.notes = c.notes ? `${c.notes} | ${reason}` : reason;
      }
      rejectedCount++;
    } else if (entry.status === "catch_all") {
      catchAllCount++;
    } else {
      unknownCount++;
    }
  }

  return { approvedCount, catchAllCount, rejectedCount, unknownCount };
}

async function finalizeFestivoBulkReoonTask(
  state: FestivoOutreachState,
  reoonKey: string,
  taskId: string,
  entries: ReoonCachedEntry[],
  savedTask: ActiveFestivoReoonBulkTask | null
): Promise<{
  ok: true;
  mode: "COMPLETED";
  taskId: string;
  approvedCount: number;
  catchAllCount: number;
  rejectedCount: number;
  unknownCount: number;
  cacheHits: number;
  apiCallsMade: number;
  quotaExceeded: boolean;
  reoonBalance: ReoonBalanceInfo;
  state: SafeOutreachStateForClient;
}> {
  const entriesByEmail = new Map<string, ReoonCachedEntry>();
  const finalEntries = [...entries];
  const nowIso = new Date().toISOString();

  for (const e of entries) {
    entriesByEmail.set(e.email.toLowerCase(), e);
  }

  if (savedTask && savedTask.taskId === taskId && entriesByEmail.size > 0) {
    for (const submittedEmail of savedTask.submittedEmails) {
      const em = String(submittedEmail || "").trim().toLowerCase();
      if (!em || entriesByEmail.has(em)) continue;
      const inv: ReoonCachedEntry = {
        email: em,
        status: "invalid",
        isSafeToSend: false,
        isRoleAccount: false,
        isDeliverable: false,
        checkedAt: nowIso,
      };
      entriesByEmail.set(em, inv);
      finalEntries.push(inv);
    }
  }

  await saveReoonCacheEntries(finalEntries);
  const counts = applyReoonEntriesToState(state, entriesByEmail);
  await clearActiveReoonBulkTask();
  await saveOutreachState(state);

  const balance = await checkReoonBalance(reoonKey);

  return {
    ok: true,
    mode: "COMPLETED",
    taskId,
    approvedCount: counts.approvedCount,
    catchAllCount: counts.catchAllCount,
    rejectedCount: counts.rejectedCount,
    unknownCount: counts.unknownCount,
    cacheHits: savedTask?.cacheAppliedCount || 0,
    apiCallsMade: entries.length,
    quotaExceeded: Boolean(savedTask?.cappedByQuota) || balance.exhausted,
    reoonBalance: balance,
    state: toSafeClientState(state),
  };
}

export async function buildMunicipalitiesNeedingLookupReport(options?: {
  includeCatchAll?: boolean;
}): Promise<{
  headers: string[];
  rows: string[][];
  counts: {
    missing: number;
    bounceInvalid: number;
    unknown: number;
    catchAll: number;
    total: number;
  };
}> {
  const state = await loadOutreachState();
  const coverage = computeCatalogCoverage(state);
  const includeCatchAll = Boolean(options?.includeCatchAll);

  const reportItems: Array<{
    municipalityName: string;
    category: string;
    websiteUrl: string;
    phone: string;
    oldEmail: string;
    newEmail: string;
    reason: string;
  }> = [];

  let missing = 0;
  let bounceInvalid = 0;
  let unknown = 0;
  let catchAll = 0;

  for (const item of coverage.missingItems) {
    missing++;
    reportItems.push({
      municipalityName: item.municipalityName,
      category: "CHÝBA E-MAIL",
      websiteUrl: item.websiteUrl || "",
      phone: "",
      oldEmail: "",
      newEmail: "",
      reason: item.websiteUrl
        ? "Na webe obce ani na e-obce.sk sa nenašiel e-mail"
        : "Obec nemá v registri web ani e-mail",
    });
  }

  for (const c of state.contacts) {
    if (isPartnerMunicipalityBlocked(c, state.settings) !== null) continue;
    const st = String(c.reoonStatus || "").trim().toLowerCase();
    const isManualStop =
      c.unsubscribed && !c.bounced && !isReoonHardRejectedStatus(st);
    if (isManualStop) continue;

    if (c.bounced || isReoonHardRejectedStatus(st)) {
      bounceInvalid++;
      reportItems.push({
        municipalityName: c.municipalityName,
        category: "BOUNCE / INVALID",
        websiteUrl: c.websiteUrl || "",
        phone: c.phone || "",
        oldEmail: c.email,
        newEmail: "",
        reason: c.bounceReason || `Reoon: ${st || "bounced"}`,
      });
    } else if (st === "unknown") {
      unknown++;
      reportItems.push({
        municipalityName: c.municipalityName,
        category: "REOON UNKNOWN",
        websiteUrl: c.websiteUrl || "",
        phone: c.phone || "",
        oldEmail: c.email,
        newEmail: "",
        reason: "Mailserver neodpovedal Reoonu (možný greylisting – skús re-verify alebo iný e-mail)",
      });
    } else if (includeCatchAll && st === "catch_all") {
      catchAll++;
      reportItems.push({
        municipalityName: c.municipalityName,
        category: "CATCH-ALL",
        websiteUrl: c.websiteUrl || "",
        phone: c.phone || "",
        oldEmail: c.email,
        newEmail: "",
        reason: "Doménový kôš (catch-all) – server akceptuje všetky adresy",
      });
    }
  }

  reportItems.sort((a, b) => a.municipalityName.localeCompare(b.municipalityName, "sk"));

  return {
    headers: [
      "Názov obce / mesta",
      "Stav",
      "Web obce",
      "Telefón",
      "Doterajší (zlý) e-mail",
      "Nový e-mail",
      "Dôvod / Poznámka",
    ],
    rows: reportItems.map((r) => [
      r.municipalityName,
      r.category,
      r.websiteUrl,
      r.phone,
      r.oldEmail,
      r.newEmail,
      r.reason,
    ]),
    counts: {
      missing,
      bounceInvalid,
      unknown,
      catchAll,
      total: reportItems.length,
    },
  };
}

export async function startFestivoBulkReoonVerification(options?: {
  retryUnknown?: boolean;
}) {
  const state = await loadOutreachState();
  const reoonKey = getEffectiveReoonApiKey(state);
  if (!reoonKey) {
    return {
      ok: false as const,
      error:
        "Najprv vlož a ulož Reoon API kľúč v sekcii Reoon Email Verifier (alebo nastav REOON_API_KEY na Verceli).",
    };
  }

  const existingTask = await readActiveReoonBulkTask();
  if (existingTask) {
    const st = await getReoonBulkTaskStatus(existingTask.taskId, reoonKey);
    if (st.ok && st.taskStatus !== "completed") {
      return {
        ok: true as const,
        mode: "BULK_RUNNING" as const,
        taskId: existingTask.taskId,
        taskStatus: st.taskStatus,
        countTotal: st.countTotal || existingTask.submittedCount,
        countChecked: st.countChecked,
        progressPercentage: st.progressPercentage,
        cacheHits: existingTask.cacheAppliedCount,
      };
    }
    if (st.ok && st.taskStatus === "completed") {
      return finalizeFestivoBulkReoonTask(
        state,
        reoonKey,
        existingTask.taskId,
        st.entries,
        existingTask
      );
    }
    await clearActiveReoonBulkTask();
  }

  if (options?.retryUnknown) {
    const unknownContacts = state.contacts.filter(
      (c) =>
        !c.bounced &&
        !c.unsubscribed &&
        String(c.reoonStatus || "").trim().toLowerCase() === "unknown"
    );
    if (unknownContacts.length > 0) {
      await removeEmailsFromReoonCache(unknownContacts.map((c) => c.email));
      for (const c of unknownContacts) {
        c.reoonStatus = "pending";
        c.reoonSafeToSend = undefined;
        c.reoonCheckedAt = null;
      }
      await saveOutreachState(state);
    }
  }

  const pendingContacts = state.contacts.filter(
    (c) =>
      !c.bounced &&
      !(c.unsubscribed && !c.bounced) &&
      isValidEmail(c.email) &&
      (!c.reoonStatus || c.reoonStatus === "pending")
  );

  const cacheMap = await loadReoonCacheMap();
  const cachedEntriesToApply = new Map<string, ReoonCachedEntry>();
  const uncachedEmailSet = new Set<string>();

  for (const c of pendingContacts) {
    const em = c.email.trim().toLowerCase();
    const cached = cacheMap[em];
    if (cached && cached.status) {
      cachedEntriesToApply.set(em, cached);
    } else {
      uncachedEmailSet.add(em);
    }
  }

  let cacheCounts = { approvedCount: 0, catchAllCount: 0, rejectedCount: 0, unknownCount: 0 };
  if (cachedEntriesToApply.size > 0) {
    cacheCounts = applyReoonEntriesToState(state, cachedEntriesToApply);
  }

  const uncachedEmails = Array.from(uncachedEmailSet);
  const balance = await checkReoonBalance(reoonKey);

  if (
    uncachedEmails.length === 0 ||
    !balance.configured ||
    balance.exhausted ||
    balance.totalRemaining <= 0
  ) {
    if (cachedEntriesToApply.size > 0) {
      await saveOutreachState(state);
    }
    return {
      ok: true as const,
      mode: "COMPLETED" as const,
      approvedCount: cacheCounts.approvedCount,
      catchAllCount: cacheCounts.catchAllCount,
      rejectedCount: cacheCounts.rejectedCount,
      unknownCount: cacheCounts.unknownCount,
      cacheHits: cachedEntriesToApply.size,
      apiCallsMade: 0,
      quotaExceeded: uncachedEmails.length > 0,
      reoonBalance: uncachedEmails.length > 0 ? { ...balance, exhausted: true } : balance,
      state: toSafeClientState(state),
    };
  }

  const toSubmit = uncachedEmails.slice(0, balance.totalRemaining);
  const cappedByQuota = uncachedEmails.length > toSubmit.length;

  if (toSubmit.length < 15) {
    const fetchedEntries: ReoonCachedEntry[] = [];
    const fetchedByEmail = new Map<string, ReoonCachedEntry>();
    let idx = 0;
    const worker = async () => {
      while (true) {
        const myIdx = idx++;
        if (myIdx >= toSubmit.length) return;
        const res = await verifySingleEmailWithReoon(toSubmit[myIdx], reoonKey, cacheMap);
        if (res.ok) {
          fetchedEntries.push(res.entry);
          fetchedByEmail.set(res.entry.email.toLowerCase(), res.entry);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, toSubmit.length) }, () => worker()));
    await saveReoonCacheEntries(fetchedEntries);
    const singleCounts = applyReoonEntriesToState(state, fetchedByEmail);
    await saveOutreachState(state);
    const newBalance = await checkReoonBalance(reoonKey);
    return {
      ok: true as const,
      mode: "COMPLETED" as const,
      approvedCount: cacheCounts.approvedCount + singleCounts.approvedCount,
      catchAllCount: cacheCounts.catchAllCount + singleCounts.catchAllCount,
      rejectedCount: cacheCounts.rejectedCount + singleCounts.rejectedCount,
      unknownCount: cacheCounts.unknownCount + singleCounts.unknownCount,
      cacheHits: cachedEntriesToApply.size,
      apiCallsMade: fetchedEntries.length,
      quotaExceeded: cappedByQuota || newBalance.exhausted,
      reoonBalance: newBalance,
      state: toSafeClientState(state),
    };
  }

  const bulk = await createReoonBulkTask(toSubmit, reoonKey, "Festivo Obce SR");
  if (!bulk.ok) {
    if (cachedEntriesToApply.size > 0) {
      await saveOutreachState(state);
    }
    return {
      ok: false as const,
      error: `Reoon Bulk API chyba: ${bulk.error}`,
      quotaExceeded: bulk.quotaExceeded,
    };
  }

  await writeActiveReoonBulkTask({
    taskId: bulk.taskId,
    submittedCount: toSubmit.length,
    submittedEmails: toSubmit,
    cacheAppliedCount: cachedEntriesToApply.size,
    cappedByQuota,
    createdAt: new Date().toISOString(),
  });

  if (cachedEntriesToApply.size > 0) {
    await saveOutreachState(state);
  }

  return {
    ok: true as const,
    mode: "BULK_RUNNING" as const,
    taskId: bulk.taskId,
    taskStatus: "waiting" as const,
    countTotal: bulk.countProcessing || toSubmit.length,
    countChecked: 0,
    progressPercentage: 0,
    cacheHits: cachedEntriesToApply.size,
    reoonBalance: balance,
  };
}

export async function pollFestivoBulkReoonVerification(taskId: string) {
  const cleanTaskId = String(taskId || "").trim();
  if (!cleanTaskId) {
    return { ok: false as const, error: "Chýba taskId." };
  }

  const state = await loadOutreachState();
  const reoonKey = getEffectiveReoonApiKey(state);
  if (!reoonKey) {
    return { ok: false as const, error: "REOON_API_KEY nie je nastavený." };
  }

  const st = await getReoonBulkTaskStatus(cleanTaskId, reoonKey);
  if (!st.ok) {
    return { ok: false as const, error: `Chyba kontroly Reoon úlohy: ${st.error}` };
  }

  if (st.taskStatus !== "completed") {
    return {
      ok: true as const,
      mode: "BULK_RUNNING" as const,
      taskId: cleanTaskId,
      taskStatus: st.taskStatus,
      countTotal: st.countTotal,
      countChecked: st.countChecked,
      progressPercentage: st.progressPercentage,
    };
  }

  const savedTask = await readActiveReoonBulkTask();
  return finalizeFestivoBulkReoonTask(state, reoonKey, cleanTaskId, st.entries, savedTask);
}

export async function runCampaignSendBatch(options: {
  campaignId?: string;
  maxBatchSize?: number;
  forceIgnoreSchedule?: boolean;
  enforceDripSpacing?: boolean;
}): Promise<{
  ok: boolean;
  skippedReason?: string;
  sentCount: number;
  failedCount: number;
  remainingInCampaign: number;
  state: SafeOutreachStateForClient;
}> {
  const state = await loadOutreachState();

  if (state.settings.sendingPaused) {
    return {
      ok: false,
      skippedReason:
        "Odosielanie je momentálne POZASTAVENÉ (prepínač „Pozastaviť odosielanie“ je zapnutý).",
      sentCount: 0,
      failedCount: 0,
      remainingInCampaign: 0,
      state: toSafeClientState(state),
    };
  }

  const clock = getBratislavaClock(
    state.settings.activeHoursStart,
    state.settings.activeHoursEnd,
    state.settings.onlyWorkingDays,
    state.settings.allowSaturday
  );

  // Sviatky (24.–26. 12. a 1. 1.) blokujú hromadné cold e-maily VŽDY
  if (clock.isHoliday) {
    return {
      ok: true,
      skippedReason: clock.note,
      sentCount: 0,
      failedCount: 0,
      remainingInCampaign: 0,
      state: toSafeClientState(state),
    };
  }

  if (!options.forceIgnoreSchedule && !clock.allowedNow) {
    return {
      ok: true,
      skippedReason: clock.note,
      sentCount: 0,
      failedCount: 0,
      remainingInCampaign: 0,
      state: toSafeClientState(state),
    };
  }

  const targetCampaignId = options.campaignId || state.settings.activeCampaignId;
  const campaign = state.campaigns.find((c) => c.id === targetCampaignId);
  if (!campaign) {
    return {
      ok: false,
      skippedReason: "Vybraná kampaň neexistuje.",
      sentCount: 0,
      failedCount: 0,
      remainingInCampaign: 0,
      state: toSafeClientState(state),
    };
  }

  // Zisti koľko e-mailov už bolo dnes odoslaných (naprieč všetkými kampaňami)
  const sentToday = state.sends.filter(
    (s) => (s.status === "SENT" || s.status === "BOUNCED") && s.dateBratislava === clock.dateStr
  ).length;
  const availableQuotaToday = Math.max(0, state.settings.dailyLimit - sentToday);

  if (availableQuotaToday <= 0) {
    return {
      ok: true,
      skippedReason: `Denný limit (${state.settings.dailyLimit} e-mailov) bol pre dnešný deň (${clock.dateStr}) už naplnený.`,
      sentCount: 0,
      failedCount: 0,
      remainingInCampaign: 0,
      state: toSafeClientState(state),
    };
  }

  // OCHRANA PROTI DUPLICITE V RÁMCI TEJ ISTEJ KAMPANE:
  // Každý e-mail, ktorému už bol v TEJTO kampani úspešne odoslaný e-mail (alebo skončil bounce), sa preskočí!
  // Pri NOVEJ kampani (s iným campaign.id) sú všetky neodhlásené kontakty opäť k dispozícii.
  const alreadySentInThisCampaign = new Set(
    state.sends
      .filter((s) => s.campaignId === campaign.id && (s.status === "SENT" || s.status === "BOUNCED"))
      .map((s) => s.email.toLowerCase())
  );

  const rawEligibleContacts = state.contacts.filter(
    (c) =>
      !c.unsubscribed &&
      !c.bounced &&
      isValidEmail(c.email) &&
      isReoonStatusAllowedForSending(c.reoonStatus, Boolean(state.settings.reoonAllowCatchAll)) &&
      !alreadySentInThisCampaign.has(c.email.toLowerCase()) &&
      isPartnerMunicipalityBlocked(c, state.settings) === null
  );

  const eligibleContacts = orderEligibleContactsForCampaign(
    rawEligibleContacts,
    state.settings.deferLargeMunicipalitiesOver5000
  );

  if (eligibleContacts.length === 0) {
    return {
      ok: true,
      skippedReason:
        "Všetky aktívne obce v databáze už boli v tejto kampani oslovené (0 čakajúcich).",
      sentCount: 0,
      failedCount: 0,
      remainingInCampaign: 0,
      state: toSafeClientState(state),
    };
  }

  // Ochrana reputácie domény: vždy max 1 e-mail na jeden drip beh a min. 5 minútový rozostup
  const enforceDrip = options.enforceDripSpacing !== false;
  if (enforceDrip) {
    const cooldown = getEmailCooldownStatus(state);
    if (!cooldown.ready) {
      return {
        ok: true,
        skippedReason: `⏳ Ochrana reputácie domény: od posledného e-mailu uplynulo menej než ${cooldown.minGapMinutes} min. Ďalší e-mail môže odísť o ~${cooldown.waitMinutes} min.`,
        sentCount: 0,
        failedCount: 0,
        remainingInCampaign: eligibleContacts.length,
        state: toSafeClientState(state),
      };
    }
  }

  const requestedLimit = enforceDrip
    ? 1
    : Math.max(1, options.maxBatchSize ?? availableQuotaToday);

  const batchLimit = Math.min(
    availableQuotaToday,
    requestedLimit,
    eligibleContacts.length
  );

  let sentCount = 0;
  let failedCount = 0;
  let preSendSkipped = 0;

  // Pri SMTP dávke použijeme jedno zdieľané spojenie (pool), aby 20 e-mailov prebehlo výrazne pod 60s limit
  let sharedTransporter: Transporter | undefined;
  if (state.mailbox.provider === "smtp") {
    const host = (state.mailbox.smtpHost || process.env.SMTP_HOST || "smtp.zoho.eu").trim();
    const port = Number(state.mailbox.smtpPort || process.env.SMTP_PORT || 465);
    const secure = port === 465 ? true : Boolean(state.mailbox.smtpSecure);
    const user = (
      state.mailbox.smtpUser ||
      state.mailbox.fromEmail ||
      process.env.SMTP_USER ||
      ""
    ).trim();
    const pass = (decryptSecret(state.mailbox.encryptedPass) || process.env.SMTP_PASS || "").trim();
    if (user && pass) {
      sharedTransporter = nodemailer.createTransport({
        pool: true,
        maxConnections: 1,
        maxMessages: 50,
        host,
        port,
        secure,
        auth: { user, pass },
        connectionTimeout: 12000,
        greetingTimeout: 12000,
        socketTimeout: 15000,
      });
    }
  }

  try {
    for (let i = 0; i < eligibleContacts.length; i++) {
      if (sentCount + failedCount >= batchLimit || preSendSkipped >= 15) break;

      const contact = eligibleContacts[i];

      // 1. Pre-send oprava skráteného prefixu alebo preklepu
      const repairedEmail = repairTruncatedMunicipalEmail(contact.email);
      if (repairedEmail && repairedEmail !== contact.email.toLowerCase() && isValidEmail(repairedEmail)) {
        const duplicate = state.contacts.some(
          (other) => other.id !== contact.id && other.email.toLowerCase() === repairedEmail
        );
        if (duplicate || alreadySentInThisCampaign.has(repairedEmail)) {
          preSendSkipped++;
          continue;
        }
        contact.email = repairedEmail;
      }

      // 2. Pre-send kontrola účelovej whistleblowing / systémovej adresy
      const functionalCheck = isBlockedFunctionalRecipient(contact.email);
      if (functionalCheck.blocked) {
        const reason = functionalCheck.reason || "Blokovaná účelová adresa";
        contact.unsubscribed = true;
        contact.bounced = true;
        contact.bouncedAt = new Date().toISOString();
        contact.bounceReason = reason;
        if (!contact.notes.includes(reason)) {
          contact.notes = contact.notes ? `${contact.notes} | ${reason}` : reason;
        }
        preSendSkipped++;
        continue;
      }

      // 3. Pre-send DNS MX kontrola domény príjemcu
      const mxCheck = await verifyRecipientDomainMx(contact.email);
      if (!mxCheck.ok && mxCheck.permanentFailure) {
        const reason = mxCheck.reason || "Doména nemá funkčný MX záznam";
        contact.unsubscribed = true;
        contact.bounced = true;
        contact.bouncedAt = new Date().toISOString();
        contact.bounceReason = reason;
        if (!contact.notes.includes(reason)) {
          contact.notes = contact.notes ? `${contact.notes} | ${reason}` : reason;
        }
        preSendSkipped++;
        continue;
      }

      // 3B. Pre-send Reoon Email Verifier štít (ak je kľúč nastavený a kontakt ešte nie je overený)
      const reoonKey = getEffectiveReoonApiKey(state);
      if (
        reoonKey &&
        state.settings.reoonPreSendGuard !== false &&
        (!contact.reoonStatus || contact.reoonStatus === "pending")
      ) {
        const rRes = await verifySingleEmailWithReoon(contact.email, reoonKey);
        if (rRes.ok) {
          contact.reoonStatus = rRes.entry.status;
          contact.reoonSafeToSend = rRes.entry.isSafeToSend;
          contact.reoonCheckedAt = rRes.entry.checkedAt;

          if (isReoonHardRejectedStatus(rRes.entry.status)) {
            const reason = `Reoon Pre-Send blokácia (${rRes.entry.status})`;
            contact.unsubscribed = true;
            contact.bounced = true;
            contact.bouncedAt = rRes.entry.checkedAt;
            contact.bounceReason = reason;
            if (!contact.notes.includes(reason)) {
              contact.notes = contact.notes ? `${contact.notes} | ${reason}` : reason;
            }
            preSendSkipped++;
            continue;
          }

          if (
            !isReoonStatusAllowedForSending(
              rRes.entry.status,
              Boolean(state.settings.reoonAllowCatchAll)
            )
          ) {
            preSendSkipped++;
            continue;
          }
        }
      }

      const rawResolvedSubject = resolveMunicipalSpintax(campaign.subjectSpintax, {
        obec: contact.municipalityName,
        oslovenie: contact.salutation,
        web: contact.websiteUrl || "Vášho obecného webu",
      });
      const resolvedSubject = rawResolvedSubject.replace(/https?:\/\/(?:www\.)?/gi, "").trim();

      const resolvedBody = resolveMunicipalSpintax(campaign.bodySpintax, {
        obec: contact.municipalityName,
        oslovenie: contact.salutation,
        web: contact.websiteUrl || "Vášho obecného webu",
      });

      const res = await dispatchSingleEmail({
        mailbox: state.mailbox,
        to: contact.email,
        subject: resolvedSubject,
        text: resolvedBody,
        sharedTransporter,
      });

      const isPermanentSmtpBounce =
        !res.ok &&
        /\b(550|551|552|553|554|5\.1\.1|5\.1\.2|invalid recipient|user unknown|does not exist|no such user|mailbox unavailable)\b/i.test(
          res.error || ""
        );

      const record: CampaignSendRecord = {
        id: crypto.randomUUID(),
        campaignId: campaign.id,
        campaignName: campaign.name,
        contactId: contact.id,
        municipalityName: contact.municipalityName,
        email: contact.email.toLowerCase(),
        subject: resolvedSubject,
        status: res.ok ? "SENT" : isPermanentSmtpBounce ? "BOUNCED" : "FAILED",
        errorMessage: res.error,
        sentAt: new Date().toISOString(),
        dateBratislava: clock.dateStr,
      };

      state.sends.unshift(record);

      if (res.ok) {
        sentCount++;
        alreadySentInThisCampaign.add(contact.email.toLowerCase());
        // Prirodzený rozostup medzi e-mailmi v dávke (0,75 s) pri zdieľanom spojení
        if (sentCount + failedCount < batchLimit) {
          await new Promise((r) => setTimeout(r, 750));
        }
      } else if (isPermanentSmtpBounce) {
        failedCount++;
        const bounceReason = `SMTP odmietnutie: ${res.error}`;
        contact.unsubscribed = true;
        contact.bounced = true;
        contact.bouncedAt = new Date().toISOString();
        contact.bounceReason = bounceReason;
        if (!contact.notes.includes(bounceReason)) {
          contact.notes = contact.notes ? `${contact.notes} | ${bounceReason}` : bounceReason;
        }
        alreadySentInThisCampaign.add(contact.email.toLowerCase());
      } else {
        failedCount++;
        state.mailbox.lastError = res.error || "Chyba pri odosielaní";
        // Ak zlyhá autentifikácia SMTP hneď na prvom e-maile, zastav dávku
        if (sentCount === 0) break;
      }
    }
  } finally {
    if (sharedTransporter) {
      try {
        sharedTransporter.close();
      } catch {
        // ignore close error
      }
    }
  }

  state.settings.lastRunAt = new Date().toISOString();
  await saveOutreachState(state);

  const remainingAfter = state.contacts.filter(
    (c) =>
      !c.unsubscribed &&
      !c.bounced &&
      isReoonStatusAllowedForSending(c.reoonStatus, Boolean(state.settings.reoonAllowCatchAll)) &&
      !alreadySentInThisCampaign.has(c.email.toLowerCase()) &&
      isPartnerMunicipalityBlocked(c, state.settings) === null
  ).length;

  return {
    ok: failedCount === 0 || sentCount > 0,
    sentCount,
    failedCount,
    remainingInCampaign: remainingAfter,
    skippedReason:
      sentCount === 0 && failedCount > 0
        ? state.mailbox.lastError || "Odoslanie zlyhalo – skontroluj nastavenia Zoho SMTP."
        : undefined,
    state: toSafeClientState(state),
  };
}

export async function sendOutboundFestivoEmail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  inReplyTo?: string;
  references?: string;
  replyToOverride?: string;
}): Promise<{ ok: boolean; error?: string; fromEmail?: string }> {
  const state = await loadOutreachState();
  const res = await dispatchSingleEmail({
    mailbox: state.mailbox,
    to: params.to,
    subject: params.subject,
    text: params.text,
    html: params.html,
    inReplyTo: params.inReplyTo,
    references: params.references,
    replyToOverride: params.replyToOverride,
  });
  return {
    ...res,
    fromEmail: state.mailbox.fromEmail || state.mailbox.smtpUser || undefined,
  };
}

export async function getDecryptedMailboxCredentials(): Promise<{
  configured: boolean;
  provider: "smtp" | "resend";
  fromEmail: string;
  displayName: string;
  smtpHost: string;
  user: string;
  pass: string;
}> {
  const state = await loadOutreachState();
  const mb = state.mailbox;
  const user = (mb.smtpUser || mb.fromEmail || process.env.SMTP_USER || "").trim();
  const pass = (decryptSecret(mb.encryptedPass) || process.env.SMTP_PASS || "").trim();
  const fromEmail = (mb.fromEmail || user).trim();

  return {
    configured: Boolean(user && pass),
    provider: mb.provider,
    fromEmail,
    displayName: mb.displayName || "Festivo.sk pre Samosprávy",
    smtpHost: (mb.smtpHost || process.env.SMTP_HOST || "smtp.zoho.eu").trim(),
    user,
    pass,
  };
}

export async function markMunicipalityBouncedByEmail(
  failedEmail: string,
  reason?: string
): Promise<{ matched: boolean; municipalityName?: string }> {
  const cleanEmail = String(failedEmail || "").trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) return { matched: false };

  const state = await loadOutreachState();
  const bounceMsg = String(reason || "Nedoručiteľná správa (Hard Bounce)").trim();
  const nowIso = new Date().toISOString();
  let changed = false;

  for (const s of state.sends) {
    if (s.email.toLowerCase() === cleanEmail && s.status === "SENT") {
      s.status = "BOUNCED";
      s.errorMessage = bounceMsg;
      changed = true;
    }
  }

  const exact = state.contacts.find((c) => c.email.toLowerCase() === cleanEmail);
  if (exact) {
    if (!exact.unsubscribed || !exact.bounced || exact.bounceReason !== bounceMsg) {
      exact.unsubscribed = true;
      exact.bounced = true;
      exact.bouncedAt = exact.bouncedAt || nowIso;
      exact.bounceReason = bounceMsg;
      if (!exact.notes.includes(bounceMsg)) {
        exact.notes = exact.notes ? `${exact.notes} | ${bounceMsg}` : bounceMsg;
      }
      changed = true;
    }
    if (changed) {
      await saveOutreachState(state);
    }
    return { matched: true, municipalityName: exact.municipalityName };
  }

  if (changed) {
    await saveOutreachState(state);
  }

  // Ak presný e-mail už neexistuje (napr. opravený Zemplínsky Branč), vrátime len názov obce
  // pre zobrazenie v Inboxe — opravený kontakt NEODHLASUJEME!
  const domain = cleanEmail.split("@")[1]?.replace(/^www\./, "") || "";
  if (!domain || FREEMAIL_DOMAINS.has(domain)) {
    return { matched: false };
  }

  const byDomain = state.contacts.find((c) => {
    const cEmailDomain = c.email.toLowerCase().split("@")[1]?.replace(/^www\./, "") || "";
    const cWebHost = c.websiteUrl
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0];
    return cEmailDomain === domain || cWebHost === domain;
  });

  return { matched: false, municipalityName: byDomain?.municipalityName };
}

export async function runFullDeliverabilityAudit(): Promise<{
  ok: boolean;
  message: string;
  repairedContacts: number;
  deactivatedBounces: number;
  mxBlockedContacts: number;
  sanitizedCampaigns: number;
  state: SafeOutreachStateForClient;
}> {
  const state = await loadOutreachState();
  const cleanup = applyDeliverabilityCleanupToState(state);

  // Hromadná DNS MX kontrola všetkých aktívnych domén v databáze (paralelne po 25)
  const activeContacts = state.contacts.filter((c) => !c.unsubscribed);
  const uniqueDomains = Array.from(
    new Set(
      activeContacts
        .map((c) => c.email.toLowerCase().split("@")[1]?.replace(/\.+$/, "") || "")
        .filter(Boolean)
    )
  );

  const badDomainReason = new Map<string, string>();
  let cursor = 0;
  const worker = async () => {
    while (cursor < uniqueDomains.length) {
      const dom = uniqueDomains[cursor++];
      const res = await verifyRecipientDomainMx(`test@${dom}`);
      if (!res.ok && res.permanentFailure) {
        badDomainReason.set(dom, res.reason || `Doména ${dom} nemá funkčný MX záznam.`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(25, uniqueDomains.length) }, () => worker()));

  let mxBlockedContacts = 0;
  const nowIso = new Date().toISOString();
  for (const c of activeContacts) {
    const dom = c.email.toLowerCase().split("@")[1]?.replace(/\.+$/, "") || "";
    const reason = badDomainReason.get(dom);
    if (reason) {
      c.unsubscribed = true;
      c.bounced = true;
      c.bouncedAt = c.bouncedAt || nowIso;
      c.bounceReason = reason;
      if (!c.notes.includes(reason)) {
        c.notes = c.notes ? `${c.notes} | ${reason}` : reason;
      }
      mxBlockedContacts++;
    }
  }

  await saveOutreachState(state);

  return {
    ok: true,
    message: `Kontrola doručiteľnosti hotová (overených ${uniqueDomains.length} domén): opravených ${cleanup.repairedContacts} kontaktov, vyradených ${cleanup.deactivatedBounces} bounce/účelových adries, zablokovaných ${mxBlockedContacts} domén bez MX záznamu, upravených ${cleanup.sanitizedCampaigns} predmetov kampaní.`,
    repairedContacts: cleanup.repairedContacts,
    deactivatedBounces: cleanup.deactivatedBounces,
    mxBlockedContacts,
    sanitizedCampaigns: cleanup.sanitizedCampaigns,
    state: toSafeClientState(state),
  };
}

export async function unsubscribeMunicipalityByEmail(
  senderEmail: string,
  note?: string
): Promise<{ matched: boolean; municipalityName?: string }> {
  const cleanEmail = String(senderEmail || "").trim().toLowerCase();
  if (!cleanEmail) return { matched: false };

  const state = await loadOutreachState();
  const target = state.contacts.find((c) => c.email.toLowerCase() === cleanEmail);
  if (!target) return { matched: false };

  target.unsubscribed = true;
  if (note && !target.notes.includes(note)) {
    target.notes = target.notes ? `${target.notes} | ${note}` : note;
  }
  await saveOutreachState(state);
  return { matched: true, municipalityName: target.municipalityName };
}

const FREEMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "centrum.sk",
  "azet.sk",
  "zoznam.sk",
  "post.sk",
  "atlas.sk",
  "pobox.sk",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "icloud.com",
  "zoho.eu",
  "zohomail.eu",
  "zoho.com",
]);

export async function findMunicipalityContactByEmail(
  senderEmail: string
): Promise<MunicipalContact | null> {
  const cleanEmail = String(senderEmail || "").trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) return null;

  const state = await loadOutreachState();
  const exact = state.contacts.find((c) => c.email.toLowerCase() === cleanEmail);
  if (exact) return exact;

  const domain = cleanEmail.split("@")[1]?.replace(/^www\./, "") || "";
  if (!domain || FREEMAIL_DOMAINS.has(domain)) return null;

  const byDomain = state.contacts.find((c) => {
    const cEmailDomain = c.email.toLowerCase().split("@")[1]?.replace(/^www\./, "") || "";
    const cWebHost = c.websiteUrl
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .split("/")[0];
    return cEmailDomain === domain || cWebHost === domain;
  });

  return byDomain || null;
}
