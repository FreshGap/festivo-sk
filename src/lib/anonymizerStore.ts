import crypto from "crypto";
import {
  getSupabaseAdmin,
  loadFestivoJsonObject,
  saveFestivoJsonObject,
} from "./festivoStorage";
import { generateReadableAccessCode, hashAccessCode } from "./anonymizerAuth";
import {
  DEFAULT_ANONYMIZER_PLAN,
  computeTechnicalYearEndIso,
  formatDateSkShort,
  formatEur,
} from "./anonymizerConfig";
import { sendOutboundFestivoEmail } from "./festivoOutreach";
import { escapeHtml } from "./security";

const ACCOUNTS_JSON_KEY = "festivo_anonymizer_accounts.json";
const USAGE_JSON_KEY = "festivo_anonymizer_usage.json";
const NOTIFY_META_JSON_KEY = "festivo_anonymizer_notify_meta.json";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOTIFY_THROTTLE_MS = 12 * 60 * 60 * 1000;

export interface AnonymizerAccount {
  id: string;
  created_at: string;
  updated_at: string;
  municipality_name: string;
  ico: string;
  contact_email: string;
  access_code_hash: string;
  plan_name: string;
  annual_price_eur: number;
  annual_limit: number;
  extra_pack_docs: number;
  extra_pack_price_eur: number;
  purchased_extra_credits: number;
  extra_packs_count_cycle: number;
  allow_overage: boolean;
  subscription_cycle: number;
  awaiting_first_login: boolean;
  subscription_started_at: string | null;
  subscription_ends_at: string | null;
  expiry_reminder_sent_for_end: string;
  is_active: boolean;
  notes: string;
}

export type AnonymizerAccountPublic = Omit<AnonymizerAccount, "access_code_hash">;

/**
 * Anonymný technický log bez obsahu dokumentov a bez názvov súborov (strict Zero-PII).
 */
export interface AnonymizerUsageRecord {
  id: string;
  created_at: string;
  account_id: string;
  subscription_cycle: number;
  document_session_id: string;
  file_type: "pdf" | "docx";
  export_format: "pdf" | "docx";
  page_count: number;
  auto_redactions_count: number;
  manual_redactions_count: number;
  charge_type: "annual_base" | "extra_pack" | "overage";
}

export interface AnnualQuotaSummary {
  subscriptionCycle: number;
  awaitingFirstLogin: boolean;
  subscriptionStartedAt: string | null;
  subscriptionEndsAt: string | null;
  daysUntilExpiry: number | null;
  isExpired: boolean;
  isExpiringSoon: boolean;
  annualLimit: number;
  annualPriceEur: number;
  extraPackDocs: number;
  extraPackPriceEur: number;
  purchasedExtraCredits: number;
  extraPacksCountCycle: number;
  usedBase: number;
  usedExtraPack: number;
  usedUnpaidOverage: number;
  totalUsedInCycle: number;
  remainingBase: number;
  totalRemainingCredits: number;
  allowOverage: boolean;
  cycleRevenueEur: number;
  canProcessNextDoc: boolean;
}

export interface AccountWithUsage {
  account: AnonymizerAccountPublic;
  quota: AnnualQuotaSummary;
  recentUsage: AnonymizerUsageRecord[];
}

interface NotifyMetaState {
  lastCheckAt: string | null;
  lastSentCount: number;
}

export function stripSecretHash(acc: AnonymizerAccount): AnonymizerAccountPublic {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { access_code_hash: _ignored, ...rest } = acc;
  return rest;
}

function normalizeAccount(raw: Partial<AnonymizerAccount> & Record<string, unknown>): AnonymizerAccount {
  // Bezpečný fallback pre prípadné staršie JSON záznamy z prvej verzie (mesačný model -> ročný)
  const legacyAnnualLimit =
    raw.annual_limit !== undefined
      ? Number(raw.annual_limit)
      : raw.monthly_limit !== undefined
      ? Number(raw.monthly_limit)
      : DEFAULT_ANONYMIZER_PLAN.annualLimit;
  const legacyAnnualPrice =
    raw.annual_price_eur !== undefined
      ? Number(raw.annual_price_eur)
      : raw.monthly_price_eur !== undefined
      ? Number(raw.monthly_price_eur)
      : DEFAULT_ANONYMIZER_PLAN.annualPriceEur;
  const legacyExtraCredits =
    raw.purchased_extra_credits !== undefined
      ? Number(raw.purchased_extra_credits)
      : raw.bonus_credits !== undefined
      ? Number(raw.bonus_credits)
      : 0;

  return {
    id: String(raw.id || crypto.randomUUID()),
    created_at: String(raw.created_at || new Date().toISOString()),
    updated_at: String(raw.updated_at || new Date().toISOString()),
    municipality_name: String(raw.municipality_name || "Obec"),
    ico: String(raw.ico || ""),
    contact_email: String(raw.contact_email || "").trim().toLowerCase(),
    access_code_hash: String(raw.access_code_hash || ""),
    plan_name: String(raw.plan_name || DEFAULT_ANONYMIZER_PLAN.planName),
    annual_price_eur: Math.max(0, Number.isFinite(legacyAnnualPrice) ? legacyAnnualPrice : DEFAULT_ANONYMIZER_PLAN.annualPriceEur),
    annual_limit: Math.max(0, Math.floor(Number.isFinite(legacyAnnualLimit) ? legacyAnnualLimit : DEFAULT_ANONYMIZER_PLAN.annualLimit)),
    extra_pack_docs: Math.max(1, Math.floor(Number(raw.extra_pack_docs ?? DEFAULT_ANONYMIZER_PLAN.extraPackDocs))),
    extra_pack_price_eur: Math.max(0, Number(raw.extra_pack_price_eur ?? DEFAULT_ANONYMIZER_PLAN.extraPackPriceEur)),
    purchased_extra_credits: Math.max(0, Math.floor(Number.isFinite(legacyExtraCredits) ? legacyExtraCredits : 0)),
    extra_packs_count_cycle: Math.max(0, Math.floor(Number(raw.extra_packs_count_cycle ?? 0))),
    allow_overage: Boolean(raw.allow_overage ?? DEFAULT_ANONYMIZER_PLAN.allowOverage),
    subscription_cycle: Math.max(1, Math.floor(Number(raw.subscription_cycle ?? 1))),
    awaiting_first_login:
      raw.awaiting_first_login !== undefined
        ? Boolean(raw.awaiting_first_login)
        : !raw.subscription_started_at,
    subscription_started_at: raw.subscription_started_at ? String(raw.subscription_started_at) : null,
    subscription_ends_at: raw.subscription_ends_at ? String(raw.subscription_ends_at) : null,
    expiry_reminder_sent_for_end: String(raw.expiry_reminder_sent_for_end || ""),
    is_active: raw.is_active !== undefined ? Boolean(raw.is_active) : true,
    notes: String(raw.notes || ""),
  };
}

