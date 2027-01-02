import { NextRequest, NextResponse } from "next/server";
import { saveFestivoJsonItem } from "@/lib/festivoStorage";
import { sendOutboundFestivoEmail } from "@/lib/festivoOutreach";
import { LEGISLATION_LAST_REVIEWED } from "@/lib/municipalChecklist";
import { validatePublicTargetUrl } from "@/lib/security";
import { crawlMunicipalWebsite } from "@/lib/municipalCrawler";
import { evaluateMunicipalCompliance } from "@/lib/municipalComplianceEvaluator";
import { requireStudioAuth } from "@/lib/studioAuth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;
  try {
    const body = await req.json();
    const {
      municipalityName = "Obec",
      websiteUrl = "",
      mayorName = "pán starosta / pani starostka",
      mayorEmail = "",
      sendEmailNow = false,
    } = body;

    const urlCheck = validatePublicTargetUrl(websiteUrl);
    if (!urlCheck.valid) {
      return NextResponse.json(
        { error: urlCheck.error || "Zadajte platnú verejnú URL adresu webu obce." },
        { status: 400 }
      );
    }

    // 1. Šetrné hĺbkové prehľadanie predpisov webu obce (režim compliance: VZN, smernice, PHSR, KPSS, Štatút, GDPR, prístupnosť)
    const crawl = await crawlMunicipalWebsite(urlCheck.normalizedUrl, {
      maxPages: 140,
      maxDocs: 2000,
      focusMode: "compliance",
      timeBudgetMs: 30000,
      concurrency: 3,
    });

    if (!crawl.reachable || crawl.pages.length === 0) {
      return NextResponse.json(
        {
          error: `Webové sídlo ${urlCheck.normalizedUrl} sa nepodarilo načítať (skontrolujte doménu).`,
        },
        { status: 422 }
      );
    }

    // 2. Presné deterministické vyhodnotenie predpisov + výber najnovšej verzie + kontrola aktuálnosti PDF
    const checklistResults = await evaluateMunicipalCompliance(crawl);

    // 3. Štatistiky a skóre (aktuálne = 1.0, zastarané = 0.5, nenájdené = 0.0)
    const mandatoryWebItems = checklistResults.filter((c) => c.mustPublishOnWeb);
    const mandatoryCurrentCount = mandatoryWebItems.filter(
      (c) => c.status === "found_on_web" || c.status === "verified_from_attachment"
    ).length;
    const mandatoryOutdatedCount = mandatoryWebItems.filter(
      (c) => c.status === "outdated_on_web"
    ).length;
    const mandatoryMissingCount = mandatoryWebItems.filter(
      (c) => c.status === "not_found_on_web"
    ).length;

    const outdatedAllItems = checklistResults.filter((c) => c.status === "outdated_on_web");
    const currentCount = checklistResults.filter(
      (c) => c.status === "found_on_web" || c.status === "verified_from_attachment"
    ).length;
    const score =
      mandatoryWebItems.length > 0
        ? Math.min(
            100,
            Math.round(
              ((mandatoryCurrentCount + 0.5 * mandatoryOutdatedCount) / mandatoryWebItems.length) *
                100
            )
          )
        : 0;

    const missingMandatoryWeb = checklistResults.filter(
      (c) => c.mustPublishOnWeb && c.status === "not_found_on_web"
    );

    const generatedSubject = `Prehľad povinných VZN, aktuálnosti predpisov a webu – ${municipalityName}`;

    const generatedBody = `Vážený ${mayorName},

dovoľte mi krátko sa Vám ozvať ako kolega z praxe verejnej správy. Niekoľko rokov som pracoval priamo na obecnom úrade – prešiel som si správou majetku a zelene, agendou obecných nájomných bytov, správou zmlúv a aktuálne sa venujem účtovníctvu vo verejnej správe.

Dnes túto prax zo samosprávy spájam s AI agentmi v projekte FESTIVO.SK (https://festivo.sk), kde pomáhame starostom a úradom zbaviť sa byrokracie a zautomatizovať procesy.

Náš automat prešiel ${crawl.pages.length} podstránok a ${crawl.documents.length} dokumentov na webovom sídle ${municipalityName} (${crawl.rootUrl}):
• Povinne zverejňované oblasti na webe: ${mandatoryCurrentCount} aktuálnych, ${mandatoryOutdatedCount} zastaraných na aktualizáciu a ${mandatoryMissingCount} nenájdených (z ${mandatoryWebItems.length} povinných položiek).
${
  outdatedAllItems.length > 0
    ? `• Predpisy na webe, ktoré sú zastarané a vyžadujú aktualizáciu:\n${outdatedAllItems
        .map(
          (o) =>
            `  – ${o.title}${o.detectedPeriod ? ` (${o.detectedPeriod})` : o.detectedYear ? ` (rok ${o.detectedYear})` : ""}: ${o.actualityWarning}`
        )
        .join("\n")}`
    : "• Pri overených predpisoch neboli na základe názvu a textu zistené zjavné zastarané ročníky."
}
${
  missingMandatoryWeb.length > 0
    ? `• Povinné oblasti, ktoré na webe neboli nájdené: ${missingMandatoryWeb
        .map((m) => m.title)
        .join("; ")}.`
    : "• Povinne zverejňované sekcie sú na webe prítomné."
}

Ako Vám vieme pomôcť:
1. Aktualizácia Smernice o verejnom obstarávaní na nový limit 50 000 € bez DPH (§ 1 ods. 14 ZVO od 1. 8. 2024) vrátane vzoru základnej finančnej kontroly (§ 7 zákona č. 357/2015 Z. z.) – konečná cena 249 €.
2. VZN, smernice, poriadky a strategické plány na mieru (od 99 € / 129 € / 179 € / 249 €, Povodňový plán 399 €, KPSS 499 €, PHSR / PRO 799 €).
3. Kompletná AI Diagnostika povinných VZN, smerníc a strategických plánov obce (50 €) a hĺbková GDPR AI Diagnostika dokumentov na webe (50 € – ak sa nenájde žiadny incident, neplatíte nič).
4. GDPR Anonymizátor zmlúv a zápisníc na 1 klik (https://festivo.sk/anonymizator) – bezpečné a nenávratné začiernenie osobných údajov a podpisov v PDF a DOCX pred zverejnením priamo v prehliadači (režim Zero-PII bez ukladania dokumentov na server) za 60 € / technický rok (100 dokumentov, každých ďalších 20 dok. za 12 €).
5. Audit webovej prístupnosti a PDF + Vyhlásenie o prístupnosti webu obce na kľúč (podľa vyhlášky MIRRI SR č. 78/2020 Z. z. a WCAG 2.1 AA vrátane zadania pre správcu webu a metodiky pre úrad) – konečná cena 79 €.

S úctou a prianím pekného dňa,

Tím FESTIVO.SK
Partner pre modernú samosprávu, predpisy a procesy
E-mail: info@festivo.sk
Web: https://festivo.sk`;

    let emailSent = false;
    if (sendEmailNow && mayorEmail) {
      try {
        const sendRes = await sendOutboundFestivoEmail({
          to: mayorEmail,
          subject: generatedSubject,
          text: generatedBody,
          replyToOverride: "info@festivo.sk",
        });
        emailSent = sendRes.ok;
      } catch (e) {
        console.warn("Zoho SMTP outreach warning:", e);
      }
    }

    const crawledPageUrls = [...crawl.pages].map((p) => p.url).sort((a, b) => a.localeCompare(b));

    const { savedToSupabase } = await saveFestivoJsonItem("festivo_scans.json", {
      id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      municipalityName,
      websiteUrl: crawl.rootUrl,
      pagesScannedCount: crawl.pages.length,
      docsDiscoveredCount: crawl.documents.length,
      crawledSubpages: crawledPageUrls.slice(0, 30),
      mayorName,
      mayorEmail,
      score,
      outdatedCount: outdatedAllItems.length,
      currentCount,
      missingMandatoryCount: mandatoryMissingCount,
      checklistResults,
      generatedSubject,
      emailSent,
    });

    return NextResponse.json({
      success: true,
      municipalityName,
      websiteUrl: crawl.rootUrl,
      pagesScannedCount: crawl.pages.length,
      docsDiscoveredCount: crawl.documents.length,
      crawledSubpages: crawledPageUrls,
      fetchReachable: true,
      score,
      outdatedCount: outdatedAllItems.length,
      currentCount,
      missingMandatoryCount: mandatoryMissingCount,
      throttledByTargetServer: Boolean(crawl.throttledByTargetServer),
      legislationReviewed: LEGISLATION_LAST_REVIEWED,
      checklistResults,
      generatedSubject,
      generatedBody,
      savedToDb: savedToSupabase,
      emailSent,
    });
  } catch (err: unknown) {
    console.error("Scanner API error:", err);
    return NextResponse.json(
      { error: "Chyba pri hĺbkovom skenovaní webu obce." },
      { status: 500 }
    );
  }
}
