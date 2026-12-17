import { NextRequest, NextResponse } from "next/server";
import { ingestExternalWebhookEmail } from "@/lib/festivoSmartInbox";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  const authHeader = req.headers.get("authorization") || "";
  const querySecret = req.nextUrl.searchParams.get("secret") || "";

  if (
    cronSecret &&
    authHeader !== `Bearer ${cronSecret}` &&
    querySecret !== cronSecret
  ) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const from = String(body?.from || body?.data?.from || "").trim();
    const subject = String(body?.subject || body?.data?.subject || "").trim();
    const text = body?.text || body?.data?.text;
    const html = body?.html || body?.data?.html;
    const to = body?.to || body?.data?.to;
    const messageId = body?.messageId || body?.data?.email_id;

    if (!from) {
      return NextResponse.json(
        { ok: false, error: "Chýba odosielateľ (from)." },
        { status: 400 }
      );
    }

    const res = await ingestExternalWebhookEmail({
      from,
      to: Array.isArray(to) ? to[0] : to,
      subject,
      text,
      html,
      messageId,
    });

    return NextResponse.json(res);
  } catch (e: unknown) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Chyba webhooku." },
      { status: 500 }
    );
  }
}