function normalizeUsage(raw: Partial<AnonymizerUsageRecord> & Record<string, unknown>): AnonymizerUsageRecord {
  const rawCharge = String(raw.charge_type || "annual_base");
  const chargeType: AnonymizerUsageRecord["charge_type"] =
    rawCharge === "extra_pack" || rawCharge === "bonus"
      ? "extra_pack"
      : rawCharge === "overage"
      ? "overage"
      : "annual_base";

  return {
    id: String(raw.id || crypto.randomUUID()),
    created_at: String(raw.created_at || new Date().toISOString()),
    account_id: String(raw.account_id || ""),
    subscription_cycle: Math.max(1, Math.floor(Number(raw.subscription_cycle ?? 1))),
    document_session_id: String(raw.document_session_id || ""),
    file_type: raw.file_type === "docx" ? "docx" : "pdf",
    export_format: raw.export_format === "docx" ? "docx" : "pdf",
    page_count: Math.max(1, Math.floor(Number(raw.page_count ?? 1))),
    auto_redactions_count: Math.max(0, Math.floor(Number(raw.auto_redactions_count ?? 0))),
    manual_redactions_count: Math.max(0, Math.floor(Number(raw.manual_redactions_count ?? 0))),
    charge_type: chargeType,
  };
}

function hasRealSupabaseConfig(): boolean {
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return Boolean(
    url &&
      url.startsWith("http") &&
      !url.includes("dummy.supabase.co") &&
      key &&
      key !== "dummy_key"
  );
}

function shouldFallbackFromPostgresError(err: unknown): boolean {
  if (!err || typeof err !== "object") return true;
  const e = err as { code?: string; message?: string };
  const code = String(e.code || "");
  const msg = String(e.message || "");
  return (
    code === "42P01" ||
    code === "42703" || // chýbajúci stĺpec pri starej verzii tabuľky -> fallback bez pádu
    code === "PGRST205" ||
    code === "PGRST204" ||
    /does not exist|schema cache|could not find|fetch failed|ENOTFOUND/i.test(msg)
  );
}

export function buildQuotaSummary(
  account: AnonymizerAccount | AnonymizerAccountPublic,
  usageRecords: AnonymizerUsageRecord[]
): AnnualQuotaSummary {
  const cycle = Math.max(1, Number(account.subscription_cycle || 1));
  const cycleRecords = usageRecords.filter((r) => r.subscription_cycle === cycle);

  const usedBase = cycleRecords.filter((r) => r.charge_type === "annual_base").length;
  const usedExtraPack = cycleRecords.filter((r) => r.charge_type === "extra_pack").length;
  const usedUnpaidOverage = cycleRecords.filter((r) => r.charge_type === "overage").length;
  const totalUsedInCycle = cycleRecords.length;

  const annualLimit = Math.max(0, Number(account.annual_limit ?? DEFAULT_ANONYMIZER_PLAN.annualLimit));
  const annualPriceEur = Number(account.annual_price_eur ?? DEFAULT_ANONYMIZER_PLAN.annualPriceEur);
  const extraPackDocs = Math.max(1, Number(account.extra_pack_docs ?? DEFAULT_ANONYMIZER_PLAN.extraPackDocs));
  const extraPackPriceEur = Number(account.extra_pack_price_eur ?? DEFAULT_ANONYMIZER_PLAN.extraPackPriceEur);
  const purchasedExtraCredits = Math.max(0, Number(account.purchased_extra_credits ?? 0));
  const extraPacksCountCycle = Math.max(0, Number(account.extra_packs_count_cycle ?? 0));

  const remainingBase = Math.max(0, annualLimit - usedBase);
  const totalRemainingCredits = remainingBase + purchasedExtraCredits;

  const nowMs = Date.now();
  const endsMs = account.subscription_ends_at ? Date.parse(account.subscription_ends_at) : NaN;
  const hasValidEnd = Number.isFinite(endsMs);
  const daysUntilExpiry = hasValidEnd ? Math.ceil((endsMs - nowMs) / DAY_MS) : null;
  const isExpired = hasValidEnd && endsMs < nowMs;
  const isExpiringSoon =
    daysUntilExpiry !== null &&
    daysUntilExpiry >= 0 &&
    daysUntilExpiry <= DEFAULT_ANONYMIZER_PLAN.expiryNoticeDaysBefore;

  const cycleRevenueEur = Number(
    (annualPriceEur + extraPacksCountCycle * extraPackPriceEur).toFixed(2)
  );

  const canProcessNextDoc =
    Boolean(account.is_active) &&
    !isExpired &&
    (totalRemainingCredits > 0 || Boolean(account.allow_overage));

  return {
    subscriptionCycle: cycle,
    awaitingFirstLogin: Boolean(account.awaiting_first_login),
    subscriptionStartedAt: account.subscription_started_at,
    subscriptionEndsAt: account.subscription_ends_at,
    daysUntilExpiry,
    isExpired,
    isExpiringSoon,
    annualLimit,
    annualPriceEur,
    extraPackDocs,
    extraPackPriceEur,
    purchasedExtraCredits,
    extraPacksCountCycle,
    usedBase,
    usedExtraPack,
    usedUnpaidOverage,
    totalUsedInCycle,
    remainingBase,
    totalRemainingCredits,
    allowOverage: Boolean(account.allow_overage),
    cycleRevenueEur,
    canProcessNextDoc,
  };
}

