import {
  MUNICIPAL_CHECKLIST,
  type ChecklistCategory,
  type ChecklistItemStatus,
  type MunicipalChecklistItem,
} from "@/lib/municipalChecklist";
import {
  canonicalizeUrl,
  decodeHtmlBuffer,
  decodeHtmlEntities,
  htmlToCleanText,
  inferDocumentDate,
  smartHttpGet,
  type MunicipalCrawlResult,
} from "@/lib/municipalCrawler";
import { extractFullPdfText } from "@/lib/pdfExtractor";
import type { MunicipalDocType } from "@/lib/municipalDocumentGenerator";

export interface EvaluatedChecklistItem {
  id: string;
  category: ChecklistCategory;
  title: string;
  lawReference: string;
  mustPublishOnWeb: boolean;
  publicationNote: string;
  status: ChecklistItemStatus;
  evidenceUrl: string;
  evidenceLabel: string;
  detectedYear: number | null;
  detectedPeriod: string | null;
  actualityWarning: string;
  generatorDocType?: MunicipalDocType;
}

interface ComplianceCandidate {
  kind: "document" | "detail_link" | "page";
  url: string;
  label: string;
  contextText: string;
  pdfHeaderText: string;
  isDraft: boolean;
  detectedYear: number | null;
  periodStart: number | null;
  periodEnd: number | null;
  detectedPeriod: string | null;
}

