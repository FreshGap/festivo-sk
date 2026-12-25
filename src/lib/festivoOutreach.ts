import crypto from "crypto";
import dns from "dns";
import nodemailer, { type Transporter } from "nodemailer";
import { Resend } from "resend";
import { loadFestivoJsonObject, saveFestivoJsonObject } from "./festivoStorage";
import { isValidEmail, validatePublicTargetUrl } from "./security";
import { crawlMunicipalWebsite } from "./municipalCrawler";
import { parseCsvMatrix } from "./spreadsheetParser";
import { getMunicipalitySizeInfo } from "./municipalPopulation";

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
}

export interface FestivoOutreachState {
  settings: OutreachGlobalSettings;
  mailbox: SmtpMailboxConfig;
  campaigns: OutreachCampaign[];
  contacts: MunicipalContact[];
  sends: CampaignSendRecord[];
}

export interface SafeOutreachStateForClient {
  settings: OutreachGlobalSettings;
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
        // Opravený kontakt na novú funkčnú adresu znovu povolíme
        c.unsubscribed = false;
        c.bounced = false;
        c.bouncedAt = null;
        c.bounceReason = undefined;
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
    },
    mailbox: { ...fallback.mailbox, ...(data.mailbox || {}) },
    campaigns:
      Array.isArray(data.campaigns) && data.campaigns.length > 0
        ? data.campaigns
        : fallback.campaigns,
    contacts: Array.isArray(data.contacts) ? data.contacts : [],
    sends: Array.isArray(data.sends) ? data.sends : [],
  };

  if (
    (state.settings.deliverabilityMigrationVersion || 0) < 1 &&
    (state.contacts.length > 0 || state.campaigns.length > 0)
  ) {
    applyDeliverabilityCleanupToState(state);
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

  return {
    settings: state.settings,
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
): { addedCount: number; updatedCount: number; skippedCount: number } {
  const existingByEmail = new Map<string, MunicipalContact>();
  for (const c of state.contacts) {
    existingByEmail.set(c.email.toLowerCase(), c);
  }

  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const newlyAdded: MunicipalContact[] = [];

  if (!rows || rows.length === 0) {
    return { addedCount, updatedCount, skippedCount };
  }

  // Detekcia hlavičkového riadku a indexov stĺpcov
  let startRow = 0;
  let colName = -1;
  let colMayorEmail = -1;
  let colGeneralEmail = -1;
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
      }
    });
  }

  for (let rIdx = startRow; rIdx < rows.length; rIdx++) {
    const rawCells = rows[rIdx].map((c) => String(c || "").replace(/^["']|["']$/g, "").trim());
    if (rawCells.every((c) => !c)) continue;

    // Nazbierame všetky platné e-maily v riadku (môže ich byť viac v stĺpcoch alebo v jednej bunke)
    const emailCandidates: { email: string; score: number }[] = [];
    const seenInRow = new Set<string>();

    rawCells.forEach((cell, cIdx) => {
      const found = cell.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10}/g) || [];
      for (const f of found) {
        const em = repairTruncatedMunicipalEmail(f);
        if (!isValidEmail(em) || isBlockedFunctionalRecipient(em).blocked || seenInRow.has(em)) continue;
        seenInRow.add(em);
        let sc = scoreEmailPriority(em);
        if (cIdx === colMayorEmail) sc += 250;
        emailCandidates.push({ email: em, score: sc });
      }
    });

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
      (p) => p && !p.includes("@") && p !== urlPart && p !== phonePart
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
        createdAt: new Date().toISOString(),
      };
      newlyAdded.push(newContact);
      existingByEmail.set(cleanEmail, newContact);
      addedCount++;
    }
  }

  if (newlyAdded.length > 0) {
    state.contacts.unshift(...newlyAdded);
  }

  return { addedCount, updatedCount, skippedCount };
}

export function importContactsIntoState(
  state: FestivoOutreachState,
  rawText: string
): { addedCount: number; updatedCount: number; skippedCount: number } {
  const rows = parseCsvMatrix(rawText);
  return importRowsIntoState(state, rows);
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

  const state = await loadOutreachState();
  const existingByEmail = new Map(state.contacts.map((c) => [c.email.toLowerCase(), c]));
  const harvested: Array<{
    url: string;
    municipalityName: string;
    emails: string[];
    emailType: "starosta" | "vseobecny" | "none";
    error?: string;
  }> = [];
  let addedCount = 0;

  const IGNORED_EMAIL_DOMAINS =
    /(webygroup|webyportal|igalileo|galileo|webex|osobnyudaj|lomtec|corageo|sentry|example|w3\.org|schema\.org)/i;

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

      const emailEvidence = new Map<string, { contexts: string[]; pageHints: string[] }>();
      let foundPhone = "";
      const emailScanRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10}/g;

      for (const pg of crawl.pages) {
        const scanSource = (src: string) => {
          let m: RegExpExecArray | null;
          emailScanRe.lastIndex = 0;
          while ((m = emailScanRe.exec(src)) !== null) {
            const mail = repairTruncatedMunicipalEmail(m[0]);
            if (/\.(png|jpg|jpeg|gif|svg|webp|css|js|pdf)$/i.test(mail)) continue;
            if (IGNORED_EMAIL_DOMAINS.test(mail)) continue;
            if (!isValidEmail(mail) || isBlockedFunctionalRecipient(mail).blocked) continue;

            const ctx = src.slice(Math.max(0, m.index - 180), Math.min(src.length, m.index + 120));
            const entry = emailEvidence.get(mail) || { contexts: [], pageHints: [] };
            entry.contexts.push(ctx);
            entry.pageHints.push(`${pg.url} ${pg.title}`);
            emailEvidence.set(mail, entry);
          }
        };

        scanSource(pg.text);
        scanSource(pg.html);

        if (!foundPhone) {
          const telMatch = pg.text.match(/(\+421|0)\s*\d{2,3}[\s/-]?\d{3}[\s/-]?\d{3}/);
          if (telMatch) foundPhone = telMatch[0].trim();
        }
      }

      const scoredEmails = Array.from(emailEvidence.entries())
        .map(([email, ev]) => ({
          email,
          score: scoreEmailPriority(email, ev.contexts, ev.pageHints),
        }))
        .sort((a, b) => b.score - a.score);

      const top = scoredEmails[0];
      const rankedEmails = scoredEmails.map((s) => s.email);
      const emailType: "starosta" | "vseobecny" | "none" = !top
        ? "none"
        : top.score >= 150
        ? "starosta"
        : "vseobecny";

      if (top && !existingByEmail.has(top.email)) {
        const roleLabel =
          emailType === "starosta"
            ? "Priamy e-mail starostu/primátora"
            : "Všeobecný e-mail úradu (priamy e-mail starostu sa na webe nenašiel)";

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
      isValidEmail(c.email) &&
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
