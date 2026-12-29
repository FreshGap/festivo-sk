import { loadFestivoJsonObject, saveFestivoJsonObject } from "./festivoStorage";

const REOON_CACHE_STORAGE_KEY = "festivo_reoon_cache_v1.json";
const REOON_ACTIVE_BULK_KEY = "festivo_reoon_bulk_task_v1.json";
const ACTIVE_BULK_TASK_MAX_AGE_MS = 6 * 3600 * 1000;

export interface ReoonBalanceInfo {
  configured: boolean;
  remainingDaily: number;
  remainingInstant: number;
  totalRemaining: number;
  exhausted: boolean;
  error?: string;
}

export interface ReoonCachedEntry {
  email: string;
  status: string;
  isSafeToSend: boolean;
  isRoleAccount: boolean;
  isDeliverable: boolean;
  checkedAt: string;
}

export interface ActiveFestivoReoonBulkTask {
  taskId: string;
  submittedCount: number;
  submittedEmails: string[];
  cacheAppliedCount: number;
  cappedByQuota: boolean;
  createdAt: string;
}

const HARD_REJECT_STATUSES = new Set([
  "invalid",
  "disabled",
  "disposable",
  "spamtrap",
  "inbox_full",
]);

function resolveReoonApiKey(apiKeyOverride?: string): string {
  return String(apiKeyOverride || process.env.REOON_API_KEY || "").trim();
}

function isQuotaErrorText(text: string): boolean {
  return /(credit|credits|limit|balance|quota|insufficient|exhausted|invalid_api_key|api key)/i.test(
    text || ""
  );
}

export function isReoonHardRejectedStatus(status?: string | null): boolean {
  const s = String(status || "").trim().toLowerCase();
  return HARD_REJECT_STATUSES.has(s);
}

export function isReoonStrictApprovedStatus(status?: string | null): boolean {
  const s = String(status || "").trim().toLowerCase();
  return s === "safe" || s === "role_account";
}

export function isReoonStatusAllowedForSending(
  status: string | undefined | null,
  allowCatchAll: boolean
): boolean {
  const s = String(status || "").trim().toLowerCase();
  if (!s || s === "pending") return true;
  if (s === "safe" || s === "role_account") return true;
  if (s === "catch_all") return Boolean(allowCatchAll);
  return false;
}

export async function loadReoonCacheMap(): Promise<Record<string, ReoonCachedEntry>> {
  const { data } = await loadFestivoJsonObject<Record<string, ReoonCachedEntry>>(
    REOON_CACHE_STORAGE_KEY,
    {}
  );
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  return data;
}

export async function saveReoonCacheEntries(entries: ReoonCachedEntry[]): Promise<void> {
  if (!entries || entries.length === 0) return;
  const current = await loadReoonCacheMap();
  let changed = false;

  for (const entry of entries) {
    const email = String(entry?.email || "").trim().toLowerCase();
    const status = String(entry?.status || "").trim().toLowerCase();
    if (!email || !email.includes("@") || !status) continue;
    current[email] = {
      email,
      status,
      isSafeToSend: Boolean(entry.isSafeToSend),
      isRoleAccount: Boolean(entry.isRoleAccount),
      isDeliverable: Boolean(entry.isDeliverable),
      checkedAt: entry.checkedAt || new Date().toISOString(),
    };
    changed = true;
  }

  if (changed) {
    await saveFestivoJsonObject(REOON_CACHE_STORAGE_KEY, current);
  }
}

export async function removeEmailsFromReoonCache(emails: string[]): Promise<number> {
  if (!emails || emails.length === 0) return 0;
  const current = await loadReoonCacheMap();
  let removed = 0;

  for (const raw of emails) {
    const em = String(raw || "").trim().toLowerCase();
    if (em && Object.prototype.hasOwnProperty.call(current, em)) {
      delete current[em];
      removed++;
    }
  }

  if (removed > 0) {
    await saveFestivoJsonObject(REOON_CACHE_STORAGE_KEY, current);
  }
  return removed;
}

