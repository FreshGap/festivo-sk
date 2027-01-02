import { smartHttpGet, type MunicipalCrawlResult } from "@/lib/municipalCrawler";
import { extractFullPdfText } from "@/lib/pdfExtractor";
import { escapeHtml } from "@/lib/security";

export interface AccessibilityFinding {
  id: string;
  severity: "critical" | "high" | "medium";
  category: "vyhlasenie" | "wcag_html" | "pdf_dokumenty";
  title: string;
  description: string;
  lawReference: string;
  wcagCriterion: string;
  affectedUrls: string[];
  remediationForMunicipality: string;
  taskForWebmaster: string;
}

export interface AccessibilityStatementCheck {
  found: boolean;
  url: string;
  hasComplianceStatus: boolean;
  hasFeedbackContact: boolean;
  hasMirriEnforcement: boolean;
  hasObsoleteUpviiReference: boolean;
  detectedYear: number | null;
  statusLabel: "Chýba" | "Zastarané / Neúplné" | "Platné";
}

export interface ScannedPdfSampleItem {
  url: string;
  label: string;
  isAccessibleText: boolean;
  charCount: number;
}

export interface AccessibilityAuditSummary {
  municipalityName: string;
  websiteUrl: string;
  scannedAt: string;
  pagesAnalyzed: number;
  pdfsSampled: number;
  accessiblePdfsCount: number;
  inaccessiblePdfsCount: number;
  pdfSamples: ScannedPdfSampleItem[];
  score: number;
  complianceLevel:
    | "VYSOKÉ RIZIKO NESÚLADU"
    | "ČIASTOČNÝ SÚLAD (VYŽADUJE NÁPRAVU)"
    | "DOBRÝ SÚLAD";
  statementCheck: AccessibilityStatementCheck;
  findings: AccessibilityFinding[];
  webmasterChecklistText: string;
  readyHtmlStatement: string;
}

const CURRENT_EVAL_YEAR = new Date().getUTCFullYear();

