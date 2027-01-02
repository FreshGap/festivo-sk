import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedMunicipalityId } from "@/lib/anonymizerAuth";
import {
  consumeDocumentCredit,
  findAccountById,
  getUsageForAccount,
} from "@/lib/anonymizerStore";

/**
 * PRÍSNE ZERO-PII: Server neprijíma ani neukladá obsah dokumentu ani jeho názov!
 * Prijíma výhradne anonymné technické počty pre účel odpočítania 1 kreditu obce.
 */
export async function POST(req: NextRequest) {
  try {
    const accountId = getAuthenticatedMunicipalityId(req);
    if (!accountId) {
      return NextResponse.json(
        { ok: false, error: "Prihláste sa prosím do účtu vašej obce." },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const documentSessionId = String(body?.documentSessionId || "").trim();
    const fileType = body?.fileType === "docx" ? "docx" : "pdf";
    const exportFormat = body?.exportFormat === "docx" ? "docx" : "pdf";
    const pageCount = Number(body?.pageCount || 1);
    const autoRedactionsCount = Number(body?.autoRedactionsCount || 0);
    const manualRedactionsCount = Number(body?.manualRedactionsCount || 0);

    if (!documentSessionId || documentSessionId.length > 120) {
      return NextResponse.json(
        { ok: false, error: "Chýbajúci alebo neplatný identifikátor relácie." },
        { status: 400 }
      );
    }

    const result = await consumeDocumentCredit({
      accountId,
      documentSessionId,
      fileType,
      exportFormat,
      pageCount,
      autoRedactionsCount,
      manualRedactionsCount,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error, quota: result.quota },
        { status: result.status }
      );
    }

    const { account } = await findAccountById(accountId);
    const recentUsage = account
      ? (await getUsageForAccount(accountId, account.subscription_cycle)).slice(0, 30)
      : [];

    return NextResponse.json({
      ok: true,
      alreadyCharged: Boolean(result.alreadyCharged),
      usageRecord: result.usageRecord,
      quota: result.quota,
      recentUsage,
    });
  } catch (err) {
    console.error("[AnonymizerConsume POST] error:", err);
    return NextResponse.json(
      { ok: false, error: "Nastala chyba pri evidovaní čerpania kreditu." },
      { status: 500 }
    );
  }
}