async function readAllAccountsFallback(): Promise<AnonymizerAccount[]> {
  const { data } = await loadFestivoJsonObject<Record<string, unknown>[]>(ACCOUNTS_JSON_KEY, []);
  return Array.isArray(data) ? data.map((r) => normalizeAccount(r)) : [];
}

async function writeAllAccountsFallback(accounts: AnonymizerAccount[]): Promise<void> {
  await saveFestivoJsonObject(ACCOUNTS_JSON_KEY, accounts);
}

async function readAllUsageFallback(): Promise<AnonymizerUsageRecord[]> {
  const { data } = await loadFestivoJsonObject<Record<string, unknown>[]>(USAGE_JSON_KEY, []);
  return Array.isArray(data) ? data.map((r) => normalizeUsage(r)) : [];
}

async function writeAllUsageFallback(records: AnonymizerUsageRecord[]): Promise<void> {
  await saveFestivoJsonObject(USAGE_JSON_KEY, records);
}

export async function findAccountByEmail(email: string): Promise<{
  account: AnonymizerAccount | null;
  backend: "postgres" | "storage";
}> {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) return { account: null, backend: "storage" };

  if (hasRealSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      const { data, error } = await client
        .from("festivo_anonymizer_accounts")
        .select("*")
        .eq("contact_email", cleanEmail)
        .maybeSingle();

      if (!error) {
        return {
          account: data ? normalizeAccount(data as Record<string, unknown>) : null,
          backend: "postgres",
        };
      }
      if (!shouldFallbackFromPostgresError(error)) {
        console.error("[AnonymizerStore] findAccountByEmail error:", error);
      }
    } catch (err) {
      if (!shouldFallbackFromPostgresError(err)) {
        console.error("[AnonymizerStore] findAccountByEmail exception:", err);
      }
    }
  }

  const all = await readAllAccountsFallback();
  return {
    account: all.find((a) => a.contact_email.toLowerCase() === cleanEmail) || null,
    backend: "storage",
  };
}

export async function findAccountById(id: string): Promise<{
  account: AnonymizerAccount | null;
  backend: "postgres" | "storage";
}> {
  const cleanId = String(id || "").trim();
  if (!cleanId) return { account: null, backend: "storage" };

  if (hasRealSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      const { data, error } = await client
        .from("festivo_anonymizer_accounts")
        .select("*")
        .eq("id", cleanId)
        .maybeSingle();

      if (!error) {
        return {
          account: data ? normalizeAccount(data as Record<string, unknown>) : null,
          backend: "postgres",
        };
      }
      if (!shouldFallbackFromPostgresError(error)) {
        console.error("[AnonymizerStore] findAccountById error:", error);
      }
    } catch (err) {
      if (!shouldFallbackFromPostgresError(err)) {
        console.error("[AnonymizerStore] findAccountById exception:", err);
      }
    }
  }

  const all = await readAllAccountsFallback();
  return {
    account: all.find((a) => a.id === cleanId) || null,
    backend: "storage",
  };
}

export async function getUsageForAccount(
  accountId: string,
  cycle?: number
): Promise<AnonymizerUsageRecord[]> {
  if (hasRealSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      let query = client
        .from("festivo_anonymizer_usage")
        .select("*")
        .eq("account_id", accountId)
        .order("created_at", { ascending: false })
        .limit(500);
      if (cycle !== undefined) {
        query = query.eq("subscription_cycle", cycle);
      }
      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        return data.map((r) => normalizeUsage(r as Record<string, unknown>));
      }
      if (error && !shouldFallbackFromPostgresError(error)) {
        console.error("[AnonymizerStore] getUsageForAccount error:", error);
      }
    } catch (err) {
      if (!shouldFallbackFromPostgresError(err)) {
        console.error("[AnonymizerStore] getUsageForAccount exception:", err);
      }
    }
  }

  const all = await readAllUsageFallback();
  return all
    .filter(
      (r) =>
        r.account_id === accountId && (cycle === undefined || r.subscription_cycle === cycle)
    )
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, 500);
}

export async function activateTechnicalYearOnFirstLogin(
  accountId: string
): Promise<AnonymizerAccount | null> {
  const { account, backend } = await findAccountById(accountId);
  if (!account) return null;

  if (!account.awaiting_first_login && account.subscription_started_at && account.subscription_ends_at) {
    return account;
  }

  const now = new Date();
  const startedAt = now.toISOString();
  const endsAt = computeTechnicalYearEndIso(now);
  const patch = {
    awaiting_first_login: false,
    subscription_started_at: startedAt,
    subscription_ends_at: endsAt,
    expiry_reminder_sent_for_end: "",
    updated_at: startedAt,
  };

  if (backend === "postgres" && hasRealSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      const { data, error } = await client
        .from("festivo_anonymizer_accounts")
        .update(patch)
        .eq("id", accountId)
        .select("*")
        .single();
      if (!error && data) {
        return normalizeAccount(data as Record<string, unknown>);
      }
    } catch (err) {
      console.error("[AnonymizerStore] activateTechnicalYearOnFirstLogin pg error:", err);
    }
  }

  const all = await readAllAccountsFallback();
  const idx = all.findIndex((a) => a.id === accountId);
  if (idx >= 0) {
    all[idx] = normalizeAccount({ ...all[idx], ...patch });
    await writeAllAccountsFallback(all);
    return all[idx];
  }
  return normalizeAccount({ ...account, ...patch });
}

