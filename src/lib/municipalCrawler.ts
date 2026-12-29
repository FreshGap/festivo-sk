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
  remainingQueue?: { url: string; priority: number }[];
  throttledByTargetServer?: boolean;
  failedRequestsCount?: number;
}

export function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&#(\d+);/g, (_, n: string) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCharCode(code)
        : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => {
      const code = parseInt(h, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCharCode(code)
        : " ";
    })
    .replace(/&commat;/gi, "@")
    .replace(/&period;/gi, ".")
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

const TRACKING_QUERY_PARAMS = new Set([
  "fbclid",
  "gclid",
  "yclid",
  "mc_cid",
  "mc_eid",
]);

/**
 * Kanonizácia URL: odstráni fragment, tracking parametre a zjednotí koncovú lomku.
 */
export function canonicalizeUrl(rawUrl: string): string {
  const withoutHash = rawUrl.split("#")[0].trim();
  if (!withoutHash) return "";
  try {
    const parsed = new URL(withoutHash);
    const toDelete: string[] = [];
    parsed.searchParams.forEach((_val, key) => {
      const lowerKey = key.toLowerCase();
      if (lowerKey.startsWith("utm_") || TRACKING_QUERY_PARAMS.has(lowerKey)) {
        toDelete.push(key);
      }
    });
    for (const k of toDelete) {
      parsed.searchParams.delete(k);
    }
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
      parsed.pathname = parsed.pathname.replace(/\/+$/, "");
      if (!parsed.pathname) parsed.pathname = "/";
    }
    return parsed.href;
  } catch {
    return withoutHash;
  }
}

/**
 * Zjednotí protokol a hostname podľa kanonickej root URL obce, ak ide o rovnakú doménu.
 */
function alignWithCanonicalRoot(resolved: URL, rootParsed: URL, rootBaseDomain: string): URL {
  if (stripWww(resolved.hostname) === rootBaseDomain) {
    resolved.protocol = rootParsed.protocol;
    resolved.hostname = rootParsed.hostname;
  }
  return resolved;
}

const keepAliveHttpAgent = new http.Agent({
  keepAlive: true,
  maxSockets: 10,
  keepAliveMsecs: 15000,
});
const keepAliveHttpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 10,
  keepAliveMsecs: 15000,
  rejectUnauthorized: false,
});

const NON_DOCUMENT_BINARY_EXT_RE =
  /\.(mp3|m4a|wma|wav|ogg|flac|aac|mp4|m4v|mov|avi|wmv|mkv|webm|jpg|jpeg|png|gif|webp|bmp|svg|ico|tif|tiff|zip|rar|7z|tar|gz|bz2|exe|msi|apk|dmg|iso|css|js|mjs|map|woff|woff2|ttf|eot|otf)$/i;

function isNonDocumentBinaryUrl(urlObj: URL): boolean {
  const pathLower = urlObj.pathname.toLowerCase();
  if (pathLower.includes("/evt_image.php")) return true;
  return NON_DOCUMENT_BINARY_EXT_RE.test(pathLower);
}

type CookieJar = Map<string, Map<string, string>>;

interface DetailedFetchOutcome {
  res: FetchedResource | null;
  status: number;
  rateLimited: boolean;
  retryAfterMs: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function storeResponseCookies(
  jar: CookieJar | undefined,
  hostname: string,
  setCookieHeader: string | string[] | undefined
): void {
  if (!jar || !setCookieHeader) return;
  const hostKey = stripWww(hostname);
  let domainCookies = jar.get(hostKey);
  if (!domainCookies) {
    domainCookies = new Map<string, string>();
    jar.set(hostKey, domainCookies);
  }
  const lines = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  for (const line of lines) {
    const firstPart = line.split(";")[0]?.trim();
    if (!firstPart) continue;
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx <= 0) continue;
    const name = firstPart.slice(0, eqIdx).trim();
    const val = firstPart.slice(eqIdx + 1).trim();
    if (name) {
      domainCookies.set(name, val);
    }
  }
}

