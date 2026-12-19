import https from "https";
import http from "http";
import zlib from "zlib";
import { validatePublicTargetUrl } from "@/lib/security";

export interface FetchedResource {
  finalUrl: string;
  status: number;
  contentType: string;
  contentDisposition: string;
  buffer: Buffer;
}

export interface DiscoveredPage {
  url: string;
  title: string;
  html: string;
  text: string;
}

export interface DiscoveredDocumentLink {
  docUrl: string;
  label: string;
  contextText: string;
  foundOnPage: string;
  inferredDate: Date | null;
  inferredYear: number | null;
}

export interface MunicipalCrawlResult {
  rootUrl: string;
  rootDomain: string;
  reachable: boolean;
  pages: DiscoveredPage[];
  documents: DiscoveredDocumentLink[];
}

export function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#039;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ");
}

export function stripWww(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

/**
 * Odolný SSRF-safe HTTP/HTTPS fetcher, ktorý zvláda presmerovania, kompresiu aj neúplné SSL reťazce obecných webov
 */
export function smartHttpGet(
  rawUrl: string,
  timeoutMs = 7500,
  maxBytes = 8 * 1024 * 1024,
  redirectsLeft = 6
): Promise<FetchedResource | null> {
  return new Promise((resolve) => {
    if (redirectsLeft <= 0) return resolve(null);

    const check = validatePublicTargetUrl(rawUrl);
    if (!check.valid) return resolve(null);

    const targetUrl = check.normalizedUrl;
    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch {
      return resolve(null);
    }

    const lib = parsed.protocol === "https:" ? https : http;
    const req = lib.get(
      targetUrl,
      {
        rejectUnauthorized: false,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,application/pdf,*/*;q=0.8",
          "Accept-Language": "sk-SK,sk;q=0.9,cs;q=0.8,en;q=0.6",
          "Accept-Encoding": "gzip, deflate",
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          try {
            const nextHref = new URL(decodeHtmlEntities(res.headers.location), targetUrl).href;
            resolve(smartHttpGet(nextHref, timeoutMs, maxBytes, redirectsLeft - 1));
          } catch {
            resolve(null);
          }
          return;
        }

        if (status < 200 || status >= 400) {
          res.resume();
          resolve(null);
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;
        let aborted = false;

        res.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            aborted = true;
            req.destroy();
            resolve(null);
            return;
          }
          chunks.push(chunk);
        });

        res.on("end", () => {
          if (aborted) return;
          let buf: Buffer = Buffer.concat(chunks);
          const enc = (res.headers["content-encoding"] || "").toLowerCase();
          try {
            if (enc.includes("gzip")) {
              buf = Buffer.from(zlib.gunzipSync(buf));
            } else if (enc.includes("deflate")) {
              buf = Buffer.from(zlib.inflateSync(buf));
            }
          } catch {
            // keep raw buffer if decompression fails
          }

          resolve({
            finalUrl: targetUrl,
            status,
            contentType: String(res.headers["content-type"] || ""),
            contentDisposition: String(res.headers["content-disposition"] || ""),
            buffer: buf,
          });
        });

        res.on("error", () => resolve(null));
      }
    );

    req.on("error", () => resolve(null));
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
  });
}

export function decodeHtmlBuffer(buf: Buffer, contentType: string): string {
  const ctLower = contentType.toLowerCase();
  const headAscii = buf.slice(0, 1500).toString("latin1").toLowerCase();

  let encoding = "utf-8";
  if (ctLower.includes("windows-1250") || headAscii.includes("windows-1250")) {
    encoding = "windows-1250";
  } else if (ctLower.includes("iso-8859-2") || headAscii.includes("iso-8859-2")) {
    encoding = "iso-8859-2";
  }

  try {
    return new TextDecoder(encoding).decode(buf);
  } catch {
    return buf.toString("utf8");
  }
}

export function htmlToCleanText(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Spoľahlivé rozpoznanie dátumu alebo roku dokumentu z názvu, URL alebo okolia odkazu
 */
export function inferDocumentDate(
  label: string,
  url: string,
  contextText: string
): { date: Date | null; year: number | null } {
  const combined = `${label} ${decodeURIComponent(url)} ${contextText}`;

  // 1. Presný slovenský dátum DD.MM.YYYY alebo DD. MM. YYYY
  const dmyMatches = [...combined.matchAll(/\b(0?[1-9]|[12]\d|3[01])\.\s*(0?[1-9]|1[0-2])\.\s*(199\d|20[0-3]\d)\b/g)];
  if (dmyMatches.length > 0) {
    // Zoberieme najnovší dátum uvedený pri položke (napr. dátum zverejnenia)
    let latest: Date | null = null;
    for (const m of dmyMatches) {
      const day = parseInt(m[1], 10);
      const month = parseInt(m[2], 10) - 1;
      const year = parseInt(m[3], 10);
      const dt = new Date(Date.UTC(year, month, day));
      if (!latest || dt > latest) latest = dt;
    }
    if (latest) {
      return { date: latest, year: latest.getUTCFullYear() };
    }
  }

  // 2. ISO dátum YYYY-MM-DD
  const isoMatch = combined.match(/\b(20[0-3]\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10) - 1;
    const day = parseInt(isoMatch[3], 10);
    return { date: new Date(Date.UTC(year, month, day)), year };
  }

  // 2b. Kompaktný dátum v názve súboru YYYYMMDD (napr. tr_20230227_...pdf)
  const compactMatch = combined.match(/(?:^|[_\/\-])(20[0-2]\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:[_.\-\/]|$)/);
  if (compactMatch) {
    const year = parseInt(compactMatch[1], 10);
    const month = parseInt(compactMatch[2], 10) - 1;
    const day = parseInt(compactMatch[3], 10);
    return { date: new Date(Date.UTC(year, month, day)), year };
  }

  // 3. Číslo zmluvy / VZN / dokumentu s rokom (napr. VZN 99/2024, ZML.2014/..., /2019/, zml2018-...)
  const yearMatches = [
    ...combined.matchAll(/(?:\/|zml\.?|vzn\s*č?\.?\s*\d+\/|_|-|\b)(20(?:0\d|1\d|2\d|30))\b/gi),
  ];
  if (yearMatches.length > 0) {
    const years = yearMatches.map((m) => parseInt(m[1], 10)).filter((y) => y >= 2000 && y <= 2030);
    if (years.length > 0) {
      const maxYear = Math.max(...years);
      return { date: null, year: maxYear };
    }
  }

  return { date: null, year: null };
}

function isDocumentDownloadUrl(urlObj: URL, anchorLabel: string): boolean {
  const pathLower = urlObj.pathname.toLowerCase();
  const searchLower = urlObj.search.toLowerCase();

  if (/\.(pdf|docx?|xlsx?|rtf)$/i.test(pathLower)) return true;
  if (/\.(pdf|docx?)(?:&|$)/i.test(searchLower)) return true;
  if (
    pathLower.includes("/modules/file_storage/download.php") ||
    pathLower.includes("/e_download.php") ||
    pathLower.includes("/evt_file.php") ||
    pathLower.includes("/download_file") ||
    (pathLower.includes("download") && searchLower.includes("file="))
  ) {
    return true;
  }
  if (/\.(pdf|docx?|rtf)\b/i.test(anchorLabel) && (searchLower.includes("id=") || searchLower.includes("file="))) {
    return true;
  }
  return false;
}

function scoreSubpagePriority(
  urlStr: string,
  anchorText: string,
  focusMode: "legal" | "contacts" = "legal"
): number {
  const s = `${urlStr} ${anchorText}`.toLowerCase();

  // Ignorovať cudzie jazykové mutácie, galérie fotiek, kalendáre akcií a tlačové verzie
  if (/(\/en\/|\/de\/|\/hu\/|fotogaleri|galeria|kalendar|print=1|format=feed|rss=)/i.test(s)) {
    return -10;
  }

  if (focusMode === "contacts") {
    let cScore = 1;
    if (/(starost|primator|primátor|vedenie-obce|vedenie-mesta|organy-obce|orgány)/i.test(s)) {
      cScore += 120;
    }
    if (/(kontakt|kontakty|obecny-urad|obecný úrad|mestsky-urad|mestský úrad|urad)/i.test(s)) {
      cScore += 90;
    }
    if (/(samosprava|samospráva|prednosta|zamestnanc|o-obci|o-meste)/i.test(s)) {
      cScore += 60;
    }
    if (/(zmluv|faktur|objednav|vzn|nariaden|zapisnic)/i.test(s)) {
      cScore -= 20;
    }
    return cScore;
  }

  let score = 1;
  if (/(vzn|nariaden|smernic|zasad|poriad|statut|štatút)/i.test(s)) score += 30;
  if (/(povinne-zverejnovanie|uradna-tabula|úradná tabuľa|zmluv|faktur|objednav)/i.test(s)) score += 28;
  if (/(zapisnic|zápisnic|uznesen|zastupitel)/i.test(s)) score += 26;
  if (/(obstaravan|dokument|tlaciv|žiados|ziados)/i.test(s)) score += 24;
  if (/(gdpr|osobnyudaj|osobn[eé]\s*[uú]daje|ochrana\s*osobn|zodpovedn[aá]\s*osoba)/i.test(s)) score += 25;
  if (/(samosprava|obecny-urad|obecný úrad|urad|kontrolor|kontrolór|rozpocet|rozpočet)/i.test(s)) score += 18;
  if (/(byty|nájom|najom|pohrebisk|cintorin|cintorín|odpad|zberny|povodn|civilna|socialn)/i.test(s)) score += 20;
  if (/(seniori|slabozrak|pristupnost|prístupnosť|mapa-webu|mapa-stranok)/i.test(s)) score += 15;

  // Mierne nižšia priorita pre jednotlivé detailné podstránky zmlúv oproti hlavným sekciám, aby sme najprv prešli všetky hlavné sekcie
  if (/zml\d{4}-|\.html\?kshow=/i.test(urlStr)) {
    score = 12;
  }

  return score;
}

function isAllowedEcosystemHost(candidateHost: string, rootBaseDomain: string): boolean {
  const cleanCandidate = stripWww(candidateHost);
  if (cleanCandidate === rootBaseDomain || cleanCandidate.endsWith(`.${rootBaseDomain}`)) {
    return true;
  }
  // Povolené oficiálne externé moduly samosprávy priamo nalinkované z webu obce
  if (
    cleanCandidate.endsWith(".samospravaonline.sk") ||
    cleanCandidate.endsWith(".egov.sk") ||
    cleanCandidate.endsWith(".digitalnemesto.sk") ||
    cleanCandidate === "osobnyudaj.sk"
  ) {
    return true;
  }
  return false;
}

/**
 * Hĺbkovo prehľadá celé webové sídlo obce (vrátane podstránok, sitemapy, registrov a dokumentov)
 */
export async function crawlMunicipalWebsite(
  inputUrl: string,
  options?: {
    maxPages?: number;
    maxDocs?: number;
    focusMode?: "legal" | "contacts";
    timeBudgetMs?: number;
  }
): Promise<MunicipalCrawlResult> {
  const maxPages = options?.maxPages ?? 55;
  const maxDocs = options?.maxDocs ?? 500;
  const focusMode = options?.focusMode ?? "legal";
  const deadline = options?.timeBudgetMs ? Date.now() + options.timeBudgetMs : null;

  // Skúsime zadanú URL, prípadne s www. fallbackom
  const initialCheck = validatePublicTargetUrl(inputUrl);
  if (!initialCheck.valid) {
    return { rootUrl: inputUrl, rootDomain: "", reachable: false, pages: [], documents: [] };
  }

  let homeRes = await smartHttpGet(initialCheck.normalizedUrl, 8000);
  if (!homeRes) {
    const u = new URL(initialCheck.normalizedUrl);
    if (!u.hostname.startsWith("www.")) {
      homeRes = await smartHttpGet(`${u.protocol}//www.${u.hostname}${u.pathname}`, 8000);
    }
  }
  if (!homeRes) {
    const u = new URL(initialCheck.normalizedUrl);
    if (u.protocol === "https:") {
      homeRes = await smartHttpGet(`http://${u.hostname}${u.pathname}`, 8000);
    }
  }

  if (!homeRes) {
    return {
      rootUrl: initialCheck.normalizedUrl,
      rootDomain: "",
      reachable: false,
      pages: [],
      documents: [],
    };
  }

  const rootUrl = homeRes.finalUrl;
  const rootParsed = new URL(rootUrl);
  const rootBaseDomain = stripWww(rootParsed.hostname);

  const visitedPages = new Set<string>();
  const pages: DiscoveredPage[] = [];
  const docMap = new Map<string, DiscoveredDocumentLink>();
  const queue: { url: string; priority: number }[] = [];

  function enqueue(urlStr: string, priority: number) {
    const clean = urlStr.split("#")[0];
    if (visitedPages.has(clean)) return;
    if (priority < 0) return;
    const existing = queue.find((q) => q.url === clean);
    if (existing) {
      if (priority > existing.priority) existing.priority = priority;
    } else {
      queue.push({ url: clean, priority });
    }
  }

  function processHtmlPage(pageUrl: string, html: string) {
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? htmlToCleanText(titleMatch[1]).slice(0, 140) : pageUrl;
    const cleanText = htmlToCleanText(html);

    pages.push({
      url: pageUrl,
      title,
      html,
      text: cleanText,
    });

    // Extrahovanie všetkých <a href="..."> odkazov + okolitý kontext pre dátumy a názvy
    const anchorRe = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m: RegExpExecArray | null;

    while ((m = anchorRe.exec(html)) !== null) {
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
        resolved = new URL(rawHref, pageUrl);
      } catch {
        continue;
      }

      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      if (!isAllowedEcosystemHost(resolved.hostname, rootBaseDomain)) continue;

      const label = htmlToCleanText(m[2]).slice(0, 180);
      const ctxStart = Math.max(0, m.index - 140);
      const ctxEnd = Math.min(html.length, m.index + m[0].length + 160);
      const contextText = htmlToCleanText(html.slice(ctxStart, ctxEnd)).slice(0, 260);

      if (isDocumentDownloadUrl(resolved, label)) {
        if (!docMap.has(resolved.href) && docMap.size < maxDocs) {
          const { date, year } = inferDocumentDate(label, resolved.href, contextText);
          const effectiveLabel =
            label && !/^(stiahnuť|stiahnut|tu ku stiahnutiu|pdf|dokument|zobraziť|otvoriť)$/i.test(label)
              ? label
              : contextText.slice(0, 120) || decodeURIComponent(resolved.pathname.split("/").pop() || "dokument.pdf");

          docMap.set(resolved.href, {
            docUrl: resolved.href,
            label: effectiveLabel,
            contextText,
            foundOnPage: pageUrl,
            inferredDate: date,
            inferredYear: year,
          });
        }
      } else {
        // Nechceme hĺbkovo crawlovať celé osobnyudaj.sk mimo konkrétnej nalinkovanej stránky obce
        if (stripWww(resolved.hostname) === "osobnyudaj.sk" && pageUrl.includes("osobnyudaj.sk")) {
          continue;
        }
        const prio = scoreSubpagePriority(resolved.href, `${label} ${contextText}`, focusMode);
        enqueue(resolved.href, prio);
      }
    }
  }

  // Spracovanie úvodnej stránky
  visitedPages.add(rootUrl.split("#")[0]);
  const homeHtml = decodeHtmlBuffer(homeRes.buffer, homeRes.contentType);
  processHtmlPage(rootUrl, homeHtml);

  // Pokus o načítanie /sitemap.xml a Galileo /?mapa-webu=1&lang=sk pre 100% pokrytie sekcií
  const sitemapCandidates = [
    `${rootParsed.origin}/sitemap.xml`,
    `${rootParsed.origin}/?mapa-webu=1&lang=sk`,
  ];

  const sitemapResponses = await Promise.all(
    sitemapCandidates.map((u) => smartHttpGet(u, 4500))
  );

  for (const smRes of sitemapResponses) {
    if (!smRes) continue;
    const smText = decodeHtmlBuffer(smRes.buffer, smRes.contentType);
    if (smText.includes("<loc>")) {
      const locMatches = [...smText.matchAll(/<loc>([\s\S]*?)<\/loc>/gi)];
      for (const lm of locMatches.slice(0, 150)) {
        const locUrl = decodeHtmlEntities(lm[1]).trim();
        try {
          const parsedLoc = new URL(locUrl);
          if (isAllowedEcosystemHost(parsedLoc.hostname, rootBaseDomain)) {
            enqueue(parsedLoc.href, scoreSubpagePriority(parsedLoc.href, "", focusMode));
          }
        } catch {
          // ignore
        }
      }
    } else if (smRes.contentType.includes("html")) {
      visitedPages.add(smRes.finalUrl.split("#")[0]);
      processHtmlPage(smRes.finalUrl, smText);
    }
  }

  // BFS prechádzanie prioritného frontu po paralelných dávkach (8 stránok naraz)
  const CONCURRENCY = 8;
  while (queue.length > 0 && pages.length < maxPages) {
    if (deadline && Date.now() >= deadline) break;
    queue.sort((a, b) => b.priority - a.priority);
    queue.sort((a, b) => b.priority - a.priority);
    const remainingSlots = maxPages - pages.length;
    const batch = queue.splice(0, Math.min(CONCURRENCY, remainingSlots));

    for (const b of batch) {
      visitedPages.add(b.url);
    }

    const fetchedBatch = await Promise.all(
      batch.map(async (item) => {
        const r = await smartHttpGet(item.url, 6000);
        return { requestedUrl: item.url, res: r };
      })
    );

    for (const { requestedUrl, res } of fetchedBatch) {
      if (!res) continue;
      const ct = res.contentType.toLowerCase();
      // Ak sa z odkazu bez .pdf prípony vykľulo priame PDF!
      if (ct.includes("application/pdf") || res.buffer.slice(0, 5).toString("latin1") === "%PDF-") {
        if (!docMap.has(res.finalUrl) && docMap.size < maxDocs) {
          const { date, year } = inferDocumentDate("", res.finalUrl, "");
          docMap.set(res.finalUrl, {
            docUrl: res.finalUrl,
            label: decodeURIComponent(new URL(res.finalUrl).pathname.split("/").pop() || "dokument.pdf"),
            contextText: "",
            foundOnPage: requestedUrl,
            inferredDate: date,
            inferredYear: year,
          });
        }
        continue;
      }

      if (ct.includes("html") || ct === "") {
        const html = decodeHtmlBuffer(res.buffer, res.contentType);
        processHtmlPage(res.finalUrl, html);
      }
    }
  }

  return {
    rootUrl,
    rootDomain: rootBaseDomain,
    reachable: true,
    pages,
    documents: Array.from(docMap.values()),
  };
}