export async function getAccountQuotaSummary(accountId: string): Promise<{
  account: AnonymizerAccountPublic | null;
  quota: AnnualQuotaSummary | null;
  recentUsage: AnonymizerUsageRecord[];
  backend: "postgres" | "storage";
}> {
  const { account, backend } = await findAccountById(accountId);
  if (!account) {
    return { account: null, quota: null, recentUsage: [], backend };
  }
  const usage = await getUsageForAccount(accountId, account.subscription_cycle);
  const quota = buildQuotaSummary(account, usage);
  return {
    account: stripSecretHash(account),
    quota,
    recentUsage: usage.slice(0, 30),
    backend,
  };
}

export async function listAccountsWithUsage(): Promise<{
  items: AccountWithUsage[];
  backend: "postgres" | "storage";
  backendReason?: string;
}> {
  let accounts: AnonymizerAccount[] = [];
  let allUsage: AnonymizerUsageRecord[] = [];
  let backend: "postgres" | "storage" = "storage";
  let backendReason: string | undefined;

  if (hasRealSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      const [accRes, usageRes] = await Promise.all([
        client
          .from("festivo_anonymizer_accounts")
          .select("*")
          .order("created_at", { ascending: false }),
        client
          .from("festivo_anonymizer_usage")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(10000),
      ]);

      if (!accRes.error && !usageRes.error) {
        accounts = (accRes.data || []).map((a) => normalizeAccount(a as Record<string, unknown>));
        allUsage = (usageRes.data || []).map((u) => normalizeUsage(u as Record<string, unknown>));
        backend = "postgres";
      } else {
        const err = accRes.error || usageRes.error;
        const code = err && typeof err === "object" && "code" in err ? String(err.code || "") : "";
        const msg = err && typeof err === "object" && "message" in err ? String(err.message || "") : String(err);
        backendReason = `Postgres: ${code ? `${code} – ` : ""}${msg}`;
        if (err && !shouldFallbackFromPostgresError(err)) {
          console.error("[AnonymizerStore] listAccountsWithUsage error:", err);
        }
      }
    } catch (err) {
      backendReason = `Postgres výnimka: ${err instanceof Error ? err.message : String(err)}`;
      if (!shouldFallbackFromPostgresError(err)) {
        console.error("[AnonymizerStore] listAccountsWithUsage exception:", err);
      }
    }
  } else {
    backendReason =
      "Chýba SUPABASE_URL (alebo NEXT_PUBLIC_SUPABASE_URL) alebo SUPABASE_SERVICE_ROLE_KEY v prostredí servera.";
  }

  if (backend === "storage") {
    accounts = (await readAllAccountsFallback()).sort((a, b) =>
      a.created_at < b.created_at ? 1 : -1
    );
    allUsage = (await readAllUsageFallback()).sort((a, b) =>
      a.created_at < b.created_at ? 1 : -1
    );
  }

  const usageByAccount = new Map<string, AnonymizerUsageRecord[]>();
  for (const rec of allUsage) {
    const arr = usageByAccount.get(rec.account_id) || [];
    arr.push(rec);
    usageByAccount.set(rec.account_id, arr);
  }

  const items: AccountWithUsage[] = accounts.map((acc) => {
    const accUsage = (usageByAccount.get(acc.id) || []).filter(
      (r) => r.subscription_cycle === acc.subscription_cycle
    );
    return {
      account: stripSecretHash(acc),
      quota: buildQuotaSummary(acc, accUsage),
      recentUsage: accUsage.slice(0, 30),
    };
  });

  return { items, backend, backendReason };
}

export async function createMunicipalityAccount(input: {
  municipalityName: string;
  ico?: string;
  contactEmail: string;
  accessCode?: string;
  planName?: string;
  annualPriceEur?: number;
  annualLimit?: number;
  extraPackDocs?: number;
  extraPackPriceEur?: number;
  allowOverage?: boolean;
  purchasedExtraCredits?: number;
  notes?: string;
}): Promise<{
  ok: boolean;
  account?: AnonymizerAccountPublic;
  plainAccessCode?: string;
  backend?: "postgres" | "storage";
  error?: string;
}> {
  const cleanName = String(input.municipalityName || "").trim().slice(0, 200);
  const cleanEmail = String(input.contactEmail || "").trim().toLowerCase().slice(0, 200);
  if (!cleanName || !cleanEmail) {
    return { ok: false, error: "Vyplňte názov obce a e-mailovú adresu." };
  }

  const existing = await findAccountByEmail(cleanEmail);
  if (existing.account) {
    return {
      ok: false,
      error: `Účet pre e-mail ${cleanEmail} už existuje (${existing.account.municipality_name}).`,
    };
  }

  const plainAccessCode =
    String(input.accessCode || "").trim().toUpperCase() || generateReadableAccessCode();
  const nowIso = new Date().toISOString();

  const newRecord: AnonymizerAccount = normalizeAccount({
    id: crypto.randomUUID(),
    created_at: nowIso,
    updated_at: nowIso,
    municipality_name: cleanName,
    ico: String(input.ico || "").trim().slice(0, 40),
    contact_email: cleanEmail,
    access_code_hash: hashAccessCode(plainAccessCode),
    plan_name: String(input.planName || DEFAULT_ANONYMIZER_PLAN.planName).trim().slice(0, 100),
    annual_price_eur: Math.max(
      0,
      Number(input.annualPriceEur ?? DEFAULT_ANONYMIZER_PLAN.annualPriceEur)
    ),
    annual_limit: Math.max(
      0,
      Math.floor(Number(input.annualLimit ?? DEFAULT_ANONYMIZER_PLAN.annualLimit))
    ),
    extra_pack_docs: Math.max(
      1,
      Math.floor(Number(input.extraPackDocs ?? DEFAULT_ANONYMIZER_PLAN.extraPackDocs))
    ),
    extra_pack_price_eur: Math.max(
      0,
      Number(input.extraPackPriceEur ?? DEFAULT_ANONYMIZER_PLAN.extraPackPriceEur)
    ),
    purchased_extra_credits: Math.max(0, Math.floor(Number(input.purchasedExtraCredits ?? 0))),
    extra_packs_count_cycle: 0,
    allow_overage:
      input.allowOverage !== undefined
        ? Boolean(input.allowOverage)
        : DEFAULT_ANONYMIZER_PLAN.allowOverage,
    subscription_cycle: 1,
    awaiting_first_login: true,
    subscription_started_at: null,
    subscription_ends_at: null,
    expiry_reminder_sent_for_end: "",
    is_active: true,
    notes: String(input.notes || "").trim().slice(0, 1000),
  });

  if (hasRealSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      const { data, error } = await client
        .from("festivo_anonymizer_accounts")
        .insert(newRecord)
        .select("*")
        .single();

      if (!error && data) {
        return {
          ok: true,
          account: stripSecretHash(normalizeAccount(data as Record<string, unknown>)),
          plainAccessCode,
          backend: "postgres",
        };
      }
      if (error && !shouldFallbackFromPostgresError(error)) {
        if (error.code === "23505") {
          return { ok: false, error: `Účet pre e-mail ${cleanEmail} už existuje.` };
        }
        return { ok: false, error: error.message };
      }
    } catch (err) {
      if (!shouldFallbackFromPostgresError(err)) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  }

  const all = await readAllAccountsFallback();
  all.unshift(newRecord);
  await writeAllAccountsFallback(all);

  return {
    ok: true,
    account: stripSecretHash(newRecord),
    plainAccessCode,
    backend: "storage",
  };
}