function getCookieHeader(jar: CookieJar | undefined, hostname: string): string | undefined {
  if (!jar) return undefined;
  const domainCookies = jar.get(stripWww(hostname));
  if (!domainCookies || domainCookies.size === 0) return undefined;
  return Array.from(domainCookies.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function parseRetryAfterMs(headerVal: string | string[] | undefined, attemptIndex: number): number {
  const raw = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  if (raw) {
    const secs = Number(String(raw).trim());
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.min(8000, Math.max(1500, Math.round(secs * 1000)));
    }
  }
  return attemptIndex === 0 ? 1800 : 3200;
}

/**
 * Detailný SSRF-safe HTTP/HTTPS fetcher s podporou per-crawl CookieJar (Laravel/ModernéObce session),
 * Retry-After backoff, čítania 404 tela (napr. robots.txt) a spoľahlivého rozpoznania rate-limitu (429/503/403).
 */
function smartHttpGetDetailed(
  rawUrl: string,
  options?: {
    timeoutMs?: number;
    maxBytes?: number;
    redirectsLeft?: number;
    retries?: number;
    allowErrorBody?: boolean;
    cookieJar?: CookieJar;
    attemptIndex?: number;
  }
): Promise<DetailedFetchOutcome> {
  const timeoutMs = options?.timeoutMs ?? 7500;
  const maxBytes = options?.maxBytes ?? 8 * 1024 * 1024;
  const redirectsLeft = options?.redirectsLeft ?? 6;
  const retries = options?.retries ?? 1;
  const allowErrorBody = options?.allowErrorBody ?? false;
  const cookieJar = options?.cookieJar;
  const attemptIndex = options?.attemptIndex ?? 0;

  return new Promise((resolve) => {
    if (redirectsLeft <= 0) {
      return resolve({ res: null, status: 0, rateLimited: false, retryAfterMs: 0 });
    }

    const check = validatePublicTargetUrl(rawUrl);
    if (!check.valid) {
      return resolve({ res: null, status: 0, rateLimited: false, retryAfterMs: 0 });
    }

    const targetUrl = check.normalizedUrl;
    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch {
      return resolve({ res: null, status: 0, rateLimited: false, retryAfterMs: 0 });
    }

    let settled = false;
    const retryOrFail = (status: number, rateLimited: boolean, retryAfterMs: number) => {
      if (settled) return;
      settled = true;
      if (retries > 0) {
        const waitMs = rateLimited ? Math.max(1500, retryAfterMs) : 1200;
        setTimeout(() => {
          resolve(
            smartHttpGetDetailed(targetUrl, {
              timeoutMs,
              maxBytes,
              redirectsLeft,
              retries: retries - 1,
              allowErrorBody,
              cookieJar,
              attemptIndex: attemptIndex + 1,
            })
          );
        }, waitMs);
      } else {
        resolve({ res: null, status, rateLimited, retryAfterMs });
      }
    };
    const finish = (outcome: DetailedFetchOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    const headers: Record<string, string> = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,application/pdf,*/*;q=0.8",
      "Accept-Language": "sk-SK,sk;q=0.9,cs;q=0.8,en;q=0.6",
      "Accept-Encoding": "gzip, deflate, br",
      Connection: "keep-alive",
      "Sec-Fetch-Dest": "document",
      "Sec-Fetch-Mode": "navigate",
      "Sec-Fetch-Site": "none",
      "Upgrade-Insecure-Requests": "1",
    };
    const cookieHeader = getCookieHeader(cookieJar, parsed.hostname);
    if (cookieHeader) {
      headers.Cookie = cookieHeader;
    }

    const lib = parsed.protocol === "https:" ? https : http;
    const req = lib.get(
      targetUrl,
      {
        agent: parsed.protocol === "https:" ? keepAliveHttpsAgent : keepAliveHttpAgent,
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode || 0;
        storeResponseCookies(cookieJar, parsed.hostname, res.headers["set-cookie"]);

        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          try {
            const nextHref = new URL(decodeHtmlEntities(res.headers.location), targetUrl).href;
            settled = true;
            resolve(
              smartHttpGetDetailed(nextHref, {
                timeoutMs,
                maxBytes,
                redirectsLeft: redirectsLeft - 1,
                retries,
                allowErrorBody,
                cookieJar,
                attemptIndex,
              })
            );
          } catch {
            finish({ res: null, status, rateLimited: false, retryAfterMs: 0 });
          }
          return;
        }

        if (status === 429 || status === 502 || status === 503 || status === 504 || status === 408) {
          const retryAfterMs = parseRetryAfterMs(res.headers["retry-after"], attemptIndex);
          res.resume();
          retryOrFail(status, status === 429 || status === 503, retryAfterMs);
          return;
        }

        if (status >= 400 && status < 500) {
          if (allowErrorBody) {
            const errChunks: Buffer[] = [];
            let errTotal = 0;
            let errAborted = false;
            res.on("data", (chunk: Buffer) => {
              errTotal += chunk.length;
              if (errTotal > maxBytes) {
                errAborted = true;
                req.destroy();
                finish({ res: null, status, rateLimited: status === 403, retryAfterMs: 0 });
                return;
              }
              errChunks.push(chunk);
            });
            res.on("end", () => {
              if (errAborted) return;
              let buf: Buffer = Buffer.concat(errChunks);
              const enc = (res.headers["content-encoding"] || "").toLowerCase();
              try {
                if (enc.includes("br")) buf = Buffer.from(zlib.brotliDecompressSync(buf));
                else if (enc.includes("gzip")) buf = Buffer.from(zlib.gunzipSync(buf));
                else if (enc.includes("deflate")) buf = Buffer.from(zlib.inflateSync(buf));
              } catch {
                // keep raw buffer
              }
              finish({
                res: {
                  finalUrl: targetUrl,
                  status,
                  contentType: String(res.headers["content-type"] || ""),
                  contentDisposition: String(res.headers["content-disposition"] || ""),
                  buffer: buf,
                },
                status,
                rateLimited: false,
                retryAfterMs: 0,
              });
            });
            res.on("error", () =>
              finish({ res: null, status, rateLimited: false, retryAfterMs: 0 })
            );
            return;
          }
          res.resume();
          finish({
            res: null,
            status,
            rateLimited: status === 403 && retries === 0,
            retryAfterMs: 0,
          });
          return;
        }

        if (status < 200 || status >= 400) {
          res.resume();
          finish({ res: null, status, rateLimited: false, retryAfterMs: 0 });
          return;
        }

        // Okamžité odmietnutie nadmerných alebo multimediálnych súborov podľa hlavičiek (0 KB prenesených dát)
        const contentLength = Number(res.headers["content-length"] || 0);
        if (contentLength > maxBytes) {
          res.destroy();
          finish({ res: null, status, rateLimited: false, retryAfterMs: 0 });
          return;
        }
        const rawCt = String(res.headers["content-type"] || "").toLowerCase();
        if (
          rawCt.startsWith("audio/") ||
          rawCt.startsWith("video/") ||
          rawCt.startsWith("image/") ||
          rawCt.startsWith("font/") ||
          rawCt.startsWith("text/css") ||
          rawCt.startsWith("application/javascript") ||
          rawCt.startsWith("application/zip") ||
          rawCt.startsWith("application/x-rar") ||
          rawCt.startsWith("application/x-7z")
        ) {
          res.destroy();
          finish({ res: null, status, rateLimited: false, retryAfterMs: 0 });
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
            finish({ res: null, status, rateLimited: false, retryAfterMs: 0 });
            return;
          }
          chunks.push(chunk);
        });

        res.on("end", () => {
          if (aborted) return;
          let buf: Buffer = Buffer.concat(chunks);
          const enc = (res.headers["content-encoding"] || "").toLowerCase();
          try {
            if (enc.includes("br")) {
              buf = Buffer.from(zlib.brotliDecompressSync(buf));
            } else if (enc.includes("gzip")) {
              buf = Buffer.from(zlib.gunzipSync(buf));
            } else if (enc.includes("deflate")) {
              buf = Buffer.from(zlib.inflateSync(buf));
            }
          } catch {
            // keep raw buffer if decompression fails
          }

          finish({
            res: {
              finalUrl: targetUrl,
              status,
              contentType: String(res.headers["content-type"] || ""),
              contentDisposition: String(res.headers["content-disposition"] || ""),
              buffer: buf,
            },
            status,
            rateLimited: false,
            retryAfterMs: 0,
          });
        });

        res.on("error", () => retryOrFail(0, false, 1200));
      }
    );

    req.on("error", () => retryOrFail(0, false, 1200));
    req.on("timeout", () => {
      req.destroy();
      retryOrFail(0, false, 1200);
    });
  });
}

/**
 * Odolný SSRF-safe HTTP/HTTPS fetcher, ktorý zvláda presmerovania, kompresiu (gzip/deflate/br),
 * persistentné Keep-Alive spojenia, neúplné SSL reťazce obecných webov aj backoff pri 429/502/503/504 alebo timeoute.
 */
export async function smartHttpGet(
  rawUrl: string,
  timeoutMs = 7500,
  maxBytes = 8 * 1024 * 1024,
  redirectsLeft = 6,
  retries = 1
): Promise<FetchedResource | null> {
  const outcome = await smartHttpGetDetailed(rawUrl, {
    timeoutMs,
    maxBytes,
    redirectsLeft,
    retries,
  });
  return outcome.res;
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

  // 3. Číslo zmluvy / VZN / dokumentu s rokom (napr. VZN 99/2024_o, ZML.2014/..., /2019/, zml2018-...)
  const yearMatches = [
    ...combined.matchAll(/(?:\/|zml\.?|vzn\s*č?\.?\s*\d+\/|_|-|(?<!\d))(20(?:0\d|1\d|2\d|30))(?!\d)/gi),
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

function extractCmsItemId(urlStr: string): number {
  const m =
    urlStr.match(/\/zverejnovanie\/detail\/(\d+)(?:\/|$)/i) ||
    urlStr.match(/\/novinka\/(\d+)(?:\/|$)/i) ||
    urlStr.match(/-(\d+)\.html(?:$|\?)/i);
  return m ? parseInt(m[1], 10) : 0;
}

function compareQueueItems(
  a: { url: string; priority: number },
  b: { url: string; priority: number }
): number {
  if (b.priority !== a.priority) return b.priority - a.priority;
  const idDiff = extractCmsItemId(b.url) - extractCmsItemId(a.url);
  if (idDiff !== 0) return idDiff;
  return a.url.localeCompare(b.url);
}

function scoreSubpagePriority(
  urlStr: string,
  anchorText: string,
  focusMode: "legal" | "compliance" | "contacts" = "legal"
): number {
  const urlLower = urlStr.toLowerCase();
  const s = `${urlStr} ${anchorText}`.toLowerCase();

  // Ignorovať cudzie jazykové mutácie, prepínače jazykov, galérie fotiek, vyhľadávanie, ankety, smútočné oznamy, filtračné pasce externých registrov a technické endpointy
  if (
    /(\/settings\/language\/|\/en\/|\/de\/|\/hu\/|\/pl\/|\/fr\/|\/es\/|\/ru\/|\/it\/|\/uk\/|\/zh-|lang=en|lang=de|lang=hu|fotogaleri|galeria|kalendar|print=1|format=feed|rss=|\/rss|\/feed\/|\/vyhladavanie|\/search|\/ankety|smutocne-oznamy|prehlasenie-o-cookies|\/cookies|\/podujatia|kalendar-podujati|\/login|\/prihlasenie|\/registracia|\/wp-json\/|\/wp-login|\/static_pages\/index(?:$|\?)|potvrdenie_tlac\.php|[?&](?:orderby|sorting|rowsperpage_filter|prfilter|dodfilter|objfilter|cislofilter|mesiac_filter|rok_filter)=|&pg=[^&]*&pg=)/i.test(
      urlLower
    ) ||
    /(fotogaleri|galeria|kalendar podujati|print=1|format=feed)/i.test(anchorText.toLowerCase())
  ) {
    return -10;
  }

  try {
    if (isNonDocumentBinaryUrl(new URL(urlStr))) {
      return -10;
    }
  } catch {
    // ignore malformed url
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

  // Zistenie čísla stránkovania (napr. /zverejnovanie/1312/zmluvy/2 alebo ?page=3)
  let pageNum = 1;
  const queryPageMatch = urlLower.match(/[?&](?:page|p|strana)=(\d+)/);
  const pathPageMatch = urlLower.match(/\/(?:zverejnovanie|novinky)\/\d+\/[^/?#]+\/(\d+)(?:$|\?)/);
  if (queryPageMatch) {
    pageNum = parseInt(queryPageMatch[1], 10);
  } else if (pathPageMatch) {
    pageNum = parseInt(pathPageMatch[1], 10);
  }

  if (focusMode === "compliance") {
    const isDetailZverComp = /\/zverejnovanie\/detail\//i.test(urlLower);
    const isDetailNovinkaComp = /\/novinka\//i.test(urlLower);
    const isHtmlDetailComp = /-\d+\.html(?:$|\?)/i.test(urlLower) || /zml\d{4}-|\.html\?kshow=/i.test(urlLower);
    const isAnyDetailComp = isDetailZverComp || isDetailNovinkaComp || isHtmlDetailComp;

    // 1. GDPR / DPO & Prístupnosť — absolútna priorita
    if (/(ochrana-osobnych-udajov|gdpr|osobnyudaj|vyhlasenie-o-pristupnosti|pristupnost|slabozrak)/i.test(urlLower)) {
      return 118;
    }

    // 2. Detailové podstránky (predpisy / VZN / strategické plány vs. individuálne zmluvy/faktúry/pozvánky)
    if (isAnyDetailComp) {
      if (
        /(?:^|\/)(?:zmluv|objednav|faktur|pozvanka|zapisnic)/i.test(urlLower) ||
        /\b(?:zamer|zámer|kupna zmluva|najomna zmluva|zmluva o dielo|pozvanka|pozvánka)\b/i.test(s)
      ) {
        return 10;
      }
      if (
        /(vzn|nariaden|smernic|zasad|zásad|poriadok|statut|štatút|phsr|program-hospodarskeho|komunitny-plan|kpss|povodn|poziarn|registratur|uctovn|inventariz|financn|odmenovan|staznost|protispolocensk|pristupnost)/i.test(
          s
        )
      ) {
        return /(navrh|návrh)/i.test(s) ? 58 : 90;
      }
      return 12;
    }

    // 3. Hlavné zoznamy a sekcie predpisov, VZN, smerníc a strategických plánov
    if (
      /(vseobecne-zavazne-nariadenia|(?:^|\/)vzn(?:\/|$|\?)|predpis|smernic|statut|štatút|rokovaci|zasady|zásady|phsr|program-hospodarskeho|program-rozvoja|komunitny-plan|kpss|povodn|poziarn|obecne-dokumenty|\/dokumenty)/i.test(
        urlLower
      )
    ) {
      if (pageNum > 1) {
        return pageNum <= 8 ? 112 : 25;
      }
      return 116;
    }

    // 4. Hlavné sekcie povinného zverejňovania (stačí 1. strana registra)
    if (/(uradna-tabula|zverejnovanie|povinne-zverejnovanie|zmluv|faktur|objednav|obstaravan|kontrolor)/i.test(urlLower)) {
      if (pageNum > 1) {
        if (/(zmluv|faktur|objednav|zapisnic|uradna-tabula)/i.test(urlLower)) {
          return 10;
        }
        return pageNum <= 5 ? 60 : 12;
      }
      return 98;
    }

    // 5. Ostatné sekcie samosprávy
    if (/(samosprava|obecny-urad|urad|byty|pohrebisk|cintorin|odpad|socialn)/i.test(urlLower)) {
      return 65;
    }

    return 15;
  }

  const inferred = inferDocumentDate(anchorText, urlStr, "");
  const isExplicitPre2018 =
    (inferred.date && inferred.date.getUTCFullYear() < 2018) ||
    (inferred.year !== null && inferred.year < 2018);

  const isDetailZver = /\/zverejnovanie\/detail\//i.test(urlLower);
  const isDetailNovinka = /\/novinka\//i.test(urlLower);
  const isLegacyDetail = /zml\d{4}-|\.html\?kshow=/i.test(urlLower);
  const isNumberedHtmlDetail = /-\d+\.html(?:$|\?)/i.test(urlLower);

  // 2-úrovňové detailové stránky (obsahujú PDF prílohy)
  if (isDetailZver) {
    if (isExplicitPre2018) {
      return /(zmluv|najom|nájom|kupn|kúpn|darovac|vzn)/i.test(s) ? 24 : 10;
    }
    if (/(zmluv|najom|nájom|kupn|kúpn|darovac|vzn|uznesen|zapisnic|zápisnic|predaj|prenajom|prenájom)/i.test(s)) {
      return 65;
    }
    return 54;
  }

  if (isDetailNovinka) {
    if (isExplicitPre2018) {
      if (/(zapisnic|zápisnic|uznesen|zmluv)/i.test(s) && !/(pozvanka|pozvánka)/i.test(s)) {
        return 24;
      }
      return 5;
    }
    if (/(zapisnic|zápisnic|uznesen)/i.test(s) && !/(pozvanka|pozvánka)/i.test(s)) {
      return 66;
    }
    if (/(vzn|nariaden|zmluv|najom|nájom|zamer|zámer|prevod|dlzn|dlžn|rozpocet|rozpočet|kontrol)/i.test(s)) {
      if (/(pozvanka|pozvánka)/i.test(s)) {
        return 18;
      }
      return 58;
    }
    if (/(pozvanka|pozvánka)/i.test(s)) {
      return 18;
    }
    return 8;
  }

  if (isLegacyDetail) {
    return 12;
  }

  // Galileo / WEBYGROUP detailové .html stránky s číselným ID (neobsahujú zoznam hubu)
  if (isNumberedHtmlDetail) {
    if (isExplicitPre2018) {
      return 20;
    }
    if (/(zmluv|najom|nájom|kupn|kúpn|zapisnic|zápisnic|uznesen|vzn)/i.test(s)) {
      return 48;
    }
    return 32;
  }

  // Stránkovanie hlavných zoznamov (napr. /zverejnovanie/1312/zmluvy/2..8)
  if (pageNum > 1) {
    if (/faktur/i.test(urlLower)) {
      return pageNum <= 2 ? 68 : 8;
    }
    if (/(zmluv|vzn|nariaden|zapisnic|uznesen|uradna-tabula|objednav|predaj|prenajom|dokument)/i.test(urlLower)) {
      if (pageNum <= 8) return 74;
      if (pageNum <= 15) return 35;
      return 10;
    }
    if (pageNum <= 5) {
      return 44;
    }
    return 10;
  }

  // Hlavné zoznamy a sekcie (Hubs) — GDPR/DPO má absolútnu prioritu č. 1!
  let score = 1;

  if (/(ochrana-osobnych-udajov|gdpr|osobnyudaj|osobn[eé]\s*[uú]daje|ochrana\s*osobn|zodpovedn[aá]\s*osoba)/i.test(s)) {
    return 115;
  }

  if (
    /(?:zverejnovanie|povinne-zverejnovanie).*?(?:zmluv|vzn|nariaden|objednav|faktur)/i.test(urlLower) ||
    /uradna-tabula|zapisnic/i.test(urlLower) ||
    /\/\d+\/zverejnovanie(?:\/|$)/i.test(urlLower)
  ) {
    score = Math.max(score, 105);
  } else if (
    /(^|\/)(?:zverejnovanie|povinne-zverejnovanie)(?:\/|$)/i.test(urlLower)
  ) {
    score = Math.max(score, 90);
  }

  if (/(zmluv|faktur|objednav|vzn|nariaden|zapisnic|zápisnic|uznesen|phsr|program-hospodarskeho|rozpocet|rozpočet)/i.test(s)) {
    score = Math.max(score, 75);
  } else if (/(smernic|zasad|poriad|statut|štatút|zastupitel|kontrolor|kontrolór)/i.test(s)) {
    score = Math.max(score, 62);
  } else if (/(obstaravan|dokument|tlaciv|žiados|ziados|predaj|prenajom|prenájom|majetk)/i.test(s)) {
    score = Math.max(score, 52);
  } else if (/(samosprava|obecny-urad|obecný úrad|urad|byty|nájom|najom|pohrebisk|cintorin|cintorín|odpad|zberny|povodn|civilna|socialn|seniori|slabozrak|pristupnost|prístupnosť|mapa-webu|mapa-stranok)/i.test(s)) {
    score = Math.max(score, 32);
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
    cleanCandidate === "moderneobce.sk" ||
    cleanCandidate.endsWith(".moderneobce.sk") ||
    cleanCandidate.endsWith(".webyportal.sk") ||
    cleanCandidate.endsWith(".galileo.sk") ||
    cleanCandidate.endsWith(".obecneweb.sk") ||
    cleanCandidate.endsWith(".samospravaonline.sk") ||
    cleanCandidate.endsWith(".egov.sk") ||
    cleanCandidate.endsWith(".digitalnemesto.sk") ||
    cleanCandidate === "osobnyudaj.sk"
  ) {
    return true;
  }
  return false;
}

function isLikelyDuplicateHtml(a: string, b: string): boolean {
  const ca = htmlToCleanText(a);
  const cb = htmlToCleanText(b);
  return Math.abs(ca.length - cb.length) < 200 && ca.slice(0, 400) === cb.slice(0, 400);
}

/**
 * Hĺbkovo prehľadá celé webové sídlo obce (vrátane podstránok, robots.txt, sitemapy, registrov a dokumentov)
 * s izolovaným CookieJar, polite pacing, re-queue zlyhaných URL a circuit-breakerom pri rate-limite.
 */
export async function crawlMunicipalWebsite(
  inputUrl: string,
  options?: {
    maxPages?: number;
    maxDocs?: number;
    focusMode?: "legal" | "compliance" | "contacts";
    timeBudgetMs?: number;
    concurrency?: number;
  }
): Promise<MunicipalCrawlResult> {
  const maxPages = options?.maxPages ?? 55;
  const maxDocs = options?.maxDocs ?? 500;
  const focusMode = options?.focusMode ?? "legal";
  const initialConcurrency = options?.concurrency ?? 3;
  const deadline = options?.timeBudgetMs ? Date.now() + options.timeBudgetMs : null;
  const cookieJar: CookieJar = new Map();

  // Skúsime zadanú URL, prípadne s www. fallbackom
  const initialCheck = validatePublicTargetUrl(inputUrl);
  if (!initialCheck.valid) {
    return {
      rootUrl: inputUrl,
      rootDomain: "",
      reachable: false,
      pages: [],
      documents: [],
      remainingQueue: [],
      throttledByTargetServer: false,
      failedRequestsCount: 0,
    };
  }

  let homeRes = (
    await smartHttpGetDetailed(initialCheck.normalizedUrl, { timeoutMs: 8000, cookieJar })
  ).res;
  if (!homeRes) {
    const u = new URL(initialCheck.normalizedUrl);
    if (!u.hostname.startsWith("www.")) {
      homeRes = (
        await smartHttpGetDetailed(`${u.protocol}//www.${u.hostname}${u.pathname}`, {
          timeoutMs: 8000,
          cookieJar,
        })
      ).res;
    }
  }
  if (!homeRes) {
    const u = new URL(initialCheck.normalizedUrl);
    if (u.protocol === "https:") {
      homeRes = (
        await smartHttpGetDetailed(`http://${u.hostname}${u.pathname}`, {
          timeoutMs: 8000,
          cookieJar,
        })
      ).res;
    }
  }

  if (!homeRes) {
    return {
      rootUrl: initialCheck.normalizedUrl,
      rootDomain: "",
      reachable: false,
      pages: [],
      documents: [],
      remainingQueue: [],
      throttledByTargetServer: false,
      failedRequestsCount: 0,
    };
  }

  const rootUrl = canonicalizeUrl(homeRes.finalUrl);
  const rootParsed = new URL(rootUrl);
  const rootBaseDomain = stripWww(rootParsed.hostname);

  const visitedPages = new Set<string>();
  const inFlightUrls = new Set<string>();
  const processedPageUrls = new Set<string>();
  const pages: DiscoveredPage[] = [];
  const docMap = new Map<string, DiscoveredDocumentLink>();
  const queue: { url: string; priority: number }[] = [];

  function enqueue(urlStr: string, priority: number) {
    const clean = canonicalizeUrl(urlStr);
    if (!clean || visitedPages.has(clean) || inFlightUrls.has(clean)) return;
    if (priority < 0) return;
    const existing = queue.find((q) => q.url === clean);
    if (existing) {
      if (priority > existing.priority) existing.priority = priority;
    } else {
      queue.push({ url: clean, priority });
    }
  }

  function processHtmlPage(pageUrl: string, html: string) {
    const canonicalPageUrl = canonicalizeUrl(pageUrl);
    if (processedPageUrls.has(canonicalPageUrl)) return;
    processedPageUrls.add(canonicalPageUrl);
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? htmlToCleanText(titleMatch[1]).slice(0, 140) : canonicalPageUrl;
    const cleanText = htmlToCleanText(html);

    pages.push({
      url: canonicalPageUrl,
      title,
      html,
      text: cleanText,
    });

    // Extrahovanie všetkých <a href="..."> odkazov + okolitý kontext pre dátumy a názvy
    const anchorRe = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const paginationMaxByBase = new Map<string, number>();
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
        resolved = new URL(rawHref, canonicalPageUrl);
      } catch {
        continue;
      }

      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      if (!isAllowedEcosystemHost(resolved.hostname, rootBaseDomain)) continue;
      alignWithCanonicalRoot(resolved, rootParsed, rootBaseDomain);

      // Okamžité preskočenie audio/video/obrázkov/archívov (napr. zvukové prílohy .mp3/.wma/.m4a)
      if (isNonDocumentBinaryUrl(resolved)) continue;

      const label = htmlToCleanText(m[2]).slice(0, 180);
      const ctxStart = Math.max(0, m.index - 140);
      const ctxEnd = Math.min(html.length, m.index + m[0].length + 160);
      const contextText = htmlToCleanText(html.slice(ctxStart, ctxEnd)).slice(0, 260);

      if (isDocumentDownloadUrl(resolved, label)) {
        const canonicalDocUrl = canonicalizeUrl(resolved.href);
        if (!docMap.has(canonicalDocUrl) && docMap.size < maxDocs) {
          const { date, year } = inferDocumentDate(label, canonicalDocUrl, contextText);
          const effectiveLabel =
            label && !/^(stiahnuť|stiahnut|tu ku stiahnutiu|pdf|dokument|zobraziť|otvoriť)$/i.test(label)
              ? label
              : contextText.slice(0, 120) ||
                decodeURIComponent(resolved.pathname.split("/").pop() || "dokument.pdf");

          docMap.set(canonicalDocUrl, {
            docUrl: canonicalDocUrl,
            label: effectiveLabel,
            contextText,
            foundOnPage: canonicalPageUrl,
            inferredDate: date,
            inferredYear: year,
          });
        }
      } else {
        // Nechceme hĺbkovo crawlovať celé osobnyudaj.sk mimo konkrétnej nalinkovanej stránky obce
        if (stripWww(resolved.hostname) === "osobnyudaj.sk" && canonicalPageUrl.includes("osobnyudaj.sk")) {
          continue;
        }
        const canonicalSubUrl = canonicalizeUrl(resolved.href);
        const prio = scoreSubpagePriority(canonicalSubUrl, `${label} ${contextText}`, focusMode);
        enqueue(canonicalSubUrl, prio);

        if ((focusMode === "legal" || focusMode === "compliance") && maxPages > 30) {
          const pagMatch = canonicalSubUrl.match(
            /^(https?:\/\/[^/]+\/(?:zverejnovanie|novinky)\/\d+\/[^/?#]+)\/(\d+)$/i
          );
          if (pagMatch) {
            const baseSectionUrl = pagMatch[1];
            const pageNum = parseInt(pagMatch[2], 10);
            const prevMax = paginationMaxByBase.get(baseSectionUrl) || 0;
            if (pageNum > prevMax) {
              paginationMaxByBase.set(baseSectionUrl, pageNum);
            }
          }
        }
      }
    }

    // Expanzia skrytých strán paginácie (napr. ModernéObce.sk zobrazí len /2, /3 a /34)
    if ((focusMode === "legal" || focusMode === "compliance") && maxPages > 30) {
      paginationMaxByBase.forEach((maxDetected, baseSectionUrl) => {
        if (focusMode === "compliance") {
          // V režime compliance expandujeme iba sekcie VZN / predpisov / smerníc / dokumentov
          if (!/(vzn|nariaden|predpis|smernic|dokument)/i.test(baseSectionUrl)) {
            return;
          }
        }
        if (maxDetected >= 4) {
          const cap = /faktur/i.test(baseSectionUrl) ? 2 : 8;
          const upper = Math.min(maxDetected, cap);
          for (let p = 2; p <= upper; p++) {
            const pageUrlCandidate = `${baseSectionUrl}/${p}`;
            enqueue(pageUrlCandidate, scoreSubpagePriority(pageUrlCandidate, "", focusMode));
          }
        }
      });
    }
  }

  // Spracovanie úvodnej stránky
  visitedPages.add(rootUrl);
  const homeHtml = decodeHtmlBuffer(homeRes.buffer, homeRes.contentType);
  processHtmlPage(rootUrl, homeHtml);

  // Šetrné čítanie robots.txt (vrátane HTTP 404 tela na Laravel/ModernéObce.sk) a cielených máp webu
  if (focusMode !== "contacts" && maxPages > 12) {
    const robotsOutcome = await smartHttpGetDetailed(`${rootParsed.origin}/robots.txt`, {
      timeoutMs: 4000,
      maxBytes: 256 * 1024,
      redirectsLeft: 3,
      retries: 0,
      allowErrorBody: true,
      cookieJar,
    });
    const robotsSitemaps: string[] = [];
    if (robotsOutcome.res) {
      const robotsText = decodeHtmlBuffer(robotsOutcome.res.buffer, robotsOutcome.res.contentType);
      const smLineRe = /^Sitemap:\s*(https?:\/\/\S+)/gim;
      let rm: RegExpExecArray | null;
      while ((rm = smLineRe.exec(robotsText)) !== null) {
        const smHref = rm[1].trim();
        try {
          const smParsed = new URL(smHref, rootParsed.origin);
          if (isAllowedEcosystemHost(smParsed.hostname, rootBaseDomain)) {
            alignWithCanonicalRoot(smParsed, rootParsed, rootBaseDomain);
            const canonicalSm = canonicalizeUrl(smParsed.href);
            if (canonicalSm && !robotsSitemaps.includes(canonicalSm)) {
              robotsSitemaps.push(canonicalSm);
            }
          }
        } catch {
          // ignore malformed robots sitemap URL
        }
      }
    }

    const discoveredSitemapEntries = new Map<string, number>();
    const childSitemapUrls: string[] = [];

    const collectLocsFromXml = (xmlText: string) => {
      const locMatches = [...xmlText.matchAll(/<loc>([\s\S]*?)<\/loc>/gi)];
      if (/<sitemapindex/i.test(xmlText)) {
        for (const lm of locMatches) {
          const locUrl = decodeHtmlEntities(lm[1]).trim();
          try {
            const parsedLoc = new URL(locUrl);
            if (isAllowedEcosystemHost(parsedLoc.hostname, rootBaseDomain)) {
              alignWithCanonicalRoot(parsedLoc, rootParsed, rootBaseDomain);
              const canonicalChild = canonicalizeUrl(parsedLoc.href);
              if (canonicalChild && !childSitemapUrls.includes(canonicalChild)) {
                childSitemapUrls.push(canonicalChild);
              }
            }
          } catch {
            // ignore
          }
        }
        return;
      }

      for (const lm of locMatches) {
        const locUrl = decodeHtmlEntities(lm[1]).trim();
        try {
          const parsedLoc = new URL(locUrl);
          if (!isAllowedEcosystemHost(parsedLoc.hostname, rootBaseDomain)) continue;
          alignWithCanonicalRoot(parsedLoc, rootParsed, rootBaseDomain);
          if (isNonDocumentBinaryUrl(parsedLoc)) continue;
          const canonicalLoc = canonicalizeUrl(parsedLoc.href);
          if (!canonicalLoc) continue;
          const prio = scoreSubpagePriority(canonicalLoc, "", focusMode);
          if (prio < 0) continue;
          const prev = discoveredSitemapEntries.get(canonicalLoc);
          if (prev === undefined || prio > prev) {
            discoveredSitemapEntries.set(canonicalLoc, prio);
          }
        } catch {
          // ignore
        }
      }
    };

    const consumeSitemapResponses = (responses: DetailedFetchOutcome[]) => {
      for (const outcome of responses) {
        const smRes = outcome.res;
        if (!smRes) continue;
        const smText = decodeHtmlBuffer(smRes.buffer, smRes.contentType);
        if (smText.includes("<loc>")) {
          collectLocsFromXml(smText);
        } else if (smRes.contentType.toLowerCase().includes("html")) {
          if (isLikelyDuplicateHtml(smText, homeHtml)) {
            continue;
          }
          const canonicalSmFinal = canonicalizeUrl(smRes.finalUrl);
          if (!visitedPages.has(canonicalSmFinal)) {
            visitedPages.add(canonicalSmFinal);
            processHtmlPage(canonicalSmFinal, smText);
          }
        }
      }
    };

    if (robotsSitemaps.length > 0) {
      const primaryResponses = await Promise.all(
        robotsSitemaps.slice(0, 3).map((u) =>
          smartHttpGetDetailed(u, {
            timeoutMs: 5000,
            maxBytes: 6 * 1024 * 1024,
            redirectsLeft: 4,
            retries: 0,
            cookieJar,
          })
        )
      );
      consumeSitemapResponses(primaryResponses);

      if (discoveredSitemapEntries.size === 0 && childSitemapUrls.length === 0) {
        const fallbackRes = await smartHttpGetDetailed(`${rootParsed.origin}/?mapa-webu=1&lang=sk`, {
          timeoutMs: 5000,
          maxBytes: 6 * 1024 * 1024,
          redirectsLeft: 4,
          retries: 0,
          cookieJar,
        });
        consumeSitemapResponses([fallbackRes]);
      }
    } else {
      const primaryCandidates = [
        `${rootParsed.origin}/sitemap.xml`,
        `${rootParsed.origin}/sitemap/xml`,
      ];
      const primaryResponses = await Promise.all(
        primaryCandidates.map((u) =>
          smartHttpGetDetailed(u, {
            timeoutMs: 5000,
            maxBytes: 6 * 1024 * 1024,
            redirectsLeft: 4,
            retries: 0,
            cookieJar,
          })
        )
      );
      consumeSitemapResponses(primaryResponses);

      if (discoveredSitemapEntries.size === 0 && childSitemapUrls.length === 0) {
        const fallbackCandidates = [
          `${rootParsed.origin}/wp-sitemap.xml`,
          `${rootParsed.origin}/sitemap_index.xml`,
          `${rootParsed.origin}/?mapa-webu=1&lang=sk`,
        ];
        const fallbackResponses = await Promise.all(
          fallbackCandidates.map((u) =>
            smartHttpGetDetailed(u, {
              timeoutMs: 5000,
              maxBytes: 6 * 1024 * 1024,
              redirectsLeft: 4,
              retries: 0,
              cookieJar,
            })
          )
        );
        consumeSitemapResponses(fallbackResponses);
      }
    }

    // Podpora vnorených sitemap indexov (<sitemapindex>), max 6 najrelevantnejších child sitemap
    if (childSitemapUrls.length > 0) {
      const scoreChildSm = (u: string) => {
        const l = u.toLowerCase();
        let sc = 0;
        if (/(zverejn|zmluv|vzn|page|post|novink|dokument|uznesen|zapisnic)/i.test(l)) sc += 50;
        if (/(tag|author|gallery|image|video|event)/i.test(l)) sc -= 30;
        return sc;
      };
      const topChildren = childSitemapUrls
        .sort((a, b) => scoreChildSm(b) - scoreChildSm(a) || a.localeCompare(b))
        .slice(0, 6);
      const childResponses = await Promise.all(
        topChildren.map((u) =>
          smartHttpGetDetailed(u, {
            timeoutMs: 5000,
            maxBytes: 6 * 1024 * 1024,
            redirectsLeft: 4,
            retries: 0,
            cookieJar,
          })
        )
      );
      consumeSitemapResponses(childResponses);
    }

    // Prioritizácia VŠETKÝCH objavených URL zo sitemap ešte pred orezaním na top 500
    const prioritizedSitemapUrls = Array.from(discoveredSitemapEntries.entries())
      .map(([url, priority]) => ({ url, priority }))
      .sort(compareQueueItems)
      .slice(0, 500);

    for (const entry of prioritizedSitemapUrls) {
      enqueue(entry.url, entry.priority);
    }
  }

  // BFS prechádzanie prioritného frontu s polite pacing, re-queue zlyhaných URL a circuit-breakerom
  const failCounts = new Map<string, number>();
  let activeConcurrency = initialConcurrency;
  let interBatchDelayMs = 110;
  let throttledByTargetServer = false;
  let consecutiveFailedBatches = 0;
  let failedRequestsCount = 0;

  while (queue.length > 0 && pages.length < maxPages) {
    if (deadline && Date.now() >= deadline) break;
    queue.sort(compareQueueItems);
    const remainingSlots = maxPages - pages.length;
    const batch = queue.splice(0, Math.min(activeConcurrency, remainingSlots));
    for (const b of batch) {
      inFlightUrls.add(b.url);
    }

    const fetchedBatch = await Promise.all(
      batch.map(async (item) => {
        const outcome = await smartHttpGetDetailed(item.url, {
          timeoutMs: 5000,
          maxBytes: 8 * 1024 * 1024,
          redirectsLeft: 6,
          retries: 1,
          cookieJar,
        });
        return { item, outcome };
      })
    );

    let batchSuccessCount = 0;
    let anyRateLimited = false;
    const failedItemsThisBatch: { url: string; priority: number }[] = [];

    for (const { item, outcome } of fetchedBatch) {
      inFlightUrls.delete(item.url);
      const res = outcome.res;
      if (!res) {
        if (outcome.rateLimited) {
          anyRateLimited = true;
        }
        // Trvalá klientska chyba (napr. 404/410/400) — neopakovať
        if (!outcome.rateLimited && outcome.status >= 400 && outcome.status < 500) {
          visitedPages.add(item.url);
          continue;
        }

        // Dočasná chyba (429 / 503 / 5xx / timeout) — vrátiť späť do fronty namiesto zahodenia!
        failedRequestsCount++;
        const prevFails = failCounts.get(item.url) || 0;
        failCounts.set(item.url, prevFails + 1);
        failedItemsThisBatch.push(item);
        if (prevFails < 2) {
          queue.push(item);
        } else {
          visitedPages.add(item.url);
        }
        continue;
      }

      batchSuccessCount++;
      visitedPages.add(item.url);
      const canonicalFinal = canonicalizeUrl(res.finalUrl);
      const ct = res.contentType.toLowerCase();

      // Ak sa z odkazu bez .pdf prípony vykľulo priame PDF!
      if (ct.includes("application/pdf") || res.buffer.slice(0, 5).toString("latin1") === "%PDF-") {
        if (!docMap.has(canonicalFinal) && docMap.size < maxDocs) {
          const { date, year } = inferDocumentDate("", canonicalFinal, "");
          docMap.set(canonicalFinal, {
            docUrl: canonicalFinal,
            label: decodeURIComponent(new URL(canonicalFinal).pathname.split("/").pop() || "dokument.pdf"),
            contextText: "",
            foundOnPage: item.url,
            inferredDate: date,
            inferredYear: year,
          });
        }
        continue;
      }

      if (ct.includes("html") || ct === "") {
        visitedPages.add(canonicalFinal);
        if (processedPageUrls.has(canonicalFinal)) continue;
        const html = decodeHtmlBuffer(res.buffer, res.contentType);
        processHtmlPage(canonicalFinal, html);
      }
    }

    if (anyRateLimited || (batch.length > 0 && batchSuccessCount === 0)) {
      throttledByTargetServer = true;
      activeConcurrency = Math.min(activeConcurrency, 2);
      interBatchDelayMs = Math.max(interBatchDelayMs, 650);
    }

    if (batchSuccessCount === 0) {
      consecutiveFailedBatches++;
      if (consecutiveFailedBatches >= 3) {
        // Circuit-breaker: zachovať aj položky z tejto dávky v remainingQueue pre ďalšie kolo po cooldowne servera
        for (const fi of failedItemsThisBatch) {
          visitedPages.delete(fi.url);
          if (!queue.some((q) => q.url === fi.url)) {
            queue.push(fi);
          }
        }
        break;
      }
      if (!deadline || Date.now() + 1500 < deadline) {
        await sleep(1500);
      }
    } else {
      consecutiveFailedBatches = 0;
      if (interBatchDelayMs > 0 && queue.length > 0 && pages.length < maxPages) {
        if (!deadline || Date.now() + interBatchDelayMs < deadline) {
          await sleep(interBatchDelayMs);
        }
      }
    }
  }

  queue.sort(compareQueueItems);

  return {
    rootUrl,
    rootDomain: rootBaseDomain,
    reachable: true,
    pages,
    documents: Array.from(docMap.values()),
    remainingQueue: queue.filter((q) => q.priority >= 25).slice(0, 400),
    throttledByTargetServer,
    failedRequestsCount,
  };
}

/**
 * Dávkové doskenovanie ďalších prioritných podstránok (napr. pri dvojúrovňových registroch zmlúv a zápisníc)
 * s CookieJar, re-queue neúspešných URL a circuit-breakerom pri rate-limite.
 */
export async function crawlSpecificPagesBatch(options: {
  rootUrl: string;
  pageUrls: string[];
  alreadyVisitedUrls: string[];
  maxPages?: number;
  timeBudgetMs?: number;
  concurrency?: number;
}): Promise<{
  pages: DiscoveredPage[];
  documents: DiscoveredDocumentLink[];
  discoveredSubpages: { url: string; priority: number }[];
  remainingPageUrls: string[];
  throttledByTargetServer?: boolean;
}> {
  const maxPages = options.maxPages ?? 45;
  const initialConcurrency = options.concurrency ?? 3;
  const deadline = options.timeBudgetMs ? Date.now() + options.timeBudgetMs : null;
  const cookieJar: CookieJar = new Map();

  const rootCheck = validatePublicTargetUrl(options.rootUrl);
  if (!rootCheck.valid) {
    return {
      pages: [],
      documents: [],
      discoveredSubpages: [],
      remainingPageUrls: [],
      throttledByTargetServer: false,
    };
  }

  const rootCanonical = canonicalizeUrl(rootCheck.normalizedUrl);
  const rootParsed = new URL(rootCanonical);
  const rootBaseDomain = stripWww(rootParsed.hostname);

  const visited = new Set<string>(
    (options.alreadyVisitedUrls || []).map((u) => canonicalizeUrl(u)).filter(Boolean)
  );

  const normalizedTargets: string[] = [];
  const seenTargets = new Set<string>();
  for (const raw of options.pageUrls || []) {
    const clean = canonicalizeUrl(raw);
    if (!clean || visited.has(clean) || seenTargets.has(clean)) continue;
    seenTargets.add(clean);
    normalizedTargets.push(clean);
  }

  const workQueue = normalizedTargets.slice(0, maxPages);
  const deferred = normalizedTargets.slice(maxPages);
  const requeuedForNextRound: string[] = [];
  const failCounts = new Map<string, number>();

  let activeConcurrency = initialConcurrency;
  let interBatchDelayMs = 110;
  let throttledByTargetServer = false;
  let consecutiveFailedBatches = 0;

  const pages: DiscoveredPage[] = [];
  const processedBatchUrls = new Set<string>(visited);
  const docMap = new Map<string, DiscoveredDocumentLink>();
  const discoveredSubMap = new Map<string, number>();

  while (workQueue.length > 0) {
    if (deadline && Date.now() >= deadline) break;
    const slice = workQueue.splice(0, Math.min(activeConcurrency, workQueue.length));

    const fetched = await Promise.all(
      slice.map(async (u) => {
        const outcome = await smartHttpGetDetailed(u, {
          timeoutMs: 5000,
          maxBytes: 8 * 1024 * 1024,
          redirectsLeft: 6,
          retries: 1,
          cookieJar,
        });
        return { requestedUrl: u, outcome };
      })
    );

    let batchSuccessCount = 0;
    let anyRateLimited = false;
    const failedUrlsThisBatch: string[] = [];

    for (const { requestedUrl, outcome } of fetched) {
      const res = outcome.res;
      if (!res) {
        if (outcome.rateLimited) {
          anyRateLimited = true;
        }
        if (!outcome.rateLimited && outcome.status >= 400 && outcome.status < 500) {
          visited.add(requestedUrl);
          continue;
        }

        const prevFails = failCounts.get(requestedUrl) || 0;
        failCounts.set(requestedUrl, prevFails + 1);
        failedUrlsThisBatch.push(requestedUrl);
        if (prevFails < 2) {
          workQueue.push(requestedUrl);
        } else if (!requeuedForNextRound.includes(requestedUrl)) {
          requeuedForNextRound.push(requestedUrl);
        }
        continue;
      }

      batchSuccessCount++;
      visited.add(requestedUrl);
      const canonicalFinal = canonicalizeUrl(res.finalUrl);
      const ct = res.contentType.toLowerCase();

      if (ct.includes("application/pdf") || res.buffer.slice(0, 5).toString("latin1") === "%PDF-") {
        if (!docMap.has(canonicalFinal)) {
          const { date, year } = inferDocumentDate("", canonicalFinal, "");
          docMap.set(canonicalFinal, {
            docUrl: canonicalFinal,
            label: decodeURIComponent(new URL(canonicalFinal).pathname.split("/").pop() || "dokument.pdf"),
            contextText: "",
            foundOnPage: requestedUrl,
            inferredDate: date,
            inferredYear: year,
          });
        }
        continue;
      }

      if (!(ct.includes("html") || ct === "")) continue;
      visited.add(canonicalFinal);
      if (processedBatchUrls.has(canonicalFinal)) continue;
      processedBatchUrls.add(canonicalFinal);

      const html = decodeHtmlBuffer(res.buffer, res.contentType);
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = titleMatch ? htmlToCleanText(titleMatch[1]).slice(0, 140) : canonicalFinal;
      const cleanText = htmlToCleanText(html);

      pages.push({
        url: canonicalFinal,
        title,
        html,
        text: cleanText,
      });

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
          resolved = new URL(rawHref, canonicalFinal);
        } catch {
          continue;
        }
        if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
        if (!isAllowedEcosystemHost(resolved.hostname, rootBaseDomain)) continue;
        alignWithCanonicalRoot(resolved, rootParsed, rootBaseDomain);
        if (isNonDocumentBinaryUrl(resolved)) continue;

        const label = htmlToCleanText(m[2]).slice(0, 180);
        const ctxStart = Math.max(0, m.index - 140);
        const ctxEnd = Math.min(html.length, m.index + m[0].length + 160);
        const contextText = htmlToCleanText(html.slice(ctxStart, ctxEnd)).slice(0, 260);

        if (isDocumentDownloadUrl(resolved, label)) {
          const canonicalDocUrl = canonicalizeUrl(resolved.href);
          if (!docMap.has(canonicalDocUrl)) {
            const { date, year } = inferDocumentDate(label, canonicalDocUrl, contextText);
            const effectiveLabel =
              label && !/^(stiahnuť|stiahnut|tu ku stiahnutiu|pdf|dokument|zobraziť|otvoriť)$/i.test(label)
                ? label
                : contextText.slice(0, 120) ||
                  decodeURIComponent(resolved.pathname.split("/").pop() || "dokument.pdf");
            docMap.set(canonicalDocUrl, {
              docUrl: canonicalDocUrl,
              label: effectiveLabel,
              contextText,
              foundOnPage: canonicalFinal,
              inferredDate: date,
              inferredYear: year,
            });
          }
        } else {
          if (stripWww(resolved.hostname) === "osobnyudaj.sk" && canonicalFinal.includes("osobnyudaj.sk")) {
            continue;
          }
          const canonicalSub = canonicalizeUrl(resolved.href);
          if (visited.has(canonicalSub)) continue;
          const prio = scoreSubpagePriority(canonicalSub, `${label} ${contextText}`, "legal");
          if (prio >= 40) {
            const prev = discoveredSubMap.get(canonicalSub);
            if (prev === undefined || prio > prev) {
              discoveredSubMap.set(canonicalSub, prio);
            }
          }
        }
      }
    }

    if (anyRateLimited || (slice.length > 0 && batchSuccessCount === 0)) {
      throttledByTargetServer = true;
      activeConcurrency = Math.min(activeConcurrency, 2);
      interBatchDelayMs = Math.max(interBatchDelayMs, 650);
    }

    if (batchSuccessCount === 0) {
      consecutiveFailedBatches++;
      if (consecutiveFailedBatches >= 3) {
        for (const fu of failedUrlsThisBatch) {
          if (!requeuedForNextRound.includes(fu)) {
            requeuedForNextRound.push(fu);
          }
        }
        break;
      }
      if (!deadline || Date.now() + 1500 < deadline) {
        await sleep(1500);
      }
    } else {
      consecutiveFailedBatches = 0;
      if (interBatchDelayMs > 0 && workQueue.length > 0) {
        if (!deadline || Date.now() + interBatchDelayMs < deadline) {
          await sleep(interBatchDelayMs);
        }
      }
    }
  }

  const unprocessed = [...requeuedForNextRound, ...workQueue, ...deferred];
  const discoveredSubpages = Array.from(discoveredSubMap.entries())
    .map(([url, priority]) => ({ url, priority }))
    .sort(compareQueueItems);

  const remainingSet = new Set<string>();
  const remainingPageUrls: string[] = [];
  for (const u of unprocessed) {
    if (!remainingSet.has(u) && !visited.has(u)) {
      remainingSet.add(u);
      remainingPageUrls.push(u);
    }
  }
  for (const sub of discoveredSubpages) {
    if (!remainingSet.has(sub.url) && !visited.has(sub.url)) {
      remainingSet.add(sub.url);
      remainingPageUrls.push(sub.url);
    }
  }

  return {
    pages,
    documents: Array.from(docMap.values()),
    discoveredSubpages,
    remainingPageUrls: remainingPageUrls.slice(0, 400),
    throttledByTargetServer,
  };
}
