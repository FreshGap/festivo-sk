import { NextRequest, NextResponse } from "next/server";
import { saveFestivoJsonItem } from "@/lib/festivoStorage";
import { sendOutboundFestivoEmail } from "@/lib/festivoOutreach";
import {
  MUNICIPAL_CHECKLIST,
  LEGISLATION_LAST_REVIEWED,
  ChecklistItemStatus,
} from "@/lib/municipalChecklist";
import { validatePublicTargetUrl } from "@/lib/security";
import { crawlMunicipalWebsite, smartHttpGet } from "@/lib/municipalCrawler";
import { extractFullPdfText } from "@/lib/pdfExtractor";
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

    // 1. Šetrné hĺbkové prehľadanie celého webu obce (až 150 podstránok, sitemapa, registre, až 2000 dokumentov)
    const crawl = await crawlMunicipalWebsite(urlCheck.normalizedUrl, {
      maxPages: 150,
      maxDocs: 2000,
      timeBudgetMs: 34000,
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

    // 2. Ak má obec na webe VZN alebo Smernice s nejasným názvom (napr. len "VZN 101/2025"),
    // stiahneme samotné PDF a prečítame jeho nadpis zvnútra!
    const opaqueVznOrDirectives = crawl.documents
      .filter(
        (d) =>
          /(vzn|smernic|poriadok|zasad)/i.test(`${d.label} ${d.foundOnPage}`) &&
          d.label.length < 28
      )
      .slice(0, 8);

    const enrichedDocs = new Map<string, string>();
    for (let i = 0; i < opaqueVznOrDirectives.length; i += 3) {
      const slice = opaqueVznOrDirectives.slice(i, i + 3);
      await Promise.all(
        slice.map(async (doc) => {
          const res = await smartHttpGet(doc.docUrl, 6000, 5 * 1024 * 1024);
          if (!res) return;
          if (
            res.contentType.toLowerCase().includes("pdf") ||
            res.buffer.slice(0, 5).toString("latin1") === "%PDF-"
          ) {
            const parsed = extractFullPdfText(res.buffer);
            if (parsed.text.length > 15) {
              enrichedDocs.set(doc.docUrl, parsed.text.slice(0, 1500));
            }
          }
        })
      );
    }

    // 3. Presné priradenie nálezov ku každej položke legislatívneho checklistu (vrátane dôkazného URL linku!)
    const checklistResults = MUNICIPAL_CHECKLIST.map((item) => {
      let evidenceUrl = "";
      let evidenceLabel = "";

      // A1) Najprv hľadáme priamo v presnom názve dokumentu a v texte PDF (bez okolitého riadku tabuľky)
      for (const doc of crawl.documents) {
        const insidePdfText = enrichedDocs.get(doc.docUrl) || "";
        const exactDocHaystack = `${doc.label} ${insidePdfText}`.toLowerCase();
        const hit = item.keywords.find((kw) => exactDocHaystack.includes(kw.toLowerCase()));
        if (hit) {
          evidenceUrl = doc.docUrl;
          evidenceLabel =
            insidePdfText && doc.label.length < 25
              ? `${doc.label} (${insidePdfText.slice(0, 90)}...)`
              : doc.label.slice(0, 110);
          break;
        }
      }

      // A2) Ak má príloha len všeobecný názov (napr. "Stiahnuť PDF"), skontrolujeme aj okolitý kontext riadku
      if (!evidenceUrl) {
        for (const doc of crawl.documents) {
          if (doc.label.length >= 32) continue;
          const contextHaystack = `${doc.label} ${doc.contextText}`.toLowerCase();
          const hit = item.keywords.find((kw) => contextHaystack.includes(kw.toLowerCase()));
          if (hit) {
            evidenceUrl = doc.docUrl;
            evidenceLabel = `${doc.label} (${doc.contextText.slice(0, 85)}...)`;
            break;
          }
        }
      }

      // B) Ak sa nenašlo v PDF prílohe, hľadáme v plnom texte a HTML všetkých prehľadaných podstránok
      if (!evidenceUrl) {
        for (const pg of crawl.pages) {
          const pageHaystack = `${pg.title} ${pg.url} ${pg.text} ${pg.html.slice(0, 15000)}`.toLowerCase();
          const hit = item.keywords.find((kw) => pageHaystack.includes(kw.toLowerCase()));
          if (hit) {
            evidenceUrl = pg.url;
            evidenceLabel = `${pg.title} (nájdené: „${hit}“)`;
            break;
          }
        }
      }

      // Špeciálna kontrola zastaranej terminológie VO (zákazky s nízkou hodnotou pred novelou 1. 8. 2024)
      let outdatedNote = "";
      if (item.id === "smernica-vo-50k") {
        const hasOldVoTerm = crawl.pages.some((p) =>
          p.text.toLowerCase().includes("zákazkách s nízkou hodnotou") ||
          p.text.toLowerCase().includes("zákazky s nízkou hodnotou")
        );
        if (hasOldVoTerm && !evidenceUrl) {
          outdatedNote =
            "Pozor: Na webe sa používa starý pojem „zákazky s nízkou hodnotou“ (zrušený novelou ZVO od 1. 8. 2024 – po novom zákazky malého rozsahu do 50 000 €).";
        }
      }

      const status: ChecklistItemStatus = evidenceUrl ? "found_on_web" : "not_found_on_web";

      return {
        id: item.id,
        category: item.category,
        title: item.title,
        lawReference: item.lawReference,
        mustPublishOnWeb: item.mustPublishOnWeb,
        publicationNote: outdatedNote || item.publicationNote,
        status,
        evidenceUrl,
        evidenceLabel,
        generatorDocType: item.generatorDocType,
      };
    });

    // Skóre sa primárne počíta z povinne zverejňovaných položiek na webe + nájdených interných smerníc
    const mandatoryWebItems = checklistResults.filter((c) => c.mustPublishOnWeb);
    const mandatoryFound = mandatoryWebItems.filter((c) => c.status === "found_on_web").length;
    const totalFound = checklistResults.filter((c) => c.status === "found_on_web").length;
    const score =
      mandatoryWebItems.length > 0
        ? Math.min(100, Math.round((mandatoryFound / mandatoryWebItems.length) * 100))
        : 0;

    const missingMandatoryWeb = checklistResults.filter(
      (c) => c.mustPublishOnWeb && c.status === "not_found_on_web"
    );

    const generatedSubject = `Prehľad povinných VZN, smernice o VO (limit 50 000 €) a webu – ${municipalityName}`;

    const generatedBody = `Vážený ${mayorName},

dovoľte mi krátko sa Vám ozvať ako kolega z praxe verejnej správy. Niekoľko rokov som pracoval priamo na obecnom úrade – prešiel som si správou majetku a zelene, agendou obecných nájomných bytov, správou zmlúv a aktuálne sa venujem účtovníctvu vo verejnej správe.

Dnes túto prax zo samosprávy spájam s AI agentmi v projekte FESTIVO.SK (https://festivo.sk), kde pomáhame starostom a úradom zbaviť sa byrokracie a zautomatizovať procesy.

Náš automat prešiel ${crawl.pages.length} podstránok a ${crawl.documents.length} dokumentov na webovom sídle ${municipalityName} (${crawl.rootUrl}):
• Povinne zverejňované oblasti na webe: overených ${mandatoryFound} z ${mandatoryWebItems.length} položiek (celkovo nájdených ${totalFound} z ${checklistResults.length} sledovaných predpisov).
${
  missingMandatoryWeb.length > 0
    ? `• Oblasti, ktoré na webe neboli nájdené: ${missingMandatoryWeb
        .map((m) => m.title)
        .join("; ")}.`
    : "• Povinne zverejňované sekcie sú na webe prítomné – odporúčame preveriť ich obsahový súlad s novelami zákonov a aktualizovať interné smernice."
}

Ako Vám vieme pomôcť:
1. Aktualizácia Smernice o verejnom obstarávaní na nový limit 50 000 € bez DPH (§ 1 ods. 14 ZVO od 1. 8. 2024) vrátane vzoru základnej finančnej kontroly (§ 7 zákona č. 357/2015 Z. z.) – konečná cena 249 €.
2. VZN, smernice, poriadky a strategické plány na mieru (od 99 € / 129 € / 179 € / 249 €, Povodňový plán 399 €, KPSS 499 €, PHSR / PRO 799 €).
3. Kompletná AI Diagnostika povinných VZN, smerníc a strategických plánov obce (50 €) a hĺbková GDPR AI Diagnostika dokumentov na webe (30 € – ak sa nenájde žiadny incident, neplatíte nič).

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

    const crawledPageUrls = crawl.pages.map((p) => p.url);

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