export async function updateMunicipalityAccount(
  id: string,
  patch: {
    municipalityName?: string;
    ico?: string;
    planName?: string;
    annualPriceEur?: number;
    annualLimit?: number;
    extraPackDocs?: number;
    extraPackPriceEur?: number;
    purchasedExtraCredits?: number;
    allowOverage?: boolean;
    isActive?: boolean;
    notes?: string;
    resetAccessCode?: boolean;
    subscriptionStartedAt?: string | null;
    subscriptionEndsAt?: string | null;
    awaitingFirstLogin?: boolean;
    expiryReminderSentForEnd?: string;
    subscriptionCycle?: number;
    extraPacksCountCycle?: number;
  }
): Promise<{
  ok: boolean;
  account?: AnonymizerAccountPublic;
  newPlainAccessCode?: string;
  backend?: "postgres" | "storage";
  error?: string;
}> {
  const { account: existing } = await findAccountById(id);
  if (!existing) {
    return { ok: false, error: "Účet obce nebol nájdený." };
  }

  let newPlainAccessCode: string | undefined;
  const updateFields: Partial<AnonymizerAccount> = {
    updated_at: new Date().toISOString(),
  };

  if (patch.municipalityName !== undefined) {
    updateFields.municipality_name = String(patch.municipalityName).trim().slice(0, 200);
  }
  if (patch.ico !== undefined) {
    updateFields.ico = String(patch.ico).trim().slice(0, 40);
  }
  if (patch.planName !== undefined) {
    updateFields.plan_name = String(patch.planName).trim().slice(0, 100);
  }
  if (patch.annualPriceEur !== undefined && Number.isFinite(Number(patch.annualPriceEur))) {
    updateFields.annual_price_eur = Math.max(0, Number(patch.annualPriceEur));
  }
  if (patch.annualLimit !== undefined && Number.isFinite(Number(patch.annualLimit))) {
    updateFields.annual_limit = Math.max(0, Math.floor(Number(patch.annualLimit)));
  }
  if (patch.extraPackDocs !== undefined && Number.isFinite(Number(patch.extraPackDocs))) {
    updateFields.extra_pack_docs = Math.max(1, Math.floor(Number(patch.extraPackDocs)));
  }
  if (patch.extraPackPriceEur !== undefined && Number.isFinite(Number(patch.extraPackPriceEur))) {
    updateFields.extra_pack_price_eur = Math.max(0, Number(patch.extraPackPriceEur));
  }
  if (
    patch.purchasedExtraCredits !== undefined &&
    Number.isFinite(Number(patch.purchasedExtraCredits))
  ) {
    updateFields.purchased_extra_credits = Math.max(0, Math.floor(Number(patch.purchasedExtraCredits)));
  }
  if (patch.allowOverage !== undefined) {
    updateFields.allow_overage = Boolean(patch.allowOverage);
  }
  if (patch.isActive !== undefined) {
    updateFields.is_active = Boolean(patch.isActive);
  }
  if (patch.notes !== undefined) {
    updateFields.notes = String(patch.notes).trim().slice(0, 1000);
  }
  if (patch.subscriptionStartedAt !== undefined) {
    updateFields.subscription_started_at = patch.subscriptionStartedAt;
  }
  if (patch.subscriptionEndsAt !== undefined) {
    updateFields.subscription_ends_at = patch.subscriptionEndsAt;
  }
  if (patch.awaitingFirstLogin !== undefined) {
    updateFields.awaiting_first_login = Boolean(patch.awaitingFirstLogin);
  }
  if (patch.expiryReminderSentForEnd !== undefined) {
    updateFields.expiry_reminder_sent_for_end = String(patch.expiryReminderSentForEnd);
  }
  if (patch.subscriptionCycle !== undefined && Number.isFinite(Number(patch.subscriptionCycle))) {
    updateFields.subscription_cycle = Math.max(1, Math.floor(Number(patch.subscriptionCycle)));
  }
  if (
    patch.extraPacksCountCycle !== undefined &&
    Number.isFinite(Number(patch.extraPacksCountCycle))
  ) {
    updateFields.extra_packs_count_cycle = Math.max(0, Math.floor(Number(patch.extraPacksCountCycle)));
  }
  if (patch.resetAccessCode) {
    newPlainAccessCode = generateReadableAccessCode();
    updateFields.access_code_hash = hashAccessCode(newPlainAccessCode);
  }

  if (hasRealSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      const { data, error } = await client
        .from("festivo_anonymizer_accounts")
        .update(updateFields)
        .eq("id", id)
        .select("*")
        .single();

      if (!error && data) {
        return {
          ok: true,
          account: stripSecretHash(normalizeAccount(data as Record<string, unknown>)),
          newPlainAccessCode,
          backend: "postgres",
        };
      }
      if (error && !shouldFallbackFromPostgresError(error)) {
        return { ok: false, error: error.message };
      }
    } catch (err) {
      if (!shouldFallbackFromPostgresError(err)) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  }

  const all = await readAllAccountsFallback();
  const idx = all.findIndex((a) => a.id === id);
  if (idx < 0) return { ok: false, error: "Účet obce nebol nájdený." };
  const merged = normalizeAccount({ ...all[idx], ...updateFields });
  all[idx] = merged;
  await writeAllAccountsFallback(all);

  return {
    ok: true,
    account: stripSecretHash(merged),
    newPlainAccessCode,
    backend: "storage",
  };
}