function stripDiacritics(input: string): string {
  return String(input || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function getAttr(tag: string, attrName: string): string | null {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = tag.match(re);
  if (!m) return null;
  return (m[1] ?? m[2] ?? m[3] ?? "").trim();
}

function stripInnerTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function evaluateStatement(crawl: MunicipalCrawlResult): AccessibilityStatementCheck {
  const statementPage = crawl.pages.find((p) => {
    const normUrl = stripDiacritics(p.url);
    const normTitle = stripDiacritics(p.title);
    const normText = stripDiacritics(p.text.slice(0, 1200));
    return (
      /vyhlasenie[\s\-_/]+o[\s\-_/]+pristupnosti/.test(normUrl) ||
      /vyhlasenie o pristupnosti/.test(normTitle) ||
      /vyhlasenie o pristupnosti/.test(normText)
    );
  });

  if (!statementPage) {
    return {
      found: false,
      url: "",
      hasComplianceStatus: false,
      hasFeedbackContact: false,
      hasMirriEnforcement: false,
      hasObsoleteUpviiReference: false,
      detectedYear: null,
      statusLabel: "Chýba",
    };
  }

  const normText = stripDiacritics(statementPage.text);
  const hasComplianceStatus =
    /(upln[ye]m?\s+sulad|ciastocn[yeo]m?\s+sulad|nesulad|nie je v sulade|v sulade s vyhlaskou|v sulade so zakonom)/.test(
      normText
    );
  const hasFeedbackContact =
    /(spatna vazba|spatnu vazbu|oznamit nesulad|podnet|nahlasit)/.test(normText) ||
    /@[a-z0-9.-]+\.[a-z]{2,}/i.test(statementPage.text);
  const hasMirriEnforcement =
    /(mirri|ministerstvo investicii, regionalneho rozvoja a informatizacie|vynucovaci organ|audit@mirri\.gov\.sk)/.test(
      normText
    );
  const hasObsoleteUpviiReference =
    /(urad podpredsedu vlady sr pre investicie|upvii|vicepremier\.gov\.sk)/.test(normText);

  const yearMatches = Array.from(
    statementPage.text.matchAll(/\b(201[8-9]|202[0-9]|2030)\b/g)
  ).map((m) => Number(m[1]));
  const detectedYear = yearMatches.length > 0 ? Math.max(...yearMatches) : null;

  const isOutdatedOrIncomplete =
    !hasComplianceStatus ||
    !hasFeedbackContact ||
    !hasMirriEnforcement ||
    hasObsoleteUpviiReference ||
    (detectedYear !== null && detectedYear < CURRENT_EVAL_YEAR - 1);

  return {
    found: true,
    url: statementPage.url,
    hasComplianceStatus,
    hasFeedbackContact,
    hasMirriEnforcement,
    hasObsoleteUpviiReference,
    detectedYear,
    statusLabel: isOutdatedOrIncomplete ? "Zastarané / Neúplné" : "Platné",
  };
}

function generateReadyHtmlStatement(params: {
  municipalityName: string;
  websiteUrl: string;
  findings: AccessibilityFinding[];
}): string {
  const today = new Date().toLocaleDateString("sk-SK");
  const safeName = escapeHtml(params.municipalityName);
  const safeUrl = escapeHtml(params.websiteUrl);
  const issueItems = params.findings
    .filter((f) => f.category !== "vyhlasenie")
    .map((f) => `    <li><strong>${escapeHtml(f.title)}</strong> (${escapeHtml(f.wcagCriterion)}).</li>`)
    .join("\n");

  return `<section aria-labelledby="vyhlasenie-pristupnost-nadpis">
  <h1 id="vyhlasenie-pristupnost-nadpis">Vyhlásenie o prístupnosti webového sídla</h1>
  <p><strong>${safeName}</strong> sa zaväzuje sprístupniť svoje webové sídlo <strong>${safeUrl}</strong> v súlade so zákonom č. 95/2019 Z. z. o informačných technológiách verejnej správy a vyhláškou MIRRI SR č. 78/2020 Z. z. o štandardoch pre informačné technológie verejnej správy (v znení vyhlášky č. 546/2021 Z. z.).</p>

  <h2>Stav súladu</h2>
  <p>Toto webové sídlo je v <strong>čiastočnom súlade</strong> so zákonom č. 95/2019 Z. z. a príslušnými štandardmi (EN 301 549 / WCAG 2.1 úroveň AA) z dôvodu nižšie uvedených prvkov neprístupného obsahu.</p>

  <h2>Neprístupný obsah</h2>
  <ul>
${issueItems || "    <li>Niektoré staršie archívne dokumenty vo formáte PDF nemusia obsahovať plnú textovú vrstvu (vznikli pred zavedením štandardov prístupnosti alebo pochádzajú od tretích strán).</li>"}
    <li><strong>Neprimeraná záťaž:</strong> Staršie archívne súbory PDF zverejnené pred 23. septembrom 2018 a naskenované dokumenty dodané tretími stranami nie sú dodatočne konvertované do plne štruktúrovaného PDF z dôvodu neprimeranej administratívnej a technickej záťaže podľa § 14 ods. 3 zákona č. 95/2019 Z. z. Na požiadanie obec poskytne prístupnú alternatívu.</li>
  </ul>

  <h2>Vypracovanie tohto vyhlásenia o prístupnosti</h2>
  <p>Toto vyhlásenie bolo vypracované dňa <strong>${today}</strong> na základe samohodnotenia a automatizovanej technickej kontroly webového sídla.</p>

  <h2>Spätná väzba a kontaktné informácie</h2>
  <p>Ak na našom webovom sídle narazíte na problém s prístupnosťou alebo potrebujete dokument v prístupnom formáte, kontaktujte prosím obecný/mestský úrad (doplňte oficiálny e-mail a telefón obce).</p>

  <h2>Vynucovacie konanie</h2>
  <p>V prípade neuspokojivej odpovede na podnet alebo žiadosť o sprístupnenie obsahu sa môžete obrátiť na subjekt poverený presadzovaním práva:</p>
  <p><strong>Ministerstvo investícií, regionálneho rozvoja a informatizácie SR (MIRRI SR)</strong><br />
  Pribinova 25, 811 09 Bratislava<br />
  E-mail: <a href="mailto:audit@mirri.gov.sk">audit@mirri.gov.sk</a><br />
  Web: <a href="https://mirri.gov.sk">https://mirri.gov.sk</a></p>
</section>`;
}

/**
 * Čisto HTML analýza WCAG 2.1 AA (bez sťahovania PDF – vhodné aj pre unit smoke testy).
 */
export function analyzeAccessibilityHtmlPages(
  crawl: MunicipalCrawlResult,
  municipalityName: string
): {
  statementCheck: AccessibilityStatementCheck;
  findings: AccessibilityFinding[];
} {
  const findings: AccessibilityFinding[] = [];
  const statementCheck = evaluateStatement(crawl);

  // 1. Vyhlásenie o prístupnosti (MIRRI 78/2020)
  if (!statementCheck.found) {
    findings.push({
      id: "stmt-missing",
      severity: "critical",
      category: "vyhlasenie",
      title: "Chýba povinné Vyhlásenie o prístupnosti webového sídla",
      description:
        "Na prehľadaných podstránkach nebola nájdená stránka „Vyhlásenie o prístupnosti“, ktorú musí mať každá obec v SR povinne zverejnenú v pätičke webu.",
      lawReference: "§ 14 ods. 4 a Príloha č. 1 vyhlášky MIRRI SR č. 78/2020 Z. z.",
      wcagCriterion: "Smernica (EÚ) 2016/2102 čl. 7",
      affectedUrls: [crawl.rootUrl],
      remediationForMunicipality:
        "Zverejniť aktuálne Vyhlásenie o prístupnosti vrátane mechanizmu spätnej väzby a kontaktu na vynucovací orgán MIRRI SR.",
      taskForWebmaster:
        "Vytvoriť stránku /vyhlasenie-o-pristupnosti s dodaným HTML textom a pridať trvalý odkaz do pätičky všetkých podstránok.",
    });
  } else if (statementCheck.statusLabel === "Zastarané / Neúplné") {
    const missingParts: string[] = [];
    if (!statementCheck.hasComplianceStatus) missingParts.push("stav súladu (úplný/čiastočný/nesúlad)");
    if (!statementCheck.hasFeedbackContact) missingParts.push("kontakt pre spätnú väzbu");
    if (!statementCheck.hasMirriEnforcement) missingParts.push("aktuálny vynucovací orgán MIRRI SR");
    if (statementCheck.hasObsoleteUpviiReference)
      missingParts.push("obsahuje neplatný starý odkaz na ÚPVII");
    if (statementCheck.detectedYear !== null && statementCheck.detectedYear < CURRENT_EVAL_YEAR - 1) {
      missingParts.push(`starý dátum aktualizácie (rok ${statementCheck.detectedYear})`);
    }
    findings.push({
      id: "stmt-outdated",
      severity: "high",
      category: "vyhlasenie",
      title: "Vyhlásenie o prístupnosti je zastarané alebo neúplné",
      description: `Zistené nedostatky vo Vyhlásení o prístupnosti: ${missingParts.join(", ")}.`,
      lawReference: "Príloha č. 1 vyhlášky MIRRI SR č. 78/2020 Z. z. (vyhl. č. 546/2021 Z. z.)",
      wcagCriterion: "Zákon č. 95/2019 Z. z. o ITVS",
      affectedUrls: [statementCheck.url],
      remediationForMunicipality:
        "Aktualizovať Vyhlásenie o prístupnosti na aktuálne znenie podľa vyhlášky MIRRI SR č. 78/2020 Z. z. (odstrániť starý ÚPVII a uviesť MIRRI SR – audit@mirri.gov.sk).",
      taskForWebmaster: `Nahradiť text na ${statementCheck.url} dodaným aktuálnym HTML vyhlásením o prístupnosti.`,
    });
  }

  // 2. HTML WCAG 2.1 AA kontroly naprieč podstránkami
  const missingLangUrls: string[] = [];
  const blockedZoomUrls: string[] = [];
  const missingTitleUrls: string[] = [];
  const missingAltUrls: string[] = [];
  let missingAltCount = 0;
  const missingH1Urls: string[] = [];
  const emptyHeadingUrls: string[] = [];
  const unlabeledInputUrls: string[] = [];
  let unlabeledInputCount = 0;
  const emptyLinkBtnUrls: string[] = [];
  let emptyLinkBtnCount = 0;
  let hasSkipLinkAny = false;
  let hasMainLandmarkAny = false;

  for (const page of crawl.pages) {
    const html = page.html || "";
    const htmlTagMatch = html.match(/<html\b[^>]*>/i);
    if (!htmlTagMatch || !getAttr(htmlTagMatch[0], "lang")) {
      missingLangUrls.push(page.url);
    }

    const viewportMeta = html.match(/<meta\b[^>]*name\s*=\s*["']viewport["'][^>]*>/i);
    if (viewportMeta) {
      const content = (getAttr(viewportMeta[0], "content") || "").toLowerCase();
      if (/user-scalable\s*=\s*(no|0)/.test(content) || /maximum-scale\s*=\s*1(\.0)?(?:\D|$)/.test(content)) {
        blockedZoomUrls.push(page.url);
      }
    }

    if (!page.title || page.title.trim().length < 2) {
      missingTitleUrls.push(page.url);
    }

    // Obrázky bez atribútu alt
    const imgs = html.match(/<img\b[^>]*>/gi) || [];
    let pageMissingAlt = 0;
    for (const imgTag of imgs) {
      const ariaHidden = (getAttr(imgTag, "aria-hidden") || "").toLowerCase() === "true";
      const role = (getAttr(imgTag, "role") || "").toLowerCase();
      if (ariaHidden || role === "presentation" || role === "none") continue;
      if (getAttr(imgTag, "alt") === null) {
        pageMissingAlt++;
      }
    }
    if (pageMissingAlt > 0) {
      missingAltCount += pageMissingAlt;
      missingAltUrls.push(page.url);
    }

    // Nadpis H1
    if (!/<h1\b[^>]*>[\s\S]*?<\/h1>/i.test(html)) {
      missingH1Urls.push(page.url);
    }

    // Prázdne nadpisy H1-H4
    const headingMatches = html.match(/<h[1-4]\b[^>]*>[\s\S]*?<\/h[1-4]>/gi) || [];
    if (headingMatches.some((h) => stripInnerTags(h).length === 0)) {
      emptyHeadingUrls.push(page.url);
    }

    // Formulárové prvky bez label / aria-label / title
    const controls = html.match(/<(input|select|textarea)\b[^>]*>/gi) || [];
    let pageUnlabeled = 0;
    for (const ctrl of controls) {
      if (/^<input\b/i.test(ctrl)) {
        const type = (getAttr(ctrl, "type") || "text").toLowerCase();
        if (["hidden", "submit", "button", "reset", "image"].includes(type)) continue;
      }
      const ariaLabel = getAttr(ctrl, "aria-label");
      const ariaLabelledBy = getAttr(ctrl, "aria-labelledby");
      const title = getAttr(ctrl, "title");
      const id = getAttr(ctrl, "id");
      const hasMatchingLabel =
        Boolean(id) &&
        new RegExp(`<label\\b[^>]*for\\s*=\\s*["']${id!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`, "i").test(
          html
        );
      if (!ariaLabel && !ariaLabelledBy && !title && !hasMatchingLabel) {
        pageUnlabeled++;
      }
    }
    if (pageUnlabeled > 0) {
      unlabeledInputCount += pageUnlabeled;
      unlabeledInputUrls.push(page.url);
    }

    // Prázdne odkazy a tlačidlá bez prístupného názvu
    const interactive = html.match(/<(a|button)\b[^>]*>[\s\S]*?<\/\1>/gi) || [];
    let pageEmptyInteractive = 0;
    for (const el of interactive) {
      const openTag = el.slice(0, el.indexOf(">") + 1);
      if (getAttr(openTag, "aria-label") || getAttr(openTag, "title")) continue;
      const text = stripInnerTags(el);
      if (text.length > 0) continue;
      const imgWithAlt = /<img\b[^>]*alt\s*=\s*["'][^"']+["']/i.test(el);
      if (!imgWithAlt && /href\s*=|^<button\b/i.test(openTag)) {
        pageEmptyInteractive++;
      }
    }
    if (pageEmptyInteractive > 0) {
      emptyLinkBtnCount += pageEmptyInteractive;
      emptyLinkBtnUrls.push(page.url);
    }

    if (
      /<a\b[^>]*href\s*=\s*["']#(main|content|obsah|hlavny-obsah)["'][^>]*>/i.test(html) ||
      /preskocit na (hlavny )?obsah/i.test(stripDiacritics(page.text.slice(0, 600)))
    ) {
      hasSkipLinkAny = true;
    }
    if (/<main\b|role\s*=\s*["']main["']/i.test(html)) {
      hasMainLandmarkAny = true;
    }
  }

  if (missingLangUrls.length > 0) {
    findings.push({
      id: "wcag-html-lang",
      severity: "high",
      category: "wcag_html",
      title: "Chýbajúci atribút jazyka stránky (<html lang=\"sk\">)",
      description: `Na ${missingLangUrls.length} podstránkach chýba atribút lang v elemente <html>. Čítačky obrazovky potom nevedia správne vyslovovať slovenský text.`,
      lawReference: "§ 14 vyhlášky č. 78/2020 Z. z. (EN 301 549)",
      wcagCriterion: "WCAG 2.1 – 3.1.1 (úroveň A)",
      affectedUrls: missingLangUrls.slice(0, 5),
      remediationForMunicipality: "Požiadať správcu webu o doplnenie lang=\"sk\" do základnej šablóny webu.",
      taskForWebmaster: "V hlavnej HTML šablóne nastaviť <html lang=\"sk\">.",
    });
  }

  if (blockedZoomUrls.length > 0) {
    findings.push({
      id: "wcag-viewport-zoom",
      severity: "high",
      category: "wcag_html",
      title: "Web blokuje zväčšovanie (zoom) na mobiloch a tabletoch",
      description: `Meta značka viewport zakazuje približovanie (user-scalable=no alebo maximum-scale=1) na ${blockedZoomUrls.length} podstránkach.`,
      lawReference: "§ 14 vyhlášky č. 78/2020 Z. z.",
      wcagCriterion: "WCAG 2.1 – 1.4.4 (úroveň AA)",
      affectedUrls: blockedZoomUrls.slice(0, 5),
      remediationForMunicipality: "Slabozrakí občania si nemôžu stránku zväčšiť na mobile.",
      taskForWebmaster: "Upraviť <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"> (odstrániť user-scalable=no a maximum-scale=1).",
    });
  }

  if (missingAltCount > 0) {
    findings.push({
      id: "wcag-img-alt",
      severity: "high",
      category: "wcag_html",
      title: `Obrázky bez alternatívneho popisu alt (${missingAltCount} výskytov)`,
      description: `Na ${missingAltUrls.length} podstránkach sa našli obrázky bez atribútu alt. Nevidiaci občania sa nedozvedia, čo obrázok zobrazuje.`,
      lawReference: "§ 14 vyhlášky č. 78/2020 Z. z.",
      wcagCriterion: "WCAG 2.1 – 1.1.1 (úroveň A)",
      affectedUrls: missingAltUrls.slice(0, 5),
      remediationForMunicipality: "Pri nahrávaní nových fotografií vždy dopĺňať krátky popis (alternatívny text).",
      taskForWebmaster: "Doplniť alt atribúty ku všetkým informačným obrázkom (dekoratívnym dať alt=\"\").",
    });
  }

  if (missingTitleUrls.length > 0) {
    findings.push({
      id: "wcag-page-title",
      severity: "medium",
      category: "wcag_html",
      title: `Chýbajúci názov stránky (<title>) na ${missingTitleUrls.length} podstránkach`,
      description: "Niektoré podstránky nemajú vyplnený element <title> pre orientáciu v prehliadači a čítačke.",
      lawReference: "§ 14 vyhlášky č. 78/2020 Z. z.",
      wcagCriterion: "WCAG 2.1 – 2.4.2 (úroveň A)",
      affectedUrls: missingTitleUrls.slice(0, 5),
      remediationForMunicipality: "Nechajte správcu webu nastaviť unikátny názov pre každú podstránku.",
      taskForWebmaster: `Doplniť opisný element <title> (napr. „Názov sekcie | ${municipalityName}“).`,
    });
  }

  if (missingH1Urls.length > 0 || emptyHeadingUrls.length > 0) {
    findings.push({
      id: "wcag-headings",
      severity: "medium",
      category: "wcag_html",
      title: "Nedostatky v štruktúre nadpisov (chýbajúci <h1> alebo prázdne nadpisy)",
      description: `Chýbajúci hlavný nadpis <h1> na ${missingH1Urls.length} podstránkach, prázdne nadpisy na ${emptyHeadingUrls.length} podstránkach.`,
      lawReference: "§ 14 vyhlášky č. 78/2020 Z. z.",
      wcagCriterion: "WCAG 2.1 – 1.3.1 / 2.4.6 (úroveň A/AA)",
      affectedUrls: Array.from(new Set([...missingH1Urls, ...emptyHeadingUrls])).slice(0, 5),
      remediationForMunicipality: "Dodržiavať hierarchiu nadpisov (jeden hlavný <h1> na stránke, potom <h2>, <h3>).",
      taskForWebmaster: "Pridať jeden viditeľný <h1> na každú podstránku a odstrániť prázdne HTML tagy nadpisov.",
    });
  }

  if (unlabeledInputCount > 0) {
    findings.push({
      id: "wcag-form-labels",
      severity: "high",
      category: "wcag_html",
      title: `Formulárové polia bez prístupného popisu (${unlabeledInputCount} výskytov)`,
      description: `Polia (napr. vyhľadávanie, kontaktný formulár) na ${unlabeledInputUrls.length} podstránkach nemajú <label> ani aria-label.`,
      lawReference: "§ 14 vyhlášky č. 78/2020 Z. z.",
      wcagCriterion: "WCAG 2.1 – 1.3.1 / 3.3.2 (úroveň A)",
      affectedUrls: unlabeledInputUrls.slice(0, 5),
      remediationForMunicipality: "Formuláre a vyhľadávanie na webe sú ťažšie ovládateľné pre nevidiacich občanov.",
      taskForWebmaster: "Prepojiť každé <input>/<select>/<textarea> s <label for=\"...\"> alebo pridať atribút aria-label.",
    });
  }

  if (emptyLinkBtnCount > 0) {
    findings.push({
      id: "wcag-empty-links",
      severity: "medium",
      category: "wcag_html",
      title: `Odkazy alebo tlačidlá bez textového popisu (${emptyLinkBtnCount} výskytov)`,
      description: `Ikony, sociálne siete alebo tlačidlá na ${emptyLinkBtnUrls.length} podstránkach nemajú text ani aria-label.`,
      lawReference: "§ 14 vyhlášky č. 78/2020 Z. z.",
      wcagCriterion: "WCAG 2.1 – 2.4.4 / 4.1.2 (úroveň A)",
      affectedUrls: emptyLinkBtnUrls.slice(0, 5),
      remediationForMunicipality: "Doplniť zrozumiteľné označenie ikonových odkazov a tlačidiel.",
      taskForWebmaster: "Pridať aria-label všetkým ikonovým <a> a <button> prvkom (napr. „Vyhľadávanie“, „Menu“, „Facebook obce“).",
    });
  }

  if (!hasSkipLinkAny || !hasMainLandmarkAny) {
    findings.push({
      id: "wcag-bypass-blocks",
      severity: "medium",
      category: "wcag_html",
      title: "Chýba odkaz „Preskočiť na hlavný obsah“ alebo sémantický blok <main>",
      description: "Užívatelia ovládajúci web klávesnicou musia preklikávať celé horné menu na každej podstránke.",
      lawReference: "§ 14 vyhlášky č. 78/2020 Z. z.",
      wcagCriterion: "WCAG 2.1 – 2.4.1 (úroveň A)",
      affectedUrls: [crawl.rootUrl],
      remediationForMunicipality: "Odporúčané technické vylepšenie pre občanov s hendikepom.",
      taskForWebmaster: "Doplniť skrytý odkaz „Preskočiť na hlavný obsah“ (zobrazí sa pri :focus) smerujúci na <main id=\"main\">.",
    });
  }

  return { statementCheck, findings };
}

/**
 * Komplexný audit prístupnosti webu obce vrátane testu vzorky zverejnených PDF dokumentov.
 */
export async function runAccessibilityAudit(
  crawl: MunicipalCrawlResult,
  municipalityName: string,
  pdfTimeBudgetMs = 18000
): Promise<AccessibilityAuditSummary> {
  const { statementCheck, findings } = analyzeAccessibilityHtmlPages(crawl, municipalityName);

  // 3. Test vzorky zverejnených PDF súborov (sú to prístupné textové PDF alebo slepé obrázkové skeny?)
  const pdfCandidates = crawl.documents
    .filter((d) => /\.pdf(\?|$)/i.test(d.docUrl) || /pdf/i.test(d.label))
    .slice(0, 12);

  const deadline = Date.now() + pdfTimeBudgetMs;
  const pdfSamples: ScannedPdfSampleItem[] = [];

  for (const doc of pdfCandidates) {
    if (Date.now() >= deadline) break;
    try {
      const res = await smartHttpGet(doc.docUrl, 5500, 6 * 1024 * 1024);
      if (!res || res.buffer.length < 200) continue;
      const isPdfMagic = res.buffer.subarray(0, 5).toString("ascii") === "%PDF-";
      if (!isPdfMagic) continue;

      const parsed = extractFullPdfText(res.buffer);
      const charCount = parsed.text.replace(/\s+/g, "").length;
      const isAccessibleText = !parsed.isScannedImageOnly && charCount >= 40;
      pdfSamples.push({
        url: doc.docUrl,
        label: doc.label || "PDF dokument",
        isAccessibleText,
        charCount,
      });
    } catch {
      // preskočiť nedostupný súbor
    }
  }

  const inaccessiblePdfs = pdfSamples.filter((s) => !s.isAccessibleText);
  const accessiblePdfsCount = pdfSamples.length - inaccessiblePdfs.length;

  if (inaccessiblePdfs.length > 0) {
    findings.push({
      id: "pdf-scanned-inaccessible",
      severity: inaccessiblePdfs.length >= 3 ? "critical" : "high",
      category: "pdf_dokumenty",
      title: `Neprístupné naskenované PDF dokumenty bez textovej vrstvy (${inaccessiblePdfs.length} z ${pdfSamples.length} otestovaných)`,
      description:
        "Zverejnené PDF súbory sú uložené len ako obrázky bez textovej vrstvy. Nevidiaci občan s čítačkou obrazovky si obsah dokumentu nedokáže prečítať.",
      lawReference: "§ 14 vyhlášky č. 78/2020 Z. z. & EN 301 549 kap. 10",
      wcagCriterion: "WCAG 2.1 – 1.4.5 / 1.1.1 (úroveň AA)",
      affectedUrls: inaccessiblePdfs.slice(0, 6).map((p) => p.url),
      remediationForMunicipality:
        "Nové VZN, oznamy a smernice exportovať priamo z Wordu (nie tlačiť a skenovať!). Pri podpísaných zmluvách spúšťať OCR rozpoznávanie textu.",
      taskForWebmaster:
        "Informovať pracovníkov úradu, aby nové súbory nahrávali ako textové PDF s vyplneným názvom a jazykom (SK).",
    });
  }

  // Výpočet skóre prístupnosti 0-100
  let penalty = 0;
  for (const f of findings) {
    if (f.severity === "critical") penalty += 28;
    else if (f.severity === "high") penalty += 14;
    else penalty += 7;
  }
  const score = Math.max(5, Math.min(100, 100 - penalty));

  const complianceLevel: AccessibilityAuditSummary["complianceLevel"] =
    score < 50 || !statementCheck.found
      ? "VYSOKÉ RIZIKO NESÚLADU"
      : score < 80
      ? "ČIASTOČNÝ SÚLAD (VYŽADUJE NÁPRAVU)"
      : "DOBRÝ SÚLAD";

  const webmasterLines = [
    `Dobrý deň,`,
    `zasielame technický zoznam úloh na zabezpečenie súladu webového sídla ${municipalityName} (${crawl.rootUrl}) s Vyhláškou MIRRI SR č. 78/2020 Z. z. o štandardoch pre ITVS (WCAG 2.1 úroveň AA):`,
    ``,
    ...findings.map(
      (f, idx) =>
        `${idx + 1}. [${f.severity.toUpperCase()}] ${f.title} (${f.wcagCriterion})\n   Úloha: ${f.taskForWebmaster}${
          f.affectedUrls.length > 0 ? `\n   Príklad URL: ${f.affectedUrls[0]}` : ""
        }`
    ),
    ``,
    `Ďakujeme za zapracovanie a spätné potvrdenie.`,
  ];

  const readyHtmlStatement = generateReadyHtmlStatement({
    municipalityName,
    websiteUrl: crawl.rootUrl,
    findings,
  });

  return {
    municipalityName,
    websiteUrl: crawl.rootUrl,
    scannedAt: new Date().toISOString(),
    pagesAnalyzed: crawl.pages.length,
    pdfsSampled: pdfSamples.length,
    accessiblePdfsCount,
    inaccessiblePdfsCount: inaccessiblePdfs.length,
    pdfSamples,
    score,
    complianceLevel,
    statementCheck,
    findings,
    webmasterChecklistText: webmasterLines.join("\n"),
    readyHtmlStatement,
  };
}
