import { NextRequest, NextResponse } from "next/server";
import {
  GdprIncident,
  GdprScanSummary,
  detectGdprIncidentsInText,
  formatDocDateLabel,
  isBeforeGdprEffectiveDate,
} from "@/lib/gdprScanner";
import { saveFestivoJsonItem } from "@/lib/festivoStorage";
import { validatePublicTargetUrl } from "@/lib/security";
import {
  crawlMunicipalWebsite,
  inferDocumentDate,
  smartHttpGet,
} from "@/lib/municipalCrawler";
import { extractFullPdfText } from "@/lib/pdfExtractor";
import { requireStudioAuth } from "@/lib/studioAuth";

export async function POST(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;
  try {
    const body = await req.json();
    const { municipalityName = "Obec", websiteUrl = "" } = body;

    const urlCheck = validatePublicTargetUrl(websiteUrl);
    if (!urlCheck.valid) {
      return NextResponse.json(
        { error: urlCheck.error || "Zadajte platnú verejnú URL adresu webu obce." },
        { status: 400 }
      );
    }

    // 1. Hĺbkové prehľadanie webu obce (vrátane podstránok zmlúv, zápisníc, úradnej tabule a sitemapy)
    const crawl = await crawlMunicipalWebsite(urlCheck.normalizedUrl, {
      maxPages: 55,
      maxDocs: 500,
    });

    if (!crawl.reachable || crawl.pages.length === 0) {
      return NextResponse.json(
        { error: `Webové sídlo ${urlCheck.normalizedUrl} sa nepodarilo načítať.` },
        { status: 422 }
      );
    }

    const incidents: GdprIncident[] = [];
    let skippedPreGdprCount = 0;

    // 2. Kontrola HTML podstránok (s filtrovaním stránok zjavne starších ako 25. 5. 2018, napr. zml2014-...)
    for (const pg of crawl.pages) {
      const { date: pgDate, year: pgYear } = inferDocumentDate(pg.title, pg.url, "");
      if (isBeforeGdprEffectiveDate(pgDate, pgYear)) {
        skippedPreGdprCount++;
        continue;
      }

      incidents.push(
        ...detectGdprIncidentsInText({
          text: pg.text,
          pageUrl: pg.url,
          documentUrl: pg.url,
          documentName: pg.title,
          documentDateLabel: formatDocDateLabel(pgDate, pgYear),
          sourceType: "HTML stránka",
        })
      );
    }

    // 3. Kontrola povinného zverejnenia Zodpovednej osoby (DPO) a GDPR sekcie (Čl. 37 ods. 1 písm. a) GDPR – od 25. 5. 2018)
    let hasDpoContact = false;
    let dpoEvidenceUrl = "";
    let hasGdprPage = false;

    for (const pg of crawl.pages) {
      const lower = `${pg.title} ${pg.url} ${pg.text}`.toLowerCase();
      if (
        lower.includes("ochrana osobných údajov") ||
        lower.includes("osobnyudaj.sk") ||
        lower.includes("gdpr")
      ) {
        hasGdprPage = true;
      }
      if (
        lower.includes("zodpovedná osoba") ||
        lower.includes("zodpovednej osoby") ||
        lower.includes("osobnyudaj.sk/informovanie") ||
        lower.includes("dpo@")
      ) {
        hasDpoContact = true;
        if (!dpoEvidenceUrl) dpoEvidenceUrl = pg.url;
      }
    }

    if (!hasDpoContact) {
      incidents.push({
        id: crypto.randomUUID(),
        severity: "high",
        incidentType: "Chýbajúci alebo nedohľadateľný kontakt na Zodpovednú osobu (DPO)",
        documentDateLabel: "Trvajúca povinnosť od 25. 05. 2018",
        pageUrl: crawl.rootUrl,
        documentUrl: crawl.rootUrl,
        documentName: "Webové sídlo obce (Sekcia Ochrana osobných údajov)",
        sourceType: "HTML stránka",
        maskedSnippet:
          "Na prehľadaných podstránkach nebol detegovaný povinný kontakt na Zodpovednú osobu (DPO) pre dohľad nad ochranou osobných údajov.",
        lawReference:
          "Čl. 37 ods. 1 písm. a) a ods. 7 Nariadenia GDPR (účinné od 25. 5. 2018) & § 44 zákona č. 18/2018 Z. z.",
        remediation:
          "Každá obec (ako orgán verejnej moci) musí mať určenú Zodpovednú osobu (DPO) a zverejniť jej kontaktné údaje na svojom webovom sídle.",
      });
    }

    if (!hasGdprPage) {
      incidents.push({
        id: crypto.randomUUID(),
        severity: "medium",
        incidentType: "Chýbajúce informačné povinnosti prevádzkovateľa (Čl. 13 a 14 GDPR)",
        documentDateLabel: "Trvajúca povinnosť od 25. 05. 2018",
        pageUrl: crawl.rootUrl,
        documentUrl: crawl.rootUrl,
        documentName: "Hlavná navigácia / Pätička webu",
        sourceType: "HTML stránka",
        maskedSnippet:
          "Na webe obce nebola nájdená sekcia „Ochrana osobných údajov / GDPR“ s informačnou povinnosťou pre občanov.",
        lawReference: "Čl. 12, 13 a 14 Nariadenia GDPR (účinné od 25. 5. 2018)",
        remediation:
          "Doplniť na web dokument „Zásady ochrany osobných údajov a informačná povinnosť obce podľa čl. 13 a 14 GDPR“.",
      });
    }

    // 4. Výber a filtrovanie PDF dokumentov podľa dátumu účinnosti GDPR (od 25. 5. 2018)
    const eligibleDocs = crawl.documents.filter((doc) => {
      if (isBeforeGdprEffectiveDate(doc.inferredDate, doc.inferredYear)) {
        skippedPreGdprCount++;
        return false;
      }
      return true;
    });

    // Zoradenie dokumentov podľa rizikovosti pre GDPR (zmluvy, zápisnice OZ, uznesenia, úradná tabuľa majú prednosť pred VZN)
    eligibleDocs.sort((a, b) => {
      const scoreDoc = (d: typeof a) => {
        const s = `${d.label} ${d.foundOnPage} ${d.contextText}`.toLowerCase();
        let sc = 0;
        if (/(zmluv|najom|nájom|kupn|kúpn|darovac)/i.test(s)) sc += 30;
        if (/(zapisnic|zápisnic|uznesen)/i.test(s)) sc += 28;
        if (/(uradn|úradn|fakt|objedn|ziados|žiados)/i.test(s)) sc += 20;
        if (/(vzn|smernic|poriadok)/i.test(s)) sc -= 10; // VZN sú všeobecné predpisy, málokedy obsahujú RČ občanov
        if (d.inferredYear && d.inferredYear >= 2022) sc += 5;
        return sc;
      };
      return scoreDoc(b) - scoreDoc(a);
    });

    const docsToDownload = eligibleDocs.slice(0, 36);
    let pdfsScanned = 0;

    // Sťahovanie a hĺbková analýza PDF v paralelných dávkach po 7
    const PDF_BATCH = 7;
    for (let i = 0; i < docsToDownload.length; i += PDF_BATCH) {
      const slice = docsToDownload.slice(i, i + PDF_BATCH);
      const batchIncidents = await Promise.all(
        slice.map(async (docTarget) => {
          const res = await smartHttpGet(docTarget.docUrl, 7000, 6 * 1024 * 1024);
          if (!res) return [];

          const isPdf =
            res.contentType.toLowerCase().includes("pdf") ||
            res.buffer.slice(0, 5).toString("latin1") === "%PDF-";
          if (!isPdf) return [];

          pdfsScanned++;

          // Zistenie skutočného názvu súboru z Content-Disposition (napr. pri Galileo download.php)
          let finalDocName = docTarget.label;
          const cdMatch = res.contentDisposition.match(/filename\*?=(?:UTF-8'')?["']?([^"';\r\n]+)["']?/i);
          if (cdMatch && cdMatch[1]) {
            const cleanFileName = decodeURIComponent(cdMatch[1].trim());
            if (!finalDocName.toLowerCase().includes(cleanFileName.toLowerCase())) {
              finalDocName = `${docTarget.label} (${cleanFileName})`;
            }
          }

          const { text: pdfText, isScannedImageOnly, hasFilledRectanglesOverText } =
            extractFullPdfText(res.buffer);

          // Ak dátum nebol známy z odkazu, skúsime ho vyčítať z hlavičky samotného PDF
          let docDate = docTarget.inferredDate;
          let docYear = docTarget.inferredYear;
          if (!docDate && docYear === null && pdfText.length > 20) {
            const insideDate = inferDocumentDate("", "", pdfText.slice(0, 600));
            docDate = insideDate.date;
            docYear = insideDate.year;
            if (isBeforeGdprEffectiveDate(docDate, docYear)) {
              skippedPreGdprCount++;
              return [];
            }
          }

          const dateLabel = formatDocDateLabel(docDate, docYear);

          const found = detectGdprIncidentsInText({
            text: pdfText,
            pageUrl: docTarget.foundOnPage,
            documentUrl: docTarget.docUrl,
            documentName: finalDocName,
            documentDateLabel: dateLabel,
            sourceType: "PDF dokument",
            hasFilledRectanglesOverText,
          });

          // Kontrola naskenovaných obrázkových PDF v zmluvách/zápisniciach/uzneseniach po 25. 5. 2018
          if (
            isScannedImageOnly &&
            /(zmluv|uznesen|zapisnic|zápisnic|fakt|objedn)/i.test(
              `${finalDocName} ${docTarget.foundOnPage}`
            )
          ) {
            found.push({
              id: crypto.randomUUID(),
              severity: "medium",
              incidentType:
                "Naskenovaný obrázkový PDF dokument bez textovej vrstvy (riziko nezačiernených podpisov a údajov)",
              documentDateLabel: dateLabel,
              pageUrl: docTarget.foundOnPage,
              documentUrl: docTarget.docUrl,
              documentName: finalDocName,
              sourceType: "Skenované PDF (obrázkový sken)",
              maskedSnippet: `Dokument PDF (${Math.round(
                res.buffer.length / 1024
              )} KB) je zverejnený ako obrázkový sken z kopírky. V skenovaných zmluvách a prezenčných listinách často zostávajú neanonymizované vlastnoručné podpisy občanov, adresy a rodné čísla.`,
              lawReference:
                "Čl. 5 ods. 1 písm. c) GDPR (od 25. 5. 2018) & Výnos o štandardoch pre ISVS (strojovo čitateľný formát a zákaz zverejňovania podpisov FO)",
              remediation:
                "Vizuálne skontrolovať tento skenovaný PDF súbor – ak obsahuje vlastnoručný podpis fyzickej osoby alebo osobné údaje nad rámec zákona, nahradiť ho riadne anonymizovaným PDF.",
            });
          }

          return found;
        })
      );

      for (const arr of batchIncidents) {
        incidents.push(...arr);
      }
    }

    const hasCritical = incidents.some((i) => i.severity === "critical");
    const hasHigh = incidents.some((i) => i.severity === "high");

    const riskLevel: GdprScanSummary["riskLevel"] = hasCritical
      ? "VYSOKÉ RIZIKO"
      : hasHigh || incidents.length >= 2
      ? "STREDNÉ RIZIKO"
      : "NÍZKE RIZIKO";

    const summary: GdprScanSummary = {
      municipalityName,
      websiteUrl: crawl.rootUrl,
      scannedAt: new Date().toISOString(),
      gdprEffectiveCutoff: "25. 05. 2018 (Nariadenie EÚ 2016/679 & zákon č. 18/2018 Z. z.)",
      pagesScanned: crawl.pages.length,
      totalDocsFound: crawl.documents.length,
      pdfsScanned,
      skippedPreGdprCount,
      crawledUrls: crawl.pages.map((p) => p.url),
      hasDpoContact,
      dpoEvidenceUrl,
      hasGdprPage,
      riskLevel,
      incidents,
    };

    await saveFestivoJsonItem("festivo_scans.json", {
      id: crypto.randomUUID(),
      type: "gdpr_scan",
      ...summary,
    });

    return NextResponse.json({
      success: true,
      summary,
    });
  } catch (err: unknown) {
    console.error("GDPR Scanner error:", err);
    return NextResponse.json(
      { error: "Nastala chyba pri hĺbkovej GDPR AI Diagnostike." },
      { status: 500 }
    );
  }
}