export async function addExtraDocumentPack(id: string) {
  const { account } = await findAccountById(id);
  if (!account) return { ok: false, error: "Účet obce nebol nájdený." };

  const packDocs = Math.max(1, account.extra_pack_docs || DEFAULT_ANONYMIZER_PLAN.extraPackDocs);
  return await updateMunicipalityAccount(id, {
    purchasedExtraCredits: account.purchased_extra_credits + packDocs,
    extraPacksCountCycle: account.extra_packs_count_cycle + 1,
    isActive: true,
  });
}

export async function renewAnnualSubscription(id: string) {
  const { account } = await findAccountById(id);
  if (!account) return { ok: false, error: "Účet obce nebol nájdený." };

  const nextCycle = account.subscription_cycle + 1;
  const endsMs = account.subscription_ends_at ? Date.parse(account.subscription_ends_at) : NaN;
  const isStillFuture = Number.isFinite(endsMs) && endsMs > Date.now();

  if (isStillFuture) {
    // Plynulé nadviazanie na aktuálny technický rok, aby obec nestratila ani 1 deň
    const nextStartDate = new Date(endsMs + 1);
    const nextEndIso = computeTechnicalYearEndIso(nextStartDate);
    return await updateMunicipalityAccount(id, {
      subscriptionCycle: nextCycle,
      extraPacksCountCycle: 0,
      awaitingFirstLogin: false,
      subscriptionStartedAt: nextStartDate.toISOString(),
      subscriptionEndsAt: nextEndIso,
      expiryReminderSentForEnd: "",
      isActive: true,
    });
  }

  // Expirovaný alebo nezačatý účet: ďalší technický rok začne plynúť od prvého prihlásenia
  return await updateMunicipalityAccount(id, {
    subscriptionCycle: nextCycle,
    extraPacksCountCycle: 0,
    awaitingFirstLogin: true,
    subscriptionStartedAt: null,
    subscriptionEndsAt: null,
    expiryReminderSentForEnd: "",
    isActive: true,
  });
}

export async function deleteMunicipalityAccount(
  id: string
): Promise<{ ok: boolean; error?: string }> {
  if (hasRealSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      const { error } = await client
        .from("festivo_anonymizer_accounts")
        .delete()
        .eq("id", id);

      if (!error) return { ok: true };
      if (!shouldFallbackFromPostgresError(error)) {
        return { ok: false, error: error.message };
      }
    } catch (err) {
      if (!shouldFallbackFromPostgresError(err)) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  }

  const [accounts, usage] = await Promise.all([
    readAllAccountsFallback(),
    readAllUsageFallback(),
  ]);
  await Promise.all([
    writeAllAccountsFallback(accounts.filter((a) => a.id !== id)),
    writeAllUsageFallback(usage.filter((u) => u.account_id !== id)),
  ]);
  return { ok: true };
}

