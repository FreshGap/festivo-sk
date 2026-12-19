import { NextRequest, NextResponse } from "next/server";
import {
  GDPR_SCOPE_STATEMENT,
  GdprIncident,
  GdprScanSummary,
  RemainingGdprDocTarget,
  detectGdprIncidentsInText,
  formatDocDateLabel,
  isBeforeGdprEffectiveDate,
} from "@/lib/gdprScanner";
import { saveFestivoJsonItem } from "@/lib/festivoStorage";
import { validatePublicTargetUrl } from "@/lib/security";
import {
  crawlMunicipalWebsite,
  crawlSpecificPagesBatch,
  inferDocumentDate,
  smartHttpGet,
} from "@/lib/municipalCrawler";
import { extractFullPdfText } from "@/lib/pdfExtractor";
import {
  detectDocumentFormat,
  extractOfficeDocumentText,
} from "@/lib/officeDocExtractor";
import { requireStudioAuth } from "@/lib/studioAuth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PRE_GDPR_CRITICAL_DOC_RE =
  /(zmluv|najom|nájom|kupn|kúpn|darovac|uznesen|zapisnic|zápisnic|dlžn|dlzn|byty|hrobov|dohod)/i;

async function analyzeDocumentTargetsBatch(
  targets: RemainingGdprDocTarget[],
  maxBatchCount: number,
  timeBudgetMs: number
): Promise<{
  incidents: GdprIncident[];
  pdfsScanned: number;
  officeDocsScanned: number;
  preGdprCriticalDocsChecked: number;
  skippedPreGdprCount: number;
  remainingDocTargets: RemainingGdprDocTarget[];
}> {
  const deadline = Date.now() + timeBudgetMs;
  const incidents: GdprIncident[] = [];
  let pdfsScanned = 0;
  let officeDocsScanned = 0;
  let preGdprCriticalDocsChecked = 0;
  let skippedPreGdprCount = 0;

  const toProcess = targets.slice(0, maxBatchCount);
  const deferred = targets.slice(maxBatchCount);
  let processedIdx = 0;

  const BATCH_SIZE = 4;
  while (processedIdx < toProcess.length) {
    if (Date.now() >= deadline) break;
    const slice = toProcess.slice(processedIdx, processedIdx + BATCH_SIZE);
    processedIdx += slice.length;

    const batchResults = await Promise.all(
      slice.map(async (docTarget) => {
        const res = await smartHttpGet(docTarget.docUrl, 7000, 8 * 1024 * 1024);
        if (!res) {
          return {
            found: [] as GdprIncident[],
            kind: "skip" as const,
            preGdprCrit: false,
            preGdprSkipped: false,
          };
        }

        const format = detectDocumentFormat(
          res.buffer,
          res.contentType,
          res.finalUrl || docTarget.docUrl,
          res.contentDisposition
        );
        if (format === "unknown") {
          return {
            found: [] as GdprIncident[],
            kind: "skip" as const,
            preGdprCrit: false,
            preGdprSkipped: false,
          };
        }

        // Skutočný názov súboru z Content-Disposition (napr. Galileo download.php)
        let finalDocName = docTarget.label;
        const cdMatch = res.contentDisposition.match(
          /filename\*?=(?:UTF-8'')?["']?([^"';\r\n]+)["']?/i
        );
        if (cdMatch && cdMatch[1]) {
          try {
            const cleanFileName = decodeURIComponent(cdMatch[1].trim());
            if (!finalDocName.toLowerCase().includes(cleanFileName.toLowerCase())) {
              finalDocName = `${docTarget.label} (${cleanFileName})`;
            }
          } catch {
            // ignore bad percent encoding
          }
        }

        let extractedText = "";
        let isScannedImageOnly = false;
        let hasFilledRectanglesOverText = false;
        let hasEmbeddedImages = false;
        let sourceType: "PDF dokument" | "Word dokument (DOCX/DOC/RTF)" = "PDF dokument";

        if (format === "pdf") {
          const pdfOut = extractFullPdfText(res.buffer);
          extractedText = pdfOut.text;
          isScannedImageOnly = pdfOut.isScannedImageOnly;
          hasFilledRectanglesOverText = pdfOut.hasFilledRectanglesOverText;
          hasEmbeddedImages = pdfOut.hasEmbeddedImages;
          sourceType = "PDF dokument";
        } else {
          const officeOut = extractOfficeDocumentText(res.buffer, format);
          extractedText = officeOut.text;
          hasEmbeddedImages = officeOut.hasEmbeddedImages;
          sourceType = "Word dokument (DOCX/DOC/RTF)";
        }

        // Dátum z odkazu alebo z hlavičky samotného dokumentu
        let docDate = docTarget.inferredDateIso ? new Date(docTarget.inferredDateIso) : null;
        let docYear = docTarget.inferredYear;
        let pre2018CriticalOnly = docTarget.pre2018CriticalOnly;

        if (!docDate && docYear === null && extractedText.length > 20) {
          const insideDate = inferDocumentDate("", "", extractedText.slice(0, 700));
          docDate = insideDate.date;
          docYear = insideDate.year;
          if (isBeforeGdprEffectiveDate(docDate, docYear)) {
            if (PRE_GDPR_CRITICAL_DOC_RE.test(`${finalDocName} ${docTarget.foundOnPage}`)) {
              pre2018CriticalOnly = true;
            } else {
              return {
                found: [] as GdprIncident[],
                kind: "skip" as const,
                preGdprCrit: false,
                preGdprSkipped: true,
              };
            }
          }
        }

        const dateLabel = formatDocDateLabel(docDate, docYear, pre2018CriticalOnly);

        const found = detectGdprIncidentsInText({
          text: extractedText,
          pageUrl: docTarget.foundOnPage,
          documentUrl: docTarget.docUrl,
          documentName: finalDocName,
          documentDateLabel: dateLabel,
          sourceType,
          hasFilledRectanglesOverText,
          hasEmbeddedImages,
          pre2018CriticalOnly,
        });

        // Kontrola čisto obrázkových naskenovaných PDF (aj bez textovej vrstvy)
        if (
          format === "pdf" &&
          isScannedImageOnly &&
          !pre2018CriticalOnly &&
          /(zmluv|uznesen|zapisnic|zápisnic|fakt|objedn|žiados|ziados)/i.test(
            `${finalDocName} ${docTarget.foundOnPage}`
          )
        ) {
          found.push({
            id: crypto.randomUUID(),
            severity: "medium",
            incidentType:
              "Naskenovaný obrázkový PDF dokument bez textovej vrstvy (riziko nezačiernených podpisov a RČ)",
            documentDateLabel: dateLabel,
            pageUrl: docTarget.foundOnPage,
            documentUrl: docTarget.docUrl,
            documentName: finalDocName,
            sourceType: "Skenované PDF (obrázkový sken)",
            maskedSnippet: `Dokument PDF (${Math.round(
              res.buffer.length / 1024
            )} KB) je zverejnený ako obrázkový sken z kopírky. V skenovaných zmluvách a prezenčných listinách často zostávajú neanonymizované vlastnoručné podpisy občanov, adresy, čísla OP a rodné čísla.`,
            lawReference:
              "Čl. 5 ods. 1 písm. c) GDPR (od 25. 5. 2018) & Výnos o štandardoch pre ISVS (strojovo čitateľný formát a zákaz zverejňovania podpisov FO)",
            remediation:
              "Vizuálne skontrolovať tento skenovaný PDF súbor – ak obsahuje vlastnoručný podpis fyzickej osoby alebo osobné údaje nad rámec zákona, nahradiť ho riadne anonymizovaným PDF.",
          });
        }

        return {
          found,
          kind: format === "pdf" ? ("pdf" as const) : ("office" as const),
          preGdprCrit: pre2018CriticalOnly,
          preGdprSkipped: false,
        };
      })
    );

    for (const r of batchResults) {
      if (r.kind === "pdf") pdfsScanned++;
      else if (r.kind === "office") officeDocsScanned++;
      if (r.preGdprCrit) preGdprCriticalDocsChecked++;
      if (r.preGdprSkipped) skippedPreGdprCount++;
      if (r.found.length > 0) incidents.push(...r.found);
    }
  }

  const remainingDocTargets = [...toProcess.slice(processedIdx), ...deferred];
  return {
    incidents,
    pdfsScanned,
    officeDocsScanned,
    preGdprCriticalDocsChecked,
    skippedPreGdprCount,
    remainingDocTargets,
  };
}

