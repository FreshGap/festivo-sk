import { NextRequest, NextResponse } from "next/server";
import { loadOutreachState, runCampaignSendBatch } from "@/lib/festivoOutreach";
import { syncZohoInboxIfConfiguredForCron } from "@/lib/festivoSmartInbox";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handleCron(req: NextRequest) {
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  const authHeader = req.headers.get("authorization") || "";

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  // Najprv zosynchronizuj prichádzajúci Zoho Inbox (aby sa STOP odpovede odhlásili pred odoslaním novej dávky)
  let inboxSync: { ran: boolean; importedCount: number; error?: string } = {
    ran: false,
    importedCount: 0,
  };
  try {
    inboxSync = await syncZohoInboxIfConfiguredForCron();
  } catch {
    // Sync nesmie zablokovať ďalší chod cronu
  }

  const state = await loadOutreachState();
  if (!state.settings.autopilotEnabled || state.settings.sendingPaused) {
    return NextResponse.json({
      ok: true,
      skipped: true,
      inboxSync,
      reason: state.settings.sendingPaused
        ? "Odosielanie je pozastavené používateľom."
        : "Autopilot nie je zapnutý.",
    });
  }

  const res = await runCampaignSendBatch({
    maxBatchSize: Math.max(1, state.settings.dailyLimit || 15),
    forceIgnoreSchedule: false,
  });

  return NextResponse.json({
    ok: res.ok,
    inboxSync,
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