export async function checkReoonBalance(apiKeyOverride?: string): Promise<ReoonBalanceInfo> {
  const key = resolveReoonApiKey(apiKeyOverride);
  if (!key) {
    return {
      configured: false,
      remainingDaily: 0,
      remainingInstant: 0,
      totalRemaining: 0,
      exhausted: true,
      error: "REOON_API_KEY nie je nastavený.",
    };
  }

  try {
    const res = await fetch(
      `https://emailverifier.reoon.com/api/v1/check-account-balance/?key=${encodeURIComponent(key)}`,
      { signal: AbortSignal.timeout(6000) }
    );
    const data = await res.json().catch(() => ({}));

    const remainingDaily = Number(data?.remaining_daily_credits ?? 0) || 0;
    const remainingInstant = Number(data?.remaining_instant_credits ?? 0) || 0;
    const totalRemaining = Math.max(0, remainingDaily + remainingInstant);

    if (!res.ok || data?.status === "error") {
      const errMsg = String(data?.reason || data?.error || data?.message || `HTTP ${res.status}`);
      return {
        configured: true,
        remainingDaily,
        remainingInstant,
        totalRemaining,
        exhausted: totalRemaining <= 0 || isQuotaErrorText(errMsg),
        error: errMsg,
      };
    }

    return {
      configured: true,
      remainingDaily,
      remainingInstant,
      totalRemaining,
      exhausted: totalRemaining <= 0,
    };
  } catch (err: unknown) {
    return {
      configured: true,
      remainingDaily: 0,
      remainingInstant: 0,
      totalRemaining: 0,
      exhausted: false,
      error: err instanceof Error ? err.message : "Timeout pri kontrole zostatku Reoon.",
    };
  }
}

export async function verifySingleEmailWithReoon(
  email: string,
  apiKeyOverride?: string,
  preloadedCache?: Record<string, ReoonCachedEntry>
): Promise<
  | { ok: true; entry: ReoonCachedEntry; fromCache: boolean }
  | { ok: false; quotaExceeded: boolean; error: string }
> {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes("@")) {
    return { ok: false, quotaExceeded: false, error: "Neplatný e-mail." };
  }

  const cacheMap = preloadedCache ?? (await loadReoonCacheMap());
  const cached = cacheMap[cleanEmail];
  if (cached && cached.status) {
    return { ok: true, entry: cached, fromCache: true };
  }

  const key = resolveReoonApiKey(apiKeyOverride);
  if (!key) {
    return {
      ok: false,
      quotaExceeded: true,
      error: "REOON_API_KEY nie je nastavený.",
    };
  }

  try {
    const url = `https://emailverifier.reoon.com/api/v1/verify?email=${encodeURIComponent(
      cleanEmail
    )}&key=${encodeURIComponent(key)}&mode=power`;
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    const data = await res.json().catch(() => ({}));
    const rawStatus = String(data?.status || "").trim().toLowerCase();
    const errDetails = String(data?.reason || data?.error || data?.message || "");

    if (
      res.status === 402 ||
      res.status === 429 ||
      rawStatus === "invalid_api_key" ||
      isQuotaErrorText(rawStatus) ||
      isQuotaErrorText(errDetails)
    ) {
      return {
        ok: false,
        quotaExceeded: true,
        error: errDetails || rawStatus || `HTTP ${res.status}`,
      };
    }

    if (!res.ok || !rawStatus || rawStatus === "error") {
      return {
        ok: false,
        quotaExceeded: false,
        error: errDetails || rawStatus || `HTTP ${res.status}`,
      };
    }

    const approved = isReoonStrictApprovedStatus(rawStatus) && data?.is_safe_to_send !== false;
    const entry: ReoonCachedEntry = {
      email: cleanEmail,
      status: rawStatus,
      isSafeToSend: approved,
      isRoleAccount: rawStatus === "role_account" || Boolean(data?.is_role_account),
      isDeliverable:
        typeof data?.is_deliverable === "boolean" ? data.is_deliverable : approved,
      checkedAt: new Date().toISOString(),
    };

    if (!preloadedCache) {
      await saveReoonCacheEntries([entry]);
    } else {
      preloadedCache[cleanEmail] = entry;
    }

    return { ok: true, entry, fromCache: false };
  } catch (err: unknown) {
    return {
      ok: false,
      quotaExceeded: false,
      error: err instanceof Error ? err.message : "Reoon timeout",
    };
  }
}