export async function POST(req: NextRequest) {
  const unauthorized = requireStudioAuth(req);
  if (unauthorized) return unauthorized;
  try {
    const body = await req.json();

    // Režim doskenovania ďalšej dávky podstránok a dokumentov až do 100 % pokrytia
    if (body?.action === "CONTINUE_BATCH") {
      const batchStartMs = Date.now();
      const rawTargets: RemainingGdprDocTarget[] = Array.isArray(body.remainingDocTargets)
        ? body.remainingDocTargets
        : [];
      const incomingRemainingPageUrls: string[] = Array.isArray(body.remainingPageUrls)
        ? body.remainingPageUrls
        : [];
      const existingCrawledUrls: string[] = Array.isArray(body.crawledUrls)
        ? body.crawledUrls
        : [];
      const existingKnownDocUrls: string[] = Array.isArray(body.knownDocUrls)
        ? body.knownDocUrls
        : [];
      const targetRootUrl: string = typeof body.websiteUrl === "string" ? body.websiteUrl : "";
      const maxBatch = Math.max(10, Math.min(100, Number(body.maxBatch) || 80));

      const knownDocsSet = new Set<string>(existingKnownDocUrls);
      const batchIncidents: GdprIncident[] = [];
      let pagesScannedDelta = 0;
      let newCrawledUrls: string[] = [];
      let totalDocsFoundDelta = 0;
      const newKnownDocUrls: string[] = [];
      let nextRemainingPageUrls: string[] = incomingRemainingPageUrls;
      let extraSkippedPreGdpr = 0;
      let extraDpoFound = false;
      let extraDpoEvidenceUrl = "";
      let extraGdprPageFound = false;
      let throttledByTargetServer = false;

      let targets: RemainingGdprDocTarget[] = [...rawTargets];

      // Ak zostávajú prioritné podstránky a fronta dokumentov je menšia než 60, najprv doskenujeme ďalšiu dávku podstránok
      if (incomingRemainingPageUrls.length > 0 && rawTargets.length < 60 && targetRootUrl) {
        const pageBatch = await crawlSpecificPagesBatch({
          rootUrl: targetRootUrl,
          pageUrls: incomingRemainingPageUrls,
          alreadyVisitedUrls: existingCrawledUrls,
          maxPages: 75,
          timeBudgetMs: 18000,
          concurrency: 3,
        });

        throttledByTargetServer = Boolean(pageBatch.throttledByTargetServer);
        pageBatch.pages.sort((a, b) => a.url.localeCompare(b.url));
        pagesScannedDelta = pageBatch.pages.length;
        newCrawledUrls = pageBatch.pages.map((p) => p.url);

        for (const pg of pageBatch.pages) {
          const lower = `${pg.title} ${pg.url} ${pg.text}`.toLowerCase();
          if (
            lower.includes("ochrana osobných údajov") ||
            lower.includes("osobnyudaj.sk") ||
            lower.includes("gdpr")
          ) {
            extraGdprPageFound = true;
          }
          if (
            lower.includes("zodpovedná osoba") ||
            lower.includes("zodpovednej osoby") ||
            lower.includes("osobnyudaj.sk/informovanie") ||
            lower.includes("dpo@")
          ) {
            extraDpoFound = true;
            if (!extraDpoEvidenceUrl) extraDpoEvidenceUrl = pg.url;
          }

          const { date: pgDate, year: pgYear } = inferDocumentDate(pg.title, pg.url, "");
          if (isBeforeGdprEffectiveDate(pgDate, pgYear)) {
            extraSkippedPreGdpr++;
            continue;
          }

          batchIncidents.push(
            ...detectGdprIncidentsInText({
              text: pg.text,
              pageUrl: pg.url,
              documentUrl: pg.url,
              documentName: pg.title,
              documentDateLabel: formatDocDateLabel(pgDate, pgYear, false),
              sourceType: "HTML stránka",
            })
          );
        }

        const newEligibleTargets: RemainingGdprDocTarget[] = [];
        for (const doc of pageBatch.documents) {
          if (knownDocsSet.has(doc.docUrl)) continue;
          knownDocsSet.add(doc.docUrl);
          newKnownDocUrls.push(doc.docUrl);
          totalDocsFoundDelta++;

          const preGdpr = isBeforeGdprEffectiveDate(doc.inferredDate, doc.inferredYear);
          if (preGdpr) {
            if (PRE_GDPR_CRITICAL_DOC_RE.test(`${doc.label} ${doc.foundOnPage} ${doc.contextText}`)) {
              newEligibleTargets.push({
                docUrl: doc.docUrl,
                label: doc.label,
                contextText: doc.contextText,
                foundOnPage: doc.foundOnPage,
                inferredDateIso: doc.inferredDate ? doc.inferredDate.toISOString() : null,
                inferredYear: doc.inferredYear,
                pre2018CriticalOnly: true,
              });
            } else {
              extraSkippedPreGdpr++;
            }
          } else {
            newEligibleTargets.push({
              docUrl: doc.docUrl,
              label: doc.label,
              contextText: doc.contextText,
              foundOnPage: doc.foundOnPage,
              inferredDateIso: doc.inferredDate ? doc.inferredDate.toISOString() : null,
              inferredYear: doc.inferredYear,
              pre2018CriticalOnly: false,
            });
          }
        }

        const existingTargetUrls = new Set(targets.map((t) => t.docUrl));
        for (const nt of newEligibleTargets) {
          if (!existingTargetUrls.has(nt.docUrl)) {
            existingTargetUrls.add(nt.docUrl);
            targets.push(nt);
          }
        }

        targets.sort((a, b) => {
          if (a.pre2018CriticalOnly !== b.pre2018CriticalOnly) {
            return a.pre2018CriticalOnly ? 1 : -1;
          }
          const scoreTarget = (d: RemainingGdprDocTarget) => {
            const s = `${d.label} ${d.foundOnPage} ${d.contextText}`.toLowerCase();
            let sc = 0;
            if (/(zmluv|najom|nájom|kupn|kúpn|darovac)/i.test(s)) sc += 32;
            if (/(zapisnic|zápisnic|uznesen|dlžn|dlzn)/i.test(s)) sc += 28;
            if (/(uradn|úradn|fakt|objedn|ziados|žiados|petíci|petici)/i.test(s)) sc += 20;
            if (/(vzn|smernic|poriadok)/i.test(s)) sc -= 10;
            if (d.inferredYear && d.inferredYear >= 2022) sc += 5;
            return sc;
          };
          return scoreTarget(b) - scoreTarget(a) || a.docUrl.localeCompare(b.docUrl);
        });

        const crawledAllSet = new Set<string>([...existingCrawledUrls, ...newCrawledUrls]);
        nextRemainingPageUrls = pageBatch.remainingPageUrls
          .filter((u) => !crawledAllSet.has(u))
          .slice(0, 400);
      }

      const elapsedMs = Date.now() - batchStartMs;
      const docTimeBudgetMs = Math.max(18000, 42000 - elapsedMs);
      const batchRes = await analyzeDocumentTargetsBatch(targets, maxBatch, docTimeBudgetMs);
      return NextResponse.json({
        success: true,
        batchIncidents: [...batchIncidents, ...batchRes.incidents],
        pdfsScanned: batchRes.pdfsScanned,
        officeDocsScanned: batchRes.officeDocsScanned,
        preGdprCriticalDocsChecked: batchRes.preGdprCriticalDocsChecked,
        skippedPreGdprCount: extraSkippedPreGdpr + batchRes.skippedPreGdprCount,
        remainingDocTargets: batchRes.remainingDocTargets,
        remainingDocsCount: batchRes.remainingDocTargets.length,
        pagesScannedDelta,
        newCrawledUrls,
        totalDocsFoundDelta,
        newKnownDocUrls,
        remainingPageUrls: nextRemainingPageUrls,
        remainingPagesCount: nextRemainingPageUrls.length,
        extraDpoFound,
        extraDpoEvidenceUrl,
        extraGdprPageFound,
        throttledByTargetServer,
      });
    }

    const { municipalityName = "Obec", websiteUrl = "" } = body;

    const urlCheck = validatePublicTargetUrl(websiteUrl);
    if (!urlCheck.valid) {
      return NextResponse.json(
        { error: urlCheck.error || "Zadajte platnú verejnú URL adresu webu obce." },
        { status: 400 }
      );
    }

    // 1. Šetrné hĺbkové prehľadanie webu obce (130 podstránok pri concurrency 3 + CookieJar + circuit-breaker)
    const crawlStartMs = Date.now();
    const crawl = await crawlMunicipalWebsite(urlCheck.normalizedUrl, {
      maxPages: 130,
      maxDocs: 2500,
      timeBudgetMs: 28000,
      concurrency: 3,
    });

    if (!crawl.reachable || crawl.pages.length === 0) {
      return NextResponse.json(
        { error: `Webové sídlo ${urlCheck.normalizedUrl} sa nepodarilo načítať.` },
        { status: 422 }
      );
    }

    const sortedPages = [...crawl.pages].sort((a, b) => a.url.localeCompare(b.url));

    const incidents: GdprIncident[] = [];
    let skippedPreGdprCount = 0;

    // 2. Kontrola HTML podstránok (prísne od 25. 5. 2018; archívne články spred 25. 5. 2018 vynechávame)
    for (const pg of sortedPages) {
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
          documentDateLabel: formatDocDateLabel(pgDate, pgYear, false),
          sourceType: "HTML stránka",
        })
      );
    }

    // 3. Povinné zverejnenie Zodpovednej osoby (DPO) a GDPR sekcie (od 25. 5. 2018)
    let hasDpoContact = false;
    let dpoEvidenceUrl = "";
    let hasGdprPage = false;

    for (const pg of sortedPages) {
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

    // 4. Rozdelenie dokumentov podľa časovej pôsobnosti GDPR (25. 05. 2018)
    const eligibleTargets: RemainingGdprDocTarget[] = [];

    for (const doc of crawl.documents) {
      const preGdpr = isBeforeGdprEffectiveDate(doc.inferredDate, doc.inferredYear);
      if (preGdpr) {
        if (PRE_GDPR_CRITICAL_DOC_RE.test(`${doc.label} ${doc.foundOnPage} ${doc.contextText}`)) {
          eligibleTargets.push({
            docUrl: doc.docUrl,
            label: doc.label,
            contextText: doc.contextText,
            foundOnPage: doc.foundOnPage,
            inferredDateIso: doc.inferredDate ? doc.inferredDate.toISOString() : null,
            inferredYear: doc.inferredYear,
            pre2018CriticalOnly: true,
          });
        } else {
          skippedPreGdprCount++;
        }
      } else {
        eligibleTargets.push({
          docUrl: doc.docUrl,
          label: doc.label,
          contextText: doc.contextText,
          foundOnPage: doc.foundOnPage,
          inferredDateIso: doc.inferredDate ? doc.inferredDate.toISOString() : null,
          inferredYear: doc.inferredYear,
          pre2018CriticalOnly: false,
        });
      }
    }

    // Zoradenie: najprv dokumenty od 25. 5. 2018 (najrizikovejšie prvé), až potom staršie zmluvy s kritickým režimom
    eligibleTargets.sort((a, b) => {
      if (a.pre2018CriticalOnly !== b.pre2018CriticalOnly) {
        return a.pre2018CriticalOnly ? 1 : -1;
      }
      const scoreTarget = (d: RemainingGdprDocTarget) => {
        const s = `${d.label} ${d.foundOnPage} ${d.contextText}`.toLowerCase();
        let sc = 0;
        if (/(zmluv|najom|nájom|kupn|kúpn|darovac)/i.test(s)) sc += 32;
        if (/(zapisnic|zápisnic|uznesen|dlžn|dlzn)/i.test(s)) sc += 28;
        if (/(uradn|úradn|fakt|objedn|ziados|žiados|petíci|petici)/i.test(s)) sc += 20;
        if (/(vzn|smernic|poriadok)/i.test(s)) sc -= 10;
        if (d.inferredYear && d.inferredYear >= 2022) sc += 5;
        return sc;
      };
      return scoreTarget(b) - scoreTarget(a) || a.docUrl.localeCompare(b.docUrl);
    });

    const crawlElapsedMs = Date.now() - crawlStartMs;
    const initialDocBudgetMs = Math.max(12000, 50000 - crawlElapsedMs);
    const batchRes = await analyzeDocumentTargetsBatch(eligibleTargets, 55, initialDocBudgetMs);
    incidents.push(...batchRes.incidents);
    skippedPreGdprCount += batchRes.skippedPreGdprCount;

    const hasCritical = incidents.some((i) => i.severity === "critical");
    const hasHigh = incidents.some((i) => i.severity === "high");

    const riskLevel: GdprScanSummary["riskLevel"] = hasCritical
      ? "VYSOKÉ RIZIKO"
      : hasHigh || incidents.length >= 2
      ? "STREDNÉ RIZIKO"
      : "NÍZKE RIZIKO";

    const remainingPageUrls = (crawl.remainingQueue || []).map((q) => q.url).slice(0, 400);
    const knownDocUrls = crawl.documents.map((d) => d.docUrl);

    const summary: GdprScanSummary = {
      municipalityName,
      websiteUrl: crawl.rootUrl,
      scannedAt: new Date().toISOString(),
      gdprEffectiveCutoff: "25. 05. 2018 (Nariadenie EÚ 2016/679 & zákon č. 18/2018 Z. z.)",
      gdprScopeStatement: GDPR_SCOPE_STATEMENT,
      pagesScanned: sortedPages.length,
      totalDocsFound: crawl.documents.length,
      eligibleDocsCount: eligibleTargets.length,
      pdfsScanned: batchRes.pdfsScanned,
      officeDocsScanned: batchRes.officeDocsScanned,
      preGdprCriticalDocsChecked: batchRes.preGdprCriticalDocsChecked,
      skippedPreGdprCount,
      remainingDocsCount: batchRes.remainingDocTargets.length,
      remainingDocTargets: batchRes.remainingDocTargets,
      remainingPageUrls,
      remainingPagesCount: remainingPageUrls.length,
      knownDocUrls,
      throttledByTargetServer: Boolean(crawl.throttledByTargetServer),
      crawledUrls: sortedPages.map((p) => p.url),
      hasDpoContact,
      dpoEvidenceUrl,
      hasGdprPage,
      riskLevel,
      incidents,
    };

    // Do histórie ukladáme bez veľkých polí remainingDocTargets / remainingPageUrls / knownDocUrls
    await saveFestivoJsonItem("festivo_scans.json", {
      id: crypto.randomUUID(),
      type: "gdpr_scan",
      ...summary,
      remainingDocTargets: undefined,
      remainingPageUrls: undefined,
      knownDocUrls: undefined,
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