export async function consumeDocumentCredit(params: {
  accountId: string;
  documentSessionId: string;
  fileType: "pdf" | "docx";
  exportFormat: "pdf" | "docx";
  pageCount: number;
  autoRedactionsCount: number;
  manualRedactionsCount: number;
}): Promise<{
  ok: boolean;
  status: number;
  alreadyCharged?: boolean;
  usageRecord?: AnonymizerUsageRecord;
  quota?: AnnualQuotaSummary;
  error?: string;
}> {
  const { account, backend } = await findAccountById(params.accountId);
  if (!account) {
    return { ok: false, status: 404, error: "Účet obce nebol nájdený." };
  }
  if (!account.is_active) {
    return {
      ok: false,
      status: 403,
      error: "Prístup pre vašu obec je momentálne pozastavený. Kontaktujte info@festivo.sk.",
    };
  }

  // Poistka: ak ešte neprebehla aktivácia technického roka, spustí sa teraz
  let activeAccount = account;
  if (activeAccount.awaiting_first_login || !activeAccount.subscription_ends_at) {
    const activated = await activateTechnicalYearOnFirstLogin(activeAccount.id);
    if (activated) activeAccount = activated;
  }

  const endsMs = activeAccount.subscription_ends_at
    ? Date.parse(activeAccount.subscription_ends_at)
    : NaN;
  if (Number.isFinite(endsMs) && endsMs < Date.now()) {
    const usage = await getUsageForAccount(activeAccount.id, activeAccount.subscription_cycle);
    return {
      ok: false,
      status: 403,
      quota: buildQuotaSummary(activeAccount, usage),
      error: `Ročné predplatné (${formatDateSkShort(activeAccount.subscription_started_at)} – ${formatDateSkShort(activeAccount.subscription_ends_at)}) skončilo. Požiadajte o predĺženie na ďalší technický rok (${formatEur(activeAccount.annual_price_eur)} / ${activeAccount.annual_limit} dokumentov).`,
    };
  }

  const cleanSessionId = String(params.documentSessionId || "").trim().slice(0, 120);
  if (!cleanSessionId) {
    return { ok: false, status: 400, error: "Chýba identifikátor dokumentu (documentSessionId)." };
  }

  const existingCycleUsage = await getUsageForAccount(
    activeAccount.id,
    activeAccount.subscription_cycle
  );
  const existingSessionRecord = existingCycleUsage.find(
    (r) => r.document_session_id === cleanSessionId
  );

  // Idempotencia: opakované stiahnutie PDF + DOCX z tej istej relácie dokumentu = 1 kredit
  if (existingSessionRecord) {
    return {
      ok: true,
      status: 200,
      alreadyCharged: true,
      usageRecord: existingSessionRecord,
      quota: buildQuotaSummary(activeAccount, existingCycleUsage),
    };
  }

  const usedBase = existingCycleUsage.filter((r) => r.charge_type === "annual_base").length;
  let chargeType: AnonymizerUsageRecord["charge_type"];
  let nextExtraCredits = activeAccount.purchased_extra_credits;

  if (usedBase < activeAccount.annual_limit) {
    chargeType = "annual_base";
  } else if (activeAccount.purchased_extra_credits > 0) {
    chargeType = "extra_pack";
    nextExtraCredits = activeAccount.purchased_extra_credits - 1;
  } else if (activeAccount.allow_overage) {
    chargeType = "overage";
  } else {
    return {
      ok: false,
      status: 403,
      quota: buildQuotaSummary(activeAccount, existingCycleUsage),
      error: `Vyčerpali ste ročný limit ${activeAccount.annual_limit} dokumentov. Doobjednajte si ďalší balík +${activeAccount.extra_pack_docs} dokumentov za ${formatEur(activeAccount.extra_pack_price_eur)} alebo nás kontaktujte na info@festivo.sk.`,
    };
  }

  // PRÍSNE ZERO-PII: ukladá sa iba anonymný technický záznam bez názvu súboru a bez obsahu!
  const record: AnonymizerUsageRecord = {
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    account_id: activeAccount.id,
    subscription_cycle: activeAccount.subscription_cycle,
    document_session_id: cleanSessionId,
    file_type: params.fileType === "docx" ? "docx" : "pdf",
    export_format: params.exportFormat === "docx" ? "docx" : "pdf",
    page_count: Math.max(1, Math.min(500, Math.floor(Number(params.pageCount || 1)))),
    auto_redactions_count: Math.max(
      0,
      Math.min(5000, Math.floor(Number(params.autoRedactionsCount || 0)))
    ),
    manual_redactions_count: Math.max(
      0,
      Math.min(5000, Math.floor(Number(params.manualRedactionsCount || 0)))
    ),
    charge_type: chargeType,
  };

  if (backend === "postgres" && hasRealSupabaseConfig()) {
    try {
      const client = getSupabaseAdmin();
      const { data: inserted, error: insErr } = await client
        .from("festivo_anonymizer_usage")
        .insert(record)
        .select("*")
        .single();

      if (insErr) {
        if (insErr.code === "23505") {
          const freshUsage = await getUsageForAccount(
            activeAccount.id,
            activeAccount.subscription_cycle
          );
          const match = freshUsage.find((r) => r.document_session_id === cleanSessionId);
          return {
            ok: true,
            status: 200,
            alreadyCharged: true,
            usageRecord: match,
            quota: buildQuotaSummary(activeAccount, freshUsage),
          };
        }
        return { ok: false, status: 500, error: insErr.message };
      }

      if (chargeType === "extra_pack") {
        await client
          .from("festivo_anonymizer_accounts")
          .update({
            purchased_extra_credits: nextExtraCredits,
            updated_at: new Date().toISOString(),
          })
          .eq("id", activeAccount.id);
        activeAccount.purchased_extra_credits = nextExtraCredits;
      }

      const normalizedRec = normalizeUsage(inserted as Record<string, unknown>);
      const updatedUsage = [normalizedRec, ...existingCycleUsage];
      return {
        ok: true,
        status: 200,
        alreadyCharged: false,
        usageRecord: normalizedRec,
        quota: buildQuotaSummary(activeAccount, updatedUsage),
      };
    } catch (err) {
      return {
        ok: false,
        status: 500,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  // Fallback JSON storage
  const allUsage = await readAllUsageFallback();
  allUsage.unshift(record);
  await writeAllUsageFallback(allUsage);

  if (chargeType === "extra_pack") {
    const allAccounts = await readAllAccountsFallback();
    const idx = allAccounts.findIndex((a) => a.id === activeAccount.id);
    if (idx >= 0) {
      allAccounts[idx].purchased_extra_credits = nextExtraCredits;
      allAccounts[idx].updated_at = new Date().toISOString();
      await writeAllAccountsFallback(allAccounts);
    }
    activeAccount.purchased_extra_credits = nextExtraCredits;
  }

  const updatedUsage = [record, ...existingCycleUsage];
  return {
    ok: true,
    status: 200,
    alreadyCharged: false,
    usageRecord: record,
    quota: buildQuotaSummary(activeAccount, updatedUsage),
  };
}

/**
 * Skontroluje obce, ktorým končí technický rok do 31 dní (1 mesiac vopred),
 * a odošle majiteľovi (FESTIVO_NOTIFY_EMAIL alebo info@festivo.sk) súhrnnú notifikáciu na vystavenie faktúry.
 */
export async function checkAndNotifyExpiringAnonymizerAccounts(force = false): Promise<{
  checked: boolean;
  notifiedCount: number;
  municipalities: string[];
  error?: string;
}> {
  try {
    const { data: meta } = await loadFestivoJsonObject<NotifyMetaState>(NOTIFY_META_JSON_KEY, {
      lastCheckAt: null,
      lastSentCount: 0,
    });

    if (!force && meta.lastCheckAt) {
      const elapsed = Date.now() - Date.parse(meta.lastCheckAt);
      if (Number.isFinite(elapsed) && elapsed < NOTIFY_THROTTLE_MS) {
        return { checked: false, notifiedCount: 0, municipalities: [] };
      }
    }

    const { items } = await listAccountsWithUsage();
    const toNotify = items.filter(({ account, quota }) => {
      if (!account.is_active || !account.subscription_ends_at) return false;
      if (quota.daysUntilExpiry === null) return false;
      // Notifikuj 1 mesiac vopred (<= 31 dní) až do 14 dní po expirácii, ak ešte nebola odoslaná pre toto výročie
      if (quota.daysUntilExpiry > DEFAULT_ANONYMIZER_PLAN.expiryNoticeDaysBefore) return false;
      if (quota.daysUntilExpiry < -14) return false;
      return account.expiry_reminder_sent_for_end !== account.subscription_ends_at;
    });

    await saveFestivoJsonObject<NotifyMetaState>(NOTIFY_META_JSON_KEY, {
      lastCheckAt: new Date().toISOString(),
      lastSentCount: toNotify.length,
    });

    if (toNotify.length === 0) {
      return { checked: true, notifiedCount: 0, municipalities: [] };
    }

    const notifyTo = (process.env.FESTIVO_NOTIFY_EMAIL || "info@festivo.sk").trim();
    const lines = toNotify.map(({ account, quota }) => {
      const statusText =
        quota.daysUntilExpiry !== null && quota.daysUntilExpiry < 0
          ? `EXPIROVALO pred ${Math.abs(quota.daysUntilExpiry)} dňami`
          : `končí o ${quota.daysUntilExpiry} dní`;
      return `• ${account.municipality_name}${account.ico ? ` (IČO: ${account.ico})` : ""} | ${account.contact_email}\n  Technický rok: ${formatDateSkShort(account.subscription_started_at)} – ${formatDateSkShort(account.subscription_ends_at)} (${statusText})\n  Využitie: ${quota.usedBase}/${quota.annualLimit} dok. (+${quota.purchasedExtraCredits} extra kreditov) | Obnova: ${formatEur(quota.annualPriceEur)}`;
    });

    const text = [
      `Upozornenie – predplatné GDPR Anonymizátora končí do 1 mesiaca pre ${toNotify.length} ${toNotify.length === 1 ? "obec" : "obcí"}:`,
      ``,
      ...lines,
      ``,
      `Postup: Vystavte obci faktúru na ďalší technický rok (60 € za 100 dok.) a po úhrade v /studio → „7. Anonymizátor (Obce)“ kliknite na „Predĺžiť o 1 rok (60 €)“.`,
    ].join("\n");

    const htmlRows = toNotify
      .map(
        ({ account, quota }) => `
        <tr>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;"><strong>${escapeHtml(account.municipality_name)}</strong>${account.ico ? `<br/><span style="color:#64748b;font-size:12px;">IČO: ${escapeHtml(account.ico)}</span>` : ""}</td>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-size:13px;">${escapeHtml(account.contact_email)}</td>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-size:13px;">${formatDateSkShort(account.subscription_started_at)} – <strong>${formatDateSkShort(account.subscription_ends_at)}</strong><br/><span style="color:#b45309;font-size:12px;">${quota.daysUntilExpiry !== null && quota.daysUntilExpiry < 0 ? `Expirovalo pred ${Math.abs(quota.daysUntilExpiry)} dňami` : `Končí o ${quota.daysUntilExpiry} dní`}</span></td>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-size:13px;">${quota.usedBase}/${quota.annualLimit} dok.</td>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-size:13px;font-weight:bold;">${formatEur(quota.annualPriceEur)}</td>
        </tr>`
      )
      .join("");

    const html = `
      <div style="font-family:sans-serif;max-width:720px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
        <h2 style="margin-top:0;color:#1e3a8a;">Pripomienka: O mesiac končí ročné predplatné Anonymizátora (${toNotify.length})</h2>
        <p style="font-size:14px;color:#334155;">Nasledujúcim obciam čoskoro končí technický rok služby <strong>FESTIVO GDPR Anonymizátor</strong>. Pripravte prosím faktúru na obnovu:</p>
        <table style="width:100%;border-collapse:collapse;margin:16px 0;">
          <thead>
            <tr style="background:#f8fafc;text-align:left;font-size:12px;text-transform:uppercase;color:#475569;">
              <th style="padding:8px;border-bottom:2px solid #cbd5e1;">Obec</th>
              <th style="padding:8px;border-bottom:2px solid #cbd5e1;">E-mail</th>
              <th style="padding:8px;border-bottom:2px solid #cbd5e1;">Technický rok</th>
              <th style="padding:8px;border-bottom:2px solid #cbd5e1;">Čerpanie</th>
              <th style="padding:8px;border-bottom:2px solid #cbd5e1;">Suma</th>
            </tr>
          </thead>
          <tbody>${htmlRows}</tbody>
        </table>
        <p style="font-size:13px;color:#475569;">Po uhradení faktúry kliknite v <strong>festivo.sk/studio → 7. Anonymizátor (Obce)</strong> na tlačidlo <em>„Predĺžiť o 1 rok (60 €)“</em>.</p>
      </div>
    `;

    await sendOutboundFestivoEmail({
      to: notifyTo,
      subject: `[FESTIVO Pripomienka] Končiace ročné predplatné Anonymizátora (${toNotify.length} ${toNotify.length === 1 ? "obec" : "obce"})`,
      text,
      html,
      replyToOverride: "info@festivo.sk",
    });

    for (const { account } of toNotify) {
      if (account.subscription_ends_at) {
        await updateMunicipalityAccount(account.id, {
          expiryReminderSentForEnd: account.subscription_ends_at,
        });
      }
    }

    return {
      checked: true,
      notifiedCount: toNotify.length,
      municipalities: toNotify.map((t) => t.account.municipality_name),
    };
  } catch (err) {
    console.error("[AnonymizerStore] checkAndNotifyExpiringAnonymizerAccounts error:", err);
    return {
      checked: false,
      notifiedCount: 0,
      municipalities: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