export async function createReoonBulkTask(
  emails: string[],
  apiKeyOverride?: string,
  taskName = "Festivo Obce SR"
): Promise<
  | {
      ok: true;
      taskId: string;
      countSubmitted: number;
      countProcessing: number;
      countDuplicatesRemoved: number;
      countRejectedEmails: number;
    }
  | {
      ok: false;
      error: string;
      quotaExceeded: boolean;
    }
> {
  const key = resolveReoonApiKey(apiKeyOverride);
  if (!key) {
    return {
      ok: false,
      error: "REOON_API_KEY nie je nastavený.",
      quotaExceeded: true,
    };
  }

  const uniqueEmails = Array.from(
    new Set(
      (emails || [])
        .map((e) => String(e || "").trim().toLowerCase())
        .filter((e) => e.includes("@") && e.length >= 5)
    )
  );
  if (uniqueEmails.length === 0) {
    return {
      ok: false,
      error: "Žiadne e-maily na hromadné overenie.",
      quotaExceeded: false,
    };
  }

  try {
    const res = await fetch(
      "https://emailverifier.reoon.com/api/v1/create-bulk-verification-task/",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: String(taskName || "Festivo Obce SR").slice(0, 25),
          emails: uniqueEmails,
          key,
        }),
        signal: AbortSignal.timeout(25000),
      }
    );
    const data = await res.json().catch(() => ({}));

    if (
      (res.status === 201 || res.ok) &&
      data?.status === "success" &&
      data?.task_id !== undefined &&
      data?.task_id !== null
    ) {
      return {
        ok: true,
        taskId: String(data.task_id),
        countSubmitted: Number(data.count_submitted ?? uniqueEmails.length),
        countProcessing: Number(data.count_processing ?? uniqueEmails.length),
        countDuplicatesRemoved: Number(data.count_duplicates_removed ?? 0),
        countRejectedEmails: Number(data.count_rejected_emails ?? 0),
      };
    }

    const errMsg = String(data?.reason || data?.error || data?.message || `HTTP ${res.status}`);
    return {
      ok: false,
      error: errMsg,
      quotaExceeded: res.status === 402 || res.status === 429 || isQuotaErrorText(errMsg),
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Timeout pri vytváraní Reoon Bulk úlohy.",
      quotaExceeded: false,
    };
  }
}

export async function getReoonBulkTaskStatus(
  taskId: string,
  apiKeyOverride?: string
): Promise<
  | { ok: false; taskStatus: "error"; error: string }
  | {
      ok: true;
      taskStatus: "waiting" | "running";
      countTotal: number;
      countChecked: number;
      progressPercentage: number;
    }
  | {
      ok: true;
      taskStatus: "completed";
      countTotal: number;
      countChecked: number;
      progressPercentage: number;
      entries: ReoonCachedEntry[];
    }
