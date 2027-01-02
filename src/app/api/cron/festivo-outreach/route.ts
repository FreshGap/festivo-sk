import { NextRequest, NextResponse } from "next/server";
import {
  getBratislavaClock,
  getEmailCooldownStatus,
  loadOutreachState,
  runCampaignSendBatch,
  saveOutreachState,
} from "@/lib/festivoOutreach";
import { syncZohoInboxIfConfiguredForCron } from "@/lib/festivoSmartInbox";
import { checkAndNotifyExpiringAnonymizerAccounts } from "@/lib/anonymizerStore";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const IMAP_SYNC_INTERVAL_MS = 15 * 60 * 1000;
const TICK_LOG_INTERVAL_MS = 15 * 60 * 1000;

function isAuthorizedCronRequest(req: NextRequest): boolean {
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  if (!cronSecret) return true;

  const authHeader = (req.headers.get("authorization") || "").trim();
  const xCronSecret = (req.headers.get("x-cron-secret") || "").trim();

  if (authHeader === `Bearer ${cronSecret}` || authHeader === cronSecret) return true;
  if (xCronSecret === cronSecret) return true;
  return false;
}

async function maybeRecordSkippedTick(summary: string) {
  try {
    const st = await loadOutreachState();
    const lastMs = st.settings.lastCronTickAt ? Date.parse(st.settings.lastCronTickAt) : 0;
    const nowMs = Date.now();
    // Nezaťažujeme Supabase zápisom každých 5 minút v noci / cez víkend / keď je pauza
    if (lastMs && nowMs - lastMs < TICK_LOG_INTERVAL_MS && st.settings.lastCronTickSummary === summary) {
      return;
    }
    st.settings.lastCronTickAt = new Date(nowMs).toISOString();
    st.settings.lastCronTickSummary = summary;
    await saveOutreachState(st);
  } catch {
    // Tichý fallback – nesmie zhodiť HTTP 200 pre cron-job.org
  }
}

async function handleCron(req: NextRequest) {
  if (!isAuthorizedCronRequest(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  // Kontrola končiacich ročných predplatných GDPR Anonymizátora (max 1× za 12 hod., beží aj keď sú kampane pozastavené)
  try {
    await checkAndNotifyExpiringAnonymizerAccounts(false);
  } catch {
    // Tichý fallback – nesmie blokovať cron
  }

  let state = await loadOutreachState();
  const clock = getBratislavaClock(
    state.settings.activeHoursStart,
    state.settings.activeHoursEnd,
    state.settings.onlyWorkingDays,
    state.settings.allowSaturday
  );

  if (state.settings.sendingPaused) {
    const reason = "Odosielanie je pozastavené používateľom.";
    await maybeRecordSkippedTick(reason);
    return NextResponse.json({ ok: true, skipped: true, reason });
  }

  if (!state.settings.autopilotEnabled) {
    const reason = "Autopilot nie je zapnutý.";
    await maybeRecordSkippedTick(reason);
    return NextResponse.json({ ok: true, skipped: true, reason });
  }

  if (!clock.allowedNow) {
    await maybeRecordSkippedTick(clock.note);
    return NextResponse.json({ ok: true, skipped: true, reason: clock.note });
  }

  const sentToday = state.sends.filter(
    (s) => (s.status === "SENT" || s.status === "BOUNCED") && s.dateBratislava === clock.dateStr
  ).length;
  if (sentToday >= state.settings.dailyLimit) {
    const reason = `Denný limit (${state.settings.dailyLimit}) je dnes už splnený.`;
    await maybeRecordSkippedTick(reason);
    return NextResponse.json({ ok: true, skipped: true, reason, sentToday });
  }

  const cooldown = getEmailCooldownStatus(state);
  if (!cooldown.ready) {
    const reason = `Čaká na ${cooldown.minGapMinutes}-min. rozostup (~${cooldown.waitMinutes} min.).`;
    await maybeRecordSkippedTick(reason);
    return NextResponse.json({
      ok: true,
      skipped: true,
      reason,
      waitMinutes: cooldown.waitMinutes,
      sentToday,
    });
  }

  // Zoho IMAP sync max raz za 15 minút s tvrdým 10 s timeoutom (ochrana pred 30 s limitom cron-job.org)
  let inboxSync: { ran: boolean; importedCount: number; error?: string } = {
    ran: false,
    importedCount: 0,
  };
  const lastImapMs = state.settings.lastImapCronSyncAt
    ? Date.parse(state.settings.lastImapCronSyncAt)
    : 0;
  if (!lastImapMs || Date.now() - lastImapMs >= IMAP_SYNC_INTERVAL_MS) {
    try {
      inboxSync = await Promise.race([
        syncZohoInboxIfConfiguredForCron(),
        new Promise<{ ran: boolean; importedCount: number; error?: string }>((resolve) =>
          setTimeout(
            () => resolve({ ran: false, importedCount: 0, error: "IMAP sync timeout (10s)" }),
            10000
          )
        ),
      ]);
      // Znovu načítaj stav, aby sme zachovali prípadné STOP odhlásenie z IMAP syncu
      state = await loadOutreachState();
      state.settings.lastImapCronSyncAt = new Date().toISOString();
      await saveOutreachState(state);
    } catch {
      // IMAP sync nesmie zablokovať odoslanie e-mailu
    }
  }

  // DRIP REŽIM: vždy presne 1 e-mail na jeden beh z cron-job.org (min. 5 min. rozostup)
  const res = await runCampaignSendBatch({
    maxBatchSize: 1,
    forceIgnoreSchedule: false,
    enforceDripSpacing: true,
  });

  // Zapíš čas a súhrn posledného tiku cronu
  try {
    const fresh = await loadOutreachState();
    fresh.settings.lastCronTickAt = new Date().toISOString();
    fresh.settings.lastCronTickSummary =
      res.sentCount > 0
        ? `Odoslaný 1 e-mail (dnes ${res.state.sentTodayCount}/${fresh.settings.dailyLimit})`
        : res.skippedReason || (res.failedCount > 0 ? "Chyba odoslania" : "Preskočené");
    await saveOutreachState(fresh);
  } catch {
    // ignore tick metadata save error
  }

  return NextResponse.json({
    ok: res.ok,
    inboxSyncRan: inboxSync.ran,
    sentCount: res.sentCount,
    failedCount: res.failedCount,
    skippedReason: res.skippedReason || null,
    remainingInCampaign: res.remainingInCampaign,
  });
}

export async function GET(req: NextRequest) {
  return handleCron(req);
}

export async function POST(req: NextRequest) {
  return handleCron(req);
}