export function normalizeSk(text: string): string {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[-_/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const EXCLUDED_ACT_RE =
  /\b(zamer prenajat|zamer prevodu|zamer najmu|zamer coop|zapisnica z|zapisnica zo|pozvanka na|kupna zmluva|najomna zmluva|zmluva o dielo|zmluva o zabezpeceni|darovacia zmluva|dodatok k zmluve|faktura|objednavka)\b/i;

const REPEAL_ONLY_VZN_RE =
  /vzn[^.]{0,30}\bktorym sa rusi\b(?!.{0,80}\ba\s+(?:schvaluje|urcuje|vydava))/i;

const DRAFT_RE = /\b(navrh|proposal)\b/i;

const CURRENT_EVAL_YEAR = 2026;

function extractPeriodAndYear(
  label: string,
  url: string,
  extraText = ""
): {
  year: number | null;
  periodStart: number | null;
  periodEnd: number | null;
  detectedPeriod: string | null;
} {
  let decodedUrl = url;
  try {
    decodedUrl = decodeURIComponent(url);
  } catch {
    // ignore bad percent encoding
  }
  const combined = `${label} ${decodedUrl} ${extraText}`;

  // 1. Programové obdobie (napr. 2022 – 2027, 2018-2022, 2015 – 2020)
  const periodMatch = combined.match(/(?<!\d)(20[0-3]\d)\s*[–—\-/]\s*(20[0-3]\d)(?!\d)/);
  let periodStart: number | null = null;
  let periodEnd: number | null = null;
  let detectedPeriod: string | null = null;
  if (periodMatch) {
    const a = parseInt(periodMatch[1], 10);
    const b = parseInt(periodMatch[2], 10);
    if (b >= a && b - a >= 2 && b - a <= 15) {
      periodStart = a;
      periodEnd = b;
      detectedPeriod = `${a} – ${b}`;
    }
  }

  // 2. Číslo predpisu s rokom (napr. VZN č. 1/2026, VZN 99/2024_o, ZN č. 34/2008, VZN č. 78 2019)
  const vznNumMatch = combined.match(
    /(?:vzn|zn|smernica|poriadok|nariadenie)\s*(?:c\.?|cislo)?\s*\d{1,3}\s*[/_\-\s]\s*(20(?:0\d|1\d|2\d|30))(?!\d)/i
  );
  if (vznNumMatch) {
    return {
      year: parseInt(vznNumMatch[1], 10),
      periodStart,
      periodEnd,
      detectedPeriod,
    };
  }

  // 3. Fallback cez existujúci inferDocumentDate
  const inferred = inferDocumentDate(label, url, extraText);
  return {
    year: inferred.year ?? (periodStart ?? null),
    periodStart,
    periodEnd,
    detectedPeriod,
  };
}

function isExcludedNonRegulation(label: string, url: string): boolean {
  const norm = normalizeSk(`${label} ${url}`);
  if (EXCLUDED_ACT_RE.test(norm)) return true;
  if (REPEAL_ONLY_VZN_RE.test(norm)) return true;
  return false;
}

function matchesItemKeywords(haystack: string, item: MunicipalChecklistItem): string | null {
  const normHay = normalizeSk(haystack);
  if (!normHay) return null;
  for (const kw of item.keywords) {
    const normKw = normalizeSk(kw);
    if (normKw && normHay.includes(normKw)) {
      return kw;
    }
  }
  return null;
}

function hasOtherSpecificVznTopic(label: string, item: MunicipalChecklistItem): boolean {
  const normLabel = normalizeSk(label);
  if (!/\bvzn\b|\bnariaden/.test(normLabel)) return false;
  // Ak má VZN vlastný jasný názov, ktorý patrí inej položke (napr. "o trhovom poriadku"), nedovolíme PDF textu priradiť ho inam
  for (const other of MUNICIPAL_CHECKLIST) {
    if (other.id === item.id) continue;
    if (other.category !== "vzn_povinne" && other.category !== "vzn_situacne") continue;
    if (matchesItemKeywords(label, other)) {
      return true;
    }
  }
  return false;
}

function buildCandidatesFromCrawl(
  crawl: MunicipalCrawlResult,
  enrichedPdfHeaders: Map<string, string>
): ComplianceCandidate[] {
  const candidates: ComplianceCandidate[] = [];
  const seenKey = new Set<string>();

  const sortedDocs = [...crawl.documents].sort((a, b) => a.docUrl.localeCompare(b.docUrl));
  for (const doc of sortedDocs) {
    const key = `doc|${doc.docUrl}`;
    if (seenKey.has(key)) continue;
    seenKey.add(key);

    const pdfHeader = enrichedPdfHeaders.get(doc.docUrl) || "";
    const meta = extractPeriodAndYear(doc.label, doc.docUrl, `${doc.contextText} ${pdfHeader}`);
    candidates.push({
      kind: "document",
      url: doc.docUrl,
      label: doc.label.trim(),
      contextText: doc.contextText,
      pdfHeaderText: pdfHeader,
      isDraft: DRAFT_RE.test(normalizeSk(doc.label)),
      detectedYear: meta.year,
      periodStart: meta.periodStart,
      periodEnd: meta.periodEnd,
      detectedPeriod: meta.detectedPeriod,
    });
  }

  const sortedPages = [...crawl.pages].sort((a, b) => a.url.localeCompare(b.url));
  const detailLinkRe = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  for (const pg of sortedPages) {
    // 1. Samotná HTML podstránka (použije sa len pre presnú zhodu title/URL alebo web_povinnosti)
    const pgKey = `page|${pg.url}`;
    if (!seenKey.has(pgKey)) {
      seenKey.add(pgKey);
      const pgMeta = extractPeriodAndYear(pg.title, pg.url, "");
      candidates.push({
        kind: "page",
        url: pg.url,
        label: pg.title.trim(),
        contextText: pg.text.slice(0, 600),
        pdfHeaderText: "",
        isDraft: DRAFT_RE.test(normalizeSk(pg.title)),
        detectedYear: pgMeta.year,
        periodStart: pgMeta.periodStart,
        periodEnd: pgMeta.periodEnd,
        detectedPeriod: pgMeta.detectedPeriod,
      });
    }

    // 2. Detailové odkazy na VZN, Smernice a Plány vyťažené priamo zo zoznamov (napr. ModernéObce /zverejnovanie/detail/...)
    let m: RegExpExecArray | null;
    detailLinkRe.lastIndex = 0;
    while ((m = detailLinkRe.exec(pg.html)) !== null) {
      const rawHref = decodeHtmlEntities(m[1]).trim();
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:") ||
        rawHref.startsWith("javascript:")
      ) {
        continue;
      }
      let resolved: URL;
      try {
        resolved = new URL(rawHref, pg.url);
      } catch {
        continue;
      }
      const lowerPath = resolved.pathname.toLowerCase();
      const isDetail =
        lowerPath.includes("/zverejnovanie/detail/") ||
        lowerPath.includes("/novinka/") ||
        /-\d+\.html$/i.test(lowerPath);
      if (!isDetail) continue;

      const label = htmlToCleanText(m[2]).slice(0, 220).trim();
      if (!label || label.length < 6) continue;

      const canon = canonicalizeUrl(resolved.href);
      const dKey = `detail|${canon}`;
      if (seenKey.has(dKey)) continue;
      seenKey.add(dKey);

      const meta = extractPeriodAndYear(label, canon, "");
      candidates.push({
        kind: "detail_link",
        url: canon,
        label,
        contextText: "",
        pdfHeaderText: "",
        isDraft: DRAFT_RE.test(normalizeSk(label)),
        detectedYear: meta.year,
        periodStart: meta.periodStart,
        periodEnd: meta.periodEnd,
        detectedPeriod: meta.detectedPeriod,
      });
    }
  }

  return candidates;
}

function selectBestCandidateForItem(
  item: MunicipalChecklistItem,
  candidates: ComplianceCandidate[],
  crawl: MunicipalCrawlResult
): ComplianceCandidate | null {
  // Špeciálne vyhodnotenie pre modul Zverejňovania zmlúv, faktúr a objednávok
  if (item.id === "web-zmluvy-faktury") {
    const sortedPages = [...crawl.pages].sort((a, b) => a.url.localeCompare(b.url));
    const contractPage = sortedPages.find((p) => {
      const l = p.url.toLowerCase();
      return (
        /(?:\/zmluvy|povinne-zverejnovanie\/zmluvy|zverejnovanie\/\d+\/zmluvy)/i.test(l) ||
        l.includes("samospravaonline.sk") ||
        l.includes("crz.gov.sk")
      );
    });
    if (contractPage) {
      return {
        kind: "page",
        url: contractPage.url,
        label: contractPage.title,
        contextText: "",
        pdfHeaderText: "",
        isDraft: false,
        detectedYear: null,
        periodStart: null,
        periodEnd: null,
        detectedPeriod: null,
      };
    }

    // Skontroluj externé alebo interné linky na zmluvy/faktúry/CRZ z ľubovoľnej prehľadanej stránky
    const linkRe = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    for (const pg of sortedPages) {
      let m: RegExpExecArray | null;
      linkRe.lastIndex = 0;
      while ((m = linkRe.exec(pg.html)) !== null) {
        const href = decodeHtmlEntities(m[1]).trim();
        const text = normalizeSk(htmlToCleanText(m[2]));
        if (
          /crz\.gov\.sk|samospravaonline\.sk|\/zmluvy(?:$|[/?#])/i.test(href) ||
          (text.includes("zmluvy") && (text.includes("faktury") || text.includes("objednavky")))
        ) {
          try {
            const abs = canonicalizeUrl(new URL(href, pg.url).href);
            return {
              kind: "page",
              url: abs,
              label: htmlToCleanText(m[2]) || "Zverejňovanie zmlúv, faktúr a objednávok",
              contextText: "",
              pdfHeaderText: "",
              isDraft: false,
              detectedYear: null,
              periodStart: null,
              periodEnd: null,
              detectedPeriod: null,
            };
          } catch {
            // ignore
          }
        }
      }
    }
    return null;
  }

  // Špeciálne vyhodnotenie pre Úradnú tabuľu
  if (item.id === "web-uradna-tabula") {
    const sortedPages = [...crawl.pages].sort((a, b) => a.url.localeCompare(b.url));
    const dedicated = sortedPages.find((p) => /uradna-tabula/i.test(p.url));
    if (dedicated) {
      return {
        kind: "page",
        url: dedicated.url,
        label: dedicated.title,
        contextText: "",
        pdfHeaderText: "",
        isDraft: false,
        detectedYear: null,
        periodStart: null,
        periodEnd: null,
        detectedPeriod: null,
      };
    }
    const home = sortedPages.find((p) => matchesItemKeywords(`${p.title} ${p.text}`, item));
    if (home) {
      return {
        kind: "page",
        url: home.url,
        label: `${home.title} (sekcia úradnej tabule)`,
        contextText: "",
        pdfHeaderText: "",
        isDraft: false,
        detectedYear: null,
        periodStart: null,
        periodEnd: null,
        detectedPeriod: null,
      };
    }
    return null;
  }

  // Špeciálne vyhodnotenie pre Prístupnosť WCAG 2.1
  if (item.id === "web-wcag-pristupnost") {
    const sortedPages = [...crawl.pages].sort((a, b) => a.url.localeCompare(b.url));
    const dedicated = sortedPages.find((p) =>
      /(vyhlasenie-o-pristupnosti|pristupnost|seniori|slabozrak)/i.test(p.url)
    );
    if (dedicated) {
      return {
        kind: "page",
        url: dedicated.url,
        label: dedicated.title,
        contextText: "",
        pdfHeaderText: "",
        isDraft: false,
        detectedYear: null,
        periodStart: null,
        periodEnd: null,
        detectedPeriod: null,
      };
    }
    for (const pg of sortedPages) {
      const hit = matchesItemKeywords(`${pg.title} ${pg.text}`, item);
      if (hit) {
        return {
          kind: "page",
          url: pg.url,
          label: `${pg.title} (nájdené: „${hit}“)`,
          contextText: "",
          pdfHeaderText: "",
          isDraft: false,
          detectedYear: null,
          periodStart: null,
          periodEnd: null,
          detectedPeriod: null,
        };
      }
    }
    return null;
  }

  // Špeciálne vyhodnotenie pre GDPR a Zodpovednú osobu (DPO)
  if (item.id === "smernica-bozp-gdpr") {
    const sortedPages = [...crawl.pages].sort((a, b) => a.url.localeCompare(b.url));
    const dedicated = sortedPages.find((p) =>
      /(ochrana-osobnych-udajov|gdpr|osobnyudaj\.sk)/i.test(p.url)
    );
    if (dedicated) {
      return {
        kind: "page",
        url: dedicated.url,
        label: dedicated.title,
        contextText: dedicated.text.slice(0, 600),
        pdfHeaderText: "",
        isDraft: false,
        detectedYear: null,
        periodStart: null,
        periodEnd: null,
        detectedPeriod: null,
      };
    }
    for (const pg of sortedPages) {
      const hit = matchesItemKeywords(`${pg.title} ${pg.url} ${pg.text}`, item);
      if (hit) {
        return {
          kind: "page",
          url: pg.url,
          label: `${pg.title} (nájdené: „${hit}“)`,
          contextText: pg.text.slice(0, 600),
          pdfHeaderText: "",
          isDraft: false,
          detectedYear: null,
          periodStart: null,
          periodEnd: null,
          detectedPeriod: null,
        };
      }
    }
    return null;
  }

  // Predpisové kategórie (VZN, plány, základné normy, smernice) — PRÍSNE BEZ navigačného menu!
  const matched: ComplianceCandidate[] = [];

  for (const c of candidates) {
    if (isExcludedNonRegulation(c.label, c.url)) continue;

    if (c.kind === "document" || c.kind === "detail_link") {
      // Priamy názov dokumentu alebo detailovej stránky
      if (matchesItemKeywords(c.label, item)) {
        matched.push(c);
        continue;
      }

      // Pri PDF hlavičke len prvých 450 znakov a len ak názov nepatrí inému konkrétnemu VZN!
      if (
        c.kind === "document" &&
        c.pdfHeaderText &&
        !hasOtherSpecificVznTopic(c.label, item) &&
        matchesItemKeywords(c.pdfHeaderText.slice(0, 450), item)
      ) {
        matched.push(c);
        continue;
      }

      // URL slug súboru alebo detailu (ak názov bol krátky/všeobecný)
      if (!hasOtherSpecificVznTopic(c.label, item) && matchesItemKeywords(c.url, item)) {
        matched.push(c);
        continue;
      }
    } else if (c.kind === "page") {
      // Pre HTML stránku sa KONTROLUJE IBA TITLE alebo URL SLUG — NIKDY nie bočné menu!
      if (c.url === crawl.rootUrl) continue;
      if (/(gdpr|ochrana-osobnych-udajov|uradna-tabula|sitemap|mapa-webu)/i.test(c.url)) continue;
      const isListingHub = /\/zverejnovanie\/\d+\//i.test(c.url) && !/\/detail\//i.test(c.url);
      if (isListingHub) {
        // Zoznamová stránka sekcie (napr. /zverejnovanie/1351/program-hospodarskeho-a-socialneho-rozvoja) len ak nemá žiadny detail/doc
        if (matchesItemKeywords(c.label, item) || matchesItemKeywords(c.url, item)) {
          matched.push(c);
        }
        continue;
      }
      if (matchesItemKeywords(c.label, item) || matchesItemKeywords(c.url, item)) {
        matched.push(c);
      }
    }
  }

  if (matched.length === 0) return null;

  // Vyberieme NAJNOVŠÍ, prijatý (nie návrh), najkonkrétnejší dokument
  const kindRank = (k: ComplianceCandidate["kind"]) =>
    k === "document" ? 3 : k === "detail_link" ? 2 : 1;

  matched.sort((a, b) => {
    // 1. Prijatý predpis má vždy prednosť pred „Návrh VZN“
    if (a.isDraft !== b.isDraft) return a.isDraft ? 1 : -1;

    // 2. Konkrétny PDF/detail pred všeobecnou stránkou kategórie
    const kDiff = kindRank(b.kind) - kindRank(a.kind);
    if (a.kind === "page" || b.kind === "page") {
      if (kDiff !== 0) return kDiff;
    }

    // 3. Najvyšší koniec obdobia alebo najvyšší rok predpisu (najnovšia platná verzia!)
    const scoreA = a.periodEnd ?? a.detectedYear ?? 0;
    const scoreB = b.periodEnd ?? b.detectedYear ?? 0;
    if (scoreB !== scoreA) return scoreB - scoreA;

    // 4. Konkrétny PDF pred HTML detailom pri rovnakom roku
    if (kDiff !== 0) return kDiff;

    // 5. Deterministický tie-breaker
    return a.url.localeCompare(b.url);
  });

  return matched[0];
}

function evaluateActuality(
  item: MunicipalChecklistItem,
  winner: ComplianceCandidate,
  extractedPdfText: string
): {
  status: ChecklistItemStatus;
  actualityWarning: string;
  finalYear: number | null;
  finalPeriod: string | null;
} {
  const fullMeta = extractPeriodAndYear(
    winner.label,
    winner.url,
    extractedPdfText ? extractedPdfText.slice(0, 1200) : ""
  );
  const year = winner.detectedYear ?? fullMeta.year;
  const periodStart = winner.periodStart ?? fullMeta.periodStart;
  const periodEnd = winner.periodEnd ?? fullMeta.periodEnd;
  const period =
    winner.detectedPeriod ?? fullMeta.detectedPeriod ?? (periodStart && periodEnd ? `${periodStart} – ${periodEnd}` : null);

  const combinedRaw = `${winner.label} ${extractedPdfText}`;
  const norm = normalizeSk(combinedRaw);

  // 1. Všeobecné kontroly zrušených zákonov a starej meny Sk
  if (
    (/\b122\/2013\s*z\.?\s*z/i.test(combinedRaw) || /\b428\/2002\s*z\.?\s*z/i.test(combinedRaw)) &&
    !/18\/2018|2016\/679/i.test(combinedRaw)
  ) {
    return {
      status: "outdated_on_web",
      actualityWarning:
        "Odvoláva sa na zrušený zákon o ochrane osobných údajov (č. 122/2013 alebo 428/2002 Z. z.) – nutná aktualizácia podľa GDPR a zákona č. 18/2018 Z. z.",
      finalYear: year,
      finalPeriod: period,
    };
  }
  if (/\b25\/2006\s*z\.?\s*z/i.test(combinedRaw)) {
    return {
      status: "outdated_on_web",
      actualityWarning:
        "Odvoláva sa na zrušený zákon č. 25/2006 Z. z. o verejnom obstarávaní (nahradený zákonom č. 343/2015 Z. z. s novelou od 1. 8. 2024).",
      finalYear: year,
      finalPeriod: period,
    };
  }
  if (/\b223\/2001\s*z\.?\s*z/i.test(combinedRaw)) {
    return {
      status: "outdated_on_web",
      actualityWarning:
        "Vychádza zo zrušeného zákona o odpadoch č. 223/2001 Z. z. (nahradený zákonom č. 79/2015 Z. z.).",
      finalYear: year,
      finalPeriod: period,
    };
  }
  if (/\b502\/2001\s*z\.?\s*z/i.test(combinedRaw)) {
    return {
      status: "outdated_on_web",
      actualityWarning:
        "Vychádza zo zrušeného zákona č. 502/2001 Z. z. (nahradený zákonom č. 357/2015 Z. z. o finančnej kontrole).",
      finalYear: year,
      finalPeriod: period,
    };
  }
  if (/\b152\/1998\s*z\.?\s*z/i.test(combinedRaw) || /\b307\/2014\s*z\.?\s*z/i.test(combinedRaw)) {
    return {
      status: "outdated_on_web",
      actualityWarning:
        "Vychádza zo zrušeného zákona (nahradený zákonom č. 9/2010 Z. z. o sťažnostiach / č. 54/2019 Z. z. o oznamovateľoch).",
      finalYear: year,
      finalPeriod: period,
    };
  }
  if (/\b\d+[\s.,]*Sk\b/.test(combinedRaw) || norm.includes("slovenskych korun")) {
    return {
      status: "outdated_on_web",
      actualityWarning:
        "Predpis uvádza sumy ešte v slovenských korunách (Sk) spred roka 2009 – nutná úplná aktualizácia.",
      finalYear: year,
      finalPeriod: period,
    };
  }

  // 2. Špecifické zákonné míľniky pre jednotlivé položky checklistu
  switch (item.id) {
    case "plan-phsr": {
      if (periodEnd !== null && periodEnd < CURRENT_EVAL_YEAR) {
        return {
          status: "outdated_on_web",
          actualityWarning: `Programové obdobie PHSR (${period}) už uplynulo – pre čerpanie dotácií a eurofondov je nutná aktualizácia (§ 8 zákona č. 539/2008 Z. z.).`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      if (periodEnd === null && year !== null && year <= 2018) {
        return {
          status: "outdated_on_web",
          actualityWarning: `Zverejnený PHSR z roku ${year} je zastaraný – pre čerpanie dotácií a eurofondov je potrebná aktualizácia (§ 8 zákona č. 539/2008 Z. z.).`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      break;
    }
    case "plan-komunitny-socialny": {
      if (periodEnd !== null && periodEnd < CURRENT_EVAL_YEAR) {
        return {
          status: "outdated_on_web",
          actualityWarning: `Platnosť Komunitného plánu sociálnych služieb (${period}) už skončila – nutná aktualizácia podľa § 83 zákona č. 448/2008 Z. z.`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      if (periodEnd === null && year !== null && year <= 2019) {
        return {
          status: "outdated_on_web",
          actualityWarning: `Komunitný plán z roku ${year} je už zastaraný – nutná aktualizácia podľa § 83 zákona č. 448/2008 Z. z.`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      break;
    }
    case "vzn-odpady": {
      if (year !== null && year < 2024) {
        return {
          status: "outdated_on_web",
          actualityWarning: `VZN o nakladaní s odpadmi (${year}) nezohľadňuje povinný triedený zber textilu účinný od 1. 1. 2025 (§ 81 ods. 7 zákona č. 79/2015 Z. z.).`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      if (extractedPdfText.length > 120 && !norm.includes("textil") && (year === null || year < 2025)) {
        return {
          status: "outdated_on_web",
          actualityWarning: `V texte VZN o odpadoch nebol nájdený povinný triedený zber textilu účinný od 1. 1. 2025 (§ 81 ods. 7 zákona č. 79/2015 Z. z.).`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      break;
    }
    case "smernica-vo-50k": {
      const mentionsOldVo =
        norm.includes("zakazkach s nizkou hodnotou") || norm.includes("zakazky s nizkou hodnotou");
      const mentions50k = /50\s*000/.test(combinedRaw);
      if ((year !== null && year < 2024) || (mentionsOldVo && !mentions50k)) {
        return {
          status: "outdated_on_web",
          actualityWarning:
            "Smernica o VO nezohľadňuje novelu zákona č. 343/2015 Z. z. účinnú od 1. 8. 2024 (nový limit 50 000 € bez DPH a zrušenie zákaziek s nízkou hodnotou).",
          finalYear: year,
          finalPeriod: period,
        };
      }
      break;
    }
    case "smernica-staznosti-whistleblowing": {
      if (
        (year !== null && year < 2023) ||
        (extractedPdfText.length > 200 &&
          !combinedRaw.includes("189/2023") &&
          norm.includes("protispolocensk") &&
          (year === null || year < 2023))
      ) {
        return {
          status: "outdated_on_web",
          actualityWarning: `Predpis${year ? ` (rok ${year})` : ""} je spred novely zákona č. 54/2019 Z. z. účinnej od 1. 9. 2023 (nové lehoty 7 / 90 dní a ochrana oznamovateľov).`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      break;
    }
    case "vzn-socialne-sluzby": {
      if (year !== null && year < 2020) {
        return {
          status: "outdated_on_web",
          actualityWarning: `VZN o sociálnych službách z roku ${year} je zastarané voči novelám zákona č. 448/2008 Z. z. (posudzovanie odkázanosti a ochrana príjmu prijímateľa).`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      break;
    }
    case "predpis-zasady-majetok": {
      if (year !== null && year < 2015) {
        return {
          status: "outdated_on_web",
          actualityWarning: `Zásady hospodárenia s majetkom z roku ${year} sú zastarané voči novelám § 9 a § 9a zákona č. 138/1991 Zb. o majetku obcí.`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      break;
    }
    case "vzn-najomne-byty": {
      if (year !== null && year < 2017) {
        return {
          status: "outdated_on_web",
          actualityWarning: `VZN o nájomných bytoch z roku ${year} nezohľadňuje novely zákona č. 443/2010 Z. z. (ŠFRB).`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      break;
    }
    case "vzn-pohrebisko": {
      if (year !== null && year < 2015) {
        return {
          status: "outdated_on_web",
          actualityWarning: `Prevádzkový poriadok pohrebiska z roku ${year} odporúčame aktualizovať podľa platného znenia zákona č. 131/2010 Z. z.`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      break;
    }
    case "vzn-cistota-prevadzka":
    case "vzn-trhovy-poriadok":
    case "predpis-statut-rokovaci": {
      if (year !== null && year < 2015) {
        return {
          status: "outdated_on_web",
          actualityWarning: `Predpis pochádza z roku ${year} – je legislatívne zastaraný a vyžaduje aktualizáciu na platné znenie zákona č. 369/1990 Zb.`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      break;
    }
    case "vzn-miestne-dane": {
      if (year !== null && year < 2020) {
        return {
          status: "outdated_on_web",
          actualityWarning: `VZN o miestnych daniach / poplatku za KO z roku ${year} nebolo dlhodobo aktualizované.`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      break;
    }
    case "smernica-bozp-gdpr": {
      if (year !== null && year < 2018) {
        return {
          status: "outdated_on_web",
          actualityWarning: `Dokument pochádza z roku ${year} – spred účinnosti Nariadenia GDPR (25. 5. 2018).`,
          finalYear: year,
          finalPeriod: period,
        };
      }
      break;
    }
  }

  return {
    status: "found_on_web",
    actualityWarning: "",
    finalYear: year,
    finalPeriod: period,
  };
}

/**
 * Hlavný deterministický vyhodnocovač AI Diagnostiky obce:
 * 1. Zozbiera PDF/DOCX, detailové odkazy na predpisy aj samotné stránky (bez falošných zhôd z bočného menu).
 * 2. Pre každú položku vyberie NAJNOVŠIU prijatú verziu predpisu.
 * 3. Pre víťazné detaily/PDF stiahne priamy dokument a skontroluje legislatívnu aktuálnosť.
 */
export async function evaluateMunicipalCompliance(
  crawl: MunicipalCrawlResult
): Promise<EvaluatedChecklistItem[]> {
  // 1. Prečítanie hlavičky pre nejasné krátke PDF VZN/smerníc (max 8)
  const sortedDocs = [...crawl.documents].sort((a, b) => a.docUrl.localeCompare(b.docUrl));
  const opaqueVznOrDirectives = sortedDocs
    .filter(
      (d) =>
        /(vzn|smernic|poriadok|zasad)/i.test(`${d.label} ${d.foundOnPage}`) &&
        d.label.length < 28
    )
    .slice(0, 8);

  const enrichedPdfHeaders = new Map<string, string>();
  for (let i = 0; i < opaqueVznOrDirectives.length; i += 3) {
    const slice = opaqueVznOrDirectives.slice(i, i + 3);
    await Promise.all(
      slice.map(async (doc) => {
        const res = await smartHttpGet(doc.docUrl, 5000, 5 * 1024 * 1024, 5, 0);
        if (!res) return;
        if (
          res.contentType.toLowerCase().includes("pdf") ||
          res.buffer.slice(0, 5).toString("latin1") === "%PDF-"
        ) {
          const parsed = extractFullPdfText(res.buffer);
          if (parsed.text.length > 15) {
            enrichedPdfHeaders.set(doc.docUrl, parsed.text.slice(0, 1500));
          }
        }
      })
    );
  }

  // 2. Vybudovanie deterministických kandidátov + priradenie najlepšej (najnovšej) verzie pre každú položku
  const candidates = buildCandidatesFromCrawl(crawl, enrichedPdfHeaders);
  const winners = MUNICIPAL_CHECKLIST.map((item) => ({
    item,
    winner: selectBestCandidateForItem(item, candidates, crawl),
  }));

  // 3. Otvorenie víťazných detailových stránok a PDF súborov (max 12 v šetrných dávkach po 3) na kontrolu aktuálnosti
  const toInspect = winners
    .filter(
      (w): w is { item: MunicipalChecklistItem; winner: ComplianceCandidate } =>
        w.winner !== null &&
        (w.winner.kind === "detail_link" || w.winner.kind === "document") &&
        w.item.category !== "web_povinnosti"
    )
    .slice(0, 12);

  const inspectedDetails = new Map<
    string,
    { directPdfUrl: string | null; pdfText: string }
  >();

  for (let i = 0; i < toInspect.length; i += 3) {
    const slice = toInspect.slice(i, i + 3);
    await Promise.all(
      slice.map(async ({ winner }) => {
        if (inspectedDetails.has(winner.url)) return;

        if (winner.kind === "document") {
          const cached = enrichedPdfHeaders.get(winner.url);
          if (cached) {
            inspectedDetails.set(winner.url, { directPdfUrl: winner.url, pdfText: cached });
            return;
          }
          const res = await smartHttpGet(winner.url, 5000, 5 * 1024 * 1024, 5, 0);
          if (!res) return;
          if (
            res.contentType.toLowerCase().includes("pdf") ||
            res.buffer.slice(0, 5).toString("latin1") === "%PDF-"
          ) {
            const parsed = extractFullPdfText(res.buffer);
            inspectedDetails.set(winner.url, {
              directPdfUrl: res.finalUrl || winner.url,
              pdfText: parsed.text.slice(0, 3500),
            });
          }
          return;
        }

        // detail_link: najprv stiahni HTML detail, nájdi priamy PDF odkaz a prečítaj prvých 3500 znakov
        const detailRes = await smartHttpGet(winner.url, 5000, 3 * 1024 * 1024, 5, 0);
        if (!detailRes) return;
        const html = decodeHtmlBuffer(detailRes.buffer, detailRes.contentType);
        const pdfMatch = html.match(/href=["']([^"']+\.pdf(?:\?[^"']*)?)["']/i);
        if (!pdfMatch) {
          inspectedDetails.set(winner.url, {
            directPdfUrl: null,
            pdfText: htmlToCleanText(html).slice(0, 1500),
          });
          return;
        }
        try {
          const pdfUrl = canonicalizeUrl(new URL(decodeHtmlEntities(pdfMatch[1]), detailRes.finalUrl).href);
          const pdfRes = await smartHttpGet(pdfUrl, 5000, 5 * 1024 * 1024, 5, 0);
          if (
            pdfRes &&
            (pdfRes.contentType.toLowerCase().includes("pdf") ||
              pdfRes.buffer.slice(0, 5).toString("latin1") === "%PDF-")
          ) {
            const parsed = extractFullPdfText(pdfRes.buffer);
            inspectedDetails.set(winner.url, {
              directPdfUrl: pdfUrl,
              pdfText: parsed.text.slice(0, 3500),
            });
          } else {
            inspectedDetails.set(winner.url, { directPdfUrl: pdfUrl, pdfText: "" });
          }
        } catch {
          inspectedDetails.set(winner.url, { directPdfUrl: null, pdfText: "" });
        }
      })
    );
  }

  // 4. Sestavenie finálneho checklistu vrátane vyhodnotenia aktuálnosti
  return winners.map(({ item, winner }) => {
    if (!winner) {
      let missingNote = item.publicationNote;
      if (item.id === "smernica-vo-50k") {
        const hasOldVoTerm = crawl.pages.some(
          (p) =>
            p.text.toLowerCase().includes("zákazkách s nízkou hodnotou") ||
            p.text.toLowerCase().includes("zákazky s nízkou hodnotou")
        );
        if (hasOldVoTerm) {
          missingNote =
            "Pozor: Na webe sa používa starý pojem „zákazky s nízkou hodnotou“ (zrušený novelou ZVO od 1. 8. 2024 – po novom zákazky malého rozsahu do 50 000 €).";
        }
      }
      return {
        id: item.id,
        category: item.category,
        title: item.title,
        lawReference: item.lawReference,
        mustPublishOnWeb: item.mustPublishOnWeb,
        publicationNote: missingNote,
        status: "not_found_on_web",
        evidenceUrl: "",
        evidenceLabel: "",
        detectedYear: null,
        detectedPeriod: null,
        actualityWarning: "",
        generatorDocType: item.generatorDocType,
      };
    }

    const inspected = inspectedDetails.get(winner.url);
    const pdfText = inspected?.pdfText || winner.pdfHeaderText || "";
    const finalEvidenceUrl = inspected?.directPdfUrl || winner.url;
    const actuality = evaluateActuality(item, winner, pdfText);

    return {
      id: item.id,
      category: item.category,
      title: item.title,
      lawReference: item.lawReference,
      mustPublishOnWeb: item.mustPublishOnWeb,
      publicationNote: item.publicationNote,
      status: actuality.status,
      evidenceUrl: finalEvidenceUrl,
      evidenceLabel: winner.label.slice(0, 120),
      detectedYear: actuality.finalYear,
      detectedPeriod: actuality.finalPeriod,
      actualityWarning: actuality.actualityWarning,
      generatorDocType: item.generatorDocType,
    };
  });
}