> {
  const key = resolveReoonApiKey(apiKeyOverride);
  if (!key) {
    return { ok: false, taskStatus: "error", error: "REOON_API_KEY nie je nastavený." };
  }

  try {
    const url = `https://emailverifier.reoon.com/api/v1/get-result-bulk-verification-task/?key=${encodeURIComponent(
      key
    )}&task_id=${encodeURIComponent(taskId)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    const data = await res.json().catch(() => ({}));
    const rawStatus = String(data?.status || "").trim().toLowerCase();

    if (
      !res.ok ||
      !rawStatus ||
      rawStatus === "error" ||
      rawStatus === "file_not_found" ||
      rawStatus === "file_loading_error"
    ) {
      return {
        ok: false,
        taskStatus: "error",
        error: String(data?.reason || data?.error || rawStatus || `HTTP ${res.status}`),
      };
    }

    if (rawStatus !== "completed") {
      return {
        ok: true,
        taskStatus: rawStatus === "waiting" ? "waiting" : "running",
        countTotal: Number(data?.count_total || 0),
        countChecked: Number(data?.count_checked || 0),
        progressPercentage: Number(data?.progress_percentage || 0),
      };
    }

    const entries: ReoonCachedEntry[] = [];
    const seen = new Set<string>();
    const checkedAt = new Date().toISOString();
    const rawResults = data?.results;

    const pushItem = (item: unknown, dictKey?: string) => {
      if (!item || typeof item !== "object") return;
      const obj = item as Record<string, unknown>;
      const email = String(obj.email || dictKey || "").trim().toLowerCase();
      const status = String(obj.status || "").trim().toLowerCase();
      if (!email || !email.includes("@") || !status || seen.has(email)) return;
      seen.add(email);

      const approved = isReoonStrictApprovedStatus(status) && obj.is_safe_to_send !== false;
      entries.push({
        email,
        status,
        isSafeToSend: approved,
        isRoleAccount: status === "role_account" || Boolean(obj.is_role_account),
        isDeliverable:
          typeof obj.is_deliverable === "boolean" ? obj.is_deliverable : approved,
        checkedAt,
      });
    };

    if (Array.isArray(rawResults)) {
      for (const item of rawResults) pushItem(item);
    } else if (rawResults && typeof rawResults === "object") {
      for (const [k, v] of Object.entries(rawResults as Record<string, unknown>)) {
        pushItem(v, k);
      }
    }

    return {
      ok: true,
      taskStatus: "completed",
      countTotal: Number(data?.count_total || entries.length),
      countChecked: Number(data?.count_checked || entries.length),
      progressPercentage: 100,
      entries,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      taskStatus: "error",
      error: err instanceof Error ? err.message : "Timeout pri kontrole Reoon úlohy.",
    };
  }
}

export async function readActiveReoonBulkTask(): Promise<ActiveFestivoReoonBulkTask | null> {
  try {
    const { data } = await loadFestivoJsonObject<ActiveFestivoReoonBulkTask | null>(
      REOON_ACTIVE_BULK_KEY,
      null
    );
    if (!data || !data.taskId || !data.createdAt) return null;

    const createdMs = Date.parse(String(data.createdAt));
    if (!Number.isFinite(createdMs) || Date.now() - createdMs > ACTIVE_BULK_TASK_MAX_AGE_MS) {
      return null;
    }

    return {
      taskId: String(data.taskId),
      submittedCount: Number(data.submittedCount || 0),
      submittedEmails: Array.isArray(data.submittedEmails)
        ? data.submittedEmails.map((e) => String(e || "").trim().toLowerCase()).filter(Boolean)
        : [],
      cacheAppliedCount: Number(data.cacheAppliedCount || 0),
      cappedByQuota: Boolean(data.cappedByQuota),
      createdAt: String(data.createdAt),
    };
  } catch {
    return null;
  }
}

export async function writeActiveReoonBulkTask(
  task: ActiveFestivoReoonBulkTask
): Promise<void> {
  await saveFestivoJsonObject(REOON_ACTIVE_BULK_KEY, task);
}

export async function clearActiveReoonBulkTask(): Promise<void> {
  await saveFestivoJsonObject(REOON_ACTIVE_BULK_KEY, null);
}
