import { NextRequest, NextResponse } from "next/server";
import { requireStudioAuth } from "@/lib/studioAuth";
import {
  deleteInboxMessage,
  getInboxStateForClient,
  regenerateMessageAiDraft,
  sendManualInboxReply,
  simulateInboundEmail,
  syncZohoInboxNow,
  updateInboxSettings,
  updateMessageStatus,
  type FestivoInboxStatus,
} from "@/lib/festivoSmartInbox";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const state = await getInboxStateForClient();
    return NextResponse.json({ ok: true, state });
  } catch (e: unknown) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Chyba načítania Inboxu." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await req.json();
    const action = String(body?.action || "");

    if (action === "SYNC_ZOHO") {
      const res = await syncZohoInboxNow();
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }

    if (action === "SEND_REPLY") {
      const res = await sendManualInboxReply({
        id: String(body?.id || ""),
        replyText: String(body?.replyText || ""),
        replySubject: body?.replySubject ? String(body.replySubject) : undefined,
      });
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }

    if (action === "REGENERATE_DRAFT") {
      const res = await regenerateMessageAiDraft(String(body?.id || ""));
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }

    if (action === "MARK_STATUS") {
      const allowedStatuses: FestivoInboxStatus[] = [
        "ESCALATED",
        "AUTO_REPLIED",
        "RESOLVED",
        "UNSUBSCRIBED",
        "IGNORED",
      ];
      const nextStatus = allowedStatuses.includes(body?.status)
        ? (body.status as FestivoInboxStatus)
        : "RESOLVED";
      const res = await updateMessageStatus(String(body?.id || ""), nextStatus);
      return NextResponse.json(res);
    }

    if (action === "DELETE_MESSAGE") {
      const res = await deleteInboxMessage(String(body?.id || ""));
      return NextResponse.json(res);
    }

    if (action === "SAVE_SETTINGS") {
      const res = await updateInboxSettings(body?.settings || {});
      return NextResponse.json(res);
    }

    if (action === "SIMULATE_INBOUND") {
      const res = await simulateInboundEmail({
        from: String(body?.from || ""),
        subject: String(body?.subject || ""),
        bodyText: String(body?.bodyText || ""),
      });
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }

    return NextResponse.json({ ok: false, error: "Neznáma akcia Inboxu." }, { status: 400 });
  } catch (e: unknown) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Chyba spracovania akcie." },
      { status: 500 }
    );
  }
}
