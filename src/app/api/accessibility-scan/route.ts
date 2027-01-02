import { NextRequest, NextResponse } from "next/server";
import { requireStudioAuth } from "@/lib/studioAuth";
import { validatePublicTargetUrl } from "@/lib/security";
import { crawlMunicipalWebsite } from "@/lib/municipalCrawler";
import { runAccessibilityAudit } from "@/lib/accessibilityScanner";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const body = await req.json().catch(() => ({}));
    const municipalityName = String(body?.municipalityName || "Obec").trim().slice(0, 200);
    const websiteUrl = String(body?.websiteUrl || "").trim();

    const urlCheck = validatePublicTargetUrl(websiteUrl);
    if (!urlCheck.valid) {
      return NextResponse.json(
        { ok: false, error: urlCheck.error || "Zadajte platnú URL adresu webu obce." },
        { status: 400 }
      );
    }

    const crawl = await crawlMunicipalWebsite(urlCheck.normalizedUrl, {
      maxPages: 35,
      maxDocs: 300,
      focusMode: "compliance",
      timeBudgetMs: 22000,
      concurrency: 3,
    });

    if (!crawl.reachable || crawl.pages.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          error: `Webové sídlo ${urlCheck.normalizedUrl} sa nepodarilo načítať (skontrolujte doménu).`,
        },
        { status: 422 }
      );
    }

    const audit = await runAccessibilityAudit(crawl, municipalityName, 18000);
    return NextResponse.json({ ok: true, audit });
  } catch (err) {
    console.error("[AccessibilityScan POST] error:", err);
    return NextResponse.json(
      { ok: false, error: "Nastala chyba pri audite webovej prístupnosti." },
      { status: 500 }
    );
  }
}
